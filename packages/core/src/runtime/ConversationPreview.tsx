import React, { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Block, ConversationDocument, ExportPageNavigation, GalleryImageItem, ImageGalleryLayout, Message, MessageExclusions } from "../core/contracts";
import { DilRenderer } from "../core/dil-runtime";
import { MathFormula, renderLatexToHtml } from "../core/math";
import { sanitizeMarkup, setSafeMarkup } from "../core/sanitize";
import { expandMessageBlocks, getMessageSegmentCount } from "../core/segments";

export type PreviewTrimConfig = {
  enabled: boolean;
  hideExcluded: boolean;
  exclusions: MessageExclusions;
  onToggleSegment: (messageId: string, segmentIndex: number) => void;
  onResetMessage: (messageId: string) => void;
};

function SafeMarkup({
  as = "div",
  className,
  markup,
  preserveSafeStyle = true
}: {
  as?: "div" | "span";
  className?: string;
  markup: string;
  preserveSafeStyle?: boolean;
}) {
  const ref = useRef<HTMLDivElement | HTMLSpanElement | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setSafeMarkup(el, markup, { preserveSafeStyle });
  }, [markup, preserveSafeStyle]);

  if (as === "span") {
    return <span ref={ref as React.RefObject<HTMLSpanElement>} className={className} />;
  }
  return <div ref={ref as React.RefObject<HTMLDivElement>} className={className} />;
}

function safeUrl(value: string): string {
  try {
    const url = new URL(value);
    return ["http:", "https:", "mailto:"].includes(url.protocol) ? value : "";
  } catch {
    return "";
  }
}

function safeImageUrl(value: string): string {
  const trimmed = value.trim();
  if (/^\/api\/assets\/[a-f0-9]{64}(?:\?token=[a-zA-Z0-9_.-]+)?$/i.test(trimmed)) {
    return trimmed;
  }
  if (/^(?:\.\/|(?:\.\.\/)+)?assets\/[a-zA-Z0-9/_.-]+$/.test(trimmed)) {
    const subPath = trimmed.slice(trimmed.indexOf("assets/"));
    if (!subPath.includes("..")) return trimmed;
  }
  if (/^(?:blob:|data:image\/)/i.test(trimmed)) return trimmed;
  return safeUrl(trimmed);
}

function roleDisplay(role: Message["role"]): string {
  if (role === "user") return "你";
  if (role === "assistant") return "ChatGPT";
  if (role === "system") return "系统";
  return "未知角色";
}

