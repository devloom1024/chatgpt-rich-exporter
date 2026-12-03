import type { InteractiveData } from "./contracts";

export type ExtractedSvgAsset = {
  path: string;
  markup: string;
};

export type ExtractedWidgetAsset = {
  id: string;
  title: string;
  path: string;
  data: InteractiveData;
};

export type MdxSplitResult = {
  markdown: string;
  usedComponents: string[];
  svgAssets: ExtractedSvgAsset[];
  widgetAssets: ExtractedWidgetAsset[];
};

type VNode = {
  tag: string;
  props: Record<string, unknown>;
  children: VChild[];
};

type VChild = VNode | string | number | boolean | null | undefined;

const INTERACTIVE_TAGS = new Set([
  "button",
  "slider",
  "checkbox",
  "radio",
  "radio-group",
  "input",
  "select",
  "segmented-control"
]);

const SVG_CAMEL_KEEP = new Set([
  "viewBox",
  "markerWidth",
  "markerHeight",
  "markerUnits",
  "refX",
  "refY",
  "gradientUnits",
  "gradientTransform",
  "patternUnits",
  "patternTransform",
  "preserveAspectRatio",
  "spreadMethod",
  "clipPathUnits",
  "stdDeviation"
]);

function isVNode(value: unknown): value is VNode {
  return Boolean(value && typeof value === "object" && "tag" in value && "children" in value);
}

function flattenChildren(children: unknown[]): VChild[] {
  const out: VChild[] = [];
  for (const child of children) {
    if (Array.isArray(child)) {
      out.push(...flattenChildren(child));
    } else if (child !== null && child !== undefined && child !== false && child !== true) {
      out.push(child as VChild);
    }
  }
  return out;
}

function splitTopLevelFragment(code: string): { preamble: string; expressions: string[] } | null {
  const marker = "return __dil.jsx(__dil.Fragment,null,";
  const retIdx = code.indexOf(marker);
  if (retIdx < 0) return null;

  // Find start of root arrow body: DIL.render(__dil.jsx(()=>{
  const bodyMarker = "DIL.render(__dil.jsx(()=>{";
  const bodyIdx = code.indexOf(bodyMarker);
  if (bodyIdx < 0 || bodyIdx > retIdx) return null;

  const preamble = code.slice(bodyIdx + bodyMarker.length, retIdx);
  let i = retIdx + marker.length;
  let paren = 1;
  let brace = 0;
  let bracket = 0;
  let inStr: string | null = null;
  let esc = false;
  let start = i;
  const expressions: string[] = [];

  for (; i < code.length && paren > 0; i += 1) {
    const ch = code[i];
    if (inStr) {
      if (esc) { esc = false; continue; }
      if (ch === "\\") { esc = true; continue; }
      if (ch === inStr) { inStr = null; continue; }
      continue;
    }
    if (ch === "\"" || ch === "'" || ch === "`") { inStr = ch; continue; }
    if (ch === "(") paren += 1;
    else if (ch === ")") {
      paren -= 1;
      if (paren === 0) {
        const tail = code.slice(start, i).trim();
        if (tail) expressions.push(tail);
        break;
      }
    } else if (ch === "{") brace += 1;
    else if (ch === "}") brace -= 1;
    else if (ch === "[") bracket += 1;
    else if (ch === "]") bracket -= 1;
    else if (ch === "," && paren === 1 && brace === 0 && bracket === 0) {
      const expr = code.slice(start, i).trim();
      if (expr) expressions.push(expr);
      start = i + 1;
    }
  }

  return expressions.length ? { preamble, expressions } : null;
}

