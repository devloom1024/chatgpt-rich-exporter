import type { Block, ClientDefinedWidgetData, InteractiveData, Message, MessageRole, ParseResult } from "./contracts";
import { identifyPage } from "./page";

export type ParseInput = {
  url: string;
  document: Document;
};

const HIDDEN_CONTENT_TYPES = new Set([
  "thoughts",
  "reasoning_recap",
  "code",
  "execution_output",
  "tether_browsing_display",
  "tether_quote",
  "system_error",
  "model_editable_context",
  "user_editable_context"
]);

export function parsePage(input: ParseInput): ParseResult {
  const page = identifyPage(input.url);
  if (!page.supported) return { source: "none", messages: [], errorCode: "NO_MESSAGES" };
  try {
    if (page.pageType === "share") {
      const embedded = parseEmbeddedJson(input.document);
      if (embedded.length) return { source: "embedded-json", messages: embedded };
    }
    const dom = parseDom(input.document);
    return dom.length ? { source: "dom", messages: dom } : { source: "none", messages: [], errorCode: "NO_MESSAGES" };
  } catch {
    return { source: "none", messages: [], errorCode: "PARSE_FAILED" };
  }
}

export function parseConversationPayload(payload: unknown): { title?: string; messages: Message[] } {
  if (!payload || typeof payload !== "object") return { messages: [] };
  const record = payload as Record<string, unknown>;
  const title = stringValue(record.title).trim() || undefined;

  // Primary ChatGPT backend API format: mapping + current_node (both /backend-api/conversation/* and /backend-api/share/*)
  if (record.mapping && typeof record.mapping === "object" && !Array.isArray(record.mapping)) {
    const mapping = record.mapping as Record<string, unknown>;
    const currentNode = stringValue(record.current_node);
    const linear = extractMappingBranch(mapping, currentNode);
    const messages = normalizeApiMessages(linear);
    if (messages.length) return { title, messages };
  }

  // Fallback for share API linear_conversation array
  if (Array.isArray(record.linear_conversation)) {
    const linear = record.linear_conversation
      .map((entry) => (entry && typeof entry === "object" && "message" in entry ? (entry as Record<string, unknown>).message : entry))
      .filter((entry): entry is Record<string, unknown> => Boolean(entry && typeof entry === "object"));
    const messages = normalizeApiMessages(linear);
    if (messages.length) return { title, messages };
  }

  // Fallback for embedded share-state JSON arrays (conversation.messages)
  const messages = normalizeMessages(findMessageArrays(payload));
  return { title, messages };
}

export function parseEmbeddedJson(document: Document): Message[] {
  for (const node of Array.from(document.querySelectorAll('script[type="application/json"], script[type="application/ld+json"]'))) {
    try {
      const value: unknown = JSON.parse(node.textContent ?? "");
      const fromPayload = parseConversationPayload(value);
      if (fromPayload.messages.length) return fromPayload.messages;
    } catch {
      // A stale or partial script is common on the shared page. Continue in document order.
    }
  }
  return [];
}

export function parseDom(document: Document): Message[] {
  const modernNodes = Array.from(document.querySelectorAll("[data-chatgpt-search-unit-key]"));
  const candidates = modernNodes.length
    ? modernNodes
    : Array.from(document.querySelectorAll([
      "[data-message-id]",
      "[data-message-author-role]",
      "[data-role][data-message-id]",
      "article[data-role]"
    ].join(",")));

  const seen = new Set<Element>();
  const localOccurrences = new Map<string, number>();
  const messages: Message[] = [];
  for (const element of candidates) {
    if (seen.has(element) || hasSeenAncestor(element, seen) || !isVisible(element)) continue;
    const id = domMessageId(element);
    const role = domMessageRole(element);
    const blocks = blocksFromDom(element);
    if (!blocks.length) continue;
    const message = makeMessage({ id, role, blocks, occurrence: id ? 0 : nextOccurrence(localOccurrences, role, blocks), order: messages.length });
    if (messages.some((existing) => existing.id === message.id)) continue;
    messages.push(message);
    seen.add(element);
  }
  return messages;
}

