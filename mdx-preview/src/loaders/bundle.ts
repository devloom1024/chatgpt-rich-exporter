import { strFromU8, unzipSync } from "fflate";
import type { ConversationDocument, InteractiveData } from "../../../plugin/src/core/contracts";

export type LoadedPreviewBundle = {
  document?: ConversationDocument;
  mdx?: string;
  interactiveMap?: Record<string, InteractiveData>;
};

export async function loadPreviewFile(file: File): Promise<LoadedPreviewBundle> {
  if (file.name.endsWith(".zip")) {
    const files = unzipSync(new Uint8Array(await file.arrayBuffer()));
    const rawDocument = files["conversation-data.json"]
      ? JSON.parse(strFromU8(files["conversation-data.json"])) as ConversationDocument
      : undefined;
    const assetUrls = new Map<string, string>();
    const interactiveMap: Record<string, InteractiveData> = {};

    for (const [path, content] of Object.entries(files)) {
      if (!path.startsWith("assets/") || path.endsWith("/")) continue;
      if (path.startsWith("assets/dil/") && path.endsWith(".json")) {
        try {
          const parsed = JSON.parse(strFromU8(content)) as InteractiveData;
          interactiveMap[path] = parsed;
          const baseName = path.replace(/^assets\/dil\//, "").replace(/\.json$/, "");
          if (baseName) interactiveMap[baseName] = parsed;
        } catch {
          // Ignore malformed DIL asset and allow fallbackMarkdown rendering.
        }
        continue;
      }
      assetUrls.set(path, bytesToDataUrl(path, content));
    }

    if (rawDocument) {
      for (const message of rawDocument.messages) {
        if (message.interactive?.kind === "dil" && message.interactive.code) {
          interactiveMap[message.id] = message.interactive;
        }
      }
    }

    const document = rawDocument ? withAssetUrls(rawDocument, assetUrls) : undefined;
    const mdx = files["conversation.mdx"]
      ? replaceAssetReferences(strFromU8(files["conversation.mdx"]), assetUrls)
      : undefined;
    if (!document && !mdx) throw new Error("资源包缺少 conversation-data.json 或 conversation.mdx");
    return { document, mdx, interactiveMap };
  }

  const content = await file.text();
  if (file.name.endsWith(".mdx")) return { mdx: content };
  const document = JSON.parse(content) as ConversationDocument;
  const interactiveMap: Record<string, InteractiveData> = {};
  for (const message of document.messages || []) {
    if (message.interactive?.kind === "dil" && message.interactive.code) {
      interactiveMap[message.id] = message.interactive;
    }
  }
  return { document, interactiveMap };
}

function withAssetUrls(document: ConversationDocument, assetUrls: Map<string, string>): ConversationDocument {
  return {
    ...document,
    assets: document.assets.map((asset) => ({
      ...asset,
      sourceUrl: asset.localPath ? assetUrls.get(asset.localPath) || asset.sourceUrl : asset.sourceUrl
    }))
  };
}

function replaceAssetReferences(value: string, assetUrls: Map<string, string>): string {
  let result = value;
  for (const [path, url] of assetUrls) result = result.split(path).join(url);
  return result;
}

function bytesToDataUrl(path: string, content: Uint8Array): string {
  let binary = "";
  for (let offset = 0; offset < content.length; offset += 0x8000) {
    binary += String.fromCharCode(...content.subarray(offset, offset + 0x8000));
  }
  const mime = path.endsWith(".svg") ? "image/svg+xml" : path.endsWith(".png") ? "image/png" : "application/octet-stream";
  return `data:${mime};base64,${btoa(binary)}`;
}