function evaluateDilToVNodes(interactive: InteractiveData): VChild[] | null {
  if (!interactive.code) return null;
  const constants = interactive.constants || {};
  const appData = interactive.appData || {};
  let rootFactory: (() => unknown) | null = null;

  const DIL = {
    render(element: unknown) {
      if (typeof element === "function") {
        rootFactory = element as () => unknown;
      } else if (isVNode(element) && typeof (element.props as { __factory?: unknown }).__factory === "function") {
        rootFactory = (element.props as { __factory: () => unknown }).__factory;
      }
    },
    useState<T>(initial: T | (() => T)) {
      const val = typeof initial === "function" ? (initial as () => T)() : initial;
      return [val, () => undefined] as const;
    },
    useMemo<T>(fn: () => T) { return fn(); },
    useEffect() {},
    useCallback<T>(fn: T) { return fn; },
    useRef<T>(initial: T) { return { current: initial }; },
    useConstants() { return constants; },
    useAppData<T = unknown>(selector?: (data: Record<string, unknown>) => T) {
      return typeof selector === "function" ? selector(appData) : appData;
    }
  };

  const makeComp = (name: string) => {
    const fn = (props: Record<string, unknown> | null, ...children: unknown[]): VNode => ({
      tag: name,
      props: props || {},
      children: flattenChildren(children)
    });
    (fn as { __compName?: string }).__compName = name;
    return fn;
  };

  const createVNode = (type: unknown, props: Record<string, unknown> | null, ...children: unknown[]): VNode => {
    if (typeof type === "function") {
      const compName = (type as { __compName?: string }).__compName;
      if (compName) {
        return { tag: compName, props: props || {}, children: flattenChildren(children) };
      }
      return { tag: "__factory__", props: { ...(props || {}), __factory: type }, children: flattenChildren(children) };
    }
    return {
      tag: typeof type === "string" ? type : "__fragment__",
      props: props || {},
      children: flattenChildren(children)
    };
  };

  const __dil = {
    Fragment: "__fragment__",
    jsx: createVNode,
    jsxs: createVNode
  };

  const GenUI = { openUrl() {} };
  const builtIns = ["Link", "FileCite", "AsyncImage", "AsyncImageGroup"];
  const extras = (interactive.requiredComponents || []).filter(
    (name) => /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(name) && !builtIns.includes(name)
  );

  const paramNames = [
    "DIL", "__dil", "GenUI",
    ...builtIns,
    ...extras,
    "window", "document", "fetch", "XMLHttpRequest", "localStorage", "sessionStorage"
  ];
  const paramValues = [
    DIL, __dil, GenUI,
    ...builtIns.map(makeComp),
    ...extras.map(makeComp),
    undefined, undefined, undefined, undefined, undefined, undefined
  ];

  const runner = new Function(...paramNames, interactive.code);
  runner(...paramValues);
  if (!rootFactory) return null;

  const tree = (rootFactory as () => unknown)();
  if (isVNode(tree) && tree.tag === "__fragment__") {
    return tree.children;
  }
  return tree != null ? [tree as VChild] : [];
}

function hasInteractiveDescendant(node: VChild): boolean {
  if (!isVNode(node)) return false;
  if (INTERACTIVE_TAGS.has(node.tag)) return true;
  return node.children.some(hasInteractiveDescendant);
}

function findFirstNode(node: VChild, predicate: (n: VNode) => boolean): VNode | undefined {
  if (!isVNode(node)) return undefined;
  if (predicate(node)) return node;
  for (const child of node.children) {
    const hit = findFirstNode(child, predicate);
    if (hit) return hit;
  }
  return undefined;
}

function plainTextOf(node: VChild): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (!isVNode(node)) return "";
  return node.children.map(plainTextOf).join("");
}

function escapeMdxText(value: string): string {
  return value.replace(/([{}<>])/g, "\\$1");
}

function resolveComponentState(appData: Record<string, unknown> | undefined, props: Record<string, unknown>): Record<string, unknown> | undefined {
  const opGenui = appData?.opGenui && typeof appData.opGenui === "object"
    ? appData.opGenui as Record<string, unknown>
    : undefined;
  const results = opGenui?.componentResults && typeof opGenui.componentResults === "object"
    ? opGenui.componentResults as Record<string, Record<string, unknown>>
    : undefined;
  const id = typeof props.__resolutionId === "string" ? props.__resolutionId : "";
  const entry = id && results ? results[id] : undefined;
  return entry?.state && typeof entry.state === "object" ? entry.state as Record<string, unknown> : undefined;
}

