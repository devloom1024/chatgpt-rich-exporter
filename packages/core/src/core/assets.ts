import type { ConversationDocument, ExportAsset, InteractiveData, Message } from "./contracts";

export type AssetProgress = {
  stage: "downloading" | "packing";
  completed: number;
  total: number;
  failed: number;
};

export type AssetFetchLike = (input: string, init?: RequestInit) => Promise<Response>;

type CandidateImage = {
  primaryUrl: string;
  fallbackUrls: string[];
};

const MAX_CONCURRENCY = 4;
const FETCH_TIMEOUT_MS = 12_000;

function shortHash(value: string): string {
  let h1 = 0xdeadbeef ^ value.length;
  let h2 = 0x41c6ce57 ^ value.length;
  for (let i = 0; i < value.length; i += 1) {
    const ch = value.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return ((h2 >>> 0).toString(16).padStart(8, "0") + (h1 >>> 0).toString(16).padStart(8, "0")).slice(0, 12);
}

function extensionFromMimeOrUrl(mime: string, url: string): string {
  const normalized = mime.split(";")[0]?.trim().toLowerCase() || "";
  if (normalized === "image/jpeg" || normalized === "image/jpg") return "jpg";
  if (normalized === "image/png") return "png";
  if (normalized === "image/webp") return "webp";
  if (normalized === "image/gif") return "gif";
  if (normalized === "image/svg+xml") return "svg";
  if (normalized === "image/avif") return "avif";
  try {
    const pathname = new URL(url).pathname.toLowerCase();
    const match = /\.(jpe?g|png|webp|gif|svg|avif)$/.exec(pathname);
    if (match?.[1]) return match[1] === "jpeg" ? "jpg" : match[1];
  } catch {
    // Ignore invalid URL.
  }
  return "jpg";
}

function isHttpUrl(value: unknown): value is string {
  return typeof value === "string" && /^https?:\/\//i.test(value.trim());
}

function collectImageCandidates(document: ConversationDocument, onlyMessageIds?: Set<string>): CandidateImage[] {
  const byPrimary = new Map<string, CandidateImage>();

  const register = (primary: unknown, fallbacks: unknown[] = []) => {
    if (!isHttpUrl(primary)) return;
    const cleanPrimary = primary.trim();
    const cleanFallbacks = fallbacks
      .filter(isHttpUrl)
      .map((u) => u.trim())
      .filter((u) => u !== cleanPrimary);
    const existing = byPrimary.get(cleanPrimary);
    if (!existing) {
      byPrimary.set(cleanPrimary, { primaryUrl: cleanPrimary, fallbackUrls: [...new Set(cleanFallbacks)] });
    } else {
      for (const fb of cleanFallbacks) {
        if (!existing.fallbackUrls.includes(fb)) existing.fallbackUrls.push(fb);
      }
    }
  };

  for (const message of document.messages) {
    if (onlyMessageIds && !onlyMessageIds.has(message.id)) continue;
    for (const block of message.blocks) {
      if (block.type === "image") {
        register(block.src);
      } else if (block.type === "image-gallery") {
        for (const img of block.images) register(img.src);
      } else if (block.type === "markdown") {
        const matches = block.value.matchAll(/!\[[^\]]*\]\((https?:\/\/[^\s)]+)\)/gi);
        for (const match of matches) register(match[1]);
      }
    }

    const opGenui = message.interactive?.appData?.opGenui;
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
          // Prefer original full-resolution content_url first, then original_content_url, then thumbnail_url
          const urls = [img.content_url, img.original_content_url, img.thumbnail_url].filter(isHttpUrl);
          if (urls.length > 0) {
            register(urls[0], urls.slice(1));
          }
        }
      }
    }
  }

  return Array.from(byPrimary.values());
}

