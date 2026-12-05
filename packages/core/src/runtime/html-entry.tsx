import React from "react";
import { createRoot } from "react-dom/client";
import type { ConversationDocument } from "../core/contracts";
import { ConversationPreview } from "./ConversationPreview";

declare global {
  interface Window {
    __CHATGPT_EXPORT_DATA__?: ConversationDocument;
  }
}

function mount() {
  const rootEl = document.getElementById("app");
  if (!rootEl) return;
  try {
    let doc = window.__CHATGPT_EXPORT_DATA__;
    if (!doc) {
      const dataEl = document.getElementById("chatgpt-export-data");
      if (dataEl?.textContent) {
        doc = JSON.parse(dataEl.textContent) as ConversationDocument;
      }
    }
    if (!doc) return;
    createRoot(rootEl).render(<ConversationPreview doc={doc} />);
  } catch (error) {
    rootEl.textContent = `渲染失败：${error instanceof Error ? error.message : String(error)}`;
  }
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", mount, { once: true });
} else {
  mount();
}
