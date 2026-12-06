import type {
  Block,
  ConversationDocument,
  ExportAsset,
  LessonBlock,
  LessonInitStrategy,
  LessonMarkdownBlock,
  LessonMessageRefBlock,
  Message,
  MessageExclusions,
  SourceConversation,
  SourceSortOrder,
  TextbookChapter,
  TextbookDocument,
  TextbookLesson,
  WorkspaceDocument
} from "./contracts";
import { extractMessageTitle } from "./bundle";
import { applyMessageExclusions } from "./segments";
import { mergeAssets } from "./workspace";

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

function collectUsedBookIds(book: TextbookDocument): {
  chapterIds: Set<string>;
  lessonIds: Set<string>;
  blockIds: Set<string>;
} {
  const chapterIds = new Set<string>();
  const lessonIds = new Set<string>();
  const blockIds = new Set<string>();
  for (const ch of book.chapters) {
    chapterIds.add(ch.id);
    for (const lesson of ch.lessons) {
      lessonIds.add(lesson.id);
      for (const block of lesson.blocks) {
        blockIds.add(block.id);
      }
    }
  }
  return { chapterIds, lessonIds, blockIds };
}

export function createEmptyTextbook(title = "未命名教材"): TextbookDocument {
  const now = new Date().toISOString();
  return {
    schemaVersion: 2,
    id: shortId("book", `${title}|${now}|${Math.random()}`),
    title,
    createdAt: now,
    updatedAt: now,
    chapters: []
  };
}

export function createSourceConversation(
  document: ConversationDocument,
  options: {
    selectedMessageIds?: string[];
    initialExclusions?: MessageExclusions;
    importedAt?: string;
  } = {}
): SourceConversation {
  const id = document.id || shortId("conv", `${document.sourceUrl}|${document.title}|${Date.now()}`);
  const normalizedDoc: ConversationDocument = {
    ...document,
    id
  };
  return {
    id,
    document: normalizedDoc,
    importedAt: options.importedAt || new Date().toISOString(),
    ...(options.selectedMessageIds?.length ? { selectedMessageIds: [...options.selectedMessageIds] } : {}),
    ...(options.initialExclusions && Object.keys(options.initialExclusions).length > 0
      ? { initialExclusions: options.initialExclusions }
      : {})
  };
}

export function mergeSourceIntoRecord(
  sources: Record<string, SourceConversation>,
  incoming: SourceConversation
): { sources: Record<string, SourceConversation>; resolvedId: string } {
  const existing = sources[incoming.id];
  if (!existing) {
    return {
      sources: { ...sources, [incoming.id]: incoming },
      resolvedId: incoming.id
    };
  }

  const sameSource = (existing.document.sourceUrl && incoming.document.sourceUrl
    && existing.document.sourceUrl === incoming.document.sourceUrl)
    || existing.id === incoming.id;

  if (sameSource) {
    const msgMap = new Map(existing.document.messages.map((m) => [m.id, m]));
    for (const msg of incoming.document.messages) {
      msgMap.set(msg.id, msg);
    }
    const mergedMessages = Array.from(msgMap.values()).sort((a, b) => a.order - b.order);
    const mergedSelected = incoming.selectedMessageIds?.length
      ? Array.from(new Set([...(existing.selectedMessageIds || []), ...incoming.selectedMessageIds]))
      : existing.selectedMessageIds;

    const merged: SourceConversation = {
      ...existing,
      ...incoming,
      id: existing.id,
      document: {
        ...existing.document,
        ...incoming.document,
        id: existing.id,
        messages: mergedMessages,
        assets: mergeAssets(existing.document.assets || [], incoming.document.assets || []),
        metadata: {
          ...existing.document.metadata,
          ...incoming.document.metadata,
          messageCount: mergedMessages.length
        }
      },
      ...(mergedSelected?.length ? { selectedMessageIds: mergedSelected } : {}),
      ...(existing.initialExclusions || incoming.initialExclusions
        ? { initialExclusions: { ...(existing.initialExclusions || {}), ...(incoming.initialExclusions || {}) } }
        : {})
    };
    return {
      sources: { ...sources, [existing.id]: merged },
      resolvedId: existing.id
    };
  }

  const used = new Set(Object.keys(sources));
  const nextId = uniqueId(incoming.id, used);
  const renamed: SourceConversation = {
    ...incoming,
    id: nextId,
    document: { ...incoming.document, id: nextId }
  };
  return {
    sources: { ...sources, [nextId]: renamed },
    resolvedId: nextId
  };
}

