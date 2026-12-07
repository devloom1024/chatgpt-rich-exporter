import React, { Component, createContext, useContext, useEffect, useId, useMemo, useRef, useState } from "react";
import type { CSSProperties, ReactElement, ReactNode } from "react";
import { highlightCode } from "./code-highlight";
import type { ClientDefinedWidgetData, InteractiveData } from "./contracts";
import { KATEX_INLINE_CSS } from "./generated-katex-css";
import { MathFormula } from "./math";

const SvgContext = createContext(false);
type TopLevelItemWrapper = (index: number, child: ReactNode) => ReactNode;
const TopLevelWrapperContext = createContext<TopLevelItemWrapper | null>(null);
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
  card: "var(--dil-card-bg, #ffffff)",
  surface: "var(--dil-surface, #f3f3f3)",
  "surface-secondary": "var(--dil-surface-2, #f5f5f5)",
  "surface-tertiary": "var(--dil-surface-3, #ececec)",
  primary: "var(--dil-primary-bg, #0f172a)",
  secondary: "var(--dil-surface-3, #ececec)",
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
  "arrow-down-up": "↓↑",
  "arrow-up-down": "↑↓",
  "arrows-up-down": "↓↑",
  "arrow-up-right": "↗",
  atom: "⚛",
  "circuit-board": "⊞",
  "battery-charging": "🔋",
  battery: "🔋",
  zap: "⚡",
  bolt: "⚡",
  lightbulb: "💡",
  check: "✓",
  "check-circle": "✓",
  "check-circle-2": "✓",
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
  "book-open": "📖",
  file: "📄",
  link: "🔗",
  sparkles: "✦",
  cpu: "▣"
};

function renderSvgIcon(name: string, size: string, color?: string): ReactElement | null {
  const strokeProps = {
    width: size,
    height: size,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.8,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    style: color ? { color } : undefined,
    "aria-hidden": true
  };
  switch (name) {
    case "github":
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" style={color ? { color } : undefined} aria-hidden="true">
          <path d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0 1 12 6.844a9.59 9.59 0 0 1 2.504.337c1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.02 10.02 0 0 0 22 12.017C22 6.484 17.522 2 12 2Z" />
        </svg>
      );
    case "database":
      return (
        <svg {...strokeProps}>
          <ellipse cx="12" cy="5" rx="8" ry="3" />
          <path d="M4 5v14c0 1.66 3.58 3 8 3s8-1.34 8-3V5" />
          <path d="M4 12c0 1.66 3.58 3 8 3s8-1.34 8-3" />
        </svg>
      );
    case "layers":
      return (
        <svg {...strokeProps}>
          <polygon points="12 2 2 7 12 12 22 7 12 2" />
          <polyline points="2 12 12 17 22 12" />
          <polyline points="2 17 12 22 22 17" />
        </svg>
      );
    case "network":
      return (
        <svg {...strokeProps}>
          <rect x="9" y="2" width="6" height="5" rx="1" />
          <rect x="2" y="16" width="6" height="5" rx="1" />
          <rect x="16" y="16" width="6" height="5" rx="1" />
          <path d="M12 7v4M5 16v-3a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v3" />
        </svg>
      );
    case "brain":
      return (
        <svg {...strokeProps}>
          <path d="M9.5 3a3.5 3.5 0 0 0-3.4 4.3A3.5 3.5 0 0 0 5 14a3.5 3.5 0 0 0 3.5 6.5H12V3h-2.5Z" />
          <path d="M14.5 3a3.5 3.5 0 0 1 3.4 4.3A3.5 3.5 0 0 1 19 14a3.5 3.5 0 0 1-3.5 6.5H12V3h2.5Z" />
        </svg>
      );
    case "file-text":
      return (
        <svg {...strokeProps}>
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z" />
          <polyline points="14 2 14 8 20 8" />
          <line x1="8" y1="13" x2="16" y2="13" />
          <line x1="8" y1="17" x2="14" y2="17" />
        </svg>
      );
    case "code":
      return (
        <svg {...strokeProps}>
          <polyline points="16 18 22 12 16 6" />
          <polyline points="8 6 2 12 8 18" />
        </svg>
      );
    case "terminal":
      return (
        <svg {...strokeProps}>
          <polyline points="4 17 10 11 4 5" />
          <line x1="12" y1="19" x2="20" y2="19" />
        </svg>
      );
    case "git-branch":
      return (
        <svg {...strokeProps}>
          <line x1="6" y1="3" x2="6" y2="15" />
          <circle cx="18" cy="6" r="3" />
          <circle cx="6" cy="18" r="3" />
          <path d="M18 9a9 9 0 0 1-9 9" />
        </svg>
      );
    case "search":
      return (
        <svg {...strokeProps}>
          <circle cx="11" cy="11" r="7" />
          <line x1="21" y1="21" x2="16.65" y2="16.65" />
        </svg>
      );
    case "globe":
      return (
        <svg {...strokeProps}>
          <circle cx="12" cy="12" r="9" />
          <line x1="3" y1="12" x2="21" y2="12" />
          <path d="M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" />
        </svg>
      );
    case "folder":
      return (
        <svg {...strokeProps}>
          <path d="M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" />
        </svg>
      );
    case "external-link":
      return (
        <svg {...strokeProps}>
          <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
          <polyline points="15 3 21 3 21 9" />
          <line x1="10" y1="14" x2="21" y2="3" />
        </svg>
      );
    default:
      return null;
  }
}

