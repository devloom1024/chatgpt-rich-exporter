import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { Badge, Button, Card, Checkbox, Select } from "../../src/components/ui";
import { downloadExportAsync } from "../../src/core/export";
import type { ExportFormat, ExportResult, Message, MessagesErrorResponse, MessagesResponse } from "../../src/core/contracts";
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
    onMessage: {
      addListener(listener: (message: unknown, sender?: { tab?: { id?: number } }) => void): void;
      removeListener(listener: (message: unknown, sender?: { tab?: { id?: number } }) => void): void;
    };
  };
  downloads: { download(options: { url: string; filename: string; saveAs: boolean }, callback?: (id?: number) => void): void };
};

const isErrorResponse = (value: unknown): value is MessagesErrorResponse => Boolean(value && typeof value === "object" && (value as { ok?: boolean }).ok === false && "errorCode" in value);

const sourceLabel = (source: MessagesResponse["source"]) =>
  source === "api-json" ? "会话 JSON 接口"
    : source === "embedded-json" ? "内嵌 JSON"
      : source === "dom" ? "DOM 降级"
        : "无消息";

const sourceDetail = (source: MessagesResponse["source"]) =>
  source === "api-json" ? "来自 ChatGPT 会话 JSON 接口（含完整历史与交互组件元数据）"
    : source === "embedded-json" ? "来自页面内嵌状态 JSON"
      : "来自页面 DOM 降级解析";

const errorLabel = (code: string) => ({
  UNSUPPORTED_PAGE: "请打开 chatgpt.com 的对话页面",
  NO_MESSAGES: "当前页面未识别到对话消息",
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

function activeTabMessage(message: unknown): Promise<{ tabId?: number; value: unknown }> {
  if (typeof chrome === "undefined" || !chrome.tabs) {
    return Promise.resolve({ value: { ok: false, errorCode: "CONTENT_DISCONNECTED", message: errorLabel("CONTENT_DISCONNECTED") } });
  }
  return new Promise((resolve) => chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    const tab = tabs[0];
    const id = tab?.id;
    if (id == null) {
      resolve({ value: { ok: false, errorCode: "CONTENT_DISCONNECTED", message: errorLabel("CONTENT_DISCONNECTED") } });
      return;
    }
    const page = tab.url ? identifyPage(tab.url) : { supported: false, message: errorLabel("UNSUPPORTED_PAGE") };
    if (!page.supported) {
      resolve({ tabId: id, value: { ok: false, errorCode: "UNSUPPORTED_PAGE", message: page.message } });
      return;
    }
    try {
      chrome.tabs.sendMessage(id, message, (response) => {
        const runtimeError = chrome.runtime.lastError;
        resolve({
          tabId: id,
          value: runtimeError ? { ok: false, errorCode: "CONTENT_DISCONNECTED", message: runtimeError.message || errorLabel("CONTENT_DISCONNECTED") } : response
        });
      });
    } catch (error) {
      resolve({
        tabId: id,
        value: { ok: false, errorCode: "CONTENT_DISCONNECTED", message: error instanceof Error ? error.message : errorLabel("CONTENT_DISCONNECTED") }
      });
    }
  }));
}

function summaryMessages(response: MessagesResponse): Message[] {
  return response.summaries.map((summary) => ({ ...summary, blocks: summary.excerpt ? [{ type: "text" as const, value: summary.excerpt }] : [] }));
}

