import type { Block } from "../../../plugin/src/core/contracts";
import { MathFormula } from "../../../plugin/src/core/math";
import { MarkdownBlock } from "./MdxComponents";

type BlockProps = {
  block: Block;
  assets: Record<string, string>;
};

export function BlockView({ block, assets }: BlockProps) {
  switch (block.type) {
    case "text":
      return <p>{block.value}</p>;
    case "markdown":
      return <MarkdownBlock value={block.value} />;
    case "formula":
      return <MathFormula value={block.value} display={block.display} />;
    case "mathml":
      return <span className="mathml" dangerouslySetInnerHTML={{ __html: sanitizeMarkup(block.markup) }} />;
    case "svg":
      return <span className="svg-block" dangerouslySetInnerHTML={{ __html: sanitizeMarkup(block.markup) }} />;
    case "table":
      return <table><thead><tr>{block.headers.map((header) => <th key={header}>{header}</th>)}</tr></thead><tbody>{block.rows.map((row, rowIndex) => <tr key={rowIndex}>{row.map((cell, cellIndex) => <td key={cellIndex}>{cell}</td>)}</tr>)}</tbody></table>;
    case "image":
      return <img src={safeAssetUrl(assets[block.src] || block.src)} alt={block.alt} />;
    case "link":
      return <a href={safeLinkUrl(block.href)} target="_blank" rel="noreferrer">{block.label}</a>;
    case "unknown":
      return <p className="unknown">（{block.component}）{block.fallback || "暂不支持的组件"}</p>;
  }
}

function sanitizeMarkup(value: string): string {
  return value
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/\s(?:href|xlink:href)\s*=\s*["']\s*javascript:[^"']*["']/gi, "");
}

function safeAssetUrl(value: string): string {
  try {
    const url = new URL(value, window.location.href);
    return ["http:", "https:", "blob:", "data:"].includes(url.protocol) ? url.href : "";
  } catch {
    return "";
  }
}

function safeLinkUrl(value: string): string {
  try {
    const url = new URL(value);
    return ["http:", "https:", "mailto:"].includes(url.protocol) ? url.href : "#";
  } catch {
    return "#";
  }
}
