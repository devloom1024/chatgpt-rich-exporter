import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { Button, Checkbox, Select } from "../../src/components/ui";
import { localizeDocumentImages, type AssetProgress } from "../../src/core/assets";
import { createHtmlBundle, createMarkdownBundle, createMdxBundle, renderSingleMarkdownWithSplits } from "../../src/core/bundle";
import { buildExportFilename, exportDocumentSelected, packBundleToZipBytes } from "../../src/core/export";
import type { MdxSplitResult, SplitTarget } from "../../src/core/mdx-splitter";
import type {
  ConversationDocument,
  ExportFormat,
  Message,
  MessageRole,
  MessagesErrorResponse,
  MessagesResponse
} from "../../src/core/contracts";
import {
  conversationSelectionKey,
  orderedSelectedIds,
  reconcileSnapshot,
  restoreConversationState,
  saveConversationState,
  selectAssistantOnly,
  type ConversationTabState
} from "../../src/core/panel";
import { identifyPage } from "../../src/core/page";
import "../../src/styles.css";

declare const chrome: {
  tabs: {
    query(query: { active: boolean; currentWindow: boolean }, callback: (tabs: Array<{ id?: number; url?: string }>) => void): void;
    sendMessage(tabId: number, message: unknown, callback: (response: unknown) => void): void;
    onActivated?: { addListener(listener: (activeInfo: { tabId: number }) => void): void; removeListener(listener: (activeInfo: { tabId: number }) => void): void };
    onUpdated?: { addListener(listener: (tabId: number, changeInfo: { status?: string; url?: string }) => void): void; removeListener(listener: (tabId: number, changeInfo: { status?: string; url?: string }) => void): void };
  };
  runtime: {
    lastError?: { message?: string };
    getURL?: (path: string) => string;
    onMessage: {
      addListener(listener: (message: unknown, sender?: { tab?: { id?: number } }) => void): void;
      removeListener(listener: (message: unknown, sender?: { tab?: { id?: number } }) => void): void;
    };
  };
  downloads: { download(options: { url: string; filename: string; saveAs: boolean }, callback?: (id?: number) => void): void };
  scripting?: {
    executeScript(
      injection: { target: { tabId: number }; files: string[] },
      callback?: () => void
    ): Promise<unknown> | void;
  };
};

type ExportProgressState = {
  stage: "fetching" | "downloading" | "packing" | "done";
  completed: number;
  total: number;
  failed: number;
  label: string;
};

const isErrorResponse = (value: unknown): value is MessagesErrorResponse =>
  Boolean(value && typeof value === "object" && (value as { ok?: boolean }).ok === false && "errorCode" in value);

const sourceLabel = (source: MessagesResponse["source"]) =>
  source === "api-json" ? "JSON 接口"
    : source === "embedded-json" ? "内嵌 JSON"
      : source === "dom" ? "DOM 解析"
        : "无消息";

const roleDisplay = (role: MessageRole) =>
  role === "user" ? "你"
    : role === "assistant" ? "ChatGPT"
      : role === "system" ? "系统"
        : "未知";

const errorLabel = (code: string) => ({
  UNSUPPORTED_PAGE: "请打开 chatgpt.com 的对话页面",
  NO_MESSAGES: "当前页面暂无可导出的对话消息",
  PARSE_FAILED: "解析对话失败，请刷新后重试",
  CONTENT_DISCONNECTED: "页面连接已断开，请刷新目标页面或点击重新连接",
  DOWNLOAD_FAILED: "下载失败，请重试",
  NO_SELECTION: "请先选择消息",
  EMPTY_EXPORT: "选中的消息没有可导出的内容",
  UNSUPPORTED_FORMAT: "不支持当前导出格式",
  STALE_SELECTION: "当前页面消息已更新，请重新选择"
}[code] || code);

function queryActiveTab(): Promise<{ id?: number; url?: string } | undefined> {
  if (typeof chrome === "undefined" || !chrome.tabs) return Promise.resolve(undefined);
  return new Promise((resolve) => chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => resolve(tabs[0])));
}

