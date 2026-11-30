import { exportSelected } from "../src/core/export";
import { parsePage } from "../src/core/parser";
import { getMessagesResponse } from "../src/core/panel";
import { identifyPage } from "../src/core/page";
import { render } from "../src/core/render";
import type { ExportFormat } from "../src/core/contracts";

declare const chrome: {
  runtime: { onMessage: { addListener(listener: (message: Record<string, unknown>, sender: unknown, sendResponse: (value: unknown) => void) => void): void }; sendMessage(message: unknown): void };
};

function snapshot() {
  const parsed = parsePage({ url: window.location.href, document });
  return { parsed, response: getMessagesResponse(window.location.href, document.title, parsed.source, parsed.messages) };
}

function handleMessage(message: Record<string, unknown>, sendResponse: (value: unknown) => void): void {
  if (message.type === "GET_MESSAGES" || message.type === "REFRESH_MESSAGES") {
    if (!identifyPage(window.location.href).supported) {
      sendResponse({ ok: false, errorCode: "UNSUPPORTED_PAGE", message: "请打开 chatgpt.com 的共享对话页面" });
      return;
    }
    sendResponse(snapshot().response);
    return;
  }
  const { parsed } = snapshot();
  const ids = Array.isArray(message.selectedIds) ? message.selectedIds.filter((id): id is string => typeof id === "string") : [];
  if (message.type === "EXPORT_PREVIEW") {
    if (message.format !== "markdown" && message.format !== "html") { sendResponse({ ok: false, errorCode: "UNSUPPORTED_FORMAT" }); return; }
    sendResponse({ ok: true, content: render(parsed.messages.filter((item) => ids.includes(item.id)), message.format as ExportFormat) });
    return;
  }
  if (message.type === "EXPORT_DOWNLOAD") sendResponse(exportSelected(parsed.messages, ids, typeof message.format === "string" ? message.format : ""));
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => handleMessage(message, sendResponse));

let lastUrl = window.location.href;
const announceIfChanged = () => {
  if (window.location.href !== lastUrl) {
    lastUrl = window.location.href;
    chrome.runtime.sendMessage({ type: "MESSAGES_UPDATED", snapshot: snapshot().response });
  }
};
window.addEventListener("popstate", announceIfChanged);
window.addEventListener("hashchange", announceIfChanged);
new MutationObserver(announceIfChanged).observe(document.documentElement, { childList: true, subtree: true });
