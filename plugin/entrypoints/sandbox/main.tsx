import React, { useCallback, useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import type { ConversationDocument, MessageExclusions } from "../../src/core/contracts";
import { DIL_RUNTIME_CSS } from "../../src/core/dil-runtime";
import { splitDilToIdiomaticMdx, type MdxSplitResult, type SplitTarget } from "../../src/core/mdx-splitter";
import { clearMessageExclusions, toggleMessageExclusion } from "../../src/core/segments";
import { ConversationPreview, EXPORT_PAGE_CSS, type PreviewTrimConfig } from "../../src/runtime/ConversationPreview";

type SandboxMessage =
  | {
    type: "RENDER_PREVIEW";
    document: ConversationDocument;
    exclusions?: MessageExclusions;
    showTrimControls?: boolean;
    hideExcluded?: boolean;
  }
  | {
    type: "UPDATE_TRIM_STATE";
    exclusions: MessageExclusions;
    showTrimControls: boolean;
    hideExcluded: boolean;
  }
  | { type: "SCROLL_TO_MESSAGE"; messageId: string }
  | { type: "CLEAR_PREVIEW"; message?: string }
  | {
    type: "SPLIT_MDX";
    requestId: string;
    document: ConversationDocument;
    target?: SplitTarget;
    extractSvgFiles?: boolean;
    assetPrefix?: string;
  };

function SandboxApp() {
  const [doc, setDoc] = useState<ConversationDocument | null>(null);
  const [exclusions, setExclusions] = useState<MessageExclusions>({});
  const [showTrimControls, setShowTrimControls] = useState(true);
  const [hideExcluded, setHideExcluded] = useState(false);
  const [emptyMessage, setEmptyMessage] = useState("请在消息列表中勾选需要导出的消息");

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const payload = event.data as SandboxMessage | undefined;
      if (!payload || typeof payload !== "object") return;
      if (payload.type === "RENDER_PREVIEW" && payload.document) {
        setDoc(payload.document);
        if (payload.exclusions !== undefined) setExclusions(payload.exclusions);
        if (typeof payload.showTrimControls === "boolean") setShowTrimControls(payload.showTrimControls);
        if (typeof payload.hideExcluded === "boolean") setHideExcluded(payload.hideExcluded);
        return;
      }
      if (payload.type === "UPDATE_TRIM_STATE") {
        setExclusions(payload.exclusions || {});
        setShowTrimControls(Boolean(payload.showTrimControls));
        setHideExcluded(Boolean(payload.hideExcluded));
        return;
      }
      if (payload.type === "SCROLL_TO_MESSAGE" && payload.messageId) {
        const target = Array.from(document.querySelectorAll<HTMLElement>("[data-message-id]"))
          .find((el) => el.getAttribute("data-message-id") === payload.messageId);
        target?.scrollIntoView({ behavior: "smooth", block: "start" });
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
        const assetPrefix = payload.assetPrefix ?? "./";
        let nextWidgetIndex = 1;
        for (const message of payload.document.messages || []) {
          if (message.interactive?.kind === "dil" && message.interactive.code) {
            const split = splitDilToIdiomaticMdx(message.id, message.interactive, {
              target,
              widgetStartIndex: nextWidgetIndex,
              extractSvgFiles,
              assetPrefix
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

  const handleToggleSegment = useCallback((messageId: string, segmentIndex: number) => {
    setExclusions((current) => toggleMessageExclusion(current, messageId, segmentIndex));
    if (window.parent && window.parent !== window) {
      window.parent.postMessage({ type: "TOGGLE_SEGMENT_EXCLUSION", messageId, segmentIndex }, "*");
    }
  }, []);

  const handleResetMessage = useCallback((messageId: string) => {
    setExclusions((current) => clearMessageExclusions(current, messageId));
    if (window.parent && window.parent !== window) {
      window.parent.postMessage({ type: "RESET_MESSAGE_EXCLUSIONS", messageId }, "*");
    }
  }, []);

  const trimConfig = useMemo<PreviewTrimConfig>(() => ({
    enabled: showTrimControls,
    hideExcluded,
    exclusions,
    onToggleSegment: handleToggleSegment,
    onResetMessage: handleResetMessage
  }), [showTrimControls, hideExcluded, exclusions, handleToggleSegment, handleResetMessage]);

  return (
    <>
      <style>{`${DIL_RUNTIME_CSS}\n${EXPORT_PAGE_CSS}`}</style>
      {doc && doc.messages.length > 0 ? (
        <ConversationPreview doc={doc} compact trimConfig={trimConfig} />
      ) : (
        <div className="export-empty">
          <span>{emptyMessage}</span>
        </div>
      )}
    </>
  );
}

createRoot(document.getElementById("root")!).render(<SandboxApp />);