export function sortSources(
  sources: SourceConversation[],
  order: SourceSortOrder
): SourceConversation[] {
  const list = [...sources];
  if (order === "selection") return list;
  if (order === "natural-title") {
    return list.sort((a, b) =>
      (a.document.title || a.id).localeCompare(b.document.title || b.id, "zh-CN", {
        numeric: true,
        sensitivity: "base"
      })
    );
  }
  // created-time
  return list.sort((a, b) => {
    const timeA = a.document.metadata?.conversationCreatedAt || a.document.metadata?.capturedAt || a.importedAt;
    const timeB = b.document.metadata?.conversationCreatedAt || b.document.metadata?.capturedAt || b.importedAt;
    return timeA.localeCompare(timeB);
  });
}

function makeMessageRefBlock(
  source: SourceConversation,
  message: Message,
  usedBlockIds: Set<string>
): LessonMessageRefBlock {
  const id = uniqueId(shortId("blk", `${source.id}::${message.id}`), usedBlockIds);
  const excl = source.initialExclusions?.[message.id];
  const cleanExcl = excl?.length
    ? Array.from(new Set(excl.filter((n) => Number.isInteger(n) && n >= 0))).sort((a, b) => a - b)
    : undefined;
  return {
    kind: "message-ref",
    id,
    conversationId: source.id,
    messageId: message.id,
    included: true,
    ...(cleanExcl && cleanExcl.length > 0 ? { excludedSegments: cleanExcl } : {})
  };
}

export function buildChaptersFromSources(
  sources: SourceConversation[],
  options: {
    strategy?: LessonInitStrategy;
    sortOrder?: SourceSortOrder;
    useSelectedOnly?: boolean;
    usedChapterIds?: Set<string>;
    usedLessonIds?: Set<string>;
    usedBlockIds?: Set<string>;
  } = {}
): TextbookChapter[] {
  const strategy = options.strategy || "assistant-per-lesson";
  const sortOrder = options.sortOrder || "selection";
  const useSelectedOnly = options.useSelectedOnly !== false;
  const usedChapterIds = options.usedChapterIds ? new Set(options.usedChapterIds) : new Set<string>();
  const usedLessonIds = options.usedLessonIds ? new Set(options.usedLessonIds) : new Set<string>();
  const usedBlockIds = options.usedBlockIds ? new Set(options.usedBlockIds) : new Set<string>();

  const orderedSources = sortSources(sources, sortOrder);
  const chapters: TextbookChapter[] = [];

  for (const source of orderedSources) {
    const conv = source.document;
    const allOrdered = [...conv.messages].sort((a, b) => a.order - b.order);
    const selectedSet = useSelectedOnly && source.selectedMessageIds?.length
      ? new Set(source.selectedMessageIds)
      : undefined;
    const picked = selectedSet
      ? allOrdered.filter((m) => selectedSet.has(m.id))
      : allOrdered;
    if (picked.length === 0) continue;

    const lessons: TextbookLesson[] = [];

    if (strategy === "whole-session-one-lesson") {
      const blocks = picked.map((msg) => makeMessageRefBlock(source, msg, usedBlockIds));
      lessons.push({
        id: uniqueId(shortId("les", `${source.id}|whole`), usedLessonIds),
        title: conv.title || "未命名一讲",
        included: true,
        blocks
      });
    } else if (strategy === "qa-pair-per-lesson") {
      let idx = 0;
      while (idx < picked.length) {
        const cur = picked[idx]!;
        const group: Message[] = [cur];
        if (cur.role === "user") {
          while (idx + 1 < picked.length && picked[idx + 1]!.role !== "user") {
            idx += 1;
            group.push(picked[idx]!);
          }
        }
        idx += 1;
        const primaryMsg = group.find((m) => m.role === "assistant") || group[0]!;
        const blocks = group.map((msg) => makeMessageRefBlock(source, msg, usedBlockIds));
        lessons.push({
          id: uniqueId(shortId("les", `${source.id}|${primaryMsg.id}`), usedLessonIds),
          title: extractMessageTitle(primaryMsg) || conv.title || `第 ${lessons.length + 1} 讲`,
          included: true,
          blocks
        });
      }
    } else {
      // assistant-per-lesson (default)
      const assistantMsgs = picked.filter((m) => m.role === "assistant");
      const targetMsgs = assistantMsgs.length > 0 ? assistantMsgs : picked;
      for (const msg of targetMsgs) {
        const block = makeMessageRefBlock(source, msg, usedBlockIds);
        lessons.push({
          id: uniqueId(shortId("les", `${source.id}|${msg.id}`), usedLessonIds),
          title: extractMessageTitle(msg) || conv.title || `第 ${lessons.length + 1} 讲`,
          included: true,
          blocks: [block]
        });
      }
    }

    if (lessons.length > 0) {
      chapters.push({
        id: uniqueId(shortId("ch", `${source.id}|${conv.title}`), usedChapterIds),
        title: conv.title || `第 ${chapters.length + 1} 章`,
        lessons
      });
    }
  }

  return chapters;
}