function extractMappingBranch(mapping: Record<string, unknown>, currentNode: string): Record<string, unknown>[] {
  const chain: Record<string, unknown>[] = [];
  const visited = new Set<string>();
  let cursor = currentNode;

  if (!cursor || !mapping[cursor]) {
    // Find leaf node with a message if current_node is missing
    const leaf = Object.entries(mapping).reverse().find(([, raw]) => {
      if (!raw || typeof raw !== "object") return false;
      const node = raw as Record<string, unknown>;
      return Boolean(node.message) && (!Array.isArray(node.children) || node.children.length === 0);
    });
    cursor = leaf?.[0] || "";
  }

  while (cursor && !visited.has(cursor)) {
    visited.add(cursor);
    const rawNode = mapping[cursor];
    if (!rawNode || typeof rawNode !== "object") break;
    const node = rawNode as Record<string, unknown>;
    if (node.message && typeof node.message === "object") {
      chain.push(node.message as Record<string, unknown>);
    }
    cursor = stringValue(node.parent);
  }
  return chain.reverse();
}

function normalizeApiMessages(records: Record<string, unknown>[]): Message[] {
  const messages: Message[] = [];
  const ids = new Set<string>();
  const localOccurrences = new Map<string, number>();

  for (const record of records) {
    const author = record.author && typeof record.author === "object" ? record.author as Record<string, unknown> : undefined;
    const rawRole = (stringValue(author?.role) || stringValue(record.role)).toLowerCase();
    if (rawRole === "tool") continue;

    const recipient = stringValue(record.recipient).toLowerCase();
    if (recipient && recipient !== "all") continue;

    const metadata = record.metadata && typeof record.metadata === "object" ? record.metadata as Record<string, unknown> : undefined;
    if (metadata?.is_visually_hidden_from_conversation === true) continue;

    const contentObj = record.content && typeof record.content === "object" && !Array.isArray(record.content)
      ? record.content as Record<string, unknown>
      : undefined;
    const contentType = stringValue(contentObj?.content_type).toLowerCase();
    if (contentType && HIDDEN_CONTENT_TYPES.has(contentType)) continue;

    const role = roleFrom(rawRole);
    const interactive = extractInteractiveData(record);
    const blocks = blocksFromApiMessage(record, role, interactive);
    if (!blocks.length) continue;

    const id = stringValue(record.id) || stringValue(record.message_id) || stringValue(record.uuid);
    const message = makeMessage({
      id,
      role,
      blocks,
      occurrence: id ? 0 : nextOccurrence(localOccurrences, role, blocks),
      order: messages.length,
      interactive
    });
    if (ids.has(message.id)) continue;
    ids.add(message.id);
    messages.push(message);
  }
  return messages;
}

function blocksFromApiMessage(
  record: Record<string, unknown>,
  role: MessageRole,
  interactive?: InteractiveData
): Block[] {
  if (interactive?.fallbackMarkdown && role === "assistant") {
    return [{ type: "markdown", value: interactive.fallbackMarkdown }];
  }

  const content = record.content;
  const blocks: Block[] = [];

  if (typeof content === "string") {
    if (content.trim()) blocks.push(role === "assistant" ? { type: "markdown", value: content } : { type: "text", value: content });
    return cleanBlocks(blocks);
  }

  if (content && typeof content === "object" && !Array.isArray(content)) {
    const object = content as Record<string, unknown>;
    const parts = object.parts ?? object.content ?? object.blocks;
    if (Array.isArray(parts)) {
      for (const part of parts) {
        if (typeof part === "string") {
          if (part.trim()) blocks.push(role === "assistant" ? { type: "markdown", value: part } : { type: "text", value: part });
          continue;
        }
        appendApiPartBlock(blocks, part);
      }
    } else if (typeof object.text === "string" && object.text.trim()) {
      blocks.push(role === "assistant" ? { type: "markdown", value: object.text } : { type: "text", value: object.text });
    }
    return cleanBlocks(blocks);
  }

  return blocksFromJson(record);
}

