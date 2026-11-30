import type { ExportFormat, Message } from "./contracts";

export function renderMarkdown(_messages: Message[]): string {
  return "";
}

export function renderHtml(_messages: Message[]): string {
  return "";
}

export function render(_messages: Message[], format: ExportFormat): string {
  return format === "markdown" ? renderMarkdown(_messages) : renderHtml(_messages);
}
