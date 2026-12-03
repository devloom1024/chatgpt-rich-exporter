import React, { Component, createContext, useContext, useMemo, useState } from "react";
import type { CSSProperties, ReactElement, ReactNode } from "react";
import type { InteractiveData } from "./contracts";

const SvgContext = createContext(false);
const RadioGroupContext = createContext<{
  name: string;
  value: string;
  onChange?: (value: string) => void;
} | null>(null);

const SVG_TAGS = new Set([
  "svg", "g", "rect", "circle", "ellipse", "line", "path", "polygon", "polyline",
  "defs", "marker", "linearGradient", "radialGradient", "stop", "clipPath", "mask",
  "use", "tspan", "foreignObject", "pattern", "filter", "feGaussianBlur", "feDropShadow"
]);

const GAP_SCALE: Record<string, string> = {
  "0": "0px",
  "0.5": "2px",
  "1": "4px",
  "1.5": "6px",
  "2": "8px",
  "2.5": "10px",
  "3": "12px",
  "4": "16px",
  "5": "20px",
  "6": "24px",
  "8": "32px"
};

const RADIUS_SCALE: Record<string, string> = {
  none: "0px",
  sm: "4px",
  md: "8px",
  lg: "12px",
  xl: "16px",
  "2xl": "20px",
  full: "9999px"
};

const TEXT_COLOR_MAP: Record<string, string> = {
  default: "var(--dil-text, #1f2937)",
  primary: "var(--dil-title, #0f172a)",
  secondary: "var(--dil-muted, #64748b)",
  subtle: "var(--dil-subtle, #94a3b8)",
  muted: "var(--dil-muted, #64748b)",
  success: "var(--dil-success, #15803d)",
  danger: "var(--dil-danger, #dc2626)",
  error: "var(--dil-danger, #dc2626)",
  warning: "var(--dil-warning, #b45309)",
  info: "var(--dil-info, #0369a1)"
};

const BG_COLOR_MAP: Record<string, string> = {
  surface: "var(--dil-surface, #ffffff)",
  "surface-secondary": "var(--dil-surface-2, #f8fafc)",
  "surface-tertiary": "var(--dil-surface-3, #f1f5f9)",
  primary: "var(--dil-primary-bg, #0f172a)",
  secondary: "var(--dil-surface-3, #f1f5f9)",
  success: "var(--dil-success-bg, #dcfce7)",
  danger: "var(--dil-danger-bg, #fee2e2)",
  warning: "var(--dil-warning-bg, #fef3c7)",
  info: "var(--dil-info-bg, #e0f2fe)"
};

const ICON_GLYPHS: Record<string, string> = {
  "arrow-down": "↓",
  "arrow-up": "↑",
  "arrow-left": "←",
  "arrow-right": "→",
  atom: "⚛",
  "circuit-board": "⊞",
  "battery-charging": "🔋",
  battery: "🔋",
  zap: "⚡",
  bolt: "⚡",
  lightbulb: "💡",
  check: "✓",
  "check-circle": "✓",
  x: "✕",
  "x-circle": "✕",
  info: "ℹ",
  "alert-triangle": "⚠",
  warning: "⚠",
  flame: "🔥",
  magnet: "🧲",
  sliders: "🎚",
  play: "▶",
  pause: "⏸",
  refresh: "↻",
  "rotate-ccw": "↺",
  copy: "⧉",
  clipboard: "⧉",
  "clipboard-copy": "⧉",
  "clipboard-check": "✓",
  book: "📘",
  file: "📄",
  link: "🔗",
  sparkles: "✦",
  cpu: "▣"
};

function spaceValue(value: unknown): string | undefined {
  if (value == null) return undefined;
  if (typeof value === "number") return GAP_SCALE[String(value)] || `${value * 4}px`;
  if (typeof value === "string") return GAP_SCALE[value] || value;
  return undefined;
}

function colorValue(value: unknown, map: Record<string, string>): string | undefined {
  if (typeof value !== "string" || !value) return undefined;
  return map[value] || value;
}

function formatLatexReadable(latex: string): string {
  return latex
    .replace(/\\boxed\{([^{}]+)\}/g, "$1")
    .replace(/\\mathrm\{([^{}]+)\}/g, "$1")
    .replace(/\\text\{([^{}]+)\}/g, "$1")
    .replace(/\\frac\{([^{}]+)\}\{([^{}]+)\}/g, "($1) / ($2)")
    .replace(/\\Delta\b/g, "Δ")
    .replace(/\\Omega\b/g, "Ω")
    .replace(/\\mu\b/g, "μ")
    .replace(/\\pi\b/g, "π")
    .replace(/\\times\b/g, "×")
    .replace(/\\cdot\b/g, "·")
    .replace(/\\pm\b/g, "±")
    .replace(/\\approx\b/g, "≈")
    .replace(/\\neq\b/g, "≠")
    .replace(/\\leq\b/g, "≤")
    .replace(/\\geq\b/g, "≥")
    .replace(/\\rightarrow|\\to\b/g, "→")
    .replace(/\\left|\\right/g, "")
    .replace(/\\ /g, " ")
    .replace(/\\,/g, " ")
    .replace(/\\;/g, " ")
    .trim();
}

function DilText({ props, children }: { props: Record<string, unknown>; children: ReactNode }) {
  const inSvg = useContext(SvgContext);
  if (inSvg || "x" in props || "y" in props || "textAnchor" in props || "dominantBaseline" in props) {
    return React.createElement("text", props, children);
  }
  const style: CSSProperties = {};
  if (props.color) style.color = colorValue(props.color, TEXT_COLOR_MAP);
  if (props.weight === "bold" || props.weight === "semibold") style.fontWeight = 600;
  if (props.weight === "medium") style.fontWeight = 500;
  if (props.size === "xs") style.fontSize = "12px";
  else if (props.size === "sm") style.fontSize = "13px";
  else if (props.size === "lg") style.fontSize = "17px";
  else if (props.size === "xl") style.fontSize = "20px";
  if (typeof props.width === "string") {
    style.width = props.width;
    style.flexShrink = 0;
  }
  if (props.flex != null) style.flex = props.flex as CSSProperties["flex"];
  if (typeof props.textAlign === "string") style.textAlign = props.textAlign as CSSProperties["textAlign"];
  if (props.tabularNums) style.fontVariantNumeric = "tabular-nums";
  return <div className="dil-text" style={style}>{children}</div>;
}

