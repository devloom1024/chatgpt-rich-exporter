import React from "react";
import type { Block, ConversationDocument, Message } from "../core/contracts";
import { DilRenderer } from "../core/dil-runtime";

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

function BlockView({ block }: { block: Block }) {
  switch (block.type) {
    case "text":
      return <p className="export-text">{block.value}</p>;
    case "markdown":
      return <pre className="dil-fallback-md">{block.value}</pre>;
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
      return block.display === "block"
        ? <div className="dil-math dil-math-block"><code>{block.value}</code></div>
        : <code className="dil-math dil-math-inline">{block.value}</code>;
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