export function migrateV1WorkspaceToTextbook(workspace: WorkspaceDocument): {
  book: TextbookDocument;
  sources: SourceConversation[];
} {
  const sources: SourceConversation[] = Object.values(workspace.conversations).map((conv) => {
    const convAssets = mergeAssets(conv.assets || [], workspace.assets || []);
    return createSourceConversation(
      { ...conv, assets: convAssets },
      { importedAt: workspace.updatedAt || workspace.createdAt }
    );
  });

  const usedChapterIds = new Set<string>();
  const usedLessonIds = new Set<string>();
  const usedBlockIds = new Set<string>();

  const chapters: TextbookChapter[] = workspace.chapters.map((oldCh) => {
    const lessons: TextbookLesson[] = oldCh.items.map((item) => {
      if (item.kind === "custom-markdown") {
        const block: LessonMarkdownBlock = {
          kind: "markdown",
          id: uniqueId(item.id, usedBlockIds),
          ...(item.title ? { title: item.title } : {}),
          markdown: item.markdown,
          included: item.included !== false
        };
        return {
          id: uniqueId(shortId("les", item.id), usedLessonIds),
          title: item.title || "笔记",
          included: item.included !== false,
          blocks: [block]
        };
      }
      const sourceConv = workspace.conversations[item.conversationId];
      const msg = sourceConv?.messages.find((m) => m.id === item.messageId);
      const title = item.customTitle || (msg ? extractMessageTitle(msg) : item.messageId);
      const block: LessonMessageRefBlock = {
        kind: "message-ref",
        id: uniqueId(item.id, usedBlockIds),
        conversationId: item.conversationId,
        messageId: item.messageId,
        included: true,
        ...(item.excludedSegments?.length ? { excludedSegments: item.excludedSegments } : {}),
        ...(item.editedBlocks ? { editedBlocks: item.editedBlocks } : {})
      };
      return {
        id: uniqueId(shortId("les", item.id), usedLessonIds),
        title,
        included: item.included !== false,
        blocks: [block]
      };
    });
    return {
      id: uniqueId(oldCh.id, usedChapterIds),
      title: oldCh.title,
      lessons
    };
  });

  const book: TextbookDocument = {
    schemaVersion: 2,
    id: workspace.id,
    title: workspace.title || "导入的教材",
    createdAt: workspace.createdAt,
    updatedAt: workspace.updatedAt,
    chapters,
    ...(workspace.exportSettings ? { exportSettings: workspace.exportSettings } : {})
  };
  return { book, sources };
}

// ---------- Immutable Textbook Mutations ----------

