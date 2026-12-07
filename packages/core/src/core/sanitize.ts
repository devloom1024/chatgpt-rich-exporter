// Zero-dependency HTML / SVG / MathML sanitizer.
// Uses native Element.setHTML() when available (without needing inline style preservation),
// and a strict DOMParser allowlist tree-walker + replaceChildren() fallback (no innerHTML mXSS).

const DROP_SUBTREE_TAGS = new Set([
  "script",
  "style",
  "iframe",
  "frame",
  "frameset",
  "object",
  "embed",
  "applet",
  "base",
  "link",
  "meta",
  "noscript",
  "template",
  "form",
  "input",
  "button",
  "textarea",
  "select",
  "option",
  "foreignobject",
  "animate",
  "animatetransform",
  "animatemotion",
  "set",
  "discard",
  "handler",
  "listener",
  "maction",
  "annotation-xml",
]);

const ALLOWED_HTML_TAGS = new Set([
  "a", "abbr", "b", "blockquote", "br", "caption", "code", "col", "colgroup",
  "dd", "del", "details", "dfn", "div", "dl", "dt", "em", "figcaption", "figure",
  "h1", "h2", "h3", "h4", "h5", "h6", "hr", "i", "img", "ins", "kbd", "li",
  "mark", "ol", "p", "pre", "q", "rp", "rt", "ruby", "s", "samp", "small",
  "span", "strong", "sub", "summary", "sup", "table", "tbody", "td", "tfoot",
  "th", "thead", "time", "tr", "u", "ul", "var", "wbr",
]);

const ALLOWED_SVG_TAGS = new Set([
  "svg", "g", "defs", "title", "desc", "symbol", "use", "marker",
  "clippath", "mask", "pattern", "lineargradient", "radialgradient", "stop",
  "path", "circle", "ellipse", "rect", "line", "polyline", "polygon",
  "text", "tspan", "textpath", "image",
  "filter", "fegaussianblur", "fedropshadow", "feoffset", "feblend",
  "fecolormatrix", "fecomposite", "feflood", "femerge", "femergenode",
]);

const ALLOWED_MATHML_TAGS = new Set([
  "math", "semantics", "annotation", "mrow", "mi", "mn", "mo", "ms", "mtext",
  "mspace", "msup", "msub", "msubsup", "mover", "munder", "munderover",
  "mfrac", "msqrt", "mroot", "mtable", "mtr", "mtd", "mlabeledtr",
  "mpadded", "mphantom", "menclose", "mfenced", "mstyle", "merror", "mmultiscripts",
  "mprescripts", "none",
]);

const ALLOWED_TAGS = new Set<string>([
  ...ALLOWED_HTML_TAGS,
  ...ALLOWED_SVG_TAGS,
  ...ALLOWED_MATHML_TAGS,
]);

const URL_ATTRS = new Set([
  "href",
  "xlink:href",
  "src",
  "action",
  "formaction",
  "poster",
  "background",
]);

function decodeEntitiesForSchemeCheck(raw: string): string {
  return raw
    .replace(/&#x([0-9a-f]+);?/gi, (_m, hex: string) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : "";
    })
    .replace(/&#([0-9]+);?/g, (_m, dec: string) => {
      const code = parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : "";
    })
    .replace(/[\u0000-\u001f\u007f\s]+/g, "")
    .toLowerCase();
}

export function isSafeMarkupUrl(raw: string, options?: { fragmentOnly?: boolean; allowDataImage?: boolean }): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  const normalized = decodeEntitiesForSchemeCheck(trimmed);
  if (options?.fragmentOnly) {
    return normalized.startsWith("#") && !normalized.includes(":");
  }
  if (normalized.startsWith("#")) return true;
  if (/^\/api\/assets\/[a-f0-9]{64}(?:\?token=[a-z0-9_.-]+)?$/i.test(trimmed)) return true;
  if (/^(?:\.\/|(?:\.\.\/)+)?assets\/[a-zA-Z0-9/_.-]+$/.test(trimmed)) {
    const subPath = trimmed.slice(trimmed.indexOf("assets/"));
    if (!subPath.includes("..")) return true;
  }
  if (options?.allowDataImage && /^data:image\/(?:png|jpeg|jpg|gif|webp|avif);base64,/i.test(normalized)) {
    return true;
  }
  if (/^(?:https?:|mailto:)/i.test(normalized)) {
    try {
      const parsed = new URL(trimmed);
      return parsed.protocol === "http:" || parsed.protocol === "https:" || parsed.protocol === "mailto:";
    } catch {
      return false;
    }
  }
  return false;
}

