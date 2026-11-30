import { createElement, useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import { exportSelected } from "../../src/core/export";
import type { Message, MessagesResponse, ExportFormat } from "../../src/core/contracts";
import { orderedSelectedIds } from "../../src/core/panel";
import { render } from "../../src/core/render";

declare const chrome: {
  tabs: { query(query: { active: boolean; currentWindow: boolean }, callback: (tabs: Array<{ id?: number }>) => void): void; sendMessage(tabId: number, message: unknown, callback: (response: unknown) => void): void };
  downloads: { download(options: { url: string; filename: string; saveAs: boolean }, callback?: () => void): void };
};

const h = createElement;
function activeTabMessage(message: unknown): Promise<unknown> {
  if (typeof chrome === "undefined" || !chrome.tabs) return Promise.resolve({ ok: false, errorCode: "CONTENT_DISCONNECTED" });
  return new Promise((resolve) => chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    const id = tabs[0]?.id;
    if (id == null) { resolve({ ok: false, errorCode: "CONTENT_DISCONNECTED" }); return; }
    chrome.tabs.sendMessage(id, message, resolve);
  }));
}

function App() {
  const [response, setResponse] = useState<MessagesResponse | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [format, setFormat] = useState<ExportFormat>("markdown");
  const [notice, setNotice] = useState("");
  const [preview, setPreview] = useState("");
  const messages = useMemo<Message[]>(() => (response as MessagesResponse & { messages?: Message[] })?.messages || [], [response]);
  useEffect(() => { void activeTabMessage({ type: "GET_MESSAGES" }).then((value) => {
    if (value && typeof value === "object" && "messageIds" in value) setResponse(value as MessagesResponse);
    else setNotice("请打开 chatgpt.com 的共享对话页面");
  }); }, []);
  const ids = response?.messageIds || [];
  const toggle = (id: string) => setSelected((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id]);
  useEffect(() => {
    if (!selected.length) { setPreview(""); return; }
    void activeTabMessage({ type: "EXPORT_PREVIEW", selectedIds: selected, format }).then((value) => {
      if (value && typeof value === "object" && "content" in value) setPreview(String((value as { content: string }).content));
      else setNotice("预览失败，请刷新后重试");
    });
  }, [selected, format]);
  const download = async () => {
    const value = await activeTabMessage({ type: "EXPORT_DOWNLOAD", selectedIds: selected, format });
    if (!value || typeof value !== "object" || !(value as { ok?: boolean }).ok) { setNotice("导出失败，请重试"); return; }
    const result = value as { content: string; mime: string; extension: string };
    const url = URL.createObjectURL(new Blob([result.content], { type: result.mime }));
    chrome.downloads.download({ url, filename: `chatgpt-shared-conversation.${result.extension}`, saveAs: true }, () => URL.revokeObjectURL(url));
  };
  return h("main", { className: "panel" }, h("style", null, `body{margin:0;font:14px system-ui;color:#17202a;background:#f7f8fa}.panel{padding:16px}.toolbar{display:flex;gap:8px;align-items:center;margin:12px 0}.messages{display:grid;gap:8px}.message{background:#fff;border:1px solid #dde2e8;border-radius:8px;padding:10px}.preview{white-space:pre-wrap;background:#fff;border:1px solid #dde2e8;border-radius:8px;padding:12px;max-height:40vh;overflow:auto}.error{color:#b42318}`), h("h1", null, "共享对话导出"), notice && h("p", { className: "error" }, notice), h("div", { className: "toolbar" }, h("button", { onClick: () => setSelected(ids) }, "全选"), h("button", { onClick: () => setSelected([]) }, "清空"), h("select", { value: format, onChange: (event: Event) => setFormat((event.target as HTMLSelectElement).value as ExportFormat) }, h("option", { value: "markdown" }, "Markdown"), h("option", { value: "html" }, "HTML")), h("button", { disabled: !selected.length, onClick: download }, "导出")), h("section", { className: "messages" }, ids.map((id, index) => h("label", { className: "message", key: id }, h("input", { type: "checkbox", checked: selected.includes(id), onChange: () => toggle(id) }), ` 消息 ${index + 1} · ${id}`))), h("h2", null, "预览"), h("pre", { className: "preview" }, preview || "请选择消息"));
}

createRoot(document.getElementById("root")!).render(h(App, null));
