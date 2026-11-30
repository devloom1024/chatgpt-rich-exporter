"use strict";
(() => {
  // src/ui/react-runtime.ts
  var root = null;
  var currentComponent = null;
  var hookIndex = 0;
  var hookValues = /* @__PURE__ */ new Map();
  var effectDeps = /* @__PURE__ */ new Map();
  function createElement(type, props, ...children) {
    return { type, props: props || {}, children };
  }
  function useState(initial) {
    const component = currentComponent;
    const values = hookValues.get(component) || [];
    const index = hookIndex++;
    if (!(index in values)) values[index] = initial;
    const setValue = (next) => {
      values[index] = typeof next === "function" ? next(values[index]) : next;
      hookValues.set(component, values);
      rerender();
    };
    hookValues.set(component, values);
    return [values[index], setValue];
  }
  function useMemo(factory, _deps) {
    return factory();
  }
  function useEffect(effect, deps = []) {
    const component = currentComponent;
    const values = effectDeps.get(component) || [];
    const index = hookIndex++;
    const previous = values[index];
    const changed = !previous || previous.length !== deps.length || deps.some((value, position) => !Object.is(value, previous[position]));
    values[index] = deps;
    effectDeps.set(component, values);
    if (changed) queueMicrotask(() => {
      effect();
    });
  }
  function createRoot(element) {
    root = element;
    return { render(value) {
      renderVNode(value);
    } };
  }
  var app = null;
  function rerender() {
    if (app) renderVNode(app);
  }
  function renderVNode(value) {
    app = value;
    if (!root) return;
    currentComponent = typeof value.type === "function" ? value.type : null;
    hookIndex = 0;
    const node = toDom(value);
    root.replaceChildren(node);
    currentComponent = null;
  }
  function toDom(value) {
    if (value == null || value === false) return document.createTextNode("");
    if (typeof value === "string" || typeof value === "number") return document.createTextNode(String(value));
    const vnode = value;
    if (typeof vnode.type === "function") {
      const previous = currentComponent;
      currentComponent = vnode.type;
      hookIndex = 0;
      const child = vnode.type(vnode.props);
      const node = toDom(child);
      currentComponent = previous;
      return node;
    }
    const element = document.createElement(vnode.type);
    for (const [key, prop] of Object.entries(vnode.props)) {
      if (key === "children" || prop == null || prop === false) continue;
      if (key.startsWith("on") && typeof prop === "function") element.addEventListener(key.slice(2).toLowerCase(), prop);
      else if (key === "className") element.setAttribute("class", String(prop));
      else if (key === "checked" || key === "disabled") element.toggleAttribute(key, Boolean(prop));
      else element.setAttribute(key, String(prop));
    }
    vnode.children.flat(Infinity).forEach((child) => element.append(toDom(child)));
    return element;
  }

  // entrypoints/sidepanel/main.tsx
  var h = createElement;
  function activeTabMessage(message) {
    if (typeof chrome === "undefined" || !chrome.tabs) return Promise.resolve({ ok: false, errorCode: "CONTENT_DISCONNECTED" });
    return new Promise((resolve) => chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      const id = tabs[0]?.id;
      if (id == null) {
        resolve({ ok: false, errorCode: "CONTENT_DISCONNECTED" });
        return;
      }
      chrome.tabs.sendMessage(id, message, resolve);
    }));
  }
  function App() {
    const [response, setResponse] = useState(null);
    const [selected, setSelected] = useState([]);
    const [format, setFormat] = useState("markdown");
    const [notice, setNotice] = useState("");
    const [preview, setPreview] = useState("");
    const messages = useMemo(() => response?.messages || [], [response]);
    useEffect(() => {
      void activeTabMessage({ type: "GET_MESSAGES" }).then((value) => {
        if (value && typeof value === "object" && "messageIds" in value) setResponse(value);
        else setNotice("\u8BF7\u6253\u5F00 chatgpt.com \u7684\u5171\u4EAB\u5BF9\u8BDD\u9875\u9762");
      });
    }, []);
    const ids = response?.messageIds || [];
    const toggle = (id) => setSelected((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id]);
    useEffect(() => {
      if (!selected.length) {
        setPreview("");
        return;
      }
      void activeTabMessage({ type: "EXPORT_PREVIEW", selectedIds: selected, format }).then((value) => {
        if (value && typeof value === "object" && "content" in value) setPreview(String(value.content));
        else setNotice("\u9884\u89C8\u5931\u8D25\uFF0C\u8BF7\u5237\u65B0\u540E\u91CD\u8BD5");
      });
    }, [selected, format]);
    const download = async () => {
      const value = await activeTabMessage({ type: "EXPORT_DOWNLOAD", selectedIds: selected, format });
      if (!value || typeof value !== "object" || !value.ok) {
        setNotice("\u5BFC\u51FA\u5931\u8D25\uFF0C\u8BF7\u91CD\u8BD5");
        return;
      }
      const result = value;
      const url = URL.createObjectURL(new Blob([result.content], { type: result.mime }));
      chrome.downloads.download({ url, filename: `chatgpt-shared-conversation.${result.extension}`, saveAs: true }, () => URL.revokeObjectURL(url));
    };
    return h("main", { className: "panel" }, h("style", null, `body{margin:0;font:14px system-ui;color:#17202a;background:#f7f8fa}.panel{padding:16px}.toolbar{display:flex;gap:8px;align-items:center;margin:12px 0}.messages{display:grid;gap:8px}.message{background:#fff;border:1px solid #dde2e8;border-radius:8px;padding:10px}.preview{white-space:pre-wrap;background:#fff;border:1px solid #dde2e8;border-radius:8px;padding:12px;max-height:40vh;overflow:auto}.error{color:#b42318}`), h("h1", null, "\u5171\u4EAB\u5BF9\u8BDD\u5BFC\u51FA"), notice && h("p", { className: "error" }, notice), h("div", { className: "toolbar" }, h("button", { onClick: () => setSelected(ids) }, "\u5168\u9009"), h("button", { onClick: () => setSelected([]) }, "\u6E05\u7A7A"), h("select", { value: format, onChange: (event) => setFormat(event.target.value) }, h("option", { value: "markdown" }, "Markdown"), h("option", { value: "html" }, "HTML")), h("button", { disabled: !selected.length, onClick: download }, "\u5BFC\u51FA")), h("section", { className: "messages" }, ids.map((id, index) => h("label", { className: "message", key: id }, h("input", { type: "checkbox", checked: selected.includes(id), onChange: () => toggle(id) }), ` \u6D88\u606F ${index + 1} \xB7 ${id}`))), h("h2", null, "\u9884\u89C8"), h("pre", { className: "preview" }, preview || "\u8BF7\u9009\u62E9\u6D88\u606F"));
  }
  createRoot(document.getElementById("root")).render(h(App, null));
})();
//# sourceMappingURL=main.js.map
