import type { Block, ConversationDocument, InteractiveData, Message, MessageExclusions } from "./contracts";

export type DilTopLevelSplit = {
  prefix: string;
  bodyMarker: string;
  preamble: string;
  fragmentMarker: string;
  expressions: string[];
  suffix: string;
};

const HEADING_RE = /^#{1,6}\s+/;
const HR_RE = /^(?:-{3,}|\*{3,}|_{3,})$/;
const TABLE_SEP_RE = /^\s*\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)+\|?\s*$/;
const SINGLE_COL_TABLE_SEP_RE = /^\s*\|?\s*:?-{3,}:?\s*\|?\s*$/;
const LIST_ITEM_RE = /^\s*(?:[-*+]\s+|\d+[.)]\s+)/;
const IMAGE_LINE_RE = /^!\[[^\]]*\]\([^)]+\)\s*$/;
const FENCE_OPEN_RE = /^(`{3,}|~{3,})/;

function isTableStart(lines: string[], index: number): boolean {
  const current = lines[index];
  const next = lines[index + 1];
  if (current === undefined || next === undefined) return false;
  if (!current.includes("|")) return false;
  const trimmedNext = next.trim();
  if (!trimmedNext) return false;
  return TABLE_SEP_RE.test(trimmedNext) || (current.trim().startsWith("|") && SINGLE_COL_TABLE_SEP_RE.test(trimmedNext));
}

export function splitMarkdownIntoBlocks(markdown: string): string[] {
  const normalized = markdown.replace(/\r\n/g, "\n");
  if (!normalized.trim()) return [];

  const lines = normalized.split("\n");
  const blocks: string[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i]!;
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // 1. Fenced code block (``` or ~~~)
    const fenceMatch = FENCE_OPEN_RE.exec(trimmed);
    if (fenceMatch) {
      const fenceChar = fenceMatch[1]![0]!;
      const fenceLen = fenceMatch[1]!.length;
      const closeRe = new RegExp(`^${fenceChar}{${fenceLen},}\\s*$`);
      const chunk: string[] = [line];
      i += 1;
      while (i < lines.length) {
        const cur = lines[i]!;
        chunk.push(cur);
        i += 1;
        if (closeRe.test(cur.trim())) break;
      }
      blocks.push(chunk.join("\n"));
      continue;
    }

    // 2. Display math block ($$...$$ or \[...\])
    if (/^\$\$[\s\S]+\$\$$/.test(trimmed) || /^\\\[[\s\S]+\\\]$/.test(trimmed)) {
      blocks.push(line);
      i += 1;
      continue;
    }
    if (trimmed === "$$" || trimmed === "\\[" || (trimmed.startsWith("\\[") && !trimmed.includes("\\]"))) {
      const delim = trimmed.startsWith("$$") ? "$$" : "\\]";
      const chunk: string[] = [line];
      i += 1;
      while (i < lines.length) {
        const cur = lines[i]!;
        chunk.push(cur);
        i += 1;
        const curTrimmed = cur.trim();
        if (curTrimmed === delim || curTrimmed.endsWith(delim)) break;
      }
      blocks.push(chunk.join("\n"));
      continue;
    }

    // 3. Heading
    if (HEADING_RE.test(trimmed)) {
      blocks.push(line);
      i += 1;
      continue;
    }

    // 4. Horizontal rule
    if (HR_RE.test(trimmed)) {
      blocks.push(line);
      i += 1;
      continue;
    }

    // 5. GFM Table
    if (isTableStart(lines, i)) {
      const chunk: string[] = [lines[i]!, lines[i + 1]!];
      i += 2;
      while (i < lines.length) {
        const cur = lines[i]!;
        if (!cur.trim() || !cur.includes("|")) break;
        chunk.push(cur);
        i += 1;
      }
      blocks.push(chunk.join("\n"));
      continue;
    }

    // 6. Blockquote
    if (trimmed.startsWith(">")) {
      const chunk: string[] = [line];
      i += 1;
      while (i < lines.length) {
        const cur = lines[i]!;
        if (!cur.trim() || !cur.trim().startsWith(">")) break;
        chunk.push(cur);
        i += 1;
      }
      blocks.push(chunk.join("\n"));
      continue;
    }

    // 7. Standalone image
    if (IMAGE_LINE_RE.test(trimmed)) {
      blocks.push(line);
      i += 1;
      continue;
    }

    // 8. List block
    if (LIST_ITEM_RE.test(line)) {
      const chunk: string[] = [line];
      i += 1;
      while (i < lines.length) {
        const cur = lines[i]!;
        const curTrimmed = cur.trim();
        if (!curTrimmed) break;
        if (
          FENCE_OPEN_RE.test(curTrimmed)
          || HEADING_RE.test(curTrimmed)
          || HR_RE.test(curTrimmed)
          || curTrimmed.startsWith(">")
          || isTableStart(lines, i)
        ) {
          break;
        }
        if (LIST_ITEM_RE.test(cur) || /^\s{2,}/.test(cur)) {
          chunk.push(cur);
          i += 1;
        } else {
          break;
        }
      }
      blocks.push(chunk.join("\n"));
      continue;
    }

    // 9. Plain paragraph
    const paragraph: string[] = [line];
    i += 1;
    while (i < lines.length) {
      const cur = lines[i]!;
      const curTrimmed = cur.trim();
      if (!curTrimmed) break;
      if (
        FENCE_OPEN_RE.test(curTrimmed)
        || HEADING_RE.test(curTrimmed)
        || HR_RE.test(curTrimmed)
        || curTrimmed.startsWith(">")
        || curTrimmed === "$$"
        || curTrimmed === "\\["
        || /^\$\$[\s\S]+\$\$$/.test(curTrimmed)
        || /^\\\[[\s\S]+\\\]$/.test(curTrimmed)
        || IMAGE_LINE_RE.test(curTrimmed)
        || LIST_ITEM_RE.test(cur)
        || isTableStart(lines, i)
      ) {
        break;
      }
      paragraph.push(cur);
      i += 1;
    }
    blocks.push(paragraph.join("\n"));
  }

  return blocks;
}