function DilSvg({ props, children }: { props: Record<string, unknown>; children: ReactNode }) {
  return (
    <SvgContext.Provider value={true}>
      {React.createElement("svg", { className: "dil-svg", ...props }, children)}
    </SvgContext.Provider>
  );
}

function DilRadioGroup({ props, children }: { props: Record<string, unknown>; children: ReactNode }) {
  const [groupId] = useState(() => `dil-rg-${Math.random().toString(36).slice(2, 9)}`);
  const direction = props.direction === "row" ? "row" : "column";
  const value = props.value == null ? "" : String(props.value);
  const onChange = typeof props.onChange === "function" ? props.onChange as (val: string) => void : undefined;
  return (
    <RadioGroupContext.Provider value={{ name: groupId, value, onChange }}>
      <div className="dil-radio-group" role="radiogroup" style={{ flexDirection: direction, gap: spaceValue(props.gap) || "6px" }}>
        {children}
      </div>
    </RadioGroupContext.Provider>
  );
}

function DilRadio({ props, children }: { props: Record<string, unknown>; children: ReactNode }) {
  const group = useContext(RadioGroupContext);
  const val = props.value == null ? "" : String(props.value);
  const checked = group ? group.value === val : Boolean(props.checked);
  return (
    <label className={`dil-radio${checked ? " is-checked" : ""}`}>
      <input
        type="radio"
        name={group?.name}
        value={val}
        checked={checked}
        onChange={() => {
          group?.onChange?.(val);
          if (typeof props.onChange === "function") (props.onChange as (v: string) => void)(val);
        }}
      />
      <span>{children}</span>
    </label>
  );
}

function normalizeOptions(raw: unknown): Array<{ value: string; label: string }> {
  if (!Array.isArray(raw)) return [];
  return raw.map((item) => {
    if (typeof item === "string" || typeof item === "number") return { value: String(item), label: String(item) };
    if (item && typeof item === "object") {
      const obj = item as Record<string, unknown>;
      const value = obj.value != null ? String(obj.value) : obj.id != null ? String(obj.id) : String(obj.label ?? "");
      const label = obj.label != null ? String(obj.label) : value;
      return { value, label };
    }
    return { value: "", label: "" };
  }).filter((item) => item.label || item.value);
}

