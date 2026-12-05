import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import type {
  ConversationDocument,
  ExportAsset,
  ExportBundle,
  ExportFormat,
  ExportPageNavigation,
  ExportSettings,
  SourceConversation,
  TextbookChapter,
  TextbookDocument,
  TextbookLesson
} from "./contracts";
import {
  createHtmlBundle,
  createMarkdownBundle,
  createMdxBundle,
  renderSingleMarkdownWithSplits
} from "./bundle";
import { DIL_RUNTIME_CSS } from "./dil-runtime";
import { INTERACTIVE_HTML_RUNTIME_JS } from "./generated-html-runtime";
import { MDX_RUNTIME_COMPONENTS_JS } from "./generated-mdx-runtime";
import {
  isConversationDocument,
  isWorkspaceDocument,
  parseSourceZipFiles
} from "./source-bundle";
import {
  collectAssetsForSources,
  createSourceConversation,
  getReferencedSourceIds,
  materializeChapterDocument,
  materializeLessonDocument,
  materializeTextbookDocument,
  migrateV1WorkspaceToTextbook
} from "./textbook";
import { EXPORT_PAGE_CSS } from "../runtime/ConversationPreview";

type SerializedSourceEntry = {
  id: string;
  file: string;
  importedAt: string;
  selectedMessageIds?: string[];
  initialExclusions?: SourceConversation["initialExclusions"];
};

type SerializedV2PackageManifest = {
  schemaVersion: 2;
  packageKind: "sources" | "textbook";
  exportedAt: string;
  book?: TextbookDocument;
  sourceEntries: SerializedSourceEntry[];
  assets: Array<Omit<ExportAsset, "content">>;
};

export type StudioImportResult =
  | { kind: "textbook"; book: TextbookDocument; sources: SourceConversation[] }
  | { kind: "sources"; sources: SourceConversation[] };