export function expandMessageBlocks(message: Message): Block[] {
  const expanded: Block[] = [];
  for (const block of message.blocks) {
    if (block.type === "markdown") {
      const chunks = splitMarkdownIntoBlocks(block.value);
      if (chunks.length > 0) {
        for (const chunk of chunks) {
          expanded.push({ type: "markdown", value: chunk });
        }
      } else if (block.value.trim()) {
        expanded.push(block);
      }
      continue;
    }
    if (block.type === "text") {
      const paragraphs = block.value
        .replace(/\r\n/g, "\n")
        .split(/\n{2,}/)
        .map((p) => p.trim())
        .filter(Boolean);
      if (paragraphs.length > 1) {
        for (const p of paragraphs) {
          expanded.push({ type: "text", value: p });
        }
      } else {
        expanded.push(block);
      }
      continue;
    }
    expanded.push(block);
  }
  return expanded;
}

export function splitDilTopLevelFragment(code: string): DilTopLevelSplit | null {
  const bodyMatch = /DIL\.render\(__dil\.jsxs?\(\(\)\s*=>\s*\{/.exec(code);
  if (!bodyMatch) return null;

  const bodyIdx = bodyMatch.index;
  const bodyMarker = bodyMatch[0];
  const bodyStart = bodyIdx + bodyMarker.length;

  const fragmentMatch = /return\s+__dil\.jsxs?\(__dil\.Fragment\s*,\s*null\s*,\s*/.exec(code.slice(bodyStart));
  if (!fragmentMatch) return null;

  const retIdx = bodyStart + fragmentMatch.index;
  const fragmentMarker = fragmentMatch[0];
  const prefix = code.slice(0, bodyIdx);
  const preamble = code.slice(bodyStart, retIdx);

  let i = retIdx + fragmentMarker.length;
  let paren = 1;
  let brace = 0;
  let bracket = 0;
  let inStr: string | null = null;
  let esc = false;
  let start = i;
  const expressions: string[] = [];

  for (; i < code.length && paren > 0; i += 1) {
    const ch = code[i]!;
    if (inStr) {
      if (esc) { esc = false; continue; }
      if (ch === "\\") { esc = true; continue; }
      if (ch === inStr) { inStr = null; continue; }
      continue;
    }
    if (ch === "\"" || ch === "'" || ch === "`") { inStr = ch; continue; }
    if (ch === "(") paren += 1;
    else if (ch === ")") {
      paren -= 1;
      if (paren === 0) {
        const tail = code.slice(start, i).trim();
        if (tail) expressions.push(tail);
        break;
      }
    } else if (ch === "{") brace += 1;
    else if (ch === "}") brace -= 1;
    else if (ch === "[") bracket += 1;
    else if (ch === "]") bracket -= 1;
    else if (ch === "," && paren === 1 && brace === 0 && bracket === 0) {
      const expr = code.slice(start, i).trim();
      if (expr) expressions.push(expr);
      start = i + 1;
    }
  }

  if (paren !== 0 || !expressions.length) return null;
  const suffix = code.slice(i + 1);
  return { prefix, bodyMarker, preamble, fragmentMarker, expressions, suffix };
}

export function getMessageSegmentCount(message: Message): number {
  if (message.interactive?.kind === "dil" && message.interactive.code) {
    const split = splitDilTopLevelFragment(message.interactive.code);
    return split ? split.expressions.length : 1;
  }
  return expandMessageBlocks(message).length;
}

export function pruneUnreferencedAppData(
  appData: Record<string, unknown> | undefined,
  keptCode: string,
  constants: Record<string, unknown> | undefined
): Record<string, unknown> | undefined {
  if (!appData) return undefined;
  const opGenui = appData.opGenui && typeof appData.opGenui === "object"
    ? appData.opGenui as Record<string, unknown>
    : undefined;
  const results = opGenui?.componentResults && typeof opGenui.componentResults === "object"
    ? opGenui.componentResults as Record<string, unknown>
    : undefined;
  if (!results) return appData;

  const referencedConstantStrings = new Set<string>();
  if (constants) {
    const keyMatches = [...keptCode.matchAll(/\[(?:"([^"]+)"|'([^']+)'|(\d+))\]/g)];
    for (const match of keyMatches) {
      const key = match[1] || match[2] || match[3];
      if (!key || !(key in constants)) continue;
      const val = constants[key];
      if (typeof val === "string") referencedConstantStrings.add(val);
      else if (val != null) {
        try { referencedConstantStrings.add(JSON.stringify(val)); } catch { /* ignore */ }
      }
    }
  }

  const prunedResults: Record<string, unknown> = {};
  let removedAny = false;
  for (const [key, value] of Object.entries(results)) {
    const isReferenced = keptCode.includes(key)
      || Array.from(referencedConstantStrings).some((str) => str.includes(key));
    if (isReferenced) {
      prunedResults[key] = value;
    } else {
      removedAny = true;
    }
  }
  if (!removedAny) return appData;

  return {
    ...appData,
    opGenui: {
      ...opGenui,
      componentResults: prunedResults
    }
  };
}

export function filterDilInteractive(
  interactive: InteractiveData,
  excludedIndices: Set<number>
): InteractiveData | null {
  if (excludedIndices.size === 0) return interactive;
  if (!interactive.code) return interactive;

  const split = splitDilTopLevelFragment(interactive.code);
  if (!split) {
    return excludedIndices.has(0) ? null : interactive;
  }

  const kept = split.expressions.filter((_, index) => !excludedIndices.has(index));
  if (kept.length === 0) return null;
  if (kept.length === split.expressions.length) return interactive;

  const keptCode = `${split.prefix}${split.bodyMarker}${split.preamble}${split.fragmentMarker}${kept.join(",")})${split.suffix}`;
  const nextAppData = pruneUnreferencedAppData(interactive.appData, keptCode, interactive.constants);

  const { fallbackMarkdown: _staleFallback, ...rest } = interactive;
  return {
    ...rest,
    code: keptCode,
    ...(nextAppData ? { appData: nextAppData } : {})
  };
}

export function applyMessageExclusions(
  document: ConversationDocument,
  exclusions?: MessageExclusions
): ConversationDocument {
  if (!exclusions) return document;
  const hasAnyExclusion = document.messages.some((message) => (exclusions[message.id]?.length ?? 0) > 0);
  if (!hasAnyExclusion) return document;

  const filteredMessages: Message[] = [];

  for (const message of document.messages) {
    const rawExcluded = exclusions[message.id];
    if (!rawExcluded || rawExcluded.length === 0) {
      filteredMessages.push(message);
      continue;
    }
    const excludedSet = new Set(rawExcluded);

    if (message.interactive?.kind === "dil" && message.interactive.code) {
      const nextInteractive = filterDilInteractive(message.interactive, excludedSet);
      if (!nextInteractive) continue;
      // Avoid leaking stale unfiltered fallbackMarkdown inside blocks when DIL was trimmed.
      const fallbackText = message.interactive.fallbackMarkdown;
      const blocksAreStaleFallback = Boolean(
        fallbackText
        && message.blocks.length === 1
        && message.blocks[0]?.type === "markdown"
        && message.blocks[0].value === fallbackText
      );
      filteredMessages.push({
        ...message,
        interactive: nextInteractive,
        blocks: blocksAreStaleFallback ? [{ type: "text", value: "交互式内容" }] : message.blocks
      });
      continue;
    }

    const expanded = expandMessageBlocks(message);
    const keptBlocks = expanded.filter((_, index) => !excludedSet.has(index));
    if (keptBlocks.length === 0) continue;
    filteredMessages.push({
      ...message,
      blocks: keptBlocks
    });
  }

  return {
    ...document,
    messages: filteredMessages,
    metadata: {
      ...document.metadata,
      messageCount: filteredMessages.length
    }
  };
}

export function toggleMessageExclusion(
  exclusions: MessageExclusions,
  messageId: string,
  segmentIndex: number
): MessageExclusions {
  const current = exclusions[messageId] || [];
  const next = current.includes(segmentIndex)
    ? current.filter((idx) => idx !== segmentIndex)
    : [...current, segmentIndex].sort((a, b) => a - b);

  if (next.length === 0) {
    const { [messageId]: _removed, ...rest } = exclusions;
    return rest;
  }
  return {
    ...exclusions,
    [messageId]: next
  };
}

export function clearMessageExclusions(
  exclusions: MessageExclusions,
  messageId: string
): MessageExclusions {
  if (!(messageId in exclusions)) return exclusions;
  const { [messageId]: _removed, ...rest } = exclusions;
  return rest;
}

export function countExcludedSegments(
  exclusions: MessageExclusions,
  messageIds?: string[]
): number {
  const allowed = messageIds ? new Set(messageIds) : undefined;
  let total = 0;
  for (const [id, indices] of Object.entries(exclusions)) {
    if (allowed && !allowed.has(id)) continue;
    total += indices.length;
  }
  return total;
}

export function normalizeExclusions(
  exclusions: MessageExclusions,
  validMessageIds: Set<string>
): MessageExclusions {
  const result: MessageExclusions = {};
  for (const [id, indices] of Object.entries(exclusions)) {
    if (!validMessageIds.has(id)) continue;
    const clean = Array.from(new Set(indices.filter((n) => Number.isInteger(n) && n >= 0))).sort((a, b) => a - b);
    if (clean.length > 0) result[id] = clean;
  }
  return result;
}
