import type { PageResult } from "./contracts";

const UNSUPPORTED_MESSAGE = "请打开 chatgpt.com 的对话页面";

export function identifyPage(url: string): PageResult {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" || parsed.hostname !== "chatgpt.com") {
      return { supported: false, pageType: "unsupported", errorCode: "UNSUPPORTED_PAGE", message: UNSUPPORTED_MESSAGE };
    }

    const pathname = parsed.pathname.replace(/\/+$/, "") || "/";

    // Share pages: /share/<id> or /share/e/<id>
    if (pathname === "/share" || pathname === "/share/e") {
      return { supported: false, pageType: "unsupported", errorCode: "UNSUPPORTED_PAGE", message: UNSUPPORTED_MESSAGE };
    }
    const shareMatch = /^\/share\/(?:e\/)?([^/]+)$/.exec(pathname);
    if (shareMatch?.[1]) {
      return {
        supported: true,
        adapterId: "chatgpt",
        provider: "chatgpt",
        pageType: "share",
        shareId: decodeURIComponent(shareMatch[1]),
        message: ""
      };
    }

    // Standard & GPT/Project conversation pages: /c/<id> or /g/<gptId>/c/<id>
    if (pathname === "/c" || /^\/g\/[^/]+\/c$/.test(pathname)) {
      return { supported: false, pageType: "unsupported", errorCode: "UNSUPPORTED_PAGE", message: UNSUPPORTED_MESSAGE };
    }
    const conversationMatch = /^(?:\/g\/[^/]+)?\/c\/([^/]+)$/.exec(pathname);
    if (conversationMatch?.[1]) {
      return {
        supported: true,
        adapterId: "chatgpt",
        provider: "chatgpt",
        pageType: "conversation",
        conversationId: decodeURIComponent(conversationMatch[1]),
        message: ""
      };
    }

    // Non-conversation pages on chatgpt.com (auth/admin)
    if (/^\/(?:auth|admin)(?:\/|$)/.test(pathname)) {
      return { supported: false, pageType: "unsupported", errorCode: "UNSUPPORTED_PAGE", message: UNSUPPORTED_MESSAGE };
    }

    // Home, temporary chat, GPT/Project landing pages (may contain live messages or be empty)
    return { supported: true, adapterId: "chatgpt", provider: "chatgpt", pageType: "home", message: "" };
  } catch {
    return { supported: false, pageType: "unsupported", errorCode: "UNSUPPORTED_PAGE", message: UNSUPPORTED_MESSAGE };
  }
}