function htmlEscape(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function renderInlineMarkdownWithMath(value: string): string {
  const placeholders: string[] = [];
  const stash = (html: string) => {
    const token = `\u0000MATH${placeholders.length}\u0000`;
    placeholders.push(html);
    return token;
  };

  let working = value.replace(/`([^`]+)`/g, (_match, code: string) =>
    stash(`<code class="dil-inline-code">${htmlEscape(code)}</code>`)
  );
  working = working.replace(/\\\(([\s\S]+?)\\\)/g, (_match, expr: string) =>
    stash(`<span class="dil-math dil-math-inline">${renderLatexToHtml(expr, false)}</span>`)
  );
  working = working.replace(/\$\$([\s\S]+?)\$\$/g, (_match, expr: string) =>
    stash(`<span class="dil-math dil-math-inline">${renderLatexToHtml(expr, false)}</span>`)
  );

  let result = htmlEscape(working);
  result = result.replace(/!\[([^\]]*)\]\(((?:https?:|\/api\/assets\/|(?:\.\.\/)+assets\/|\.\/assets\/|assets\/)[^\s)]+)\)/g, (_match, alt, url) => {
    const safe = safeImageUrl(url);
    return safe ? `<img src="${htmlEscape(safe)}" alt="${htmlEscape(alt)}" referrerpolicy="no-referrer">` : htmlEscape(alt);
  });
  result = result.replace(/\[([^\]]+)\]\((https?:[^\s)]+)\)/g, (_match, label, url) => `<a class="dil-inline-link" href="${htmlEscape(url)}" target="_blank" rel="noopener noreferrer">${label}</a>`);
  result = result.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  result = result.replace(/__([^_]+)__/g, "<strong>$1</strong>");
  result = result.replace(/\*([^*]+)\*/g, "<em>$1</em>");
  result = result.replace(/_([^_]+)_/g, "<em>$1</em>");
  return result.replace(/\u0000MATH(\d+)\u0000/g, (_m, idx) => placeholders[Number(idx)] || "");
}

function renderMarkdownWithMathToHtml(value: string): string {
  const lines = value.replace(/\r\n/g, "\n").split("\n");
  const output: string[] = [];
  let paragraph: string[] = [];
  let list: string[] = [];
  let quoteLines: string[] = [];
  let code: { lang: string; lines: string[] } | undefined;
  let mathBlock: { delim: "\\]" | "$$"; lines: string[] } | undefined;

  const flushParagraph = () => {
    if (paragraph.length) output.push(`<p class="dil-text">${renderInlineMarkdownWithMath(paragraph.join("\n")).replace(/\n/g, "<br>\n")}</p>`);
    paragraph = [];
  };
  const flushList = () => {
    if (list.length) output.push(`<ul class="dil-list">${list.map((item) => `<li class="dil-list-item">${renderInlineMarkdownWithMath(item)}</li>`).join("")}</ul>`);
    list = [];
  };
  const flushQuote = () => {
    if (!quoteLines.length) return;
    const stripped = quoteLines.map((l) => l.replace(/^\s*>\s?/, ""));
    const firstLine = (stripped[0] || "").trim();
    const calloutMatch = /^\[!(note|tip|info|warning)\][ \t]*(.*)$/i.exec(firstLine);
    if (calloutMatch) {
      const variant = calloutMatch[1]!.toLowerCase();
      const title = calloutMatch[2]?.trim() || ({
        note: "笔记",
        tip: "提示",
        info: "说明",
        warning: "注意"
      }[variant] || "提示");
      const bodyMd = stripped.slice(1).join("\n").trim();
      const bodyHtml = bodyMd ? renderMarkdownWithMathToHtml(bodyMd) : "";
      output.push(
        `<div class="export-callout is-${variant}">`
        + `<div class="export-callout-title">${renderInlineMarkdownWithMath(title)}</div>`
        + (bodyHtml ? `<div class="export-callout-body">${bodyHtml}</div>` : "")
        + `</div>`
      );
    } else {
      const innerMd = stripped.join("\n").trim();
      const innerHtml = innerMd ? renderMarkdownWithMathToHtml(innerMd) : "";
      if (innerHtml) output.push(`<blockquote class="export-blockquote">${innerHtml}</blockquote>`);
    }
    quoteLines = [];
  };

  for (const line of lines) {
    const trimmed = line.trim();
    if (code) {
      if (trimmed.startsWith("```")) {
        const body = code.lines.join("\n");
        if (code.lang === "svg" && /<svg[\s>]/i.test(body)) output.push(`<div class="dil-svg-wrap">${sanitizeMarkup(body)}</div>`);
        else output.push(`<pre class="dil-code-block"><code>${htmlEscape(body)}</code></pre>`);
        code = undefined;
      } else {
        code.lines.push(line);
      }
      continue;
    }

    if (mathBlock) {
      if (trimmed === mathBlock.delim) {
        const expr = mathBlock.lines.join("\n").trim();
        output.push(`<div class="dil-math dil-math-block">${renderLatexToHtml(expr, true)}</div>`);
        mathBlock = undefined;
      } else if (trimmed.endsWith(mathBlock.delim)) {
        mathBlock.lines.push(line.slice(0, line.lastIndexOf(mathBlock.delim)));
        const expr = mathBlock.lines.join("\n").trim();
        output.push(`<div class="dil-math dil-math-block">${renderLatexToHtml(expr, true)}</div>`);
        mathBlock = undefined;
      } else {
        mathBlock.lines.push(line);
      }
      continue;
    }

    if (trimmed.startsWith(">")) {
      flushParagraph();
      flushList();
      quoteLines.push(line);
      continue;
    }
    flushQuote();

    if (trimmed.startsWith("```")) {
      flushParagraph();
      flushList();
      code = { lang: trimmed.slice(3).trim().toLowerCase(), lines: [] };
      continue;
    }

    const singleBracketMath = /^\\\[([\s\S]+)\\\]$/.exec(trimmed);
    if (singleBracketMath) {
      flushParagraph();
      flushList();
      output.push(`<div class="dil-math dil-math-block">${renderLatexToHtml(singleBracketMath[1]!, true)}</div>`);
      continue;
    }
    const singleDollarMath = /^\$\$([\s\S]+)\$\$$/.exec(trimmed);
    if (singleDollarMath) {
      flushParagraph();
      flushList();
      output.push(`<div class="dil-math dil-math-block">${renderLatexToHtml(singleDollarMath[1]!, true)}</div>`);
      continue;
    }
    if (trimmed === "\\[" || trimmed.startsWith("\\[")) {
      flushParagraph();
      flushList();
      const rest = trimmed.slice(2).trim();
      mathBlock = { delim: "\\]", lines: rest ? [rest] : [] };
      continue;
    }
    if (trimmed === "$$") {
      flushParagraph();
      flushList();
      mathBlock = { delim: "$$", lines: [] };
      continue;
    }

    const heading = /^(#{1,6})\s+(.+)$/.exec(line);
    if (heading) {
      flushParagraph();
      flushList();
      const level = heading[1]!.length;
      const sizeClass = level <= 1 ? "dil-title-xl" : level === 2 ? "dil-title-lg" : "dil-title-md";
      output.push(`<h${level} class="dil-title ${sizeClass}">${renderInlineMarkdownWithMath(heading[2]!)}</h${level}>`);
      continue;
    }
    if (/^(?:-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      flushParagraph();
      flushList();
      output.push('<hr class="dil-divider">');
      continue;
    }
    const item = /^\s*[-*+]\s+(.+)$/.exec(line);
    if (item) {
      flushParagraph();
      list.push(item[1]!);
      continue;
    }
    if (!trimmed) {
      flushParagraph();
      flushList();
      continue;
    }
    flushList();
    paragraph.push(line);
  }

  if (code) {
    const body = code.lines.join("\n");
    if (code.lang === "svg" && /<svg[\s>]/i.test(body)) output.push(`<div class="dil-svg-wrap">${sanitizeMarkup(body)}</div>`);
    else output.push(`<pre class="dil-code-block"><code>${htmlEscape(body)}</code></pre>`);
  }
  if (mathBlock) {
    const expr = mathBlock.lines.join("\n").trim();
    output.push(`<div class="dil-math dil-math-block">${renderLatexToHtml(expr, true)}</div>`);
  }
  flushQuote();
  flushParagraph();
  flushList();
  return output.join("\n");
}