function sendTabMessageOnce(tabId: number, message: unknown): Promise<{ ok: boolean; value: unknown; error?: string }> {
  return new Promise((resolve) => {
    try {
      chrome.tabs.sendMessage(tabId, message, (response) => {
        const runtimeError = chrome.runtime.lastError;
        if (runtimeError) {
          resolve({ ok: false, value: undefined, error: runtimeError.message || errorLabel("CONTENT_DISCONNECTED") });
          return;
        }
        resolve({ ok: true, value: response });
      });
    } catch (error) {
      resolve({ ok: false, value: undefined, error: error instanceof Error ? error.message : errorLabel("CONTENT_DISCONNECTED") });
    }
  });
}

async function ensureContentScriptInjected(tabId: number): Promise<boolean> {
  if (typeof chrome === "undefined" || !chrome.scripting?.executeScript) return false;
  try {
    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        const runtimeError = chrome.runtime.lastError;
        if (runtimeError) reject(new Error(runtimeError.message));
        else resolve();
      };
      const maybePromise = chrome.scripting!.executeScript(
        { target: { tabId }, files: ["content-scripts/content.js"] },
        done
      );
      if (maybePromise && typeof (maybePromise as Promise<unknown>).then === "function") {
        (maybePromise as Promise<unknown>).then(
          () => { if (!settled) { settled = true; resolve(); } },
          (err) => { if (!settled) { settled = true; reject(err); } }
        );
      }
    });
    return true;
  } catch {
    return false;
  }
}

async function activeTabMessage(message: unknown): Promise<{ tabId?: number; value: unknown }> {
  if (typeof chrome === "undefined" || !chrome.tabs) {
    return { value: { ok: false, errorCode: "CONTENT_DISCONNECTED", message: errorLabel("CONTENT_DISCONNECTED") } };
  }
  const tab = await queryActiveTab();
  const id = tab?.id;
  if (id == null) {
    return { value: { ok: false, errorCode: "CONTENT_DISCONNECTED", message: errorLabel("CONTENT_DISCONNECTED") } };
  }
  const page = tab?.url ? identifyPage(tab.url) : { supported: false, message: errorLabel("UNSUPPORTED_PAGE") };
  if (!page.supported) {
    return { tabId: id, value: { ok: false, errorCode: "UNSUPPORTED_PAGE", message: page.message } };
  }

  const firstAttempt = await sendTabMessageOnce(id, message);
  if (firstAttempt.ok) {
    return { tabId: id, value: firstAttempt.value };
  }

  const injected = await ensureContentScriptInjected(id);
  if (injected) {
    const retryAttempt = await sendTabMessageOnce(id, message);
    if (retryAttempt.ok) {
      return { tabId: id, value: retryAttempt.value };
    }
    return { tabId: id, value: { ok: false, errorCode: "CONTENT_DISCONNECTED", message: retryAttempt.error || errorLabel("CONTENT_DISCONNECTED") } };
  }

  return { tabId: id, value: { ok: false, errorCode: "CONTENT_DISCONNECTED", message: firstAttempt.error || errorLabel("CONTENT_DISCONNECTED") } };
}

function triggerBlobDownload(blob: Blob, filename: string): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    let url = "";
    try {
      url = URL.createObjectURL(blob);
      chrome.downloads.download({ url, filename, saveAs: true }, () => {
        const runtimeError = chrome.runtime.lastError;
        setTimeout(() => { if (url) URL.revokeObjectURL(url); }, 10_000);
        if (runtimeError) reject(new Error(runtimeError.message || "downloads.download failed"));
        else resolve();
      });
    } catch (error) {
      if (url) URL.revokeObjectURL(url);
      reject(error);
    }
  });
}

function summaryMessages(response: MessagesResponse): Message[] {
  return response.summaries.map((summary) => ({
    ...summary,
    blocks: summary.excerpt ? [{ type: "text" as const, value: summary.excerpt }] : []
  }));
}

const SELECTION_STORAGE_KEY = "chatgpt-export-panel-selections-v1";