function renderDilPrimitive(type: string, rawProps: Record<string, unknown> | null, children: ReactNode): ReactElement {
  const props = rawProps || {};
  const key = props.key as React.Key | undefined;

  if (type === "svg") return <DilSvg key={key} props={omitKey(props)}>{children}</DilSvg>;
  if (type === "text") return <DilText key={key} props={omitKey(props)}>{children}</DilText>;
  if (SVG_TAGS.has(type)) return React.createElement(type, props, children);

  switch (type) {
    case "card": {
      const style: CSSProperties = {
        gap: spaceValue(props.gap) || "10px",
        padding: spaceValue(props.padding) || "14px",
        background: colorValue(props.background, BG_COLOR_MAP) || "var(--dil-surface, #ffffff)",
        borderRadius: RADIUS_SCALE[String(props.radius || "xl")] || "14px"
      };
      return <section key={key} className="dil-card" style={style}>{children}</section>;
    }
    case "box": {
      const size = typeof props.size === "string" ? props.size : undefined;
      const style: CSSProperties = {
        display: "flex",
        flexDirection: props.direction === "row" ? "row" : "column",
        gap: spaceValue(props.gap),
        padding: spaceValue(props.padding),
        background: colorValue(props.background, BG_COLOR_MAP),
        borderRadius: props.radius ? (RADIUS_SCALE[String(props.radius)] || String(props.radius)) : undefined,
        border: props.border ? "1px solid var(--dil-border, #e2e8f0)" : undefined,
        overflow: props.clip ? "hidden" : undefined,
        flex: props.flex != null ? (props.flex as CSSProperties["flex"]) : undefined,
        minWidth: props.flex != null ? 0 : undefined,
        width: typeof props.width === "string" ? props.width : size,
        height: typeof props.height === "string" ? props.height : size,
        alignItems: size ? "center" : mapAlign(props.align),
        justifyContent: size ? "center" : mapJustify(props.justify),
        flexShrink: size || props.width ? 0 : undefined
      };
      return <div key={key} className="dil-box" style={style}>{children}</div>;
    }
    case "row": {
      const style: CSSProperties = {
        display: "flex",
        flexDirection: "row",
        flexWrap: props.wrap === false ? "nowrap" : "wrap",
        alignItems: mapAlign(props.align) || "center",
        justifyContent: mapJustify(props.justify),
        gap: spaceValue(props.gap) || "8px"
      };
      return <div key={key} className="dil-row" style={style}>{children}</div>;
    }
    case "grid": {
      const cols = typeof props.columns === "number" && props.columns > 0 ? props.columns : 2;
      const style: CSSProperties = {
        display: "grid",
        gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
        gap: spaceValue(props.gap) || "12px"
      };
      return <div key={key} className="dil-grid" style={style}>{children}</div>;
    }
    case "grid-item":
      return <div key={key} className="dil-grid-item">{children}</div>;
    case "spacer":
      return <div key={key} className="dil-spacer" style={{ flex: 1 }} />;
    case "divider":
      return <hr key={key} className="dil-divider" />;
    case "title": {
      const size = String(props.size || "md");
      const Tag = size === "2xl" || size === "xl" ? "h2" : size === "lg" ? "h3" : "h4";
      const style: CSSProperties = {
        color: colorValue(props.color, TEXT_COLOR_MAP),
        textAlign: typeof props.textAlign === "string" ? (props.textAlign as CSSProperties["textAlign"]) : undefined,
        fontVariantNumeric: props.tabularNums ? "tabular-nums" : undefined
      };
      return React.createElement(Tag, { key, className: `dil-title dil-title-${size}`, style }, children);
    }
    case "caption": {
      const style: CSSProperties = {
        color: colorValue(props.color, TEXT_COLOR_MAP) || "var(--dil-muted, #64748b)",
        textAlign: typeof props.textAlign === "string" ? (props.textAlign as CSSProperties["textAlign"]) : undefined
      };
      return <div key={key} className="dil-caption" style={style}>{children}</div>;
    }
    case "label":
      return <span key={key} className="dil-label">{children}</span>;
    case "bold":
      return <strong key={key}>{children}</strong>;
    case "italic":
      return <em key={key}>{children}</em>;
    case "code":
      return <code key={key} className="dil-inline-code">{children}</code>;
    case "code-block":
      return <pre key={key} className="dil-code-block"><code>{children}</code></pre>;
    case "list": {
      const ordered = props.marker === "number" || props.marker === "decimal" || props.ordered === true;
      return ordered
        ? <ol key={key} className="dil-list">{children}</ol>
        : <ul key={key} className="dil-list">{children}</ul>;
    }
    case "list-item":
      return <li key={key} className="dil-list-item">{children}</li>;
    case "table":
      return <div key={key} className="dil-table-wrap"><table className="dil-table"><tbody>{children}</tbody></table></div>;
    case "table-row":
      return <tr key={key}>{children}</tr>;
    case "table-cell":
      return props.header ? <th key={key}>{children}</th> : <td key={key}>{children}</td>;
    case "button": {
      const variant = String(props.variant || "solid");
      const color = String(props.color || "primary");
      const size = String(props.size || "md");
      const onClick = typeof props.onClick === "function" ? props.onClick as () => void : undefined;
      return (
        <button
          key={key}
          type="button"
          disabled={Boolean(props.disabled)}
          className={`dil-button dil-btn-${variant} dil-btn-${color} dil-btn-${size}${props.block ? " is-block" : ""}`}
          onClick={onClick}
        >
          {children}
        </button>
      );
    }
    case "slider": {
      const min = Number(props.min ?? 0);
      const max = Number(props.max ?? 100);
      const step = Number(props.step ?? 1);
      const value = Number(props.value ?? min);
      const onChange = typeof props.onChange === "function" ? props.onChange as (v: number) => void : undefined;
      const marks = Array.isArray(props.marks)
        ? props.marks.filter((m): m is { value: number; label?: string } => Boolean(m && typeof m === "object" && "value" in m))
        : [];
      return (
        <div key={key} className="dil-slider-wrap">
          <input
            type="range"
            className="dil-slider"
            min={min}
            max={max}
            step={step}
            value={Number.isFinite(value) ? value : min}
            onChange={(event) => onChange?.(Number(event.target.value))}
          />
          {marks.length > 0 && (
            <div className="dil-slider-marks">
              {marks.map((mark, index) => <span key={index}>{mark.label ?? String(mark.value)}</span>)}
            </div>
          )}
        </div>
      );
    }
    case "checkbox": {
      const checked = Boolean(props.checked);
      const onChange = typeof props.onChange === "function" ? props.onChange as (v: boolean) => void : undefined;
      return (
        <label key={key} className={`dil-checkbox${checked ? " is-checked" : ""}${props.lineThrough ? " is-struck" : ""}`}>
          <input
            type="checkbox"
            className="dil-checkbox-input"
            checked={checked}
            onChange={(event) => onChange?.(event.target.checked)}
          />
          <span className="dil-checkbox-circle" aria-hidden="true">{checked ? "✓" : ""}</span>
          {children != null && <span className="dil-checkbox-label">{children}</span>}
        </label>
      );
    }
    case "radio-group":
      return <DilRadioGroup key={key} props={omitKey(props)}>{children}</DilRadioGroup>;
    case "radio":
      return <DilRadio key={key} props={omitKey(props)}>{children}</DilRadio>;
    case "segmented-control": {
      const options = normalizeOptions(props.options);
      const value = props.value == null ? "" : String(props.value);
      const onChange = typeof props.onChange === "function" ? props.onChange as (v: string) => void : undefined;
      return (
        <div key={key} className="dil-segmented" role="group">
          {options.map((opt) => (
            <button
              key={opt.value}
              type="button"
              className={`dil-seg-btn${opt.value === value ? " is-active" : ""}`}
              onClick={() => onChange?.(opt.value)}
            >
              {opt.label}
            </button>
          ))}
        </div>
      );
    }
    case "select": {
      const options = normalizeOptions(props.options);
      const value = props.value == null ? "" : String(props.value);
      const onChange = typeof props.onChange === "function" ? props.onChange as (v: string) => void : undefined;
      return (
        <select
          key={key}
          className="dil-select"
          value={value}
          onChange={(event) => onChange?.(event.target.value)}
        >
          {options.map((opt) => <option key={opt.value} value={opt.value}>{opt.label}</option>)}
        </select>
      );
    }
    case "input": {
      const inputType = String(props.inputType || props.type || "text");
      const value = props.value == null ? "" : String(props.value);
      const onChange = typeof props.onChange === "function" ? props.onChange as (v: string) => void : undefined;
      return (
        <input
          key={key}
          type={inputType}
          className="dil-input"
          placeholder={typeof props.placeholder === "string" ? props.placeholder : undefined}
          value={value}
          onChange={(event) => onChange?.(event.target.value)}
        />
      );
    }
    case "math": {
      const raw = typeof props.value === "string" ? props.value : (typeof children === "string" ? children : "");
      const readable = formatLatexReadable(raw);
      return props.block
        ? <div key={key} className="dil-math dil-math-block" title={raw}><code>{readable || raw}</code></div>
        : <code key={key} className="dil-math dil-math-inline" title={raw}>{readable || raw}</code>;
    }
    case "icon": {
      const name = String(props.name || "");
      const glyph = ICON_GLYPHS[name] || "•";
      const size = props.size === "2xl" ? "20px" : props.size === "xl" ? "18px" : props.size === "lg" ? "16px" : "14px";
      return (
        <span
          key={key}
          className="dil-icon"
          aria-hidden="true"
          style={{ fontSize: size, color: colorValue(props.color, TEXT_COLOR_MAP) }}
        >
          {glyph}
        </span>
      );
    }
    default:
      return <div key={key} className="dil-unknown-tag" data-dil-tag={type}>{children}</div>;
  }
}