export function appendChaptersToTextbook(
  book: TextbookDocument,
  sources: SourceConversation[],
  options: {
    strategy?: LessonInitStrategy;
    sortOrder?: SourceSortOrder;
    useSelectedOnly?: boolean;
  } = {}
): { book: TextbookDocument; addedChapters: TextbookChapter[] } {
  const { chapterIds, lessonIds, blockIds } = collectUsedBookIds(book);
  const addedChapters = buildChaptersFromSources(sources, {
    ...options,
    usedChapterIds: chapterIds,
    usedLessonIds: lessonIds,
    usedBlockIds: blockIds
  });
  return {
    addedChapters,
    book: {
      ...book,
      updatedAt: new Date().toISOString(),
      chapters: [...book.chapters, ...addedChapters]
    }
  };
}

export function addChapterToBook(
  book: TextbookDocument,
  title: string
): { book: TextbookDocument; chapter: TextbookChapter } {
  const { chapterIds } = collectUsedBookIds(book);
  const chapter: TextbookChapter = {
    id: uniqueId(shortId("ch", `${title}|${Date.now()}`), chapterIds),
    title: title.trim() || `第 ${book.chapters.length + 1} 章`,
    lessons: []
  };
  return {
    chapter,
    book: {
      ...book,
      updatedAt: new Date().toISOString(),
      chapters: [...book.chapters, chapter]
    }
  };
}

export function renameChapterInBook(book: TextbookDocument, chapterId: string, title: string): TextbookDocument {
  const clean = title.trim();
  if (!clean) return book;
  return {
    ...book,
    updatedAt: new Date().toISOString(),
    chapters: book.chapters.map((ch) => (ch.id === chapterId ? { ...ch, title: clean } : ch))
  };
}

export function toggleChapterCollapsedInBook(book: TextbookDocument, chapterId: string): TextbookDocument {
  return {
    ...book,
    chapters: book.chapters.map((ch) => (ch.id === chapterId ? { ...ch, collapsed: !ch.collapsed } : ch))
  };
}

export function reorderChaptersInBook(book: TextbookDocument, fromIndex: number, toIndex: number): TextbookDocument {
  if (fromIndex < 0 || toIndex < 0 || fromIndex >= book.chapters.length || toIndex >= book.chapters.length || fromIndex === toIndex) {
    return book;
  }
  const next = [...book.chapters];
  const [moved] = next.splice(fromIndex, 1);
  if (!moved) return book;
  next.splice(toIndex, 0, moved);
  return { ...book, updatedAt: new Date().toISOString(), chapters: next };
}

export function deleteChapterFromBook(
  book: TextbookDocument,
  chapterId: string,
  options: { preserveLessons?: boolean } = {}
): TextbookDocument {
  const target = book.chapters.find((ch) => ch.id === chapterId);
  if (!target) return book;
  const remaining = book.chapters.filter((ch) => ch.id !== chapterId);
  if (options.preserveLessons && target.lessons.length > 0 && remaining.length > 0) {
    remaining[0] = {
      ...remaining[0]!,
      lessons: [...remaining[0]!.lessons, ...target.lessons]
    };
  }
  return { ...book, updatedAt: new Date().toISOString(), chapters: remaining };
}

export function addLessonToChapter(
  book: TextbookDocument,
  chapterId: string | undefined,
  title: string,
  initialBlocks: LessonBlock[] = []
): { book: TextbookDocument; chapterId: string; lesson: TextbookLesson } {
  const { chapterIds, lessonIds } = collectUsedBookIds(book);
  let chapters = book.chapters;
  let targetChapterId = chapterId;
  if (!targetChapterId || !chapters.some((c) => c.id === targetChapterId)) {
    if (chapters.length === 0) {
      const ch: TextbookChapter = {
        id: uniqueId(shortId("ch", `default|${Date.now()}`), chapterIds),
        title: "第 1 章",
        lessons: []
      };
      chapters = [ch];
      targetChapterId = ch.id;
    } else {
      targetChapterId = chapters[chapters.length - 1]!.id;
    }
  }

  const lesson: TextbookLesson = {
    id: uniqueId(shortId("les", `${title}|${Date.now()}`), lessonIds),
    title: title.trim() || "未命名一讲",
    included: true,
    blocks: initialBlocks
  };

  return {
    chapterId: targetChapterId,
    lesson,
    book: {
      ...book,
      updatedAt: new Date().toISOString(),
      chapters: chapters.map((ch) =>
        ch.id === targetChapterId ? { ...ch, lessons: [...ch.lessons, lesson] } : ch
      )
    }
  };
}