function extractResolvedImages(state?: Record<string, unknown>): Array<{ src: string; title: string; sourceUrl?: string }> {
  const raw = Array.isArray(state?.images) ? state.images : [];
  return raw
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
    .map((item) => {
      const src = String(item.content_url || item.original_content_url || item.thumbnail_url || "").trim();
      const title = String(item.title || item.image_search_query || "").trim();
      const sourceUrl = typeof item.url === "string" && /^https?:\/\//i.test(item.url) ? item.url : undefined;
      return { src, title, ...(sourceUrl ? { sourceUrl } : {}) };
    })
    .filter((item) => Boolean(item.src));
}

function serializeSvgAttr(name: string): string {
  if (SVG_CAMEL_KEEP.has(name)) return name;
  return name.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function serializeSvgNode(node: VChild, isRoot = false): string {
  if (typeof node === "string" || typeof node === "number") return escapeXml(String(node));
  if (!isVNode(node)) return "";
  if (node.tag === "__fragment__") return node.children.map((c) => serializeSvgNode(c, false)).join("");

  const attrs: string[] = [];
  if (isRoot && !("xmlns" in node.props)) {
    attrs.push('xmlns="http://www.w3.org/2000/svg"');
  }
  for (const [key, val] of Object.entries(node.props)) {
    if (key === "key" || key === "className" || key === "style" || val == null || typeof val === "function" || typeof val === "object") continue;
    const attrName = serializeSvgAttr(key);
    attrs.push(`${attrName}="${escapeXml(String(val))}"`);
  }
  const attrStr = attrs.length ? ` ${attrs.join(" ")}` : "";
  const themeStyle = isRoot
    ? "<style>svg{color:#0d0d0d;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',system-ui,sans-serif}@media(prefers-color-scheme:dark){svg{color:#ededed}}</style>"
    : "";
  const inner = themeStyle + node.children.map((c) => serializeSvgNode(c, false)).join("");
  if (!inner) return `<${node.tag}${attrStr}/>`;
  return `<${node.tag}${attrStr}>${inner}</${node.tag}>`;
}

function renderInlineMarkdown(
  node: VChild,
  appData: Record<string, unknown> | undefined,
  usedComponents: Set<string>
): string {
  if (typeof node === "string" || typeof node === "number") return escapeMdxText(String(node));
  if (!isVNode(node)) return "";

  switch (node.tag) {
    case "__fragment__":
      return node.children.map((c) => renderInlineMarkdown(c, appData, usedComponents)).join("");
    case "bold": {
      const inner = node.children.map((c) => renderInlineMarkdown(c, appData, usedComponents)).join("").trim();
      return inner ? `**${inner}**` : "";
    }
    case "italic": {
      const inner = node.children.map((c) => renderInlineMarkdown(c, appData, usedComponents)).join("").trim();
      return inner ? `*${inner}*` : "";
    }
    case "code": {
      const raw = plainTextOf(node);
      return raw ? `\`${raw.replace(/`/g, "\\`")}\`` : "";
    }
    case "math": {
      const raw = typeof node.props.value === "string" ? node.props.value : plainTextOf(node);
      usedComponents.add("Formula");
      return `<Formula value={${JSON.stringify(raw)}} display="inline" />`;
    }
    case "FileCite": {
      const state = resolveComponentState(appData, node.props);
      const payload = state?.file_action_payload && typeof state.file_action_payload === "object"
        ? state.file_action_payload as Record<string, unknown>
        : undefined;
      const name = String(state?.file_name || payload?.file_name || node.props.ref_id || "参考文件");
      const pStart = payload?.page_range_start;
      const pEnd = payload?.page_range_end;
      const pages = pStart != null ? (pEnd != null && pEnd !== pStart ? `${pStart}-${pEnd}` : String(pStart)) : "";
      usedComponents.add("FileCite");
      return pages
        ? `<FileCite name={${JSON.stringify(name)}} pages={${JSON.stringify(pages)}} />`
        : `<FileCite name={${JSON.stringify(name)}} />`;
    }
    case "Link": {
      const state = resolveComponentState(appData, node.props);
      const url = String(state?.url || node.props.url || "");
      const title = String(state?.title || node.props.title || url || "链接");
      if (/^https?:\/\//i.test(url)) {
        return `[${title.replace(/[\[\]]/g, "\\$&")}](${url})`;
      }
      return `\`${title}\``;
    }
    case "icon":
      return "";
    default:
      return node.children.map((c) => renderInlineMarkdown(c, appData, usedComponents)).join("");
  }
}

