import React from "react";
import { createRoot } from "react-dom/client";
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
      const url = safeUrl(block.src);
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
  const roleLabel = message.role === "user" || message.role === "assistant" || message.role === "system" ? message.role : "未知角色";
  const fallbackMd = message.interactive?.fallbackMarkdown
    || message.blocks.find((block) => block.type === "markdown")?.value;

  return (
    <article className={`export-message role-${message.role}`} data-message-id={message.id}>
      <header className="export-message-header">
        <span className={`export-role-badge role-${message.role}`}>{roleLabel}</span>
      </header>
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

function ExportApp({ doc }: { doc: ConversationDocument }) {
  return (
    <main className="export-page">
      <header className="export-header">
        <h1>{doc.title || "ChatGPT 对话导出"}</h1>
        <p className="export-meta">{doc.messages.length} 条消息 · 离线交互式归档</p>
      </header>
      <div className="export-messages">
        {doc.messages.map((message) => <MessageCard key={message.id} message={message} />)}
      </div>
    </main>
  );
}

function mount() {
  const rootEl = document.getElementById("app");
  const dataEl = document.getElementById("chatgpt-export-data");
  if (!rootEl || !dataEl) return;
  try {
    const doc = JSON.parse(dataEl.textContent || "{}") as ConversationDocument;
    createRoot(rootEl).render(<ExportApp doc={doc} />);
  } catch (error) {
    rootEl.textContent = `渲染失败：${error instanceof Error ? error.message : String(error)}`;
  }
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", mount, { once: true });
} else {
  mount();
}
