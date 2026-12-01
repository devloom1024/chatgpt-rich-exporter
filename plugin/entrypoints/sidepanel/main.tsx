import { createElement, useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import { downloadExportAsync } from "../../src/core/export";
import type { ExportFormat, Message, MessagesErrorResponse, MessagesResponse, ExportResult } from "../../src/core/contracts";
import { orderedSelectedIds, reconcileSnapshot } from "../../src/core/panel";
import { identifyPage } from "../../src/core/page";

declare const chrome: {
  tabs: { query(query: { active: boolean; currentWindow: boolean }, callback: (tabs: Array<{ id?: number; url?: string }>) => void): void; sendMessage(tabId: number, message: unknown, callback: (response: unknown) => void): void };
  runtime: { lastError?: { message?: string }; onMessage: { addListener(listener: (message: unknown) => void): void; removeListener(listener: (message: unknown) => void): void } };
  downloads: { download(options: { url: string; filename: string; saveAs: boolean }, callback?: (id?: number) => void): void };
};

const h = createElement;
const isErrorResponse = (value: unknown): value is MessagesErrorResponse => Boolean(value && typeof value === "object" && (value as { ok?: boolean }).ok === false && "errorCode" in value);
const sourceLabel = (source: MessagesResponse["source"]) => source === "embedded-json" ? "内嵌 JSON" : source === "dom" ? "DOM 降级" : "无消息";
const errorLabel = (code: string) => ({ UNSUPPORTED_PAGE: "请打开 chatgpt.com 的共享对话页面", NO_MESSAGES: "未识别到共享对话消息", PARSE_FAILED: "解析共享对话失败，请刷新后重试", CONTENT_DISCONNECTED: "页面连接已断开，请重新连接", DOWNLOAD_FAILED: "下载失败，请重试", NO_SELECTION: "请先选择消息", EMPTY_EXPORT: "选中的消息没有可导出的内容", UNSUPPORTED_FORMAT: "不支持当前导出格式", STALE_SELECTION: "当前页面消息已更新，请重新选择" }[code] || code);

function activeTabMessage(message: unknown): Promise<unknown> {
  if (typeof chrome === "undefined" || !chrome.tabs) return Promise.resolve({ ok: false, errorCode: "CONTENT_DISCONNECTED", message: errorLabel("CONTENT_DISCONNECTED") });
  return new Promise((resolve) => chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    const tab = tabs[0];
    const id = tab?.id;
    if (id == null) { resolve({ ok: false, errorCode: "CONTENT_DISCONNECTED", message: errorLabel("CONTENT_DISCONNECTED") }); return; }
    const page = tab.url ? identifyPage(tab.url) : { supported: false, message: errorLabel("UNSUPPORTED_PAGE") };
    if (!page.supported) { resolve({ ok: false, errorCode: "UNSUPPORTED_PAGE", message: page.message }); return; }
    try {
      chrome.tabs.sendMessage(id, message, (response) => {
        const runtimeError = chrome.runtime.lastError;
        resolve(runtimeError ? { ok: false, errorCode: "CONTENT_DISCONNECTED", message: runtimeError.message || errorLabel("CONTENT_DISCONNECTED") } : response);
      });
    } catch (error) { resolve({ ok: false, errorCode: "CONTENT_DISCONNECTED", message: error instanceof Error ? error.message : errorLabel("CONTENT_DISCONNECTED") }); }
  }));
}

function summaryMessages(response: MessagesResponse): Message[] { return response.summaries.map((summary) => ({ ...summary, blocks: summary.excerpt ? [{ type: "text" as const, value: summary.excerpt }] : [] })); }

