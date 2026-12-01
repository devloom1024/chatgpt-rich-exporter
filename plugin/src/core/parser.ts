import type { Block, Message, MessageRole, ParseResult } from "./contracts";
import { identifyPage } from "./page";

export type ParseInput = {
  url: string;
  document: Document;
};

export function parsePage(input: ParseInput): ParseResult {
  if (!identifyPage(input.url).supported) return { source: "none", messages: [], errorCode: "NO_MESSAGES" };
  try {
    const embedded = parseEmbeddedJson(input.document);
    if (embedded.length) return { source: "embedded-json", messages: embedded };
    const dom = parseDom(input.document);
    return dom.length ? { source: "dom", messages: dom } : { source: "none", messages: [], errorCode: "NO_MESSAGES" };
  } catch {
    return { source: "none", messages: [], errorCode: "PARSE_FAILED" };
  }
}

export function parseEmbeddedJson(document: Document): Message[] {
  for (const node of Array.from(document.querySelectorAll('script[type="application/json"], script[type="application/ld+json"]'))) {
    try {
      const value: unknown = JSON.parse(node.textContent ?? "");
      const messages = normalizeMessages(findMessageArrays(value));
      if (messages.length) return messages;
    } catch {
      // A stale or partial script is common on the shared page. Continue in document order.
    }
  }
  return [];
}

export function parseDom(document: Document): Message[] {
  const selectors = [
    "[data-message-id]",
    "[data-message-author-role]",
    "[data-role][data-message-id]",
    "article[data-role]"
  ].join(",");
  const seen = new Set<Element>();
  const localOccurrences = new Map<string, number>();
  const messages: Message[] = [];
  for (const element of Array.from(document.querySelectorAll(selectors))) {
    if (seen.has(element) || !isVisible(element)) continue;
    const id = element.getAttribute("data-message-id") || element.getAttribute("data-testid")?.replace(/^conversation-turn-/, "") || undefined;
    const role = roleFrom(element.getAttribute("data-role") || element.getAttribute("data-message-author-role") || element.getAttribute("aria-label"));
    const blocks = blocksFromDom(element);
    if (!blocks.length) continue;
    const message = makeMessage({ id, role, blocks, occurrence: id ? 0 : nextOccurrence(localOccurrences, role, blocks), order: messages.length });
    if (messages.some((existing) => existing.id === message.id)) continue;
    messages.push(message);
    seen.add(element);
  }
  return messages;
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
      const blocks = blocksFromJson(record);
      if (!blocks.length) continue;
      const id = stringValue(record.id) || stringValue(record.message_id) || stringValue(record.uuid);
      const role = roleFrom(stringValue(record.role) || stringValue((record.author as Record<string, unknown> | undefined)?.role));
      const message = makeMessage({
        id,
        role,
        blocks,
        occurrence: id ? 0 : nextOccurrence(localOccurrences, role, blocks),
        order: messages.length
      });
      if (ids.has(message.id)) continue;
      ids.add(message.id);
      messages.push(message);
    }
    if (messages.length) return messages;
  }
  return messages;
}

function makeMessage(input: { id?: string; role: MessageRole; blocks: Block[]; occurrence: number; order: number }): Message {
  return {
    id: input.id || localMessageId(input.role, input.blocks, input.occurrence),
    role: input.role,
    label: input.role === "unknown" ? "未知角色" : input.role,
    blocks: input.blocks,
    order: input.order
  };
}

function blocksFromJson(record: Record<string, unknown>): Block[] {
  const source = record.source && typeof record.source === "object" ? record.source as Record<string, unknown> : undefined;
  const dil = source?.dil && typeof source.dil === "object" ? source.dil as Record<string, unknown> : undefined;
  const fallbackMarkdown = stringValue(dil?.fallbackMarkdown);
  const content = record.content ?? record.message ?? record.blocks ?? record.parts ?? record.text;
  const blocks: Block[] = [];
  if (fallbackMarkdown && stringValue(record.role) === "assistant") blocks.push({ type: "markdown", value: fallbackMarkdown });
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

function blocksFromDom(element: Element): Block[] {
  const blocks: Block[] = [];
  const clone = element.cloneNode(true) as Element;
  clone.querySelectorAll("script,style,template").forEach((node) => node.remove());
  const extracted = new Set<Element>();
  clone.querySelectorAll("img").forEach((img) => { blocks.push({ type: "image", src: img.getAttribute("src") || "", alt: img.getAttribute("alt") || "" }); extracted.add(img); });
  clone.querySelectorAll("svg").forEach((svg) => { blocks.push({ type: "svg", markup: sanitizeMarkup(svg.outerHTML) }); extracted.add(svg); });
  clone.querySelectorAll("a[href]").forEach((link) => { blocks.push({ type: "link", href: link.getAttribute("href") || "", label: link.textContent?.trim() || "" }); extracted.add(link); });
  clone.querySelectorAll("table").forEach((table) => {
    const rows = Array.from(table.querySelectorAll("tr")).map((row) => Array.from(row.querySelectorAll("th,td")).map((cell) => cell.textContent?.trim() || ""));
    const headers = rows.shift() || [];
    if (table.querySelector("th") && (rows.length || headers.length)) blocks.push({ type: "table", headers, rows });
    else if (table.textContent?.trim()) blocks.push({ type: "unknown", component: "table", fallback: table.textContent.trim() || "表格暂不支持" });
    extracted.add(table);
  });
  clone.querySelectorAll(".math-inline,[data-formula],code.formula").forEach((formula) => { blocks.push({ type: "formula", value: formula.textContent || "", display: formula.classList.contains("math-inline") ? "inline" : "block" }); extracted.add(formula); });
  clone.querySelectorAll("math,mjx-container,.katex").forEach((formula) => { blocks.push({ type: "mathml", markup: sanitizeMarkup(formula.outerHTML), display: formula.matches(".math-inline,.katex") ? "inline" : "block" }); extracted.add(formula); });
  clone.querySelectorAll("[data-component],[data-block-type],[data-testid*='widget']").forEach((component) => {
    if (component === element || extracted.has(component)) return;
    const componentName = component.getAttribute("data-component") || component.getAttribute("data-block-type") || component.getAttribute("data-testid") || "unknown";
    blocks.push({ type: "unknown", component: componentName, fallback: component.textContent?.trim() || "" });
    extracted.add(component);
  });
  extracted.forEach((node) => node.remove());
  const text = clone.textContent?.trim() || "";
  if (text) blocks.unshift({ type: "text", value: text });
  return cleanBlocks(blocks);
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