export function renameLessonInBook(book: TextbookDocument, lessonId: string, title: string): TextbookDocument {
  const clean = title.trim();
  if (!clean) return book;
  return {
    ...book,
    updatedAt: new Date().toISOString(),
    chapters: book.chapters.map((ch) => ({
      ...ch,
      lessons: ch.lessons.map((l) => (l.id === lessonId ? { ...l, title: clean } : l))
    }))
  };
}

export function toggleLessonIncludedInBook(book: TextbookDocument, lessonId: string): TextbookDocument {
  return {
    ...book,
    updatedAt: new Date().toISOString(),
    chapters: book.chapters.map((ch) => ({
      ...ch,
      lessons: ch.lessons.map((l) => (l.id === lessonId ? { ...l, included: l.included === false ? true : false } : l))
    }))
  };
}

export function deleteLessonFromBook(book: TextbookDocument, lessonId: string): TextbookDocument {
  return {
    ...book,
    updatedAt: new Date().toISOString(),
    chapters: book.chapters.map((ch) => ({
      ...ch,
      lessons: ch.lessons.filter((l) => l.id !== lessonId)
    }))
  };
}

export function moveLessonInBook(
  book: TextbookDocument,
  lessonId: string,
  targetChapterId: string,
  targetIndex?: number
): TextbookDocument {
  let moving: TextbookLesson | undefined;
  let sourceChapterId = "";
  let sourceIndex = -1;

  for (const ch of book.chapters) {
    const idx = ch.lessons.findIndex((l) => l.id === lessonId);
    if (idx !== -1) {
      moving = ch.lessons[idx];
      sourceChapterId = ch.id;
      sourceIndex = idx;
      break;
    }
  }
  if (!moving || !book.chapters.some((c) => c.id === targetChapterId)) return book;

  const without = book.chapters.map((ch) =>
    ch.id === sourceChapterId
      ? { ...ch, lessons: ch.lessons.filter((l) => l.id !== lessonId) }
      : ch
  );

  const nextChapters = without.map((ch) => {
    if (ch.id !== targetChapterId) return ch;
    const nextLessons = [...ch.lessons];
    let insertAt = targetIndex ?? nextLessons.length;
    if (sourceChapterId === targetChapterId && targetIndex !== undefined && sourceIndex < targetIndex) {
      insertAt = Math.max(0, insertAt - 1);
    }
    insertAt = Math.max(0, Math.min(insertAt, nextLessons.length));
    nextLessons.splice(insertAt, 0, moving!);
    return { ...ch, lessons: nextLessons };
  });

  return { ...book, updatedAt: new Date().toISOString(), chapters: nextChapters };
}

export function mergeLessonIntoPrevious(book: TextbookDocument, lessonId: string): { book: TextbookDocument; targetLessonId?: string } {
  for (const ch of book.chapters) {
    const idx = ch.lessons.findIndex((l) => l.id === lessonId);
    if (idx > 0) {
      const prevLesson = ch.lessons[idx - 1]!;
      const curLesson = ch.lessons[idx]!;
      const nextBook: TextbookDocument = {
        ...book,
        updatedAt: new Date().toISOString(),
        chapters: book.chapters.map((c) => {
          if (c.id !== ch.id) return c;
          return {
            ...c,
            lessons: c.lessons
              .map((l) => l.id === prevLesson.id ? { ...l, blocks: [...l.blocks, ...curLesson.blocks] } : l)
              .filter((l) => l.id !== curLesson.id)
          };
        })
      };
      return { book: nextBook, targetLessonId: prevLesson.id };
    }
  }
  return { book };
}

