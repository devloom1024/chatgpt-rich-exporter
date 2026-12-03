import type { ConversationDocument, ExportAsset, ExportBundle, Message } from "./contracts";
import { DIL_RUNTIME_CSS } from "./dil-runtime";
import { INTERACTIVE_HTML_RUNTIME_JS } from "./generated-html-runtime";
import { splitDilToIdiomaticMdx, type MdxSplitResult } from "./mdx-splitter";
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
  selectedIds: string[],
  preSplitResults?: Record<string, MdxSplitResult | null>
): ExportBundle {
  const selected = selectMessages(document, selectedIds);
  const assets = collectAssets(selected);
  const extraFiles: ExportBundle["files"] = [];
  const extraAssets: ExportAsset[] = [];

  const mdxOutput = renderIdiomaticMdx(selected.messages, assets.items, extraFiles, extraAssets, preSplitResults);
  const allAssets = [...assets.items, ...extraAssets];
  const serializableDoc = stripBinaryAssets(selected, allAssets);

  const files: ExportBundle["files"] = [
    {
      path: "conversation.mdx",
      mime: "text/mdx;charset=utf-8",
      content: mdxOutput
    },
    {
      path: "conversation-data.json",
      mime: "application/json;charset=utf-8",
      content: JSON.stringify(serializableDoc, null, 2)
    },
    {
      path: "manifest.json",
      mime: "application/json;charset=utf-8",
      content: JSON.stringify(manifestFor(selected, allAssets), null, 2)
    },
    {
      path: "README.md",
      mime: "text/markdown;charset=utf-8",
      content: "# ChatGPT 对话 MDX 资源包\n\n`conversation.mdx` 以原生 Markdown 为主，仅在需要图集、引用或交互实验处嵌入轻量组件。使用 `mdx-preview` 或支持 `remark-gfm` 的 React + MDX 环境打开即可。\n"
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
          "react": "^19.0.0",
          "remark-gfm": "^4.0.0"
        }
      }, null, 2)
    },
    ...extraFiles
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

function escapeMdxProse(value: string): string {
  return value.replace(/([{}<>])/g, "\\$1");
}

function escapeMarkdownForMdx(value: string): string {
  const lines = value.replace(/\r\n/g, "\n").split("\n");
  let inCode = false;
  return lines.map((line) => {
    if (line.trim().startsWith("```")) {
      inCode = !inCode;
      return line;
    }
    if (inCode) return line;
    return line.replace(/([{}<>])/g, "\\$1");
  }).join("\n");
}