function dimensionValue(value: unknown): string | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return `${value}px`;
  if (typeof value === "string" && value) return value;
  return undefined;
}

function parseRgbColor(raw: string): { r: number; g: number; b: number; a: number } | null {
  const trimmed = raw.trim();
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(trimmed);
  if (hex) {
    const h = hex[1];
    if (h.length === 3) {
      return {
        r: parseInt(h[0] + h[0], 16),
        g: parseInt(h[1] + h[1], 16),
        b: parseInt(h[2] + h[2], 16),
        a: 1
      };
    }
    return {
      r: parseInt(h.slice(0, 2), 16),
      g: parseInt(h.slice(2, 4), 16),
      b: parseInt(h.slice(4, 6), 16),
      a: h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1
    };
  }
  const rgb = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([0-9.]+))?\s*\)$/i.exec(trimmed);
  if (rgb) {
    return {
      r: Number(rgb[1]),
      g: Number(rgb[2]),
      b: Number(rgb[3]),
      a: rgb[4] != null ? Number(rgb[4]) : 1
    };
  }
  return null;
}

function resolveSurfaceTheme(themeProp: unknown, backgroundProp: unknown): "dark" | "light" | undefined {
  if (themeProp === "dark" || themeProp === "light") return themeProp;
  if (typeof backgroundProp === "string" && !(backgroundProp in BG_COLOR_MAP)) {
    const parsed = parseRgbColor(backgroundProp);
    if (parsed && parsed.a >= 0.5) {
      const luminance = 0.299 * parsed.r + 0.587 * parsed.g + 0.114 * parsed.b;
      if (luminance < 150) return "dark";
    }
  }
  return undefined;
}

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
  if (typeof props.width === "string" || typeof props.width === "number") {
    style.width = dimensionValue(props.width);
    style.flexShrink = 0;
  }
  if (props.flex != null) style.flex = props.flex as CSSProperties["flex"];
  if (typeof props.textAlign === "string") style.textAlign = props.textAlign as CSSProperties["textAlign"];
  if (props.tabularNums) style.fontVariantNumeric = "tabular-nums";
  if (props.underline === "dotted") {
    style.textDecoration = "underline dotted";
    style.textUnderlineOffset = "3px";
  } else if (props.underline === "solid" || props.underline === true) {
    style.textDecoration = "underline";
    style.textUnderlineOffset = "3px";
  }
  if (props.inline) {
    return <span className="dil-text is-inline" style={style}>{children}</span>;
  }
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

let lastCopyAnnouncement = "";

function legacyCopyText(text: string): boolean {
  if (typeof document === "undefined") return false;
  const previousFocus = document.activeElement as HTMLElement | null;
  const field = document.createElement("textarea");
  field.value = text;
  field.setAttribute("readonly", "");
  field.style.cssText = "position:fixed;inset-block-start:0;opacity:0;pointer-events:none";
  document.body.append(field);
  field.select();
  try {
    return typeof document.execCommand === "function" && document.execCommand("copy");
  } catch {
    return false;
  } finally {
    field.remove();
    previousFocus?.focus?.({ preventScroll: true });
  }
}

function DilCodeBlock({ code, language }: { code: string; language?: string }) {
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");
  const [liveMessage, setLiveMessage] = useState("");
  const resetTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const tokens = useMemo(() => highlightCode(code, language), [code, language]);
  const lang = language?.trim();

  useEffect(() => () => clearTimeout(resetTimerRef.current), []);

  const reportCopy = (ok: boolean) => {
    clearTimeout(resetTimerRef.current);
    setCopyState(ok ? "copied" : "failed");
    let msg = ok ? "已复制" : "复制失败";
    if (msg === lastCopyAnnouncement) msg += "\u00A0";
    lastCopyAnnouncement = msg;
    setLiveMessage(msg);
    resetTimerRef.current = setTimeout(() => {
      setCopyState("idle");
      setLiveMessage("");
    }, 2000);
  };

  const onCopy = () => {
    const fallback = () => reportCopy(legacyCopyText(code));
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(code).then(() => reportCopy(true)).catch(fallback);
    } else {
      fallback();
    }
  };

  return (
    <div className="dil-code-widget" data-language={lang || undefined}>
      <div className="dil-code-widget-header">
        <span className="dil-code-widget-lang">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <polyline points="16 18 22 12 16 6" />
            <polyline points="8 6 2 12 8 18" />
          </svg>
          <span>{lang ? lang.toUpperCase() : "CODE"}</span>
        </span>
        <span className="dil-code-copy-wrap">
          <button
            type="button"
            className="dil-code-copy-btn"
            data-copied={copyState === "copied" ? "" : undefined}
            data-failed={copyState === "failed" ? "" : undefined}
            onClick={onCopy}
            aria-label={lang ? `复制 ${lang} 代码` : "复制代码"}
            title={copyState === "copied" ? "已复制" : copyState === "failed" ? "复制失败" : "复制代码"}
          >
            {copyState === "copied" ? "✓ 已复制" : copyState === "failed" ? "复制失败" : "复制"}
          </button>
          <span className="dil-sr-only" role="status">{liveMessage}</span>
        </span>
      </div>
      <pre className="dil-code-block">
        <code>
          {tokens.map((tok, idx) =>
            tok.kind === "plain"
              ? tok.value
              : <span key={idx} className={`dil-tok-${tok.kind}`}>{tok.value}</span>
          )}
        </code>
      </pre>
    </div>
  );
}

