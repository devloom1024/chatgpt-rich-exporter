import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { Button, Checkbox, Select } from "../../src/components/ui";
import { localizeDocumentImages, type AssetProgress } from "../../src/core/assets";
import {
  createHtmlBundle,
  createMarkdownBundle,
  createMdxBundle,
  createPlainMarkdownFilesBundle,
  renderSingleMarkdownWithSplits,
  type BundleExportOptions
} from "../../src/core/bundle";
import { buildExportFilename, exportDocumentSelected, packBundleToZipBytes } from "../../src/core/export";
import { packWorkspaceToSourceZipBytes } from "../../src/core/source-bundle";
import {
  countWorkspaceStats,
  createEmptyWorkspace,
  createWorkspaceFromConversation,
  mergeWorkspaceDocuments
} from "../../src/core/workspace";
import {
  loadStagingWorkspace,
  persistStagingWorkspace,
  resetStagingWorkspace,
  setLastActiveWorkspaceId
} from "../../src/extension/studio-db";
import type { MdxSplitResult, SplitTarget } from "../../src/core/mdx-splitter";
import {
  DEFAULT_EXPORT_SETTINGS,
  type ConversationDocument,
  type ExportFormat,
  type ExportSettings,
  type Message,
  type MessageExclusions,
  type MessageRole,
  type MessagesErrorResponse,
  type MessagesResponse,
  type PerMessageNaming,
  type WorkspaceDocument
} from "../../src/core/contracts";
import {
  conversationSelectionKey,
  normalizeExportSettings,
  orderedSelectedIds,
  reconcileSnapshot,
  restoreConversationState,
  saveConversationState,
  selectAssistantOnly,
  type ConversationTabState
} from "../../src/core/panel";
import { identifyPage } from "../../src/core/page";
import {
  applyMessageExclusions,
  clearMessageExclusions,
  countExcludedSegments,
  normalizeExclusions,
  toggleMessageExclusion
} from "../../src/core/segments";
import "../../src/styles.css";

declare const chrome: {
  tabs: {
    query(
      query: { active?: boolean; currentWindow?: boolean },
      callback: (tabs: Array<{ id?: number; url?: string; title?: string }>) => void
    ): void;
    create?(createProperties: { url: string }, callback?: (tab: { id?: number }) => void): void;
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
  EMPTY_EXPORT: "选中的消息在排除后没有可导出的内容",
  UNSUPPORTED_FORMAT: "不支持当前导出格式",
  STALE_SELECTION: "当前页面消息已更新，请重新选择"
}[code] || code);

function queryActiveTab(): Promise<{ id?: number; url?: string; title?: string } | undefined> {
  if (typeof chrome === "undefined" || !chrome.tabs) return Promise.resolve(undefined);
  return new Promise((resolve) => chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => resolve(tabs[0])));
}

function queryWindowTabs(): Promise<Array<{ id: number; url: string; title: string }>> {
  if (typeof chrome === "undefined" || !chrome.tabs) return Promise.resolve([]);
  return new Promise((resolve) => {
    chrome.tabs.query({ currentWindow: true }, (tabs) => {
      const supported = tabs
        .filter((t): t is { id: number; url: string; title?: string } => typeof t.id === "number" && typeof t.url === "string")
        .filter((t) => {
          const info = identifyPage(t.url);
          return info.supported && (info.pageType === "conversation" || info.pageType === "share");
        })
        .map((t) => ({ id: t.id, url: t.url, title: t.title || t.url }));
      resolve(supported);
    });
  });
}

async function sendMessageToTab(tabId: number, message: unknown): Promise<{ ok: boolean; value: unknown; error?: string }> {
  const first = await sendTabMessageOnce(tabId, message);
  if (first.ok) return first;
  const injected = await ensureContentScriptInjected(tabId);
  if (injected) {
    return sendTabMessageOnce(tabId, message);
  }
  return first;
}

