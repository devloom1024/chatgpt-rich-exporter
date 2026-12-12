import { encodePathHref } from "@site/slug";
import type { SiteBuildResult } from "@site/types";
import { loadSitePreviewAsset } from "../storage/studio-db";

export const SITE_PREVIEW_ORIGIN = "https://refolio-preview.invalid";

function installPreviewNavigation() {
  document.addEventListener("click", (event) => {
    if (!(event.target instanceof Element)) return;
    const href = event.target.closest("a")?.getAttribute("href");
    if (!href || event.defaultPrevented) return;
    event.preventDefault();

    if (href.startsWith("#")) {
      location.hash = href;
      return;
    }

    try {
      const base = document.documentElement.dataset.previewUrl;
      const url = new URL(href, base);
      if (url.origin === new URL(base || "").origin) {
        parent.postMessage({ type: "refolio-site-preview", path: decodeURIComponent(url.pathname.slice(1)), hash: url.hash }, "*");
      }
    } catch {
      // Links pointing outside the generated site stay inside the draft preview.
    }
  });

  const initialHash = document.documentElement.dataset.previewHash;
  if (initialHash) location.hash = initialHash;
}

function escapeClosingTag(text: string, tag: "script" | "style"): string {
  return text.replace(tag === "script" ? /<\/script/gi : /<\/style/gi, (match) => match.replace("<", tag === "script" ? "\\x3C" : "\\3C "));
}

export async function makeSitePreviewDocument(
  result: SiteBuildResult,
  path: string,
  hash: string,
  signal: AbortSignal,
  createObjectUrl: (blob: Blob) => string
): Promise<string> {
  const files = new Map(result.files.map((file) => [file.path, file]));
  const diskAssets = new Map(result.diskAssetRefs.map((asset) => [asset.path, asset]));
  const html = files.get(path)?.content;
  if (typeof html !== "string") throw new Error("找不到预览页面");

  const base = new URL(encodePathHref(path), SITE_PREVIEW_ORIGIN);
  function getPath(href: string) {
    try {
      const url = new URL(href, base);
      return url.origin === base.origin ? decodeURIComponent(url.pathname.slice(1)) : undefined;
    } catch {
      return undefined;
    }
  }

  const assetUrls = new Map<string, Promise<string | undefined>>();
  function getAssetUrl(href: string) {
    const target = getPath(href);
    if (!target || (!diskAssets.has(target) && !files.has(target))) return undefined;
    if (!assetUrls.has(target)) {
      const disk = diskAssets.get(target);
      const file = files.get(target);
      const blob = disk
        ? loadSitePreviewAsset(disk.assetHash, signal).catch(() => undefined)
        : Promise.resolve(file && !target.endsWith(".html") ? new Blob([
          typeof file.content === "string" ? file.content : Uint8Array.from(file.content)
        ], { type: file.mime }) : undefined);
      assetUrls.set(target, blob.then((data) => data && !signal.aborted ? createObjectUrl(data) : undefined));
    }
    return assetUrls.get(target);
  }

  async function rewritePayload(value: unknown): Promise<unknown> {
    if (typeof value === "string") return (await getAssetUrl(value)) ?? value;
    if (Array.isArray(value)) return Promise.all(value.map(rewritePayload));
    if (!value || typeof value !== "object") return value;
    return Object.fromEntries(await Promise.all(Object.entries(value).map(async ([key, entry]) => [key, await rewritePayload(entry)])));
  }

  const doc = new DOMParser().parseFromString(html, "text/html");
  doc.documentElement.dataset.previewUrl = base.href;
  doc.documentElement.dataset.previewHash = hash;
  const nonce = Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, "0")).join("");
  const csp = doc.createElement("meta");
  csp.httpEquiv = "Content-Security-Policy";
  csp.content = `default-src 'none'; script-src 'nonce-${nonce}' 'unsafe-eval'; style-src 'unsafe-inline'; img-src data: blob:; font-src data: blob:; media-src data: blob:; base-uri 'none'; form-action 'none'`;
  doc.head.prepend(csp);
  // Draft frames have an opaque origin and use the reader's in-memory color setting.
  for (const script of doc.head.querySelectorAll("script:not([src])")) script.remove();

  for (const link of doc.querySelectorAll('link[rel="stylesheet"]')) {
    const content = files.get(getPath(link.getAttribute("href") || "") || "")?.content;
    if (typeof content !== "string") continue;
    const style = doc.createElement("style");
    style.textContent = escapeClosingTag(content, "style");
    link.replaceWith(style);
  }

  for (const script of doc.querySelectorAll("script[src]")) {
    const src = getPath(script.getAttribute("src") || "");
    if (src !== "assets/site-runtime.js" && src !== "assets/search-index.js") continue;
    const content = files.get(src)?.content;
    if (typeof content !== "string") continue;
    const inline = doc.createElement("script");
    inline.nonce = nonce;
    inline.textContent = escapeClosingTag(content, "script");
    script.replaceWith(inline);
  }

  const bridge = doc.createElement("script");
  bridge.nonce = nonce;
  bridge.textContent = `(${installPreviewNavigation.toString()})();`;
  doc.body.append(bridge);

  await Promise.all([
    ...Array.from(doc.querySelectorAll("[src], [data-lightbox-src]"), async (element) => {
      for (const name of ["src", "data-lightbox-src"]) {
        const value = element.getAttribute(name);
        if (!value) continue;
        const url = await getAssetUrl(value);
        if (url) element.setAttribute(name, url);
      }
    }),
    ...Array.from(doc.querySelectorAll<HTMLScriptElement>("script.site-dil-payload"), async (script) => {
      const value = JSON.parse(script.textContent || "{}") as { interactive?: { appData?: unknown } };
      if (!value.interactive?.appData) return;
      value.interactive.appData = await rewritePayload(value.interactive.appData);
      script.textContent = JSON.stringify(value).replace(/</g, "\\u003c");
    })
  ]);
  return `<!doctype html>\n${doc.documentElement.outerHTML}`;
}
