import { defineContentScript } from "wxt/utils/define-content-script";
import { exportSelected } from "../src/core/export";
import { parsePage } from "../src/core/parser";
import { getMessagesResponse } from "../src/core/panel";
import { identifyPage } from "../src/core/page";
import { render } from "../src/core/render";
import type { ExportFormat, MessagesErrorResponse } from "../src/core/contracts";

declare const chrome: {
  runtime: { onMessage: { addListener(listener: (message: Record<string, unknown>, sender: unknown, sendResponse: (value: unknown) => void) => void): void }; sendMessage(message: unknown): void };
};

export default defineContentScript({
  matches: ["https://chatgpt.com/share/*"],
  runAt: "document_idle",
  main() {
    const snapshot = () => {
      const parsed = parsePage({ url: window.location.href, document });
      return { parsed, response: getMessagesResponse(window.location.href, document.title, parsed.source, parsed.messages) };
    };
    const parseErrorResponse = (errorCode: "NO_MESSAGES" | "PARSE_FAILED"): MessagesErrorResponse => ({ ok: false, errorCode, message: errorCode === "NO_MESSAGES" ? "未识别到共享对话消息" : "解析共享对话失败，请刷新后重试" });
    const handleMessage = (message: Record<string, unknown>, sendResponse: (value: unknown) => void): void => {
      if (message.type === "GET_MESSAGES" || message.type === "REFRESH_MESSAGES") {
        if (!identifyPage(window.location.href).supported) { sendResponse({ ok: false, errorCode: "UNSUPPORTED_PAGE", message: "请打开 chatgpt.com 的共享对话页面" }); return; }
        const current = snapshot();
        sendResponse(current.parsed.errorCode ? parseErrorResponse(current.parsed.errorCode) : current.response);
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
    };
    chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => handleMessage(message, sendResponse));
    let lastUrl = window.location.href;
    let lastSnapshotKey = "";
    const announceIfChanged = () => {
      const current = snapshot();
      const key = JSON.stringify({ url: window.location.href, errorCode: current.parsed.errorCode, ids: current.response.messageIds, labels: current.response.summaries.map((summary) => summary.label) });
      if (window.location.href !== lastUrl || key !== lastSnapshotKey) {
        lastUrl = window.location.href;
        lastSnapshotKey = key;
        chrome.runtime.sendMessage({ type: "MESSAGES_UPDATED", snapshot: current.parsed.errorCode ? parseErrorResponse(current.parsed.errorCode) : current.response });
      }
    };
    window.addEventListener("popstate", announceIfChanged);
    window.addEventListener("hashchange", announceIfChanged);
    new MutationObserver(announceIfChanged).observe(document.documentElement, { childList: true, subtree: true, characterData: true });
  }
});