function createHostComponents(appData?: Record<string, unknown>) {
  const opGenui = appData?.opGenui && typeof appData.opGenui === "object"
    ? appData.opGenui as Record<string, unknown>
    : undefined;
  const results = opGenui?.componentResults && typeof opGenui.componentResults === "object"
    ? opGenui.componentResults as Record<string, Record<string, unknown>>
    : {};

  const resolveState = (props: Record<string, unknown>) => {
    const id = typeof props.__resolutionId === "string" ? props.__resolutionId : "";
    const entry = id ? results[id] : undefined;
    return entry?.state && typeof entry.state === "object" ? entry.state as Record<string, unknown> : undefined;
  };

  const Link = (props: Record<string, unknown>) => {
    const state = resolveState(props);
    const url = String(state?.url || props.url || "");
    const title = String(state?.title || props.title || url || "链接");
    const isHttp = /^https?:/i.test(url);
    return isHttp
      ? <a className="dil-link-pill" href={url} target="_blank" rel="noopener noreferrer">🔗 {title}</a>
      : <span className="dil-link-pill is-static" title={url}>📎 {title}</span>;
  };

  const FileCite = (props: Record<string, unknown>) => {
    const state = resolveState(props);
    const payload = state?.file_action_payload && typeof state.file_action_payload === "object"
      ? state.file_action_payload as Record<string, unknown>
      : undefined;
    const fileName = String(state?.file_name || payload?.file_name || props.ref_id || "参考文件");
    const pageStart = payload?.page_range_start;
    const pageEnd = payload?.page_range_end;
    const pageLabel = pageStart != null ? (pageEnd != null && pageEnd !== pageStart ? ` P.${pageStart}-${pageEnd}` : ` P.${pageStart}`) : "";
    const snippet = typeof payload?.snippet === "string" ? payload.snippet : "";
    return <span className="dil-file-cite" title={snippet || fileName}>📄 {fileName}{pageLabel}</span>;
  };

  const isSafeImageSrc = (src: string): boolean => {
    const trimmed = src.trim();
    if (!trimmed) return false;
    if (/^https?:\/\//i.test(trimmed)) return true;
    if (/^(?:\.\/)?assets\/[a-zA-Z0-9/_.-]+$/.test(trimmed) && !trimmed.includes("..")) return true;
    if (/^(?:blob:|data:image\/)/i.test(trimmed)) return true;
    return false;
  };

  const extractImages = (state?: Record<string, unknown>) => {
    const raw = Array.isArray(state?.images) ? state.images : [];
    return raw
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
      .map((item) => ({
        src: String(item.content_url || item.original_content_url || item.thumbnail_url || ""),
        title: String(item.title || item.image_search_query || ""),
        sourceUrl: String(item.url || "")
      }))
      .filter((item) => isSafeImageSrc(item.src));
  };

  const parseAspectRatio = (raw: unknown): string | undefined => {
    if (typeof raw !== "string") return undefined;
    const match = /^\s*(\d+(?:\.\d+)?)\s*[:/]\s*(\d+(?:\.\d+)?)\s*$/.exec(raw);
    return match ? `${match[1]} / ${match[2]}` : undefined;
  };

  const ImageLightbox = ({
    images,
    activeIndex,
    onClose,
    onSelect
  }: {
    images: Array<{ src: string; title: string; sourceUrl: string }>;
    activeIndex: number;
    onClose: () => void;
    onSelect: (index: number) => void;
  }) => {
    const current = images[activeIndex];
    if (!current) return null;
    const hasHttpSource = /^https?:/i.test(current.sourceUrl);
    return (
      <div className="dil-lightbox" role="dialog" aria-modal="true" onClick={onClose}>
        <div className="dil-lightbox-panel" onClick={(event) => event.stopPropagation()}>
          <div className="dil-lightbox-header">
            <span className="dil-lightbox-counter">
              {images.length > 1 ? `${activeIndex + 1} / ${images.length}` : "图片预览"}
            </span>
            <button type="button" className="dil-lightbox-close" onClick={onClose} aria-label="关闭">✕</button>
          </div>
          <div className="dil-lightbox-body">
            <img src={current.src} alt={current.title} referrerPolicy="no-referrer" />
          </div>
          {(current.title || hasHttpSource) && (
            <div className="dil-lightbox-footer">
              {current.title && <span className="dil-lightbox-title">{current.title}</span>}
              {hasHttpSource && (
                <a className="dil-lightbox-source" href={current.sourceUrl} target="_blank" rel="noopener noreferrer">
                  查看来源 ↗
                </a>
              )}
            </div>
          )}
          {images.length > 1 && (
            <div className="dil-lightbox-thumbs">
              {images.map((img, idx) => (
                <button
                  key={idx}
                  type="button"
                  className={`dil-lightbox-thumb${idx === activeIndex ? " is-active" : ""}`}
                  onClick={() => onSelect(idx)}
                >
                  <img src={img.src} alt={img.title} referrerPolicy="no-referrer" />
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  };

  const AsyncImage = (props: Record<string, unknown>) => {
    const [open, setOpen] = useState(false);
    const state = resolveState(props);
    const images = extractImages(state);
    const first = images[0];
    const ratio = parseAspectRatio(props.aspectRatio || state?.frame_aspect_ratio) || "4 / 3";
    if (!first) {
      return <div className="dil-image-fallback" style={{ aspectRatio: ratio }}>🖼 {String(props.query || "图片")}</div>;
    }
    return (
      <>
        <button
          type="button"
          className="dil-async-image"
          style={{ aspectRatio: ratio }}
          title={first.title || String(props.query || "")}
          onClick={() => setOpen(true)}
        >
          <img src={first.src} alt={first.title || String(props.query || "")} loading="lazy" referrerPolicy="no-referrer" />
        </button>
        {open && <ImageLightbox images={[first]} activeIndex={0} onClose={() => setOpen(false)} onSelect={() => undefined} />}
      </>
    );
  };

  const AsyncImageGroup = (props: Record<string, unknown>) => {
    const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
    const state = resolveState(props);
    const images = extractImages(state);
    if (!images.length) return <div className="dil-image-fallback">🖼 图集</div>;

    const layout = String(state?.layout || props.layout || "bento");
    if (images.length === 1) {
      return (
        <>
          <button
            type="button"
            className="dil-async-image"
            style={{ aspectRatio: "16 / 10" }}
            title={images[0].title}
            onClick={() => setLightboxIndex(0)}
          >
            <img src={images[0].src} alt={images[0].title} loading="lazy" referrerPolicy="no-referrer" />
          </button>
          {lightboxIndex !== null && (
            <ImageLightbox images={images} activeIndex={lightboxIndex} onClose={() => setLightboxIndex(null)} onSelect={setLightboxIndex} />
          )}
        </>
      );
    }

    if (images.length === 2 || layout !== "bento") {
      return (
        <>
          <div className="dil-image-pair">
            {images.slice(0, 4).map((img, index) => (
              <button
                key={index}
                type="button"
                className="dil-bento-tile"
                title={img.title}
                onClick={() => setLightboxIndex(index)}
              >
                <img src={img.src} alt={img.title} loading="lazy" referrerPolicy="no-referrer" />
                {index === 3 && images.length > 4 && (
                  <span className="dil-bento-count">+{images.length - 4}</span>
                )}
              </button>
            ))}
          </div>
          {lightboxIndex !== null && (
            <ImageLightbox images={images} activeIndex={lightboxIndex} onClose={() => setLightboxIndex(null)} onSelect={setLightboxIndex} />
          )}
        </>
      );
    }

    // ChatGPT Bento layout: 1 large hero tile (left 2/3) + 2 stacked tiles (right 1/3) + count badge
    return (
      <>
        <div className="dil-bento-grid">
          <button
            type="button"
            className="dil-bento-tile dil-bento-hero"
            title={images[0].title}
            onClick={() => setLightboxIndex(0)}
          >
            <img src={images[0].src} alt={images[0].title} loading="lazy" referrerPolicy="no-referrer" />
          </button>
          <button
            type="button"
            className="dil-bento-tile"
            title={images[1].title}
            onClick={() => setLightboxIndex(1)}
          >
            <img src={images[1].src} alt={images[1].title} loading="lazy" referrerPolicy="no-referrer" />
          </button>
          <button
            type="button"
            className="dil-bento-tile"
            title={images[2].title}
            onClick={() => setLightboxIndex(2)}
          >
            <img src={images[2].src} alt={images[2].title} loading="lazy" referrerPolicy="no-referrer" />
            {images.length > 3 && (
              <span className="dil-bento-count" aria-label={`共 ${images.length} 张图片`}>
                🖼 {images.length}
              </span>
            )}
          </button>
        </div>
        {lightboxIndex !== null && (
          <ImageLightbox images={images} activeIndex={lightboxIndex} onClose={() => setLightboxIndex(null)} onSelect={setLightboxIndex} />
        )}
      </>
    );
  };

  return { Link, FileCite, AsyncImage, AsyncImageGroup };
}

function compileDilRoot(interactive: InteractiveData): React.ComponentType | null {
  if (!interactive.code) return null;
  const constants = interactive.constants || {};
  const appData = interactive.appData || {};
  const hostComponents = createHostComponents(appData);

  const renderedRef: { current: ReactNode } = { current: null };

  const DIL = {
    render(element: ReactNode) {
      renderedRef.current = element;
    },
    useState<T>(initial: T | (() => T), _options?: unknown) {
      return React.useState(initial);
    },
    useMemo: React.useMemo,
    useEffect: React.useEffect,
    useCallback: React.useCallback,
    useRef: React.useRef,
    useConstants() {
      return constants;
    },
    useAppData<T = unknown>(selector?: (data: Record<string, unknown>) => T) {
      return typeof selector === "function" ? selector(appData) : appData;
    }
  };

  const createDilElement = (type: unknown, props: Record<string, unknown> | null, ...children: ReactNode[]): ReactElement => {
    const keyedChildren = children.length <= 1
      ? children[0]
      : React.createElement(React.Fragment, null, ...children);
    if (typeof type === "string") {
      return renderDilPrimitive(type, props, keyedChildren);
    }
    return React.createElement(type as React.ElementType, props, ...children);
  };

  const __dil = {
    Fragment: React.Fragment,
    jsx: createDilElement,
    jsxs: createDilElement
  };

  const GenUI = {
    openUrl(url: unknown) {
      if (typeof url === "string" && /^https?:/i.test(url) && typeof window !== "undefined") {
        window.open(url, "_blank", "noopener,noreferrer");
      }
    }
  };

  const extraNames = (interactive.requiredComponents || []).filter(
    (name) => /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(name) && !(name in hostComponents)
  );
  const extraFallback = (name: string) => (props: Record<string, unknown>) => (
    <span className="dil-link-pill is-static">{String(props.title || name)}</span>
  );

  const paramNames = [
    "DIL", "__dil", "GenUI",
    "Link", "FileCite", "AsyncImage", "AsyncImageGroup",
    ...extraNames,
    "window", "document", "fetch", "XMLHttpRequest", "localStorage", "sessionStorage"
  ];
  const paramValues = [
    DIL, __dil, GenUI,
    hostComponents.Link, hostComponents.FileCite, hostComponents.AsyncImage, hostComponents.AsyncImageGroup,
    ...extraNames.map(extraFallback),
    undefined, undefined, undefined, undefined, undefined, undefined
  ];

  const runner = new Function(...paramNames, interactive.code);
  runner(...paramValues);

  const renderedElement = renderedRef.current;
  if (React.isValidElement(renderedElement) && typeof renderedElement.type === "function") {
    return renderedElement.type as React.ComponentType;
  }
  if (renderedElement != null) {
    const staticEl = renderedElement;
    return function StaticDilRoot() { return <>{staticEl}</>; };
  }
  return null;
}

class DilErrorBoundary extends Component<
  { fallback: ReactNode; children: ReactNode },
  { hasError: boolean }
> {
  constructor(props: { fallback: ReactNode; children: ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  render() {
    if (this.state.hasError) return this.props.fallback;
    return this.props.children;
  }
}

export function DilRenderer({
  interactive,
  fallbackMarkdown,
  className
}: {
  interactive?: InteractiveData;
  fallbackMarkdown?: string;
  className?: string;
}) {
  const compiled = useMemo(() => {
    if (!interactive?.code) return { component: null as React.ComponentType | null, failed: false };
    try {
      return { component: compileDilRoot(interactive), failed: false };
    } catch {
      return { component: null as React.ComponentType | null, failed: true };
    }
  }, [interactive]);

  const fallbackText = fallbackMarkdown || interactive?.fallbackMarkdown || "";
  const fallbackView = (
    <div className="dil-fallback">
      <pre className="dil-fallback-md">{fallbackText || "（暂无可展示内容）"}</pre>
    </div>
  );

  const RootComponent = compiled.component;
  const canInteractive = Boolean(RootComponent && !compiled.failed);

  return (
    <div className={`dil-root${className ? ` ${className}` : ""}`}>
      {canInteractive && RootComponent ? (
        <DilErrorBoundary fallback={fallbackView}>
          <div className="dil-stage">
            <RootComponent />
          </div>
        </DilErrorBoundary>
      ) : fallbackView}
    </div>
  );
}

function omitKey(props: Record<string, unknown>): Record<string, unknown> {
  const { key: _key, ...rest } = props;
  return rest;
}

function mapAlign(value: unknown): CSSProperties["alignItems"] {
  if (value === "start") return "flex-start";
  if (value === "end") return "flex-end";
  if (value === "center") return "center";
  if (value === "stretch") return "stretch";
  return undefined;
}

function mapJustify(value: unknown): CSSProperties["justifyContent"] {
  if (value === "start") return "flex-start";
  if (value === "end") return "flex-end";
  if (value === "center") return "center";
  if (value === "between") return "space-between";
  return undefined;
}

export const DIL_RUNTIME_CSS = `
:root {
  color-scheme: light dark;
  --dil-bg: #fcfcfc;
  --dil-surface: #ffffff;
  --dil-surface-2: #f5f5f5;
  --dil-surface-3: #f0f0f0;
  --dil-hover: #e6e6e6;
  --dil-text: #0d0d0d;
  --dil-title: #0d0d0d;
  --dil-muted: #5d5d5d;
  --dil-subtle: #8f8f8f;
  --dil-border: rgba(0, 0, 0, 0.08);
  --dil-border-strong: rgba(0, 0, 0, 0.16);
  --dil-primary-bg: #0d0d0d;
  --dil-primary-fg: #ffffff;
  --dil-accent: #0d0d0d;
  --dil-accent-bg: rgba(0, 0, 0, 0.06);
  --dil-accent-border: rgba(0, 0, 0, 0.24);
  --dil-accent-fg: #0d0d0d;
  --dil-success: #15803d;
  --dil-success-bg: rgba(21, 128, 61, 0.10);
  --dil-danger: #dc2626;
  --dil-danger-bg: rgba(220, 38, 38, 0.10);
  --dil-warning: #b45309;
  --dil-warning-bg: rgba(180, 83, 9, 0.10);
  --dil-info: #0369a1;
  --dil-info-bg: rgba(3, 105, 161, 0.10);
}
@media (prefers-color-scheme: dark) {
  :root {
    --dil-bg: #0e0e0e;
    --dil-surface: #181818;
    --dil-surface-2: #161616;
    --dil-surface-3: #212121;
    --dil-hover: #2c2c2c;
    --dil-text: #ededed;
    --dil-title: #f5f5f5;
    --dil-muted: #a3a3a3;
    --dil-subtle: #7a7a7a;
    --dil-border: rgba(255, 255, 255, 0.10);
    --dil-border-strong: rgba(255, 255, 255, 0.16);
    --dil-primary-bg: #ffffff;
    --dil-primary-fg: #0d0d0d;
    --dil-accent: #ededed;
    --dil-accent-bg: rgba(255, 255, 255, 0.09);
    --dil-accent-border: rgba(255, 255, 255, 0.26);
    --dil-accent-fg: #f5f5f5;
    --dil-success: #4ade80;
    --dil-success-bg: rgba(74, 222, 128, 0.14);
    --dil-danger: #f87171;
    --dil-danger-bg: rgba(248, 113, 113, 0.14);
    --dil-warning: #fbbf24;
    --dil-warning-bg: rgba(251, 191, 36, 0.14);
    --dil-info: #38bdf8;
    --dil-info-bg: rgba(56, 189, 248, 0.14);
  }
}
.dil-root { color: var(--dil-text); font: 15px/1.72 -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif; max-width: 100%; }
.dil-toolbar { display: flex; justify-content: flex-end; margin: -4px 0 8px; }
.dil-toolbar-toggle { border: 1px solid var(--dil-border); background: transparent; color: var(--dil-muted); border-radius: 9999px; padding: 2px 10px; font-size: 11.5px; cursor: pointer; transition: background 0.15s, color 0.15s; }
.dil-toolbar-toggle:hover { background: var(--dil-surface-3); color: var(--dil-text); }
.dil-stage { display: flex; flex-direction: column; gap: 14px; min-width: 0; }
.dil-card { display: flex; flex-direction: column; border: 1px solid var(--dil-border); border-radius: 18px; background: var(--dil-surface); min-width: 0; overflow: hidden; }
.dil-box { min-width: 0; }
.dil-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; min-width: 0; }
.dil-grid { display: grid; gap: 10px; min-width: 0; max-width: 100%; }
.dil-grid-item { min-width: 0; display: flex; flex-direction: column; gap: 6px; }
.dil-divider { border: 0; border-top: 1px solid var(--dil-border); margin: 6px 0; }
.dil-title { margin: 10px 0 4px; color: var(--dil-title); line-height: 1.38; font-weight: 600; }
.dil-title-2xl { font-size: 22px; }
.dil-title-xl { font-size: 19px; }
.dil-title-lg { font-size: 16.5px; }
.dil-title-md { font-size: 15px; }
.dil-title-sm { font-size: 14px; }
.dil-text { margin: 2px 0; overflow-wrap: anywhere; }
.dil-caption { font-size: 12.5px; color: var(--dil-muted); line-height: 1.5; }
.dil-label { font-size: 13.5px; font-weight: 500; color: var(--dil-muted); }
.dil-inline-code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 0.9em; background: var(--dil-surface-3); padding: 1px 6px; border-radius: 6px; }
.dil-code-block { overflow: auto; padding: 12px 14px; border-radius: 12px; background: var(--dil-surface-2); border: 1px solid var(--dil-border); font-family: ui-monospace, monospace; font-size: 13px; }
.dil-list { margin: 4px 0; padding-left: 20px; display: flex; flex-direction: column; gap: 6px; }
.dil-list-item { margin: 0; }
.dil-table-wrap { overflow-x: auto; max-width: 100%; }
.dil-table { width: 100%; border-collapse: collapse; font-size: 13.5px; }
.dil-table th, .dil-table td { border-bottom: 1px solid var(--dil-border); padding: 9px 10px; text-align: left; vertical-align: middle; }
.dil-table th { font-weight: 500; font-size: 12.5px; color: var(--dil-muted); border-bottom-color: var(--dil-border); }
.dil-svg { display: block; max-width: 100%; height: auto; color: var(--dil-text); }
.dil-button { display: inline-flex; align-items: center; justify-content: center; gap: 6px; padding: 7px 14px; border-radius: 9999px; font-size: 13px; font-weight: 500; cursor: pointer; transition: background 0.15s, border-color 0.15s, opacity 0.15s; border: 1px solid var(--dil-primary-bg); background: var(--dil-primary-bg); color: var(--dil-primary-fg); max-width: 100%; }
.dil-button:hover { opacity: 0.88; }
.dil-button:disabled { opacity: 0.4; cursor: not-allowed; }
.dil-button.is-block { width: 100%; }
.dil-btn-sm { padding: 5px 10px; font-size: 12.5px; }
.dil-btn-outline { background: transparent; color: var(--dil-text); border-color: var(--dil-border-strong); }
.dil-btn-outline:hover { background: var(--dil-surface-3); opacity: 1; }
.dil-btn-ghost { background: transparent; color: var(--dil-muted); border-color: transparent; }
.dil-btn-ghost:hover { background: var(--dil-surface-3); color: var(--dil-text); opacity: 1; }
.dil-slider-wrap { display: flex; flex-direction: column; gap: 4px; width: 100%; }
.dil-slider { width: 100%; accent-color: var(--dil-primary-bg); cursor: pointer; }
.dil-slider-marks { display: flex; justify-content: space-between; font-size: 11.5px; color: var(--dil-muted); }
.dil-checkbox { display: inline-flex; align-items: center; gap: 8px; cursor: pointer; font-size: 14px; position: relative; }
.dil-checkbox-input { position: absolute; opacity: 0; width: 18px; height: 18px; margin: 0; cursor: pointer; }
.dil-checkbox-circle { display: inline-flex; align-items: center; justify-content: center; width: 18px; height: 18px; flex-shrink: 0; border-radius: 9999px; border: 1.5px solid var(--dil-border-strong); background: transparent; color: var(--dil-primary-fg); font-size: 11px; font-weight: 700; transition: background 0.15s, border-color 0.15s; }
.dil-checkbox:hover .dil-checkbox-circle { border-color: var(--dil-muted); }
.dil-checkbox.is-checked .dil-checkbox-circle { background: var(--dil-primary-bg); border-color: var(--dil-primary-bg); }
.dil-checkbox.is-struck .dil-checkbox-label { text-decoration: line-through; color: var(--dil-muted); }
.dil-radio-group { display: flex; flex-direction: column; gap: 6px; }
.dil-radio { display: flex; align-items: center; gap: 8px; padding: 8px 12px; border-radius: 12px; border: 1px solid var(--dil-border); cursor: pointer; font-size: 13.5px; background: transparent; color: var(--dil-text); transition: background 0.15s, border-color 0.15s; }
.dil-radio:hover { background: var(--dil-surface-3); }
.dil-radio.is-checked { border-color: var(--dil-accent-border); background: var(--dil-accent-bg); }
.dil-segmented { display: inline-flex; flex-wrap: wrap; gap: 3px; padding: 3px; border-radius: 9999px; background: var(--dil-surface-3); border: 1px solid var(--dil-border); }
.dil-seg-btn { border: 0; background: transparent; color: var(--dil-muted); padding: 5px 12px; border-radius: 9999px; font-size: 13px; cursor: pointer; font-weight: 500; transition: background 0.15s, color 0.15s; }
.dil-seg-btn.is-active { background: var(--dil-primary-bg); color: var(--dil-primary-fg); }
.dil-select, .dil-input { width: 100%; padding: 7px 14px; border-radius: 9999px; border: 1px solid var(--dil-border-strong); background: transparent; color: var(--dil-title); font-size: 13.5px; max-width: 100%; outline: none; transition: border-color 0.15s, background 0.15s; }
.dil-select:focus, .dil-input:focus { border-color: var(--dil-muted); background: var(--dil-surface-3); }
.dil-input::placeholder { color: var(--dil-subtle); }
.dil-math-block { margin: 8px 0; padding: 10px 14px; border-radius: 12px; background: var(--dil-surface-3); border: 1px solid var(--dil-border); text-align: center; overflow-x: auto; }
.dil-math-block code { font-family: ui-serif, Georgia, Cambria, serif; font-size: 16px; color: var(--dil-title); }
.dil-math-inline { font-family: ui-serif, Georgia, Cambria, serif; background: var(--dil-surface-3); padding: 1px 5px; border-radius: 5px; }
.dil-link-pill { display: inline-flex; align-items: center; gap: 4px; padding: 2px 9px; border-radius: 9999px; font-size: 12px; background: var(--dil-surface-3); color: var(--dil-text); text-decoration: none; border: 1px solid var(--dil-border); margin: 2px 4px 2px 0; }
.dil-link-pill:hover { background: var(--dil-hover); }
.dil-link-pill.is-static { color: var(--dil-muted); }
.dil-file-cite { display: inline-flex; align-items: center; gap: 3px; padding: 1px 8px; border-radius: 9999px; font-size: 11.5px; background: var(--dil-surface-3); color: var(--dil-muted); border: 1px solid var(--dil-border); margin: 0 3px; vertical-align: baseline; }
.dil-async-image { display: block; width: 100%; margin: 0; padding: 0; border: 0; border-radius: 14px; overflow: hidden; background: var(--dil-surface-3); cursor: zoom-in; }
.dil-async-image img { display: block; width: 100%; height: 100%; object-fit: cover; transition: transform 0.2s ease; }
.dil-async-image:hover img { transform: scale(1.02); }
.dil-bento-grid { display: grid; grid-template-columns: 2fr 1fr; grid-template-rows: 1fr 1fr; gap: 4px; width: 100%; aspect-ratio: 16 / 10; border-radius: 16px; overflow: hidden; background: var(--dil-surface-3); }
.dil-image-pair { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 4px; width: 100%; border-radius: 16px; overflow: hidden; background: var(--dil-surface-3); }
.dil-image-pair .dil-bento-tile { aspect-ratio: 4 / 3; }
.dil-bento-tile { position: relative; display: block; width: 100%; height: 100%; padding: 0; border: 0; background: var(--dil-surface-3); overflow: hidden; cursor: zoom-in; }
.dil-bento-hero { grid-row: 1 / span 2; }
.dil-bento-tile img { display: block; width: 100%; height: 100%; object-fit: cover; transition: transform 0.2s ease; }
.dil-bento-tile:hover img { transform: scale(1.02); }
.dil-bento-count { position: absolute; right: 8px; bottom: 8px; display: inline-flex; align-items: center; gap: 4px; padding: 3px 9px; border-radius: 9999px; background: rgba(0, 0, 0, 0.72); color: #ffffff; font-size: 12px; font-weight: 500; backdrop-filter: blur(4px); }
.dil-image-fallback { display: flex; align-items: center; justify-content: center; padding: 16px; border-radius: 14px; background: var(--dil-surface-3); border: 1px dashed var(--dil-border-strong); color: var(--dil-muted); font-size: 13px; text-align: center; }
.dil-lightbox { position: fixed; inset: 0; z-index: 9999; background: rgba(0, 0, 0, 0.82); display: flex; align-items: center; justify-content: center; padding: 16px; }
.dil-lightbox-panel { max-width: 780px; width: 100%; max-height: 90vh; display: flex; flex-direction: column; gap: 10px; background: var(--dil-surface); border: 1px solid var(--dil-border-strong); border-radius: 16px; padding: 12px; overflow: hidden; }
.dil-lightbox-header { display: flex; align-items: center; justify-content: space-between; font-size: 12.5px; color: var(--dil-muted); }
.dil-lightbox-close { border: 0; background: var(--dil-surface-3); color: var(--dil-text); width: 28px; height: 28px; border-radius: 9999px; cursor: pointer; }
.dil-lightbox-body { flex: 1; min-height: 0; display: flex; align-items: center; justify-content: center; overflow: hidden; background: var(--dil-surface-2); border-radius: 10px; }
.dil-lightbox-body img { max-width: 100%; max-height: 60vh; object-fit: contain; }
.dil-lightbox-footer { display: flex; align-items: center; justify-content: space-between; gap: 10px; font-size: 12.5px; color: var(--dil-muted); }
.dil-lightbox-title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dil-lightbox-source { color: var(--dil-text); text-decoration: none; white-space: nowrap; }
.dil-lightbox-thumbs { display: flex; gap: 6px; overflow-x: auto; padding-bottom: 2px; }
.dil-lightbox-thumb { width: 56px; height: 42px; flex-shrink: 0; padding: 0; border-radius: 8px; overflow: hidden; border: 2px solid transparent; background: var(--dil-surface-3); cursor: pointer; }
.dil-lightbox-thumb.is-active { border-color: var(--dil-primary-bg); }
.dil-lightbox-thumb img { width: 100%; height: 100%; object-fit: cover; display: block; }
.dil-fallback-md { white-space: pre-wrap; word-break: break-word; font-family: ui-monospace, monospace; font-size: 13px; background: var(--dil-surface-2); color: var(--dil-text); padding: 12px; border-radius: 12px; border: 1px solid var(--dil-border); }
`;