function loadPersistedStates(): Map<string, ConversationTabState> {
  const map = new Map<string, ConversationTabState>();
  try {
    const raw = typeof sessionStorage !== "undefined" ? sessionStorage.getItem(SELECTION_STORAGE_KEY) : null;
    if (!raw) return map;
    const parsed = JSON.parse(raw) as Array<[string, ConversationTabState]>;
    if (!Array.isArray(parsed)) return map;
    for (const entry of parsed) {
      if (!Array.isArray(entry) || typeof entry[0] !== "string" || !entry[1] || typeof entry[1] !== "object") continue;
      const ids = Array.isArray(entry[1].selectedIds)
        ? entry[1].selectedIds.filter((id): id is string => typeof id === "string")
        : [];
      const tab = entry[1].activeTab === "preview" ? "preview" : "messages";
      map.set(entry[0], { selectedIds: ids, activeTab: tab });
    }
  } catch {
    // Ignore storage access or parse errors in restricted environments.
  }
  return map;
}

function persistStates(store: Map<string, ConversationTabState>): void {
  try {
    if (typeof sessionStorage === "undefined") return;
    sessionStorage.setItem(SELECTION_STORAGE_KEY, JSON.stringify(Array.from(store.entries())));
  } catch {
    // Ignore storage quota or access errors.
  }
}