function renderIdiomaticMdx(
  messages: Message[],
  assets: ExportAsset[],
  extraFiles: ExportBundle["files"],
  extraAssets: ExportAsset[],
  preSplitResults?: Record<string, MdxSplitResult | null>
): string {
  const assetPaths = new Map(assets.flatMap((asset) => {
    const path = asset.localPath || asset.sourceUrl || "";
    return path ? [[asset.id, path], [asset.sourceUrl || asset.id, path], [typeof asset.content === "string" ? asset.content : "", path]] : [];
  }));

  const usedComponents = new Set<string>();
  const isMultiTurn = messages.length > 1;

  const sections = messages.map((message) => {
    if (message.interactive?.kind === "dil" && message.interactive.code) {
      const split = preSplitResults && message.id in preSplitResults
        ? preSplitResults[message.id]
        : splitDilToIdiomaticMdx(message.id, message.interactive);
      if (split && split.markdown.trim()) {
        for (const comp of split.usedComponents) usedComponents.add(comp);
        for (const svg of split.svgAssets) {
          extraFiles.push({ path: svg.path, mime: "image/svg+xml", content: svg.markup });
          extraAssets.push({
            id: svg.path.replace(/^assets\/svg\//, "").replace(/\.svg$/, ""),
            kind: "svg",
            mime: "image/svg+xml",
            localPath: svg.path,
            status: "embedded"
          });
        }
        for (const widget of split.widgetAssets) {
          extraFiles.push({
            path: widget.path,
            mime: "application/json;charset=utf-8",
            content: JSON.stringify(widget.data, null, 2)
          });
        }
        return split.markdown;
      }

      // Fallback when DIL code cannot be split into top-level blocks
      const safeId = message.id.replace(/[^a-zA-Z0-9_-]/g, "_");
      const widgetPath = `assets/widgets/${safeId}.json`;
      extraFiles.push({
        path: widgetPath,
        mime: "application/json;charset=utf-8",
        content: JSON.stringify(message.interactive, null, 2)
      });
      usedComponents.add("InteractiveWidget");
      const fallback = replaceMarkdownSvgAssets(
        message.interactive.fallbackMarkdown || message.blocks.find((block) => block.type === "markdown")?.value || "",
        assetPaths
      );
      return `<InteractiveWidget id={${JSON.stringify(message.id)}} src={${JSON.stringify(widgetPath)}} fallbackMarkdown={${JSON.stringify(fallback)}} />`;
    }

    const blocks = message.blocks.map((block) => {
      switch (block.type) {
        case "text":
          return escapeMdxProse(block.value);
        case "markdown":
          return escapeMarkdownForMdx(replaceMarkdownSvgAssets(block.value, assetPaths));
        case "table": {
          const header = block.headers.length ? block.headers : (block.rows[0] || []).map(() => "");
          const rows = block.headers.length ? block.rows : block.rows.slice(1);
          const cell = (v: string) => escapeMdxProse(v).replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
          return [
            `| ${header.map(cell).join(" | ")} |`,
            `| ${header.map(() => "---").join(" | ")} |`,
            ...rows.map((row) => `| ${header.map((_, idx) => cell(row[idx] || "")).join(" | ")} |`)
          ].join("\n");
        }
        case "formula":
          usedComponents.add("Formula");
          return `<Formula value={${JSON.stringify(block.value)}} display=${JSON.stringify(block.display)} />`;
        case "mathml":
          usedComponents.add("Formula");
          return `<Formula value={${JSON.stringify(block.markup)}} display=${JSON.stringify(block.display)} />`;
        case "svg": {
          const path = assetPaths.get(block.markup);
          if (path) return `![SVG 图形](${path})`;
          usedComponents.add("SvgBlock");
          return `<SvgBlock markup={${JSON.stringify(block.markup)}} />`;
        }
        case "image": {
          const src = assetPaths.get(block.src) || block.src;
          const alt = (block.alt || "").replace(/[\[\]\r\n]/g, " ");
          return `![${alt}](${src})`;
        }
        case "link": {
          const label = (block.label || block.href).replace(/[\[\]\r\n]/g, " ");
          return /^https?:\/\//i.test(block.href) ? `[${label}](${block.href})` : escapeMdxProse(label);
        }
        case "unknown":
          usedComponents.add("UnknownBlock");
          return `<UnknownBlock component={${JSON.stringify(block.component)}} fallback={${JSON.stringify(block.fallback)}} />`;
      }
    }).filter(Boolean).join("\n\n");

    if (!blocks) return "";
    if (isMultiTurn && message.role === "user") {
      return blocks.split("\n").map((line, index) => (index === 0 ? `> **你：** ${line}` : `> ${line}`)).join("\n");
    }
    return blocks;
  }).filter(Boolean);

  const body = sections.join("\n\n---\n\n");
  if (!usedComponents.size) return `${body}\n`;
  const importList = Array.from(usedComponents).join(", ");
  return `import { ${importList} } from "./runtime/components";\n\n${body}\n`;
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
  return <section data-interactive-dil={id || src}><pre>{fallbackMarkdown || "请使用 mdx-preview 或挂载 DilRenderer 以渲染组件。"}</pre></section>;
}

export function InteractiveWidget({ id, title, src, fallbackMarkdown }: { id?: string; title?: string; src?: string; fallbackMarkdown?: string }) {
  return <section data-interactive-widget={id || src}>{title && <h3>{title}</h3>}<pre>{fallbackMarkdown || "请使用 mdx-preview 或挂载 DilRenderer 以渲染此实验组件。"}</pre></section>;
}

export function ImageGallery({ images }: { layout?: string; images: Array<{ src: string; title?: string }> }) {
  return <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(180px, 1fr))", gap: 8 }}>{images.map((img, i) => <img key={i} src={img.src} alt={img.title || ""} style={{ width: "100%", borderRadius: 12 }} />)}</div>;
}

export function ImageGrid({ columns = 3, items }: { columns?: number; items: Array<{ src: string; title?: string; caption?: string }> }) {
  return <div style={{ display: "grid", gridTemplateColumns: \`repeat(\${columns}, minmax(0, 1fr))\`, gap: 12 }}>{items.map((item, i) => <figure key={i} style={{ margin: 0 }}><img src={item.src} alt={item.title || ""} style={{ width: "100%", borderRadius: 12 }} />{item.title && <figcaption><strong>{item.title}</strong>{item.caption ? \` — \${item.caption}\` : ""}</figcaption>}</figure>)}</div>;
}

export function FileCite({ name, pages }: { name: string; pages?: string }) {
  return <span>📄 {name}{pages ? \` P.\${pages}\` : ""}</span>;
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