function appendApiPartBlock(blocks: Block[], part: unknown): void {
  if (!part || typeof part !== "object") return;
  const object = part as Record<string, unknown>;
  const contentType = stringValue(object.content_type);
  if (contentType === "image_asset_pointer") {
    const pointer = stringValue(object.asset_pointer);
    const metadata = object.metadata && typeof object.metadata === "object" ? object.metadata as Record<string, unknown> : undefined;
    const alt = stringValue(metadata?.dalle && typeof metadata.dalle === "object" ? (metadata.dalle as Record<string, unknown>).prompt : "") || stringValue(object.alt) || "图片资源";
    if (pointer && /^https?:/i.test(pointer)) {
      blocks.push({ type: "image", src: pointer, alt });
    } else {
      blocks.push({ type: "unknown", component: "image_asset_pointer", fallback: alt });
    }
    return;
  }
  appendJsonBlock(blocks, part);
}

function extractInteractiveData(record: Record<string, unknown>): InteractiveData | undefined {
  const metadata = record.metadata && typeof record.metadata === "object" ? record.metadata as Record<string, unknown> : undefined;
  const source = record.source && typeof record.source === "object" ? record.source as Record<string, unknown> : undefined;
  const dil = (metadata?.model_dil_v2 && typeof metadata.model_dil_v2 === "object"
    ? metadata.model_dil_v2 as Record<string, unknown>
    : source?.dil && typeof source.dil === "object"
      ? source.dil as Record<string, unknown>
      : undefined);
  if (!dil) return undefined;

  const contentObj = record.content && typeof record.content === "object" && !Array.isArray(record.content)
    ? record.content as Record<string, unknown>
    : undefined;
  const parts = Array.isArray(contentObj?.parts) ? contentObj.parts : undefined;
  const rawSource = typeof parts?.[0] === "string" ? parts[0] : typeof record.content === "string" ? record.content : undefined;
  const fallbackMarkdown = stringValue(dil.fallbackMarkdown) || undefined;
  const code = stringValue(dil.code) || undefined;
  const constants = dil.constants && typeof dil.constants === "object" && !Array.isArray(dil.constants)
    ? dil.constants as Record<string, unknown>
    : undefined;
  const requiredComponents = Array.isArray(dil.requiredComponents)
    ? dil.requiredComponents.filter((item): item is string => typeof item === "string")
    : undefined;
  const appData = dil.appData && typeof dil.appData === "object" && !Array.isArray(dil.appData)
    ? dil.appData as Record<string, unknown>
    : undefined;
  const clientDefinedWidgets = extractClientDefinedWidgets(dil, metadata);

  if (!fallbackMarkdown && !code && !appData && !requiredComponents?.length && !clientDefinedWidgets) return undefined;
  return {
    kind: "dil",
    ...(code ? { code } : {}),
    ...(constants ? { constants } : {}),
    ...(requiredComponents?.length ? { requiredComponents } : {}),
    ...(appData ? { appData } : {}),
    ...(clientDefinedWidgets ? { clientDefinedWidgets } : {}),
    ...(rawSource ? { rawSource } : {}),
    ...(fallbackMarkdown ? { fallbackMarkdown } : {})
  };
}

