import {
  DEFAULT_EXPORT_SETTINGS,
  type ExportAsset,
  type ExportBundle,
  type ExportFormat,
  type ExportSettings,
  type SourceConversation,
  type StudioProject
} from "@core/contracts";
import { buildExportFilename } from "@core/export";
import { collectAssetsForProject } from "@core/project";
import {
  createProjectExportBundle,
  createSourcesOnlyBundle,
  packBundleBytes
} from "@core/project-export";
import {
  getStudioApiBaseUrl,
  getStudioAuthToken,
  getStudioBackendMode,
  packZipOnBackend,
  type BackendZipRequest
} from "../storage/studio-db";

export type StudioExportOutput = {
  filename: string;
  mime: string;
  blob: Blob;
};

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  return btoa(binary);
}

function collectDiskAssetRefsFromAssets(assets: ExportAsset[]): Array<{ path: string; assetHash: string }> {
  const seen = new Set<string>();
  const refs: Array<{ path: string; assetHash: string }> = [];
  for (const asset of assets) {
    if (!asset.localPath || !asset.assetHash || asset.content != null) continue;
    const norm = asset.localPath.replace(/^\.\.?\//, "");
    if (!norm || seen.has(norm)) continue;
    seen.add(norm);
    refs.push({ path: norm, assetHash: asset.assetHash });
  }
  return refs;
}

function collectDiskAssetRefs(sources: SourceConversation[]): Array<{ path: string; assetHash: string }> {
  const allAssets: ExportAsset[] = [];
  for (const src of sources) {
    if (src.document.assets?.length) allAssets.push(...src.document.assets);
  }
  return collectDiskAssetRefsFromAssets(allAssets);
}

function toBackendZipRequest(
  bundle: ExportBundle,
  filename: string,
  diskAssetRefs: Array<{ path: string; assetHash: string }>
): BackendZipRequest {
  const files: BackendZipRequest["files"] = [];
  const existingPaths = new Set<string>();

  for (const f of bundle.files) {
    const norm = f.path.replace(/^\.\.?\//, "");
    existingPaths.add(norm);
    if (typeof f.content === "string") {
      files.push({ path: norm, content: f.content, encoding: "utf8" });
    } else {
      files.push({ path: norm, content: bytesToBase64(f.content), encoding: "base64" });
    }
  }

  const assetRefs = diskAssetRefs.filter((ref) => !existingPaths.has(ref.path));
  return { filename, files, assetRefs };
}

function hasDiskBackedAssets(assets: ExportAsset[]): boolean {
  return assets.some((a) => Boolean(a.assetHash && a.content == null));
}

export function exportProject(
  project: StudioProject,
  sources: Record<string, SourceConversation>,
  format: ExportFormat,
  settings: ExportSettings = DEFAULT_EXPORT_SETTINGS
): StudioExportOutput {
  const bundle = createProjectExportBundle(project, sources, format, settings);

  if (format === "markdown" && settings.splitMode === "single" && bundle.files.length === 1) {
    const content = typeof bundle.files[0]!.content === "string" ? bundle.files[0]!.content : "";
    return {
      filename: buildExportFilename({ documentTitle: project.title, format: "markdown", splitMode: "single" }),
      mime: "text/markdown;charset=utf-8",
      blob: new Blob([content], { type: "text/markdown;charset=utf-8" })
    };
  }

  const zipBytes = packBundleBytes(bundle);
  return {
    filename: buildExportFilename({
      documentTitle: project.title,
      format,
      splitMode: settings.splitMode,
      selectedMessages: bundle.files.length >= 2 ? [{ id: "1" }, { id: "2" }] as never : undefined
    }),
    mime: "application/zip",
    blob: new Blob([zipBytes as unknown as BlobPart], { type: "application/zip" })
  };
}

export async function exportProjectAsync(
  project: StudioProject,
  sources: Record<string, SourceConversation>,
  format: ExportFormat,
  settings: ExportSettings = DEFAULT_EXPORT_SETTINGS
): Promise<StudioExportOutput> {
  const bundle = createProjectExportBundle(project, sources, format, settings);

  if (format === "markdown" && settings.splitMode === "single" && bundle.files.length === 1) {
    const content = typeof bundle.files[0]!.content === "string" ? bundle.files[0]!.content : "";
    return {
      filename: buildExportFilename({ documentTitle: project.title, format: "markdown", splitMode: "single" }),
      mime: "text/markdown;charset=utf-8",
      blob: new Blob([content], { type: "text/markdown;charset=utf-8" })
    };
  }

  const filename = buildExportFilename({
    documentTitle: project.title,
    format,
    splitMode: settings.splitMode,
    selectedMessages: bundle.files.length >= 2 ? [{ id: "1" }, { id: "2" }] as never : undefined
  });

  const projectAssets = collectAssetsForProject(project, sources);
  if (getStudioBackendMode() !== "memory" && hasDiskBackedAssets(projectAssets)) {
    const req = toBackendZipRequest(bundle, filename, collectDiskAssetRefsFromAssets(projectAssets));
    const blob = await packZipOnBackend(req);
    return { filename, mime: "application/zip", blob };
  }

  const zipBytes = packBundleBytes(bundle);
  return {
    filename,
    mime: "application/zip",
    blob: new Blob([zipBytes as unknown as BlobPart], { type: "application/zip" })
  };
}

export function exportSourcesPack(sources: SourceConversation[], title = "ChatGPT 素材库"): StudioExportOutput {
  const bundle = createSourcesOnlyBundle(sources, title);
  const bytes = packBundleBytes(bundle);
  return {
    filename: buildExportFilename({ documentTitle: title, format: "source-package" }),
    mime: "application/zip",
    blob: new Blob([bytes as unknown as BlobPart], { type: "application/zip" })
  };
}

export async function exportSourcesPackAsync(
  sources: SourceConversation[],
  title = "ChatGPT 素材库"
): Promise<StudioExportOutput> {
  const bundle = createSourcesOnlyBundle(sources, title);
  const filename = buildExportFilename({ documentTitle: title, format: "source-package" });

  const allSourceAssets = sources.flatMap((s) => s.document.assets || []);
  if (getStudioBackendMode() !== "memory" && hasDiskBackedAssets(allSourceAssets)) {
    const req = toBackendZipRequest(bundle, filename, collectDiskAssetRefs(sources));
    const blob = await packZipOnBackend(req);
    return { filename, mime: "application/zip", blob };
  }

  const bytes = packBundleBytes(bundle);
  return {
    filename,
    mime: "application/zip",
    blob: new Blob([bytes as unknown as BlobPart], { type: "application/zip" })
  };
}

export async function triggerStudioDownload(output: StudioExportOutput): Promise<void> {
  if (typeof window !== "undefined" && typeof window.__STUDIO_NATIVE_SAVE__ === "function") {
    const buf = new Uint8Array(await output.blob.arrayBuffer());
    const handled = await window.__STUDIO_NATIVE_SAVE__(output.filename, buf);
    if (handled) return;
  }

  if (getStudioBackendMode() === "desktop" && typeof fetch !== "undefined") {
    try {
      const token = getStudioAuthToken();
      const base = getStudioApiBaseUrl();
      const buf = new Uint8Array(await output.blob.arrayBuffer());
      const res = await fetch(`${base}/api/desktop/save-file?filename=${encodeURIComponent(output.filename)}`, {
        method: "POST",
        headers: {
          "Content-Type": output.mime || "application/octet-stream",
          ...(token ? { Authorization: `Bearer ${token}` } : {})
        },
        body: buf
      });
      if (res.ok) return;
    } catch {
      // Fall back to standard browser download if desktop endpoint is unavailable.
    }
  }

  const url = URL.createObjectURL(output.blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = output.filename;
  anchor.style.display = "none";
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
