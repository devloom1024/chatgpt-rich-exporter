import type { ExportFormat, Message } from "./contracts";

const roleLabel = (message: Message) => message.role === "user" || message.role === "assistant" || message.role === "system" ? message.role : "未知角色";
const visibleFallback = (value: string) => value || "暂不支持的组件";
const safeUrl = (value: string) => { try { const url = new URL(value); return ["http:", "https:", "mailto:"].includes(url.protocol) ? value : ""; } catch { return ""; } };
const mdCell = (value: string) => value.replace(/\|/g, "\\|").replace(/[\r\n]+/g, " ");
const htmlEscape = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

function markdownBlock(block: Message["blocks"][number]): string {
  switch (block.type) {
    case "text": return block.value;
    case "table": {
      const header = block.headers.length ? block.headers : (block.rows[0] || []).map(() => "");
      const rows = block.headers.length ? block.rows : block.rows.slice(1);
      return [`| ${header.map(mdCell).join(" | ")} |`, `| ${header.map(() => "---").join(" | ")} |`, ...rows.map((row) => `| ${header.map((_, index) => mdCell(row[index] || "")).join(" | ")} |`)].join("\n");
    }
    case "formula": return block.value;
    case "image": return `![${block.alt || ""}](${safeUrl(block.src) || ""})`;
    case "link": { const url = safeUrl(block.href); return url ? `[${block.label}](${url})` : block.label || block.href; }
    case "unknown": return visibleFallback(block.fallback);
  }
}

export function renderMarkdown(messages: Message[]): string {
  return messages.map((message) => `## ${roleLabel(message)}\n\n${message.blocks.map(markdownBlock).filter(Boolean).join("\n\n")}`).filter(Boolean).join("\n\n");
}

function htmlBlock(block: Message["blocks"][number]): string {
  switch (block.type) {
    case "text": return `<p>${htmlEscape(block.value).replace(/\r?\n/g, "<br>\n")}</p>`;
    case "table": return `<table><thead><tr>${block.headers.map((cell) => `<th>${htmlEscape(cell)}</th>`).join("")}</tr></thead><tbody>${block.rows.map((row) => `<tr>${row.map((cell) => `<td>${htmlEscape(cell)}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
    case "formula": return `<code class="formula" data-display="${block.display}">${htmlEscape(block.value)}</code>`;
    case "image": return `<img src="${htmlEscape(safeUrl(block.src))}" alt="${htmlEscape(block.alt || "")}">`;
    case "link": { const url = safeUrl(block.href); return url ? `<a href="${htmlEscape(url)}" target="_blank" rel="noopener noreferrer">${htmlEscape(block.label)}</a>` : `<span>${htmlEscape(block.label || block.href)}</span>`; }
    case "unknown": return `<p class="unknown-component">${htmlEscape(visibleFallback(block.fallback))} <small>（未知组件）</small></p>`;
  }
}

export function renderHtml(messages: Message[]): string {
  const body = messages.map((message) => `<article data-message-id="${htmlEscape(message.id)}"><h2>${htmlEscape(roleLabel(message))}</h2>${message.blocks.map(htmlBlock).join("")}</article>`).join("\n");
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>共享对话导出</title></head><body>${body}</body></html>`;
}

export function render(_messages: Message[], format: ExportFormat): string {
  return format === "markdown" ? renderMarkdown(_messages) : renderHtml(_messages);
}
