import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { Badge, Button, Checkbox, Select } from "../../src/components/ui";
import { downloadExportAsync } from "../../src/core/export";
import type {
  ConversationDocument,
  ExportFormat,
  ExportResult,
  Message,
  MessageRole,
  MessagesErrorResponse,
  MessagesResponse
} from "../../src/core/contracts";
import { orderedSelectedIds, reconcileSnapshot } from "../../src/core/panel";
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

function sanitizeFilename(title: string | undefined, extension: string): string {
  const cleaned = (title || "")
    .replace(/[\\/:*?"<>|\x00-\x1f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
  return `${cleaned || "chatgpt-conversation"}.${extension}`;
}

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
        (maybePromise as Promise<unknown>).then(() => { if (!settled) { settled = true; resolve(); } }, (err) => { if (!settled) { settled = true; reject(err); } });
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

  // Tab was likely already open before extension install/reload: dynamically inject content script and retry once.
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

function summaryMessages(response: MessagesResponse): Message[] {
  return response.summaries.map((summary) => ({
    ...summary,
    blocks: summary.excerpt ? [{ type: "text" as const, value: summary.excerpt }] : []
  }));
}

function App() {
  const [response, setResponse] = useState<MessagesResponse | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [format, setFormat] = useState<ExportFormat>("html");
  const [activeTab, setActiveTab] = useState<"messages" | "preview">("messages");
  const [notice, setNotice] = useState("");
  const [previewDoc, setPreviewDoc] = useState<ConversationDocument | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [pageBlocked, setPageBlocked] = useState(false);
  const [loading, setLoading] = useState(true);
  const [sandboxReady, setSandboxReady] = useState(false);

  const activeTabIdRef = useRef<number | undefined>(undefined);
  const lastUrlRef = useRef<string>("");
  const sandboxRef = useRef<HTMLIFrameElement | null>(null);
  const messages = useMemo<Message[]>(() => response ? summaryMessages(response) : [], [response]);

  const sandboxUrl = useMemo(() => {
    if (typeof chrome !== "undefined" && chrome.runtime?.getURL) {
      return chrome.runtime.getURL("sandbox.html");
    }
    return "./sandbox.html";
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
    const switchedConversation = Boolean(lastUrlRef.current && lastUrlRef.current !== next.url);
    lastUrlRef.current = next.url;

    setResponse(next);
    setPageBlocked(false);

    if (switchedConversation) {
      setSelected([]);
      setPreviewDoc(null);
      setNotice("");
      setActiveTab("messages");
      return;
    }

    setSelected((currentSelected) => {
      const reconciled = reconcileSnapshot({ messages: summaryMessages(next), selectedIds: currentSelected }, summaryMessages(next));
      setNotice(reconciled.notice === "PARTIAL_SELECTION_INVALIDATED" ? "PARTIAL_SELECTION_INVALIDATED" : "");
      return reconciled.selectedIds;
    });
  }, []);

  const loadMessages = useCallback((type: "GET_MESSAGES" | "REFRESH_MESSAGES") => {
    setLoading(true);
    setNotice("");
    void activeTabMessage({ type }).then(({ tabId, value }) => {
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

  const download = async () => {
    const { value } = await activeTabMessage({
      type: "EXPORT_DOWNLOAD",
      selectedIds: orderedSelectedIds({ messages, selectedIds: selected }),
      format
    });
    const result = (value && typeof value === "object" ? value : { ok: false, errorCode: "DOWNLOAD_FAILED" }) as ExportResult;
    const downloaded = await downloadExportAsync(result, async (content, mime, extension) => {
      let url = "";
      try {
        const blobContent: BlobPart = result.ok && result.encoding === "base64" ? base64ToBytes(content) as unknown as BlobPart : content;
        url = URL.createObjectURL(new Blob([blobContent], { type: mime }));
        await new Promise<void>((resolve, reject) => {
          try {
            chrome.downloads.download({ url, filename: sanitizeFilename(response?.title, extension), saveAs: true }, () => {
              const runtimeError = chrome.runtime.lastError;
              runtimeError ? reject(new Error(runtimeError.message || "downloads.download failed")) : resolve();
            });
          } catch (error) { reject(error); }
        });
      } finally { if (url) URL.revokeObjectURL(url); }
    });
    if (!downloaded.ok) setNotice(downloaded.errorCode); else setNotice("");
  };

  const displayNotice = notice === "PARTIAL_SELECTION_INVALIDATED" ? "部分选择已失效" : errorLabel(notice);
  const totalCount = response?.messageIds.length ?? 0;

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
        <div className="mt-2.5 grid w-full grid-cols-2 gap-1 rounded-full bg-muted p-0.5 lg:hidden" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "messages"}
            onClick={() => setActiveTab("messages")}
            className={`cursor-pointer truncate rounded-full px-2.5 py-1.5 text-xs font-medium transition-colors ${
              activeTab === "messages"
                ? "bg-secondary text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            消息列表{totalCount > 0 ? ` (${totalCount})` : ""}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "preview"}
            onClick={() => setActiveTab("preview")}
            className={`cursor-pointer truncate rounded-full px-2.5 py-1.5 text-xs font-medium transition-colors ${
              activeTab === "preview"
                ? "bg-secondary text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            交互预览{selected.length > 0 ? ` (${selected.length})` : ""}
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
          <div className="flex w-full shrink-0 items-center justify-between gap-2 border-b border-border bg-card/60 px-3 py-1.5">
            <div className="flex items-center gap-1">
              <Button
                variant="ghost"
                size="sm"
                disabled={!totalCount}
                onClick={() => setSelected(response?.messageIds || [])}
              >
                全选
              </Button>
              <Button
                variant="ghost"
                size="sm"
                disabled={!selected.length}
                onClick={() => setSelected([])}
              >
                清空
              </Button>
            </div>
            <span className="shrink-0 text-[11px] text-muted-foreground">
              已选 {selected.length} / {totalCount}
            </span>
          </div>

          <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto overflow-x-hidden p-2.5">
            {response?.summaries.map((summary, index) => {
              const checked = selected.includes(summary.id);
              const isAssistant = summary.role === "assistant";
              return (
                <label
                  key={summary.id}
                  className={`flex cursor-pointer items-start gap-2.5 rounded-2xl border p-2.5 transition-colors ${
                    checked
                      ? "border-ring/45 bg-secondary"
                      : "border-border bg-muted/40 hover:border-input hover:bg-secondary/60"
                  }`}
                >
                  <Checkbox
                    className="mt-0.5"
                    checked={checked}
                    onChange={() =>
                      setSelected((current) =>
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
                            ? "bg-primary/10 text-foreground"
                            : "bg-secondary text-muted-foreground"
                        }`}
                      >
                        {roleDisplay(summary.role)}
                      </span>
                      {summary.hasInteractive && (
                        <Badge className="ml-auto">可交互</Badge>
                      )}
                    </span>
                    {summary.excerpt && (
                      <span className="mt-1 block line-clamp-2 text-xs leading-5 text-muted-foreground">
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

        {/* Interactive MV3 sandbox preview pane (kept mounted to preserve warm iframe) */}
        <section
          aria-label="可视化预览"
          className={`${activeTab === "preview" ? "flex" : "hidden"} min-h-0 w-full flex-1 flex-col bg-background lg:flex`}
        >
          <div className="flex w-full shrink-0 items-center justify-between gap-2 border-b border-border bg-card/60 px-3 py-1.5">
            <span className="truncate text-xs font-medium text-foreground">交互预览</span>
            <span className="shrink-0 text-[11px] text-muted-foreground">
              {previewLoading ? "渲染中…" : selected.length > 0 ? `已选 ${selected.length} 条` : "未选择消息"}
            </span>
          </div>
          <iframe
            ref={sandboxRef}
            src={sandboxUrl}
            onLoad={() => {
              setSandboxReady(true);
              if (previewDoc && selected.length && !pageBlocked) {
                postToSandbox(previewDoc);
              }
            }}
            title="选中消息交互预览"
            className="min-h-0 w-full flex-1 border-0 bg-background"
          />
        </section>
      </main>

      {/* Fixed bottom export footer */}
      <footer className="w-full shrink-0 border-t border-border bg-card px-3 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <Select
            className="min-w-0 flex-1 rounded-full px-3"
            value={format}
            onChange={(event) => setFormat(event.target.value as ExportFormat)}
            aria-label="导出格式"
          >
            <option value="html">HTML（支持交互）</option>
            <option value="mdx-package">MDX</option>
            <option value="markdown">Markdown</option>
            <option value="markdown-package">Markdown 资源包</option>
          </Select>
          <Button
            className="shrink-0 rounded-full px-4"
            disabled={pageBlocked || !selected.length}
            onClick={download}
          >
            导出{selected.length > 0 ? ` (${selected.length})` : ""}
          </Button>
        </div>
      </footer>
    </div>
  );
}

function base64ToBytes(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

createRoot(document.getElementById("root")!).render(<App />);