function safeFileSegment(raw: string, maxLen = 64): string {
  return raw
    .replace(/[\\/:*?"<>|\x00-\x1f]/g, " ")
    .replace(/\s+/g, " ")
    .replace(/\.+$/g, "")
    .trim()
    .slice(0, maxLen)
    .replace(/\.+$/g, "")
    .trim();
}

function encodeRelHref(path: string): string {
  return path.split("/").map((seg) => encodeURIComponent(seg)).join("/");
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function stripAssetContent(assets: ExportAsset[]): Array<Omit<ExportAsset, "content">> {
  return assets.map(({ content: _c, ...rest }) => rest);
}

function mimeForPath(path: string): string {
  const lower = path.toLowerCase();
  if (lower.endsWith(".svg")) return "image/svg+xml";
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  if (lower.endsWith(".webp")) return "image/webp";
  if (lower.endsWith(".gif")) return "image/gif";
  if (lower.endsWith(".avif")) return "image/avif";
  return "application/octet-stream";
}

function kindForPath(path: string): ExportAsset["kind"] {
  const lower = path.toLowerCase();
  if (lower.endsWith(".svg")) return "svg";
  if (/\.(png|jpe?g|webp|gif|avif)$/i.test(lower)) return "image";
  if (/\.(woff2?|ttf|otf)$/i.test(lower)) return "font";
  return "other";
}

function attachAssetsFromZip(declared: ExportAsset[], files: Record<string, Uint8Array>): ExportAsset[] {
  const byPath = new Map<string, ExportAsset>();
  for (const asset of declared) {
    const norm = asset.localPath?.replace(/^\.\//, "");
    if (norm) {
      const content = files[norm];
      byPath.set(norm, { ...asset, localPath: norm, ...(content ? { content } : {}) });
    } else if (asset.id) {
      byPath.set(asset.id, asset);
    }
  }
  for (const [path, bytes] of Object.entries(files)) {
    if (!path.startsWith("assets/") || path.endsWith("/") || path.startsWith("assets/widgets/")) continue;
    if (byPath.has(path)) continue;
    const id = path.replace(/^assets\/(?:images|svg)\//, "").replace(/\.[^.]+$/, "") || path;
    byPath.set(path, {
      id,
      kind: kindForPath(path),
      mime: mimeForPath(path),
      localPath: path,
      content: bytes,
      status: "downloaded"
    });
  }
  return Array.from(byPath.values());
}

// ---------- V2 Lossless Source / Textbook Package Pack & Unpack ----------

export function createSourcesOnlyBundle(sources: SourceConversation[], title = "ChatGPT 会话素材包"): ExportBundle {
  const files: ExportBundle["files"] = [];
  const sourceRecord = Object.fromEntries(sources.map((s) => [s.id, s]));
  const allAssets = collectAssetsForSources(sourceRecord);
  const usedPaths = new Set<string>();
  const sourceEntries: SerializedSourceEntry[] = [];

  for (const src of sources) {
    const base = src.id.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 80) || "source";
    let relPath = `sources/${base}.json`;
    let n = 2;
    while (usedPaths.has(relPath)) {
      relPath = `sources/${base}-${n++}.json`;
    }
    usedPaths.add(relPath);
    sourceEntries.push({
      id: src.id,
      file: relPath,
      importedAt: src.importedAt,
      ...(src.selectedMessageIds?.length ? { selectedMessageIds: src.selectedMessageIds } : {}),
      ...(src.initialExclusions && Object.keys(src.initialExclusions).length > 0
        ? { initialExclusions: src.initialExclusions }
        : {})
    });
    files.push({
      path: relPath,
      mime: "application/json;charset=utf-8",
      content: JSON.stringify({
        ...src.document,
        id: src.id,
        assets: stripAssetContent(src.document.assets || [])
      }, null, 2)
    });
  }

  const manifest: SerializedV2PackageManifest = {
    schemaVersion: 2,
    packageKind: "sources",
    exportedAt: new Date().toISOString(),
    sourceEntries,
    assets: stripAssetContent(allAssets)
  };

  files.unshift({
    path: "workspace.json",
    mime: "application/json;charset=utf-8",
    content: JSON.stringify(manifest, null, 2)
  });

  files.push({
    path: "README.md",
    mime: "text/markdown;charset=utf-8",
    content: `# ${title}\n\n包含 ${sources.length} 个无损原始 ChatGPT 会话素材及本地化高清图。拖入 **ChatGPT Export Studio** 即可存入素材库并按章/讲编排教材。\n`
  });

  const writtenAssets = new Set<string>();
  for (const asset of allAssets) {
    if (!asset.localPath || asset.content == null) continue;
    const norm = asset.localPath.replace(/^\.\//, "");
    if (writtenAssets.has(norm)) continue;
    writtenAssets.add(norm);
    files.push({ path: norm, mime: asset.mime || mimeForPath(norm), content: asset.content });
  }

  return { entry: "workspace.json", files };
}

export function createTextbookSourceBundle(
  book: TextbookDocument,
  allSources: Record<string, SourceConversation>
): ExportBundle {
  const referencedIds = getReferencedSourceIds(book);
  const referencedSources = Array.from(referencedIds)
    .map((id) => allSources[id])
    .filter((s): s is SourceConversation => Boolean(s));

  const baseBundle = createSourcesOnlyBundle(referencedSources, book.title);
  const manifestFile = baseBundle.files.find((f) => f.path === "workspace.json");
  if (manifestFile && typeof manifestFile.content === "string") {
    const parsed = JSON.parse(manifestFile.content) as SerializedV2PackageManifest;
    parsed.packageKind = "textbook";
    parsed.book = book;
    manifestFile.content = JSON.stringify(parsed, null, 2);
  }
  return baseBundle;
}

export function packBundleBytes(bundle: ExportBundle): Uint8Array {
  return zipSync(Object.fromEntries(bundle.files.map((file) => [
    file.path,
    typeof file.content === "string" ? strToU8(file.content) : file.content
  ])));
}

export function parseAnyZipToStudioImport(
  zipBytes: Uint8Array,
  fallbackTitle?: string
): StudioImportResult {
  const files = unzipSync(zipBytes);

  if (files["workspace.json"]) {
    const raw = JSON.parse(strFromU8(files["workspace.json"])) as Record<string, unknown>;
    if (raw.schemaVersion === 2 && Array.isArray(raw.sourceEntries)) {
      const manifest = raw as unknown as SerializedV2PackageManifest;
      const allAssets = attachAssetsFromZip((manifest.assets || []) as ExportAsset[], files);
      const assetByPath = new Map(allAssets.filter((a) => a.localPath).map((a) => [a.localPath!, a]));

      const sources: SourceConversation[] = [];
      for (const entry of manifest.sourceEntries) {
        const bytes = files[entry.file.replace(/^\.\//, "")];
        if (!bytes) continue;
        const conv = JSON.parse(strFromU8(bytes)) as ConversationDocument;
        if (!isConversationDocument(conv)) continue;
        const hydratedAssets = (conv.assets || []).map((a) => {
          const norm = a.localPath?.replace(/^\.\//, "");
          return norm && assetByPath.has(norm) ? assetByPath.get(norm)! : a;
        });
        // Also attach any zip asset referenced in blocks/interactive if conv.assets was empty
        const finalAssets = hydratedAssets.length > 0 ? hydratedAssets : allAssets;
        sources.push(createSourceConversation(
          { ...conv, id: entry.id, assets: finalAssets },
          {
            importedAt: entry.importedAt,
            selectedMessageIds: entry.selectedMessageIds,
            initialExclusions: entry.initialExclusions
          }
        ));
      }

      if (manifest.packageKind === "textbook" && manifest.book) {
        return { kind: "textbook", book: manifest.book, sources };
      }
      return { kind: "sources", sources };
    }

    // Legacy v1 WorkspaceDocument -> migrate cleanly
    const v1 = parseSourceZipFiles(files);
    const migrated = migrateV1WorkspaceToTextbook(v1);
    return { kind: "textbook", book: migrated.book, sources: migrated.sources };
  }

  // Legacy *-mdx.zip
  if (files["conversation-data.json"]) {
    const rawDoc = JSON.parse(strFromU8(files["conversation-data.json"])) as ConversationDocument;
    if (isConversationDocument(rawDoc)) {
      const assets = attachAssetsFromZip(rawDoc.assets || [], files);
      return {
        kind: "sources",
        sources: [createSourceConversation({ ...rawDoc, title: rawDoc.title || fallbackTitle || "导入的会话", assets })]
      };
    }
  }

  // Legacy *-html.zip (data.js)
  if (files["data.js"]) {
    const content = strFromU8(files["data.js"]).trim();
    const match = /window\.__CHATGPT_EXPORT_DATA__\s*=\s*([\s\S]+?);?\s*$/.exec(content);
    if (match?.[1]) {
      const rawDoc = JSON.parse(match[1]) as ConversationDocument;
      if (isConversationDocument(rawDoc)) {
        const assets = attachAssetsFromZip(rawDoc.assets || [], files);
        return {
          kind: "sources",
          sources: [createSourceConversation({ ...rawDoc, title: rawDoc.title || fallbackTitle || "导入的会话", assets })]
        };
      }
    }
  }

  throw new Error("未识别的压缩包格式：支持 *-source.zip、*-mdx.zip 与 *-html.zip");
}

export function parseJsonToStudioImport(
  rawJson: unknown,
  fallbackTitle?: string
): StudioImportResult {
  if (rawJson && typeof rawJson === "object") {
    const rec = rawJson as Record<string, unknown>;
    if (rec.schemaVersion === 2 && rec.book && Array.isArray(rec.sources)) {
      return {
        kind: "textbook",
        book: rec.book as TextbookDocument,
        sources: rec.sources as SourceConversation[]
      };
    }
    if (isWorkspaceDocument(rawJson)) {
      const migrated = migrateV1WorkspaceToTextbook(rawJson);
      return { kind: "textbook", book: migrated.book, sources: migrated.sources };
    }
    if (isConversationDocument(rawJson)) {
      return {
        kind: "sources",
        sources: [createSourceConversation({ ...rawJson, title: rawJson.title || fallbackTitle || "导入的会话" })]
      };
    }
  }
  throw new Error("无法识别的 JSON 文件：需要教材工程 JSON 或对话 JSON");
}

// ---------- Textbook Multi-Granularity Exporters (single / per-lesson / per-chapter) ----------

type UnitDescriptor = {
  id: string;
  title: string;
  chapterTitle?: string;
  path: string;
  depth: number; // 1 = lessons/foo.ext, 2 = 01-chapter/01-lesson.ext
  doc: ConversationDocument;
};

function buildUnitDescriptors(
  book: TextbookDocument,
  sources: Record<string, SourceConversation>,
  mode: "per-lesson" | "per-chapter",
  extension: "html" | "md" | "mdx"
): UnitDescriptor[] {
  const activeChapters = book.chapters
    .map((ch) => ({ ...ch, lessons: ch.lessons.filter((l) => l.included !== false) }))
    .filter((ch) => ch.lessons.length > 0);

  if (mode === "per-chapter") {
    const digits = Math.max(2, String(activeChapters.length).length);
    const used = new Set<string>();
    return activeChapters.map((ch, idx) => {
      const num = String(idx + 1).padStart(digits, "0");
      const base = `${num}-${safeFileSegment(ch.title, 56) || `chapter-${num}`}`;
      let path = `chapters/${base}.${extension}`;
      let n = 2;
      while (used.has(path.toLowerCase())) path = `chapters/${base}-${n++}.${extension}`;
      used.add(path.toLowerCase());
      return {
        id: ch.id,
        title: ch.title,
        path,
        depth: 1,
        doc: materializeChapterDocument(ch, sources, { applyExclusions: true, includeLessonHeadings: true })
      };
    });
  }

  // per-lesson: chapter subdirectories when >= 2 active chapters, flat lessons/ when 1 chapter
  const useChapterDirs = activeChapters.length >= 2;
  const chDigits = Math.max(2, String(activeChapters.length).length);
  const usedPaths = new Set<string>();
  const units: UnitDescriptor[] = [];
  let globalIndex = 0;

  activeChapters.forEach((ch, chIdx) => {
    const chNum = String(chIdx + 1).padStart(chDigits, "0");
    const chDir = `${chNum}-${safeFileSegment(ch.title, 44) || `chapter-${chNum}`}`;
    const lesDigits = Math.max(2, String(ch.lessons.length).length);

    ch.lessons.forEach((lesson, lesIdx) => {
      globalIndex += 1;
      const num = String(useChapterDirs ? lesIdx + 1 : globalIndex).padStart(lesDigits, "0");
      const base = `${num}-${safeFileSegment(lesson.title, 56) || `lesson-${num}`}`;
      const folder = useChapterDirs ? chDir : "lessons";
      let path = `${folder}/${base}.${extension}`;
      let n = 2;
      while (usedPaths.has(path.toLowerCase())) path = `${folder}/${base}-${n++}.${extension}`;
      usedPaths.add(path.toLowerCase());

      units.push({
        id: lesson.id,
        title: lesson.title,
        chapterTitle: ch.title,
        path,
        depth: 1,
        doc: materializeLessonDocument(lesson, ch, sources, { applyExclusions: true })
      });
    });
  });

  return units;
}

function rewriteRelativePaths(text: string, fromDepth: number): string {
  const prefix = "../".repeat(fromDepth);
  return text
    .replace(/(\]\()(?:\.\.?\/)?(assets\/)/g, `$1${prefix}$2`)
    .replace(/(["'])(?:\.\.?\/)?(assets\/)/g, `$1${prefix}$2`)
    .replace(/(from\s+["'])(?:\.\.?\/)?(runtime\/components\.js["'])/g, `$1${prefix}$2`);
}

function rewriteDocAssetPaths(doc: ConversationDocument, prefix: string): ConversationDocument {
  const fix = (p: string) => {
    const trimmed = p.trim();
    if (trimmed.startsWith(`${prefix}assets/`)) return trimmed;
    if (trimmed.startsWith("./assets/")) return `${prefix}${trimmed.slice(2)}`;
    if (trimmed.startsWith("assets/")) return `${prefix}${trimmed}`;
    return trimmed;
  };
  return {
    ...doc,
    messages: doc.messages.map((m) => ({
      ...m,
      blocks: m.blocks.map((b) => {
        if (b.type === "image") return { ...b, src: fix(b.src) };
        if (b.type === "markdown") return { ...b, value: rewriteRelativePaths(b.value, prefix.split("../").length - 1) };
        return b;
      }),
      ...(m.interactive?.appData ? {
        interactive: (() => {
          const cloned = JSON.parse(JSON.stringify(m.interactive)) as NonNullable<typeof m.interactive>;
          const results = (cloned.appData?.opGenui as Record<string, unknown> | undefined)?.componentResults as Record<string, unknown> | undefined;
          if (results && typeof results === "object") {
            for (const entry of Object.values(results)) {
              const images = ((entry as Record<string, unknown>)?.state as Record<string, unknown> | undefined)?.images;
              if (!Array.isArray(images)) continue;
              for (const item of images) {
                if (!item || typeof item !== "object") continue;
                const img = item as Record<string, unknown>;
                if (typeof img.content_url === "string") img.content_url = fix(img.content_url);
                if (typeof img.thumbnail_url === "string") img.thumbnail_url = fix(img.thumbnail_url);
              }
            }
          }
          return cloned;
        })()
      } : {})
    })),
    assets: doc.assets.map(({ content: _c, ...rest }) => rest)
  };
}

function relativeHref(fromPath: string, toPath: string): string {
  const fromParts = fromPath.split("/").slice(0, -1);
  const toParts = toPath.split("/");
  let common = 0;
  while (common < fromParts.length && common < toParts.length - 1 && fromParts[common] === toParts[common]) {
    common += 1;
  }
  const ups = Array(fromParts.length - common).fill("..");
  const rel = [...ups, ...toParts.slice(common)];
  const joined = rel.join("/");
  return encodeRelHref(joined.startsWith(".") ? joined : `./${joined}`);
}

function buildTextbookHtmlIndex(title: string, units: UnitDescriptor[], mode: "per-lesson" | "per-chapter"): string {
  const safeTitle = escapeHtml(title || "ChatGPT 教材");
  let lastChapter: string | undefined;
  const distinctChapters = new Set(units.map((u) => u.chapterTitle).filter(Boolean));
  const groupByChapter = mode === "per-lesson" && distinctChapters.size >= 2;

  const cards = units.map((unit, idx) => {
    const chHeading = groupByChapter && unit.chapterTitle && unit.chapterTitle !== lastChapter
      ? (lastChapter = unit.chapterTitle, `<h2 class="index-chapter-heading">${escapeHtml(unit.chapterTitle)}</h2>`)
      : "";
    return [
      chHeading,
      `<a class="index-card" href="./${encodeRelHref(unit.path)}">`,
      `  <div class="index-card-meta"><span class="index-card-num">#${idx + 1}</span></div>`,
      `  <h2 class="index-card-title">${escapeHtml(unit.title)}</h2>`,
      `</a>`
    ].filter(Boolean).join("\n");
  }).join("\n");

  const indexCss = `
.index-list { display: flex; flex-direction: column; gap: 12px; }
.index-chapter-heading { margin: 20px 0 6px; font-size: 16px; font-weight: 700; color: var(--dil-title); padding-bottom: 6px; border-bottom: 1px solid var(--dil-border); }
.index-chapter-heading:first-child { margin-top: 4px; }
.index-card { display: block; padding: 14px 16px; border-radius: 14px; border: 1px solid var(--dil-border); background: var(--dil-card-bg); text-decoration: none; color: inherit; transition: border-color 0.15s ease, transform 0.15s ease; }
.index-card:hover { border-color: var(--dil-title); transform: translateY(-1px); }
.index-card-meta { display: flex; align-items: center; gap: 8px; margin-bottom: 4px; font-size: 12px; }
.index-card-num { font-family: ui-monospace, monospace; color: var(--dil-muted); }
.index-card-title { margin: 0; font-size: 15px; font-weight: 600; line-height: 1.4; color: var(--dil-title); }`;

  return [
    "<!doctype html>",
    '<html lang="zh-CN">',
    "<head>",
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width,initial-scale=1">',
    '<meta name="color-scheme" content="light dark">',
    `<title>${safeTitle}</title>`,
    `<style>${DIL_RUNTIME_CSS}\n${EXPORT_PAGE_CSS}\n${indexCss}</style>`,
    "</head>",
    "<body>",
    '<main class="export-page">',
    '  <header class="export-header">',
    `    <h1>${safeTitle}</h1>`,
    `    <p class="export-meta">共 ${units.length} ${mode === "per-chapter" ? "章" : "讲"} · 离线独立页面</p>`,
    "  </header>",
    `  <section class="index-list">\n${cards}\n  </section>`,
    "</main>",
    "</body>",
    "</html>"
  ].join("\n");
}

function buildTextbookMarkdownIndex(title: string, units: UnitDescriptor[], mode: "per-lesson" | "per-chapter"): string {
  const lines = [`# ${title || "ChatGPT 教材"}`, "", `共 ${units.length} ${mode === "per-chapter" ? "章" : "讲"}：`, ""];
  const distinctChapters = new Set(units.map((u) => u.chapterTitle).filter(Boolean));
  const groupByChapter = mode === "per-lesson" && distinctChapters.size >= 2;
  let lastChapter: string | undefined;

  units.forEach((unit, idx) => {
    if (groupByChapter && unit.chapterTitle && unit.chapterTitle !== lastChapter) {
      if (lastChapter !== undefined) lines.push("");
      lines.push(`## ${unit.chapterTitle}`, "");
      lastChapter = unit.chapterTitle;
    }
    lines.push(`- [${idx + 1}. ${unit.title}](./${encodeRelHref(unit.path)})`);
  });
  return `${lines.join("\n")}\n`;
}

export function createTextbookExportBundle(
  book: TextbookDocument,
  sources: Record<string, SourceConversation>,
  format: ExportFormat,
  settings: ExportSettings
): ExportBundle {
  if (format === "source-package") {
    return createTextbookSourceBundle(book, sources);
  }

  const splitMode = settings.splitMode === "per-chapter"
    ? "per-chapter"
    : settings.splitMode === "per-lesson" || settings.splitMode === "per-message"
      ? "per-lesson"
      : "single";

  if (splitMode === "single") {
    const fullDoc = materializeTextbookDocument(book, sources, { applyExclusions: true });
    const ids = fullDoc.messages.map((m) => m.id);
    if (ids.length === 0) throw new Error("当前教材没有可导出的内容");

    if (format === "html-package") return createHtmlBundle(fullDoc, ids, { splitMode: "single" });
    if (format === "mdx-package") return createMdxBundle(fullDoc, ids, undefined, { splitMode: "single" });
    if (format === "markdown-package") return createMarkdownBundle(fullDoc, ids, undefined, { splitMode: "single" });
    const md = renderSingleMarkdownWithSplits(fullDoc, ids);
    return {
      entry: "book.md",
      files: [{ path: "book.md", mime: "text/markdown;charset=utf-8", content: md }]
    };
  }

  const ext = format === "html-package" ? "html" : format === "mdx-package" ? "mdx" : "md";
  const units = buildUnitDescriptors(book, sources, splitMode, ext).filter((u) => u.doc.messages.length > 0);
  if (units.length === 0) throw new Error("当前教材没有可导出的内容");

  const includeIndex = settings.includeIndex !== false;
  const files: ExportBundle["files"] = [];
  const writtenExtras = new Map<string, ExportBundle["files"][number]>();

  if (format === "html-package") {
    if (includeIndex) {
      files.push({
        path: "index.html",
        mime: "text/html;charset=utf-8",
        content: buildTextbookHtmlIndex(book.title, units, splitMode)
      });
    }

    units.forEach((unit, idx) => {
      const prev = idx > 0 ? units[idx - 1] : undefined;
      const next = idx < units.length - 1 ? units[idx + 1] : undefined;
      const prefix = "../".repeat(unit.depth);
      const nav: ExportPageNavigation = {
        ...(includeIndex ? { indexHref: `${prefix}index.html`, indexLabel: "返回目录" } : {}),
        ...(prev ? { prevHref: relativeHref(unit.path, prev.path), prevLabel: prev.title } : {}),
        ...(next ? { nextHref: relativeHref(unit.path, next.path), nextLabel: next.title } : {}),
        positionLabel: `${idx + 1} / ${units.length}`
      };
      const readyDoc = { ...rewriteDocAssetPaths(unit.doc, prefix), navigation: nav };
      const safeJson = JSON.stringify(readyDoc).replace(/</g, "\\u003c");
      const html = [
        "<!doctype html>",
        '<html lang="zh-CN">',
        "<head>",
        '<meta charset="utf-8">',
        '<meta name="viewport" content="width=device-width,initial-scale=1">',
        '<meta name="color-scheme" content="light dark">',
        `<title>${escapeHtml(unit.title)}</title>`,
        `<style>${DIL_RUNTIME_CSS}\n${EXPORT_PAGE_CSS}</style>`,
        "</head>",
        "<body>",
        '<div id="app"></div>',
        `<script id="chatgpt-export-data" type="application/json">${safeJson}</script>`,
        `<script src="${prefix}runtime.js"></script>`,
        "</body>",
        "</html>"
      ].join("\n");
      files.push({ path: unit.path, mime: "text/html;charset=utf-8", content: html });

      for (const asset of unit.doc.assets) {
        if (!asset.localPath || asset.content == null) continue;
        const norm = asset.localPath.replace(/^\.\//, "");
        if (!writtenExtras.has(norm)) {
          writtenExtras.set(norm, { path: norm, mime: asset.mime || mimeForPath(norm), content: asset.content });
        }
      }
    });

    files.push({ path: "runtime.js", mime: "application/javascript;charset=utf-8", content: INTERACTIVE_HTML_RUNTIME_JS });
    files.push(...writtenExtras.values());
    return { entry: includeIndex ? "index.html" : units[0]!.path, files };
  }

  // Markdown / Markdown-package / MDX-package
  if (includeIndex) {
    files.push({
      path: format === "mdx-package" ? "README.md" : "index.md",
      mime: "text/markdown;charset=utf-8",
      content: buildTextbookMarkdownIndex(book.title, units, splitMode)
    });
  }

  for (const unit of units) {
    const ids = unit.doc.messages.map((m) => m.id);
    if (format === "markdown") {
      const md = renderSingleMarkdownWithSplits(unit.doc, ids);
      files.push({ path: unit.path, mime: "text/markdown;charset=utf-8", content: md });
      continue;
    }

    const subBundle = format === "mdx-package"
      ? createMdxBundle(unit.doc, ids, undefined, { splitMode: "single" })
      : createMarkdownBundle(unit.doc, ids, undefined, { splitMode: "single" });

    const entryFile = subBundle.files.find((f) => f.path === subBundle.entry);
    const body = typeof entryFile?.content === "string" ? rewriteRelativePaths(entryFile.content, unit.depth) : "";
    files.push({
      path: unit.path,
      mime: format === "mdx-package" ? "text/mdx;charset=utf-8" : "text/markdown;charset=utf-8",
      content: body
    });

    for (const f of subBundle.files) {
      if (f.path.startsWith("assets/") && !writtenExtras.has(f.path)) {
        writtenExtras.set(f.path, f);
      }
    }
  }

  if (format === "mdx-package") {
    files.push(
      { path: "runtime/components.js", mime: "application/javascript;charset=utf-8", content: MDX_RUNTIME_COMPONENTS_JS },
      {
        path: "jsconfig.json",
        mime: "application/json;charset=utf-8",
        content: JSON.stringify({ compilerOptions: { baseUrl: ".", moduleResolution: "node", jsx: "react" } }, null, 2)
      },
      {
        path: "package.json",
        mime: "application/json;charset=utf-8",
        content: JSON.stringify({
          private: true,
          type: "module",
          dependencies: { "@mdx-js/react": "^3.1.0", react: "^19.0.0", "remark-gfm": "^4.0.0" }
        }, null, 2)
      }
    );
  }

  files.push(...writtenExtras.values());
  return { entry: includeIndex ? (format === "mdx-package" ? "README.md" : "index.md") : units[0]!.path, files };
}
