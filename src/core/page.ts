import type { PageResult } from "./contracts";

export function identifyPage(_url: string): PageResult {
  try {
    const parsed = new URL(_url);
    const supported = parsed.protocol === "https:" && parsed.hostname === "chatgpt.com" &&
      /^\/share\/[^/]+(?:\/)?$/.test(parsed.pathname);
    return supported
      ? { supported: true, message: "" }
      : { supported: false, errorCode: "UNSUPPORTED_PAGE", message: "请打开 chatgpt.com 的共享对话页面" };
  } catch {
    return { supported: false, errorCode: "UNSUPPORTED_PAGE", message: "请打开 chatgpt.com 的共享对话页面" };
  }
}
