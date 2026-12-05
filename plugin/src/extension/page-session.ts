import type { MessagesErrorResponse, MessagesResponse, ParseResult } from "../core/contracts";
import { createConversationDocument, selectMessages } from "../core/document";
import { exportDocumentSelected } from "../core/export";
import { parseConversationPayload, parsePage } from "../core/parser";
import { identifyPage } from "../core/page";
import { getMessagesResponse } from "../core/panel";
import { renderSnapshotHtml } from "../core/snapshot";
import { fetchConversationPayload, type FetchLike } from "./chatgpt-api";

export type PageResponse = MessagesResponse | MessagesErrorResponse;

type CachedApiParse = {
  key: string;
  parsed: ParseResult;
};

let apiCache: CachedApiParse | undefined;

export function clearPageCache(): void {
  apiCache = undefined;
}

function buildResponse(document: Document, url: string, parsed: ParseResult, errorCode?: MessagesErrorResponse["errorCode"], pageMessage?: string): PageResponse {
  if (errorCode) {
    return {
      ok: false,
      errorCode,
      message: errorCode === "UNSUPPORTED_PAGE"
        ? (pageMessage || "请打开 chatgpt.com 的对话页面")
        : errorCode === "NO_MESSAGES"
          ? "当前页面未识别到对话消息"
          : "解析对话失败，请刷新后重试"
    };
  }
  const title = parsed.title || document.title || "ChatGPT 对话导出";
  return {
    ...getMessagesResponse(url, title, parsed.source, parsed.messages),
    revision: hash(JSON.stringify(parsed.messages))
  };
}

export function readPage(document: Document, url: string) {
  const page = identifyPage(url);
  const parsed: ParseResult = page.supported ? parsePage({ document, url }) : { source: "none", messages: [] };
  const errorCode = !page.supported ? "UNSUPPORTED_PAGE" : parsed.errorCode;
  const response = buildResponse(document, url, parsed, errorCode, page.message);
  return { parsed, response };
}

export async function readPageAsync(
  document: Document,
  url: string,
  options: { forceRefresh?: boolean; fetchImpl?: FetchLike } = {}
): Promise<{ parsed: ParseResult; response: PageResponse }> {
  const page = identifyPage(url);
  if (!page.supported) {
    const parsed: ParseResult = { source: "none", messages: [] };
    return { parsed, response: buildResponse(document, url, parsed, "UNSUPPORTED_PAGE", page.message) };
  }

  const cacheKey = page.pageType === "conversation" && page.conversationId
    ? `conversation:${page.conversationId}`
    : page.pageType === "share" && page.shareId
      ? `share:${page.shareId}`
      : undefined;

  if (cacheKey && !options.forceRefresh && apiCache?.key === cacheKey) {
    const parsed = apiCache.parsed;
    return { parsed, response: buildResponse(document, url, parsed) };
  }

  if (cacheKey) {
    const payload = await fetchConversationPayload(page, options.fetchImpl);
    if (payload) {
      const fromApi = parseConversationPayload(payload);
      if (fromApi.messages.length) {
        const parsed: ParseResult = { source: "api-json", messages: fromApi.messages, title: fromApi.title };
        apiCache = { key: cacheKey, parsed };
        return { parsed, response: buildResponse(document, url, parsed) };
      }
    }
  }

  // Fallback: embedded JSON (for share pages) -> DOM
  const parsed = parsePage({ document, url });
  return { parsed, response: buildResponse(document, url, parsed, parsed.errorCode, page.message) };
}

const SUPPORTED_REQUEST_TYPES = new Set([
  "GET_MESSAGES",
  "REFRESH_MESSAGES",
  "EXPORT_PREVIEW",
  "EXPORT_DOWNLOAD",
  "FETCH_CONVERSATION_BY_URL"
]);

export function isPageRequest(request: unknown): request is { type: string; selectedIds?: unknown; format?: unknown; url?: unknown } {
  return Boolean(request && typeof request === "object" && "type" in request && SUPPORTED_REQUEST_TYPES.has(String((request as { type: unknown }).type)));
}

function resolveExportRequest(
  request: { type: string; selectedIds?: unknown; format?: unknown },
  document: Document,
  url: string,
  parsed: ParseResult,
  response: PageResponse
): unknown {
  if ("errorCode" in response || request.type === "GET_MESSAGES" || request.type === "REFRESH_MESSAGES") return response;
  const ids = Array.isArray(request.selectedIds) ? request.selectedIds.filter((id): id is string => typeof id === "string") : [];
  if (ids.some((id) => !parsed.messages.some((message) => message.id === id))) {
    return { ok: false, errorCode: "STALE_SELECTION", message: "当前页面消息已更新，请重新选择" };
  }
  const requestedFormat = typeof request.format === "string" ? request.format : "";
  const title = parsed.title || document.title || "ChatGPT 对话导出";
  const conversation = createConversationDocument(url, title, parsed);
  if (request.type === "EXPORT_PREVIEW" && requestedFormat === "full-document") {
    return { ok: true, document: conversation };
  }
  if (request.type === "EXPORT_PREVIEW" && requestedFormat === "document") {
    if (!ids.length) return { ok: false, errorCode: "NO_SELECTION", message: "请先选择消息" };
    return { ok: true, document: selectMessages(conversation, ids) };
  }
  const selectedHaveInteractive = parsed.messages
    .filter((message) => ids.includes(message.id))
    .some((message) => message.interactive?.kind === "dil" && Boolean(message.interactive.code));
  if (requestedFormat === "html" && !selectedHaveInteractive) {
    const snapshot = renderSnapshotHtml(document, parsed.messages, ids);
    if (snapshot) return snapshot;
  }
  return exportDocumentSelected(conversation, ids, requestedFormat);
}

