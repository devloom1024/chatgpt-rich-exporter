import React from "react";
import { createRoot } from "react-dom/client";
import type { InteractiveData } from "@core/contracts";
import { DilRenderer } from "@refolio/core/dil";
import { normalizeHeadingText } from "../slug";
import { findSiteSearchMatches } from "../search";
import type { SiteSearchEntry } from "../types";

const COLOR_SCHEME_STORAGE_KEY = "refolio-site-color-scheme";

function getSystemScheme(): "light" | "dark" {
  return window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function getStoredScheme(): "light" | "dark" | null {
  try {
    const v = localStorage.getItem(COLOR_SCHEME_STORAGE_KEY);
    return v === "light" || v === "dark" ? v : null;
  } catch {
    return null;
  }
}

function applySchemeMeta(scheme: "light" | "dark" | null): void {
  const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
  if (meta) {
    meta.content = scheme ?? "light dark";
  }
}

function initColorSchemeToggle(): void {
  const sync = () => applySchemeMeta(getStoredScheme());
  sync();

  window.addEventListener("storage", (event) => {
    if (event.key === COLOR_SCHEME_STORAGE_KEY) sync();
  });

  const btn = document.querySelector<HTMLButtonElement>("[data-site-theme-toggle]");
  if (!btn) return;

  btn.addEventListener("click", () => {
    const displayed = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]')?.content;
    const currentRendered = displayed === "light" || displayed === "dark" ? displayed : getSystemScheme();
    const target: "light" | "dark" = currentRendered === "dark" ? "light" : "dark";
    const nextStored = target === getSystemScheme() ? null : target;
    try {
      if (nextStored) localStorage.setItem(COLOR_SCHEME_STORAGE_KEY, nextStored);
      else localStorage.removeItem(COLOR_SCHEME_STORAGE_KEY);
    } catch {
      // Storage blocked; still apply in-memory meta change.
    }
    applySchemeMeta(nextStored);
  });
}

function installLightDismissFallback(dialog: HTMLDialogElement): void {
  if ("closedBy" in HTMLDialogElement.prototype) return;
  dialog.addEventListener("click", (event) => {
    if (event.target !== dialog) return;
    const rect = dialog.getBoundingClientRect();
    const inside = (
      rect.top <= event.clientY
      && event.clientY <= rect.top + rect.height
      && rect.left <= event.clientX
      && event.clientX <= rect.left + rect.width
    );
    if (!inside) dialog.close();
  });
}

async function copyTextWithFallback(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback for file:// or non-secure origins.
  }
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

function initCopyButtons(): void {
  document.addEventListener("click", (event) => {
    const target = event.target as HTMLElement | null;
    if (!target) return;

    const codeBtn = target.closest<HTMLButtonElement>("[data-copy-code]");
    if (codeBtn) {
      const codeEl = codeBtn.closest(".site-code-block")?.querySelector("pre code");
      const text = codeEl?.textContent || "";
      if (!text) return;
      void copyTextWithFallback(text).then((ok) => {
        if (!ok) return;
        const prev = codeBtn.textContent;
        codeBtn.textContent = "已复制";
        setTimeout(() => { codeBtn.textContent = prev || "复制"; }, 1600);
      });
      return;
    }

    const anchorLink = target.closest<HTMLAnchorElement>("[data-copy-anchor]");
    if (anchorLink) {
      const hash = anchorLink.getAttribute("data-copy-anchor") || "";
      if (hash) {
        const fullUrl = `${window.location.origin}${window.location.pathname}${hash}`;
        void copyTextWithFallback(fullUrl);
      }
    }
  });
}

function headingForHash(hash = location.hash): HTMLElement | null {
  try {
    return document.getElementById(decodeURIComponent(hash.slice(1)));
  } catch {
    return null;
  }
}

function scrollToHeading(heading: HTMLElement): void {
  const fallback = heading.closest<HTMLDetailsElement>(".site-dil-text");
  if (fallback) fallback.open = true;
  heading.scrollIntoView({ block: "start", behavior: "instant" });
}

