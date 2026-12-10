import type { ContentBlock } from "@refolio/core/content";
import type {
  ExportAsset,
  InteractiveData
} from "@core/contracts";
import { getProjectLogoAsset } from "@core/project";
import {
  parseAnyZipToStudioImport,
  parseJsonToStudioImport,
  type StudioImportResult
} from "@core/project-export";
import { getStudioApiBaseUrl, getStudioAuthToken, getStudioBackendMode, saveProjectLogoFile } from "../storage/studio-db";

export async function importStudioFile(file: File): Promise<StudioImportResult> {
  const lower = file.name.toLowerCase();
  let result: StudioImportResult;
  if (lower.endsWith(".zip")) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    result = parseAnyZipToStudioImport(bytes, file.name.replace(/\.zip$/i, ""));
  } else if (lower.endsWith(".json")) {
    const raw = JSON.parse(await file.text()) as unknown;
    result = parseJsonToStudioImport(raw, file.name.replace(/\.json$/i, ""));
  } else {
    throw new Error(`不支持的文件类型：${file.name}（请导入 .zip 源包/导出包或 .json 文件）`);
  }
  if (result.kind !== "project") return result;
  const asset = result.logoAsset?.content ? result.logoAsset : getProjectLogoAsset(result.project.logo);
  if (!(asset?.content instanceof Uint8Array)) return result;
  const logo = await saveProjectLogoFile(new File([new Uint8Array(asset.content)], "logo", { type: asset.mime }));
  return { ...result, project: { ...result.project, logo } };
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
    if (asset.sourceUrl && /^https?:\/\//i.test(asset.sourceUrl)) {
      map[asset.sourceUrl] = url;
    }
  }
  return map;
}

function rewriteInteractiveUrls(interactive: InteractiveData, urlMap: Record<string, string>): InteractiveData {
  if (!interactive.appData) return interactive;
  const cloned = structuredClone(interactive);
  const results = (cloned.appData?.opGenui as Record<string, unknown> | undefined)?.componentResults as Record<string, unknown> | undefined;
  if (results && typeof results === "object") {
    for (const entry of Object.values(results)) {
      const images = ((entry as Record<string, unknown>)?.state as Record<string, unknown> | undefined)?.images;
      if (!Array.isArray(images)) continue;
      for (const item of images) {
        if (!item || typeof item !== "object") continue;
        const img = item as Record<string, unknown>;
        for (const key of ["content_url", "original_content_url", "thumbnail_url"] as const) {
          const raw = img[key];
          if (typeof raw !== "string") continue;
          const hit = urlMap[raw] || urlMap[raw.replace(/^\.\.?\//, "")];
          if (hit) img[key] = hit;
        }
      }
    }
  }
  return cloned;
}

export function hydrateContentBlocksWithAssets(
  blocks: readonly ContentBlock[],
  urlMap: Record<string, string>
): readonly ContentBlock[] {
  const entries = Object.entries(urlMap);
  if (!entries.length) return blocks;

  return blocks.map((block) => {
    if (block.type === "image") {
      const hit = urlMap[block.src] || urlMap[block.src.replace(/^\.\.?\//, "")];
      return hit ? { ...block, src: hit } : block;
    }
    if (block.type === "image-gallery") {
      return {
        ...block,
        images: block.images.map((image) => {
          const hit = urlMap[image.src]
            || urlMap[image.src.replace(/^\.\.?\//, "")]
            || (image.assetHash ? urlMap[image.assetHash] : undefined);
          return hit ? { ...image, src: hit } : image;
        })
      };
    }
    if (block.type === "markdown" && block.value.includes("assets/")) {
      let value = block.value;
      for (const [path, url] of entries) {
        if (!path.startsWith("assets/")) continue;
        value = value.split(`./${path}`).join(url);
        value = value.split(`../${path}`).join(url);
        value = value.split(path).join(url);
      }
      return { ...block, value };
    }
    if (block.type === "dil") {
      return { ...block, interactive: rewriteInteractiveUrls(block.interactive, urlMap) };
    }
    return block;
  });
}
