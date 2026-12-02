import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import type { ConversationDocument } from "../../src/core/contracts";
import { DIL_RUNTIME_CSS } from "../../src/core/dil-runtime";
import { ConversationPreview, EXPORT_PAGE_CSS } from "../../src/runtime/ConversationPreview";

type SandboxMessage =
  | { type: "RENDER_PREVIEW"; document: ConversationDocument }
  | { type: "CLEAR_PREVIEW"; message?: string };

function SandboxApp() {
  const [doc, setDoc] = useState<ConversationDocument | null>(null);
  const [emptyMessage, setEmptyMessage] = useState("请在消息列表中勾选需要导出的消息");

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const payload = event.data as SandboxMessage | undefined;
      if (!payload || typeof payload !== "object") return;
      if (payload.type === "RENDER_PREVIEW" && payload.document) {
        setDoc(payload.document);
        return;
      }
      if (payload.type === "CLEAR_PREVIEW") {
        setDoc(null);
        setEmptyMessage(payload.message || "请在消息列表中勾选需要导出的消息");
      }
    };

    window.addEventListener("message", onMessage);
    if (window.parent && window.parent !== window) {
      window.parent.postMessage({ type: "PREVIEW_SANDBOX_READY" }, "*");
    }
    return () => window.removeEventListener("message", onMessage);
  }, []);

  return (
    <>
      <style>{`${DIL_RUNTIME_CSS}\n${EXPORT_PAGE_CSS}`}</style>
      {doc && doc.messages.length > 0 ? (
        <ConversationPreview doc={doc} compact />
      ) : (
        <div className="export-empty">
          <span>{emptyMessage}</span>
        </div>
      )}
    </>
  );
}

createRoot(document.getElementById("root")!).render(<SandboxApp />);
