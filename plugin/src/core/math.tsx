import React, { useMemo } from "react";
import katex from "katex";

function sanitizeMathMarkup(value: string): string {
  return value
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/\s(?:href|xlink:href)\s*=\s*["']\s*javascript:[^"']*["']/gi, "");
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function stripMathDelimiters(raw: string): { latex: string; displayHint?: "block" | "inline" } {
  const trimmed = raw.trim();
  if (!trimmed) return { latex: "" };

  if (trimmed.startsWith("\\[") && trimmed.endsWith("\\]") && trimmed.length >= 4) {
    return { latex: trimmed.slice(2, -2).trim(), displayHint: "block" };
  }
  if (trimmed.startsWith("$$") && trimmed.endsWith("$$") && trimmed.length >= 4) {
    return { latex: trimmed.slice(2, -2).trim(), displayHint: "block" };
  }
  if (trimmed.startsWith("\\(") && trimmed.endsWith("\\)") && trimmed.length >= 4) {
    return { latex: trimmed.slice(2, -2).trim(), displayHint: "inline" };
  }
  if (
    trimmed.startsWith("$")
    && trimmed.endsWith("$")
    && !trimmed.startsWith("$$")
    && trimmed.length >= 3
  ) {
    return { latex: trimmed.slice(1, -1).trim(), displayHint: "inline" };
  }
  return { latex: trimmed };
}

export function renderLatexToHtml(raw: string, displayMode: boolean): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";

  if (/^<math[\s>]/i.test(trimmed) || /^<span\b[^>]*class=["'][^"']*\bkatex\b/i.test(trimmed)) {
    return sanitizeMathMarkup(trimmed);
  }

  const { latex } = stripMathDelimiters(trimmed);
  if (!latex) return "";

  try {
    return katex.renderToString(latex, {
      displayMode,
      throwOnError: false,
      strict: "ignore",
      trust: false,
      output: "htmlAndMathml"
    });
  } catch {
    return `<span class="dil-math-fallback">${escapeHtml(latex)}</span>`;
  }
}

export function MathFormula({
  value,
  display = "inline"
}: {
  value: string;
  display?: "inline" | "block" | string;
}) {
  const isBlock = display === "block";
  const html = useMemo(() => renderLatexToHtml(value, isBlock), [value, isBlock]);
  if (!html) return null;

  if (isBlock) {
    return (
      <div
        className="dil-math dil-math-block"
        data-latex={value}
        dangerouslySetInnerHTML={{ __html: html }}
      />
    );
  }

  return (
    <span
      className="dil-math dil-math-inline"
      data-latex={value}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