function App() {
  const [response, setResponse] = useState<MessagesResponse | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [format, setFormat] = useState<ExportFormat>("html-package");
  const [activeTab, setActiveTab] = useState<"messages" | "preview">("messages");
  const [notice, setNotice] = useState("");
  const [previewDoc, setPreviewDoc] = useState<ConversationDocument | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [exportProgress, setExportProgress] = useState<ExportProgressState | null>(null);
  const [pageBlocked, setPageBlocked] = useState(false);
  const [loading, setLoading] = useState(true);
  const [sandboxReady, setSandboxReady] = useState(false);

  const activeTabIdRef = useRef<number | undefined>(undefined);
  const lastUrlRef = useRef<string>("");
  const loadSeqRef = useRef(0);
  const savedStatesRef = useRef<Map<string, ConversationTabState>>(loadPersistedStates());
  const activeTabStateRef = useRef<"messages" | "preview">("messages");
  const selectedRef = useRef<string[]>([]);
  const sandboxRef = useRef<HTMLIFrameElement | null>(null);
  const sandboxReadyRef = useRef(false);
  const clearProgressTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const messages = useMemo<Message[]>(() => response ? summaryMessages(response) : [], [response]);

  const commitCurrentConversationState = useCallback((nextSelected: string[], nextTab: "messages" | "preview") => {
    selectedRef.current = nextSelected;
    activeTabStateRef.current = nextTab;
    if (!lastUrlRef.current) return;
    saveConversationState(savedStatesRef.current, lastUrlRef.current, {
      selectedIds: nextSelected,
      activeTab: nextTab
    });
    persistStates(savedStatesRef.current);
  }, []);

  const updateSelected = useCallback((next: string[] | ((current: string[]) => string[])) => {
    setSelected((current) => {
      const resolved = typeof next === "function" ? next(current) : next;
      commitCurrentConversationState(resolved, activeTabStateRef.current);
      return resolved;
    });
  }, [commitCurrentConversationState]);

  const updateActiveTab = useCallback((nextTab: "messages" | "preview") => {
    setActiveTab(nextTab);
    commitCurrentConversationState(selectedRef.current, nextTab);
  }, [commitCurrentConversationState]);

  const sandboxUrl = useMemo(() => {
    if (typeof chrome !== "undefined" && chrome.runtime?.getURL) {
      return chrome.runtime.getURL("sandbox.html");
    }
    return "./sandbox.html";
  }, []);

  const splitMdxInSandbox = useCallback((
    doc: ConversationDocument,
    target: SplitTarget = "mdx",
    extractSvgFiles = true
  ): Promise<Record<string, MdxSplitResult | null> | undefined> => {
    const hasDil = doc.messages.some((m) => m.interactive?.kind === "dil" && Boolean(m.interactive.code));
    if (!hasDil) return Promise.resolve(undefined);

    const requestId = `split-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    return new Promise((resolve) => {
      let settled = false;
      const finish = (value: Record<string, MdxSplitResult | null> | undefined) => {
        if (settled) return;
        settled = true;
        window.removeEventListener("message", onResult);
        clearTimeout(timeout);
        clearInterval(poll);
        resolve(value);
      };

      const onResult = (event: MessageEvent) => {
        const data = event.data as { type?: string; requestId?: string; results?: Record<string, MdxSplitResult | null> } | undefined;
        if (data?.type === "SPLIT_MDX_RESULT" && data.requestId === requestId) {
          finish(data.results);
        }
      };

      const sendRequest = () => {
        const win = sandboxRef.current?.contentWindow;
        if (!win) return false;
        win.postMessage({ type: "SPLIT_MDX", requestId, document: doc, target, extractSvgFiles }, "*");
        return true;
      };

      window.addEventListener("message", onResult);
      const timeout = setTimeout(() => finish(undefined), 5000);
      let sent = sandboxReadyRef.current ? sendRequest() : false;
      const poll = setInterval(() => {
        if (!sent && sandboxReadyRef.current) {
          sent = sendRequest();
        }
      }, 60);
    });
  }, []);

  const postToSandbox = useCallback((doc: ConversationDocument | null, emptyMessage?: string) => {
    const win = sandboxRef.current?.contentWindow;
    if (!win) return;
    if (doc && doc.messages.length > 0) {
      win.postMessage({ type: "RENDER_PREVIEW", document: doc }, "*");
    } else {
      win.postMessage({ type: "CLEAR_PREVIEW", message: emptyMessage || "请在消息列表中勾选需要导出的消息" }, "*");
    }
  }, []);

  useEffect(() => {
    const onWindowMessage = (event: MessageEvent) => {
      if (event.data && typeof event.data === "object" && (event.data as { type?: string }).type === "PREVIEW_SANDBOX_READY") {
        sandboxReadyRef.current = true;
        setSandboxReady(true);
      }
    };
    window.addEventListener("message", onWindowMessage);
    return () => window.removeEventListener("message", onWindowMessage);
  }, []);

  useEffect(() => {
    if (!sandboxReady) return;
    if (pageBlocked) {
      postToSandbox(null, "页面暂时不可用，请刷新或重新连接");
      return;
    }
    if (!selected.length) {
      postToSandbox(null, "请在消息列表中勾选需要导出的消息");
      return;
    }
    if (previewDoc) {
      postToSandbox(previewDoc);
    }
  }, [sandboxReady, previewDoc, selected.length, pageBlocked, postToSandbox]);

  const applyResponse = useCallback((value: unknown) => {
    setLoading(false);
    if (isErrorResponse(value)) {
      setNotice(value.errorCode);
      setPageBlocked(true);
      if (value.errorCode === "UNSUPPORTED_PAGE" || value.errorCode === "NO_MESSAGES") {
        setResponse(null);
        setSelected([]);
        selectedRef.current = [];
        setPreviewDoc(null);
        lastUrlRef.current = "";
      }
      return;
    }
    if (!value || typeof value !== "object" || !("messageIds" in value)) {
      setNotice("CONTENT_DISCONNECTED");
      setPageBlocked(true);
      return;
    }
    const next = value as MessagesResponse;
    const prevKey = conversationSelectionKey(lastUrlRef.current);
    const nextKey = conversationSelectionKey(next.url);
    const switchedConversation = prevKey !== nextKey;
    lastUrlRef.current = next.url;

    const nextMessages = summaryMessages(next);
    setResponse(next);
    setPageBlocked(false);

    if (switchedConversation) {
      const restored = restoreConversationState(savedStatesRef.current, next.url, nextMessages);
      selectedRef.current = restored.selectedIds;
      activeTabStateRef.current = restored.activeTab;
      setSelected(restored.selectedIds);
      setActiveTab(restored.activeTab);
      setPreviewDoc(null);
      setNotice(restored.notice === "PARTIAL_SELECTION_INVALIDATED" ? "PARTIAL_SELECTION_INVALIDATED" : "");
      saveConversationState(savedStatesRef.current, next.url, {
        selectedIds: restored.selectedIds,
        activeTab: restored.activeTab
      });
      persistStates(savedStatesRef.current);
      return;
    }

    setSelected((currentSelected) => {
      const reconciled = reconcileSnapshot({ messages: nextMessages, selectedIds: currentSelected }, nextMessages);
      selectedRef.current = reconciled.selectedIds;
      setNotice(reconciled.notice === "PARTIAL_SELECTION_INVALIDATED" ? "PARTIAL_SELECTION_INVALIDATED" : "");
      saveConversationState(savedStatesRef.current, next.url, {
        selectedIds: reconciled.selectedIds,
        activeTab: activeTabStateRef.current
      });
      persistStates(savedStatesRef.current);
      return reconciled.selectedIds;
    });
  }, []);

  const loadMessages = useCallback((type: "GET_MESSAGES" | "REFRESH_MESSAGES") => {
    const seq = ++loadSeqRef.current;
    setLoading(true);
    setNotice("");
    void activeTabMessage({ type }).then(({ tabId, value }) => {
      if (seq !== loadSeqRef.current) return;
      activeTabIdRef.current = tabId;
      applyResponse(value);
    });
  }, [applyResponse]);

  const refresh = () => loadMessages("REFRESH_MESSAGES");

  useEffect(() => {
    loadMessages("GET_MESSAGES");
  }, [loadMessages]);

  useEffect(() => {
    if (typeof chrome === "undefined") return;

    const onMessage = (message: unknown, sender?: { tab?: { id?: number } }) => {
      if (!message || typeof message !== "object" || (message as { type?: string }).type !== "MESSAGES_UPDATED") return;
      if (sender?.tab?.id != null && activeTabIdRef.current != null && sender.tab.id !== activeTabIdRef.current) return;
      applyResponse((message as { snapshot: unknown }).snapshot);
    };

    const onActivated = (activeInfo: { tabId: number }) => {
      activeTabIdRef.current = activeInfo.tabId;
      loadMessages("GET_MESSAGES");
    };

    const onUpdated = (tabId: number, changeInfo: { status?: string; url?: string }) => {
      if (changeInfo.status !== "complete" && !changeInfo.url) return;
      void queryActiveTab().then((tab) => {
        if (tab?.id === tabId) {
          activeTabIdRef.current = tabId;
          loadMessages("GET_MESSAGES");
        }
      });
    };

    chrome.runtime?.onMessage?.addListener(onMessage);
    chrome.tabs?.onActivated?.addListener(onActivated);
    chrome.tabs?.onUpdated?.addListener(onUpdated);
    return () => {
      chrome.runtime?.onMessage?.removeListener(onMessage);
      chrome.tabs?.onActivated?.removeListener(onActivated);
      chrome.tabs?.onUpdated?.removeListener(onUpdated);
    };
  }, [applyResponse, loadMessages]);

  useEffect(() => {
    if (!selected.length || pageBlocked) {
      setPreviewDoc(null);
      setPreviewLoading(false);
      return;
    }
    let cancelled = false;
    setPreviewLoading(true);
    void activeTabMessage({
      type: "EXPORT_PREVIEW",
      selectedIds: orderedSelectedIds({ messages, selectedIds: selected }),
      format: "document"
    }).then(({ value }) => {
      if (cancelled) return;
      setPreviewLoading(false);
      if (value && typeof value === "object" && "document" in value) {
        setPreviewDoc((value as { document: ConversationDocument }).document);
      } else if (isErrorResponse(value)) {
        setNotice(value.errorCode);
      } else {
        setNotice("PARSE_FAILED");
      }
    });
    return () => { cancelled = true; };
  }, [selected, response, pageBlocked, messages]);

  useEffect(() => () => clearTimeout(clearProgressTimerRef.current), []);

  const isExporting = Boolean(exportProgress && exportProgress.stage !== "done");

  const download = async () => {
    if (isExporting) return;
    clearTimeout(clearProgressTimerRef.current);
    setNotice("");
    const orderedIds = orderedSelectedIds({ messages, selectedIds: selected });
    if (!orderedIds.length) {
      setNotice("NO_SELECTION");
      return;
    }

    setExportProgress({ stage: "fetching", completed: 0, total: 1, failed: 0, label: "正在获取会话数据…" });

    try {
      const { value } = await activeTabMessage({
        type: "EXPORT_PREVIEW",
        selectedIds: orderedIds,
        format: "document"
      });
      if (isErrorResponse(value)) {
        setNotice(value.errorCode);
        setExportProgress(null);
        return;
      }
      if (!value || typeof value !== "object" || !("document" in value)) {
        setNotice("DOWNLOAD_FAILED");
        setExportProgress(null);
        return;
      }

      const rawDoc = (value as { document: ConversationDocument }).document;
      const selectedMessages = rawDoc.messages.filter((m) => orderedIds.includes(m.id));
      const singleId = selectedMessages.length === 1 ? selectedMessages[0].id : undefined;

      if (format === "markdown") {
        setExportProgress({ stage: "packing", completed: 1, total: 1, failed: 0, label: "正在生成 Markdown…" });
        const hasDil = selectedMessages.some((m) => m.interactive?.kind === "dil" && Boolean(m.interactive.code));
        let mdContent = "";
        let singleSplitMd: string | undefined;
        if (hasDil) {
          const preSplit = await splitMdxInSandbox(rawDoc, "markdown", false);
          singleSplitMd = singleId ? preSplit?.[singleId]?.markdown : undefined;
          mdContent = renderSingleMarkdownWithSplits(rawDoc, orderedIds, preSplit);
        } else {
          const rendered = exportDocumentSelected(rawDoc, orderedIds, "markdown");
          if (!rendered.ok) {
            setNotice(rendered.errorCode);
            setExportProgress(null);
            return;
          }
          mdContent = rendered.content;
        }
        await triggerBlobDownload(
          new Blob([mdContent], { type: "text/markdown;charset=utf-8" }),
          buildExportFilename({
            documentTitle: rawDoc.title || response?.title,
            selectedMessages,
            splitMarkdown: singleSplitMd,
            format: "markdown"
          })
        );
        setExportProgress({ stage: "done", completed: 1, total: 1, failed: 0, label: "导出完成" });
        clearProgressTimerRef.current = setTimeout(() => setExportProgress(null), 3000);
        return;
      }

      let failedCount = 0;
      const localizedDoc = await localizeDocumentImages(rawDoc, {
        onProgress: (progress: AssetProgress) => {
          failedCount = progress.failed;
          setExportProgress({
            stage: "downloading",
            completed: progress.completed,
            total: progress.total,
            failed: progress.failed,
            label: `正在下载原始图片 (${progress.completed}/${progress.total})…`
          });
        }
      });

      setExportProgress({ stage: "packing", completed: 1, total: 1, failed: failedCount, label: "正在生成与打包资源包…" });
      await new Promise((resolve) => setTimeout(resolve, 20));

      const preSplit = format === "mdx-package"
        ? await splitMdxInSandbox(localizedDoc, "mdx", true)
        : format === "markdown-package"
          ? await splitMdxInSandbox(localizedDoc, "markdown", true)
          : undefined;

      const bundle = format === "html-package"
        ? createHtmlBundle(localizedDoc, orderedIds)
        : format === "mdx-package"
          ? createMdxBundle(localizedDoc, orderedIds, preSplit)
          : createMarkdownBundle(localizedDoc, orderedIds, preSplit);

      const zipBytes = packBundleToZipBytes(bundle);
      const blob = new Blob([zipBytes as unknown as BlobPart], { type: "application/zip" });
      await triggerBlobDownload(
        blob,
        buildExportFilename({
          documentTitle: localizedDoc.title || response?.title,
          selectedMessages,
          splitMarkdown: singleId ? preSplit?.[singleId]?.markdown : undefined,
          format
        })
      );

      const doneLabel = failedCount > 0
        ? `导出完成（${failedCount} 张图片下载失败，已保留原链接）`
        : "导出完成";
      setExportProgress({ stage: "done", completed: 1, total: 1, failed: failedCount, label: doneLabel });
      clearProgressTimerRef.current = setTimeout(() => setExportProgress(null), 4000);
    } catch {
      setNotice("DOWNLOAD_FAILED");
      setExportProgress(null);
    }
  };

  const displayNotice = notice === "PARTIAL_SELECTION_INVALIDATED" ? "部分选择已失效" : errorLabel(notice);
  const totalCount = response?.messageIds.length ?? 0;
  const progressPercent = exportProgress
    ? exportProgress.stage === "done"
      ? 100
      : exportProgress.stage === "packing"
        ? 95
        : exportProgress.stage === "downloading" && exportProgress.total > 0
          ? Math.max(8, Math.round((exportProgress.completed / exportProgress.total) * 90))
          : 5
    : 0;

  return (
    <div className="flex h-screen w-full flex-col overflow-hidden bg-background text-foreground">
      {/* Compact fixed top header */}
      <header className="w-full shrink-0 border-b border-border bg-card px-3 py-2.5">
        <div className="flex min-w-0 items-center justify-between gap-2">
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-sm font-semibold leading-5 text-foreground">
              {response?.title || "ChatGPT 对话导出"}
            </h1>
            <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
              {response ? `${totalCount} 条消息 · ${sourceLabel(response.source)}` : "支持普通会话、项目会话与共享链接"}
            </p>
          </div>
          <Button variant="outline" size="sm" className="shrink-0 rounded-full" disabled={loading} onClick={refresh} title="刷新当前对话">
            {loading ? "刷新中…" : "刷新"}
          </Button>
        </div>

        {/* Segmented tabs for narrow side panel (hidden on wide split view) */}
        <div className="mt-2.5 grid w-full grid-cols-2 gap-1 rounded-full bg-muted p-1 lg:hidden" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "messages"}
            onClick={() => updateActiveTab("messages")}
            className={`cursor-pointer truncate rounded-full px-2.5 py-1.5 text-xs font-medium transition-all ${
              activeTab === "messages"
                ? "bg-tab-active text-foreground shadow-xs ring-1 ring-border"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            消息列表{totalCount > 0 ? ` (${totalCount})` : ""}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "preview"}
            onClick={() => updateActiveTab("preview")}
            className={`cursor-pointer truncate rounded-full px-2.5 py-1.5 text-xs font-medium transition-all ${
              activeTab === "preview"
                ? "bg-tab-active text-foreground shadow-xs ring-1 ring-border"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            预览{selected.length > 0 ? ` (${selected.length})` : ""}
          </button>
        </div>
      </header>

      {/* Notice alert bar */}
      {notice && (
        <div
          role="alert"
          className="w-full shrink-0 border-b border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive"
        >
          {displayNotice}
        </div>
      )}

      {/* Main flexible workspace: tabs on narrow side panel, side-by-side on wide screens */}
      <main className="flex min-h-0 w-full flex-1 flex-col overflow-hidden lg:flex-row">
        {/* Message selection pane */}
        <section
          aria-label="消息选择"
          className={`${activeTab === "messages" ? "flex" : "hidden"} min-h-0 w-full flex-1 flex-col lg:flex lg:max-w-sm lg:border-r lg:border-border`}
        >
          <div className="flex w-full shrink-0 items-center justify-between gap-2 border-b border-border bg-card px-3 py-1.5">
            <div className="flex items-center gap-1">
              <Button
                variant="ghost"
                size="sm"
                disabled={!totalCount}
                onClick={() => updateSelected(response?.messageIds || [])}
              >
                全选
              </Button>
              <Button
                variant="ghost"
                size="sm"
                disabled={!messages.some((message) => message.role === "assistant")}
                onClick={() => updateSelected(selectAssistantOnly({ messages, selectedIds: selected }).selectedIds)}
                title="仅选中全部 ChatGPT 助手回复"
              >
                仅选回复
              </Button>
              <Button
                variant="ghost"
                size="sm"
                disabled={!selected.length}
                onClick={() => updateSelected([])}
              >
                清空
              </Button>
            </div>
            <span className="shrink-0 text-[11px] text-muted-foreground">
              已选 {selected.length} / {totalCount}
            </span>
          </div>

          <div className="min-h-0 flex-1 space-y-2 overflow-y-auto overflow-x-hidden p-3">
            {response?.summaries.map((summary, index) => {
              const checked = selected.includes(summary.id);
              const isAssistant = summary.role === "assistant";
              return (
                <label
                  key={summary.id}
                  className={`flex cursor-pointer items-start gap-2.5 rounded-2xl border p-3 transition-all ${
                    checked
                      ? "border-primary/55 bg-selected shadow-xs ring-1 ring-primary/12"
                      : "border-border bg-card shadow-[0_1px_2px_rgba(0,0,0,0.03)] hover:border-input hover:bg-card"
                  }`}
                >
                  <Checkbox
                    className="mt-0.5"
                    checked={checked}
                    onChange={() =>
                      updateSelected((current) =>
                        current.includes(summary.id)
                          ? current.filter((item) => item !== summary.id)
                          : [...current, summary.id]
                      )
                    }
                  />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5 text-xs">
                      <span className="font-mono text-[11px] text-muted-foreground">#{index + 1}</span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                          isAssistant
                            ? "bg-primary text-primary-foreground"
                            : "bg-muted text-muted-foreground"
                        }`}
                      >
                        {roleDisplay(summary.role)}
                      </span>
                    </span>
                    {summary.excerpt && (
                      <span className="mt-1.5 line-clamp-2 text-xs leading-5 text-muted-foreground">
                        {summary.excerpt}
                      </span>
                    )}
                  </span>
                </label>
              );
            })}

            {!response && loading && (
              <div className="flex h-40 items-center justify-center text-xs text-muted-foreground">
                正在读取当前对话…
              </div>
            )}

            {!response && !loading && !notice && (
              <div className="flex h-40 items-center justify-center text-xs text-muted-foreground">
                未发现可导出的消息
              </div>
            )}
          </div>
        </section>

        {/* MV3 sandbox preview pane (kept mounted to preserve warm iframe) */}
        <section
          aria-label="预览"
          className={`${activeTab === "preview" ? "flex" : "hidden"} min-h-0 w-full flex-1 flex-col bg-background lg:flex`}
        >
          <div className="flex w-full shrink-0 items-center justify-between gap-2 border-b border-border bg-card px-3 py-1.5">
            <span className="truncate text-xs font-medium text-foreground">预览</span>
            <span className="shrink-0 text-[11px] text-muted-foreground">
              {previewLoading ? "加载中…" : selected.length > 0 ? `已选 ${selected.length} 条` : "未选择消息"}
            </span>
          </div>
          <iframe
            ref={sandboxRef}
            src={sandboxUrl}
            onLoad={() => {
              sandboxReadyRef.current = true;
              setSandboxReady(true);
              if (previewDoc && selected.length && !pageBlocked) {
                postToSandbox(previewDoc);
              }
            }}
            title="选中消息预览"
            className="min-h-0 w-full flex-1 border-0 bg-background"
          />
        </section>
      </main>

      {/* Fixed bottom export footer with live progress bar */}
      <footer className="w-full shrink-0 border-t border-border bg-card px-3 py-2.5">
        {exportProgress && (
          <div className="mb-2 space-y-1" role="status" aria-live="polite">
            <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
              <span className="truncate">{exportProgress.label}</span>
              <span className="shrink-0 font-mono">{progressPercent}%</span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
              <div
                className="h-full rounded-full bg-primary transition-[width] duration-200"
                style={{ width: `${progressPercent}%` }}
              />
            </div>
          </div>
        )}
        <div className="flex min-w-0 items-center gap-2">
          <Select
            className="min-w-0 flex-1 rounded-full pl-3.5 pr-9"
            value={format}
            disabled={isExporting}
            onChange={(event) => setFormat(event.target.value as ExportFormat)}
            aria-label="导出格式"
          >
            <option value="html-package">HTML 资源包</option>
            <option value="mdx-package">MDX 资源包</option>
            <option value="markdown-package">Markdown 资源包</option>
            <option value="markdown">Markdown</option>
          </Select>
          <Button
            className="shrink-0 rounded-full px-4"
            disabled={pageBlocked || !selected.length || isExporting}
            onClick={download}
          >
            {isExporting ? "导出中…" : `导出${selected.length > 0 ? ` (${selected.length})` : ""}`}
          </Button>
        </div>
      </footer>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