function openStudioTab(): void {
  const url = typeof chrome !== "undefined" && chrome.runtime?.getURL
    ? chrome.runtime.getURL("studio.html")
    : "./studio.html";
  if (typeof chrome !== "undefined" && chrome.tabs?.create) {
    chrome.tabs.create({ url });
  } else if (typeof window !== "undefined") {
    window.open(url, "_blank", "noopener,noreferrer");
  }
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
const SETTINGS_STORAGE_KEY = "chatgpt-export-settings-v1";

function loadPersistedSettings(): ExportSettings {
  try {
    const raw = typeof localStorage !== "undefined" ? localStorage.getItem(SETTINGS_STORAGE_KEY) : null;
    if (!raw) return { ...DEFAULT_EXPORT_SETTINGS };
    return normalizeExportSettings(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_EXPORT_SETTINGS };
  }
}

function persistSettings(settings: ExportSettings): void {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota or access errors.
  }
}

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
      const rawExcl = entry[1].excludedSegments;
      const excludedSegments: MessageExclusions = {};
      if (rawExcl && typeof rawExcl === "object") {
        for (const [msgId, indices] of Object.entries(rawExcl)) {
          if (!Array.isArray(indices)) continue;
          const clean = indices.filter((n): n is number => Number.isInteger(n) && n >= 0);
          if (clean.length > 0) excludedSegments[msgId] = clean;
        }
      }
      map.set(entry[0], {
        selectedIds: ids,
        activeTab: tab,
        ...(Object.keys(excludedSegments).length > 0 ? { excludedSegments } : {})
      });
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
  const [excludedSegments, setExcludedSegments] = useState<MessageExclusions>({});
  const [settings, setSettings] = useState<ExportSettings>(loadPersistedSettings);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [format, setFormat] = useState<ExportFormat>("html-package");
  const [activeTab, setActiveTab] = useState<"messages" | "preview" | "collection">("messages");
  const [notice, setNotice] = useState("");
  const [previewDoc, setPreviewDoc] = useState<ConversationDocument | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [exportProgress, setExportProgress] = useState<ExportProgressState | null>(null);
  const [pageBlocked, setPageBlocked] = useState(false);
  const [loading, setLoading] = useState(true);
  const [sandboxReady, setSandboxReady] = useState(false);

  // Multi-session staging basket (persisted in IndexedDB shared with Studio)
  const [stagingWorkspace, setStagingWorkspace] = useState<WorkspaceDocument>(() => createEmptyWorkspace("多会话教程合集"));
  const [openChatTabs, setOpenChatTabs] = useState<Array<{ id: number; url: string; title: string }>>([]);
  const [selectedTabIds, setSelectedTabIds] = useState<number[]>([]);
  const [batchUrlsText, setBatchUrlsText] = useState("");
  const [batchAssistantOnly, setBatchAssistantOnly] = useState(true);
  const [stagingNotice, setStagingNotice] = useState("");

  const activeTabIdRef = useRef<number | undefined>(undefined);
  const lastUrlRef = useRef<string>("");
  const loadSeqRef = useRef(0);
  const savedStatesRef = useRef<Map<string, ConversationTabState>>(loadPersistedStates());
  const activeTabStateRef = useRef<"messages" | "preview">("messages");
  const selectedRef = useRef<string[]>([]);
  const excludedRef = useRef<MessageExclusions>({});
  const settingsRef = useRef<ExportSettings>(settings);
  const pendingScrollIdRef = useRef<string | null>(null);
  const sandboxRef = useRef<HTMLIFrameElement | null>(null);
  const sandboxReadyRef = useRef(false);
  const clearProgressTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const messages = useMemo<Message[]>(() => response ? summaryMessages(response) : [], [response]);

  const updateSettings = useCallback((patch: Partial<ExportSettings>) => {
    setSettings((current) => {
      const next = { ...current, ...patch };
      settingsRef.current = next;
      persistSettings(next);
      return next;
    });
  }, []);

  const commitCurrentConversationState = useCallback((
    nextSelected: string[],
    nextTab: "messages" | "preview",
    nextExcluded: MessageExclusions
  ) => {
    selectedRef.current = nextSelected;
    activeTabStateRef.current = nextTab;
    excludedRef.current = nextExcluded;
    if (!lastUrlRef.current) return;
    saveConversationState(savedStatesRef.current, lastUrlRef.current, {
      selectedIds: nextSelected,
      activeTab: nextTab,
      excludedSegments: nextExcluded
    });
    persistStates(savedStatesRef.current);
  }, []);

  const updateSelected = useCallback((next: string[] | ((current: string[]) => string[])) => {
    setSelected((current) => {
      const resolved = typeof next === "function" ? next(current) : next;
      commitCurrentConversationState(resolved, activeTabStateRef.current, excludedRef.current);
      return resolved;
    });
  }, [commitCurrentConversationState]);

  const updateExcludedSegments = useCallback((next: MessageExclusions | ((current: MessageExclusions) => MessageExclusions)) => {
    setExcludedSegments((current) => {
      const resolved = typeof next === "function" ? next(current) : next;
      commitCurrentConversationState(selectedRef.current, activeTabStateRef.current, resolved);
      return resolved;
    });
  }, [commitCurrentConversationState]);

  const updateActiveTab = useCallback((nextTab: "messages" | "preview" | "collection") => {
    setActiveTab(nextTab);
    if (nextTab === "messages" || nextTab === "preview") {
      commitCurrentConversationState(selectedRef.current, nextTab, excludedRef.current);
    }
  }, [commitCurrentConversationState]);

  const stagingStats = useMemo(() => countWorkspaceStats(stagingWorkspace), [stagingWorkspace]);

  const flashStagingNotice = useCallback((msg: string) => {
    setStagingNotice(msg);
    setTimeout(() => setStagingNotice((cur) => (cur === msg ? "" : cur)), 4000);
  }, []);

  useEffect(() => {
    void loadStagingWorkspace().then((loaded) => setStagingWorkspace(loaded)).catch(() => undefined);
  }, []);

  const refreshOpenChatTabs = useCallback(async () => {
    const tabs = await queryWindowTabs();
    setOpenChatTabs(tabs);
    setSelectedTabIds(tabs.map((t) => t.id));
  }, []);

  useEffect(() => {
    if (activeTab === "collection") {
      void refreshOpenChatTabs();
    }
  }, [activeTab, refreshOpenChatTabs]);

  const clearSelectionAndExclusions = useCallback(() => {
    setSelected([]);
    setExcludedSegments({});
    commitCurrentConversationState([], activeTabStateRef.current, {});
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
    extractSvgFiles = true,
    assetPrefix = "./"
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
        win.postMessage({ type: "SPLIT_MDX", requestId, document: doc, target, extractSvgFiles, assetPrefix }, "*");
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
      win.postMessage({
        type: "RENDER_PREVIEW",
        document: doc,
        exclusions: excludedRef.current,
        showTrimControls: settingsRef.current.showBlockTrimControls,
        hideExcluded: settingsRef.current.hideExcludedBlocks
      }, "*");
      if (pendingScrollIdRef.current) {
        const scrollId = pendingScrollIdRef.current;
        pendingScrollIdRef.current = null;
        setTimeout(() => {
          sandboxRef.current?.contentWindow?.postMessage({ type: "SCROLL_TO_MESSAGE", messageId: scrollId }, "*");
        }, 50);
      }
    } else {
      win.postMessage({ type: "CLEAR_PREVIEW", message: emptyMessage || "请在消息列表中勾选需要导出的消息" }, "*");
    }
  }, []);

  const scrollPreviewToMessage = useCallback((messageId: string) => {
    updateActiveTab("preview");
    pendingScrollIdRef.current = messageId;
    if (sandboxReadyRef.current && previewDoc?.messages.some((m) => m.id === messageId)) {
      pendingScrollIdRef.current = null;
      setTimeout(() => {
        sandboxRef.current?.contentWindow?.postMessage({ type: "SCROLL_TO_MESSAGE", messageId }, "*");
      }, 40);
    }
  }, [updateActiveTab, previewDoc]);

  useEffect(() => {
    const onWindowMessage = (event: MessageEvent) => {
      if (!event.data || typeof event.data !== "object") return;
      const data = event.data as { type?: string; messageId?: string; segmentIndex?: number };
      if (data.type === "PREVIEW_SANDBOX_READY") {
        sandboxReadyRef.current = true;
        setSandboxReady(true);
        return;
      }
      if (data.type === "TOGGLE_SEGMENT_EXCLUSION" && typeof data.messageId === "string" && typeof data.segmentIndex === "number") {
        const { messageId, segmentIndex } = data;
        updateExcludedSegments((current) => toggleMessageExclusion(current, messageId, segmentIndex));
        return;
      }
      if (data.type === "RESET_MESSAGE_EXCLUSIONS" && typeof data.messageId === "string") {
        const { messageId } = data;
        updateExcludedSegments((current) => clearMessageExclusions(current, messageId));
      }
    };
    window.addEventListener("message", onWindowMessage);
    return () => window.removeEventListener("message", onWindowMessage);
  }, [updateExcludedSegments]);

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

  useEffect(() => {
    if (!sandboxReady || !previewDoc || !selected.length || pageBlocked) return;
    sandboxRef.current?.contentWindow?.postMessage({
      type: "UPDATE_TRIM_STATE",
      exclusions: excludedSegments,
      showTrimControls: settings.showBlockTrimControls,
      hideExcluded: settings.hideExcludedBlocks
    }, "*");
  }, [sandboxReady, previewDoc, selected.length, pageBlocked, excludedSegments, settings.showBlockTrimControls, settings.hideExcludedBlocks]);

  const applyResponse = useCallback((value: unknown) => {
    setLoading(false);
    if (isErrorResponse(value)) {
      setNotice(value.errorCode);
      setPageBlocked(true);
      if (value.errorCode === "UNSUPPORTED_PAGE" || value.errorCode === "NO_MESSAGES") {
        setResponse(null);
        setSelected([]);
        selectedRef.current = [];
        setExcludedSegments({});
        excludedRef.current = {};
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
      const restoredExcluded = restored.excludedSegments || {};
      selectedRef.current = restored.selectedIds;
      activeTabStateRef.current = restored.activeTab;
      excludedRef.current = restoredExcluded;
      setSelected(restored.selectedIds);
      setActiveTab(restored.activeTab);
      setExcludedSegments(restoredExcluded);
      setPreviewDoc(null);
      setNotice(restored.notice === "PARTIAL_SELECTION_INVALIDATED" ? "PARTIAL_SELECTION_INVALIDATED" : "");
      saveConversationState(savedStatesRef.current, next.url, {
        selectedIds: restored.selectedIds,
        activeTab: restored.activeTab,
        excludedSegments: restoredExcluded
      });
      persistStates(savedStatesRef.current);
      return;
    }

    const validIds = new Set(nextMessages.map((m) => m.id));
    const reconciledExcluded = normalizeExclusions(excludedRef.current, validIds);
    excludedRef.current = reconciledExcluded;
    setExcludedSegments(reconciledExcluded);

    setSelected((currentSelected) => {
      const reconciled = reconcileSnapshot({ messages: nextMessages, selectedIds: currentSelected }, nextMessages);
      selectedRef.current = reconciled.selectedIds;
      setNotice(reconciled.notice === "PARTIAL_SELECTION_INVALIDATED" ? "PARTIAL_SELECTION_INVALIDATED" : "");
      saveConversationState(savedStatesRef.current, next.url, {
        selectedIds: reconciled.selectedIds,
        activeTab: activeTabStateRef.current,
        excludedSegments: reconciledExcluded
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

  const finalizeSuccessfulExport = useCallback((label: string, failedCount = 0) => {
    setExportProgress({ stage: "done", completed: 1, total: 1, failed: failedCount, label });
    clearProgressTimerRef.current = setTimeout(() => setExportProgress(null), failedCount > 0 ? 4000 : 3000);
    if (settingsRef.current.resetSelectionAfterExport) {
      setSelected([]);
      setExcludedSegments({});
      setActiveTab("messages");
      commitCurrentConversationState([], "messages", {});
    }
  }, [commitCurrentConversationState]);

  const download = async () => {
    if (isExporting) return;
    clearTimeout(clearProgressTimerRef.current);
    setNotice("");
    const orderedIds = orderedSelectedIds({ messages, selectedIds: selected });
    if (!orderedIds.length) {
      setNotice("NO_SELECTION");
      return;
    }

    const currentSettings = settingsRef.current;
    setExportProgress({ stage: "fetching", completed: 0, total: 1, failed: 0, label: "正在获取会话数据…" });

    try {
      if (format === "source-package") {
        const { value: fullValue } = await activeTabMessage({
          type: "EXPORT_PREVIEW",
          selectedIds: orderedIds,
          format: "full-document"
        });
        if (isErrorResponse(fullValue)) {
          setNotice(fullValue.errorCode);
          setExportProgress(null);
          return;
        }
        if (!fullValue || typeof fullValue !== "object" || !("document" in fullValue)) {
          setNotice("DOWNLOAD_FAILED");
          setExportProgress(null);
          return;
        }

        const fullDoc = (fullValue as { document: ConversationDocument }).document;
        let failedCount = 0;
        const localizedFullDoc = await localizeDocumentImages(fullDoc, {
          messageIds: orderedIds,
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

        setExportProgress({ stage: "packing", completed: 1, total: 1, failed: failedCount, label: "正在打包原始数据包…" });
        await new Promise((resolve) => setTimeout(resolve, 20));

        const workspace = createWorkspaceFromConversation(localizedFullDoc, {
          selectedIds: orderedIds,
          exclusions: excludedRef.current,
          exportSettings: currentSettings
        });
        const zipBytes = packWorkspaceToSourceZipBytes(workspace);
        const blob = new Blob([zipBytes as unknown as BlobPart], { type: "application/zip" });
        const selectedMessages = localizedFullDoc.messages.filter((m) => orderedIds.includes(m.id));
        await triggerBlobDownload(
          blob,
          buildExportFilename({
            documentTitle: localizedFullDoc.title || response?.title,
            selectedMessages,
            format: "source-package",
            splitMode: currentSettings.splitMode
          })
        );
        const doneLabel = failedCount > 0
          ? `原始数据包已导出（${failedCount} 张图片下载失败，已保留原链接）`
          : "原始数据包导出完成（可拖入 Studio 编辑）";
        finalizeSuccessfulExport(doneLabel, failedCount);
        return;
      }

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
      const trimmedDoc = applyMessageExclusions(rawDoc, excludedRef.current);
      if (trimmedDoc.messages.length === 0) {
        setNotice("EMPTY_EXPORT");
        setExportProgress(null);
        return;
      }

      const trimmedIds = trimmedDoc.messages.map((m) => m.id);
      const selectedMessages = trimmedDoc.messages;
      const singleId = selectedMessages.length === 1 ? selectedMessages[0]!.id : undefined;

      if (format === "markdown") {
        setExportProgress({ stage: "packing", completed: 1, total: 1, failed: 0, label: "正在生成 Markdown…" });
        const hasDil = selectedMessages.some((m) => m.interactive?.kind === "dil" && Boolean(m.interactive.code));
        const preSplit = hasDil ? await splitMdxInSandbox(trimmedDoc, "markdown", false, "./") : undefined;
        const singleSplitMd = singleId ? preSplit?.[singleId]?.markdown : undefined;

        if (currentSettings.splitMode === "per-message" && selectedMessages.length >= 2) {
          const bundle = createPlainMarkdownFilesBundle(trimmedDoc, trimmedIds, preSplit, {
            perMessageNaming: currentSettings.perMessageNaming,
            includeIndex: currentSettings.includeIndex
          });
          const zipBytes = packBundleToZipBytes(bundle);
          const blob = new Blob([zipBytes as unknown as BlobPart], { type: "application/zip" });
          await triggerBlobDownload(
            blob,
            buildExportFilename({
              documentTitle: trimmedDoc.title || response?.title,
              selectedMessages,
              splitMarkdown: singleSplitMd,
              format: "markdown",
              splitMode: "per-message"
            })
          );
          finalizeSuccessfulExport("导出完成");
          return;
        }

        let mdContent = "";
        if (hasDil) {
          mdContent = renderSingleMarkdownWithSplits(trimmedDoc, trimmedIds, preSplit);
        } else {
          const rendered = exportDocumentSelected(trimmedDoc, trimmedIds, "markdown");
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
            documentTitle: trimmedDoc.title || response?.title,
            selectedMessages,
            splitMarkdown: singleSplitMd,
            format: "markdown",
            splitMode: currentSettings.splitMode
          })
        );
        finalizeSuccessfulExport("导出完成");
        return;
      }

      let failedCount = 0;
      const localizedDoc = await localizeDocumentImages(trimmedDoc, {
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

      const assetPrefix = currentSettings.splitMode === "per-message" ? "../" : "./";
      const preSplit = format === "mdx-package"
        ? await splitMdxInSandbox(localizedDoc, "mdx", true, assetPrefix)
        : format === "markdown-package"
          ? await splitMdxInSandbox(localizedDoc, "markdown", true, assetPrefix)
          : undefined;

      const bundleOptions: BundleExportOptions = {
        splitMode: currentSettings.splitMode,
        perMessageNaming: currentSettings.perMessageNaming,
        includeIndex: currentSettings.includeIndex
      };

      const bundle = format === "html-package"
        ? createHtmlBundle(localizedDoc, trimmedIds, bundleOptions)
        : format === "mdx-package"
          ? createMdxBundle(localizedDoc, trimmedIds, preSplit, bundleOptions)
          : createMarkdownBundle(localizedDoc, trimmedIds, preSplit, bundleOptions);

      const zipBytes = packBundleToZipBytes(bundle);
      const blob = new Blob([zipBytes as unknown as BlobPart], { type: "application/zip" });
      await triggerBlobDownload(
        blob,
        buildExportFilename({
          documentTitle: localizedDoc.title || response?.title,
          selectedMessages,
          splitMarkdown: singleId ? preSplit?.[singleId]?.markdown : undefined,
          format,
          splitMode: currentSettings.splitMode
        })
      );

      const doneLabel = failedCount > 0
        ? `导出完成（${failedCount} 张图片下载失败，已保留原链接）`
        : "导出完成";
      finalizeSuccessfulExport(doneLabel, failedCount);
    } catch {
      setNotice("DOWNLOAD_FAILED");
      setExportProgress(null);
    }
  };

  const addCurrentSelectionToCollection = async () => {
    if (isExporting) return;
    clearTimeout(clearProgressTimerRef.current);
    setNotice("");
    const orderedIds = orderedSelectedIds({ messages, selectedIds: selected });
    if (!orderedIds.length) {
      setNotice("NO_SELECTION");
      return;
    }

    setExportProgress({ stage: "fetching", completed: 0, total: 1, failed: 0, label: "正在采集当前会话加入合集…" });
    try {
      const { value: fullValue } = await activeTabMessage({
        type: "EXPORT_PREVIEW",
        selectedIds: orderedIds,
        format: "full-document"
      });
      if (isErrorResponse(fullValue)) {
        setNotice(fullValue.errorCode);
        setExportProgress(null);
        return;
      }
      if (!fullValue || typeof fullValue !== "object" || !("document" in fullValue)) {
        setNotice("PARSE_FAILED");
        setExportProgress(null);
        return;
      }

      const fullDoc = (fullValue as { document: ConversationDocument }).document;
      let failedCount = 0;
      const localized = await localizeDocumentImages(fullDoc, {
        messageIds: orderedIds,
        onProgress: (progress: AssetProgress) => {
          failedCount = progress.failed;
          setExportProgress({
            stage: "downloading",
            completed: progress.completed,
            total: progress.total,
            failed: progress.failed,
            label: `正在本地化图片 (${progress.completed}/${progress.total})…`
          });
        }
      });

      const incoming = createWorkspaceFromConversation(localized, {
        selectedIds: orderedIds,
        exclusions: excludedRef.current,
        exportSettings: settingsRef.current
      });
      const current = await loadStagingWorkspace();
      const merged = mergeWorkspaceDocuments(current, incoming);
      await persistStagingWorkspace(merged);
      setStagingWorkspace(merged);
      const nextStats = countWorkspaceStats(merged);
      const label = `已加入合集（共 ${nextStats.conversations} 会话 · ${nextStats.includedItems} 条）`;
      flashStagingNotice(label);
      finalizeSuccessfulExport(label, failedCount);
    } catch {
      setNotice("PARSE_FAILED");
      setExportProgress(null);
    }
  };

  const collectSelectedTabsToCollection = async () => {
    if (isExporting || !selectedTabIds.length) return;
    clearTimeout(clearProgressTimerRef.current);
    setNotice("");
    const targets = openChatTabs.filter((t) => selectedTabIds.includes(t.id));
    if (!targets.length) return;

    let current = await loadStagingWorkspace();
    let successCount = 0;
    let totalFailedImages = 0;

    try {
      for (let i = 0; i < targets.length; i += 1) {
        const tab = targets[i]!;
        setExportProgress({
          stage: "downloading",
          completed: i,
          total: targets.length,
          failed: totalFailedImages,
          label: `正在采集标签页 (${i + 1}/${targets.length})：${tab.title.slice(0, 22)}…`
        });
        const res = await sendMessageToTab(tab.id, { type: "EXPORT_PREVIEW", format: "full-document" });
        if (!res.ok || !res.value || typeof res.value !== "object" || !("document" in res.value)) {
          continue;
        }
        const doc = (res.value as { document: ConversationDocument }).document;
        const pickedIds = batchAssistantOnly
          ? doc.messages.filter((m) => m.role === "assistant").map((m) => m.id)
          : doc.messages.map((m) => m.id);
        if (!pickedIds.length) continue;

        const localized = await localizeDocumentImages(doc, {
          messageIds: pickedIds,
          onProgress: (p) => { totalFailedImages += p.failed; }
        });
        const incoming = createWorkspaceFromConversation(localized, { selectedIds: pickedIds });
        current = mergeWorkspaceDocuments(current, incoming);
        successCount += 1;
      }

      if (successCount > 0) {
        await persistStagingWorkspace(current);
        setStagingWorkspace(current);
        const st = countWorkspaceStats(current);
        const msg = `已批量采集 ${successCount} 个标签页（共 ${st.conversations} 会话 · ${st.includedItems} 条）`;
        flashStagingNotice(msg);
        setExportProgress({ stage: "done", completed: 1, total: 1, failed: 0, label: msg });
        clearProgressTimerRef.current = setTimeout(() => setExportProgress(null), 3000);
      } else {
        setExportProgress(null);
        flashStagingNotice("未能从所选标签页读取到消息，请确认页面已加载完成");
      }
    } catch {
      setExportProgress(null);
      setNotice("PARSE_FAILED");
    }
  };

  const collectUrlsToCollection = async () => {
    if (isExporting) return;
    const urls = batchUrlsText
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => /^https?:\/\/chatgpt\.com\//i.test(line));
    if (!urls.length) {
      flashStagingNotice("请每行粘贴一个有效的 https://chatgpt.com/ 会话链接");
      return;
    }

    clearTimeout(clearProgressTimerRef.current);
    setNotice("");
    let current = await loadStagingWorkspace();
    let successCount = 0;
    let failedUrls = 0;

    try {
      for (let i = 0; i < urls.length; i += 1) {
        const targetUrl = urls[i]!;
        setExportProgress({
          stage: "downloading",
          completed: i,
          total: urls.length,
          failed: failedUrls,
          label: `正在拉取链接 (${i + 1}/${urls.length})…`
        });
        const { value } = await activeTabMessage({ type: "FETCH_CONVERSATION_BY_URL", url: targetUrl });
        if (!value || typeof value !== "object" || !("document" in value)) {
          failedUrls += 1;
          continue;
        }
        const doc = (value as { document: ConversationDocument }).document;
        const pickedIds = batchAssistantOnly
          ? doc.messages.filter((m) => m.role === "assistant").map((m) => m.id)
          : doc.messages.map((m) => m.id);
        if (!pickedIds.length) continue;

        const localized = await localizeDocumentImages(doc, { messageIds: pickedIds });
        const incoming = createWorkspaceFromConversation(localized, { selectedIds: pickedIds });
        current = mergeWorkspaceDocuments(current, incoming);
        successCount += 1;
      }

      if (successCount > 0) {
        await persistStagingWorkspace(current);
        setStagingWorkspace(current);
        setBatchUrlsText("");
        const st = countWorkspaceStats(current);
        const msg = failedUrls > 0
          ? `已抓取 ${successCount} 个链接（${failedUrls} 个失败），共 ${st.conversations} 会话`
          : `已抓取 ${successCount} 个会话（共 ${st.conversations} 会话 · ${st.includedItems} 条）`;
        flashStagingNotice(msg);
        setExportProgress({ stage: "done", completed: 1, total: 1, failed: failedUrls, label: msg });
        clearProgressTimerRef.current = setTimeout(() => setExportProgress(null), 3500);
      } else {
        setExportProgress(null);
        flashStagingNotice("未能拉取链接内容，请确保当前标签页已登录 chatgpt.com");
      }
    } catch {
      setExportProgress(null);
      setNotice("PARSE_FAILED");
    }
  };

  const exportStagingCollection = async () => {
    if (isExporting || stagingStats.includedItems === 0) return;
    setExportProgress({ stage: "packing", completed: 1, total: 1, failed: 0, label: "正在打包多会话原始数据包…" });
    try {
      const zipBytes = packWorkspaceToSourceZipBytes(stagingWorkspace);
      const blob = new Blob([zipBytes as unknown as BlobPart], { type: "application/zip" });
      await triggerBlobDownload(
        blob,
        buildExportFilename({
          documentTitle: stagingWorkspace.title || "多会话教程合集",
          format: "source-package"
        })
      );
      setExportProgress({ stage: "done", completed: 1, total: 1, failed: 0, label: "多会话原始包导出完成" });
      clearProgressTimerRef.current = setTimeout(() => setExportProgress(null), 3000);
    } catch {
      setNotice("DOWNLOAD_FAILED");
      setExportProgress(null);
    }
  };

  const openCollectionInStudio = async () => {
    if (stagingStats.conversations > 0 || stagingStats.totalItems > 0) {
      await persistStagingWorkspace(stagingWorkspace);
      setLastActiveWorkspaceId(stagingWorkspace.id);
    }
    openStudioTab();
  };

  const removeConversationFromStaging = async (convId: string) => {
    const { [convId]: _removed, ...restConvs } = stagingWorkspace.conversations;
    const nextChapters = stagingWorkspace.chapters
      .map((ch) => ({
        ...ch,
        items: ch.items.filter((item) => item.kind !== "message" || item.conversationId !== convId)
      }))
      .filter((ch) => ch.items.length > 0);
    const next: WorkspaceDocument = {
      ...stagingWorkspace,
      updatedAt: new Date().toISOString(),
      conversations: restConvs,
      chapters: nextChapters
    };
    setStagingWorkspace(next);
    await persistStagingWorkspace(next);
  };

  const clearStagingCollection = async () => {
    const fresh = await resetStagingWorkspace();
    setStagingWorkspace(fresh);
    flashStagingNotice("已清空合集暂存篮");
  };

  const displayNotice = notice === "PARTIAL_SELECTION_INVALIDATED" ? "部分选择已失效" : errorLabel(notice);
  const totalCount = response?.messageIds.length ?? 0;
  const selectedExcludedCount = useMemo(
    () => countExcludedSegments(excludedSegments, selected),
    [excludedSegments, selected]
  );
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
          <div className="flex shrink-0 items-center gap-1.5">
            <Button
              variant="secondary"
              size="sm"
              className="shrink-0 rounded-full"
              onClick={() => { void openCollectionInStudio(); }}
              title="在独立全屏 Studio 工作台整理多会话与编辑"
            >
              Studio
            </Button>
            <Button variant="outline" size="sm" className="shrink-0 rounded-full" disabled={loading} onClick={refresh} title="刷新当前对话">
              {loading ? "刷新中…" : "刷新"}
            </Button>
          </div>
        </div>

        {/* Segmented tabs (Messages / Preview / Multi-session Collection) */}
        <div className="mt-2.5 grid w-full grid-cols-3 gap-1 rounded-full bg-muted p-1" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "messages"}
            onClick={() => updateActiveTab("messages")}
            className={`cursor-pointer truncate rounded-full px-2 py-1.5 text-xs font-medium transition-all ${
              activeTab === "messages"
                ? "bg-tab-active text-foreground shadow-xs ring-1 ring-border"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            消息{totalCount > 0 ? ` (${totalCount})` : ""}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "preview"}
            onClick={() => updateActiveTab("preview")}
            className={`cursor-pointer truncate rounded-full px-2 py-1.5 text-xs font-medium transition-all ${
              activeTab === "preview"
                ? "bg-tab-active text-foreground shadow-xs ring-1 ring-border"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            预览{selected.length > 0 ? ` (${selected.length})` : ""}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "collection"}
            onClick={() => updateActiveTab("collection")}
            className={`cursor-pointer truncate rounded-full px-2 py-1.5 text-xs font-medium transition-all ${
              activeTab === "collection"
                ? "bg-tab-active text-foreground shadow-xs ring-1 ring-border"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            合集{stagingStats.conversations > 0 ? ` (${stagingStats.conversations})` : ""}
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
          className={`${activeTab === "messages" ? "flex" : "hidden"} min-h-0 w-full flex-1 flex-col ${activeTab === "collection" ? "" : "lg:flex lg:max-w-sm lg:border-r lg:border-border"}`}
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
                disabled={!selected.length && Object.keys(excludedSegments).length === 0}
                onClick={clearSelectionAndExclusions}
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
              const msgExcludedCount = excludedSegments[summary.id]?.length ?? 0;
              const toggleMessage = () =>
                updateSelected((current) =>
                  current.includes(summary.id)
                    ? current.filter((item) => item !== summary.id)
                    : [...current, summary.id]
                );

              return (
                <div
                  key={summary.id}
                  onClick={toggleMessage}
                  className={`flex cursor-pointer items-start gap-2.5 rounded-2xl border p-3 transition-all ${
                    checked
                      ? "border-primary/55 bg-selected shadow-xs ring-1 ring-primary/12"
                      : "border-border bg-card shadow-[0_1px_2px_rgba(0,0,0,0.03)] hover:border-input hover:bg-card"
                  }`}
                >
                  <Checkbox
                    className="mt-0.5"
                    checked={checked}
                    onClick={(event) => event.stopPropagation()}
                    onChange={toggleMessage}
                    aria-label={`选择第 ${index + 1} 条消息`}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-1.5 text-xs">
                      <span className="flex min-w-0 items-center gap-1.5">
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
                      {checked && (
                        <span className="flex shrink-0 items-center gap-1">
                          {msgExcludedCount > 0 && (
                            <button
                              type="button"
                              onClick={(event) => {
                                event.stopPropagation();
                                scrollPreviewToMessage(summary.id);
                              }}
                              title="跳转到预览查看已排除的内容块"
                              className="cursor-pointer rounded-full bg-destructive/10 px-1.5 py-0.5 text-[10px] font-medium text-destructive transition-colors hover:bg-destructive/20"
                            >
                              已排除 {msgExcludedCount} 块
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={(event) => {
                              event.stopPropagation();
                              scrollPreviewToMessage(summary.id);
                            }}
                            title="在预览区逐块勾选不导出的内容"
                            className="cursor-pointer rounded-full px-1.5 py-0.5 text-[10.5px] font-medium text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
                          >
                            裁剪
                          </button>
                        </span>
                      )}
                    </div>
                    {summary.excerpt && (
                      <div className="mt-1.5 line-clamp-2 text-xs leading-5 text-muted-foreground">
                        {summary.excerpt}
                      </div>
                    )}
                  </div>
                </div>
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
          className={`${activeTab === "preview" ? "flex" : "hidden"} min-h-0 w-full flex-1 flex-col bg-background ${activeTab === "collection" ? "" : "lg:flex"}`}
        >
          <div className="flex w-full shrink-0 items-center justify-between gap-2 border-b border-border bg-card px-3 py-1.5">
            <div className="flex min-w-0 items-center gap-2">
              <span className="truncate text-xs font-medium text-foreground">预览</span>
              {selectedExcludedCount > 0 && (
                <span className="shrink-0 rounded-full bg-destructive/10 px-2 py-0.5 text-[10.5px] font-medium text-destructive">
                  已排除 {selectedExcludedCount} 块
                </span>
              )}
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              {(selectedExcludedCount > 0 || settings.hideExcludedBlocks) && (
                <button
                  type="button"
                  onClick={() => updateSettings({ hideExcludedBlocks: !settings.hideExcludedBlocks })}
                  className="cursor-pointer rounded-full border border-border bg-secondary px-2 py-0.5 text-[10.5px] font-medium text-foreground transition-colors hover:bg-accent"
                  title={settings.hideExcludedBlocks ? "显示已排除的灰显块" : "隐藏已排除的内容块以查看最终效果"}
                >
                  {settings.hideExcludedBlocks ? "显示已排除" : "隐藏已排除"}
                </button>
              )}
              {selectedExcludedCount > 0 && (
                <button
                  type="button"
                  onClick={() => updateExcludedSegments({})}
                  className="cursor-pointer rounded-full border border-border bg-card px-2 py-0.5 text-[10.5px] font-medium text-foreground transition-colors hover:bg-secondary"
                >
                  恢复全部
                </button>
              )}
              <span className="text-[11px] text-muted-foreground">
                {previewLoading ? "加载中…" : selected.length > 0 ? `已选 ${selected.length} 条` : "未选择消息"}
              </span>
            </div>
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

        {/* Multi-session Collection / Staging Basket pane */}
        {activeTab === "collection" && (
          <section aria-label="多会话合集" className="flex min-h-0 w-full flex-1 flex-col overflow-y-auto bg-background p-3 space-y-3">
            {stagingNotice && (
              <div className="rounded-xl border border-border bg-secondary/60 px-3 py-2 text-xs text-foreground">
                {stagingNotice}
              </div>
            )}

            {/* Collection title & summary card */}
            <div className="rounded-2xl border border-border bg-card p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-foreground">当前合集</span>
                <span className="text-[11px] text-muted-foreground">
                  {stagingStats.conversations} 个会话 · {stagingStats.includedItems} 条消息
                </span>
              </div>
              <input
                type="text"
                value={stagingWorkspace.title}
                onChange={(e) => {
                  const next = { ...stagingWorkspace, title: e.target.value, updatedAt: new Date().toISOString() };
                  setStagingWorkspace(next);
                  void persistStagingWorkspace(next);
                }}
                placeholder="输入教程合集标题…"
                aria-label="合集标题"
                className="h-8 w-full rounded-xl border border-input bg-background px-3 text-xs text-foreground outline-none focus:ring-2 focus:ring-ring"
              />
              <div className="flex flex-wrap items-center gap-1.5">
                <Button
                  size="sm"
                  className="flex-1 rounded-full"
                  disabled={isExporting}
                  onClick={() => { void openCollectionInStudio(); }}
                >
                  在 Studio 编辑 ({stagingStats.includedItems})
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  className="rounded-full"
                  disabled={isExporting || stagingStats.includedItems === 0}
                  onClick={() => { void exportStagingCollection(); }}
                >
                  导出源包
                </Button>
                {stagingStats.conversations > 0 && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="rounded-full text-destructive hover:text-destructive"
                    disabled={isExporting}
                    onClick={() => { void clearStagingCollection(); }}
                  >
                    清空
                  </Button>
                )}
              </div>
            </div>

            {/* Collected conversations list */}
            {Object.keys(stagingWorkspace.conversations).length > 0 && (
              <div className="rounded-2xl border border-border bg-card p-3 space-y-2">
                <div className="text-xs font-semibold text-foreground">已暂存会话</div>
                <div className="space-y-1.5">
                  {Object.values(stagingWorkspace.conversations).map((conv) => {
                    const count = stagingWorkspace.chapters.reduce(
                      (acc, ch) => acc + ch.items.filter((i) => i.kind === "message" && i.conversationId === conv.id && i.included !== false).length,
                      0
                    );
                    return (
                      <div key={conv.id} className="flex items-center justify-between gap-2 rounded-xl border border-border/70 bg-background px-2.5 py-2 text-xs">
                        <div className="min-w-0 flex-1">
                          <div className="truncate font-medium text-foreground">{conv.title || conv.id}</div>
                          <div className="text-[10.5px] text-muted-foreground">已选 {count} / {conv.messages.length} 条</div>
                        </div>
                        <button
                          type="button"
                          onClick={() => { void removeConversationFromStaging(conv.id); }}
                          className="cursor-pointer rounded px-1.5 py-0.5 text-[11px] text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                        >
                          移除
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Scan open ChatGPT tabs */}
            <div className="rounded-2xl border border-border bg-card p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-foreground">批量采集已打开标签页</span>
                <button
                  type="button"
                  onClick={() => { void refreshOpenChatTabs(); }}
                  className="cursor-pointer text-[11px] text-muted-foreground hover:text-foreground"
                >
                  重新扫描
                </button>
              </div>
              <label className="flex cursor-pointer items-center justify-between gap-2 text-[11.5px] text-muted-foreground">
                <span>批量采集时仅保留 ChatGPT 助手回复</span>
                <Checkbox
                  checked={batchAssistantOnly}
                  onChange={(e) => setBatchAssistantOnly(e.target.checked)}
                />
              </label>
              {openChatTabs.length === 0 ? (
                <p className="text-[11px] text-muted-foreground">当前窗口未检测到其他 ChatGPT 会话标签页</p>
              ) : (
                <>
                  <div className="max-h-36 space-y-1 overflow-y-auto">
                    {openChatTabs.map((tab) => {
                      const checked = selectedTabIds.includes(tab.id);
                      return (
                        <label key={tab.id} className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1 text-xs hover:bg-muted/60">
                          <Checkbox
                            checked={checked}
                            onChange={() => setSelectedTabIds((cur) =>
                              cur.includes(tab.id) ? cur.filter((id) => id !== tab.id) : [...cur, tab.id]
                            )}
                          />
                          <span className="truncate text-foreground">{tab.title}</span>
                        </label>
                      );
                    })}
                  </div>
                  <Button
                    variant="secondary"
                    size="sm"
                    className="w-full rounded-full"
                    disabled={isExporting || !selectedTabIds.length}
                    onClick={() => { void collectSelectedTabsToCollection(); }}
                  >
                    采集选中的 {selectedTabIds.length} 个标签页加入合集
                  </Button>
                </>
              )}
            </div>

            {/* Batch URL fetch */}
            <div className="rounded-2xl border border-border bg-card p-3 space-y-2">
              <div className="text-xs font-semibold text-foreground">粘贴多个会话链接批量抓取</div>
              <p className="text-[11px] text-muted-foreground">
                每行一条 `https://chatgpt.com/c/...` 或 `/share/...` 链接，将复用当前登录态串行拉取并加入合集。
              </p>
              <textarea
                value={batchUrlsText}
                onChange={(e) => setBatchUrlsText(e.target.value)}
                rows={3}
                placeholder={"https://chatgpt.com/c/xxxx\nhttps://chatgpt.com/c/yyyy"}
                className="w-full resize-none rounded-xl border border-input bg-background p-2 font-mono text-[11px] text-foreground outline-none focus:ring-2 focus:ring-ring"
              />
              <Button
                variant="outline"
                size="sm"
                className="w-full rounded-full"
                disabled={isExporting || !batchUrlsText.trim()}
                onClick={() => { void collectUrlsToCollection(); }}
              >
                批量抓取链接加入合集
              </Button>
            </div>
          </section>
        )}
      </main>

      {/* Collapsible Export Settings Drawer */}
      {settingsOpen && (
        <section
          aria-label="导出设置"
          className="w-full shrink-0 border-t border-border bg-card px-3 py-2.5 text-xs shadow-[0_-4px_16px_rgba(0,0,0,0.06)]"
        >
          <div className="mb-2 flex items-center justify-between">
            <span className="font-semibold text-foreground">导出设置</span>
            <button
              type="button"
              onClick={() => setSettingsOpen(false)}
              className="cursor-pointer rounded-md px-1.5 py-0.5 text-muted-foreground hover:bg-secondary hover:text-foreground"
              aria-label="关闭导出设置"
            >
              ✕
            </button>
          </div>

          <div className="space-y-2.5">
            {/* Split mode segmented control */}
            <div className="space-y-1">
              <div className="text-[11px] text-muted-foreground">文件组织方式</div>
              <div className="grid grid-cols-2 gap-1 rounded-full bg-muted p-0.5">
                <button
                  type="button"
                  onClick={() => updateSettings({ splitMode: "single" })}
                  className={`cursor-pointer rounded-full px-2.5 py-1 text-[11.5px] font-medium transition-all ${
                    settings.splitMode === "single"
                      ? "bg-tab-active text-foreground shadow-xs ring-1 ring-border"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  合并单文件
                </button>
                <button
                  type="button"
                  onClick={() => updateSettings({ splitMode: "per-message" })}
                  className={`cursor-pointer rounded-full px-2.5 py-1 text-[11.5px] font-medium transition-all ${
                    settings.splitMode === "per-message"
                      ? "bg-tab-active text-foreground shadow-xs ring-1 ring-border"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  每条消息独立文件
                </button>
              </div>
            </div>

            {settings.splitMode === "per-message" && (
              <div className="space-y-2 rounded-xl border border-border bg-background/60 p-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="shrink-0 text-[11px] text-muted-foreground">文件命名</span>
                  <Select
                    className="h-7 rounded-lg pl-2.5 pr-7 text-xs"
                    value={settings.perMessageNaming}
                    onChange={(event) => updateSettings({ perMessageNaming: event.target.value as PerMessageNaming })}
                    aria-label="分文件命名规则"
                  >
                    <option value="index-title">序号 + 标题（01-标题）</option>
                    <option value="index-role">序号 + 角色（01-ChatGPT）</option>
                    <option value="title-only">仅标题</option>
                  </Select>
                </div>
                <label className="flex cursor-pointer items-center justify-between gap-2">
                  <span className="text-[11.5px] text-foreground">生成目录索引页</span>
                  <Checkbox
                    checked={settings.includeIndex}
                    onChange={(event) => updateSettings({ includeIndex: event.target.checked })}
                  />
                </label>
              </div>
            )}

            <div className="space-y-1.5 pt-0.5">
              <label className="flex cursor-pointer items-center justify-between gap-2">
                <span className="text-[11.5px] text-foreground">预览显示块级裁剪控件</span>
                <Checkbox
                  checked={settings.showBlockTrimControls}
                  onChange={(event) => updateSettings({ showBlockTrimControls: event.target.checked })}
                />
              </label>
              <label className="flex cursor-pointer items-center justify-between gap-2">
                <span className="text-[11.5px] text-foreground">预览中隐藏已排除的内容块</span>
                <Checkbox
                  checked={settings.hideExcludedBlocks}
                  onChange={(event) => updateSettings({ hideExcludedBlocks: event.target.checked })}
                />
              </label>
              <label className="flex cursor-pointer items-center justify-between gap-2">
                <span className="text-[11.5px] text-foreground">导出完成后自动重置选择</span>
                <Checkbox
                  checked={settings.resetSelectionAfterExport}
                  onChange={(event) => updateSettings({ resetSelectionAfterExport: event.target.checked })}
                />
              </label>
            </div>
          </div>
        </section>
      )}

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
        <div className="flex min-w-0 items-center gap-1.5">
          <Select
            className="min-w-0 flex-1 rounded-full pl-3.5 pr-9"
            value={format}
            disabled={isExporting}
            onChange={(event) => setFormat(event.target.value as ExportFormat)}
            aria-label="导出格式"
          >
            <option value="source-package">原始数据包（Studio 编辑）</option>
            <option value="html-package">HTML 资源包</option>
            <option value="mdx-package">MDX 资源包</option>
            <option value="markdown-package">Markdown 资源包</option>
            <option value="markdown">Markdown</option>
          </Select>
          <Button
            variant={settingsOpen || settings.splitMode === "per-message" ? "secondary" : "outline"}
            size="md"
            className="shrink-0 gap-1 rounded-full px-3 text-xs"
            disabled={isExporting}
            onClick={() => setSettingsOpen((open) => !open)}
            aria-expanded={settingsOpen}
            title="展开/收起导出设置"
          >
            <svg
              className="size-3.5 shrink-0"
              viewBox="0 0 16 16"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M2.5 4h11M2.5 8h11M2.5 12h11" />
              <circle cx="5.5" cy="4" r="1.4" fill="currentColor" />
              <circle cx="10.5" cy="8" r="1.4" fill="currentColor" />
              <circle cx="6.5" cy="12" r="1.4" fill="currentColor" />
            </svg>
            <span>{settings.splitMode === "per-message" ? "分文件" : "设置"}</span>
          </Button>
          <Button
            variant="secondary"
            size="md"
            className="shrink-0 rounded-full px-3 text-xs"
            disabled={pageBlocked || !selected.length || isExporting}
            onClick={() => { void addCurrentSelectionToCollection(); }}
            title="将当前已选消息加入多会话合集，可继续切换其他会话累加"
          >
            + 合集
          </Button>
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