function GalleryIcon({ size = 13 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <circle cx="9" cy="10" r="1.5" />
      <path d="m21 15-4.5-4.5L7 20" />
    </svg>
  );
}

function GalleryLightbox({
  images,
  activeIndex,
  onClose,
  onSelect
}: {
  images: Array<{ src: string; alt: string; sourceUrl?: string }>;
  activeIndex: number;
  onClose: () => void;
  onSelect: (index: number) => void;
}) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const titleId = useId();
  const current = images[activeIndex] || images[0];

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (typeof dialog.showModal === "function") {
      if (!dialog.open) dialog.showModal();
    } else {
      dialog.setAttribute("open", "");
    }

    const handleClose = () => {
      dialog.returnValue = "";
      onClose();
    };
    dialog.addEventListener("close", handleClose);

    // Safari / older browser light-dismiss fallback when closedby="any" is unsupported
    let removePointerListeners: (() => void) | undefined;
    if (typeof HTMLDialogElement !== "undefined" && !("closedBy" in HTMLDialogElement.prototype)) {
      const isOutside = (e: PointerEvent) => {
        const r = dialog.getBoundingClientRect();
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      };
      let pressedOutside = false;
      const onPointerDown = (e: PointerEvent) => { pressedOutside = isOutside(e); };
      const onPointerUp = (e: PointerEvent) => {
        if (pressedOutside && isOutside(e)) {
          if (typeof dialog.close === "function") dialog.close();
          else handleClose();
        }
        pressedOutside = false;
      };
      dialog.addEventListener("pointerdown", onPointerDown);
      dialog.addEventListener("pointerup", onPointerUp);
      removePointerListeners = () => {
        dialog.removeEventListener("pointerdown", onPointerDown);
        dialog.removeEventListener("pointerup", onPointerUp);
      };
    }

    return () => {
      dialog.removeEventListener("close", handleClose);
      removePointerListeners?.();
      if (dialog.open && typeof dialog.close === "function") {
        dialog.close();
      }
    };
  }, [onClose]);

  if (!current) return null;

  const requestClose = () => {
    const dialog = dialogRef.current;
    if (dialog && typeof dialog.close === "function" && dialog.open) {
      dialog.close();
    } else {
      onClose();
    }
  };

  return (
    <dialog
      ref={dialogRef}
      className="dil-lightbox"
      aria-labelledby={titleId}
      {...({ closedby: "any" } as Record<string, unknown>)}
      onClick={(e) => e.stopPropagation()}
    >
      <div className="dil-lightbox-panel">
        <div className="dil-lightbox-header">
          <h1 id={titleId} className="dil-lightbox-counter">
            {images.length > 1 ? `${activeIndex + 1} / ${images.length}` : "图片预览"}
          </h1>
          <button type="button" className="dil-lightbox-close" autoFocus onClick={requestClose} aria-label="关闭大图">✕</button>
        </div>
        <div className="dil-lightbox-body">
          <img src={current.src} alt={current.alt} referrerPolicy="no-referrer" />
        </div>
        <div className="dil-lightbox-footer">
          <span className="dil-lightbox-title">{current.alt || "图片预览"}</span>
          {current.sourceUrl && safeUrl(current.sourceUrl) && (
            <a className="dil-lightbox-source" href={current.sourceUrl} target="_blank" rel="noopener noreferrer">
              查看来源 ↗
            </a>
          )}
        </div>
        {images.length > 1 && (
          <div className="dil-lightbox-thumbs">
            {images.map((img, idx) => (
              <button
                key={idx}
                type="button"
                aria-label={`查看第 ${idx + 1} 张图片`}
                aria-pressed={idx === activeIndex}
                className={`dil-lightbox-thumb${idx === activeIndex ? " is-active" : ""}`}
                onClick={() => onSelect(idx)}
              >
                <img src={img.src} alt={img.alt} referrerPolicy="no-referrer" />
              </button>
            ))}
          </div>
        )}
      </div>
    </dialog>
  );
}