export function handlePageRequest(request: unknown, document: Document, url: string): unknown {
  if (!isPageRequest(request)) return undefined;
  try {
    const { response, parsed } = readPage(document, url);
    return resolveExportRequest(request, document, url, parsed, response);
  } catch {
    return { ok: false, errorCode: "PARSE_FAILED", message: "解析对话失败，请刷新后重试" };
  }
}

export async function handlePageRequestAsync(
  request: unknown,
  document: Document,
  url: string,
  fetchImpl?: FetchLike
): Promise<unknown> {
  if (!isPageRequest(request)) return undefined;
  try {
    if (request.type === "FETCH_CONVERSATION_BY_URL") {
      const targetUrl = typeof request.url === "string" ? request.url.trim() : "";
      const targetPage = identifyPage(targetUrl);
      if (!targetPage.supported || (targetPage.pageType !== "conversation" && targetPage.pageType !== "share")) {
        return { ok: false, errorCode: "UNSUPPORTED_PAGE", message: "仅支持 chatgpt.com 的会话链接（/c/*、/g/*/c/*、/share/*）" };
      }
      const payload = await fetchConversationPayload(targetPage, fetchImpl);
      if (!payload) {
        return { ok: false, errorCode: "PARSE_FAILED", message: `无法拉取会话：${targetUrl}` };
      }
      const parsedPayload = parseConversationPayload(payload);
      if (!parsedPayload.messages.length) {
        return { ok: false, errorCode: "NO_MESSAGES", message: `会话暂无可导出消息：${targetUrl}` };
      }
      const parsedResult: ParseResult = {
        source: "api-json",
        messages: parsedPayload.messages,
        title: parsedPayload.title
      };
      const convDoc = createConversationDocument(
        targetUrl,
        parsedResult.title || "ChatGPT 对话导出",
        parsedResult
      );
      return { ok: true, document: convDoc };
    }

    const { response, parsed } = await readPageAsync(document, url, {
      forceRefresh: request.type === "REFRESH_MESSAGES",
      fetchImpl
    });
    return resolveExportRequest(request, document, url, parsed, response);
  } catch {
    return { ok: false, errorCode: "PARSE_FAILED", message: "解析对话失败，请刷新后重试" };
  }
}

function domTurnSignature(document: Document): string {
  const units = Array.from(document.querySelectorAll("[data-chatgpt-search-unit-key], [data-message-id]"));
  const states = Array.from(document.querySelectorAll("[data-talvt-turn-state]"))
    .map((el) => el.getAttribute("data-talvt-turn-state") || "")
    .join(",");
  return `${units.length}|${states}`;
}

// Fingerprints include content, not just IDs: edits on an unchanged URL refresh previews.
export function observePage(
  document: Document,
  getUrl: () => string,
  publish: (snapshot: PageResponse) => void,
  fetchImpl?: FetchLike
): () => void {
  let lastKey = "";
  let lastUrl = getUrl();
  let lastDomSignature = domTurnSignature(document);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let inFlight = false;
  let pendingForce = false;

  const runCheck = async (forceRefresh: boolean) => {
    if (inFlight) {
      pendingForce = pendingForce || forceRefresh;
      return;
    }
    inFlight = true;
    try {
      const { response } = await readPageAsync(document, getUrl(), { forceRefresh, fetchImpl });
      const key = JSON.stringify(response);
      if (key !== lastKey) {
        lastKey = key;
        publish(response);
      }
    } finally {
      inFlight = false;
      if (pendingForce) {
        const nextForce = pendingForce;
        pendingForce = false;
        void runCheck(nextForce);
      }
    }
  };

  const schedule = (forceRefresh: boolean, delay = 450) => {
    clearTimeout(timer);
    timer = setTimeout(() => { void runCheck(forceRefresh); }, delay);
  };

  const Observer = document.defaultView!.MutationObserver;
  const observer = new Observer(() => {
    const currentUrl = getUrl();
    const page = identifyPage(currentUrl);
    if (page.pageType === "conversation") {
      const signature = domTurnSignature(document);
      if (signature !== lastDomSignature) {
        lastDomSignature = signature;
        schedule(true, 600);
      }
      return;
    }
    if (page.pageType === "home") {
      schedule(false, 400);
    }
  });

  observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["hidden", "aria-hidden", "data-message-id", "data-message-author-role", "data-role", "data-talvt-turn-state", "data-chatgpt-search-unit-key"]
  });

  const interval = setInterval(() => {
    const url = getUrl();
    if (url !== lastUrl) {
      lastUrl = url;
      lastDomSignature = domTurnSignature(document);
      clearPageCache();
      schedule(true, 150);
    }
  }, 500);

  return () => {
    observer.disconnect();
    clearTimeout(timer);
    clearInterval(interval);
  };
}

function hash(value: string): string {
  let result = 2166136261;
  for (let index = 0; index < value.length; index++) result = Math.imul(result ^ value.charCodeAt(index), 16777619);
  return (result >>> 0).toString(36);
}