function renderDilPrimitive(
  type: string,
  rawProps: Record<string, unknown> | null,
  children: ReactNode,
  clientDefinedWidgets?: Record<string, ClientDefinedWidgetData>
): ReactElement | null {
  const props = rawProps || {};
  const key = props.key as React.Key | undefined;

  if (type === "svg") return <DilSvg key={key} props={omitKey(props)}>{children}</DilSvg>;
  if (type === "text") return <DilText key={key} props={omitKey(props)}>{children}</DilText>;
  if (SVG_TAGS.has(type)) return React.createElement(type, props, children);

  switch (type) {
    case "card": {
      const theme = resolveSurfaceTheme(props.theme, props.background);
      const style: CSSProperties = {
        gap: spaceValue(props.gap) || "10px",
        padding: spaceValue(props.padding) || "14px",
        background: colorValue(props.background, BG_COLOR_MAP) || "var(--dil-card-bg, #ffffff)",
        borderRadius: RADIUS_SCALE[String(props.radius || "xl")] || "14px"
      };
      return <section key={key} className="dil-card" data-theme={theme} style={style}>{children}</section>;
    }
    case "box":
    case "col": {
      const size = dimensionValue(props.size);
      const width = dimensionValue(props.width) ?? size;
      const height = dimensionValue(props.height) ?? size;
      const theme = resolveSurfaceTheme(props.theme, props.background);
      const style: CSSProperties = {
        display: "flex",
        flexDirection: type === "col" ? "column" : (props.direction === "row" ? "row" : "column"),
        gap: spaceValue(props.gap),
        padding: spaceValue(props.padding),
        background: colorValue(props.background, BG_COLOR_MAP),
        borderRadius: props.radius ? (RADIUS_SCALE[String(props.radius)] || String(props.radius)) : undefined,
        border: props.border ? "1px solid var(--dil-border, rgba(0, 0, 0, 0.10))" : undefined,
        overflow: props.clip ? "hidden" : undefined,
        flex: props.flex != null ? (props.flex as CSSProperties["flex"]) : undefined,
        minWidth: props.flex != null ? 0 : undefined,
        width,
        height,
        alignItems: size ? "center" : mapAlign(props.align),
        justifyContent: size ? "center" : mapJustify(props.justify),
        flexShrink: size || width ? 0 : undefined
      };
      return <div key={key} className="dil-box" data-theme={theme} style={style}>{children}</div>;
    }
    case "pressable": {
      const onClick = typeof props.onClick === "function" ? props.onClick as () => void : undefined;
      if (onClick) {
        return (
          <button
            key={key}
            type="button"
            className={`dil-pressable${props.inline ? " is-inline" : ""}`}
            onClick={onClick}
          >
            {children}
          </button>
        );
      }
      if (props.inline) {
        return <span key={key} className="dil-pressable is-inline">{children}</span>;
      }
      return <div key={key} className="dil-pressable">{children}</div>;
    }
    case "__chatgptClientDefinedWidget": {
      const invocationId = typeof props.invocationId === "string" ? props.invocationId : "";
      const widget = invocationId ? clientDefinedWidgets?.[invocationId] : undefined;
      if (!widget) return null;
      const isCodeBlock = widget.widgetType === "code_block" || widget.category === "code_block" || typeof widget.content === "string";
      if (isCodeBlock && typeof widget.content === "string") {
        return <DilCodeBlock key={key} code={widget.content} language={widget.language} />;
      }
      if (widget.matchedText) {
        return <DilCodeBlock key={key} code={widget.matchedText} />;
      }
      return null;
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
    case "divider": {
      const dividerColor = colorValue(props.color, TEXT_COLOR_MAP);
      const style: CSSProperties | undefined = dividerColor ? { borderTopColor: dividerColor } : undefined;
      return <hr key={key} className="dil-divider" style={style} />;
    }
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
    case "code-block": {
      const lang = typeof props.language === "string" ? props.language : undefined;
      if (typeof children === "string") {
        return <DilCodeBlock key={key} code={children} language={lang} />;
      }
      return <pre key={key} className="dil-code-block"><code>{children}</code></pre>;
    }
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
      return props.header ? <th key={key} scope="col">{children}</th> : <td key={key}>{children}</td>;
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
              aria-pressed={opt.value === value}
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
      const raw = typeof props.value === "string"
        ? props.value
        : typeof props.value === "number"
          ? String(props.value)
          : typeof children === "string"
            ? children
            : Array.isArray(children)
              ? children.filter((item) => typeof item === "string" || typeof item === "number").join("")
              : "";
      return <MathFormula key={key} value={raw} display={props.block ? "block" : "inline"} />;
    }
    case "icon": {
      const name = String(props.name || "");
      const size = props.size === "3xl"
        ? "28px"
        : props.size === "2xl"
          ? "22px"
          : props.size === "xl"
            ? "18px"
            : props.size === "lg"
              ? "16px"
              : props.size === "sm"
                ? "13px"
                : "14px";
      const iconColor = colorValue(props.color, TEXT_COLOR_MAP);
      const svgIcon = renderSvgIcon(name, size, iconColor);
      if (svgIcon) {
        return (
          <span key={key} className="dil-icon dil-icon-svg" aria-hidden="true" style={{ color: iconColor }}>
            {svgIcon}
          </span>
        );
      }
      const glyph = ICON_GLYPHS[name] || "•";
      return (
        <span
          key={key}
          className="dil-icon"
          aria-hidden="true"
          style={{ fontSize: size, color: iconColor }}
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

  const hasRenderableChildren = (value: unknown): boolean => {
    if (value === null || value === undefined || typeof value === "boolean") return false;
    if (typeof value === "string") return value.trim().length > 0;
    if (Array.isArray(value)) return value.some(hasRenderableChildren);
    return true;
  };

  const Link = (props: Record<string, unknown>) => {
    const state = resolveState(props);
    const url = String(state?.url || props.url || "");
    const isHttp = /^https?:/i.test(url);
    if (hasRenderableChildren(props.children)) {
      const tooltip = String(state?.title && state.title !== state.domain ? state.title : url);
      return isHttp ? (
        <a className="dil-inline-link" href={url} target="_blank" rel="noopener noreferrer" title={tooltip || undefined}>
          {props.children as ReactNode}
          <span className="dil-link-arrow" aria-hidden="true">↗</span>
        </a>
      ) : (
        <span className="dil-inline-link is-static" title={url || undefined}>{props.children as ReactNode}</span>
      );
    }
    const title = String(props.title || state?.title || url || "链接");
    return isHttp
      ? <a className="dil-link-pill" href={url} target="_blank" rel="noopener noreferrer">🔗 {title}</a>
      : <span className="dil-link-pill is-static" title={url}>📎 {title}</span>;
  };

  const Cite = (props: Record<string, unknown>) => {
    const state = resolveState(props);
    const rawItems = Array.isArray(state?.items) ? state.items : [];
    const items = rawItems
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
      .map((item) => ({
        url: String(item.url || ""),
        label: String(item.source_label || item.source_name || item.domain || item.title || "").trim(),
        title: String(item.title || item.source_label || item.url || "").trim()
      }))
      .filter((item) => Boolean(item.label || item.url));

    if (!items.length) return null;
    const first = items[0];
    const displayLabel = first.label || "来源";
    const extraCount = items.length > 1 ? ` +${items.length - 1}` : "";
    const tooltip = items.map((item) => item.title).filter(Boolean).join("\n");
    const isHttp = /^https?:/i.test(first.url);

    return isHttp ? (
      <a className="dil-cite-pill" href={first.url} target="_blank" rel="noopener noreferrer" title={tooltip || undefined}>
        {displayLabel}{extraCount}
      </a>
    ) : (
      <span className="dil-cite-pill" title={tooltip || undefined}>
        {displayLabel}{extraCount}
      </span>
    );
  };

  const MemoryCite = (props: Record<string, unknown>) => {
    const state = resolveState(props);
    const label = String(state?.label || state?.title || props.label || props.title || "").trim();
    if (!label) return null;
    return <span className="dil-cite-pill is-memory" title={label}>{label}</span>;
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
    if (/^\/api\/assets\/[a-f0-9]{64}(?:\?token=[a-zA-Z0-9_.-]+)?$/i.test(trimmed)) return true;
    if (/^(?:\.\/|(?:\.\.\/)+)?assets\/[a-zA-Z0-9/_.-]+$/.test(trimmed)) {
      const subPath = trimmed.slice(trimmed.indexOf("assets/"));
      if (!subPath.includes("..")) return true;
    }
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
    const dialogRef = useRef<HTMLDialogElement | null>(null);
    const titleId = useId();
    const current = images[activeIndex];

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
    const hasHttpSource = /^https?:/i.test(current.sourceUrl);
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
        onClick={(event) => event.stopPropagation()}
      >
        <div className="dil-lightbox-panel">
          <div className="dil-lightbox-header">
            <h1 id={titleId} className="dil-lightbox-counter">
              {images.length > 1 ? `${activeIndex + 1} / ${images.length}` : "图片预览"}
            </h1>
            <button type="button" className="dil-lightbox-close" autoFocus onClick={requestClose} aria-label="关闭">✕</button>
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
                  aria-label={`查看第 ${idx + 1} 张图片`}
                  aria-pressed={idx === activeIndex}
                  className={`dil-lightbox-thumb${idx === activeIndex ? " is-active" : ""}`}
                  onClick={() => onSelect(idx)}
                >
                  <img src={img.src} alt={img.title} referrerPolicy="no-referrer" />
                </button>
              ))}
            </div>
          )}
        </div>
      </dialog>
    );
  };

  const GalleryIcon = ({ size = 14 }: { size?: number }) => (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M18 22H4a2 2 0 0 1-2-2V6" />
      <rect width="16" height="16" x="6" y="2" rx="2" />
      <circle cx="11.5" cy="7.5" r="1.5" />
      <path d="m22 13-3.5-3.5a2 2 0 0 0-2.828 0L9 16" />
    </svg>
  );

  const AsyncImage = (props: Record<string, unknown>) => {
    const [open, setOpen] = useState(false);
    const state = resolveState(props);
    const images = extractImages(state);
    const first = images[0];
    const ratio = parseAspectRatio(props.aspectRatio || state?.frame_aspect_ratio) || "4 / 3";
    if (!first) {
      return (
        <div className="dil-image-fallback" style={{ aspectRatio: ratio }}>
          <GalleryIcon size={15} />
          <span>{String(props.query || "图片")}</span>
        </div>
      );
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
    if (!images.length) {
      return (
        <div className="dil-image-fallback">
          <GalleryIcon size={15} />
          <span>图集</span>
        </div>
      );
    }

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
                <GalleryIcon size={13} />
                <span>{images.length}</span>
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

  return { Link, FileCite, AsyncImage, AsyncImageGroup, Cite, MemoryCite };
}

function compileDilRoot(interactive: InteractiveData): React.ComponentType | null {
  if (!interactive.code) return null;
  const constants = interactive.constants || {};
  const appData = interactive.appData || {};
  const clientDefinedWidgets = interactive.clientDefinedWidgets;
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

  const createDilElement = (type: unknown, props: Record<string, unknown> | null, ...children: ReactNode[]): ReactElement | null => {
    const keyedChildren = children.length <= 1
      ? children[0]
      : React.createElement(React.Fragment, null, ...children);
    if (typeof type === "string") {
      return renderDilPrimitive(type, props, keyedChildren, clientDefinedWidgets);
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
    },
    issueNewTurn(_prompt: unknown) {
      // No-op in offline exported HTML / preview snapshots.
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
    "Link", "FileCite", "AsyncImage", "AsyncImageGroup", "Cite", "MemoryCite",
    ...extraNames,
    "window", "document", "fetch", "XMLHttpRequest", "localStorage", "sessionStorage"
  ];
  const paramValues = [
    DIL, __dil, GenUI,
    hostComponents.Link, hostComponents.FileCite, hostComponents.AsyncImage, hostComponents.AsyncImageGroup, hostComponents.Cite, hostComponents.MemoryCite,
    ...extraNames.map(extraFallback),
    undefined, undefined, undefined, undefined, undefined, undefined
  ];

  const runner = new Function(...paramNames, interactive.code);
  runner(...paramValues);

  const renderedElement = renderedRef.current;
  const renderWrappedTree = (tree: ReactNode, wrapItem: TopLevelItemWrapper | null): ReactNode => {
    if (!wrapItem) return tree;
    if (React.isValidElement(tree) && tree.type === React.Fragment) {
      const rawChildren = (tree.props as { children?: ReactNode }).children;
      const list = Array.isArray(rawChildren) ? rawChildren : [rawChildren];
      return (
        <>
          {list.map((child, index) => {
            if (child === null || child === undefined || typeof child === "boolean") return null;
            return <React.Fragment key={index}>{wrapItem(index, child)}</React.Fragment>;
          })}
        </>
      );
    }
    if (tree === null || tree === undefined || typeof tree === "boolean") return null;
    return wrapItem(0, tree);
  };

  if (React.isValidElement(renderedElement) && typeof renderedElement.type === "function") {
    const RawRoot = renderedElement.type as (props: Record<string, unknown>) => ReactNode;
    return function WrappedDilRoot() {
      const wrapItem = useContext(TopLevelWrapperContext);
      const tree = RawRoot({});
      return <>{renderWrappedTree(tree, wrapItem)}</>;
    };
  }
  if (renderedElement != null) {
    const staticEl = renderedElement;
    return function StaticDilRoot() {
      const wrapItem = useContext(TopLevelWrapperContext);
      return <>{renderWrappedTree(staticEl, wrapItem)}</>;
    };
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

function getInteractiveFingerprint(interactive?: InteractiveData): string {
  if (!interactive?.code) return "";
  try {
    return JSON.stringify([
      interactive.code,
      interactive.constants ?? null,
      interactive.appData ?? null,
      interactive.requiredComponents ?? null,
      interactive.clientDefinedWidgets ?? null
    ]);
  } catch {
    return interactive.code;
  }
}

export function DilRenderer({
  interactive,
  fallbackMarkdown,
  className,
  wrapTopLevelItem
}: {
  interactive?: InteractiveData;
  fallbackMarkdown?: string;
  className?: string;
  wrapTopLevelItem?: TopLevelItemWrapper | null;
}) {
  const interactiveRef = useRef(interactive);
  interactiveRef.current = interactive;
  const fingerprint = getInteractiveFingerprint(interactive);

  const compiled = useMemo(() => {
    const current = interactiveRef.current;
    if (!fingerprint || !current?.code) return { component: null as React.ComponentType | null, failed: false };
    try {
      return { component: compileDilRoot(current), failed: false };
    } catch {
      return { component: null as React.ComponentType | null, failed: true };
    }
  }, [fingerprint]);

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
          <TopLevelWrapperContext.Provider value={wrapTopLevelItem ?? null}>
            <div className="dil-stage">
              <RootComponent />
            </div>
          </TopLevelWrapperContext.Provider>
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

export const DIL_RUNTIME_CSS = `${KATEX_INLINE_CSS}
:root {
  color-scheme: light dark;
  --dil-bg: #fcfcfc;
  --dil-card-bg: #ffffff;
  --dil-surface: #f3f3f3;
  --dil-surface-2: #f5f5f5;
  --dil-surface-3: #ececec;
  --dil-hover: #e6e6e6;
  --dil-text: #0d0d0d;
  --dil-title: #0d0d0d;
  --dil-muted: #5d5d5d;
  --dil-subtle: #8f8f8f;
  --dil-border: rgba(0, 0, 0, 0.10);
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
  --dil-tok-key: #9a6700;
  --dil-tok-string: #1a7f37;
  --dil-tok-number: #0550ae;
  --dil-tok-literal: #0550ae;
  --dil-tok-keyword: #8250df;
  --dil-tok-comment: #6e7781;
  --dil-tok-fn: #953800;
  --dil-tok-type: #0550ae;
  --dil-tok-punct: #57606a;
}
@media (prefers-color-scheme: dark) {
  :root {
    --dil-bg: #0e0e0e;
    --dil-card-bg: #181818;
    --dil-surface: #212121;
    --dil-surface-2: #161616;
    --dil-surface-3: #2a2a2a;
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
    --dil-tok-key: #e5b567;
    --dil-tok-string: #7ee787;
    --dil-tok-number: #79c0ff;
    --dil-tok-literal: #79c0ff;
    --dil-tok-keyword: #d2a8ff;
    --dil-tok-comment: #8b949e;
    --dil-tok-fn: #ffa657;
    --dil-tok-type: #79c0ff;
    --dil-tok-punct: #9ca3af;
  }
}
.dil-root [data-theme="dark"] {
  --dil-text: #ededed;
  --dil-title: #ffffff;
  --dil-muted: rgba(255, 255, 255, 0.78);
  --dil-subtle: rgba(255, 255, 255, 0.62);
  --dil-border: rgba(255, 255, 255, 0.24);
  --dil-border-strong: rgba(255, 255, 255, 0.36);
  --dil-surface: rgba(255, 255, 255, 0.12);
  --dil-surface-2: rgba(255, 255, 255, 0.08);
  --dil-surface-3: rgba(255, 255, 255, 0.16);
  color: var(--dil-text);
}
.dil-root [data-theme="light"] {
  --dil-text: #0d0d0d;
  --dil-title: #0d0d0d;
  --dil-muted: #5d5d5d;
  --dil-subtle: #8f8f8f;
  --dil-border: rgba(0, 0, 0, 0.10);
  --dil-border-strong: rgba(0, 0, 0, 0.18);
  --dil-surface: #f3f3f3;
  --dil-surface-2: #f5f5f5;
  --dil-surface-3: #ececec;
  color: var(--dil-text);
}
.dil-root { color: var(--dil-text); font: 15px/1.72 -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif; max-width: 100%; }
.dil-toolbar { display: flex; justify-content: flex-end; margin: -4px 0 8px; }
.dil-toolbar-toggle { border: 1px solid var(--dil-border); background: transparent; color: var(--dil-muted); border-radius: 9999px; padding: 2px 10px; font-size: 11.5px; cursor: pointer; transition: background 0.15s, color 0.15s; }
.dil-toolbar-toggle:hover { background: var(--dil-surface-3); color: var(--dil-text); }
.dil-stage { display: flex; flex-direction: column; gap: 14px; min-width: 0; }
.dil-card { display: flex; flex-direction: column; border: 1px solid var(--dil-border); border-radius: 18px; background: var(--dil-card-bg); min-width: 0; overflow: hidden; }
.dil-box { min-width: 0; }
.dil-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; min-width: 0; }
.dil-grid { display: grid; gap: 10px; min-width: 0; max-width: 100%; }
.dil-grid-item { min-width: 0; display: flex; flex-direction: column; gap: 6px; }
.dil-divider { border: 0; border-top: 1px solid var(--dil-border); margin: 6px 0; width: 100%; align-self: stretch; }
.dil-title { margin: 10px 0 4px; color: var(--dil-title); line-height: 1.38; font-weight: 600; text-wrap: balance; }
.dil-title-2xl { font-size: 22px; }
.dil-title-xl { font-size: 19px; }
.dil-title-lg { font-size: 16.5px; }
.dil-title-md { font-size: 15px; }
.dil-title-sm { font-size: 14px; }
.dil-text { margin: 2px 0; overflow-wrap: anywhere; }
.dil-text.is-inline { display: inline; margin: 0; }
.dil-pressable { appearance: none; border: 0; background: transparent; padding: 0; color: inherit; font: inherit; text-align: inherit; cursor: pointer; }
.dil-pressable.is-inline { display: inline; }
.dil-sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; border: 0; }
.dil-caption { font-size: 12.5px; color: var(--dil-muted); line-height: 1.5; }
.dil-label { font-size: 13.5px; font-weight: 500; color: var(--dil-muted); }
.dil-icon { display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; line-height: 1; }
.dil-icon-svg svg { display: block; }
.dil-inline-code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 0.9em; background: var(--dil-surface-3); padding: 1px 6px; border-radius: 6px; }
.dil-code-block { overflow: auto; margin: 0; padding: 12px 14px; border-radius: 12px; background: var(--dil-surface); border: 1px solid var(--dil-border); font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 13px; line-height: 1.55; }
.dil-code-widget { border-radius: 16px; border: 1px solid var(--dil-border); background: var(--dil-surface); overflow: hidden; }
.dil-code-widget-header { display: flex; align-items: center; justify-content: space-between; padding: 8px 14px 4px; font-size: 12px; font-weight: 600; color: var(--dil-text); letter-spacing: 0.02em; }
.dil-code-widget-lang { display: inline-flex; align-items: center; gap: 6px; }
.dil-code-copy-wrap { position: relative; display: inline-flex; align-items: center; }
.dil-code-copy-btn { border: 0; background: transparent; color: var(--dil-muted); font-size: 11.5px; font-weight: 500; min-width: 24px; min-height: 24px; padding: 2px 8px; border-radius: 9999px; cursor: pointer; transition: background 0.15s, color 0.15s; }
.dil-code-copy-btn:hover { background: var(--dil-hover); color: var(--dil-text); }
.dil-code-copy-btn[data-failed] { color: var(--dil-danger); }
.dil-code-widget .dil-code-block { border: 0; border-radius: 0; background: transparent; padding: 8px 14px 14px; }
.dil-tok-key { color: var(--dil-tok-key); }
.dil-tok-string { color: var(--dil-tok-string); }
.dil-tok-number { color: var(--dil-tok-number); }
.dil-tok-literal { color: var(--dil-tok-literal); }
.dil-tok-keyword { color: var(--dil-tok-keyword); }
.dil-tok-comment { color: var(--dil-tok-comment); font-style: italic; }
.dil-tok-fn { color: var(--dil-tok-fn); }
.dil-tok-type { color: var(--dil-tok-type); }
.dil-tok-punct { color: var(--dil-tok-punct); }
.dil-list { margin: 2px 0; padding-left: 20px; display: flex; flex-direction: column; gap: 3px; }
.dil-list-item { margin: 0; }
.dil-list-item .dil-text { margin: 0; }
.dil-table-wrap { overflow-x: auto; max-width: 100%; }
.dil-table { width: 100%; border-collapse: collapse; font-size: 14px; }
.dil-table th, .dil-table td { border-bottom: 1px solid var(--dil-border); padding: 9px 10px; text-align: left; vertical-align: middle; }
.dil-table th { font-weight: 600; font-size: 14px; color: var(--dil-title); border-bottom-color: var(--dil-border); }
.dil-table th .dil-text, .dil-table td .dil-text { margin: 0; }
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
.dil-checkbox:has(.dil-checkbox-input:focus-visible) .dil-checkbox-circle { outline: 2px solid var(--dil-primary-bg); outline-offset: 2px; }
.dil-checkbox.is-checked .dil-checkbox-circle { background: var(--dil-primary-bg); border-color: var(--dil-primary-bg); }
.dil-checkbox.is-struck .dil-checkbox-label { text-decoration: line-through; color: var(--dil-muted); }
.dil-radio-group { display: flex; flex-direction: column; gap: 6px; }
.dil-radio { display: flex; align-items: center; gap: 8px; padding: 8px 12px; border-radius: 12px; border: 1px solid var(--dil-border); cursor: pointer; font-size: 13.5px; background: transparent; color: var(--dil-text); transition: background 0.15s, border-color 0.15s; }
.dil-radio:hover { background: var(--dil-surface-3); }
.dil-radio:has(input:focus-visible) { outline: 2px solid var(--dil-primary-bg); outline-offset: 2px; }
.dil-radio.is-checked { border-color: var(--dil-accent-border); background: var(--dil-accent-bg); }
.dil-segmented { display: inline-flex; flex-wrap: wrap; gap: 3px; padding: 3px; border-radius: 9999px; background: var(--dil-surface-3); border: 1px solid var(--dil-border); }
.dil-seg-btn { border: 0; background: transparent; color: var(--dil-muted); min-height: 24px; padding: 5px 12px; border-radius: 9999px; font-size: 13px; cursor: pointer; font-weight: 500; transition: background 0.15s, color 0.15s; }
.dil-seg-btn.is-active { background: var(--dil-primary-bg); color: var(--dil-primary-fg); }
.dil-select, .dil-input { width: 100%; padding: 7px 14px; border-radius: 9999px; border: 1px solid var(--dil-border-strong); background: transparent; color: var(--dil-title); font-size: 13.5px; max-width: 100%; transition: border-color 0.15s, background 0.15s; }
.dil-select:focus-visible, .dil-input:focus-visible, .dil-button:focus-visible, .dil-code-copy-btn:focus-visible, .dil-seg-btn:focus-visible, .dil-pressable:focus-visible, .dil-async-image:focus-visible, .dil-bento-tile:focus-visible { outline: 2px solid var(--dil-primary-bg); outline-offset: 2px; }
.dil-select:focus, .dil-input:focus { border-color: var(--dil-muted); background: var(--dil-surface-3); }
.dil-input::placeholder { color: var(--dil-subtle); }
.dil-math-block { margin: 10px 0; padding: 6px 4px; text-align: center; overflow-x: auto; overflow-y: hidden; color: inherit; }
.dil-math-block .katex-display { margin: 0; }
.dil-math-block .katex { font-size: 1.14em; }
.dil-math-inline { display: inline; color: inherit; }
.dil-math-inline .katex { font-size: 1.04em; }
.dil-math-fallback { font-family: ui-serif, Georgia, Cambria, serif; }
.dil-inline-link { color: inherit; text-decoration: none; display: inline-flex; align-items: baseline; gap: 3px; border-radius: 4px; transition: opacity 0.15s; }
.dil-inline-link:hover { text-decoration: underline; text-underline-offset: 3px; }
.dil-link-arrow { font-size: 0.8em; opacity: 0.65; }
.dil-cite-pill { display: inline-flex; align-items: center; gap: 3px; padding: 1px 7px; border-radius: 9999px; font-size: 11px; font-weight: 500; line-height: 1.5; background: var(--dil-surface); color: var(--dil-muted); text-decoration: none; border: 1px solid var(--dil-border); margin: 0 2px 0 4px; vertical-align: 1px; transition: background 0.15s, color 0.15s; }
.dil-cite-pill:hover { background: var(--dil-hover); color: var(--dil-text); }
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
.dil-image-fallback { display: flex; align-items: center; justify-content: center; gap: 6px; padding: 16px; border-radius: 14px; background: var(--dil-surface-3); border: 1px dashed var(--dil-border-strong); color: var(--dil-muted); font-size: 13px; text-align: center; }
dialog.dil-lightbox { padding: 0; border: 0; background: transparent; color: inherit; max-width: min(780px, calc(100vw - 32px)); width: 100%; max-height: 90vh; margin: auto; overflow: visible; opacity: 0; transform: scale(0.97); transition: opacity 0.16s ease, transform 0.16s ease, display 0.16s ease, overlay 0.16s ease; transition-behavior: allow-discrete; }
dialog.dil-lightbox[open] { display: flex; opacity: 1; transform: scale(1); }
@starting-style { dialog.dil-lightbox[open] { opacity: 0; transform: scale(0.97); } }
dialog.dil-lightbox:modal { overscroll-behavior: contain; }
dialog.dil-lightbox::backdrop { background: rgba(0, 0, 0, 0.82); overflow: hidden; overscroll-behavior: contain; opacity: 0; transition: opacity 0.16s ease, display 0.16s ease, overlay 0.16s ease; transition-behavior: allow-discrete; }
dialog.dil-lightbox[open]::backdrop { opacity: 1; }
@starting-style { dialog.dil-lightbox[open]::backdrop { opacity: 0; } }
.dil-lightbox-panel { width: 100%; max-height: 90vh; display: flex; flex-direction: column; gap: 10px; background: var(--dil-surface); border: 1px solid var(--dil-border-strong); border-radius: 16px; padding: 12px; overflow: hidden; }
.dil-lightbox-header { display: flex; align-items: center; justify-content: space-between; font-size: 12.5px; color: var(--dil-muted); }
.dil-lightbox-counter { margin: 0; font-size: 12.5px; font-weight: 500; color: var(--dil-muted); }
.dil-lightbox-close { border: 0; background: var(--dil-surface-3); color: var(--dil-text); min-width: 28px; min-height: 28px; border-radius: 9999px; cursor: pointer; }
.dil-lightbox-close:focus-visible, .dil-lightbox-thumb:focus-visible { outline: 2px solid var(--dil-primary-bg); outline-offset: 2px; }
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
@media (prefers-reduced-motion: reduce) {
  .dil-async-image img, .dil-bento-tile img { transition: none; }
  .dil-async-image:hover img, .dil-bento-tile:hover img { transform: none; }
  dialog.dil-lightbox { transform: none; }
  dialog.dil-lightbox[open] { transform: none; }
}
`;
