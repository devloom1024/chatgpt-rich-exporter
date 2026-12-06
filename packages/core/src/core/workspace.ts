import type {
  Block,
  ConversationDocument,
  ExportAsset,
  ExportSettings,
  Message,
  MessageExclusions,
  WorkspaceChapter,
  WorkspaceDocument,
  WorkspaceItem,
  WorkspaceMarkdownItem,
  WorkspaceMessageItem
} from "./contracts";
import { applyMessageExclusions } from "./segments";

function shortId(prefix: string, seed: string): string {
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `${prefix}-${(hash >>> 0).toString(36)}`;
}

function uniqueId(base: string, used: Set<string>): string {
  if (!used.has(base)) {
    used.add(base);
    return base;
  }
  let suffix = 2;
  while (used.has(`${base}-${suffix}`)) suffix += 1;
  const candidate = `${base}-${suffix}`;
  used.add(candidate);
  return candidate;
}

export function createEmptyWorkspace(title = "未命名教程工程"): WorkspaceDocument {
  const now = new Date().toISOString();
  return {
    schemaVersion: 1,
    id: shortId("ws", `${title}|${now}|${Math.random()}`),
    title,
    createdAt: now,
    updatedAt: now,
    conversations: {},
    chapters: [],
    assets: []
  };
}

export function createWorkspaceFromConversation(
  conversation: ConversationDocument,
  options: {
    selectedIds?: string[];
    exclusions?: MessageExclusions;
    title?: string;
    chapterTitle?: string;
    exportSettings?: ExportSettings;
  } = {}
): WorkspaceDocument {
  const now = new Date().toISOString();
  const convId = conversation.id || shortId("conv", `${conversation.sourceUrl}|${conversation.title}`);
  const normalizedConv: ConversationDocument = {
    ...conversation,
    id: convId
  };

  const selectedSet = options.selectedIds ? new Set(options.selectedIds) : undefined;
  const orderedMessages = [...normalizedConv.messages]
    .sort((a, b) => a.order - b.order)
    .filter((message) => !selectedSet || selectedSet.has(message.id));

  const usedItemIds = new Set<string>();
  const items: WorkspaceMessageItem[] = orderedMessages.map((message, index) => {
    const rawId = shortId("item", `${convId}::${message.id}::${index}`);
    const id = uniqueId(rawId, usedItemIds);
    const excl = options.exclusions?.[message.id];
    const cleanExcl = excl?.length
      ? Array.from(new Set(excl.filter((n) => Number.isInteger(n) && n >= 0))).sort((a, b) => a - b)
      : undefined;
    return {
      kind: "message",
      id,
      conversationId: convId,
      messageId: message.id,
      included: true,
      ...(message.customTitle ? { customTitle: message.customTitle } : {}),
      ...(cleanExcl && cleanExcl.length > 0 ? { excludedSegments: cleanExcl } : {})
    };
  });

  const chapterTitle = (options.chapterTitle || normalizedConv.title || "默认章节").trim() || "默认章节";
  const chapter: WorkspaceChapter = {
    id: shortId("ch", `${convId}|${chapterTitle}`),
    title: chapterTitle,
    items
  };

  return {
    schemaVersion: 1,
    id: shortId("ws", `${convId}|${now}`),
    title: (options.title || normalizedConv.title || "ChatGPT 教程工程").trim() || "ChatGPT 教程工程",
    createdAt: now,
    updatedAt: now,
    conversations: { [convId]: normalizedConv },
    chapters: items.length > 0 ? [chapter] : [],
    assets: mergeAssets([], normalizedConv.assets),
    ...(options.exportSettings ? { exportSettings: options.exportSettings } : {})
  };
}

export function mergeAssets(base: ExportAsset[], incoming: ExportAsset[]): ExportAsset[] {
  const byKey = new Map<string, ExportAsset>();
  const keyOf = (asset: ExportAsset) => asset.localPath || asset.id || asset.sourceUrl || "";

  for (const asset of base) {
    const key = keyOf(asset);
    if (!key) continue;
    byKey.set(key, asset);
  }
  for (const asset of incoming) {
    const key = keyOf(asset);
    if (!key) continue;
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, asset);
    } else if ((existing.content == null && asset.content != null) || (!existing.assetHash && asset.assetHash)) {
      byKey.set(key, { ...existing, ...asset });
    }
  }
  return Array.from(byKey.values());
}

