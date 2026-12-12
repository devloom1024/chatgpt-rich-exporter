import React from "react";
import { createRoot } from "react-dom/client";
import type { InteractiveData } from "@core/contracts";
import { DilRenderer } from "@refolio/core/dil";

type SearchEntry = {
  id: string;
  title: string;
  projectTitle: string;
  sectionTitle: string;
  href: string;
  excerpt: string;
  headings: string[];
  tags: string[];
};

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

function initDilIslands(): void {
  const islands = document.querySelectorAll<HTMLElement>("[data-dil-island-id]");
  for (const island of islands) {
    const payloadEl = island.querySelector<HTMLScriptElement>("script.site-dil-payload");
    if (!payloadEl?.textContent) continue;
    try {
      const data = JSON.parse(payloadEl.textContent) as { interactive?: InteractiveData };
      if (!data.interactive || data.interactive.kind !== "dil") continue;
      const mountNode = document.createElement("div");
      mountNode.className = "site-dil-mounted";
      island.replaceChildren(mountNode);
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
      const heading = document.getElementById(decodeURIComponent(href.slice(1)));
      if (!heading) return;
      event.preventDefault();
      if (location.hash !== link.hash) location.hash = link.hash;
      // Scroll after focus returns from the native dialog to its trigger.
      heading.focus({ preventScroll: true });
      heading.scrollIntoView({ block: "start", behavior: "instant" });
    });
  }
}

function initTocScrollspy(): void {
  const tocNav = document.querySelector<HTMLElement>(".site-toc-nav");
  if (!tocNav) return;
  const links = Array.from(document.querySelectorAll<HTMLAnchorElement>(".site-toc-nav a[href^='#']"));
  if (links.length === 0) return;

  const targets = Array.from(tocNav.querySelectorAll<HTMLAnchorElement>("a[href^='#']"))
    .map((link) => {
      const id = decodeURIComponent((link.getAttribute("href") || "").slice(1));
      const el = document.getElementById(id);
      return el ? { id, el } : null;
    })
    .filter((item): item is { id: string; el: HTMLElement } => Boolean(item));

  if (!targets.length || typeof IntersectionObserver === "undefined") return;

  const setActive = (activeId: string) => {
    for (const link of links) {
      const active = link.getAttribute("href") === `#${activeId}`;
      link.setAttribute("aria-current", active ? "location" : "false");
    }
  };

  const syncHash = () => {
    const id = targets.find((target) => encodeURIComponent(target.id) === location.hash.slice(1))?.id;
    if (id) setActive(id);
  };
  syncHash();
  window.addEventListener("hashchange", syncHash);

  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting && entry.target.id) {
          setActive(entry.target.id);
        }
      }
    },
    { rootMargin: "-15% 0px -70% 0px", threshold: 0 }
  );

  for (const item of targets) observer.observe(item.el);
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
        const tags = (card.getAttribute("data-site-project-tags") || "").split(",").filter(Boolean);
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

  let cachedIndex: SearchEntry[] | null = null;
  let activeIdx = 0;
  let renderedLinks: HTMLAnchorElement[] = [];

  const loadIndex = async (): Promise<SearchEntry[]> => {
    if (cachedIndex) return cachedIndex;
    const preloaded = (window as unknown as { __REFOLIO_SEARCH_INDEX__?: SearchEntry[] }).__REFOLIO_SEARCH_INDEX__;
    if (Array.isArray(preloaded)) {
      cachedIndex = preloaded;
      return cachedIndex;
    }
    const inlineEl = document.getElementById("site-search-inline-index");
    if (inlineEl?.textContent) {
      try {
        cachedIndex = JSON.parse(inlineEl.textContent) as SearchEntry[];
        return cachedIndex;
      } catch {
        // Fall through to fetch
      }
    }
    try {
      const res = await fetch(`${rootPrefix}search-index.json`);
      if (res.ok) {
        cachedIndex = (await res.json()) as SearchEntry[];
        return cachedIndex;
      }
    } catch {
      // Ignore fetch errors
    }
    cachedIndex = [];
    return cachedIndex;
  };

  const renderMatches = (query: string, entries: SearchEntry[]) => {
    if (!resultsEl) return;
    const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const matches = terms.length === 0
      ? entries.slice(0, 12)
      : entries
          .map((entry) => {
            const titleHay = `${entry.title} ${entry.projectTitle} ${entry.sectionTitle} ${entry.headings.join(" ")}`.toLowerCase();
            const bodyHay = `${entry.excerpt} ${entry.tags.join(" ")}`.toLowerCase();
            let score = 0;
            for (const term of terms) {
              if (titleHay.includes(term)) score += 3;
              else if (bodyHay.includes(term)) score += 1;
              else return null;
            }
            return { entry, score };
          })
          .filter((item): item is { entry: SearchEntry; score: number } => Boolean(item))
          .sort((a, b) => b.score - a.score)
          .slice(0, 20)
          .map((item) => item.entry);

    resultsEl.replaceChildren();
    renderedLinks = [];
    activeIdx = 0;

    if (matches.length === 0) {
      const empty = document.createElement("div");
      empty.className = "site-search-empty";
      empty.textContent = query.trim() ? `未找到与「${query.trim()}」相关的内容` : "暂无可搜索页面";
      resultsEl.appendChild(empty);
      return;
    }

    matches.forEach((entry, idx) => {
      const a = document.createElement("a");
      a.className = "site-search-item";
      a.href = `${rootPrefix}${entry.href}`;
      a.setAttribute("role", "option");
      a.setAttribute("aria-selected", idx === 0 ? "true" : "false");

      const title = document.createElement("div");
      title.className = "site-search-item-title";
      title.textContent = entry.title;

      const meta = document.createElement("div");
      meta.className = "site-search-item-meta";
      meta.textContent = `${entry.projectTitle} · ${entry.sectionTitle}`;

      a.appendChild(title);
      a.appendChild(meta);

      if (entry.excerpt) {
        const excerpt = document.createElement("div");
        excerpt.className = "site-search-item-excerpt";
        excerpt.textContent = entry.excerpt;
        a.appendChild(excerpt);
      }

      a.addEventListener("mouseenter", () => {
        activeIdx = idx;
        renderedLinks.forEach((el, i) => el.setAttribute("aria-selected", i === activeIdx ? "true" : "false"));
      });
      a.addEventListener("click", () => dialog.close());

      resultsEl.appendChild(a);
      renderedLinks.push(a);
    });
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
      activeIdx = (activeIdx + 1) % renderedLinks.length;
      renderedLinks.forEach((el, i) => el.setAttribute("aria-selected", i === activeIdx ? "true" : "false"));
      renderedLinks[activeIdx]?.scrollIntoView({ block: "nearest" });
    } else if (event.key === "ArrowUp" && renderedLinks.length > 0) {
      event.preventDefault();
      activeIdx = (activeIdx - 1 + renderedLinks.length) % renderedLinks.length;
      renderedLinks.forEach((el, i) => el.setAttribute("aria-selected", i === activeIdx ? "true" : "false"));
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