function connectDilOutline(fallback: HTMLElement, stage: HTMLElement): void {
  const candidates = new Map<string, HTMLElement[]>();
  for (const heading of stage.querySelectorAll<HTMLElement>("h1, h2, h3, h4, h5, h6")) {
    const key = normalizeHeadingText(heading.textContent || "");
    const group = candidates.get(key) || [];
    group.push(heading);
    candidates.set(key, group);
  }

  const targets = fallback.querySelectorAll<HTMLElement>("[data-site-outline-heading]");
  let showFallback = false;
  for (const target of targets) {
    const label = Array.from(target.childNodes)
      .filter((node) => !(node instanceof Element && node.matches("[data-copy-anchor]")))
      .map((node) => node.textContent || "").join("");
    const match = candidates.get(normalizeHeadingText(label))?.shift();
    if (!match) {
      showFallback = true;
      continue;
    }
    match.id = target.id;
    target.removeAttribute("id");
    match.tabIndex = -1;
  }
  fallback.hidden = !showFallback;
  if (showFallback) {
    const details = document.createElement("details");
    details.className = "site-dil-text";
    const summary = document.createElement("summary");
    summary.textContent = "查看文字版";
    fallback.before(details);
    details.append(summary, fallback);
  }
}

function initDilIslands(): void {
  const islands = document.querySelectorAll<HTMLElement>("[data-dil-island-id]");
  for (const island of islands) {
    const payloadEl = island.querySelector<HTMLScriptElement>("script.site-dil-payload");
    const fallback = island.querySelector<HTMLElement>(".site-dil-fallback");
    if (!payloadEl?.textContent || !fallback) continue;
    try {
      const data = JSON.parse(payloadEl.textContent) as { interactive?: InteractiveData };
      if (!data.interactive || data.interactive.kind !== "dil") continue;
      const mountNode = document.createElement("div");
      mountNode.className = "site-dil-mounted";
      mountNode.hidden = true;
      fallback.before(mountNode);
      const observer = new MutationObserver(() => {
        const stage = mountNode.querySelector<HTMLElement>(".dil-stage");
        if (!stage?.hasChildNodes()) return;
        observer.disconnect();
        const restoreHash = island.contains(headingForHash());
        connectDilOutline(fallback, stage);
        mountNode.hidden = false;
        const heading = restoreHash ? headingForHash() : null;
        if (heading) scrollToHeading(heading);
        document.dispatchEvent(new Event("site:outline-ready"));
      });
      observer.observe(mountNode, { childList: true, subtree: true });
      createRoot(mountNode).render(<DilRenderer interactive={data.interactive} />);
    } catch {
      // Keep pre-rendered static fallback intact on error.
    }
  }
}

function initLightbox(): void {
  const dialog = document.getElementById("site-lightbox-dialog") as HTMLDialogElement | null;
  if (!dialog) return;
  installLightDismissFallback(dialog);

  const imgEl = dialog.querySelector<HTMLImageElement>("[data-lightbox-img]");
  const captionEl = dialog.querySelector<HTMLElement>("[data-lightbox-caption-text]");
  const closeBtn = dialog.querySelector<HTMLButtonElement>("[data-dialog-close]");
  closeBtn?.addEventListener("click", () => dialog.close());

  document.addEventListener("click", (event) => {
    const trigger = (event.target as HTMLElement | null)?.closest<HTMLElement>("[data-lightbox-src]");
    if (!trigger || !imgEl) return;
    const src = trigger.getAttribute("data-lightbox-src");
    if (!src) return;
    const alt = trigger.getAttribute("data-lightbox-alt") || "";
    const caption = trigger.getAttribute("data-lightbox-caption") || alt;
    imgEl.src = src;
    imgEl.alt = alt;
    if (captionEl) captionEl.textContent = caption;
    dialog.showModal();
  });
}

function initReaderDrawers(): void {
  for (const button of document.querySelectorAll<HTMLButtonElement>("[data-site-drawer-open]")) {
    const dialog = document.getElementById(button.getAttribute("aria-controls") || "");
    if (!(dialog instanceof HTMLDialogElement)) continue;
    installLightDismissFallback(dialog);

    button.addEventListener("click", () => dialog.showModal());
    dialog.querySelector("[data-dialog-close]")?.addEventListener("click", () => dialog.close());
    dialog.addEventListener("click", (event) => {
      const link = (event.target as HTMLElement | null)?.closest<HTMLAnchorElement>("a");
      if (!link) return;
      dialog.close();
      const href = link.getAttribute("href");
      if (!href?.startsWith("#")) return;
      const heading = headingForHash(href);
      if (!heading) return;
      event.preventDefault();
      if (location.hash !== link.hash) location.hash = link.hash;
      // Scroll after focus returns from the native dialog to its trigger.
      heading.focus({ preventScroll: true });
      scrollToHeading(heading);
    });
  }
}