export function mergeWorkspaceDocuments(
  base: WorkspaceDocument,
  incoming: WorkspaceDocument
): WorkspaceDocument {
  const now = new Date().toISOString();
  const baseIsEmpty = Object.keys(base.conversations).length === 0
    && base.chapters.every((chapter) => chapter.items.length === 0);

  if (baseIsEmpty) {
    return {
      ...incoming,
      id: base.id || incoming.id,
      title: base.title && base.title !== "未命名教程工程" && base.title !== "未加载对话"
        ? base.title
        : incoming.title,
      updatedAt: now
    };
  }

  const mergedConversations: Record<string, ConversationDocument> = { ...base.conversations };
  const convIdRemap = new Map<string, string>();
  const usedConvIds = new Set(Object.keys(mergedConversations));

  for (const [incomingConvId, convDoc] of Object.entries(incoming.conversations)) {
    const existing = mergedConversations[incomingConvId];
    if (!existing) {
      mergedConversations[incomingConvId] = convDoc;
      usedConvIds.add(incomingConvId);
      convIdRemap.set(incomingConvId, incomingConvId);
      continue;
    }

    // Same conversation ID & same sourceUrl -> refresh/merge messages into the same source entry
    const sameSource = existing.sourceUrl && convDoc.sourceUrl && existing.sourceUrl === convDoc.sourceUrl;
    if (sameSource) {
      const existingMsgMap = new Map(existing.messages.map((m) => [m.id, m]));
      for (const msg of convDoc.messages) {
        existingMsgMap.set(msg.id, msg);
      }
      const mergedMessages = Array.from(existingMsgMap.values()).sort((a, b) => a.order - b.order);
      mergedConversations[incomingConvId] = {
        ...existing,
        ...convDoc,
        messages: mergedMessages,
        assets: mergeAssets(existing.assets, convDoc.assets),
        metadata: {
          ...existing.metadata,
          ...convDoc.metadata,
          messageCount: mergedMessages.length
        }
      };
      convIdRemap.set(incomingConvId, incomingConvId);
    } else {
      const nextId = uniqueId(incomingConvId, usedConvIds);
      mergedConversations[nextId] = { ...convDoc, id: nextId };
      convIdRemap.set(incomingConvId, nextId);
    }
  }

  const usedChapterIds = new Set(base.chapters.map((ch) => ch.id));
  const usedItemIds = new Set<string>();
  const existingMessageRefs = new Set<string>();
  for (const ch of base.chapters) {
    for (const item of ch.items) {
      usedItemIds.add(item.id);
      if (item.kind === "message") {
        existingMessageRefs.add(`${item.conversationId}::${item.messageId}`);
      }
    }
  }

  const appendedChapters: WorkspaceChapter[] = [];
  for (const incomingChapter of incoming.chapters) {
    const nextItems: WorkspaceItem[] = [];
    for (const item of incomingChapter.items) {
      if (item.kind === "message") {
        const mappedConvId = convIdRemap.get(item.conversationId) || item.conversationId;
        const refKey = `${mappedConvId}::${item.messageId}`;
        if (existingMessageRefs.has(refKey)) {
          continue;
        }
        existingMessageRefs.add(refKey);
        nextItems.push({
          ...item,
          id: uniqueId(item.id, usedItemIds),
          conversationId: mappedConvId
        });
      } else {
        nextItems.push({
          ...item,
          id: uniqueId(item.id, usedItemIds)
        });
      }
    }

    if (nextItems.length > 0) {
      appendedChapters.push({
        id: uniqueId(incomingChapter.id, usedChapterIds),
        title: incomingChapter.title,
        items: nextItems
      });
    }
  }

  return {
    ...base,
    updatedAt: now,
    conversations: mergedConversations,
    chapters: [...base.chapters, ...appendedChapters],
    assets: mergeAssets(base.assets, incoming.assets),
    exportSettings: base.exportSettings || incoming.exportSettings
  };
}

export function appendConversationToWorkspace(
  workspace: WorkspaceDocument,
  conversation: ConversationDocument,
  options: {
    selectedIds?: string[];
    exclusions?: MessageExclusions;
    chapterTitle?: string;
  } = {}
): WorkspaceDocument {
  const incoming = createWorkspaceFromConversation(conversation, options);
  return mergeWorkspaceDocuments(workspace, incoming);
}

