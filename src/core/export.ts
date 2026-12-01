import type { ExportFormat, ExportResult, Message } from "./contracts";
import { render } from "./render";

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
  const content = render(selected, format);
  if (!content.trim()) return { ok: false, errorCode: "EMPTY_EXPORT" };
  return format === "markdown"
    ? { ok: true, content, mime: "text/markdown;charset=utf-8", extension: "md" }
    : { ok: true, content, mime: "text/html;charset=utf-8", extension: "html" };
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
