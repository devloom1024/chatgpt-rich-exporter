import { zipSync, strToU8 } from "fflate";
import type { ConversationDocument, ExportBundle, ExportFormat, ExportResult, Message } from "./contracts";
import { createHtmlBundle, createMarkdownBundle, createMdxBundle } from "./bundle";
import { selectMessages } from "./document";
import { render, renderInteractiveHtml } from "./render";

export function exportSelected(
  messages: Message[],
  selectedIds: string[],
  format: ExportFormat | string
): ExportResult {
  if (selectedIds.length === 0) return { ok: false, errorCode: "NO_SELECTION" };
  if (format !== "markdown" && format !== "html") {
    return { ok: false, errorCode: "UNSUPPORTED_FORMAT" };
  }

  const selected = messages.filter((message) => selectedIds.includes(message.id));
  const hasVisibleContent = selected.some((message) => message.blocks.some((block) => {
    switch (block.type) {
      case "text":
      case "markdown":
      case "formula": return Boolean(block.value.trim());
      case "mathml":
      case "svg": return Boolean(block.markup.trim());
      case "link": return Boolean((block.label || block.href).trim());
      case "image": return Boolean(block.src.trim());
      case "table": return block.headers.length > 0 || block.rows.length > 0;
      case "unknown": return Boolean(block.fallback.trim());
    }
  }));
  if (!hasVisibleContent) return { ok: false, errorCode: "EMPTY_EXPORT" };
  const content = render(selected, format as "markdown" | "html");
  if (!content.trim()) return { ok: false, errorCode: "EMPTY_EXPORT" };
  return format === "markdown"
    ? { ok: true, content, mime: "text/markdown;charset=utf-8", extension: "md" }
    : { ok: true, content, mime: "text/html;charset=utf-8", extension: "html" };
}

export function packBundleToZipBytes(bundle: ExportBundle): Uint8Array {
  return zipSync(Object.fromEntries(bundle.files.map((file) => [
    file.path,
    typeof file.content === "string" ? strToU8(file.content) : file.content
  ])));
}

export function exportBundleSelected(
  document: ConversationDocument,
  selectedIds: string[],
  format: ExportFormat | string
): ExportResult {
  if (selectedIds.length === 0) return { ok: false, errorCode: "NO_SELECTION" };
  if (format !== "markdown-package" && format !== "mdx-package" && format !== "html-package") {
    return { ok: false, errorCode: "UNSUPPORTED_FORMAT" };
  }

  const bundle = format === "markdown-package"
    ? createMarkdownBundle(document, selectedIds)
    : format === "html-package"
      ? createHtmlBundle(document, selectedIds)
      : createMdxBundle(document, selectedIds);
  if (!bundle.files.some((file) => typeof file.content === "string" && file.content.trim())) {
    return { ok: false, errorCode: "EMPTY_EXPORT" };
  }
  const archive = packBundleToZipBytes(bundle);
  return {
    ok: true,
    content: bytesToBase64(archive),
    mime: "application/zip",
    extension: "zip",
    encoding: "base64"
  };
}

export function exportDocumentSelected(
  document: ConversationDocument,
  selectedIds: string[],
  format: ExportFormat | string
): ExportResult {
  if (format === "markdown-package" || format === "mdx-package" || format === "html-package") {
    return exportBundleSelected(document, selectedIds, format);
  }
  if (format === "html") {
    if (selectedIds.length === 0) return { ok: false, errorCode: "NO_SELECTION" };
    const selectedDoc = selectMessages(document, selectedIds);
    const hasInteractive = selectedDoc.messages.some((message) => message.interactive?.kind === "dil" && Boolean(message.interactive.code));
    if (hasInteractive) {
      return {
        ok: true,
        content: renderInteractiveHtml(selectedDoc),
        mime: "text/html;charset=utf-8",
        extension: "html"
      };
    }
  }
  return exportSelected(document.messages, selectedIds, format);
}

export function downloadExport(
  result: ExportResult,
  download: (content: string, mime: string, extension: string) => void
): ExportResult {
  if (!result.ok) return result;
  try {
    download(result.content, result.mime, result.extension);
    return result;
  } catch {
    return { ok: false, errorCode: "DOWNLOAD_FAILED" };
  }
}

export async function downloadExportAsync(
  result: ExportResult,
  download: (content: string, mime: string, extension: string) => Promise<void>
): Promise<ExportResult> {
  if (!result.ok) return result;
  try {
    await download(result.content, result.mime, result.extension);
    return result;
  } catch {
    return { ok: false, errorCode: "DOWNLOAD_FAILED" };
  }
}

function extractHeadingFromMarkdown(text?: string): string {
  if (!text) return "";
  const match = /^\s*#{1,3}\s+(.+)$/m.exec(text);
  if (!match) return "";
  return match[1]
    .replace(/[*_`~]/g, "")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .trim();
}

export function extractSingleMessageTitle(message?: Message, splitMarkdown?: string): string | undefined {
  if (!message) return undefined;
  const candidates: Array<string | undefined> = [
    splitMarkdown,
    message.interactive?.fallbackMarkdown
  ];
  for (const block of message.blocks) {
    if (block.type === "markdown" || block.type === "text") {
      candidates.push(block.value);
    }
  }
  for (const candidate of candidates) {
    const heading = extractHeadingFromMarkdown(candidate);
    if (heading) return heading;
  }
  return undefined;
}

export function buildExportFilename(options: {
  documentTitle?: string;
  selectedMessages?: Message[];
  splitMarkdown?: string;
  format: ExportFormat;
}): string {
  const singleMessage = options.selectedMessages?.length === 1 ? options.selectedMessages[0] : undefined;
  const preferredTitle = extractSingleMessageTitle(singleMessage, options.splitMarkdown) || options.documentTitle;
  const base = (preferredTitle || "")
    .replace(/[\\/:*?"<>|\x00-\x1f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80) || "chatgpt-conversation";

  switch (options.format) {
    case "html-package":
      return `${base}-html.zip`;
    case "mdx-package":
      return `${base}-mdx.zip`;
    case "markdown-package":
      return `${base}-markdown.zip`;
    case "markdown":
      return `${base}.md`;
    case "html":
      return `${base}.html`;
  }
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  }
  return btoa(binary);
}
