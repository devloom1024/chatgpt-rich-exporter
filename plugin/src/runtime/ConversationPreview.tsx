import React from "react";
import type { Block, ConversationDocument, Message } from "../core/contracts";
import { DilRenderer } from "../core/dil-runtime";
import { MathFormula, renderLatexToHtml } from "../core/math";

function sanitizeMarkup(value: string): string {
  return value
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/\s(?:href|xlink:href)\s*=\s*["']\s*javascript:[^"']*["']/gi, "");
}

function safeUrl(value: string): string {
  try {
    const url = new URL(value);
    return ["http:", "https:", "mailto:"].includes(url.protocol) ? value : "";
  } catch {
    return "";
  }
}

function safeImageUrl(value: string): string {
  const trimmed = value.trim();
  if (/^(?:\.\/)?assets\/[a-zA-Z0-9/_.-]+$/.test(trimmed) && !trimmed.includes("..")) return trimmed;
  if (/^(?:blob:|data:image\/)/i.test(trimmed)) return trimmed;
  return safeUrl(trimmed);
}

function roleDisplay(role: Message["role"]): string {
  if (role === "user") return "你";
  if (role === "assistant") return "ChatGPT";
  if (role === "system") return "系统";
  return "未知角色";
}

function htmlEscape(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function renderInlineMarkdownWithMath(value: string): string {
  const placeholders: string[] = [];
  const stash = (html: string) => {
    const token = `\u0000MATH${placeholders.length}\u0000`;
    placeholders.push(html);
    return token;
  };

  let working = value.replace(/`([^`]+)`/g, (_match, code: string) =>
    stash(`<code class="dil-inline-code">${htmlEscape(code)}</code>`)
  );
  working = working.replace(/\\\(([\s\S]+?)\\\)/g, (_match, expr: string) =>
    stash(`<span class="dil-math dil-math-inline">${renderLatexToHtml(expr, false)}</span>`)
  );
  working = working.replace(/\$\$([\s\S]+?)\$\$/g, (_match, expr: string) =>
    stash(`<span class="dil-math dil-math-inline">${renderLatexToHtml(expr, false)}</span>`)
  );

  let result = htmlEscape(working);
  result = result.replace(/!\[([^\]]*)\]\((https?:[^\s)]+)\)/g, (_match, alt, url) => `<img src="${htmlEscape(url)}" alt="${htmlEscape(alt)}" referrerpolicy="no-referrer">`);
  result = result.replace(/\[([^\]]+)\]\((https?:[^\s)]+)\)/g, (_match, label, url) => `<a class="dil-inline-link" href="${htmlEscape(url)}" target="_blank" rel="noopener noreferrer">${label}</a>`);
  result = result.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  result = result.replace(/__([^_]+)__/g, "<strong>$1</strong>");
  result = result.replace(/\*([^*]+)\*/g, "<em>$1</em>");
  result = result.replace(/_([^_]+)_/g, "<em>$1</em>");
  return result.replace(/\u0000MATH(\d+)\u0000/g, (_m, idx) => placeholders[Number(idx)] || "");
}

function renderMarkdownWithMathToHtml(value: string): string {
  const lines = value.replace(/\r\n/g, "\n").split("\n");
  const output: string[] = [];
  let paragraph: string[] = [];
  let list: string[] = [];
  let code: { lang: string; lines: string[] } | undefined;
  let mathBlock: { delim: "\\]" | "$$"; lines: string[] } | undefined;

  const flushParagraph = () => {
    if (paragraph.length) output.push(`<p class="dil-text">${renderInlineMarkdownWithMath(paragraph.join("\n")).replace(/\n/g, "<br>\n")}</p>`);
    paragraph = [];
  };
  const flushList = () => {
    if (list.length) output.push(`<ul class="dil-list">${list.map((item) => `<li class="dil-list-item">${renderInlineMarkdownWithMath(item)}</li>`).join("")}</ul>`);
    list = [];
  };

  for (const line of lines) {
    const trimmed = line.trim();
    if (code) {
      if (trimmed.startsWith("```")) {
        const body = code.lines.join("\n");
        if (code.lang === "svg" && /<svg[\s>]/i.test(body)) output.push(`<div class="dil-svg-wrap">${sanitizeMarkup(body)}</div>`);
        else output.push(`<pre class="dil-code-block"><code>${htmlEscape(body)}</code></pre>`);
        code = undefined;
      } else {
        code.lines.push(line);
      }
      continue;
    }

    if (mathBlock) {
      if (trimmed === mathBlock.delim) {
        const expr = mathBlock.lines.join("\n").trim();
        output.push(`<div class="dil-math dil-math-block">${renderLatexToHtml(expr, true)}</div>`);
        mathBlock = undefined;
      } else if (trimmed.endsWith(mathBlock.delim)) {
        mathBlock.lines.push(line.slice(0, line.lastIndexOf(mathBlock.delim)));
        const expr = mathBlock.lines.join("\n").trim();
        output.push(`<div class="dil-math dil-math-block">${renderLatexToHtml(expr, true)}</div>`);
        mathBlock = undefined;
      } else {
        mathBlock.lines.push(line);
      }
      continue;
    }

    if (trimmed.startsWith("```")) {
      flushParagraph();
      flushList();
      code = { lang: trimmed.slice(3).trim().toLowerCase(), lines: [] };
      continue;
    }

    const singleBracketMath = /^\\\[([\s\S]+)\\\]$/.exec(trimmed);
    if (singleBracketMath) {
      flushParagraph();
      flushList();
      output.push(`<div class="dil-math dil-math-block">${renderLatexToHtml(singleBracketMath[1], true)}</div>`);
      continue;
    }
    const singleDollarMath = /^\$\$([\s\S]+)\$\$$/.exec(trimmed);
    if (singleDollarMath) {
      flushParagraph();
      flushList();
      output.push(`<div class="dil-math dil-math-block">${renderLatexToHtml(singleDollarMath[1], true)}</div>`);
      continue;
    }
    if (trimmed === "\\[" || trimmed.startsWith("\\[")) {
      flushParagraph();
      flushList();
      const rest = trimmed.slice(2).trim();
      mathBlock = { delim: "\\]", lines: rest ? [rest] : [] };
      continue;
    }
    if (trimmed === "$$") {
      flushParagraph();
      flushList();
      mathBlock = { delim: "$$", lines: [] };
      continue;
    }

    const heading = /^(#{1,6})\s+(.+)$/.exec(line);
    if (heading) {
      flushParagraph();
      flushList();
      const level = heading[1].length;
      const sizeClass = level <= 1 ? "dil-title-xl" : level === 2 ? "dil-title-lg" : "dil-title-md";
      output.push(`<h${level} class="dil-title ${sizeClass}">${renderInlineMarkdownWithMath(heading[2])}</h${level}>`);
      continue;
    }
    const item = /^\s*[-*+]\s+(.+)$/.exec(line);
    if (item) {
      flushParagraph();
      list.push(item[1]);
      continue;
    }
    if (!trimmed) {
      flushParagraph();
      flushList();
      continue;
    }
    flushList();
    paragraph.push(line);
  }

  if (code) {
    const body = code.lines.join("\n");
    if (code.lang === "svg" && /<svg[\s>]/i.test(body)) output.push(`<div class="dil-svg-wrap">${sanitizeMarkup(body)}</div>`);
    else output.push(`<pre class="dil-code-block"><code>${htmlEscape(body)}</code></pre>`);
  }
  if (mathBlock) {
    const expr = mathBlock.lines.join("\n").trim();
    output.push(`<div class="dil-math dil-math-block">${renderLatexToHtml(expr, true)}</div>`);
  }
  flushParagraph();
  flushList();
  return output.join("\n");
}

