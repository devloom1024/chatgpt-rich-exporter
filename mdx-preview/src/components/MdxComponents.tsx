import type { ElementType, PropsWithChildren, ReactNode } from "react";

export function Message({ role, label, children }: PropsWithChildren<{ role?: string; label?: string }>) {
  return <article className={`mdx-message ${role || ""}`}><h2>{label || role || "消息"}</h2>{children}</article>;
}

export function TextBlock({ value }: { value: string }) {
  return <p>{value}</p>;
}

export function MarkdownBlock({ value }: { value: string }) {
  return <div className="markdown-block">{value.split("\n").map((line, index) => {
    const image = /^!\[([^\]]*)\]\(([^)]+)\)$/.exec(line.trim());
    if (image) return <img key={index} src={safeImageUrl(image[2])} alt={image[1]} />;
    const heading = /^(#{1,6})\s+(.+)$/.exec(line);
    if (heading) {
      const Heading = `h${heading[1].length}` as ElementType;
      return <Heading key={index}>{heading[2]}</Heading>;
    }
    return <span key={index}>{line}<br /></span>;
  })}</div>;
}

export function ConversationTable({ headers, rows }: { headers: string[]; rows: string[][] }) {
  return <table><thead><tr>{headers.map((header) => <th key={header}>{header}</th>)}</tr></thead><tbody>{rows.map((row, rowIndex) => <tr key={rowIndex}>{row.map((cell, cellIndex) => <td key={cellIndex}>{cell}</td>)}</tr>)}</tbody></table>;
}

export function Formula({ value, display }: { value: string; display?: string }) {
  return <code className={`formula ${display || ""}`}>{value}</code>;
}

export function SvgBlock({ src, markup }: { src?: string; markup?: string }) {
  if (markup) return <span className="svg-block" dangerouslySetInnerHTML={{ __html: sanitizeMarkup(markup) }} />;
  return <img src={src} alt="SVG 图形" />;
}

export function ImageBlock({ src, alt }: { src: string; alt?: string }) {
  return <img src={src} alt={alt || ""} />;
}

export function LinkBlock({ href, label }: { href: string; label: string }) {
  return <a href={href} target="_blank" rel="noreferrer">{label}</a>;
}

export function UnknownBlock({ component, fallback }: { component: string; fallback?: ReactNode }) {
  return <p className="unknown">（{component}）{fallback || "暂不支持的组件"}</p>;
}

export const mdxComponents = {
  Message,
  TextBlock,
  MarkdownBlock,
  ConversationTable,
  Formula,
  SvgBlock,
  ImageBlock,
  LinkBlock,
  UnknownBlock
};

function sanitizeMarkup(value: string): string {
  return value
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/\s(?:href|xlink:href)\s*=\s*["']\s*javascript:[^"']*["']/gi, "");
}

function safeImageUrl(value: string): string {
  try {
    const url = new URL(value, window.location.href);
    return ["http:", "https:", "blob:", "data:"].includes(url.protocol) ? url.href : "";
  } catch {
    return "";
  }
}