function initTocScrollspy(): void {
  const links = Array.from(document.querySelectorAll<HTMLAnchorElement>(".site-toc-nav a[href^='#']"));
  if (links.length === 0) return;
  const desktopToc = document.querySelector<HTMLElement>(".site-toc");
  const hashes = [...new Set(links.map((link) => link.hash))];
  const header = document.querySelector(".site-header");
  let frame = 0;
  let lastActiveId = "";
  const update = () => {
    frame = 0;
    const boundary = (header?.getBoundingClientRect().bottom || 0) + 36;
    let activeId = "";
    let closest = -Infinity;
    for (const hash of hashes) {
      const heading = headingForHash(hash);
      if (!heading?.getClientRects().length) continue;
      const top = heading.getBoundingClientRect().top;
      if (top > boundary || top < closest) continue;
      activeId = heading.id;
      closest = top;
    }
    let desktopActiveLink: HTMLAnchorElement | null = null;
    for (const link of links) {
      const active = Boolean(activeId) && link.getAttribute("href") === `#${activeId}`;
      link.setAttribute("aria-current", active ? "location" : "false");
      if (active && desktopToc?.contains(link)) {
        desktopActiveLink = link;
      }
    }
    if (desktopToc && desktopActiveLink && activeId !== lastActiveId) {
      lastActiveId = activeId;
      const containerRect = desktopToc.getBoundingClientRect();
      const linkRect = desktopActiveLink.getBoundingClientRect();
      const margin = 48;
      if (linkRect.top < containerRect.top + margin || linkRect.bottom > containerRect.bottom - margin) {
        const targetTop = desktopToc.scrollTop + (linkRect.top - containerRect.top) - containerRect.height * 0.35;
        const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
        desktopToc.scrollTo({
          top: Math.max(0, targetTop),
          behavior: reducedMotion ? "auto" : "smooth"
        });
      }
    }
  };
  const schedule = () => {
    if (!frame) frame = requestAnimationFrame(update);
  };
  window.addEventListener("scroll", schedule, { passive: true });
  window.addEventListener("resize", schedule);
  window.addEventListener("hashchange", () => {
    const heading = headingForHash();
    if (heading?.closest(".site-dil-text:not([open])")) scrollToHeading(heading);
    schedule();
  });
  document.addEventListener("site:outline-ready", schedule);
  document.addEventListener("toggle", schedule, true);
  schedule();
}

function initTagFilters(): void {
  const buttons = Array.from(document.querySelectorAll<HTMLButtonElement>("[data-site-tag-filter]"));
  const cards = Array.from(document.querySelectorAll<HTMLElement>("[data-site-project-tags]"));
  if (!buttons.length || !cards.length) return;

  for (const btn of buttons) {
    btn.addEventListener("click", () => {
      const selected = btn.getAttribute("data-site-tag-filter") || "";
      for (const b of buttons) {
        b.setAttribute("aria-pressed", b === btn ? "true" : "false");
      }
      for (const card of cards) {
        if (!selected) {
          card.hidden = false;
          continue;
        }
        const tags = JSON.parse(card.getAttribute("data-site-project-tags") || "[]") as string[];
        card.hidden = !tags.includes(selected);
      }
    });
  }
}