function ImageGalleryView({
  layout,
  images
}: {
  layout: ImageGalleryLayout;
  images: GalleryImageItem[];
}) {
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const safeImages = useMemo(
    () => images
      .map((img) => ({
        src: safeImageUrl(img.src),
        alt: img.alt || "",
        sourceUrl: img.sourceUrl
      }))
      .filter((img) => Boolean(img.src)),
    [images]
  );

  if (!safeImages.length) {
    return <span className="dil-caption">（暂无可显示的图片）</span>;
  }

  const openLightbox = (e: React.MouseEvent, idx: number) => {
    e.stopPropagation();
    setLightboxIndex(idx);
  };

  if (safeImages.length === 1) {
    const only = safeImages[0]!;
    return (
      <>
        <button
          type="button"
          className="dil-async-image"
          style={{ aspectRatio: "16 / 10" }}
          title={only.alt}
          onClick={(e) => openLightbox(e, 0)}
        >
          <img src={only.src} alt={only.alt} loading="lazy" referrerPolicy="no-referrer" />
        </button>
        {lightboxIndex !== null && (
          <GalleryLightbox images={safeImages} activeIndex={lightboxIndex} onClose={() => setLightboxIndex(null)} onSelect={setLightboxIndex} />
        )}
      </>
    );
  }

  if (layout === "stack") {
    return (
      <>
        <div className="export-gallery-stack">
          {safeImages.map((img, idx) => (
            <button
              key={idx}
              type="button"
              className="dil-async-image"
              title={img.alt}
              onClick={(e) => openLightbox(e, idx)}
            >
              <img src={img.src} alt={img.alt} loading="lazy" referrerPolicy="no-referrer" />
            </button>
          ))}
        </div>
        {lightboxIndex !== null && (
          <GalleryLightbox images={safeImages} activeIndex={lightboxIndex} onClose={() => setLightboxIndex(null)} onSelect={setLightboxIndex} />
        )}
      </>
    );
  }

  if (safeImages.length === 2 || layout === "grid") {
    return (
      <>
        <div className="dil-image-pair">
          {safeImages.slice(0, 4).map((img, idx) => (
            <button
              key={idx}
              type="button"
              className="dil-bento-tile"
              title={img.alt}
              onClick={(e) => openLightbox(e, idx)}
            >
              <img src={img.src} alt={img.alt} loading="lazy" referrerPolicy="no-referrer" />
              {idx === 3 && safeImages.length > 4 && (
                <span className="dil-bento-count">+{safeImages.length - 4}</span>
              )}
            </button>
          ))}
        </div>
        {lightboxIndex !== null && (
          <GalleryLightbox images={safeImages} activeIndex={lightboxIndex} onClose={() => setLightboxIndex(null)} onSelect={setLightboxIndex} />
        )}
      </>
    );
  }

  // Bento 3-up layout (1 hero left 2/3 + 2 stacked right 1/3 + count badge)
  return (
    <>
      <div className="dil-bento-grid">
        <button
          type="button"
          className="dil-bento-tile dil-bento-hero"
          title={safeImages[0]!.alt}
          onClick={(e) => openLightbox(e, 0)}
        >
          <img src={safeImages[0]!.src} alt={safeImages[0]!.alt} loading="lazy" referrerPolicy="no-referrer" />
        </button>
        <button
          type="button"
          className="dil-bento-tile"
          title={safeImages[1]!.alt}
          onClick={(e) => openLightbox(e, 1)}
        >
          <img src={safeImages[1]!.src} alt={safeImages[1]!.alt} loading="lazy" referrerPolicy="no-referrer" />
        </button>
        <button
          type="button"
          className="dil-bento-tile"
          title={safeImages[2]!.alt}
          onClick={(e) => openLightbox(e, 2)}
        >
          <img src={safeImages[2]!.src} alt={safeImages[2]!.alt} loading="lazy" referrerPolicy="no-referrer" />
          {safeImages.length > 3 && (
            <span className="dil-bento-count" aria-label={`共 ${safeImages.length} 张图片`}>
              <GalleryIcon size={13} />
              <span>{safeImages.length}</span>
            </span>
          )}
        </button>
      </div>
      {lightboxIndex !== null && (
        <GalleryLightbox images={safeImages} activeIndex={lightboxIndex} onClose={() => setLightboxIndex(null)} onSelect={setLightboxIndex} />
      )}
    </>
  );
}