export function addMessageRefBlockToLesson(
  book: TextbookDocument,
  lessonId: string,
  source: SourceConversation,
  messageId: string,
  insertIndex?: number
): { book: TextbookDocument; block?: LessonMessageRefBlock } {
  const msg = source.document.messages.find((m) => m.id === messageId);
  if (!msg) return { book };
  const { blockIds } = collectUsedBookIds(book);
  const block = makeMessageRefBlock(source, msg, blockIds);

  return {
    block,
    book: {
      ...book,
      updatedAt: new Date().toISOString(),
      chapters: book.chapters.map((ch) => ({
        ...ch,
        lessons: ch.lessons.map((l) => {
          if (l.id !== lessonId) return l;
          const nextBlocks = [...l.blocks];
          const at = insertIndex !== undefined
            ? Math.max(0, Math.min(insertIndex, nextBlocks.length))
            : nextBlocks.length;
          nextBlocks.splice(at, 0, block);
          return { ...l, blocks: nextBlocks };
        })
      }))
    }
  };
}

export function addMarkdownBlockToLesson(
  book: TextbookDocument,
  lessonId: string,
  markdown: string,
  title?: string,
  insertIndex?: number
): { book: TextbookDocument; block: LessonMarkdownBlock } {
  const { blockIds } = collectUsedBookIds(book);
  const block: LessonMarkdownBlock = {
    kind: "markdown",
    id: uniqueId(shortId("note", `${title || ""}|${Date.now()}`), blockIds),
    ...(title?.trim() ? { title: title.trim() } : {}),
    markdown,
    included: true
  };
  return {
    block,
    book: {
      ...book,
      updatedAt: new Date().toISOString(),
      chapters: book.chapters.map((ch) => ({
        ...ch,
        lessons: ch.lessons.map((l) => {
          if (l.id !== lessonId) return l;
          const nextBlocks = [...l.blocks];
          const at = insertIndex !== undefined
            ? Math.max(0, Math.min(insertIndex, nextBlocks.length))
            : nextBlocks.length;
          nextBlocks.splice(at, 0, block);
          return { ...l, blocks: nextBlocks };
        })
      }))
    }
  };
}

export function updateLessonBlockInBook(
  book: TextbookDocument,
  lessonId: string,
  blockId: string,
  updater: (block: LessonBlock) => LessonBlock
): TextbookDocument {
  return {
    ...book,
    updatedAt: new Date().toISOString(),
    chapters: book.chapters.map((ch) => ({
      ...ch,
      lessons: ch.lessons.map((l) =>
        l.id === lessonId
          ? { ...l, blocks: l.blocks.map((b) => (b.id === blockId ? updater(b) : b)) }
          : l
      )
    }))
  };
}

export function removeBlockFromLesson(
  book: TextbookDocument,
  lessonId: string,
  blockId: string
): TextbookDocument {
  return {
    ...book,
    updatedAt: new Date().toISOString(),
    chapters: book.chapters.map((ch) => ({
      ...ch,
      lessons: ch.lessons.map((l) =>
        l.id === lessonId
          ? { ...l, blocks: l.blocks.filter((b) => b.id !== blockId) }
          : l
      )
    }))
  };
}

export function reorderBlockInLesson(
  book: TextbookDocument,
  lessonId: string,
  fromIndex: number,
  toIndex: number
): TextbookDocument {
  return {
    ...book,
    updatedAt: new Date().toISOString(),
    chapters: book.chapters.map((ch) => ({
      ...ch,
      lessons: ch.lessons.map((l) => {
        if (l.id !== lessonId) return l;
        if (fromIndex < 0 || toIndex < 0 || fromIndex >= l.blocks.length || toIndex >= l.blocks.length || fromIndex === toIndex) {
          return l;
        }
        const nextBlocks = [...l.blocks];
        const [moved] = nextBlocks.splice(fromIndex, 1);
        if (!moved) return l;
        nextBlocks.splice(toIndex, 0, moved);
        return { ...l, blocks: nextBlocks };
      })
    }))
  };
}

export function toggleBlockSegmentExclusionInBook(
  book: TextbookDocument,
  lessonId: string,
  blockId: string,
  segmentIndex: number
): TextbookDocument {
  return updateLessonBlockInBook(book, lessonId, blockId, (block) => {
    if (block.kind !== "message-ref") return block;
    const current = block.excludedSegments || [];
    const next = current.includes(segmentIndex)
      ? current.filter((idx) => idx !== segmentIndex)
      : [...current, segmentIndex].sort((a, b) => a - b);
    return { ...block, excludedSegments: next.length ? next : undefined };
  });
}

