import { defineContentScript } from "wxt/utils/define-content-script";
import { handlePageRequestAsync, isPageRequest, observePage } from "../src/extension/page-session";

declare const chrome: {
  runtime: {
    onMessage: {
      addListener(
        listener: (message: unknown, sender: unknown, sendResponse: (value: unknown) => void) => boolean | void
      ): void;
    };
    sendMessage(message: unknown): void;
  };
};

const CONTENT_FLAG = "__chatgptExporterContentInitialized__";

export default defineContentScript({
  matches: ["https://chatgpt.com/*"],
  runAt: "document_idle",
  main() {
    const globalWindow = window as unknown as Record<string, unknown>;
    if (globalWindow[CONTENT_FLAG]) return;
    globalWindow[CONTENT_FLAG] = true;

    chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
      if (!isPageRequest(message)) return undefined;
      void handlePageRequestAsync(message, document, window.location.href).then((response) => {
        sendResponse(response);
      });
      return true;
    });
    observePage(document, () => window.location.href, (snapshot) => {
      try {
        chrome.runtime.sendMessage({ type: "MESSAGES_UPDATED", snapshot });
      } catch {
        // Side panel may not be open.
      }
    });
  }
});