export function resolveWorkspaceItemMessage(
  workspace: WorkspaceDocument,
  item: WorkspaceItem,
  order: number,
  chapter?: WorkspaceChapter,
  applyExclusions = true
): Message | null {
  if (item.included === false) return null;

  if (item.kind === "custom-markdown") {
    const text = item.markdown.trim();
    if (!text) return null;
    const blocks: Block[] = [{ type: "markdown", value: item.markdown }];
    return {
      id: item.id,
      role: "assistant",
      label: item.title || "笔记",
      blocks,
      order,
      isCustomNote: true,
      ...(item.title ? { customTitle: item.title } : {}),
      ...(chapter ? { chapterId: chapter.id, chapterTitle: chapter.title } : {})
    };
  }

  const sourceConv = workspace.conversations[item.conversationId];
  const rawMessage = sourceConv?.messages.find((m) => m.id === item.messageId);
  if (!rawMessage) return null;

  let materialized: Message = {
    ...rawMessage,
    id: item.id,
    order,
    blocks: item.editedBlocks ? item.editedBlocks : rawMessage.blocks,
    ...(item.customTitle ? { customTitle: item.customTitle } : {}),
    ...(chapter ? { chapterId: chapter.id, chapterTitle: chapter.title } : {}),
    sourceConversationId: item.conversationId,
    ...(sourceConv?.title ? { sourceConversationTitle: sourceConv.title } : {})
  };

  if (applyExclusions && item.excludedSegments?.length) {
    const tempDoc: ConversationDocument = {
      id: workspace.id,
      title: workspace.title,
      sourceUrl: sourceConv?.sourceUrl || "",
      source: sourceConv?.source || "none",
      messages: [materialized],
      assets: [],
      metadata: { messageCount: 1 }
    };
    const trimmed = applyMessageExclusions(tempDoc, { [materialized.id]: item.excludedSegments });
    if (!trimmed.messages.length) return null;
    materialized = trimmed.messages[0]!;
  }

  return materialized;
}

export function materializeWorkspaceDocument(
  workspace: WorkspaceDocument,
  options: {
    applyExclusions?: boolean;
  } = {}
): ConversationDocument {
  const applyExclusions = options.applyExclusions !== false;
  const messages: Message[] = [];
  let order = 0;

  for (const chapter of workspace.chapters) {
    for (const item of chapter.items) {
      const resolved = resolveWorkspaceItemMessage(workspace, item, order, chapter, applyExclusions);
      if (!resolved) continue;
      messages.push(resolved);
      order += 1;
    }
  }

  const convList = Object.values(workspace.conversations);
  const singleSourceUrl = convList.length === 1 ? (convList[0]?.sourceUrl || "") : "";
  const sourceKind = convList.find((c) => c.source !== "none")?.source || "none";

  // Combine workspace-level assets and per-conversation assets (deduplicated)
  let allAssets = [...workspace.assets];
  for (const conv of convList) {
    if (conv.assets?.length) {
      allAssets = mergeAssets(allAssets, conv.assets);
    }
  }

  return {
    id: workspace.id,
    title: workspace.title || "ChatGPT 教程导出",
    sourceUrl: singleSourceUrl,
    source: sourceKind,
    messages,
    assets: allAssets,
    metadata: {
      capturedAt: workspace.updatedAt || workspace.createdAt,
      messageCount: messages.length
    }
  };
}

export function getWorkspaceExclusions(workspace: WorkspaceDocument): MessageExclusions {
  const exclusions: MessageExclusions = {};
  for (const chapter of workspace.chapters) {
    for (const item of chapter.items) {
      if (item.kind === "message" && item.excludedSegments?.length) {
        exclusions[item.id] = [...item.excludedSegments];
      }
    }
  }
  return exclusions;
}

export function countWorkspaceStats(workspace: WorkspaceDocument): {
  conversations: number;
  chapters: number;
  totalItems: number;
  includedItems: number;
  assets: number;
} {
  let totalItems = 0;
  let includedItems = 0;
  for (const chapter of workspace.chapters) {
    for (const item of chapter.items) {
      totalItems += 1;
      if (item.included !== false) includedItems += 1;
    }
  }
  return {
    conversations: Object.keys(workspace.conversations).length,
    chapters: workspace.chapters.length,
    totalItems,
    includedItems,
    assets: workspace.assets.length
  };
}

