import type { MessagesErrorResponse, MessagesResponse } from "../core/contracts";
import { createConversationDocument } from "../core/document";
import { exportDocumentSelected } from "../core/export";
import { parsePage } from "../core/parser";
import { identifyPage } from "../core/page";
import { getMessagesResponse } from "../core/panel";
import { renderSnapshotHtml } from "../core/snapshot";

export type PageResponse = MessagesResponse | MessagesErrorResponse;

export function readPage(document: Document, url: string) {
  const page = identifyPage(url);
  const parsed = page.supported ? parsePage({ document, url }) : { source: "none" as const, messages: [] };
  const errorCode = !page.supported ? "UNSUPPORTED_PAGE" : parsed.errorCode;
  const response: PageResponse = errorCode ? {
    ok: false, errorCode,
    message: errorCode === "UNSUPPORTED_PAGE" ? page.message : errorCode === "NO_MESSAGES" ? "未识别到共享对话消息" : "解析共享对话失败，请刷新后重试"
  } : {
    ...getMessagesResponse(url, document.title, parsed.source, parsed.messages),
    revision: hash(JSON.stringify(parsed.messages))
  };
  return { parsed, response };
}

export function handlePageRequest(request: unknown, document: Document, url: string): unknown {
  if (!request || typeof request !== "object" || !("type" in request)) return undefined;
  const { type } = request;
  if (!["GET_MESSAGES", "REFRESH_MESSAGES", "EXPORT_PREVIEW", "EXPORT_DOWNLOAD"].includes(String(type))) return undefined;
  try {
    const { response, parsed } = readPage(document, url);
    if ("errorCode" in response || type === "GET_MESSAGES" || type === "REFRESH_MESSAGES") return response;
    const { selectedIds, format } = request as { selectedIds?: unknown; format?: unknown };
    const ids = Array.isArray(selectedIds) ? selectedIds.filter((id): id is string => typeof id === "string") : [];
    if (ids.some((id) => !parsed.messages.some((message) => message.id === id))) return { ok: false, errorCode: "STALE_SELECTION", message: "当前页面消息已更新，请重新选择" };
    const requestedFormat = typeof format === "string" ? format : "";
    const conversation = createConversationDocument(url, document.title, parsed);
    if (requestedFormat === "html") {
      const snapshot = renderSnapshotHtml(document, parsed.messages, ids);
      if (snapshot) return snapshot;
    }
    return exportDocumentSelected(conversation, ids, requestedFormat);
  } catch { return { ok: false, errorCode: "PARSE_FAILED", message: "解析共享对话失败，请刷新后重试" }; }
}

// Fingerprints include content, not just IDs: edits on an unchanged URL refresh previews.
export function observePage(document: Document, getUrl: () => string, publish: (snapshot: PageResponse) => void): () => void {
  let lastKey = JSON.stringify(readPage(document, getUrl()).response);
  let lastUrl = getUrl();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const check = () => {
    const response = readPage(document, getUrl()).response;
    const key = JSON.stringify(response);
    if (key !== lastKey) { lastKey = key; publish(response); }
  };
  const schedule = () => { clearTimeout(timer); timer = setTimeout(check, 120); };
  const Observer = document.defaultView!.MutationObserver;
  const observer = new Observer(schedule);
  observer.observe(document.documentElement, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["hidden", "aria-hidden", "style", "data-message-id", "data-message-author-role", "data-role", "src", "href"] });
  const interval = setInterval(() => { const url = getUrl(); if (url !== lastUrl) { lastUrl = url; schedule(); } }, 500);
  return () => { observer.disconnect(); clearTimeout(timer); clearInterval(interval); };
}

function hash(value: string): string {
  let result = 2166136261;
  for (let index = 0; index < value.length; index++) result = Math.imul(result ^ value.charCodeAt(index), 16777619);
  return (result >>> 0).toString(36);
}
