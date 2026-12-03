import type { ErrorCode, Message, MessagesResponse, PanelSnapshot, ParseSource } from "./contracts";

export type ConversationTabState = {
  selectedIds: string[];
  activeTab: "messages" | "preview";
};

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
  store.set(key, {
    selectedIds: [...state.selectedIds],
    activeTab: state.activeTab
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
): { selectedIds: string[]; activeTab: "messages" | "preview"; notice?: "PARTIAL_SELECTION_INVALIDATED" } {
  const key = conversationSelectionKey(url);
  const saved = key ? store.get(key) : undefined;
  if (!saved) {
    return { selectedIds: [], activeTab: "messages" };
  }
  const reconciled = reconcileSnapshot({ messages, selectedIds: saved.selectedIds }, messages);
  return {
    selectedIds: reconciled.selectedIds,
    activeTab: reconciled.selectedIds.length > 0 ? saved.activeTab : "messages",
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
  messages: Message[]
): MessagesResponse {
  return {
    url,
    title,
    source,
    summaries: messages.map(({ id, role, label, order, blocks, interactive }) => ({
      id, role, label, order,
      ...(interactive?.kind === "dil" && interactive.code ? { hasInteractive: true } : {}),
      excerpt: blocks.map((block) => {
        switch (block.type) {
          case "text": case "markdown": case "formula": return block.value;
          case "mathml": case "svg": return "图形或公式";
          case "image": return block.alt || "图片";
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