function App() {
  const [response, setResponse] = useState<MessagesResponse | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [format, setFormat] = useState<ExportFormat>("markdown");
  const [notice, setNotice] = useState("");
  const [preview, setPreview] = useState("");
  const [pageBlocked, setPageBlocked] = useState(false);
  const [loading, setLoading] = useState(true);
  const activeTabIdRef = useRef<number | undefined>(undefined);
  const lastUrlRef = useRef<string>("");
  const messages = useMemo<Message[]>(() => response ? summaryMessages(response) : [], [response]);

  const applyResponse = useCallback((value: unknown) => {
    setLoading(false);
    if (isErrorResponse(value)) {
      setNotice(value.errorCode);
      setPageBlocked(true);
      if (value.errorCode === "UNSUPPORTED_PAGE" || value.errorCode === "NO_MESSAGES") {
        setResponse(null);
        setSelected([]);
        setPreview("");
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
      setPreview("");
      setNotice("");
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
      setPreview(pageBlocked ? "页面暂时不可用，请刷新/重连" : "");
      return;
    }
    void activeTabMessage({ type: "EXPORT_PREVIEW", selectedIds: orderedSelectedIds({ messages, selectedIds: selected }), format: "html" }).then(({ value }) => {
      if (value && typeof value === "object" && "content" in value) setPreview(String((value as { content: string }).content));
      else if (isErrorResponse(value)) setNotice(value.errorCode);
      else setNotice("PARSE_FAILED");
    });
  }, [selected, format, response, pageBlocked, messages]);

  const download = async () => {
    const { value } = await activeTabMessage({ type: "EXPORT_DOWNLOAD", selectedIds: orderedSelectedIds({ messages, selectedIds: selected }), format });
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
  return <main className="min-h-screen bg-muted p-4 text-foreground">
    <div className="mx-auto flex max-w-2xl flex-col gap-4">
      <header className="flex items-start justify-between gap-3">
        <div><h1 className="text-xl font-semibold tracking-tight">ChatGPT 对话导出</h1><p className="mt-1 text-xs text-muted-foreground">支持普通会话、项目会话与共享链接，导出 Markdown、资源包、MDX 或 HTML</p></div>
        {response && <Badge>{sourceLabel(response.source)} · {response.messageIds.length} 条消息</Badge>}
      </header>
      {response && <Card className="p-4"><p className="truncate text-sm font-medium">{response.title}</p><p className="mt-1 text-xs text-muted-foreground">{sourceDetail(response.source)}</p></Card>}
      {notice && <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">{displayNotice}</div>}
      <Card className="p-3"><div className="flex flex-wrap items-center gap-2"><Button variant="outline" onClick={refresh}>刷新/重连</Button><Button variant="ghost" onClick={() => setSelected(response?.messageIds || [])}>全选</Button><Button variant="ghost" onClick={() => setSelected([])}>清空</Button><Select value={format} onChange={(event) => setFormat(event.target.value as ExportFormat)} aria-label="导出格式"><option value="markdown">Markdown</option><option value="markdown-package">Markdown 资源包</option><option value="mdx-package">MDX 资源包</option><option value="html">交互式 HTML</option><option value="html-static">静态 HTML</option></Select><Button className="ml-auto" disabled={pageBlocked || !selected.length} onClick={download}>导出</Button></div></Card>
      <section className="grid gap-2" aria-label="消息选择">
        {response?.summaries.map((summary) => <label key={summary.id} className="group flex cursor-pointer items-start gap-3 rounded-lg border border-border bg-card p-3 shadow-sm transition-colors hover:border-ring/50 hover:bg-accent/40"><Checkbox checked={selected.includes(summary.id)} onChange={() => setSelected((current) => current.includes(summary.id) ? current.filter((item) => item !== summary.id) : [...current, summary.id])} /><span className="min-w-0 flex-1"><span className="flex flex-wrap gap-x-2 text-sm font-medium"><span>{summary.label}</span><span className="text-muted-foreground">{summary.role}</span></span>{summary.excerpt && <span className="mt-1 block line-clamp-2 text-xs leading-5 text-muted-foreground">{summary.excerpt}</span>}</span></label>)}
        {!response && loading && <Card className="p-6 text-center text-sm text-muted-foreground">正在读取当前对话…</Card>}
      </section>
      <section><div className="mb-2 flex items-center justify-between"><h2 className="text-sm font-semibold">可视化预览</h2><span className="text-xs text-muted-foreground">{selected.length} 条已选择</span></div><iframe className="h-[42vh] min-h-72 w-full rounded-xl border border-border bg-background shadow-sm" title="选中消息预览" sandbox="allow-scripts" srcDoc={preview || "<p style='font:14px system-ui;padding:16px;color:#64748b'>请选择消息</p>"} /></section>
    </div>
  </main>;
}

function base64ToBytes(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

createRoot(document.getElementById("root")!).render(<App />);