// ---------- Materialization & Query Helpers ----------

export function findLessonInBook(
  book: TextbookDocument,
  lessonId: string | null
): { chapter: TextbookChapter; lesson: TextbookLesson } | undefined {
  if (!lessonId) return undefined;
  for (const chapter of book.chapters) {
    const lesson = chapter.lessons.find((l) => l.id === lessonId);
    if (lesson) return { chapter, lesson };
  }
  return undefined;
}

export function getReferencedSourceIds(book: TextbookDocument): Set<string> {
  const ids = new Set<string>();
  for (const ch of book.chapters) {
    for (const lesson of ch.lessons) {
      for (const block of lesson.blocks) {
        if (block.kind === "message-ref") ids.add(block.conversationId);
      }
    }
  }
  return ids;
}

export function countTextbookStats(book: TextbookDocument): {
  chapters: number;
  lessons: number;
  includedLessons: number;
  blocks: number;
  referencedSources: number;
} {
  let lessons = 0;
  let includedLessons = 0;
  let blocks = 0;
  const sourceIds = new Set<string>();

  for (const ch of book.chapters) {
    for (const lesson of ch.lessons) {
      lessons += 1;
      if (lesson.included !== false) includedLessons += 1;
      for (const block of lesson.blocks) {
        blocks += 1;
        if (block.kind === "message-ref") sourceIds.add(block.conversationId);
      }
    }
  }

  return {
    chapters: book.chapters.length,
    lessons,
    includedLessons,
    blocks,
    referencedSources: sourceIds.size
  };
}

export function getLessonExclusions(lesson: TextbookLesson): MessageExclusions {
  const exclusions: MessageExclusions = {};
  for (const block of lesson.blocks) {
    if (block.kind === "message-ref" && block.excludedSegments?.length) {
      exclusions[block.id] = [...block.excludedSegments];
    }
  }
  return exclusions;
}

export function resolveLessonBlockMessage(
  block: LessonBlock,
  sources: Record<string, SourceConversation>,
  order: number,
  chapter?: TextbookChapter,
  applyExclusions = true
): Message | null {
  if (block.included === false) return null;

  if (block.kind === "markdown") {
    if (!block.markdown.trim()) return null;
    const blocks: Block[] = [{ type: "markdown", value: block.markdown }];
    return {
      id: block.id,
      role: "assistant",
      label: block.title || "笔记",
      blocks,
      order,
      isCustomNote: true,
      ...(block.title ? { customTitle: block.title } : {}),
      ...(chapter ? { chapterId: chapter.id, chapterTitle: chapter.title } : {})
    };
  }

  const source = sources[block.conversationId];
  const rawMessage = source?.document.messages.find((m) => m.id === block.messageId);
  if (!rawMessage) return null;

  let materialized: Message = {
    ...rawMessage,
    id: block.id,
    order,
    blocks: block.editedBlocks ? block.editedBlocks : rawMessage.blocks,
    ...(chapter ? { chapterId: chapter.id, chapterTitle: chapter.title } : {}),
    sourceConversationId: block.conversationId,
    ...(source?.document.title ? { sourceConversationTitle: source.document.title } : {})
  };

  if (applyExclusions && block.excludedSegments?.length) {
    const tempDoc: ConversationDocument = {
      id: "temp-lesson",
      title: "",
      sourceUrl: source?.document.sourceUrl || "",
      source: source?.document.source || "none",
      messages: [materialized],
      assets: [],
      metadata: { messageCount: 1 }
    };
    const trimmed = applyMessageExclusions(tempDoc, { [materialized.id]: block.excludedSegments });
    if (!trimmed.messages.length) return null;
    materialized = trimmed.messages[0]!;
  }

  return materialized;
}

export function collectAssetsForSources(
  sources: Record<string, SourceConversation>,
  sourceIds?: Iterable<string>
): ExportAsset[] {
  let merged: ExportAsset[] = [];
  const ids = sourceIds ? Array.from(sourceIds) : Object.keys(sources);
  for (const id of ids) {
    const src = sources[id];
    if (src?.document.assets?.length) {
      merged = mergeAssets(merged, src.document.assets);
    }
  }
  return merged;
}

