import { strFromU8, unzipSync } from "fflate";
import type {
  ConversationDocument,
  ExportAsset,
  InteractiveData,
  WorkspaceDocument
} from "@core/contracts";
import { parseAnyZipToWorkspace, parseJsonToWorkspace } from "@core/source-bundle";

export type LoadedMdxFile = {
  path: string;
  title: string;
  content: string;
};

export type LoadedPreviewBundle = {
  document?: ConversationDocument;
  workspace?: WorkspaceDocument;
  sourceKind?: "source" | "legacy-mdx" | "legacy-html" | "json" | "mdx";
  mdx?: string;
  mdxFiles?: LoadedMdxFile[];
  interactiveMap?: Record<string, InteractiveData>;
  assetUrlMap?: Record<string, string>;
};

export function bytesToDataUrl(mime: string, content: Uint8Array | string): string {
  if (typeof content === "string") {
    const bytes = new TextEncoder().encode(content);
    return bytesToDataUrl(mime, bytes);
  }
  let binary = "";
  for (let offset = 0; offset < content.length; offset += 0x8000) {
    binary += String.fromCharCode(...content.subarray(offset, offset + 0x8000));
  }
  return `data:${mime};base64,${btoa(binary)}`;
}

export function buildAssetUrlMapFromAssets(assets: ExportAsset[]): Record<string, string> {
  const map: Record<string, string> = {};
  for (const asset of assets) {
    if (!asset.localPath || asset.content == null) continue;
    const normalized = asset.localPath.replace(/^\.\.?\//, "");
    const mime = asset.mime || mimeForPath(normalized);
    const dataUrl = bytesToDataUrl(mime, asset.content);
    map[normalized] = dataUrl;
    map[`./${normalized}`] = dataUrl;
    map[`../${normalized}`] = dataUrl;
    if (asset.id) map[asset.id] = dataUrl;
  }
  return map;
}

export function hydrateDocumentWithAssetUrls(
  document: ConversationDocument,
  assetUrlMap: Record<string, string>
): ConversationDocument {
  const entries = Object.entries(assetUrlMap);
  if (entries.length === 0) return document;
  const assetUrls = new Map(entries);
  return withAssetUrls(document, assetUrls);
}

export async function loadPreviewFile(file: File): Promise<LoadedPreviewBundle> {
  if (file.name.toLowerCase().endsWith(".zip")) {
    const zipBytes = new Uint8Array(await file.arrayBuffer());
    const files = unzipSync(zipBytes);

    // 1. Native lossless Studio source package (*-source.zip)
    if (files["workspace.json"]) {
      const { workspace } = parseAnyZipToWorkspace(zipBytes, file.name.replace(/\.zip$/i, ""));
      const assetUrlMap = buildAssetUrlMapFromAssets(workspace.assets);
      return {
        workspace,
        sourceKind: "source",
        assetUrlMap
      };
    }

    // 2. Legacy HTML bundle (*-html.zip with data.js)
    if (!files["conversation-data.json"] && !files["conversation.mdx"] && files["data.js"]) {
      const { workspace } = parseAnyZipToWorkspace(zipBytes, file.name.replace(/\.zip$/i, ""));
      const assetUrlMap = buildAssetUrlMapFromAssets(workspace.assets);
      return {
        workspace,
        sourceKind: "legacy-html",
        assetUrlMap
      };
    }

    // 3. MDX bundle (*-mdx.zip)
    const rawDocument = files["conversation-data.json"]
      ? JSON.parse(strFromU8(files["conversation-data.json"])) as ConversationDocument
      : undefined;
    const assetUrls = new Map<string, string>();
    const rawDilFiles: Array<{ path: string; text: string }> = [];

    for (const [path, content] of Object.entries(files)) {
      if (!path.startsWith("assets/") || path.endsWith("/")) continue;
      if (path.startsWith("assets/widgets/") && path.endsWith(".js")) {
        rawDilFiles.push({ path, text: strFromU8(content) });
        continue;
      }
      assetUrls.set(path, bytesToPreviewUrl(path, content));
    }

    const interactiveMap: Record<string, InteractiveData> = {};
    for (const { path, text } of rawDilFiles) {
      try {
        const jsonText = text.replace(/^\s*export\s+default\s+/, "").replace(/;\s*$/, "");
        const parsed = JSON.parse(jsonText) as InteractiveData;
        const resolved = rewriteInteractiveAssetUrls(parsed, assetUrls);
        interactiveMap[path] = resolved;
        interactiveMap[`./${path}`] = resolved;
        interactiveMap[`../${path}`] = resolved;
        const baseName = path.replace(/^assets\/widgets\//, "").replace(/\.js$/, "");
        if (baseName) interactiveMap[baseName] = resolved;
      } catch {
        // Ignore malformed widget asset and allow fallbackMarkdown rendering.
      }
    }

    const document = rawDocument ? withAssetUrls(rawDocument, assetUrls) : undefined;
    if (document) {
      for (const message of document.messages) {
        if (message.interactive?.kind === "dil" && message.interactive.code) {
          interactiveMap[message.id] = message.interactive;
        }
      }
    }

    let workspace: WorkspaceDocument | undefined;
    if (rawDocument) {
      try {
        workspace = parseAnyZipToWorkspace(zipBytes, file.name.replace(/\.zip$/i, "")).workspace;
      } catch {
        // Keep raw document/MDX loading even if workspace conversion fails.
      }
    }

    // Preserve clean relative asset paths (assets/images/*, assets/svg/*) in MDX source!
    let mdx = files["conversation.mdx"] ? strFromU8(files["conversation.mdx"]) : undefined;
    let mdxFiles: LoadedMdxFile[] | undefined;
    if (!mdx) {
      const manifest = files["manifest.json"]
        ? (JSON.parse(strFromU8(files["manifest.json"])) as { messageFiles?: Array<{ path: string; title?: string }> })
        : undefined;
      const orderedPaths = manifest?.messageFiles?.length
        ? manifest.messageFiles.map((item) => ({ path: item.path, title: item.title || item.path })).filter((item) => Boolean(files[item.path]))
        : Object.keys(files)
          .filter((p) => p.startsWith("messages/") && p.endsWith(".mdx"))
          .sort()
          .map((p) => ({ path: p, title: p.replace(/^messages\//, "").replace(/\.mdx$/, "") }));

      if (orderedPaths.length > 0) {
        mdxFiles = orderedPaths.map(({ path, title }) => ({
          path,
          title,
          content: strFromU8(files[path]!)
        }));
        mdx = combinePerMessageMdx(mdxFiles.map((f) => f.content));
      }
    }
    if (!document && !mdx && !workspace) {
      throw new Error("资源包缺少 workspace.json、conversation-data.json 或 conversation.mdx");
    }
    return {
      document,
      workspace,
      sourceKind: "legacy-mdx",
      mdx,
      ...(mdxFiles ? { mdxFiles } : {}),
      interactiveMap,
      assetUrlMap: Object.fromEntries(assetUrls)
    };
  }

  const content = await file.text();
  if (file.name.toLowerCase().endsWith(".mdx")) {
    return { mdx: content, sourceKind: "mdx" };
  }
  const rawJson = JSON.parse(content) as unknown;
  const workspace = parseJsonToWorkspace(rawJson, file.name.replace(/\.json$/i, ""));
  const firstConv = Object.values(workspace.conversations)[0];
  const interactiveMap: Record<string, InteractiveData> = {};
  for (const conv of Object.values(workspace.conversations)) {
    for (const message of conv.messages || []) {
      if (message.interactive?.kind === "dil" && message.interactive.code) {
        interactiveMap[message.id] = message.interactive;
      }
    }
  }
  return {
    document: firstConv,
    workspace,
    sourceKind: "json",
    interactiveMap
  };
}

function rewriteInteractiveAssetUrls(
  interactive: InteractiveData,
  assetUrls: Map<string, string>
): InteractiveData {
  if (!interactive.appData || assetUrls.size === 0) return interactive;
  const cloned = JSON.parse(JSON.stringify(interactive)) as InteractiveData;
  const opGenui = cloned.appData?.opGenui;
  const results = opGenui && typeof opGenui === "object"
    ? (opGenui as Record<string, unknown>).componentResults
    : undefined;
  if (results && typeof results === "object") {
    for (const entry of Object.values(results as Record<string, unknown>)) {
      const state = entry && typeof entry === "object" ? (entry as Record<string, unknown>).state : undefined;
      const images = state && typeof state === "object" ? (state as Record<string, unknown>).images : undefined;
      if (!Array.isArray(images)) continue;
      for (const item of images) {
        if (!item || typeof item !== "object") continue;
        const img = item as Record<string, unknown>;
        if (typeof img.content_url === "string") {
          const hit = assetUrls.get(img.content_url.replace(/^\.\.?\//, ""));
          if (hit) img.content_url = hit;
        }
        if (typeof img.thumbnail_url === "string") {
          const hit = assetUrls.get(img.thumbnail_url.replace(/^\.\.?\//, ""));
          if (hit) img.thumbnail_url = hit;
        }
      }
    }
  }
  return cloned;
}

function withAssetUrls(document: ConversationDocument, assetUrls: Map<string, string>): ConversationDocument {
  return {
    ...document,
    messages: document.messages.map((message) => ({
      ...message,
      blocks: message.blocks.map((block) => {
        if (block.type === "image") {
          const hit = assetUrls.get(block.src.replace(/^\.\.?\//, ""));
          return hit ? { ...block, src: hit } : block;
        }
        if (block.type === "markdown") {
          return { ...block, value: replaceAssetReferences(block.value, assetUrls) };
        }
        return block;
      }),
      ...(message.interactive ? { interactive: rewriteInteractiveAssetUrls(message.interactive, assetUrls) } : {})
    })),
    assets: document.assets.map((asset) => ({
      ...asset,
      sourceUrl: asset.localPath ? assetUrls.get(asset.localPath) || asset.sourceUrl : asset.sourceUrl
    }))
  };
}

function replaceAssetReferences(value: string, assetUrls: Map<string, string>): string {
  let result = value;
  for (const [path, url] of assetUrls) {
    if (path.startsWith("assets/")) {
      result = result.split(`./${path}`).join(url);
      result = result.split(`../${path}`).join(url);
      result = result.split(path).join(url);
    }
  }
  return result;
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

function combinePerMessageMdx(sources: string[]): string {
  const componentNames = new Set<string>();
  const widgetImports: string[] = [];
  const bodies: string[] = [];

  for (const source of sources) {
    let body = source.replace(
      /^import\s+\{([^}]+)\}\s+from\s+["']\.\.?\/runtime\/components\.js["'];?\s*\n?/gm,
      (_full, list: string) => {
        for (const name of list.split(",").map((s) => s.trim()).filter(Boolean)) {
          componentNames.add(name);
        }
        return "";
      }
    );
    body = body.replace(
      /^import\s+([A-Za-z_$][A-Za-z0-9_$]*)\s+from\s+["'](\.\.?\/assets\/widgets\/[^"']+\.js)["'];?\s*\n?/gm,
      (line) => {
        widgetImports.push(line.trim());
        return "";
      }
    );
    const trimmed = body.trim();
    if (trimmed) bodies.push(trimmed);
  }

  const headerLines: string[] = [];
  if (componentNames.size > 0) {
    headerLines.push(`import { ${Array.from(componentNames).join(", ")} } from "../runtime/components.js";`);
  }
  for (const imp of widgetImports) {
    if (!headerLines.includes(imp)) headerLines.push(imp);
  }
  const combinedBody = bodies.join("\n\n---\n\n");
  return headerLines.length ? `${headerLines.join("\n")}\n\n${combinedBody}\n` : `${combinedBody}\n`;
}

function bytesToPreviewUrl(path: string, content: Uint8Array): string {
  return bytesToDataUrl(mimeForPath(path), content);
}