function App() {
  const [response, setResponse] = useState<MessagesResponse | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [format, setFormat] = useState<ExportFormat>("markdown");
  const [notice, setNotice] = useState("");
  const [preview, setPreview] = useState("");
  const [pageBlocked, setPageBlocked] = useState(false);
  const messages = useMemo<Message[]>(() => response ? summaryMessages(response) : [], [response]);
  const applyResponse = (value: unknown) => {
    if (isErrorResponse(value)) {
      setNotice(value.errorCode);
      setPageBlocked(true);
      return;
    }
    if (!value || typeof value !== "object" || !("messageIds" in value)) { setNotice("CONTENT_DISCONNECTED"); return; }
    const next = value as MessagesResponse;
    const reconciled = reconcileSnapshot({ messages, selectedIds: selected }, summaryMessages(next));
    setResponse(next);
    setSelected(reconciled.selectedIds);
    setPageBlocked(false);
    setNotice(reconciled.notice === "PARTIAL_SELECTION_INVALIDATED" ? "PARTIAL_SELECTION_INVALIDATED" : "");
  };
  const refresh = () => { setNotice(""); void activeTabMessage({ type: "REFRESH_MESSAGES" }).then(applyResponse); };
  useEffect(() => { void activeTabMessage({ type: "GET_MESSAGES" }).then(applyResponse); }, []);
  useEffect(() => {
    const listener = (message: unknown) => { if (message && typeof message === "object" && (message as { type?: string }).type === "MESSAGES_UPDATED") applyResponse((message as { snapshot: unknown }).snapshot); };
    if (typeof chrome !== "undefined" && chrome.runtime?.onMessage) { chrome.runtime.onMessage.addListener(listener); return () => chrome.runtime.onMessage.removeListener(listener); }
  }, [messages, selected]);
  const ids = response?.messageIds || [];
  const toggle = (id: string) => setSelected((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id]);
  useEffect(() => {
    if (!selected.length || pageBlocked) { setPreview(pageBlocked ? "页面暂时不可用，请刷新/重连" : ""); return; }
    void activeTabMessage({ type: "EXPORT_PREVIEW", selectedIds: orderedSelectedIds({ messages, selectedIds: selected }), format: "html" }).then((value) => {
      if (value && typeof value === "object" && "content" in value) setPreview(String((value as { content: string }).content));
      else if (isErrorResponse(value)) setNotice(value.errorCode); else setNotice("PARSE_FAILED");
    });
  }, [selected, format, response, pageBlocked]);
  const download = async () => {
    const value = await activeTabMessage({ type: "EXPORT_DOWNLOAD", selectedIds: orderedSelectedIds({ messages, selectedIds: selected }), format });
    const result = (value && typeof value === "object" ? value : { ok: false, errorCode: "DOWNLOAD_FAILED" }) as ExportResult;
    const downloaded = await downloadExportAsync(result, async (content, mime, extension) => {
      let url = "";
      try {
        const blobContent: BlobPart = result.ok && result.encoding === "base64"
          ? base64ToBytes(content) as unknown as BlobPart
          : content;
        url = URL.createObjectURL(new Blob([blobContent], { type: mime }));
        await new Promise<void>((resolve, reject) => {
          try {
            chrome.downloads.download({ url, filename: `chatgpt-shared-conversation.${extension}`, saveAs: true }, () => {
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
  return h("main", { className: "panel" }, h("style", null, `body{margin:0;font:14px system-ui;color:#17202a;background:#f7f8fa}.panel{padding:16px}.toolbar{display:flex;gap:8px;align-items:center;margin:12px 0;flex-wrap:wrap}.messages{display:grid;gap:8px}.message{background:#fff;border:1px solid #dde2e8;border-radius:8px;padding:10px}.excerpt{display:block;color:#59636e;margin:6px 0 0 22px}.preview{width:100%;height:42vh;border:1px solid #dde2e8;border-radius:8px;background:#fff}.error{color:#b42318}.meta{color:#59636e;font-size:12px}`), h("h1", null, "共享对话导出"), response && h("p", { className: "meta" }, response.title, " · ", sourceLabel(response.source)), notice && h("p", { className: "error" }, displayNotice), h("div", { className: "toolbar" }, h("button", { onClick: refresh }, "刷新/重连"), h("button", { onClick: () => setSelected(ids) }, "全选"), h("button", { onClick: () => setSelected([]) }, "清空"), h("select", { value: format, onChange: (event: Event) => setFormat((event.target as HTMLSelectElement).value as ExportFormat) }, h("option", { value: "markdown" }, "Markdown"), h("option", { value: "markdown-package" }, "Markdown 资源包"), h("option", { value: "mdx-package" }, "MDX 资源包"), h("option", { value: "html" }, "HTML")), h("button", { disabled: pageBlocked || !selected.length, onClick: download }, "导出")), h("section", { className: "messages" }, response?.summaries.map((summary) => h("label", { className: "message", key: summary.id }, h("input", { type: "checkbox", checked: selected.includes(summary.id), onChange: () => toggle(summary.id) }), ` ${summary.label} · ${summary.role} · ${summary.id}`, summary.excerpt && h("span", { className: "excerpt" }, summary.excerpt)))), h("h2", null, "预览"), h("iframe", { className: "preview", title: "选中消息预览", sandbox: "", srcDoc: preview || "<p>请选择消息</p>" }));
}

function base64ToBytes(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

createRoot(document.getElementById("root")!).render(h(App, null));
