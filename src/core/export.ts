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