async function fetchSingleImage(
  candidate: CandidateImage,
  fetchImpl: AssetFetchLike
): Promise<{ bytes: Uint8Array; mime: string; downloadedUrl: string } | undefined> {
  const attempts = [candidate.primaryUrl, ...candidate.fallbackUrls];
  for (const url of attempts) {
    const hasNativeTimeout = typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function";
    const controller = !hasNativeTimeout && typeof AbortController !== "undefined" ? new AbortController() : undefined;
    const timer = controller ? setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS) : undefined;
    const signal = hasNativeTimeout ? AbortSignal.timeout(FETCH_TIMEOUT_MS) : controller?.signal;
    try {
      const response = await fetchImpl(url, {
        credentials: "omit",
        referrerPolicy: "no-referrer",
        signal
      });
      if (!response.ok) continue;
      const mime = response.headers?.get?.("content-type") || "image/jpeg";
      if (mime.toLowerCase().includes("text/html")) continue;
      const buffer = await response.arrayBuffer();
      if (!buffer.byteLength) continue;
      return { bytes: new Uint8Array(buffer), mime: mime.split(";")[0]?.trim() || "image/jpeg", downloadedUrl: url };
    } catch {
      // Try next fallback URL.
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
  return undefined;
}

function rewriteInteractiveImages(
  interactive: InteractiveData | undefined,
  urlToLocalPath: Map<string, string>
): InteractiveData | undefined {
  if (!interactive || !interactive.appData || urlToLocalPath.size === 0) return interactive;
  const cloned = structuredClone(interactive);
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
        const matched = [img.content_url, img.original_content_url, img.thumbnail_url]
          .filter(isHttpUrl)
          .map((u) => urlToLocalPath.get(u.trim()))
          .find(Boolean);
        if (matched) {
          img.content_url = matched;
          if (typeof img.thumbnail_url === "string") img.thumbnail_url = matched;
        }
      }
    }
  }
  return cloned;
}

function rewriteMessageImages(message: Message, urlToLocalPath: Map<string, string>): Message {
  if (urlToLocalPath.size === 0) return message;
  const blocks = message.blocks.map((block) => {
    if (block.type === "image") {
      const local = urlToLocalPath.get(block.src.trim());
      return local ? { ...block, src: local } : block;
    }
    if (block.type === "image-gallery") {
      return {
        ...block,
        images: block.images.map((img) => {
          const local = urlToLocalPath.get(img.src.trim());
          return local ? { ...img, src: local } : img;
        })
      };
    }
    if (block.type === "markdown") {
      let value = block.value;
      for (const [remote, local] of urlToLocalPath) {
        if (value.includes(remote)) value = value.split(remote).join(local);
      }
      return value === block.value ? block : { ...block, value };
    }
    return block;
  });
  const interactive = rewriteInteractiveImages(message.interactive, urlToLocalPath);
  return { ...message, blocks, ...(interactive ? { interactive } : {}) };
}

export async function localizeDocumentImages(
  document: ConversationDocument,
  options: {
    fetchImpl?: AssetFetchLike;
    onProgress?: (progress: AssetProgress) => void;
    messageIds?: string[];
  } = {}
): Promise<ConversationDocument> {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const onlyIds = options.messageIds ? new Set(options.messageIds) : undefined;
  const candidates = collectImageCandidates(document, onlyIds);
  if (!candidates.length || typeof fetchImpl !== "function") {
    return document;
  }

  let completed = 0;
  let failed = 0;
  const total = candidates.length;
  options.onProgress?.({ stage: "downloading", completed: 0, total, failed: 0 });

  const downloadedAssets: ExportAsset[] = [];
  const urlToLocalPath = new Map<string, string>();
  let cursor = 0;

  const worker = async () => {
    while (cursor < candidates.length) {
      const index = cursor;
      cursor += 1;
      const candidate = candidates[index];
      if (!candidate) break;

      const fetched = await fetchSingleImage(candidate, fetchImpl);
      if (fetched) {
        const hash = shortHash(candidate.primaryUrl);
        const ext = extensionFromMimeOrUrl(fetched.mime, fetched.downloadedUrl);
        const id = `img-${hash}`;
        const localPath = `assets/images/${id}.${ext}`;
        downloadedAssets.push({
          id,
          kind: "image",
          mime: fetched.mime,
          sourceUrl: candidate.primaryUrl,
          localPath,
          content: fetched.bytes,
          status: "downloaded"
        });
        urlToLocalPath.set(candidate.primaryUrl, localPath);
        for (const fb of candidate.fallbackUrls) {
          if (!urlToLocalPath.has(fb)) urlToLocalPath.set(fb, localPath);
        }
      } else {
        failed += 1;
        downloadedAssets.push({
          id: `img-${shortHash(candidate.primaryUrl)}`,
          kind: "image",
          mime: "application/octet-stream",
          sourceUrl: candidate.primaryUrl,
          status: "failed"
        });
      }

      completed += 1;
      options.onProgress?.({ stage: "downloading", completed, total, failed });
    }
  };

  const workerCount = Math.min(MAX_CONCURRENCY, candidates.length);
  await Promise.all(Array.from({ length: workerCount }, () => worker()));

  const existingLocalPaths = new Set(document.assets.map((a) => a.localPath).filter(Boolean));
  const mergedAssets = [
    ...document.assets,
    ...downloadedAssets.filter((a) => !a.localPath || !existingLocalPaths.has(a.localPath))
  ];

  return {
    ...document,
    messages: document.messages.map((message) => rewriteMessageImages(message, urlToLocalPath)),
    assets: mergedAssets
  };
}
