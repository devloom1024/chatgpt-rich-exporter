import type { ConversationDocument, ExportAsset, ExportBundle, Message } from "./contracts";
import { DIL_RUNTIME_CSS } from "./dil-runtime";
import { INTERACTIVE_HTML_RUNTIME_JS } from "./generated-html-runtime";
import { renderMarkdown, replaceMarkdownSvgAssets } from "./render";
import { selectMessages } from "./document";
import { EXPORT_PAGE_CSS } from "../runtime/ConversationPreview";

export function createMarkdownBundle(
  document: ConversationDocument,
  selectedIds: string[]
): ExportBundle {
  const selected = selectMessages(document, selectedIds);
  const assets = collectAssets(selected);
  const files: ExportBundle["files"] = [
    {
      path: "conversation.md",
      mime: "text/markdown;charset=utf-8",
      content: renderMarkdown(selected.messages, assets.paths)
    },
    {
      path: "manifest.json",
      mime: "application/json;charset=utf-8",
      content: JSON.stringify(manifestFor(selected, assets.items), null, 2)
    }
  ];

  for (const asset of assets.items) {
    if (!asset.localPath || asset.content == null) continue;
    files.push({
      path: asset.localPath,
      mime: asset.mime,
      content: asset.content
    });
  }

  return { entry: "conversation.md", files };
}

function stripBinaryAssets(document: ConversationDocument, assets: ExportAsset[]): ConversationDocument {
  return {
    ...document,
    assets: assets.map(({ content: _content, ...asset }) => asset)
  };
}

export function createHtmlBundle(
  document: ConversationDocument,
  selectedIds: string[]
): ExportBundle {
  const selected = selectMessages(document, selectedIds);
  const assets = collectAssets(selected);
  const serializableDoc = stripBinaryAssets(selected, assets.items);
  const title = escapeHtml(selected.title || "ChatGPT 对话导出");
  const dataJs = `window.__CHATGPT_EXPORT_DATA__ = ${JSON.stringify(serializableDoc)};\n`;
  const indexHtml = [
    "<!doctype html>",
    '<html lang="zh-CN">',
    "<head>",
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width,initial-scale=1">',
    '<meta name="color-scheme" content="light dark">',
    `<title>${title}</title>`,
    `<style>${DIL_RUNTIME_CSS}\n${EXPORT_PAGE_CSS}</style>`,
    "</head>",
    "<body>",
    '<div id="app"></div>',
    '<noscript><main class="export-page"><p>请启用 JavaScript 以查看完整内容。</p></main></noscript>',
    '<script src="./data.js"></script>',
    '<script src="./runtime.js"></script>',
    "</body>",
    "</html>"
  ].join("\n");

  const files: ExportBundle["files"] = [
    {
      path: "index.html",
      mime: "text/html;charset=utf-8",
      content: indexHtml
    },
    {
      path: "data.js",
      mime: "application/javascript;charset=utf-8",
      content: dataJs
    },
    {
      path: "runtime.js",
      mime: "application/javascript;charset=utf-8",
      content: INTERACTIVE_HTML_RUNTIME_JS
    },
    {
      path: "manifest.json",
      mime: "application/json;charset=utf-8",
      content: JSON.stringify(manifestFor(selected, assets.items), null, 2)
    }
  ];

  for (const asset of assets.items) {
    if (!asset.localPath || asset.content == null) continue;
    files.push({
      path: asset.localPath,
      mime: asset.mime,
      content: asset.content
    });
  }

  return { entry: "index.html", files };
}