export function createCustomMarkdownItem(
  markdown: string,
  title?: string,
  usedIds: Set<string> = new Set()
): WorkspaceMarkdownItem {
  const base = shortId("note", `${title || ""}|${markdown.slice(0, 40)}|${Date.now()}`);
  return {
    kind: "custom-markdown",
    id: uniqueId(base, usedIds),
    ...(title?.trim() ? { title: title.trim() } : {}),
    markdown,
    included: true
  };
}

export function createWorkspaceChapter(
  title: string,
  usedIds: Set<string> = new Set()
): WorkspaceChapter {
  const base = shortId("ch", `${title}|${Date.now()}`);
  return {
    id: uniqueId(base, usedIds),
    title: title.trim() || "新章节",
    items: []
  };
}

function collectUsedItemIds(workspace: WorkspaceDocument): Set<string> {
  const ids = new Set<string>();
  for (const ch of workspace.chapters) {
    for (const item of ch.items) ids.add(item.id);
  }
  return ids;
}

export function addChapterToWorkspace(
  workspace: WorkspaceDocument,
  title: string
): { workspace: WorkspaceDocument; chapter: WorkspaceChapter } {
  const usedIds = new Set(workspace.chapters.map((ch) => ch.id));
  const chapter = createWorkspaceChapter(title, usedIds);
  return {
    chapter,
    workspace: {
      ...workspace,
      updatedAt: new Date().toISOString(),
      chapters: [...workspace.chapters, chapter]
    }
  };
}

export function renameChapterInWorkspace(
  workspace: WorkspaceDocument,
  chapterId: string,
  title: string
): WorkspaceDocument {
  const trimmed = title.trim();
  if (!trimmed) return workspace;
  return {
    ...workspace,
    updatedAt: new Date().toISOString(),
    chapters: workspace.chapters.map((ch) => (ch.id === chapterId ? { ...ch, title: trimmed } : ch))
  };
}

export function reorderChaptersInWorkspace(
  workspace: WorkspaceDocument,
  fromIndex: number,
  toIndex: number
): WorkspaceDocument {
  if (
    fromIndex < 0
    || toIndex < 0
    || fromIndex >= workspace.chapters.length
    || toIndex >= workspace.chapters.length
    || fromIndex === toIndex
  ) {
    return workspace;
  }
  const chapters = [...workspace.chapters];
  const [moved] = chapters.splice(fromIndex, 1);
  if (!moved) return workspace;
  chapters.splice(toIndex, 0, moved);
  return {
    ...workspace,
    updatedAt: new Date().toISOString(),
    chapters
  };
}

export function deleteChapterFromWorkspace(
  workspace: WorkspaceDocument,
  chapterId: string,
  options: { preserveItems?: boolean } = {}
): WorkspaceDocument {
  const target = workspace.chapters.find((ch) => ch.id === chapterId);
  if (!target) return workspace;
  const remaining = workspace.chapters.filter((ch) => ch.id !== chapterId);

  if (options.preserveItems && target.items.length > 0 && remaining.length > 0) {
    remaining[0] = {
      ...remaining[0]!,
      items: [...remaining[0]!.items, ...target.items]
    };
  }

  return {
    ...workspace,
    updatedAt: new Date().toISOString(),
    chapters: remaining
  };
}

export function moveItemInWorkspace(
  workspace: WorkspaceDocument,
  itemId: string,
  targetChapterId: string,
  targetIndex?: number
): WorkspaceDocument {
  let movingItem: WorkspaceItem | undefined;
  let sourceChapterId = "";
  let sourceIndex = -1;

  for (const ch of workspace.chapters) {
    const idx = ch.items.findIndex((item) => item.id === itemId);
    if (idx !== -1) {
      movingItem = ch.items[idx];
      sourceChapterId = ch.id;
      sourceIndex = idx;
      break;
    }
  }
  if (!movingItem) return workspace;
  if (!workspace.chapters.some((ch) => ch.id === targetChapterId)) return workspace;

  const chaptersWithout = workspace.chapters.map((ch) =>
    ch.id === sourceChapterId
      ? { ...ch, items: ch.items.filter((item) => item.id !== itemId) }
      : ch
  );

  const nextChapters = chaptersWithout.map((ch) => {
    if (ch.id !== targetChapterId) return ch;
    const nextItems = [...ch.items];
    let insertAt = targetIndex ?? nextItems.length;
    if (sourceChapterId === targetChapterId && targetIndex !== undefined && sourceIndex < targetIndex) {
      insertAt = Math.max(0, insertAt - 1);
    }
    insertAt = Math.max(0, Math.min(insertAt, nextItems.length));
    nextItems.splice(insertAt, 0, movingItem!);
    return { ...ch, items: nextItems };
  });

  return {
    ...workspace,
    updatedAt: new Date().toISOString(),
    chapters: nextChapters
  };
}

