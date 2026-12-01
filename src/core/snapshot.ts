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
    clone.querySelectorAll("button, [role=button], h4[aria-label], form, textarea, script").forEach((node) => node.remove());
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
    content: `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><base href="${escapeHtml(document.baseURI)}"><title>${escapeHtml(title)}</title>${stylesheets}${inlineCss}<style>body{margin:0;background:#fff;color:#202123}article{max-width:860px;margin:0 auto;padding:18px 28px;border-bottom:1px solid #e5e5e5}article > h2{font:600 14px/1.4 system-ui;color:#6b7280;margin:0 0 12px}img{max-width:100%;height:auto}button,form,textarea{display:none!important}</style></head><body>${body}</body></html>`,
    mime: "text/html;charset=utf-8",
    extension: "html"
  };
}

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