export function createMdxBundle(
  document: ConversationDocument,
  selectedIds: string[]
): ExportBundle {
  const selected = selectMessages(document, selectedIds);
  const assets = collectAssets(selected);
  const serializableDoc = stripBinaryAssets(selected, assets.items);
  const dilPaths = new Map<string, string>();
  const dilFiles: ExportBundle["files"] = [];

  for (const message of selected.messages) {
    if (message.interactive?.kind === "dil" && message.interactive.code) {
      const safeId = message.id.replace(/[^a-zA-Z0-9_-]/g, "_");
      const localPath = `assets/dil/${safeId}.json`;
      dilPaths.set(message.id, localPath);
      dilFiles.push({
        path: localPath,
        mime: "application/json;charset=utf-8",
        content: JSON.stringify(message.interactive, null, 2)
      });
    }
  }

  const files: ExportBundle["files"] = [
    {
      path: "conversation.mdx",
      mime: "text/mdx;charset=utf-8",
      content: renderMdx(selected.messages, assets.items, dilPaths)
    },
    {
      path: "conversation-data.json",
      mime: "application/json;charset=utf-8",
      content: JSON.stringify(serializableDoc, null, 2)
    },
    {
      path: "manifest.json",
      mime: "application/json;charset=utf-8",
      content: JSON.stringify(manifestFor(selected, assets.items), null, 2)
    },
    {
      path: "README.md",
      mime: "text/markdown;charset=utf-8",
      content: "# ChatGPT 对话 MDX 资源包\n\n使用 `mdx-preview` 或 React + MDX 环境打开 `conversation.mdx`。\n"
    },
    {
      path: "runtime/components.tsx",
      mime: "text/typescript;charset=utf-8",
      content: mdxRuntimeComponents
    },
    {
      path: "package.json",
      mime: "application/json;charset=utf-8",
      content: JSON.stringify({
        private: true,
        type: "module",
        dependencies: {
          "@mdx-js/react": "^3.1.0",
          "react": "^19.0.0"
        }
      }, null, 2)
    },
    ...dilFiles
  ];

  for (const asset of assets.items) {
    if (!asset.localPath || asset.content == null) continue;
    files.push({
      path: asset.localPath,
      mime: asset.mime,
      content: asset.content
    });
  }

  return { entry: "conversation.mdx", files };
}

function manifestFor(document: ConversationDocument, assets: ExportAsset[]) {
  return {
    version: 1,
    id: document.id,
    title: document.title,
    sourceUrl: document.sourceUrl,
    source: document.source,
    messageIds: document.messages.map((message) => message.id),
    assets: assets.map(({ content: _content, ...asset }) => asset)
  };
}

function renderMdx(messages: Message[], assets: ExportAsset[], dilPaths: Map<string, string>): string {
  const assetPaths = new Map(assets.flatMap((asset) => {
    const path = asset.localPath || asset.sourceUrl || "";
    return path ? [[asset.id, path], [asset.sourceUrl || asset.id, path], [typeof asset.content === "string" ? asset.content : "", path]] : [];
  }));
  const body = messages.map((message) => {
    const dilSrc = dilPaths.get(message.id);
    if (dilSrc && message.interactive?.kind === "dil") {
      const fallback = replaceMarkdownSvgAssets(
        message.interactive.fallbackMarkdown || message.blocks.find((block) => block.type === "markdown")?.value || "",
        assetPaths
      );
      return `<Message role={${JSON.stringify(message.role)}} label={${JSON.stringify(message.label)}}>\n\n<InteractiveDil id={${JSON.stringify(message.id)}} src={${JSON.stringify(dilSrc)}} fallbackMarkdown={${JSON.stringify(fallback)}} />\n\n</Message>`;
    }
    const blocks = message.blocks.map((block) => {
      switch (block.type) {
        case "text": return `<TextBlock value={${JSON.stringify(block.value)}} />`;
        case "markdown": return `<MarkdownBlock value={${JSON.stringify(replaceMarkdownSvgAssets(block.value, assetPaths))}} />`;
        case "table": return `<ConversationTable headers={${JSON.stringify(block.headers)}} rows={${JSON.stringify(block.rows)}} />`;
        case "formula": return `<Formula value={${JSON.stringify(block.value)}} display=${JSON.stringify(block.display)} />`;
        case "mathml": return `<Formula value={${JSON.stringify(block.markup)}} display=${JSON.stringify(block.display)} />`;
        case "svg": return `<SvgBlock src={${JSON.stringify(assetPaths.get(block.markup) || "")}} markup={${JSON.stringify(block.markup)}} />`;
        case "image": return `<ImageBlock src={${JSON.stringify(assetPaths.get(block.src) || block.src)}} alt={${JSON.stringify(block.alt)}} />`;
        case "link": return `<LinkBlock href={${JSON.stringify(block.href)}} label={${JSON.stringify(block.label)}} />`;
        case "unknown": return `<UnknownBlock component={${JSON.stringify(block.component)}} fallback={${JSON.stringify(block.fallback)}} />`;
      }
    }).filter(Boolean).join("\n\n");
    return `<Message role={${JSON.stringify(message.role)}} label={${JSON.stringify(message.label)}}>\n\n${blocks}\n\n</Message>`;
  }).join("\n\n");
  return `import { Message, TextBlock, MarkdownBlock, InteractiveDil, ConversationTable, Formula, SvgBlock, ImageBlock, LinkBlock, UnknownBlock } from "./runtime/components";\n\n${body}\n`;
}

