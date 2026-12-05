import type {
  ConversationDocument,
  ExportAsset,
  InteractiveData
} from "@core/contracts";
import {
  parseAnyZipToStudioImport,
  parseJsonToStudioImport,
  type StudioImportResult
} from "@core/textbook-export";

export async function importStudioFile(file: File): Promise<StudioImportResult> {
  const lower = file.name.toLowerCase();
  if (lower.endsWith(".zip")) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    return parseAnyZipToStudioImport(bytes, file.name.replace(/\.zip$/i, ""));
  }
  if (lower.endsWith(".json")) {
    const raw = JSON.parse(await file.text()) as unknown;
    return parseJsonToStudioImport(raw, file.name.replace(/\.json$/i, ""));
  }
  throw new Error(`不支持的文件类型：${file.name}（请导入 .zip 源包/导出包或 .json 文件）`);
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

function bytesToDataUrl(mime: string, content: Uint8Array | string): string {
  if (typeof content === "string") {
    return bytesToDataUrl(mime, new TextEncoder().encode(content));
  }
  let binary = "";
  for (let offset = 0; offset < content.length; offset += 0x8000) {
    binary += String.fromCharCode(...content.subarray(offset, offset + 0x8000));
  }
  return `data:${mime};base64,${btoa(binary)}`;
}

import { getStudioApiBaseUrl, getStudioAuthToken, getStudioBackendMode } from "../storage/studio-db";

export function buildAssetUrlMap(assets: ExportAsset[]): Record<string, string> {
  const map: Record<string, string> = {};
  const apiBase = getStudioApiBaseUrl();
  const isRemote = getStudioBackendMode() === "remote";
  const token = isRemote ? getStudioAuthToken() : null;

  for (const asset of assets) {
    if (!asset.localPath) continue;
    const norm = asset.localPath.replace(/^\.\.?\//, "");
    let url: string | null = null;
    if (asset.content != null) {
      url = bytesToDataUrl(asset.mime || mimeForPath(norm), asset.content);
    } else if (asset.assetHash) {
      const qs = token ? `?token=${encodeURIComponent(token)}` : "";
      url = `${apiBase}/api/assets/${asset.assetHash}${qs}`;
    }
    if (!url) continue;
    map[norm] = url;
    map[`./${norm}`] = url;
    map[`../${norm}`] = url;
    if (asset.id) map[asset.id] = url;
  }
  return map;
}

function rewriteInteractiveUrls(interactive: InteractiveData, urlMap: Record<string, string>): InteractiveData {
  if (!interactive.appData) return interactive;
  const cloned = JSON.parse(JSON.stringify(interactive)) as InteractiveData;
  const results = (cloned.appData?.opGenui as Record<string, unknown> | undefined)?.componentResults as Record<string, unknown> | undefined;
  if (results && typeof results === "object") {
    for (const entry of Object.values(results)) {
      const images = ((entry as Record<string, unknown>)?.state as Record<string, unknown> | undefined)?.images;
      if (!Array.isArray(images)) continue;
      for (const item of images) {
        if (!item || typeof item !== "object") continue;
        const img = item as Record<string, unknown>;
        if (typeof img.content_url === "string") {
          const hit = urlMap[img.content_url] || urlMap[img.content_url.replace(/^\.\.?\//, "")];
          if (hit) img.content_url = hit;
        }
        if (typeof img.thumbnail_url === "string") {
          const hit = urlMap[img.thumbnail_url] || urlMap[img.thumbnail_url.replace(/^\.\.?\//, "")];
          if (hit) img.thumbnail_url = hit;
        }
      }
    }
  }
  return cloned;
}

export function hydrateDocumentWithAssets(
  doc: ConversationDocument,
  urlMap: Record<string, string>
): ConversationDocument {
  const entries = Object.entries(urlMap);
  if (!entries.length) return doc;

  return {
    ...doc,
    messages: doc.messages.map((message) => ({
      ...message,
      blocks: message.blocks.map((block) => {
        if (block.type === "image") {
          const hit = urlMap[block.src] || urlMap[block.src.replace(/^\.\.?\//, "")];
          return hit ? { ...block, src: hit } : block;
        }
        if (block.type === "markdown") {
          let value = block.value;
          for (const [path, url] of entries) {
            if (!path.startsWith("assets/")) continue;
            value = value.split(`./${path}`).join(url);
            value = value.split(`../${path}`).join(url);
            value = value.split(path).join(url);
          }
          return { ...block, value };
        }
        return block;
      }),
      ...(message.interactive ? { interactive: rewriteInteractiveUrls(message.interactive, urlMap) } : {})
    })),
    assets: doc.assets.map((asset) => ({
      ...asset,
      sourceUrl: asset.localPath ? urlMap[asset.localPath] || asset.sourceUrl : asset.sourceUrl
    }))
  };
}
