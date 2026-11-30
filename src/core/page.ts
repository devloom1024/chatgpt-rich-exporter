import type { PageResult } from "./contracts";

export function identifyPage(_url: string): PageResult {
  return {
    supported: false,
    errorCode: "UNSUPPORTED_PAGE",
    message: "请打开 chatgpt.com 的共享对话页面"
  };
}
