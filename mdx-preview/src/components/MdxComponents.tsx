import { createContext, useContext, useState } from "react";
import type { ElementType, ImgHTMLAttributes, PropsWithChildren, ReactNode } from "react";
import type { InteractiveData } from "../../../plugin/src/core/contracts";
import { DilRenderer } from "../../../plugin/src/core/dil-runtime";

export const InteractiveDilContext = createContext<Record<string, InteractiveData>>({});
export const AssetUrlContext = createContext<Record<string, string>>({});

function useResolvedAssetUrl(src?: string): string {
  const assetUrls = useContext(AssetUrlContext);
  if (!src) return "";
  const normalized = src.replace(/^\.\//, "");
  const mapped = assetUrls[src] || assetUrls[normalized];
  return safeImageUrl(mapped || src);
}

export function Message({ role, label, children }: PropsWithChildren<{ role?: string; label?: string }>) {
  const display = role === "user" ? "你" : role === "assistant" ? "ChatGPT" : (label || role || "消息");
  return (
    <article className={`mdx-message ${role || ""}`}>
      {role === "user" ? <div className="mdx-user-bubble">{children}</div> : <>
        {role !== "assistant" && <h2>{display}</h2>}
        <div className="mdx-prose">{children}</div>
      </>}
    </article>
  );
}

export function TextBlock({ value }: { value: string }) {
  return <p>{value}</p>;
}

export function MarkdownBlock({ value }: { value: string }) {
  const assetUrls = useContext(AssetUrlContext);
  return <div className="markdown-block">{value.split("\n").map((line, index) => {
    const image = /^!\[([^\]]*)\]\(([^)]+)\)$/.exec(line.trim());
    if (image) {
      const raw = image[2];
      const resolved = safeImageUrl(assetUrls[raw] || assetUrls[raw.replace(/^\.\//, "")] || raw);
      return <img key={index} src={resolved} alt={image[1]} />;
    }
    const heading = /^(#{1,6})\s+(.+)$/.exec(line);
    if (heading) {
      const Heading = `h${heading[1].length}` as ElementType;
      return <Heading key={index}>{heading[2]}</Heading>;
    }
    return <span key={index}>{line}<br /></span>;
  })}</div>;
}

export function InteractiveDil({
  id,
  src,
  data,
  fallbackMarkdown
}: {
  id?: string;
  src?: string;
  data?: InteractiveData;
  fallbackMarkdown?: string;
}) {
  const interactiveMap = useContext(InteractiveDilContext);
  const interactive = data || (id ? interactiveMap[id] : undefined) || (src ? interactiveMap[src] : undefined);
  return <DilRenderer interactive={interactive} fallbackMarkdown={fallbackMarkdown} />;
}

export function InteractiveWidget({
  id,
  src,
  data,
  fallbackMarkdown
}: {
  id?: string;
  title?: string;
  src?: string;
  data?: InteractiveData;
  fallbackMarkdown?: string;
}) {
  const interactiveMap = useContext(InteractiveDilContext);
  const interactive = data || (id ? interactiveMap[id] : undefined) || (src ? interactiveMap[src] : undefined);
  return <div className="my-3"><DilRenderer interactive={interactive} fallbackMarkdown={fallbackMarkdown} /></div>;
}

function parseAspectRatio(raw?: string): string {
  if (!raw) return "4 / 3";
  const match = /^\s*(\d+(?:\.\d+)?)\s*[:/]\s*(\d+(?:\.\d+)?)\s*$/.exec(raw);
  return match ? `${match[1]} / ${match[2]}` : "4 / 3";
}

export function ImageGallery({
  layout = "bento",
  images
}: {
  layout?: string;
  images: Array<{ src: string; title?: string; sourceUrl?: string }>;
}) {
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const assetUrls = useContext(AssetUrlContext);
  const resolveSrc = (src: string) => safeImageUrl(assetUrls[src] || assetUrls[src.replace(/^\.\//, "")] || src);
  const valid = (images || [])
    .map((img) => ({ ...img, resolvedSrc: resolveSrc(img.src) }))
    .filter((img) => Boolean(img.resolvedSrc));
  if (!valid.length) return null;

  const current = lightboxIndex !== null ? valid[lightboxIndex] : null;
  const lightbox = current ? (
    <div className="dil-lightbox" role="dialog" aria-modal="true" onClick={() => setLightboxIndex(null)}>
      <div className="dil-lightbox-panel" onClick={(e) => e.stopPropagation()}>
        <div className="dil-lightbox-header">
          <span>{(lightboxIndex ?? 0) + 1} / {valid.length}</span>
          <button type="button" className="dil-lightbox-close" onClick={() => setLightboxIndex(null)}>✕</button>
        </div>
        <div className="dil-lightbox-body">
          <img src={current.resolvedSrc} alt={current.title || ""} referrerPolicy="no-referrer" />
        </div>
        {current.title && (
          <div className="dil-lightbox-footer">
            <span className="dil-lightbox-title">{current.title}</span>
            {current.sourceUrl && /^https?:\/\//i.test(current.sourceUrl) && (
              <a className="dil-lightbox-source" href={current.sourceUrl} target="_blank" rel="noreferrer">查看来源 ↗</a>
            )}
          </div>
        )}
        {valid.length > 1 && (
          <div className="dil-lightbox-thumbs">
            {valid.map((img, idx) => (
              <button key={idx} type="button" className={`dil-lightbox-thumb${idx === lightboxIndex ? " is-active" : ""}`} onClick={() => setLightboxIndex(idx)}>
                <img src={img.resolvedSrc} alt={img.title || ""} referrerPolicy="no-referrer" />
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  ) : null;

  if (valid.length >= 3 && layout === "bento") {
    return (
      <div className="my-3">
        <div className="dil-bento-grid">
          <button type="button" className="dil-bento-tile dil-bento-hero" title={valid[0].title} onClick={() => setLightboxIndex(0)}>
            <img src={valid[0].resolvedSrc} alt={valid[0].title || ""} loading="lazy" referrerPolicy="no-referrer" />
          </button>
          <button type="button" className="dil-bento-tile" title={valid[1].title} onClick={() => setLightboxIndex(1)}>
            <img src={valid[1].resolvedSrc} alt={valid[1].title || ""} loading="lazy" referrerPolicy="no-referrer" />
          </button>
          <button type="button" className="dil-bento-tile" title={valid[2].title} onClick={() => setLightboxIndex(2)}>
            <img src={valid[2].resolvedSrc} alt={valid[2].title || ""} loading="lazy" referrerPolicy="no-referrer" />
            {valid.length > 3 && <span className="dil-bento-count">🖼 {valid.length}</span>}
          </button>
        </div>
        {lightbox}
      </div>
    );
  }

  return (
    <div className="my-3">
      <div className="dil-image-pair">
        {valid.map((img, idx) => (
          <button key={idx} type="button" className="dil-bento-tile" title={img.title} onClick={() => setLightboxIndex(idx)}>
            <img src={img.resolvedSrc} alt={img.title || ""} loading="lazy" referrerPolicy="no-referrer" />
          </button>
        ))}
      </div>
      {lightbox}
    </div>
  );
}

export function ImageGrid({
  columns = 3,
  items
}: {
  columns?: number;
  items: Array<{ src: string; title?: string; caption?: string; aspectRatio?: string }>;
}) {
  const assetUrls = useContext(AssetUrlContext);
  const resolveSrc = (src: string) => safeImageUrl(assetUrls[src] || assetUrls[src.replace(/^\.\//, "")] || src);
  return (
    <div className="dil-grid my-3" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
      {(items || []).map((item, idx) => (
        <div key={idx} className="dil-grid-item">
          <div className="dil-async-image" style={{ aspectRatio: parseAspectRatio(item.aspectRatio) }}>
            <img src={resolveSrc(item.src)} alt={item.title || ""} loading="lazy" referrerPolicy="no-referrer" />
          </div>
          {item.title && <div className="dil-text font-semibold text-sm">{item.title}</div>}
          {item.caption && <div className="dil-caption">{item.caption}</div>}
        </div>
      ))}
    </div>
  );
}

export function FileCite({ name, pages }: { name: string; pages?: string }) {
  return <span className="dil-file-cite">📄 {name}{pages ? ` P.${pages}` : ""}</span>;
}

export function ConversationTable({ headers, rows }: { headers: string[]; rows: string[][] }) {
  return <table><thead><tr>{headers.map((header) => <th key={header}>{header}</th>)}</tr></thead><tbody>{rows.map((row, rowIndex) => <tr key={rowIndex}>{row.map((cell, cellIndex) => <td key={cellIndex}>{cell}</td>)}</tr>)}</tbody></table>;
}

function formatLatexReadable(latex: string): string {
  return latex
    .replace(/\\boxed\{([^{}]+)\}/g, "$1")
    .replace(/\\mathrm\{([^{}]+)\}/g, "$1")
    .replace(/\\text\{([^{}]+)\}/g, "$1")
    .replace(/\\frac\{([^{}]+)\}\{([^{}]+)\}/g, "($1) / ($2)")
    .replace(/\\Delta\b/g, "Δ")
    .replace(/\\Omega\b/g, "Ω")
    .replace(/\\times\b/g, "×")
    .replace(/\\cdot\b/g, "·")
    .replace(/\\ /g, " ")
    .trim();
}

export function Formula({ value, display }: { value: string; display?: string }) {
  const readable = formatLatexReadable(value);
  return display === "block"
    ? <div className="dil-math dil-math-block" title={value}><code>{readable || value}</code></div>
    : <code className="dil-math dil-math-inline" title={value}>{readable || value}</code>;
}

export function SvgBlock({ src, markup }: { src?: string; markup?: string }) {
  const resolved = useResolvedAssetUrl(src);
  if (markup) return <span className="svg-block" dangerouslySetInnerHTML={{ __html: sanitizeMarkup(markup) }} />;
  return <img src={resolved} alt="SVG 图形" />;
}

export function ImageBlock({ src, alt }: { src: string; alt?: string }) {
  const resolved = useResolvedAssetUrl(src);
  return <img src={resolved} alt={alt || ""} />;
}

function MdxImg({ src, alt, ...rest }: ImgHTMLAttributes<HTMLImageElement>) {
  const resolved = useResolvedAssetUrl(src);
  return <img {...rest} src={resolved} alt={alt || ""} loading="lazy" referrerPolicy="no-referrer" />;
}

export function LinkBlock({ href, label }: { href: string; label: string }) {
  return <a href={href} target="_blank" rel="noreferrer">{label}</a>;
}

export function UnknownBlock({ component, fallback }: { component: string; fallback?: ReactNode }) {
  return <p className="unknown">（{component}）{fallback || "暂不支持的组件"}</p>;
}

export const mdxComponents = {
  img: MdxImg,
  Message,
  TextBlock,
  MarkdownBlock,
  InteractiveDil,
  InteractiveWidget,
  ImageGallery,
  ImageGrid,
  FileCite,
  ConversationTable,
  Formula,
  SvgBlock,
  ImageBlock,
  LinkBlock,
  UnknownBlock
};

function sanitizeMarkup(value: string): string {
  return value
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/\s(?:href|xlink:href)\s*=\s*["']\s*javascript:[^"']*["']/gi, "");
}

function safeImageUrl(value: string): string {
  if (!value) return "";
  if (/^(?:\.\/)?assets\/[a-zA-Z0-9/_.-]+$/.test(value) && !value.includes("..")) return value;
  try {
    const base = typeof window !== "undefined" ? window.location.href : "https://example.invalid/";
    const url = new URL(value, base);
    return ["http:", "https:", "blob:", "data:"].includes(url.protocol) ? url.href : "";
  } catch {
    return "";
  }
}