const mdxRuntimeComponents = `import type { ReactNode } from "react";

export function Message({ role, label, children }: { role?: string; label?: string; children?: ReactNode }) {
  return <article><h2>{label || role || "消息"}</h2>{children}</article>;
}

export function TextBlock({ value }: { value: string }) {
  return <p>{value}</p>;
}

export function MarkdownBlock({ value }: { value: string }) {
  return <pre>{value}</pre>;
}

export function InteractiveDil({ id, src, fallbackMarkdown }: { id?: string; src?: string; fallbackMarkdown?: string }) {
  return <section data-interactive-dil={id || src}><pre>{fallbackMarkdown || "请使用 mdx-preview 或挂载 DilRenderer 以启用交互式可视化。"}</pre></section>;
}

export function ConversationTable({ headers, rows }: { headers: string[]; rows: string[][] }) {
  return <table><thead><tr>{headers.map((header) => <th key={header}>{header}</th>)}</tr></thead><tbody>{rows.map((row, rowIndex) => <tr key={rowIndex}>{row.map((cell, cellIndex) => <td key={cellIndex}>{cell}</td>)}</tr>)}</tbody></table>;
}

export function Formula({ value }: { value: string }) {
  return <code>{value}</code>;
}

export function SvgBlock({ src, markup }: { src?: string; markup?: string }) {
  return markup ? <span dangerouslySetInnerHTML={{ __html: sanitizeMarkup(markup) }} /> : <img src={src} alt="SVG 图形" />;
}

export function ImageBlock({ src, alt }: { src: string; alt?: string }) {
  return <img src={src} alt={alt || ""} />;
}

export function LinkBlock({ href, label }: { href: string; label: string }) {
  return <a href={href}>{label}</a>;
}

export function UnknownBlock({ component, fallback }: { component: string; fallback?: ReactNode }) {
  return <p>（{component}）{fallback || "暂不支持的组件"}</p>;
}

function sanitizeMarkup(value: string): string {
  return value
    .replace(/<script[\\s\\S]*?<\\/script>/gi, "")
    .replace(/\\son[a-z]+\\s*=\\s*(?:"[^"]*"|'[^']*'|[^\\s>]+)/gi, "")
    .replace(/\\s(?:href|xlink:href)\\s*=\\s*["']\\s*javascript:[^"']*["']/gi, "");
}
`;

function collectAssets(document: ConversationDocument): {
  items: ExportAsset[];
  paths: Map<string, string>;
} {
  const items = [...document.assets];
  const paths = new Map<string, string>();
  for (const existing of items) {
    const path = existing.localPath || existing.sourceUrl || "";
    if (!path) continue;
    paths.set(existing.id, path);
    if (existing.localPath) paths.set(existing.localPath, path);
    if (existing.sourceUrl) paths.set(existing.sourceUrl, path);
  }
  const add = (asset: ExportAsset, keys: string[]) => {
    items.push(asset);
    const path = asset.localPath || asset.sourceUrl || "";
    for (const key of keys) if (path) paths.set(key, path);
  };

  for (const message of document.messages) {
    for (const block of message.blocks) {
      if (block.type === "svg" && !paths.has(block.markup)) {
        const asset = createEmbeddedAsset("svg", "image/svg+xml", block.markup, message.id, items.length);
        add(asset, [block.markup, asset.id]);
      }
      if (block.type === "image" && !paths.has(block.src)) {
        const asset = createExternalAsset(block.src, message.id, items.length);
        add(asset, [block.src, asset.id]);
      }
      if (block.type === "markdown") {
        for (const markup of markdownSvgMarkup(block.value)) {
          if (paths.has(markup)) continue;
          const asset = createEmbeddedAsset("svg", "image/svg+xml", markup, message.id, items.length);
          add(asset, [markup, asset.id]);
        }
      }
    }
  }
  return { items, paths };
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function markdownSvgMarkup(value: string): string[] {
  return [...value.matchAll(/```svg\s*\n([\s\S]*?)\n```/gi)]
    .map((match) => match[1].trim())
    .filter(Boolean);
}

function createEmbeddedAsset(
  kind: ExportAsset["kind"],
  mime: string,
  content: string,
  messageId: string,
  index: number
): ExportAsset {
  const id = `${kind}-${messageId}-${index}`;
  return {
    id,
    kind,
    mime,
    localPath: `assets/${kind}/${id}.${kind === "svg" ? "svg" : "bin"}`,
    content,
    status: "embedded"
  };
}

function createExternalAsset(sourceUrl: string, messageId: string, index: number): ExportAsset {
  const id = `image-${messageId}-${index}`;
  return {
    id,
    kind: "image",
    mime: "application/octet-stream",
    sourceUrl,
    status: "external"
  };
}