function BlockView({ block }: { block: Block }) {
  switch (block.type) {
    case "text":
      return <p className="export-text">{block.value}</p>;
    case "markdown":
      return <div className="dil-root dil-stage" dangerouslySetInnerHTML={{ __html: renderMarkdownWithMathToHtml(block.value) }} />;
    case "table":
      return (
        <div className="dil-table-wrap">
          <table className="dil-table">
            {block.headers.length > 0 && (
              <thead>
                <tr>{block.headers.map((header, index) => <th key={index}>{header}</th>)}</tr>
              </thead>
            )}
            <tbody>
              {block.rows.map((row, rowIndex) => (
                <tr key={rowIndex}>{row.map((cell, cellIndex) => <td key={cellIndex}>{cell}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    case "formula":
      return <MathFormula value={block.value} display={block.display} />;
    case "mathml":
      return <span dangerouslySetInnerHTML={{ __html: sanitizeMarkup(block.markup) }} />;
    case "svg":
      return <div className="dil-svg-wrap" dangerouslySetInnerHTML={{ __html: sanitizeMarkup(block.markup) }} />;
    case "image": {
      const url = safeImageUrl(block.src);
      return url
        ? <figure className="dil-async-image"><img src={url} alt={block.alt || ""} referrerPolicy="no-referrer" /></figure>
        : <span className="dil-caption">{block.alt || "图片地址不受支持"}</span>;
    }
    case "link": {
      const url = safeUrl(block.href);
      return url
        ? <a className="dil-link-pill" href={url} target="_blank" rel="noopener noreferrer">{block.label || url}</a>
        : <span>{block.label}</span>;
    }
    case "unknown":
      return <p className="dil-caption">（{block.component}）{block.fallback || "暂不支持的组件"}</p>;
  }
}

function MessageCard({ message }: { message: Message }) {
  const fallbackMd = message.interactive?.fallbackMarkdown
    || message.blocks.find((block) => block.type === "markdown")?.value;

  if (message.role === "user") {
    return (
      <article className="export-message role-user" data-message-id={message.id}>
        <div className="export-user-bubble">
          {message.blocks.map((block, index) => <BlockView key={index} block={block} />)}
        </div>
      </article>
    );
  }

  return (
    <article className={`export-message role-${message.role}`} data-message-id={message.id}>
      {message.role !== "assistant" && (
        <header className="export-message-header">
          <span className={`export-role-badge role-${message.role}`}>{roleDisplay(message.role)}</span>
        </header>
      )}
      <div className="export-message-body">
        {message.interactive?.kind === "dil" && message.interactive.code ? (
          <DilRenderer interactive={message.interactive} fallbackMarkdown={fallbackMd} />
        ) : (
          message.blocks.map((block, index) => <BlockView key={index} block={block} />)
        )}
      </div>
    </article>
  );
}

export function ConversationPreview({
  doc,
  compact = false
}: {
  doc: ConversationDocument;
  compact?: boolean;
}) {
  return (
    <main className={`export-page${compact ? " is-compact" : ""}`}>
      {!compact && (
        <header className="export-header">
          <h1>{doc.title || "ChatGPT 对话导出"}</h1>
          <p className="export-meta">{doc.messages.length} 条消息</p>
        </header>
      )}
      <div className="export-messages">
        {doc.messages.map((message) => <MessageCard key={message.id} message={message} />)}
      </div>
    </main>
  );
}

export const EXPORT_PAGE_CSS = `
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; overflow-x: hidden; background: var(--dil-bg); color: var(--dil-text); font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif; }
.export-page { max-width: 780px; margin: 0 auto; padding: 28px 20px 64px; }
.export-page.is-compact { max-width: none; padding: 14px 14px 32px; }
.export-header { margin-bottom: 24px; padding-bottom: 14px; border-bottom: 1px solid var(--dil-border); }
.export-header h1 { margin: 0; font-size: 21px; font-weight: 600; line-height: 1.35; color: var(--dil-title); }
.export-meta { margin: 6px 0 0; font-size: 12.5px; color: var(--dil-muted); }
.export-messages { display: flex; flex-direction: column; gap: 22px; }
.export-message { min-width: 0; }
.export-message.role-user { display: flex; justify-content: flex-end; }
.export-user-bubble { max-width: 85%; padding: 10px 16px; border-radius: 20px; background: var(--dil-surface-3); color: var(--dil-text); }
.export-message.role-assistant { background: transparent; padding: 0; }
.export-message + .export-message.role-assistant { padding-top: 18px; border-top: 1px solid var(--dil-border); }
.export-message-header { margin-bottom: 8px; }
.export-role-badge { display: inline-block; padding: 2px 9px; border-radius: 999px; font-size: 11.5px; font-weight: 600; background: var(--dil-surface-3); color: var(--dil-muted); }
.export-text { margin: 0; white-space: pre-wrap; line-height: 1.7; overflow-wrap: anywhere; }
.export-empty { min-height: 100vh; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px; padding: 24px; text-align: center; color: var(--dil-muted); font-size: 13.5px; }
`;