function renderStaticBlockMarkdown(
  node: VChild,
  appData: Record<string, unknown> | undefined,
  usedComponents: Set<string>
): string {
  if (typeof node === "string" || typeof node === "number") {
    const text = escapeMdxText(String(node)).trim();
    return text;
  }
  if (!isVNode(node)) return "";

  switch (node.tag) {
    case "__fragment__":
      return node.children.map((c) => renderStaticBlockMarkdown(c, appData, usedComponents)).filter(Boolean).join("\n\n");
    case "title": {
      const size = String(node.props.size || "md");
      const hashes = size === "2xl" || size === "xl" ? "#" : size === "lg" ? "##" : "###";
      const text = node.children.map((c) => renderInlineMarkdown(c, appData, usedComponents)).join("").trim();
      return text ? `${hashes} ${text}` : "";
    }
    case "caption": {
      const text = node.children.map((c) => renderInlineMarkdown(c, appData, usedComponents)).join("").trim();
      return text ? `> ${text}` : "";
    }
    case "text": {
      const text = node.children.map((c) => renderInlineMarkdown(c, appData, usedComponents)).join("").trim();
      return text;
    }
    case "divider":
      return "---";
    case "code-block": {
      const raw = plainTextOf(node);
      return `\`\`\`\n${raw}\n\`\`\``;
    }
    case "math": {
      const raw = typeof node.props.value === "string" ? node.props.value : plainTextOf(node);
      usedComponents.add("Formula");
      return `<Formula value={${JSON.stringify(raw)}} display=${JSON.stringify(node.props.block ? "block" : "inline")} />`;
    }
    case "list": {
      const ordered = node.props.marker === "number" || node.props.marker === "decimal" || node.props.ordered === true;
      return node.children
        .filter((c): c is VNode => isVNode(c) && c.tag === "list-item")
        .map((item, idx) => {
          const line = item.children.map((c) => renderInlineMarkdown(c, appData, usedComponents)).join("").trim();
          return line ? `${ordered ? `${idx + 1}.` : "-"} ${line}` : "";
        })
        .filter(Boolean)
        .join("\n");
    }
    case "table": {
      const rows = node.children.filter((c): c is VNode => isVNode(c) && c.tag === "table-row");
      if (!rows.length) return "";
      const matrix = rows.map((row) =>
        row.children
          .filter((c): c is VNode => isVNode(c) && c.tag === "table-cell")
          .map((cell) =>
            cell.children
              .map((c) => renderInlineMarkdown(c, appData, usedComponents))
              .join("")
              .replace(/\r?\n/g, " ")
              .replace(/\|/g, "\\|")
              .trim()
          )
      );
      if (!matrix.length || !matrix[0]?.length) return "";
      const colCount = Math.max(...matrix.map((r) => r.length));
      const padRow = (r: string[]) => Array.from({ length: colCount }, (_, idx) => r[idx] || "");
      const header = padRow(matrix[0]);
      const sep = Array.from({ length: colCount }, () => "---");
      const body = matrix.slice(1).map(padRow);
      return [
        `| ${header.join(" | ")} |`,
        `| ${sep.join(" | ")} |`,
        ...body.map((r) => `| ${r.join(" | ")} |`)
      ].join("\n");
    }
    case "AsyncImage": {
      const state = resolveComponentState(appData, node.props);
      const imgs = extractResolvedImages(state);
      const first = imgs[0];
      if (!first) return "";
      const alt = (first.title || String(node.props.query || "")).replace(/[\[\]\r\n]/g, " ").trim();
      return `![${alt}](${first.src})`;
    }
    case "AsyncImageGroup": {
      const state = resolveComponentState(appData, node.props);
      const imgs = extractResolvedImages(state);
      if (!imgs.length) return "";
      const layout = String(state?.layout || node.props.layout || "bento");
      usedComponents.add("ImageGallery");
      return `<ImageGallery layout={${JSON.stringify(layout)}} images={${JSON.stringify(imgs)}} />`;
    }
    case "FileCite":
    case "Link":
      return renderInlineMarkdown(node, appData, usedComponents);
    case "box":
    case "row": {
      const inner = node.children.map((c) => renderStaticBlockMarkdown(c, appData, usedComponents)).filter(Boolean).join("\n\n");
      if (!inner) return "";
      if (node.tag === "box" && node.props.border) {
        return inner.split("\n").map((line) => (line.trim() ? `> ${line}` : ">")).join("\n");
      }
      return inner;
    }
    default:
      return node.children.map((c) => renderStaticBlockMarkdown(c, appData, usedComponents)).filter(Boolean).join("\n\n");
  }
}

