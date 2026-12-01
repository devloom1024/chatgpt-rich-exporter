import { defineContentScript } from "wxt/utils/define-content-script";
import { handlePageRequest, observePage } from "../src/extension/page-session";

declare const chrome: {
  runtime: { onMessage: { addListener(listener: (message: Record<string, unknown>, sender: unknown, sendResponse: (value: unknown) => void) => void): void }; sendMessage(message: unknown): void };
};

export default defineContentScript({
  matches: ["https://chatgpt.com/share/*"],
  runAt: "document_idle",
  main() {
    chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
      const response = handlePageRequest(message, document, window.location.href);
      if (response !== undefined) sendResponse(response);
    });
    observePage(document, () => window.location.href, (snapshot) => chrome.runtime.sendMessage({ type: "MESSAGES_UPDATED", snapshot }));
  }
});
