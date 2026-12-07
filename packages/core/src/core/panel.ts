import {
  DEFAULT_EXPORT_SETTINGS,
  type ErrorCode,
  type ExportSettings,
  type Message,
  type MessageExclusions,
  type MessagesResponse,
  type PanelSnapshot,
  type ParseSource,
  type SourceProvider
} from "./contracts";
import { normalizeExclusions } from "./segments";

export type ConversationTabState = {
  selectedIds: string[];
  activeTab: "messages" | "preview";
  excludedSegments?: MessageExclusions;
};

export function normalizeExportSettings(raw: unknown): ExportSettings {
  if (!raw || typeof raw !== "object") return { ...DEFAULT_EXPORT_SETTINGS };
  const record = raw as Record<string, unknown>;
  const splitMode = record.splitMode === "per-message"
    || record.splitMode === "per-page"
    || record.splitMode === "per-section"
    ? record.splitMode
    : "single";
  return {
    splitMode,
    perMessageNaming: record.perMessageNaming === "index-role" || record.perMessageNaming === "title-only"
      ? record.perMessageNaming
      : "index-title",
    includeIndex: typeof record.includeIndex === "boolean" ? record.includeIndex : DEFAULT_EXPORT_SETTINGS.includeIndex,
    showBlockTrimControls: typeof record.showBlockTrimControls === "boolean"
      ? record.showBlockTrimControls
      : DEFAULT_EXPORT_SETTINGS.showBlockTrimControls,
    hideExcludedBlocks: typeof record.hideExcludedBlocks === "boolean"
      ? record.hideExcludedBlocks
      : DEFAULT_EXPORT_SETTINGS.hideExcludedBlocks,
    resetSelectionAfterExport: typeof record.resetSelectionAfterExport === "boolean"
      ? record.resetSelectionAfterExport
      : DEFAULT_EXPORT_SETTINGS.resetSelectionAfterExport
  };
}