function sanitizeInlineStyle(raw: string): string | null {
  const normalized = decodeEntitiesForSchemeCheck(raw);
  if (
    normalized.includes("javascript:")
    || normalized.includes("vbscript:")
    || normalized.includes("expression(")
    || normalized.includes("behavior:")
    || normalized.includes("-moz-binding")
    || normalized.includes("@import")
  ) {
    return null;
  }
  // Allow url(#localId) inside SVG gradients/clips/filters, reject external or data: url(...)
  const urlMatches = raw.matchAll(/url\(\s*(['"]?)([^)'"]*)\1\s*\)/gi);
  for (const m of urlMatches) {
    const target = (m[2] || "").trim();
    if (!target.startsWith("#")) return null;
  }
  return raw;
}

function sanitizeElementTree(root: Element): void {
  const children = Array.from(root.childNodes);
  for (const node of children) {
    if (node.nodeType === 8 /* COMMENT_NODE */) {
      node.remove();
      continue;
    }
    if (node.nodeType !== 1 /* ELEMENT_NODE */) {
      continue;
    }
    const el = node as Element;
    const tag = el.localName.toLowerCase();

    if (DROP_SUBTREE_TAGS.has(tag)) {
      el.remove();
      continue;
    }

    if (!ALLOWED_TAGS.has(tag)) {
      // Unwrap unknown non-dangerous wrapper tags while still sanitizing their children
      sanitizeElementTree(el);
      const fragment = el.ownerDocument.createDocumentFragment();
      while (el.firstChild) {
        fragment.appendChild(el.firstChild);
      }
      el.replaceWith(fragment);
      continue;
    }

    const attrs = Array.from(el.attributes);
    for (const attr of attrs) {
      const name = attr.name.toLowerCase();
      if (name.startsWith("on") || name === "srcdoc" || name === "formaction") {
        el.removeAttribute(attr.name);
        continue;
      }
      if (name === "style") {
        const safeStyle = sanitizeInlineStyle(attr.value);
        if (safeStyle === null) {
          el.removeAttribute(attr.name);
        }
        continue;
      }
      if (URL_ATTRS.has(name)) {
        const isUse = tag === "use";
        const isImg = tag === "img" || tag === "image";
        if (!isSafeMarkupUrl(attr.value, { fragmentOnly: isUse, allowDataImage: isImg })) {
          el.removeAttribute(attr.name);
        }
        continue;
      }
      if (name === "srcset") {
        el.removeAttribute(attr.name);
        continue;
      }
    }

    if (tag === "a" && el.getAttribute("target") === "_blank") {
      el.setAttribute("rel", "noopener noreferrer");
    }

    sanitizeElementTree(el);
  }
}

function fallbackRegexSanitize(value: string): string {
  let clean = value;
  for (const tag of DROP_SUBTREE_TAGS) {
    const pairRe = new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?<\\/${tag}>`, "gi");
    const selfRe = new RegExp(`<${tag}\\b[^>]*\\/?>`, "gi");
    clean = clean.replace(pairRe, "").replace(selfRe, "");
  }
  return clean
    .replace(/\son[a-z0-9_-]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/\s(href|xlink:href|src)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi, (full, attr: string, d?: string, s?: string, u?: string) => {
      const val = d ?? s ?? u ?? "";
      return isSafeMarkupUrl(val, { allowDataImage: attr.toLowerCase() === "src" }) ? full : "";
    });
}

/**
 * Sanitize untrusted HTML / SVG / MathML string into safe serialized markup.
 * Uses DOMParser allowlist tree-walking whenever available, with a hardened fallback for non-DOM runtimes.
 */
export function sanitizeMarkup(value: string): string {
  if (!value) return "";
  if (typeof DOMParser !== "undefined") {
    try {
      const parser = new DOMParser();
      const doc = parser.parseFromString(`<div>${value}</div>`, "text/html");
      const wrapper = doc.body.firstElementChild;
      if (wrapper) {
        sanitizeElementTree(wrapper);
        return wrapper.innerHTML;
      }
    } catch {
      // Fall through to hardened fallback.
    }
  }
  return fallbackRegexSanitize(value);
}

/**
 * Safely render HTML / SVG / MathML into a live DOM container without innerHTML mXSS.
 * Prefers native Element.setHTML() when safe inline styles do not need preservation;
 * otherwise sanitizes via DOMParser allowlist tree-walking and inserts nodes via replaceChildren().
 */
export function setSafeMarkup(
  container: Element,
  markup: string,
  options?: { preserveSafeStyle?: boolean }
): void {
  if (!markup) {
    container.replaceChildren();
    return;
  }

  const maybeSetHtml = (container as Element & { setHTML?: (input: string) => void }).setHTML;
  if (!options?.preserveSafeStyle && typeof maybeSetHtml === "function") {
    maybeSetHtml.call(container, markup);
    return;
  }

  if (typeof DOMParser !== "undefined") {
    const parser = new DOMParser();
    const doc = parser.parseFromString(`<div>${markup}</div>`, "text/html");
    const wrapper = doc.body.firstElementChild;
    if (wrapper) {
      sanitizeElementTree(wrapper);
      const imported = Array.from(wrapper.childNodes).map((node) => container.ownerDocument.importNode(node, true));
      container.replaceChildren(...imported);
      return;
    }
  }

  container.textContent = "";
}
