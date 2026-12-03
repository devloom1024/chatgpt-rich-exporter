import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import type { ConversationDocument } from "../../src/core/contracts";
import { DIL_RUNTIME_CSS } from "../../src/core/dil-runtime";
import { splitDilToIdiomaticMdx, type MdxSplitResult, type SplitTarget } from "../../src/core/mdx-splitter";
import { ConversationPreview, EXPORT_PAGE_CSS } from "../../src/runtime/ConversationPreview";

type SandboxMessage =
  | { type: "RENDER_PREVIEW"; document: ConversationDocument }
  | { type: "CLEAR_PREVIEW"; message?: string }
  | { type: "SPLIT_MDX"; requestId: string; document: ConversationDocument; target?: SplitTarget; extractSvgFiles?: boolean };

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
        return;
      }
      if (payload.type === "SPLIT_MDX" && payload.requestId && payload.document) {
        const results: Record<string, MdxSplitResult | null> = {};
        const target: SplitTarget = payload.target || "mdx";
        const extractSvgFiles = payload.extractSvgFiles ?? true;
        let nextWidgetIndex = 1;
        for (const message of payload.document.messages || []) {
          if (message.interactive?.kind === "dil" && message.interactive.code) {
            const split = splitDilToIdiomaticMdx(message.id, message.interactive, {
              target,
              widgetStartIndex: nextWidgetIndex,
              extractSvgFiles
            });
            results[message.id] = split;
            if (split) nextWidgetIndex += split.widgetAssets.length;
          }
        }
        if (window.parent && window.parent !== window) {
          window.parent.postMessage({ type: "SPLIT_MDX_RESULT", requestId: payload.requestId, results }, "*");
        }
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
