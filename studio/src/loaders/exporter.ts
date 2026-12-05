import {
  createHtmlBundle,
  createMarkdownBundle,
  createMdxBundle,
  createPlainMarkdownFilesBundle,
  renderSingleMarkdownWithSplits,
  type BundleExportOptions
} from "@core/bundle";
import {
  DEFAULT_EXPORT_SETTINGS,
  type ExportFormat,
  type ExportSettings,
  type InteractiveData,
  type WorkspaceDocument
} from "@core/contracts";
import { buildExportFilename, packBundleToZipBytes } from "@core/export";
import { packWorkspaceToSourceZipBytes } from "@core/source-bundle";
import { materializeWorkspaceDocument } from "@core/workspace";
import { isEmbeddedExtensionStudio } from "../storage/workspace-db";
import { buildAssetUrlMapFromAssets } from "./bundle";

export type StudioExportOutput = {
  filename: string;
  mime: string;
  blob: Blob;
};

export function generateStudioExport(
  workspace: WorkspaceDocument,
  format: ExportFormat,
  settings: ExportSettings = DEFAULT_EXPORT_SETTINGS
): StudioExportOutput {
  if (format === "source-package") {
    const bytes = packWorkspaceToSourceZipBytes(workspace);
    const materialized = materializeWorkspaceDocument(workspace, { applyExclusions: true });
    return {
      filename: buildExportFilename({
        documentTitle: workspace.title,
        selectedMessages: materialized.messages,
        format: "source-package",
        splitMode: settings.splitMode
      }),
      mime: "application/zip",
      blob: new Blob([bytes as unknown as BlobPart], { type: "application/zip" })
    };
  }

  const materialized = materializeWorkspaceDocument(workspace, { applyExclusions: true });
  const ids = materialized.messages.map((m) => m.id);
  if (ids.length === 0) {
    throw new Error("当前工程没有可导出的消息内容");
  }

  const bundleOptions: BundleExportOptions = {
    splitMode: settings.splitMode,
    perMessageNaming: settings.perMessageNaming,
    includeIndex: settings.includeIndex
  };

  if (format === "markdown") {
    if (settings.splitMode === "per-message" && ids.length >= 2) {
      const bundle = createPlainMarkdownFilesBundle(materialized, ids, undefined, {
        perMessageNaming: settings.perMessageNaming,
        includeIndex: settings.includeIndex
      });
      const bytes = packBundleToZipBytes(bundle);
      return {
        filename: buildExportFilename({
          documentTitle: workspace.title,
          selectedMessages: materialized.messages,
          format: "markdown",
          splitMode: "per-message"
        }),
        mime: "application/zip",
        blob: new Blob([bytes as unknown as BlobPart], { type: "application/zip" })
      };
    }

    const md = renderSingleMarkdownWithSplits(materialized, ids);
    return {
      filename: buildExportFilename({
        documentTitle: workspace.title,
        selectedMessages: materialized.messages,
        format: "markdown",
        splitMode: "single"
      }),
      mime: "text/markdown;charset=utf-8",
      blob: new Blob([md], { type: "text/markdown;charset=utf-8" })
    };
  }

  const bundle = format === "html-package"
    ? createHtmlBundle(materialized, ids, bundleOptions)
    : format === "mdx-package"
      ? createMdxBundle(materialized, ids, undefined, bundleOptions)
      : createMarkdownBundle(materialized, ids, undefined, bundleOptions);

  const bytes = packBundleToZipBytes(bundle);
  return {
    filename: buildExportFilename({
      documentTitle: workspace.title,
      selectedMessages: materialized.messages,
      format,
      splitMode: settings.splitMode
    }),
    mime: "application/zip",
    blob: new Blob([bytes as unknown as BlobPart], { type: "application/zip" })
  };
}

export function triggerStudioDownload(output: StudioExportOutput): void {
  if (isEmbeddedExtensionStudio()) {
    void output.blob.arrayBuffer().then((buffer) => {
      window.parent.postMessage({
        type: "STUDIO_DOWNLOAD",
        filename: output.filename,
        mime: output.mime,
        bytes: new Uint8Array(buffer)
      }, "*");
    });
    return;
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

export function buildMdxPreviewFromWorkspace(workspace: WorkspaceDocument): {
  mdx: string;
  interactiveMap: Record<string, InteractiveData>;
  assetUrlMap: Record<string, string>;
} {
  const materialized = materializeWorkspaceDocument(workspace, { applyExclusions: true });
  const ids = materialized.messages.map((m) => m.id);
  const baseAssetUrlMap = buildAssetUrlMapFromAssets(materialized.assets);
  if (ids.length === 0) {
    return { mdx: "", interactiveMap: {}, assetUrlMap: baseAssetUrlMap };
  }

  const bundle = createMdxBundle(materialized, ids, undefined, { splitMode: "single" });
  const mdxFile = bundle.files.find((f) => f.path === "conversation.mdx");
  const mdx = typeof mdxFile?.content === "string" ? mdxFile.content : "";

  const assetUrlMap: Record<string, string> = { ...baseAssetUrlMap };
  const interactiveMap: Record<string, InteractiveData> = {};

  for (const file of bundle.files) {
    if (file.path.startsWith("assets/svg/") && typeof file.content === "string") {
      const encoded = `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(file.content)))}`;
      assetUrlMap[file.path] = encoded;
      assetUrlMap[`./${file.path}`] = encoded;
      assetUrlMap[`../${file.path}`] = encoded;
    } else if (file.path.startsWith("assets/widgets/") && file.path.endsWith(".js") && typeof file.content === "string") {
      try {
        const jsonText = file.content.replace(/^\s*export\s+default\s+/, "").replace(/;\s*$/, "");
        const parsed = JSON.parse(jsonText) as InteractiveData;
        interactiveMap[file.path] = parsed;
        interactiveMap[`./${file.path}`] = parsed;
        const baseName = file.path.replace(/^assets\/widgets\//, "").replace(/\.js$/, "");
        if (baseName) interactiveMap[baseName] = parsed;
      } catch {
        // Ignore malformed widget payload.
      }
    }
  }

  for (const msg of materialized.messages) {
    if (msg.interactive?.kind === "dil" && msg.interactive.code) {
      interactiveMap[msg.id] = msg.interactive;
    }
  }

  return { mdx, interactiveMap, assetUrlMap };
}
