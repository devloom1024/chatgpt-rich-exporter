import React from "react";
import { createRoot } from "react-dom/client";
import type { ConversationDocument } from "../core/contracts";
import { ConversationPreview } from "./ConversationPreview";

function mount() {
  const rootEl = document.getElementById("app");
  const dataEl = document.getElementById("chatgpt-export-data");
  if (!rootEl || !dataEl) return;
  try {
    const doc = JSON.parse(dataEl.textContent || "{}") as ConversationDocument;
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
