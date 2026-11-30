type VNode = { type: string | Function; props: Record<string, unknown>; children: unknown[] };
let root: HTMLElement | null = null;
let currentComponent: Function | null = null;
let hookIndex = 0;
const hookValues = new Map<Function, unknown[]>();
const effectDeps = new Map<Function, unknown[][]>();

export function createElement(type: string | Function, props: Record<string, unknown> | null, ...children: unknown[]): VNode {
  return { type, props: props || {}, children };
}
export function useState<T>(initial: T): [T, (next: T | ((value: T) => T)) => void] {
  const component = currentComponent!; const values = hookValues.get(component) || []; const index = hookIndex++;
  if (!(index in values)) values[index] = initial;
  const setValue = (next: T | ((value: T) => T)) => { values[index] = typeof next === "function" ? (next as (value: T) => T)(values[index] as T) : next; hookValues.set(component, values); rerender(); };
  hookValues.set(component, values); return [values[index] as T, setValue];
}
export function useMemo<T>(factory: () => T, _deps: unknown[]): T { return factory(); }
export function useEffect(effect: () => void | (() => void), deps: unknown[] = []): void {
  const component = currentComponent!; const values = effectDeps.get(component) || []; const index = hookIndex++;
  const previous = values[index]; const changed = !previous || previous.length !== deps.length || deps.some((value, position) => !Object.is(value, previous[position]));
  values[index] = deps; effectDeps.set(component, values); if (changed) queueMicrotask(() => { effect(); });
}
export function createRoot(element: HTMLElement): { render(value: VNode): void } { root = element; return { render(value) { renderVNode(value); } }; }
let app: VNode | null = null;
function rerender(): void { if (app) renderVNode(app); }
function renderVNode(value: VNode): void {
  app = value; if (!root) return; currentComponent = typeof value.type === "function" ? value.type : null; hookIndex = 0;
  const node = toDom(value); root.replaceChildren(node); currentComponent = null;
}
function toDom(value: unknown): Node {
  if (value == null || value === false) return document.createTextNode("");
  if (typeof value === "string" || typeof value === "number") return document.createTextNode(String(value));
  const vnode = value as VNode;
  if (typeof vnode.type === "function") { const previous = currentComponent; currentComponent = vnode.type; hookIndex = 0; const child = vnode.type(vnode.props); const node = toDom(child); currentComponent = previous; return node; }
  const element = document.createElement(vnode.type); for (const [key, prop] of Object.entries(vnode.props)) { if (key === "children" || prop == null || prop === false) continue; if (key.startsWith("on") && typeof prop === "function") element.addEventListener(key.slice(2).toLowerCase(), prop as EventListener); else if (key === "className") element.setAttribute("class", String(prop)); else if (key === "checked" || key === "disabled") (element as HTMLInputElement).toggleAttribute(key, Boolean(prop)); else element.setAttribute(key, String(prop)); } vnode.children.flat(Infinity).forEach((child) => element.append(toDom(child))); return element;
}
