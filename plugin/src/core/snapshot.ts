import type { ExportResult, Message } from "./contracts";

const roleLabel = (message: Message) => message.role === "user" || message.role === "assistant" || message.role === "system" ? message.role : "未知角色";

export function renderSnapshotHtml(document: Document, messages: Message[], selectedIds: string[]): ExportResult | undefined {
  const list = document.querySelector('ol[aria-label="对话"], ol[role="list"][aria-label="对话"]') || document.querySelector("ol");
  if (!list) return undefined;

  const items = Array.from(list.children).filter((node): node is Element => node instanceof document.defaultView!.Element);
  if (items.length < messages.length) return undefined;

  const selected = messages.filter((message) => selectedIds.includes(message.id));
  if (!selected.length) return undefined;

  const body = selected.map((message) => {
    const item = items[message.order];
    if (!item) return "";
    const clone = item.cloneNode(true) as Element;
    clone.querySelectorAll("button, [role=button], h4[aria-label], form, textarea, script, style, template, [hidden], [data-assistant-placeholder-slot]").forEach((node) => node.remove());
    clone.querySelectorAll('[aria-hidden="true"]').forEach((node) => {
      if (!hasVisibleSnapshotContent(node)) node.remove();
    });
    return `<article data-message-id="${escapeHtml(message.id)}"><h2>${escapeHtml(roleLabel(message))}</h2>${sanitizeMarkup(clone.innerHTML)}</article>`;
  }).filter(Boolean).join("\n");

  if (!body) return undefined;

  const css = Array.from(document.styleSheets).flatMap((sheet) => {
    try { return Array.from(sheet.cssRules).map((rule) => rule.cssText); } catch { return []; }
  }).join("\n");
  const stylesheets = Array.from(document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"][href]'))
    .map((link) => safeStylesheetUrl(link.href))
    .filter(Boolean)
    .map((href) => `<link rel="stylesheet" href="${escapeHtml(href)}">`)
    .join("");
  const inlineCss = css ? `<style>${css.replace(/<\/style/gi, "<\\/style")}</style>` : "";
  const title = document.title || "共享对话导出";

  return {
    ok: true,
    content: `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><base href="${escapeHtml(document.baseURI)}"><title>${escapeHtml(title)}</title>${stylesheets}${inlineCss}<style>${snapshotCss}</style></head><body>${body}</body></html>`,
    mime: "text/html;charset=utf-8",
    extension: "html"
  };
}

const snapshotCss = `
  :root { color-scheme: light !important; }
  html, body { margin: 0 !important; background: #ffffff !important; color: #202123 !important; }
  body { font: 15px/1.65 system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif !important; }
  article {
    max-width: 860px !important;
    margin: 0 auto !important;
    padding: 18px 28px !important;
    border-bottom: 1px solid #e5e7eb !important;
    background-color: #ffffff !important;
    color: #202123 !important;
  }
  article, article * {
    color: inherit !important;
    background-color: transparent !important;
    text-shadow: none !important;
  }
  article {
    background-color: #ffffff !important;
  }
  article > h2 {
    margin: 0 0 12px !important;
    font: 600 14px/1.4 system-ui, sans-serif !important;
    color: #6b7280 !important;
  }
  article p, article li, article h1, article h2, article h3, article h4, article h5, article h6 {
    color: #202123 !important;
  }
  article a { color: #0969da !important; }
  article pre, article code {
    color: #24292f !important;
    background-color: #f6f8fa !important;
  }
  article table { border-collapse: collapse !important; }
  article th, article td {
    color: #202123 !important;
    background-color: #ffffff !important;
    border: 1px solid #d0d7de !important;
    padding: 6px 10px !important;
  }
  article th { background-color: #f6f8fa !important; }
  article img, article svg, article video, article canvas {
    max-width: 100% !important;
    height: auto !important;
    background-color: transparent !important;
  }
  button, form, textarea { display: none !important; }
`;

function safeStylesheetUrl(value: string): string {
  try {
    const url = new URL(value);
    return ["http:", "https:"].includes(url.protocol) ? value : "";
  } catch { return ""; }
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function sanitizeMarkup(value: string): string {
  return value
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/\s(?:href|xlink:href)\s*=\s*["']\s*javascript:[^"']*["']/gi, "");
}

function hasVisibleSnapshotContent(element: Element): boolean {
  if (element.textContent?.trim()) return true;
  return Boolean(element.querySelector("img,svg,video,canvas,table,figure,pre,code,p,h1,h2,h3,h4,h5,h6,li"));
}
