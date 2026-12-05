import { useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import type { SourceConversation, TextbookDocument } from "../../src/core/contracts";
import {
  deleteBookFromDb,
  deleteSourceFromDb,
  loadStudioSnapshot,
  saveBookToDb,
  saveSourcesToDb,
  setLastActiveBookId
} from "../../src/extension/studio-db";

declare const chrome: {
  runtime?: { getURL?: (path: string) => string };
  downloads?: {
    download(options: { url: string; filename: string; saveAs: boolean }, callback?: (id?: number) => void): void;
  };
};

type StudioDbRequest = {
  type: "STUDIO_DB_REQUEST";
  requestId: string;
  action: "loadSnapshot" | "saveSources" | "deleteSource" | "saveBook" | "deleteBook" | "setLastActiveBook";
  payload?: unknown;
};

type StudioDownloadRequest = {
  type: "STUDIO_DOWNLOAD";
  filename: string;
  mime: string;
  bytes: Uint8Array;
};

function StudioHostApp() {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const iframeUrl = typeof chrome !== "undefined" && chrome.runtime?.getURL
    ? chrome.runtime.getURL("studio-sandbox/index.html?embedded=1")
    : "./studio-sandbox/index.html?embedded=1";

  useEffect(() => {
    const onMessage = async (event: MessageEvent) => {
      if (event.source !== iframeRef.current?.contentWindow) return;
      const data = event.data as StudioDbRequest | StudioDownloadRequest | undefined;
      if (!data || typeof data !== "object") return;

      if (data.type === "STUDIO_DOWNLOAD" && data.bytes && data.filename) {
        const blob = new Blob([data.bytes as unknown as BlobPart], { type: data.mime || "application/octet-stream" });
        const url = URL.createObjectURL(blob);
        if (typeof chrome !== "undefined" && chrome.downloads?.download) {
          chrome.downloads.download({ url, filename: data.filename, saveAs: true }, () => {
            setTimeout(() => URL.revokeObjectURL(url), 10_000);
          });
        } else {
          const anchor = document.createElement("a");
          anchor.href = url;
          anchor.download = data.filename;
          document.body.appendChild(anchor);
          anchor.click();
          document.body.removeChild(anchor);
          setTimeout(() => URL.revokeObjectURL(url), 10_000);
        }
        return;
      }

      if (data.type === "STUDIO_DB_REQUEST" && data.requestId) {
        const target = iframeRef.current?.contentWindow;
        if (!target) return;
        try {
          let result: unknown;
          switch (data.action) {
            case "loadSnapshot":
              result = await loadStudioSnapshot();
              break;
            case "saveSources":
              await saveSourcesToDb(data.payload as SourceConversation[]);
              result = true;
              break;
            case "deleteSource":
              await deleteSourceFromDb(String(data.payload || ""));
              result = true;
              break;
            case "saveBook":
              await saveBookToDb(data.payload as TextbookDocument);
              result = true;
              break;
            case "deleteBook":
              await deleteBookFromDb(String(data.payload || ""));
              result = true;
              break;
            case "setLastActiveBook":
              setLastActiveBookId(typeof data.payload === "string" ? data.payload : null);
              result = true;
              break;
          }
          target.postMessage({ type: "STUDIO_DB_RESPONSE", requestId: data.requestId, ok: true, result }, "*");
        } catch (error) {
          target.postMessage({
            type: "STUDIO_DB_RESPONSE",
            requestId: data.requestId,
            ok: false,
            error: error instanceof Error ? error.message : "DB operation failed"
          }, "*");
        }
      }
    };

    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  return <iframe ref={iframeRef} src={iframeUrl} title="ChatGPT Export Studio" />;
}

createRoot(document.getElementById("root")!).render(<StudioHostApp />);