function parseFencedCodeBlock(raw: string): { language?: string; content: string } | undefined {
  const match = /^`{3,}([^\n`]*)\n([\s\S]*?)\n?`{3,}\s*$/.exec(raw.trim());
  if (!match) return undefined;
  const language = match[1].trim() || undefined;
  return { ...(language ? { language } : {}), content: match[2] };
}

function extractClientDefinedWidgets(
  dil: Record<string, unknown>,
  metadata?: Record<string, unknown>
): Record<string, ClientDefinedWidgetData> | undefined {
  const rawWidgets = dil.clientDefinedWidgets && typeof dil.clientDefinedWidgets === "object" && !Array.isArray(dil.clientDefinedWidgets)
    ? dil.clientDefinedWidgets as Record<string, unknown>
    : undefined;
  if (!rawWidgets) return undefined;

  const contentRefs = Array.isArray(metadata?.content_references) ? metadata.content_references : [];
  const resolved: Record<string, ClientDefinedWidgetData> = {};

  for (const [invocationId, rawEntry] of Object.entries(rawWidgets)) {
    if (!rawEntry || typeof rawEntry !== "object" || Array.isArray(rawEntry)) continue;
    const entry = rawEntry as Record<string, unknown>;
    const refIndex = typeof entry.refIndex === "number" ? entry.refIndex : undefined;
    const refObj = refIndex != null && contentRefs[refIndex] && typeof contentRefs[refIndex] === "object"
      ? contentRefs[refIndex] as Record<string, unknown>
      : undefined;
    const dataObj = (entry.data && typeof entry.data === "object" && !Array.isArray(entry.data)
      ? entry.data as Record<string, unknown>
      : refObj?.data && typeof refObj.data === "object" && !Array.isArray(refObj.data)
        ? refObj.data as Record<string, unknown>
        : undefined);

    const category = stringValue(refObj?.category || entry.category) || undefined;
    const widgetType = stringValue(dataObj?.widget_type || entry.widget_type || category) || undefined;
    const matchedText = stringValue(refObj?.matched_text || entry.matched_text) || undefined;
    let language = stringValue(dataObj?.language || entry.language) || undefined;
    let content = typeof dataObj?.content === "string"
      ? dataObj.content
      : typeof entry.content === "string"
        ? entry.content
        : undefined;

    if (content == null && matchedText) {
      const fenced = parseFencedCodeBlock(matchedText);
      if (fenced) {
        content = fenced.content;
        if (!language && fenced.language) language = fenced.language;
      }
    }

    if (content != null || matchedText || widgetType || category) {
      resolved[invocationId] = {
        ...(category ? { category } : {}),
        ...(widgetType ? { widgetType } : {}),
        ...(language ? { language } : {}),
        ...(content != null ? { content } : {}),
        ...(matchedText ? { matchedText } : {})
      };
    }
  }

  return Object.keys(resolved).length ? resolved : undefined;
}

function findMessageArrays(value: unknown): unknown[][] {
  const found: unknown[][] = [];
  const visit = (candidate: unknown, depth: number): void => {
    if (depth > 12 || candidate === null || typeof candidate !== "object") return;
    if (Array.isArray(candidate)) {
      if (candidate.some(isMessageLike)) found.push(candidate);
      candidate.forEach((item) => visit(item, depth + 1));
      return;
    }
    for (const [key, child] of Object.entries(candidate)) {
      if (key === "messages" && Array.isArray(child) && child.some(isMessageLike)) found.push(child);
      visit(child, depth + 1);
    }
  };
  visit(value, 0);
  return found;
}

function isMessageLike(value: unknown): boolean {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  const content = record.content ?? record.message ?? record.blocks ?? record.parts ?? record.text;
  return typeof record.role === "string" || typeof record.author === "object" || typeof content === "string" || Array.isArray(content) || (content !== null && typeof content === "object");
}

function normalizeMessages(arrays: unknown[][]): Message[] {
  const messages: Message[] = [];
  const ids = new Set<string>();
  const localOccurrences = new Map<string, number>();
  for (const array of arrays) {
    for (const value of array) {
      if (!isMessageLike(value)) continue;
      const record = value as Record<string, unknown>;
      const interactive = extractInteractiveData(record);
      const blocks = blocksFromJson(record, interactive);
      if (!blocks.length) continue;
      const id = stringValue(record.id) || stringValue(record.message_id) || stringValue(record.uuid);
      const role = roleFrom(stringValue(record.role) || stringValue((record.author as Record<string, unknown> | undefined)?.role));
      const message = makeMessage({
        id,
        role,
        blocks,
        occurrence: id ? 0 : nextOccurrence(localOccurrences, role, blocks),
        order: messages.length,
        interactive
      });
      if (ids.has(message.id)) continue;
      ids.add(message.id);
      messages.push(message);
    }
    if (messages.length) return messages;
  }
  return messages;
}

function makeMessage(input: { id?: string; role: MessageRole; blocks: Block[]; occurrence: number; order: number; interactive?: InteractiveData }): Message {
  return {
    id: input.id || localMessageId(input.role, input.blocks, input.occurrence),
    role: input.role,
    label: input.role === "unknown" ? "未知角色" : input.role,
    blocks: input.blocks,
    order: input.order,
    ...(input.interactive ? { interactive: input.interactive } : {})
  };
}

function blocksFromJson(record: Record<string, unknown>, interactive?: InteractiveData): Block[] {
  const fallbackMarkdown = interactive?.fallbackMarkdown;
  const content = record.content ?? record.message ?? record.blocks ?? record.parts ?? record.text;
  const blocks: Block[] = [];
  const role = stringValue(record.role) || stringValue((record.author as Record<string, unknown> | undefined)?.role);
  if (fallbackMarkdown && role === "assistant") blocks.push({ type: "markdown", value: fallbackMarkdown });
  if (blocks.length) return blocks;
  if (typeof content === "string") blocks.push({ type: "text", value: content });
  else if (Array.isArray(content)) content.forEach((item) => appendJsonBlock(blocks, item));
  else if (content && typeof content === "object") {
    const object = content as Record<string, unknown>;
    const parts = object.parts ?? object.content ?? object.blocks;
    if (Array.isArray(parts)) parts.forEach((item) => appendJsonBlock(blocks, item));
    else if (typeof object.text === "string") blocks.push({ type: "text", value: object.text });
  }
  return cleanBlocks(blocks);
}

function appendJsonBlock(blocks: Block[], item: unknown): void {
  if (typeof item === "string") { if (item.trim()) blocks.push({ type: "text", value: item }); return; }
  if (!item || typeof item !== "object") return;
  const object = item as Record<string, unknown>;
  const type = stringValue(object.type) || stringValue(object.kind) || stringValue(object.component);
  const text = stringValue(object.text) || stringValue(object.value) || stringValue(object.content);
  if (type === "table" && Array.isArray(object.rows)) {
    const headers = Array.isArray(object.headers) ? object.headers.map(stringifyCell) : [];
    const rows = object.rows.filter(Array.isArray).map((row) => (row as unknown[]).map(stringifyCell));
    blocks.push({ type: "table", headers, rows }); return;
  }
  if (type === "image" || object.src || object.image_url) { blocks.push({ type: "image", src: stringValue(object.src) || stringValue(object.image_url), alt: stringValue(object.alt) }); return; }
  if (type === "link" || object.href || object.url) { blocks.push({ type: "link", href: stringValue(object.href) || stringValue(object.url), label: stringValue(object.label) || text }); return; }
  if (type === "formula" || object.latex) { blocks.push({ type: "formula", value: stringValue(object.value) || stringValue(object.latex), display: object.display === "block" ? "block" : "inline" }); return; }
  if (type) blocks.push({ type: "unknown", component: type, fallback: text || stringValue(object.fallback) });
  else if (text.trim()) blocks.push({ type: "text", value: text });
}

function domMessageId(element: Element): string | undefined {
  const direct = element.getAttribute("data-message-id");
  if (direct) return direct;
  const searchIds = element.getAttribute("data-chatgpt-search-message-ids")?.trim();
  if (searchIds) return searchIds.split(/\s+/)[0] || undefined;
  const unitKey = element.getAttribute("data-chatgpt-search-unit-key")?.trim();
  if (unitKey) return unitKey;
  return element.getAttribute("data-testid")?.replace(/^conversation-turn-/, "") || undefined;
}

function domMessageRole(element: Element): MessageRole {
  const explicit = element.getAttribute("data-role") || element.getAttribute("data-message-author-role") || element.getAttribute("aria-label");
  if (explicit) {
    const parsed = roleFrom(explicit);
    if (parsed !== "unknown") return parsed;
  }
  const heading = element.querySelector("h4[data-conversation-role]") || (element.parentElement?.querySelector(":scope > h4[data-conversation-role]") ?? null);
  const headingRole = heading?.getAttribute("data-conversation-role");
  if (headingRole) {
    const parsed = roleFrom(headingRole);
    if (parsed !== "unknown") return parsed;
  }
  const unitKey = element.getAttribute("data-chatgpt-search-unit-key") || "";
  const suffix = unitKey.split(":").pop();
  if (suffix) {
    const parsed = roleFrom(suffix);
    if (parsed !== "unknown") return parsed;
  }
  if (element.querySelector('[data-user-message-bubble="true"]')) return "user";
  return "unknown";
}

function hasSeenAncestor(element: Element, seen: Set<Element>): boolean {
  let current = element.parentElement;
  while (current) {
    if (seen.has(current)) return true;
    current = current.parentElement;
  }
  return false;
}

function blocksFromDom(element: Element): Block[] {
  const blocks: Block[] = [];
  const clone = element.cloneNode(true) as Element;
  clone.querySelectorAll('script,style,template,button,[role="button"],[data-markdown-copy="exclude"],h4[data-conversation-role],.sr-only,form,textarea').forEach((node) => node.remove());
  const extracted = new Set<Element>();

  clone.querySelectorAll("img").forEach((img) => {
    const src = img.getAttribute("src") || "";
    const decodedSvg = decodeDataSvgUrl(src);
    if (decodedSvg) {
      blocks.push({ type: "svg", markup: sanitizeMarkup(decodedSvg) });
    } else {
      blocks.push({ type: "image", src, alt: img.getAttribute("alt") || "" });
    }
    extracted.add(img);
  });

  clone.querySelectorAll("svg").forEach((svg) => {
    if (isSmallUiIconSvg(svg)) {
      extracted.add(svg);
      return;
    }
    blocks.push({ type: "svg", markup: sanitizeMarkup(svg.outerHTML) });
    extracted.add(svg);
  });

  clone.querySelectorAll("a[href]").forEach((link) => {
    blocks.push({ type: "link", href: link.getAttribute("href") || "", label: link.textContent?.trim() || "" });
    extracted.add(link);
  });

  clone.querySelectorAll("table").forEach((table) => {
    const rows = Array.from(table.querySelectorAll("tr")).map((row) => Array.from(row.querySelectorAll("th,td")).map((cell) => cell.textContent?.trim() || ""));
    const headers = rows.shift() || [];
    if (table.querySelector("th") && (rows.length || headers.length)) blocks.push({ type: "table", headers, rows });
    else if (table.textContent?.trim()) blocks.push({ type: "unknown", component: "table", fallback: table.textContent.trim() || "表格暂不支持" });
    extracted.add(table);
  });

  clone.querySelectorAll(".math-inline,[data-formula],code.formula").forEach((formula) => {
    blocks.push({ type: "formula", value: formula.textContent || "", display: formula.classList.contains("math-inline") ? "inline" : "block" });
    extracted.add(formula);
  });

  clone.querySelectorAll(".katex").forEach((katex) => {
    if (hasExtractedAncestor(katex, extracted)) return;
    const annotation = katex.querySelector('annotation[encoding="application/x-tex"]')?.textContent?.trim();
    const isBlock = Boolean(katex.closest(".katex-display"));
    if (annotation) {
      blocks.push({ type: "formula", value: isBlock ? `\\[${annotation}\\]` : `\\(${annotation}\\)`, display: isBlock ? "block" : "inline" });
    } else {
      blocks.push({ type: "mathml", markup: sanitizeMarkup(katex.outerHTML), display: isBlock ? "block" : "inline" });
    }
    extracted.add(katex);
  });

  clone.querySelectorAll("math,mjx-container").forEach((formula) => {
    if (hasExtractedAncestor(formula, extracted)) return;
    blocks.push({ type: "mathml", markup: sanitizeMarkup(formula.outerHTML), display: formula.matches(".math-inline") ? "inline" : "block" });
    extracted.add(formula);
  });

  clone.querySelectorAll("[data-component],[data-block-type],[data-testid*='widget']").forEach((component) => {
    if (component === element || extracted.has(component) || hasExtractedAncestor(component, extracted)) return;
    const componentName = component.getAttribute("data-component") || component.getAttribute("data-block-type") || component.getAttribute("data-testid") || "unknown";
    blocks.push({ type: "unknown", component: componentName, fallback: component.textContent?.trim() || "" });
    extracted.add(component);
  });

  extracted.forEach((node) => node.remove());
  const text = clone.textContent?.trim() || "";
  if (text) blocks.unshift({ type: "text", value: text });
  return cleanBlocks(blocks);
}

function hasExtractedAncestor(element: Element, extracted: Set<Element>): boolean {
  let current = element.parentElement;
  while (current) {
    if (extracted.has(current)) return true;
    current = current.parentElement;
  }
  return false;
}

function isSmallUiIconSvg(svg: Element): boolean {
  const w = svg.getAttribute("width");
  const h = svg.getAttribute("height");
  return (w === "1em" && h === "1em") || svg.getAttribute("aria-hidden") === "true";
}

function decodeDataSvgUrl(src: string): string | undefined {
  if (!/^data:image\/svg\+xml/i.test(src)) return undefined;
  const comma = src.indexOf(",");
  if (comma === -1) return undefined;
  const header = src.slice(0, comma).toLowerCase();
  const payload = src.slice(comma + 1);
  try {
    const decoded = header.includes(";base64") ? atob(payload) : decodeURIComponent(payload);
    return /<svg[\s>]/i.test(decoded) ? decoded : undefined;
  } catch {
    return undefined;
  }
}

function cleanBlocks(blocks: Block[]): Block[] { return blocks.filter((block) => block.type !== "text" || block.value.trim() || blocks.length === 1); }
function stableBlockKey(blocks: Block[]): string { return blocks.map((block) => `${block.type}:${block.type === "text" ? block.value : JSON.stringify(block)}`).join("|").slice(0, 64).replace(/[^\w-]+/g, "-"); }
function nextOccurrence(occurrences: Map<string, number>, role: MessageRole, blocks: Block[]): number {
  const key = `${role}:${stableBlockKey(blocks)}`;
  const occurrence = occurrences.get(key) || 0;
  occurrences.set(key, occurrence + 1);
  return occurrence;
}
function localMessageId(role: MessageRole, blocks: Block[], occurrence: number): string { return `local-${role}-${stableBlockKey(blocks)}-${occurrence}`; }
function isVisible(element: Element): boolean {
  let current: Element | null = element;
  while (current) {
    const html = current as HTMLElement;
    if (current.hasAttribute("hidden") || current.getAttribute("aria-hidden") === "true") return false;
    if (html.style?.display === "none" || html.style?.visibility === "hidden" || html.style?.visibility === "collapse") return false;
    const view = current.ownerDocument.defaultView;
    if (view) {
      const computed = view.getComputedStyle(html);
      if (computed.display === "none" || computed.visibility === "hidden" || computed.visibility === "collapse") return false;
    }
    current = current.parentElement;
  }
  return true;
}
function roleFrom(value?: string | null): MessageRole { const role = (value || "").toLowerCase(); return role === "user" || role === "assistant" || role === "system" ? role : "unknown"; }
function stringValue(value: unknown): string { return typeof value === "string" ? value : value == null ? "" : typeof value === "number" || typeof value === "boolean" ? String(value) : ""; }
function stringifyCell(value: unknown): string { return typeof value === "string" ? value : value == null ? "" : JSON.stringify(value); }

function sanitizeMarkup(value: string): string {
  return value
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/\s(?:href|xlink:href)\s*=\s*["']\s*javascript:[^"']*["']/gi, "");
}