export function materializeLessonDocument(
  lesson: TextbookLesson,
  chapter: TextbookChapter | undefined,
  sources: Record<string, SourceConversation>,
  options: { applyExclusions?: boolean } = {}
): ConversationDocument {
  const applyExclusions = options.applyExclusions !== false;
  const messages: Message[] = [];
  const usedSourceIds = new Set<string>();

  for (const block of lesson.blocks) {
    if (block.kind === "message-ref") usedSourceIds.add(block.conversationId);
    const resolved = resolveLessonBlockMessage(block, sources, messages.length, chapter, applyExclusions);
    if (resolved) messages.push(resolved);
  }

  return {
    id: lesson.id,
    title: lesson.title || "未命名一讲",
    sourceUrl: "",
    source: "api-json",
    messages,
    assets: collectAssetsForSources(sources, usedSourceIds),
    metadata: {
      capturedAt: new Date().toISOString(),
      messageCount: messages.length
    }
  };
}

export function materializeChapterDocument(
  chapter: TextbookChapter,
  sources: Record<string, SourceConversation>,
  options: { applyExclusions?: boolean; includeLessonHeadings?: boolean } = {}
): ConversationDocument {
  const applyExclusions = options.applyExclusions !== false;
  const includeLessonHeadings = options.includeLessonHeadings !== false;
  const includedLessons = chapter.lessons.filter((l) => l.included !== false);
  const messages: Message[] = [];
  const usedSourceIds = new Set<string>();

  for (const lesson of includedLessons) {
    const lessonMsgs: Message[] = [];
    for (const block of lesson.blocks) {
      if (block.kind === "message-ref") usedSourceIds.add(block.conversationId);
      const resolved = resolveLessonBlockMessage(block, sources, messages.length + lessonMsgs.length, chapter, applyExclusions);
      if (resolved) lessonMsgs.push(resolved);
    }
    if (lessonMsgs.length === 0) continue;

    if (includeLessonHeadings && includedLessons.length >= 2) {
      const firstBlock = lessonMsgs[0]!;
      const alreadyHasTitle = firstBlock.blocks.some(
        (b) => (b.type === "markdown" || b.type === "text") && b.value.trim().startsWith("#")
      );
      if (!alreadyHasTitle && !firstBlock.interactive?.code) {
        messages.push({
          id: `${lesson.id}__heading`,
          role: "assistant",
          label: lesson.title,
          order: messages.length,
          isCustomNote: true,
          chapterId: chapter.id,
          chapterTitle: chapter.title,
          blocks: [{ type: "markdown", value: `## ${lesson.title}` }]
        });
      }
    }

    for (const m of lessonMsgs) {
      messages.push({ ...m, order: messages.length });
    }
  }

  return {
    id: chapter.id,
    title: chapter.title || "未命名章节",
    sourceUrl: "",
    source: "api-json",
    messages,
    assets: collectAssetsForSources(sources, usedSourceIds),
    metadata: {
      capturedAt: new Date().toISOString(),
      messageCount: messages.length
    }
  };
}

export function materializeTextbookDocument(
  book: TextbookDocument,
  sources: Record<string, SourceConversation>,
  options: { applyExclusions?: boolean } = {}
): ConversationDocument {
  const applyExclusions = options.applyExclusions !== false;
  const messages: Message[] = [];
  const usedSourceIds = getReferencedSourceIds(book);

  for (const chapter of book.chapters) {
    const chDoc = materializeChapterDocument(chapter, sources, {
      applyExclusions,
      includeLessonHeadings: true
    });
    for (const msg of chDoc.messages) {
      messages.push({ ...msg, order: messages.length });
    }
  }

  return {
    id: book.id,
    title: book.title || "未命名教材",
    sourceUrl: "",
    source: "api-json",
    messages,
    assets: collectAssetsForSources(sources, usedSourceIds),
    metadata: {
      capturedAt: book.updatedAt || book.createdAt,
      messageCount: messages.length
    }
  };
}