export function toggleItemIncludedInWorkspace(
  workspace: WorkspaceDocument,
  itemId: string
): WorkspaceDocument {
  return {
    ...workspace,
    updatedAt: new Date().toISOString(),
    chapters: workspace.chapters.map((ch) => ({
      ...ch,
      items: ch.items.map((item) =>
        item.id === itemId
          ? { ...item, included: item.included === false ? true : false }
          : item
      )
    }))
  };
}

export function removeItemFromWorkspace(
  workspace: WorkspaceDocument,
  itemId: string
): WorkspaceDocument {
  return {
    ...workspace,
    updatedAt: new Date().toISOString(),
    chapters: workspace.chapters.map((ch) => ({
      ...ch,
      items: ch.items.filter((item) => item.id !== itemId)
    }))
  };
}

export function addMessageFromSourceToChapter(
  workspace: WorkspaceDocument,
  conversationId: string,
  messageId: string,
  targetChapterId?: string
): { workspace: WorkspaceDocument; itemId?: string } {
  const conv = workspace.conversations[conversationId];
  const msg = conv?.messages.find((m) => m.id === messageId);
  if (!conv || !msg) return { workspace };

  const usedItemIds = collectUsedItemIds(workspace);
  const newItem: WorkspaceMessageItem = {
    kind: "message",
    id: uniqueId(shortId("item", `${conversationId}::${messageId}`), usedItemIds),
    conversationId,
    messageId,
    included: true
  };

  let chapters = workspace.chapters;
  let chapterId = targetChapterId;
  if (!chapterId || !chapters.some((ch) => ch.id === chapterId)) {
    if (chapters.length === 0) {
      const created = createWorkspaceChapter(conv.title || "默认章节");
      chapters = [created];
      chapterId = created.id;
    } else {
      chapterId = chapters[chapters.length - 1]!.id;
    }
  }

  return {
    itemId: newItem.id,
    workspace: {
      ...workspace,
      updatedAt: new Date().toISOString(),
      chapters: chapters.map((ch) =>
        ch.id === chapterId ? { ...ch, items: [...ch.items, newItem] } : ch
      )
    }
  };
}

export function addCustomNoteToChapter(
  workspace: WorkspaceDocument,
  chapterId: string | undefined,
  title: string,
  markdown: string,
  insertIndex?: number
): { workspace: WorkspaceDocument; item: WorkspaceMarkdownItem } {
  const usedItemIds = collectUsedItemIds(workspace);
  const note = createCustomMarkdownItem(markdown, title, usedItemIds);

  let chapters = workspace.chapters;
  let targetId = chapterId;
  if (!targetId || !chapters.some((ch) => ch.id === targetId)) {
    if (chapters.length === 0) {
      const created = createWorkspaceChapter("笔记");
      chapters = [created];
      targetId = created.id;
    } else {
      targetId = chapters[0]!.id;
    }
  }

  return {
    item: note,
    workspace: {
      ...workspace,
      updatedAt: new Date().toISOString(),
      chapters: chapters.map((ch) => {
        if (ch.id !== targetId) return ch;
        const nextItems = [...ch.items];
        const idx = insertIndex !== undefined
          ? Math.max(0, Math.min(insertIndex, nextItems.length))
          : nextItems.length;
        nextItems.splice(idx, 0, note);
        return { ...ch, items: nextItems };
      })
    }
  };
}

export function updateWorkspaceItem(
  workspace: WorkspaceDocument,
  itemId: string,
  updater: (item: WorkspaceItem) => WorkspaceItem
): WorkspaceDocument {
  return {
    ...workspace,
    updatedAt: new Date().toISOString(),
    chapters: workspace.chapters.map((ch) => ({
      ...ch,
      items: ch.items.map((item) => (item.id === itemId ? updater(item) : item))
    }))
  };
}