export function conversationSelectionKey(url: string): string {
  const trimmed = url.trim();
  if (!trimmed) return "";
  try {
    const parsed = new URL(trimmed);
    const pathname = parsed.pathname.replace(/\/+$/, "") || "/";
    return `${parsed.origin}${pathname}`;
  } catch {
    return trimmed.split(/[?#]/)[0] || trimmed;
  }
}

export function saveConversationState(
  store: Map<string, ConversationTabState>,
  url: string,
  state: ConversationTabState,
  maxEntries = 50
): void {
  const key = conversationSelectionKey(url);
  if (!key) return;
  if (store.has(key)) store.delete(key);
  const excluded = state.excludedSegments
    ? Object.fromEntries(
      Object.entries(state.excludedSegments)
        .filter(([, indices]) => Array.isArray(indices) && indices.length > 0)
        .map(([id, indices]) => [id, [...indices]])
    )
    : undefined;
  store.set(key, {
    selectedIds: [...state.selectedIds],
    activeTab: state.activeTab,
    ...(excluded && Object.keys(excluded).length > 0 ? { excludedSegments: excluded } : {})
  });
  while (store.size > maxEntries) {
    const oldest = store.keys().next().value;
    if (oldest !== undefined) store.delete(oldest);
    else break;
  }
}

export function restoreConversationState(
  store: Map<string, ConversationTabState>,
  url: string,
  messages: Message[]
): {
  selectedIds: string[];
  activeTab: "messages" | "preview";
  excludedSegments?: MessageExclusions;
  notice?: "PARTIAL_SELECTION_INVALIDATED";
} {
  const key = conversationSelectionKey(url);
  const saved = key ? store.get(key) : undefined;
  if (!saved) {
    return { selectedIds: [], activeTab: "messages" };
  }
  const reconciled = reconcileSnapshot({ messages, selectedIds: saved.selectedIds }, messages);
  const validIds = new Set(messages.map((message) => message.id));
  const excludedSegments = saved.excludedSegments
    ? normalizeExclusions(saved.excludedSegments, validIds)
    : undefined;
  return {
    selectedIds: reconciled.selectedIds,
    activeTab: reconciled.selectedIds.length > 0 ? saved.activeTab : "messages",
    ...(excludedSegments && Object.keys(excludedSegments).length > 0 ? { excludedSegments } : {}),
    ...(reconciled.notice === "PARTIAL_SELECTION_INVALIDATED"
      ? { notice: "PARTIAL_SELECTION_INVALIDATED" as const }
      : {})
  };
}

export function createPanelSnapshot(messages: Message[]): PanelSnapshot {
  return { messages, selectedIds: [] };
}

export function toggleSelection(snapshot: PanelSnapshot, id: string): PanelSnapshot {
  return {
    ...snapshot,
    selectedIds: snapshot.selectedIds.includes(id)
      ? snapshot.selectedIds.filter((selectedId) => selectedId !== id)
      : [...snapshot.selectedIds, id]
  };
}

export function selectAll(snapshot: PanelSnapshot): PanelSnapshot {
  return { ...snapshot, selectedIds: snapshot.messages.map((message) => message.id) };
}

export function selectAssistantOnly(snapshot: PanelSnapshot): PanelSnapshot {
  return {
    ...snapshot,
    selectedIds: snapshot.messages
      .filter((message) => message.role === "assistant")
      .map((message) => message.id)
  };
}

export function clearSelection(snapshot: PanelSnapshot): PanelSnapshot {
  return { ...snapshot, selectedIds: [] };
}

export function reconcileSnapshot(snapshot: PanelSnapshot, messages: Message[]): PanelSnapshot {
  const validIds = new Set(messages.map((message) => message.id));
  const selectedIds = snapshot.selectedIds.filter((id) => validIds.has(id));
  return {
    messages,
    selectedIds,
    ...(selectedIds.length !== snapshot.selectedIds.length
      ? { notice: "PARTIAL_SELECTION_INVALIDATED" as const }
      : {})
  };
}

export function orderedSelectedIds(snapshot: PanelSnapshot): string[] {
  const selected = new Set(snapshot.selectedIds);
  return snapshot.messages.filter((message) => selected.has(message.id)).map((message) => message.id);
}

export function panelError(code: ErrorCode, previous?: PanelSnapshot): PanelSnapshot {
  return previous ? { ...previous, notice: code } : { messages: [], selectedIds: [], notice: code };
}

export function getMessagesResponse(
  url: string,
  title: string,
  source: ParseSource,
  messages: Message[],
  provider?: SourceProvider
): MessagesResponse {
  return {
    url,
    title,
    source,
    ...(provider ? { provider } : {}),
    summaries: messages.map(({ id, role, label, order, blocks, interactive }) => ({
      id, role, label, order,
      ...(interactive?.kind === "dil" && interactive.code ? { hasInteractive: true } : {}),
      excerpt: blocks.map((block) => {
        switch (block.type) {
          case "text": case "markdown": case "formula": return block.value;
          case "mathml": case "svg": return "图形或公式";
          case "image": return block.alt || "图片";
          case "image-gallery": return block.images[0]?.alt || "图集";
          case "link": return block.label;
          case "table": return block.headers.join(" · ");
          case "unknown": return block.fallback || "未知组件";
        }
      }).join(" ").slice(0, 140)
    })),
    messageIds: messages.map(({ id }) => id)
  };
}

export function markDisconnected(snapshot: PanelSnapshot): PanelSnapshot {
  return { ...snapshot, notice: "CONTENT_DISCONNECTED" };
}

export function recoverConnection(snapshot: PanelSnapshot): PanelSnapshot {
  return { ...snapshot, notice: undefined };
}

export function buildPreview(
  snapshot: PanelSnapshot,
  renderPreview: (messages: Message[]) => string
): { content?: string; errorCode?: "PARSE_FAILED" } {
  try {
    if (snapshot.selectedIds.length === 0) return { content: "" };
    const selected = new Set(snapshot.selectedIds);
    return {
      content: renderPreview(snapshot.messages.filter((message) => selected.has(message.id)))
    };
  } catch {
    return { errorCode: "PARSE_FAILED" };
  }
}
