import type { ConversationDocument, ExportFormat, Message } from "./contracts";
import { DIL_RUNTIME_CSS } from "./dil-runtime";
import { INTERACTIVE_HTML_RUNTIME_JS } from "./generated-html-runtime";

const roleLabel = (message: Message) => message.role === "user" || message.role === "assistant" || message.role === "system" ? message.role : "未知角色";
const visibleFallback = (value: string) => value || "暂不支持的组件";
const safeUrl = (value: string) => { try { const url = new URL(value); return ["http:", "https:", "mailto:"].includes(url.protocol) ? value : ""; } catch { return ""; } };
// Code delimiters preserve literal HTML (including the readable source) without
// letting Markdown readers interpret it as markup. Delimiters cannot be closed by input.
export const mdText = (value: string): string => {
  if (/<\/?[a-z][^>]*>/i.test(value)) {
    const length = Math.max(0, ...(value.match(/`+/g) || []).map((run) => run.length)) + 1;
    const delimiter = "`".repeat(value.includes("\n") ? Math.max(3, length) : length);
    return value.includes("\n") ? `${delimiter}text\n${value}\n${delimiter}` : `${delimiter} ${value} ${delimiter}`;
  }
  return value.replace(/&/g, "&amp;").replace(/([\\`*_{}\[\]()#+.!|<>~\-])/g, "\\$1");
};
const mdLabel = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/([\\`*_\[\]])/g, "\\$1").replace(/[\r\n]+/g, " ");
const mdCell = (value: string) => mdLabel(value).replace(/\|/g, "\\|");
const mdUrl = (value: string) => value.replace(/[\s()<>\\"']/g, (character) => encodeURIComponent(character));
const htmlEscape = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

function markdownBlock(block: Message["blocks"][number], assetPaths?: Map<string, string>): string {
  switch (block.type) {
    case "text": return mdText(block.value);
    case "markdown": return replaceMarkdownSvgAssets(block.value, assetPaths);
    case "mathml": return sanitizeMarkup(block.markup);
    case "svg": return assetPaths?.get(block.markup)
      ? `![SVG 图形](${assetPaths.get(block.markup)})`
      : sanitizeMarkup(block.markup);
    case "table": {
      const header = block.headers.length ? block.headers : (block.rows[0] || []).map(() => "");
      const rows = block.headers.length ? block.rows : block.rows.slice(1);
      return [`| ${header.map(mdCell).join(" | ")} |`, `| ${header.map(() => "---").join(" | ")} |`, ...rows.map((row) => `| ${header.map((_, index) => mdCell(row[index] || "")).join(" | ")} |`)].join("\n");
    }
    case "formula": return block.value;
    case "image": {
      const assetPath = assetPaths?.get(block.src);
      if (assetPath) return `![${mdLabel(block.alt || "")}](${assetPath})`;
      const url = safeImageUrl(block.src);
      return url ? `![${mdLabel(block.alt || "")}](${mdUrl(url)})` : mdText(block.alt || "图片地址不受支持");
    }
    case "link": { const url = safeUrl(block.href); return url ? `[${mdLabel(block.label)}](${mdUrl(url)})` : mdText(block.label || "链接地址不受支持"); }
    case "unknown": return `（未知组件）${mdText(visibleFallback(block.fallback))}`;
  }
}

export function renderMarkdown(messages: Message[], assetPaths?: Map<string, string>): string {
  return messages.map((message) => `## ${roleLabel(message)}\n\n${message.blocks.map((block) => markdownBlock(block, assetPaths)).filter(Boolean).join("\n\n")}`).filter(Boolean).join("\n\n");
}

export function replaceMarkdownSvgAssets(value: string, assetPaths?: Map<string, string>): string {
  if (!assetPaths?.size) return value;
  return value.replace(/```svg\s*\n([\s\S]*?)\n```/gi, (full, markup: string) => {
    const path = assetPaths.get(markup.trim());
    return path ? `![SVG 图形](${path})` : full;
  });
}

function htmlBlock(block: Message["blocks"][number]): string {
  switch (block.type) {
    case "text": return `<p>${htmlEscape(block.value).replace(/\r?\n/g, "<br>\n")}</p>`;
    case "markdown": return markdownToHtml(block.value);
    case "mathml": return sanitizeMarkup(block.markup);
    case "svg": return sanitizeMarkup(block.markup);
    case "table": return `<table><thead><tr>${block.headers.map((cell) => `<th>${htmlEscape(cell)}</th>`).join("")}</tr></thead><tbody>${block.rows.map((row) => `<tr>${row.map((cell) => `<td>${htmlEscape(cell)}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
    case "formula": return `<code class="formula" data-display="${block.display}">${htmlEscape(block.value)}</code>`;
    case "image": { const url = safeImageUrl(block.src); return url ? `<img src="${htmlEscape(url)}" alt="${htmlEscape(block.alt || "")}" referrerpolicy="no-referrer">` : `<span>${htmlEscape(block.alt || "图片地址不受支持")}</span>`; }
    case "link": { const url = safeUrl(block.href); return url ? `<a href="${htmlEscape(url)}" target="_blank" rel="noopener noreferrer">${htmlEscape(block.label)}</a>` : `<span>${htmlEscape(block.label || "链接地址不受支持")}</span>`; }
    case "unknown": return `<p class="unknown-component">${htmlEscape(visibleFallback(block.fallback))} <small>（未知组件）</small></p>`;
  }
}

function inlineMarkdown(value: string): string {
  let result = htmlEscape(value);
  result = result.replace(/`([^`]+)`/g, "<code>$1</code>");
  result = result.replace(/!\[([^\]]*)\]\((https?:[^\s)]+)\)/g, (_match, alt, url) => `<img src="${htmlEscape(url)}" alt="${htmlEscape(alt)}" referrerpolicy="no-referrer">`);
  result = result.replace(/\[([^\]]+)\]\((https?:[^\s)]+)\)/g, (_match, label, url) => `<a href="${htmlEscape(url)}" target="_blank" rel="noopener noreferrer">${label}</a>`);
  result = result.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  result = result.replace(/__([^_]+)__/g, "<strong>$1</strong>");
  result = result.replace(/\*([^*]+)\*/g, "<em>$1</em>");
  result = result.replace(/_([^_]+)_/g, "<em>$1</em>");
  return result;
}

function markdownToHtml(value: string): string {
  const lines = value.replace(/\r\n/g, "\n").split("\n");
  const output: string[] = [];
  let paragraph: string[] = [];
  let list: string[] = [];
  let code: { lang: string; lines: string[] } | undefined;

  const flushParagraph = () => {
    if (paragraph.length) output.push(`<p>${inlineMarkdown(paragraph.join("\n")).replace(/\n/g, "<br>\n")}</p>`);
    paragraph = [];
  };
  const flushList = () => {
    if (list.length) output.push(`<ul>${list.map((item) => `<li>${inlineMarkdown(item)}</li>`).join("")}</ul>`);
    list = [];
  };

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith("```")) {
      flushParagraph();
      flushList();
      if (code) {
        const body = code.lines.join("\n");
        if (code.lang === "svg" && /<svg[\s>]/i.test(body)) output.push(sanitizeMarkup(body));
        else output.push(`<pre><code>${htmlEscape(body)}</code></pre>`);
        code = undefined;
      } else {
        code = { lang: trimmed.slice(3).trim().toLowerCase(), lines: [] };
      }
      continue;
    }
    if (code) { code.lines.push(line); continue; }
    const heading = /^(#{1,6})\s+(.+)$/.exec(line);
    if (heading) { flushParagraph(); flushList(); const level = heading[1].length; output.push(`<h${level}>${inlineMarkdown(heading[2])}</h${level}>`); continue; }
    const item = /^\s*[-*+]\s+(.+)$/.exec(line);
    if (item) { flushParagraph(); list.push(item[1]); continue; }
    if (!trimmed) { flushParagraph(); flushList(); continue; }
    flushList();
    paragraph.push(line);
  }
  if (code) {
    const body = code.lines.join("\n");
    if (code.lang === "svg" && /<svg[\s>]/i.test(body)) output.push(sanitizeMarkup(body));
    else output.push(`<pre><code>${htmlEscape(body)}</code></pre>`);
  }
  flushParagraph();
  flushList();
  return output.join("\n");
}

export function renderHtml(messages: Message[]): string {
  const body = messages.map((message) => `<article data-message-id="${htmlEscape(message.id)}"><h2>${htmlEscape(roleLabel(message))}</h2>${message.blocks.map(htmlBlock).join("")}</article>`).join("\n");
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src https: http:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"><title>ChatGPT 对话导出</title><style>body{font:15px/1.65 system-ui;color:#17202a;margin:24px auto;padding:0 16px;max-width:860px;overflow-wrap:anywhere}article{border-bottom:1px solid #ddd;padding:12px 0}table{border-collapse:collapse;display:block;overflow:auto}td,th{border:1px solid #ccc;padding:6px 10px;white-space:pre-wrap}img{max-width:100%;height:auto}pre{overflow:auto;padding:12px;background:#f5f5f5;border-radius:6px}code{font-family:ui-monospace,monospace}.formula{white-space:pre-wrap}.unknown-component{color:#59636e}a{color:#0969da}</style></head><body>${body}</body></html>`;
}

function safeImageUrl(value: string): string { const url = safeUrl(value); return /^https?:/i.test(url) ? url : ""; }

function sanitizeMarkup(value: string): string {
  return value
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/\s(?:href|xlink:href)\s*=\s*["']\s*javascript:[^"']*["']/gi, "");
}

export function render(_messages: Message[], format: Extract<ExportFormat, "markdown" | "html" | "html-static">): string {
  return format === "markdown" ? renderMarkdown(_messages) : renderHtml(_messages);
}

const interactivePageCss = `
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; background: #f8fafc; color: #1f2937; }
.export-page { max-width: 900px; margin: 0 auto; padding: 28px 18px 56px; }
.export-header { margin-bottom: 24px; padding-bottom: 16px; border-bottom: 1px solid #e2e8f0; }
.export-header h1 { margin: 0; font-size: 24px; line-height: 1.3; color: #0f172a; }
.export-meta { margin: 6px 0 0; font-size: 13px; color: #64748b; }
.export-messages { display: flex; flex-direction: column; gap: 18px; }
.export-message { background: #ffffff; border: 1px solid #e2e8f0; border-radius: 16px; padding: 18px 22px; box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04); }
.export-message.role-user { background: #f8fafc; }
.export-message-header { margin-bottom: 10px; }
.export-role-badge { display: inline-block; padding: 2px 9px; border-radius: 999px; font-size: 12px; font-weight: 600; background: #e2e8f0; color: #334155; }
.export-role-badge.role-assistant { background: #dbeafe; color: #1d4ed8; }
.export-role-badge.role-user { background: #e2e8f0; color: #1e293b; }
.export-text { margin: 4px 0; white-space: pre-wrap; line-height: 1.7; }
`;

export function renderInteractiveHtml(document: ConversationDocument): string {
  const safeJson = JSON.stringify(document).replace(/</g, "\\u003c");
  const safeScript = INTERACTIVE_HTML_RUNTIME_JS.replace(/<\/script/gi, "<\\/script");
  const title = htmlEscape(document.title || "ChatGPT 对话导出");
  const noscriptBody = document.messages
    .map((message) => `<article data-message-id="${htmlEscape(message.id)}"><h2>${htmlEscape(roleLabel(message))}</h2>${message.blocks.map(htmlBlock).join("")}</article>`)
    .join("\n");

  return [
    "<!doctype html>",
    '<html lang="zh-CN">',
    "<head>",
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width,initial-scale=1">',
    '<meta name="color-scheme" content="light">',
    `<title>${title}</title>`,
    `<style>${interactivePageCss}\n${DIL_RUNTIME_CSS}</style>`,
    "</head>",
    "<body>",
    '<div id="app"></div>',
    `<noscript><main class="export-page">${noscriptBody}</main></noscript>`,
    `<script id="chatgpt-export-data" type="application/json">${safeJson}</script>`,
    `<script>${safeScript}</script>`,
    "</body>",
    "</html>"
  ].join("");
}
