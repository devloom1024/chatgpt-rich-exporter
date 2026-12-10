import { strToU8, zipSync } from "fflate";
import type { SiteConfig, SourceConversation, StudioProject } from "@core/contracts";
import { buildStaticSite, slugify, type SiteBuildResult } from "@site/index";
import {
  getStudioApiBaseUrl,
  getStudioBackendMode,
  getStudioHealth,
  packZipOnBackend,
  publishSiteToBackend,
  type BackendPublishRequest,
  type SitePublishStatus
} from "../storage/studio-db";
import type { StudioExportOutput } from "./exporter";

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  return btoa(binary);
}

export function toBackendPublishRequest(result: SiteBuildResult): BackendPublishRequest {
  const files: BackendPublishRequest["files"] = result.files.map((f) => {
    const norm = f.path.replace(/^\.\.?\//, "");
    if (typeof f.content === "string") {
      return { path: norm, content: f.content, encoding: "utf8" };
    }
    return { path: norm, content: bytesToBase64(f.content), encoding: "base64" };
  });

  const assetRefs = result.diskAssetRefs.map((ref) => ({
    path: ref.path.replace(/^\.\.?\//, ""),
    assetHash: ref.assetHash
  }));

  return { files, assetRefs };
}

export function compileStaticSite(
  config: SiteConfig,
  projects: StudioProject[],
  sources: Record<string, SourceConversation>
): SiteBuildResult {
  if (projects.length === 0) {
    throw new Error("请至少勾选 1 个包含页面的教程项目进行发布");
  }
  const result = buildStaticSite({ config, projects, sources });
  if (result.stats.pageCount === 0) {
    throw new Error("所选项目暂无可发布的页面内容");
  }
  return result;
}

export async function publishStaticSiteAsync(
  config: SiteConfig,
  projects: StudioProject[],
  sources: Record<string, SourceConversation>,
  versions: Record<string, number> = {}
): Promise<{ result: SiteBuildResult; status: SitePublishStatus }> {
  const result = compileStaticSite(config, projects, sources);
  const req = toBackendPublishRequest(result);
  const manifest = req.files.find((file) => file.path === "site-manifest.json");
  if (manifest) manifest.content = JSON.stringify({ ...JSON.parse(manifest.content), projectVersions: versions }, null, 2);
  const status = await publishSiteToBackend(req);
  return { result, status };
}

export async function exportStaticSiteZipAsync(
  config: SiteConfig,
  projects: StudioProject[],
  sources: Record<string, SourceConversation>
): Promise<{ result: SiteBuildResult; output: StudioExportOutput }> {
  const result = compileStaticSite(config, projects, sources);
  const baseSlug = slugify(config.title || "refolio-site", "refolio-site");
  const filename = `${baseSlug}-site-dist.zip`;

  if (getStudioBackendMode() !== "memory" && result.diskAssetRefs.length > 0) {
    const req = toBackendPublishRequest(result);
    const blob = await packZipOnBackend({ filename, ...req });
    return {
      result,
      output: { filename, mime: "application/zip", blob }
    };
  }

  const zipBytes = zipSync(
    Object.fromEntries(
      result.files.map((file) => [
        file.path,
        typeof file.content === "string" ? strToU8(file.content) : file.content
      ])
    )
  );
  return {
    result,
    output: {
      filename,
      mime: "application/zip",
      blob: new Blob([zipBytes as unknown as BlobPart], { type: "application/zip" })
    }
  };
}

export function resolveSitePreviewUrl(status: SitePublishStatus | null): string {
  const previewPath = status?.previewPath || "/site/";
  const apiBase = getStudioApiBaseUrl();
  if (apiBase) {
    return `${apiBase}${previewPath}`;
  }
  const health = getStudioHealth();
  if (health?.mode === "desktop" && health.port) {
    return `http://127.0.0.1:${health.port}${previewPath}`;
  }
  return previewPath;
}
