import {
  DEFAULT_EXPORT_SETTINGS,
  type ExportFormat,
  type ExportSettings,
  type SourceConversation,
  type TextbookDocument
} from "@core/contracts";
import { buildExportFilename } from "@core/export";
import {
  createSourcesOnlyBundle,
  createTextbookExportBundle,
  packBundleBytes
} from "@core/textbook-export";
import { isEmbeddedExtensionStudio } from "../storage/studio-db";

export type StudioExportOutput = {
  filename: string;
  mime: string;
  blob: Blob;
};

export function exportTextbook(
  book: TextbookDocument,
  sources: Record<string, SourceConversation>,
  format: ExportFormat,
  settings: ExportSettings = DEFAULT_EXPORT_SETTINGS
): StudioExportOutput {
  const bundle = createTextbookExportBundle(book, sources, format, settings);

  if (format === "markdown" && settings.splitMode === "single" && bundle.files.length === 1) {
    const content = typeof bundle.files[0]!.content === "string" ? bundle.files[0]!.content : "";
    return {
      filename: buildExportFilename({ documentTitle: book.title, format: "markdown", splitMode: "single" }),
      mime: "text/markdown;charset=utf-8",
      blob: new Blob([content], { type: "text/markdown;charset=utf-8" })
    };
  }

  const zipBytes = packBundleBytes(bundle);
  return {
    filename: buildExportFilename({
      documentTitle: book.title,
      format,
      splitMode: settings.splitMode,
      selectedMessages: bundle.files.length >= 2 ? [{ id: "1" }, { id: "2" }] as never : undefined
    }),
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