function tryRenderImageGrid(
  gridNode: VNode,
  appData: Record<string, unknown> | undefined,
  usedComponents: Set<string>
): string | null {
  const gridItems = gridNode.children.filter((c): c is VNode => isVNode(c) && c.tag === "grid-item");
  if (!gridItems.length) return null;
  const parsedItems: Array<{ src: string; title?: string; caption?: string; aspectRatio?: string }> = [];

  for (const item of gridItems) {
    const imgNode = findFirstNode(item, (n) => n.tag === "AsyncImage");
    if (!imgNode) return null;
    const state = resolveComponentState(appData, imgNode.props);
    const first = extractResolvedImages(state)[0];
    if (!first) return null;
    const textNode = findFirstNode(item, (n) => n.tag === "text" || n.tag === "title");
    const captionNode = findFirstNode(item, (n) => n.tag === "caption");
    const aspectRatio = String(imgNode.props.aspectRatio || state?.frame_aspect_ratio || "4:3");
    parsedItems.push({
      src: first.src,
      ...(textNode ? { title: plainTextOf(textNode).trim() } : {}),
      ...(captionNode ? { caption: plainTextOf(captionNode).trim() } : {}),
      aspectRatio
    });
  }

  const columns = typeof gridNode.props.columns === "number" ? gridNode.props.columns : 3;
  usedComponents.add("ImageGrid");
  return `<ImageGrid columns={${columns}} items={${JSON.stringify(parsedItems)}} />`;
}

function pruneConstantsForExpression(
  preamble: string,
  expr: string,
  constants: Record<string, unknown> | undefined
): Record<string, unknown> {
  if (!constants) return {};
  const combined = `${preamble}\n${expr}`;
  const refs = new Set<string>();
  const matches = combined.matchAll(/__dilConstants\["([^"]+)"\]/g);
  for (const m of matches) {
    if (m[1]) refs.add(m[1]);
  }
  const subset: Record<string, unknown> = {};
  for (const key of refs) {
    if (key in constants) subset[key] = constants[key];
  }
  return subset;
}

function buildWidgetCode(preamble: string, expr: string): string {
  return `function __dilSafe(evaluate,failureValue){try{return evaluate()}catch{return failureValue}}\n\nDIL.render(__dil.jsx(()=>{${preamble}\nreturn (${expr});}));`;
}

