"use strict";
(() => {
  // src/core/render.ts
  var roleLabel = (message) => message.role === "user" || message.role === "assistant" || message.role === "system" ? message.role : "\u672A\u77E5\u89D2\u8272";
  var visibleFallback = (value) => value || "\u6682\u4E0D\u652F\u6301\u7684\u7EC4\u4EF6";
  var safeUrl = (value) => {
    try {
      const url = new URL(value);
      return ["http:", "https:", "mailto:"].includes(url.protocol) ? value : "";
    } catch {
      return "";
    }
  };
  var mdCell = (value) => value.replace(/\|/g, "\\|").replace(/[\r\n]+/g, " ");
  var htmlEscape = (value) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  function markdownBlock(block) {
    switch (block.type) {
      case "text":
        return block.value;
      case "table": {
        const header = block.headers.length ? block.headers : (block.rows[0] || []).map(() => "");
        const rows = block.headers.length ? block.rows : block.rows.slice(1);
        return [`| ${header.map(mdCell).join(" | ")} |`, `| ${header.map(() => "---").join(" | ")} |`, ...rows.map((row) => `| ${header.map((_, index) => mdCell(row[index] || "")).join(" | ")} |`)].join("\n");
      }
      case "formula":
        return block.value;
      case "image":
        return `![${block.alt || ""}](${safeUrl(block.src) || ""})`;
      case "link": {
        const url = safeUrl(block.href);
        return url ? `[${block.label}](${url})` : block.label || block.href;
      }
      case "unknown":
        return visibleFallback(block.fallback);
    }
  }
  function renderMarkdown(messages) {
    return messages.map((message) => `## ${roleLabel(message)}

${message.blocks.map(markdownBlock).filter(Boolean).join("\n\n")}`).filter(Boolean).join("\n\n");
  }
  function htmlBlock(block) {
    switch (block.type) {
      case "text":
        return `<p>${htmlEscape(block.value).replace(/\r?\n/g, "<br>\n")}</p>`;
      case "table":
        return `<table><thead><tr>${block.headers.map((cell) => `<th>${htmlEscape(cell)}</th>`).join("")}</tr></thead><tbody>${block.rows.map((row) => `<tr>${row.map((cell) => `<td>${htmlEscape(cell)}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
      case "formula":
        return `<code class="formula" data-display="${block.display}">${htmlEscape(block.value)}</code>`;
      case "image":
        return `<img src="${htmlEscape(safeUrl(block.src))}" alt="${htmlEscape(block.alt || "")}">`;
      case "link": {
        const url = safeUrl(block.href);
        return url ? `<a href="${htmlEscape(url)}" target="_blank" rel="noopener noreferrer">${htmlEscape(block.label)}</a>` : `<span>${htmlEscape(block.label || block.href)}</span>`;
      }
      case "unknown":
        return `<p class="unknown-component">${htmlEscape(visibleFallback(block.fallback))} <small>\uFF08\u672A\u77E5\u7EC4\u4EF6\uFF09</small></p>`;
    }
  }
  function renderHtml(messages) {
    const body = messages.map((message) => `<article data-message-id="${htmlEscape(message.id)}"><h2>${htmlEscape(roleLabel(message))}</h2>${message.blocks.map(htmlBlock).join("")}</article>`).join("\n");
    return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>\u5171\u4EAB\u5BF9\u8BDD\u5BFC\u51FA</title></head><body>${body}</body></html>`;
  }
  function render(_messages, format) {
    return format === "markdown" ? renderMarkdown(_messages) : renderHtml(_messages);
  }

  // src/core/export.ts
  function exportSelected(messages, selectedIds, format) {
    if (selectedIds.length === 0) return { ok: false, errorCode: "NO_SELECTION" };
    if (format !== "markdown" && format !== "html") {
      return { ok: false, errorCode: "UNSUPPORTED_FORMAT" };
    }
    const selected = messages.filter((message) => selectedIds.includes(message.id));
    const hasVisibleContent = selected.some((message) => message.blocks.some((block) => {
      switch (block.type) {
        case "text":
        case "formula":
          return Boolean(block.value.trim());
        case "link":
          return Boolean((block.label || block.href).trim());
        case "image":
          return Boolean(block.src.trim());
        case "table":
          return block.headers.length > 0 || block.rows.length > 0;
        case "unknown":
          return Boolean(block.fallback.trim());
      }
    }));
    if (!hasVisibleContent) return { ok: false, errorCode: "EMPTY_EXPORT" };
    const content = render(selected, format);
    if (!content.trim()) return { ok: false, errorCode: "EMPTY_EXPORT" };
    return format === "markdown" ? { ok: true, content, mime: "text/markdown;charset=utf-8", extension: "md" } : { ok: true, content, mime: "text/html;charset=utf-8", extension: "html" };
  }

  // src/core/page.ts
  function identifyPage(_url) {
    try {
      const parsed = new URL(_url);
      const supported = parsed.protocol === "https:" && parsed.hostname === "chatgpt.com" && /^\/share\/[^/]+(?:\/)?$/.test(parsed.pathname);
      return supported ? { supported: true, message: "" } : { supported: false, errorCode: "UNSUPPORTED_PAGE", message: "\u8BF7\u6253\u5F00 chatgpt.com \u7684\u5171\u4EAB\u5BF9\u8BDD\u9875\u9762" };
    } catch {
      return { supported: false, errorCode: "UNSUPPORTED_PAGE", message: "\u8BF7\u6253\u5F00 chatgpt.com \u7684\u5171\u4EAB\u5BF9\u8BDD\u9875\u9762" };
    }
  }

  // src/core/parser.ts
  function parsePage(input) {
    if (!identifyPage(input.url).supported) return { source: "none", messages: [], errorCode: "NO_MESSAGES" };
    try {
      const embedded = parseEmbeddedJson(input.document);
      if (embedded.length) return { source: "embedded-json", messages: embedded };
      const dom = parseDom(input.document);
      return dom.length ? { source: "dom", messages: dom } : { source: "none", messages: [], errorCode: "NO_MESSAGES" };
    } catch {
      return { source: "none", messages: [], errorCode: "PARSE_FAILED" };
    }
  }
  function parseEmbeddedJson(document2) {
    for (const node of Array.from(document2.querySelectorAll('script[type="application/json"], script[type="application/ld+json"]'))) {
      try {
        const value = JSON.parse(node.textContent ?? "");
        const messages = normalizeMessages(findMessageArrays(value));
        if (messages.length) return messages;
      } catch {
      }
    }
    return [];
  }
  function parseDom(document2) {
    const selectors = [
      "[data-message-id]",
      "[data-message-author-role]",
      "[data-role][data-message-id]",
      "article[data-role]"
    ].join(",");
    const seen = /* @__PURE__ */ new Set();
    const messages = [];
    for (const element of Array.from(document2.querySelectorAll(selectors))) {
      if (seen.has(element) || !isVisible(element)) continue;
      const id = element.getAttribute("data-message-id") || element.getAttribute("data-testid")?.replace(/^conversation-turn-/, "") || void 0;
      const role = roleFrom(element.getAttribute("data-role") || element.getAttribute("data-message-author-role") || element.getAttribute("aria-label"));
      const blocks = blocksFromDom(element);
      if (!blocks.length) continue;
      const message = makeMessage({ id, role, blocks, index: messages.length });
      if (messages.some((existing) => existing.id === message.id)) continue;
      messages.push(message);
      seen.add(element);
    }
    return messages;
  }
  function findMessageArrays(value) {
    const found = [];
    const visit = (candidate, depth) => {
      if (depth > 12 || candidate === null || typeof candidate !== "object") return;
      if (Array.isArray(candidate)) {
        if (candidate.some(isMessageLike)) found.push(candidate);
        candidate.forEach((item) => visit(item, depth + 1));
        return;
      }
      for (const [key, child] of Object.entries(candidate)) {
        if (key === "messages" && Array.isArray(child) && child.some(isMessageLike)) found.push(child);
        visit(child, depth + 1);
      }
    };
    visit(value, 0);
    return found;
  }
  function isMessageLike(value) {
    if (!value || typeof value !== "object" || Array.isArray(value)) return false;
    const record = value;
    const content = record.content ?? record.message ?? record.blocks ?? record.parts ?? record.text;
    return typeof record.role === "string" || typeof record.author === "object" || typeof content === "string" || Array.isArray(content) || content !== null && typeof content === "object";
  }
  function normalizeMessages(arrays) {
    const messages = [];
    const ids = /* @__PURE__ */ new Set();
    for (const array of arrays) {
      for (const value of array) {
        if (!isMessageLike(value)) continue;
        const record = value;
        const blocks = blocksFromJson(record);
        if (!blocks.length) continue;
        const message = makeMessage({
          id: stringValue(record.id) || stringValue(record.message_id) || stringValue(record.uuid),
          role: roleFrom(stringValue(record.role) || stringValue(record.author?.role)),
          blocks,
          index: messages.length
        });
        if (ids.has(message.id)) continue;
        ids.add(message.id);
        messages.push(message);
      }
      if (messages.length) return messages;
    }
    return messages;
  }
  function makeMessage(input) {
    return {
      id: input.id || `local-${input.index}-${stableBlockKey(input.blocks)}`,
      role: input.role,
      label: input.role === "unknown" ? "\u672A\u77E5\u89D2\u8272" : input.role,
      blocks: input.blocks,
      order: input.index
    };
  }
  function blocksFromJson(record) {
    const content = record.content ?? record.message ?? record.blocks ?? record.parts ?? record.text;
    const blocks = [];
    if (typeof content === "string") blocks.push({ type: "text", value: content });
    else if (Array.isArray(content)) content.forEach((item) => appendJsonBlock(blocks, item));
    else if (content && typeof content === "object") {
      const object = content;
      const parts = object.parts ?? object.content ?? object.blocks;
      if (Array.isArray(parts)) parts.forEach((item) => appendJsonBlock(blocks, item));
      else if (typeof object.text === "string") blocks.push({ type: "text", value: object.text });
    }
    return cleanBlocks(blocks);
  }
  function appendJsonBlock(blocks, item) {
    if (typeof item === "string") {
      if (item.trim()) blocks.push({ type: "text", value: item });
      return;
    }
    if (!item || typeof item !== "object") return;
    const object = item;
    const type = stringValue(object.type) || stringValue(object.kind) || stringValue(object.component);
    const text = stringValue(object.text) || stringValue(object.value) || stringValue(object.content);
    if (type === "table" && Array.isArray(object.rows)) {
      const headers = Array.isArray(object.headers) ? object.headers.map(stringifyCell) : [];
      const rows = object.rows.filter(Array.isArray).map((row) => row.map(stringifyCell));
      blocks.push({ type: "table", headers, rows });
      return;
    }
    if (type === "image" || object.src || object.image_url) {
      blocks.push({ type: "image", src: stringValue(object.src) || stringValue(object.image_url), alt: stringValue(object.alt) });
      return;
    }
    if (type === "link" || object.href || object.url) {
      blocks.push({ type: "link", href: stringValue(object.href) || stringValue(object.url), label: stringValue(object.label) || text });
      return;
    }
    if (type === "formula" || object.latex) {
      blocks.push({ type: "formula", value: stringValue(object.value) || stringValue(object.latex), display: object.display === "block" ? "block" : "inline" });
      return;
    }
    if (text.trim()) blocks.push({ type: "text", value: text });
    else if (type) blocks.push({ type: "unknown", component: type, fallback: stringValue(object.fallback) });
  }
  function blocksFromDom(element) {
    const blocks = [];
    const clone = element.cloneNode(true);
    clone.querySelectorAll("script,style,template").forEach((node) => node.remove());
    clone.querySelectorAll("img").forEach((img) => blocks.push({ type: "image", src: img.getAttribute("src") || "", alt: img.getAttribute("alt") || "" }));
    clone.querySelectorAll("a[href]").forEach((link) => blocks.push({ type: "link", href: link.getAttribute("href") || "", label: link.textContent?.trim() || "" }));
    clone.querySelectorAll("table").forEach((table) => {
      const rows = Array.from(table.querySelectorAll("tr")).map((row) => Array.from(row.querySelectorAll("th,td")).map((cell) => cell.textContent?.trim() || ""));
      const headers = rows.shift() || [];
      if (table.querySelector("th") && (rows.length || headers.length)) blocks.push({ type: "table", headers, rows });
      else if (table.textContent?.trim()) blocks.push({ type: "unknown", component: "table", fallback: "\u8868\u683C\u6682\u4E0D\u652F\u6301" });
    });
    clone.querySelectorAll(".math-inline,[data-formula],code.formula").forEach((formula) => blocks.push({ type: "formula", value: formula.textContent || "", display: formula.classList.contains("math-inline") ? "inline" : "block" }));
    const text = clone.textContent?.trim() || "";
    if (text) blocks.unshift({ type: "text", value: text });
    return cleanBlocks(blocks);
  }
  function cleanBlocks(blocks) {
    return blocks.filter((block) => block.type !== "text" || block.value.trim() || blocks.length === 1);
  }
  function stableBlockKey(blocks) {
    return blocks.map((block) => `${block.type}:${block.type === "text" ? block.value : JSON.stringify(block)}`).join("|").slice(0, 64).replace(/[^\w-]+/g, "-");
  }
  function isVisible(element) {
    const html = element;
    return !element.hasAttribute("hidden") && html.getAttribute("aria-hidden") !== "true" && html.style?.display !== "none";
  }
  function roleFrom(value) {
    const role = (value || "").toLowerCase();
    return role === "user" || role === "assistant" || role === "system" ? role : "unknown";
  }
  function stringValue(value) {
    return typeof value === "string" ? value : value == null ? "" : typeof value === "number" || typeof value === "boolean" ? String(value) : "";
  }
  function stringifyCell(value) {
    return typeof value === "string" ? value : value == null ? "" : JSON.stringify(value);
  }

  // src/core/panel.ts
  function getMessagesResponse(url, title, source, messages) {
    return {
      url,
      title,
      source,
      summaries: messages.map(({ id, role, label, order }) => ({ id, role, label, order })),
      messageIds: messages.map(({ id }) => id)
    };
  }

  // entrypoints/content.ts
  function snapshot() {
    const parsed = parsePage({ url: window.location.href, document });
    return { parsed, response: getMessagesResponse(window.location.href, document.title, parsed.source, parsed.messages) };
  }
  function handleMessage(message, sendResponse) {
    if (message.type === "GET_MESSAGES" || message.type === "REFRESH_MESSAGES") {
      if (!identifyPage(window.location.href).supported) {
        sendResponse({ ok: false, errorCode: "UNSUPPORTED_PAGE", message: "\u8BF7\u6253\u5F00 chatgpt.com \u7684\u5171\u4EAB\u5BF9\u8BDD\u9875\u9762" });
        return;
      }
      sendResponse(snapshot().response);
      return;
    }
    const { parsed } = snapshot();
    const ids = Array.isArray(message.selectedIds) ? message.selectedIds.filter((id) => typeof id === "string") : [];
    if (message.type === "EXPORT_PREVIEW") {
      if (message.format !== "markdown" && message.format !== "html") {
        sendResponse({ ok: false, errorCode: "UNSUPPORTED_FORMAT" });
        return;
      }
      sendResponse({ ok: true, content: render(parsed.messages.filter((item) => ids.includes(item.id)), message.format) });
      return;
    }
    if (message.type === "EXPORT_DOWNLOAD") sendResponse(exportSelected(parsed.messages, ids, typeof message.format === "string" ? message.format : ""));
  }
  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => handleMessage(message, sendResponse));
  var lastUrl = window.location.href;
  var announceIfChanged = () => {
    if (window.location.href !== lastUrl) {
      lastUrl = window.location.href;
      chrome.runtime.sendMessage({ type: "MESSAGES_UPDATED", snapshot: snapshot().response });
    }
  };
  window.addEventListener("popstate", announceIfChanged);
  window.addEventListener("hashchange", announceIfChanged);
  new MutationObserver(announceIfChanged).observe(document.documentElement, { childList: true, subtree: true });
})();
//# sourceMappingURL=content.js.map