function BlockView({ block }: { block: Block }) {
  switch (block.type) {
    case "text":
      return <p className="export-text">{block.value}</p>;
    case "markdown":
      return <SafeMarkup className="dil-root dil-stage" markup={renderMarkdownWithMathToHtml(block.value)} />;
    case "table":
      return (
        <div className="dil-table-wrap">
          <table className="dil-table">
            {block.headers.length > 0 && (
              <thead>
                <tr>{block.headers.map((header, index) => <th key={index} scope="col">{header}</th>)}</tr>
              </thead>
            )}
            <tbody>
              {block.rows.map((row, rowIndex) => (
                <tr key={rowIndex}>{row.map((cell, cellIndex) => <td key={cellIndex}>{cell}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    case "formula":
      return <MathFormula value={block.value} display={block.display} />;
    case "mathml":
      return <SafeMarkup as="span" markup={block.markup} />;
    case "svg":
      return <SafeMarkup className="dil-svg-wrap" markup={block.markup} />;
    case "image": {
      const url = safeImageUrl(block.src);
      return url
        ? <figure className="dil-async-image"><img src={url} alt={block.alt || ""} referrerPolicy="no-referrer" /></figure>
        : <span className="dil-caption">{block.alt || "图片地址不受支持"}</span>;
    }
    case "image-gallery":
      return <ImageGalleryView layout={block.layout} images={block.images} />;
    case "link": {
      const url = safeUrl(block.href);
      return url
        ? <a className="dil-link-pill" href={url} target="_blank" rel="noopener noreferrer">{block.label || url}</a>
        : <span>{block.label}</span>;
    }
    case "unknown":
      return <p className="dil-caption">（{block.component}）{block.fallback || "暂不支持的组件"}</p>;
  }
}

function PageNavigationBar({ navigation }: { navigation: ExportPageNavigation }) {
  return (
    <nav className="export-page-nav" aria-label="消息导航">
      <div className="export-page-nav-left">
        {navigation.indexHref && (
          <a className="export-nav-link" href={navigation.indexHref}>
            ← {navigation.indexLabel || "返回目录"}
          </a>
        )}
        {navigation.positionLabel && (
          <span className="export-nav-pos">{navigation.positionLabel}</span>
        )}
      </div>
      <div className="export-page-nav-right">
        {navigation.prevHref && (
          <a className="export-nav-link" href={navigation.prevHref} title={navigation.prevLabel || "上一条"}>
            ← 上一条
          </a>
        )}
        {navigation.nextHref && (
          <a className="export-nav-link" href={navigation.nextHref} title={navigation.nextLabel || "下一条"}>
            下一条 →
          </a>
        )}
      </div>
    </nav>
  );
}

function TrimSegmentRow({
  excluded,
  showControl,
  hideExcluded,
  onToggle,
  children
}: {
  excluded: boolean;
  showControl: boolean;
  hideExcluded: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}) {
  if (excluded && hideExcluded) return null;
  if (!showControl) {
    return (
      <div className={`export-trim-plain${excluded ? " is-excluded" : ""}`}>
        {children}
      </div>
    );
  }
  return (
    <div className={`export-trim-row${excluded ? " is-excluded" : ""}`}>
      <label className="export-trim-gutter" title={excluded ? "勾选以恢复导出此内容块" : "取消勾选以不导出此内容块"}>
        <input
          type="checkbox"
          className="export-trim-checkbox"
          checked={!excluded}
          onChange={onToggle}
          aria-label={excluded ? "恢复导出此内容块" : "不导出此内容块"}
        />
      </label>
      <div className="export-trim-content">
        {excluded && <span className="export-trim-excluded-tag">不导出</span>}
        <div className="export-trim-inner">{children}</div>
      </div>
    </div>
  );
}

function MessageCard({
  message,
  index,
  trimConfig
}: {
  message: Message;
  index: number;
  trimConfig?: PreviewTrimConfig;
}) {
  const [collapsed, setCollapsed] = useState(false);
  const fallbackMd = message.interactive?.fallbackMarkdown
    || message.blocks.find((block) => block.type === "markdown")?.value;

  const isDil = Boolean(message.interactive?.kind === "dil" && message.interactive.code);
  const expandedBlocks = useMemo(
    () => (trimConfig && !isDil ? expandMessageBlocks(message) : message.blocks),
    [trimConfig, isDil, message]
  );

  const totalSegments = useMemo(
    () => (trimConfig ? getMessageSegmentCount(message) : 0),
    [trimConfig, message]
  );
  const excludedIndices = trimConfig?.exclusions[message.id] || [];
  const excludedSet = useMemo(() => new Set(excludedIndices), [excludedIndices]);
  const excludedCount = excludedIndices.length;
  const keptCount = Math.max(0, totalSegments - excludedCount);

  const wrapDilItem = useMemo(() => {
    if (!trimConfig) return null;
    return (segIndex: number, child: React.ReactNode) => (
      <TrimSegmentRow
        excluded={excludedSet.has(segIndex)}
        showControl={trimConfig.enabled}
        hideExcluded={trimConfig.hideExcluded}
        onToggle={() => trimConfig.onToggleSegment(message.id, segIndex)}
      >
        {child}
      </TrimSegmentRow>
    );
  }, [trimConfig, excludedSet, message.id]);

  // Standard exported HTML view (no trimConfig)
  if (!trimConfig) {
    if (message.role === "user") {
      return (
        <article className="export-message role-user" data-message-id={message.id}>
          <div className="export-user-bubble">
            {message.blocks.map((block, blockIndex) => <BlockView key={blockIndex} block={block} />)}
          </div>
        </article>
      );
    }

    return (
      <article className={`export-message role-${message.role}`} data-message-id={message.id}>
        {message.role !== "assistant" && (
          <header className="export-message-header">
            <span className={`export-role-badge role-${message.role}`}>{roleDisplay(message.role)}</span>
          </header>
        )}
        <div className="export-message-body">
          {isDil ? (
            <DilRenderer interactive={message.interactive} fallbackMarkdown={fallbackMd} />
          ) : (
            message.blocks.map((block, blockIndex) => <BlockView key={blockIndex} block={block} />)
          )}
        </div>
      </article>
    );
  }

  // Sandbox preview view with compact message bar and left-side block trim checkboxes
  const allExcluded = totalSegments > 0 && keptCount === 0;
  return (
    <article
      className={`export-message export-preview-card role-${message.role}${allExcluded ? " is-all-excluded" : ""}`}
      data-message-id={message.id}
    >
      <header className="export-preview-msgbar">
        <button
          type="button"
          className="export-preview-collapse-btn"
          onClick={() => setCollapsed((v) => !v)}
          aria-expanded={!collapsed}
          title={collapsed ? "展开消息" : "折叠消息"}
        >
          {collapsed ? "▸" : "▾"}
        </button>
        <span className="export-preview-msgnum">#{index + 1}</span>
        <span className={`export-role-badge role-${message.role}`}>{roleDisplay(message.role)}</span>
        <span className="export-preview-segstat">
          {excludedCount > 0 ? `已留 ${keptCount}/${totalSegments} 块` : `${totalSegments} 块`}
        </span>
        {excludedCount > 0 && (
          <button
            type="button"
            className="export-preview-reset-btn"
            onClick={() => trimConfig.onResetMessage(message.id)}
          >
            恢复本条
          </button>
        )}
      </header>

      {!collapsed && (
        <div className="export-message-body">
          {allExcluded && trimConfig.hideExcluded ? (
            <div className="export-preview-all-hidden">
              本条消息的所有内容块均已排除，导出时将跳过。
              <button
                type="button"
                className="export-preview-reset-btn"
                onClick={() => trimConfig.onResetMessage(message.id)}
              >
                恢复本条
              </button>
            </div>
          ) : isDil ? (
            <DilRenderer
              interactive={message.interactive}
              fallbackMarkdown={fallbackMd}
              wrapTopLevelItem={wrapDilItem}
            />
          ) : (
            <div className={message.role === "user" ? "export-trim-user-wrap" : "export-trim-list"}>
              {expandedBlocks.map((block, blockIndex) => (
                <TrimSegmentRow
                  key={blockIndex}
                  excluded={excludedSet.has(blockIndex)}
                  showControl={trimConfig.enabled}
                  hideExcluded={trimConfig.hideExcluded}
                  onToggle={() => trimConfig.onToggleSegment(message.id, blockIndex)}
                >
                  {message.role === "user" ? (
                    <div className="export-user-bubble is-inline-trim">
                      <BlockView block={block} />
                    </div>
                  ) : (
                    <BlockView block={block} />
                  )}
                </TrimSegmentRow>
              ))}
            </div>
          )}
        </div>
      )}
    </article>
  );
}

export function ConversationPreview({
  doc,
  compact = false,
  trimConfig
}: {
  doc: ConversationDocument;
  compact?: boolean;
  trimConfig?: PreviewTrimConfig;
}) {
  return (
    <main className={`export-page${compact ? " is-compact" : ""}`}>
      {!compact && doc.navigation && <PageNavigationBar navigation={doc.navigation} />}
      {!compact && (
        <header className="export-header">
          <h1>{doc.title || "ChatGPT 对话导出"}</h1>
          <p className="export-meta">{doc.messages.length} 条消息</p>
        </header>
      )}
      <div className="export-messages">
        {doc.messages.map((message, index) => (
          <MessageCard key={message.id} message={message} index={index} trimConfig={trimConfig} />
        ))}
      </div>
    </main>
  );
}

export const EXPORT_PAGE_CSS = `
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; overflow-x: hidden; background: var(--dil-bg); color: var(--dil-text); font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif; }
.export-page { max-width: 780px; margin: 0 auto; padding: 28px 20px 64px; }
.export-page.is-compact { max-width: none; padding: 12px 12px 32px; }
.export-header { margin-bottom: 24px; padding-bottom: 14px; border-bottom: 1px solid var(--dil-border); }
.export-header h1 { margin: 0; font-size: 21px; font-weight: 600; line-height: 1.35; color: var(--dil-title); text-wrap: balance; }
.export-meta { margin: 6px 0 0; font-size: 12.5px; color: var(--dil-muted); }
.export-page-nav { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; margin-bottom: 18px; padding: 8px 12px; border-radius: 12px; border: 1px solid var(--dil-border); background: var(--dil-card-bg); font-size: 12.5px; }
.export-page-nav-left, .export-page-nav-right { display: flex; align-items: center; gap: 10px; }
.export-nav-link { color: var(--dil-title); text-decoration: none; font-weight: 500; padding: 3px 8px; border-radius: 8px; transition: background 0.15s ease; }
.export-nav-link:hover { background: var(--dil-surface-3); }
.export-nav-pos { color: var(--dil-muted); font-family: ui-monospace, monospace; font-size: 12px; }
.export-messages { display: flex; flex-direction: column; gap: 22px; }
.export-message { min-width: 0; }
.export-page:not(.is-compact) .export-message:nth-child(n+5) { content-visibility: auto; contain-intrinsic-size: auto none auto 240px; }
.export-message.role-user { display: flex; justify-content: flex-end; }
.export-message.export-preview-card.role-user { display: block; }
.export-user-bubble { max-width: 85%; padding: 10px 16px; border-radius: 20px; background: var(--dil-surface-3); color: var(--dil-text); }
.export-user-bubble.is-inline-trim { max-width: 100%; display: inline-block; }
.export-message.role-assistant { background: transparent; padding: 0; }
.export-message + .export-message.role-assistant { padding-top: 18px; border-top: 1px solid var(--dil-border); }
.export-message + .export-message.export-preview-card { padding-top: 14px; border-top: 1px solid var(--dil-border); }
.export-message-header { margin-bottom: 8px; }
.export-role-badge { display: inline-block; padding: 2px 9px; border-radius: 999px; font-size: 11.5px; font-weight: 600; background: var(--dil-surface-3); color: var(--dil-muted); }
.export-role-badge.role-assistant { background: var(--dil-primary-bg); color: var(--dil-bg); }
.export-text { margin: 0; white-space: pre-wrap; line-height: 1.7; overflow-wrap: anywhere; }
.export-blockquote { margin: 6px 0; padding: 6px 14px; border-left: 3px solid var(--dil-border-strong); color: var(--dil-muted); font-size: 14px; }
.export-blockquote .dil-text { margin: 0; }
.export-callout { margin: 8px 0; padding: 12px 14px; border-radius: 14px; border: 1px solid var(--dil-border); background: var(--dil-surface); }
.export-callout.is-tip { border-color: var(--dil-success); background: var(--dil-success-bg); }
.export-callout.is-info { border-color: var(--dil-info); background: var(--dil-info-bg); }
.export-callout.is-warning { border-color: var(--dil-warning); background: var(--dil-warning-bg); }
.export-callout-title { font-size: 13.5px; font-weight: 600; color: var(--dil-title); margin-bottom: 4px; }
.export-callout-body .dil-text { margin: 2px 0; font-size: 14px; }
.export-gallery-stack { display: flex; flex-direction: column; gap: 10px; }
.export-empty { min-height: 100vh; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px; padding: 24px; text-align: center; color: var(--dil-muted); font-size: 13.5px; }

/* Preview block-level trim UI (only rendered inside sidepanel sandbox) */
.export-preview-msgbar { display: flex; align-items: center; gap: 6px; margin-bottom: 10px; padding: 4px 6px; border-radius: 10px; background: var(--dil-surface); font-size: 11.5px; }
.export-preview-collapse-btn { border: 0; background: transparent; color: var(--dil-muted); cursor: pointer; padding: 0 4px; font-size: 12px; line-height: 1; }
.export-preview-collapse-btn:hover { color: var(--dil-title); }
.export-preview-msgnum { font-family: ui-monospace, monospace; color: var(--dil-muted); font-size: 11px; }
.export-preview-segstat { margin-left: auto; color: var(--dil-muted); font-size: 11px; }
.export-preview-reset-btn { border: 1px solid var(--dil-border); background: var(--dil-card-bg); color: var(--dil-title); border-radius: 999px; padding: 1px 8px; font-size: 11px; cursor: pointer; }
.export-preview-reset-btn:hover { background: var(--dil-surface-3); }
.export-trim-list, .export-trim-user-wrap { display: flex; flex-direction: column; gap: 8px; }
.export-trim-row { display: flex; align-items: flex-start; gap: 8px; padding: 3px 4px; border-radius: 10px; border: 1px solid transparent; transition: background 0.12s ease, border-color 0.12s ease, opacity 0.12s ease; }
.export-trim-row:hover { background: var(--dil-surface); }
.export-trim-row.is-excluded { border: 1px dashed var(--dil-border); background: var(--dil-surface); }
.export-trim-row.is-excluded .export-trim-inner { opacity: 0.38; filter: grayscale(0.6); }
.export-trim-plain.is-excluded { opacity: 0.35; }
.export-trim-gutter { display: flex; align-items: flex-start; justify-content: center; width: 22px; flex-shrink: 0; padding-top: 3px; cursor: pointer; }
.export-trim-checkbox { width: 15px; height: 15px; margin: 0; cursor: pointer; accent-color: var(--dil-primary-bg); opacity: 0.55; transition: opacity 0.12s ease; }
.export-trim-row:hover .export-trim-checkbox, .export-trim-row.is-excluded .export-trim-checkbox { opacity: 1; }
.export-trim-content { position: relative; min-width: 0; flex: 1; }
.export-trim-inner { min-width: 0; }
.export-trim-excluded-tag { display: inline-block; margin-bottom: 4px; padding: 1px 7px; border-radius: 999px; font-size: 10.5px; font-weight: 600; background: var(--dil-danger-bg); color: var(--dil-danger); }
.export-preview-all-hidden { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 10px 12px; border-radius: 10px; border: 1px dashed var(--dil-border); color: var(--dil-muted); font-size: 12px; }
`;