export function splitDilToIdiomaticMdx(
  messageId: string,
  interactive: InteractiveData
): MdxSplitResult | null {
  if (!interactive.code) return null;
  const split = splitTopLevelFragment(interactive.code);
  if (!split) return null;

  let vnodes: VChild[] | null = null;
  try {
    vnodes = evaluateDilToVNodes(interactive);
  } catch {
    return null;
  }
  if (!vnodes || vnodes.length !== split.expressions.length) return null;

  const safePrefix = messageId.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 16);
  const usedComponents = new Set<string>();
  const svgAssets: ExtractedSvgAsset[] = [];
  const widgetAssets: ExtractedWidgetAsset[] = [];
  const chunks: string[] = [];

  for (let i = 0; i < vnodes.length; i += 1) {
    const node = vnodes[i];
    const expr = split.expressions[i];
    if (!node || !expr) continue;

    if (isVNode(node) && node.tag === "grid" && !hasInteractiveDescendant(node)) {
      const gridMdx = tryRenderImageGrid(node, interactive.appData, usedComponents);
      if (gridMdx) {
        chunks.push(gridMdx);
        continue;
      }
    }

    // Check if this top-level node is a <card> or interactive <box>/<grid>
    const isInteractive = hasInteractiveDescendant(node);
    const isCard = isVNode(node) && node.tag === "card";

    if (isInteractive) {
      const widgetNum = widgetAssets.length + 1;
      const widgetId = `${safePrefix}-widget-${widgetNum}`;
      const widgetPath = `assets/widgets/${widgetId}.json`;
      const titleNode = findFirstNode(node, (n) => n.tag === "title");
      const title = titleNode ? plainTextOf(titleNode).trim() : `交互组件 ${widgetNum}`;
      const widgetData: InteractiveData = {
        kind: "dil",
        code: buildWidgetCode(split.preamble, expr),
        constants: pruneConstantsForExpression(split.preamble, expr, interactive.constants),
        ...(interactive.requiredComponents?.length ? { requiredComponents: interactive.requiredComponents } : {}),
        ...(interactive.appData ? { appData: interactive.appData } : {})
      };
      widgetAssets.push({ id: widgetId, title, path: widgetPath, data: widgetData });
      usedComponents.add("InteractiveWidget");
      chunks.push(`<InteractiveWidget id={${JSON.stringify(widgetId)}} title={${JSON.stringify(title)}} src={${JSON.stringify(widgetPath)}} />`);
      continue;
    }

    if (isCard) {
      const svgNode = findFirstNode(node, (n) => n.tag === "svg");
      if (svgNode) {
        const svgNum = svgAssets.length + 1;
        const svgPath = `assets/svg/${safePrefix}-diagram-${svgNum}.svg`;
        const markup = serializeSvgNode(svgNode, true);
        svgAssets.push({ path: svgPath, markup });
        const captionNode = findFirstNode(node, (n) => n.tag === "caption");
        const titleNode = findFirstNode(node, (n) => n.tag === "title");
        const alt = (captionNode ? plainTextOf(captionNode) : titleNode ? plainTextOf(titleNode) : `示意图 ${svgNum}`)
          .replace(/[\[\]\r\n]/g, " ")
          .trim();
        const extraLines: string[] = [];
        if (titleNode && captionNode) {
          extraLines.push(`### ${plainTextOf(titleNode).trim()}`);
        }
        extraLines.push(`![${alt}](${svgPath})`);
        chunks.push(extraLines.join("\n\n"));
        continue;
      }

      // Non-SVG static card -> render cleanly as Markdown blockquote / content
      const cardMd = node.children
        .map((c) => renderStaticBlockMarkdown(c, interactive.appData, usedComponents))
        .filter(Boolean)
        .join("\n\n");
      if (cardMd) {
        chunks.push(cardMd.split("\n").map((line) => (line.trim() ? `> ${line}` : ">")).join("\n"));
      }
      continue;
    }

    // Pure Markdown / static content
    const md = renderStaticBlockMarkdown(node, interactive.appData, usedComponents);
    if (md) chunks.push(md);
  }

  return {
    markdown: chunks.join("\n\n"),
    usedComponents: Array.from(usedComponents),
    svgAssets,
    widgetAssets
  };
}
