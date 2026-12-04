import type { ConversationDocument, ExportAsset, ExportBundle, Message } from "./contracts";
import { DIL_RUNTIME_CSS } from "./dil-runtime";
import { INTERACTIVE_HTML_RUNTIME_JS } from "./generated-html-runtime";
import { MDX_RUNTIME_COMPONENTS_JS } from "./generated-mdx-runtime";
import { splitDilToIdiomaticMdx, splitDilToMarkdown, type MdxSplitResult } from "./mdx-splitter";
import { renderMarkdown, replaceMarkdownSvgAssets } from "./render";
import { selectMessages } from "./document";
import { EXPORT_PAGE_CSS } from "../runtime/ConversationPreview";

export function createMarkdownBundle(
  document: ConversationDocument,
  selectedIds: string[],
  preSplitResults?: Record<string, MdxSplitResult | null>
): ExportBundle {
  const selected = selectMessages(document, selectedIds);
  const assets = collectAssets(selected);
  const extraFiles: ExportBundle["files"] = [];
  const extraAssets: ExportAsset[] = [];

  const hasDil = selected.messages.some((m) => m.interactive?.kind === "dil" && Boolean(m.interactive.code));
  const markdownContent = hasDil
    ? renderObsidianMarkdown(selected.messages, assets.paths, extraFiles, extraAssets, preSplitResults)
    : renderMarkdown(selected.messages, assets.paths);

  const allAssets = [...assets.items, ...extraAssets];
  const files: ExportBundle["files"] = [
    {
      path: "conversation.md",
      mime: "text/markdown;charset=utf-8",
      content: markdownContent
    },
    {
      path: "manifest.json",
      mime: "application/json;charset=utf-8",
      content: JSON.stringify(manifestFor(selected, allAssets), null, 2)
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

  return { entry: "conversation.md", files };
}

export function renderSingleMarkdownWithSplits(
  document: ConversationDocument,
  selectedIds: string[],
  preSplitResults?: Record<string, MdxSplitResult | null>
): string {
  const selected = selectMessages(document, selectedIds);
  const assets = collectAssets(selected);
  const hasDil = selected.messages.some((m) => m.interactive?.kind === "dil" && Boolean(m.interactive.code));
  if (!hasDil) return renderMarkdown(selected.messages, assets.paths);
  return renderObsidianMarkdown(selected.messages, assets.paths, [], [], preSplitResults, false);
}

function renderObsidianMarkdown(
  messages: Message[],
  assetPaths: Map<string, string>,
  extraFiles: ExportBundle["files"],
  extraAssets: ExportAsset[],
  preSplitResults?: Record<string, MdxSplitResult | null>,
  extractSvgFiles = true
): string {
  const isMultiTurn = messages.length > 1;
  const sections = messages.map((message) => {
    if (message.interactive?.kind === "dil" && message.interactive.code) {
      const split = preSplitResults && message.id in preSplitResults
        ? preSplitResults[message.id]
        : splitDilToMarkdown(message.id, message.interactive, { extractSvgFiles });
      if (split && split.markdown.trim()) {
        if (extractSvgFiles) {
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
        }
        return split.markdown;
      }
    }

    const rendered = renderMarkdown([message], assetPaths).replace(/^## (?:user|assistant|system|未知角色)\n\n/, "");
    if (!rendered.trim()) return "";
    if (isMultiTurn && message.role === "user") {
      return rendered.split("\n").map((line, index) => (index === 0 ? `> **你：** ${line}` : `> ${line}`)).join("\n");
    }
    return rendered;
  }).filter(Boolean);

  return `${sections.join("\n\n---\n\n")}\n`;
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
      content: [
        "# ChatGPT 对话 MDX 资源包",
        "",
        "`conversation.mdx` 以原生 Markdown 为主，仅在需要图集、引用或交互实验处嵌入标准 React 组件。",
        "",
        "## 直接预览方式",
        "- **VS Code**：安装 `MDX Preview` 插件并打开此文件夹（确认信任工作区 / Trusted Mode），直接预览 `conversation.mdx` 即可渲染图集与交互组件，无需 `npm install`。",
        "- **本项目 mdx-preview**：直接将导出的 `.zip` 拖入预览页面即可。",
        "- **Obsidian**：Obsidian 原生不支持 `.mdx`，如需导入 Obsidian 笔记库，建议使用插件的「Markdown 资源包」导出格式。"
      ].join("\n") + "\n"
    },
    {
      path: "runtime/components.js",
      mime: "application/javascript;charset=utf-8",
      content: MDX_RUNTIME_COMPONENTS_JS
    },
    {
      path: "jsconfig.json",
      mime: "application/json;charset=utf-8",
      content: JSON.stringify({
        compilerOptions: {
          baseUrl: ".",
          moduleResolution: "node",
          jsx: "react"
        }
      }, null, 2)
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

function escapeMarkdownForMdx(value: string, onFormula?: () => void): string {
  const normalized = value.replace(/\r\n/g, "\n");
  const segments = normalized.split(/(```[\s\S]*?```)/g);

  return segments.map((segment, index) => {
    if (index % 2 === 1) return segment;

    const placeholders: string[] = [];
    const stash = (mdx: string) => {
      const token = `\u0000MDX${placeholders.length}\u0000`;
      placeholders.push(mdx);
      return token;
    };

    let working = segment.replace(/`[^`\n]+`/g, (codeSpan) => stash(codeSpan));

    if (onFormula) {
      working = working.replace(/\\\[([\s\S]+?)\\\]/g, (_match, expr: string) => {
        onFormula();
        return stash(`\n\n<Formula value={${JSON.stringify(expr.trim())}} display="block" />\n\n`);
      });
      working = working.replace(/\$\$([\s\S]+?)\$\$/g, (_match, expr: string) => {
        onFormula();
        return stash(`\n\n<Formula value={${JSON.stringify(expr.trim())}} display="block" />\n\n`);
      });
      working = working.replace(/\\\(([\s\S]+?)\\\)/g, (_match, expr: string) => {
        onFormula();
        return stash(`<Formula value={${JSON.stringify(expr.trim())}} display="inline" />`);
      });
    }

    working = working.replace(/([{}<>])/g, "\\$1");
    return working
      .replace(/\u0000MDX(\d+)\u0000/g, (_m, idx) => placeholders[Number(idx)] || "")
      .replace(/\n{3,}/g, "\n\n");
  }).join("");
}

function toRelPath(path: string): string {
  return path.startsWith("assets/") ? `./${path}` : path;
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
  const widgetImports: Array<{ varName: string; path: string }> = [];
  const isMultiTurn = messages.length > 1;
  let nextWidgetIndex = 1;

  const sections = messages.map((message) => {
    if (message.interactive?.kind === "dil" && message.interactive.code) {
      const split = preSplitResults && message.id in preSplitResults
        ? preSplitResults[message.id]
        : splitDilToIdiomaticMdx(message.id, message.interactive, { target: "mdx", widgetStartIndex: nextWidgetIndex });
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
        let sectionMd = split.markdown;
        for (const widget of split.widgetAssets) {
          const finalVar = `widget${nextWidgetIndex++}`;
          if (widget.varName && widget.varName !== finalVar) {
            sectionMd = sectionMd.split(`data={${widget.varName}}`).join(`data={${finalVar}}`);
          }
          extraFiles.push({
            path: widget.path,
            mime: "application/javascript;charset=utf-8",
            content: `export default ${JSON.stringify(widget.data, null, 2)};\n`
          });
          widgetImports.push({ varName: finalVar, path: widget.path });
        }
        return sectionMd;
      }

      // Fallback when DIL code cannot be split into top-level blocks
      const safeId = message.id.replace(/[^a-zA-Z0-9_-]/g, "_");
      const widgetPath = `assets/widgets/${safeId}.js`;
      const varName = `widget${nextWidgetIndex++}`;
      extraFiles.push({
        path: widgetPath,
        mime: "application/javascript;charset=utf-8",
        content: `export default ${JSON.stringify(message.interactive, null, 2)};\n`
      });
      widgetImports.push({ varName, path: widgetPath });
      usedComponents.add("InteractiveWidget");
      const fallback = replaceMarkdownSvgAssets(
        message.interactive.fallbackMarkdown || message.blocks.find((block) => block.type === "markdown")?.value || "",
        assetPaths
      );
      return `<InteractiveWidget id={${JSON.stringify(message.id)}} data={${varName}} fallbackMarkdown={${JSON.stringify(fallback)}} />`;
    }

    const blocks = message.blocks.map((block) => {
      switch (block.type) {
        case "text":
          return escapeMdxProse(block.value);
        case "markdown":
          return escapeMarkdownForMdx(replaceMarkdownSvgAssets(block.value, assetPaths), () => usedComponents.add("Formula"));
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
          if (path) return `![SVG 图形](${toRelPath(path)})`;
          usedComponents.add("SvgBlock");
          return `<SvgBlock markup={${JSON.stringify(block.markup)}} />`;
        }
        case "image": {
          const src = assetPaths.get(block.src) || block.src;
          const alt = (block.alt || "").replace(/[\[\]\r\n]/g, " ");
          return `![${alt}](${toRelPath(src)})`;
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
  const headerLines: string[] = [];
  if (usedComponents.size) {
    headerLines.push(`import { ${Array.from(usedComponents).join(", ")} } from "./runtime/components.js";`);
  }
  for (const w of widgetImports) {
    headerLines.push(`import ${w.varName} from "./${w.path}";`);
  }
  if (!headerLines.length) return `${body}\n`;
  return `${headerLines.join("\n")}\n\n${body}\n`;
}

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