function initSearchDialog(): void {
  const dialog = document.getElementById("site-search-dialog") as HTMLDialogElement | null;
  if (!dialog) return;
  installLightDismissFallback(dialog);

  const input = dialog.querySelector<HTMLInputElement>("[data-search-input]");
  const resultsEl = dialog.querySelector<HTMLElement>("[data-search-results]");
  const closeBtn = dialog.querySelector<HTMLButtonElement>("[data-dialog-close]");
  const rootPrefix = document.documentElement.getAttribute("data-root-prefix") || "./";

  let cachedIndex: Promise<SiteSearchEntry[]> | undefined;
  let activeIdx = 0;
  let renderedLinks: HTMLAnchorElement[] = [];

  const readIndex = async (): Promise<SiteSearchEntry[]> => {
    const preloaded = (window as Window & { __REFOLIO_SEARCH_INDEX__?: SiteSearchEntry[] }).__REFOLIO_SEARCH_INDEX__;
    if (Array.isArray(preloaded)) return preloaded;
    const inlineEl = document.getElementById("site-search-inline-index");
    if (inlineEl?.textContent) {
      try {
        return JSON.parse(inlineEl.textContent) as SiteSearchEntry[];
      } catch {
        // Fall through to fetch
      }
    }
    try {
      const res = await fetch(`${rootPrefix}search-index.json`);
      if (res.ok) return (await res.json()) as SiteSearchEntry[];
    } catch {
      // Ignore fetch errors
    }
    return [];
  };
  const loadIndex = () => cachedIndex ??= readIndex();

  const selectMatch = (index: number) => {
    activeIdx = index;
    for (const [i, link] of renderedLinks.entries()) link.setAttribute("aria-selected", String(i === index));
    const active = renderedLinks[index];
    if (active) input?.setAttribute("aria-activedescendant", active.id);
    else input?.removeAttribute("aria-activedescendant");
  };

  const renderMatches = (query: string, entries: SiteSearchEntry[]) => {
    if (!resultsEl) return;
    const matches = findSiteSearchMatches(query, entries);
    resultsEl.replaceChildren();
    renderedLinks = [];
    selectMatch(0);

    if (matches.length === 0) {
      const empty = document.createElement("div");
      empty.className = "site-search-empty";
      empty.setAttribute("role", "status");
      empty.textContent = query.trim() ? `未找到与「${query.trim()}」相关的内容` : "暂无可搜索页面";
      resultsEl.appendChild(empty);
      return;
    }

    matches.forEach(({ entry, href, heading, excerpt }, idx) => {
      const a = document.createElement("a");
      a.className = "site-search-item";
      a.id = `site-search-result-${idx}`;
      a.setAttribute("href", `${rootPrefix}${href}`);
      a.setAttribute("role", "option");

      const title = document.createElement("div");
      title.className = "site-search-item-title";
      title.textContent = heading || entry.title;

      const meta = document.createElement("div");
      meta.className = "site-search-item-meta";
      meta.textContent = [entry.projectTitle, entry.sectionTitle, heading ? entry.title : ""].filter(Boolean).join(" · ");

      a.appendChild(title);
      a.appendChild(meta);

      if (excerpt) {
        const snippet = document.createElement("div");
        snippet.className = "site-search-item-excerpt";
        snippet.textContent = excerpt;
        a.appendChild(snippet);
      }

      a.addEventListener("mouseenter", () => selectMatch(idx));
      a.addEventListener("click", () => dialog.close());

      resultsEl.appendChild(a);
      renderedLinks.push(a);
    });
    selectMatch(0);
  };

  const openSearch = async () => {
    if (!dialog.open) dialog.showModal();
    input?.focus();
    const index = await loadIndex();
    renderMatches(input?.value || "", index);
  };

  document.querySelectorAll<HTMLButtonElement>("[data-site-search-open]").forEach((btn) => {
    btn.addEventListener("click", () => { void openSearch(); });
  });
  closeBtn?.addEventListener("click", () => dialog.close());

  document.addEventListener("keydown", (event) => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
      event.preventDefault();
      if (dialog.open) dialog.close();
      else void openSearch();
    }
  });

  input?.addEventListener("input", () => {
    void loadIndex().then((index) => renderMatches(input.value, index));
  });

  input?.addEventListener("keydown", (event) => {
    if (event.isComposing || event.keyCode === 229) return;
    if (event.key === "ArrowDown" && renderedLinks.length > 0) {
      event.preventDefault();
      selectMatch((activeIdx + 1) % renderedLinks.length);
      renderedLinks[activeIdx]?.scrollIntoView({ block: "nearest" });
    } else if (event.key === "ArrowUp" && renderedLinks.length > 0) {
      event.preventDefault();
      selectMatch((activeIdx - 1 + renderedLinks.length) % renderedLinks.length);
      renderedLinks[activeIdx]?.scrollIntoView({ block: "nearest" });
    } else if (event.key === "Enter" && renderedLinks[activeIdx]) {
      event.preventDefault();
      renderedLinks[activeIdx]!.click();
    }
  });
}

function bootstrap(): void {
  initColorSchemeToggle();
  initDilIslands();
  initCopyButtons();
  initLightbox();
  initReaderDrawers();
  initTocScrollspy();
  initTagFilters();
  initSearchDialog();
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", bootstrap, { once: true });
} else {
  bootstrap();
}
