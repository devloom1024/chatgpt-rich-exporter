import { describe, expect, it } from "vitest";
import { strFromU8, unzipSync } from "fflate";
import { DEFAULT_EXPORT_SETTINGS, type ConversationDocument } from "../src/core/contracts";
import { packWorkspaceToSourceZipBytes } from "../src/core/source-bundle";
import {
  addChapterToBook,
  addLessonToChapter,
  addMarkdownBlockToLesson,
  addMessageRefBlockToLesson,
  appendChaptersToTextbook,
  buildChaptersFromSources,
  countTextbookStats,
  createEmptyTextbook,
  createSourceConversation,
  deleteChapterFromBook,
  getReferencedSourceIds,
  materializeLessonDocument,
  mergeLessonIntoPrevious,
  moveLessonInBook,
  renameChapterInBook,
  renameLessonInBook,
  reorderBlockInLesson,
  sortSources,
  toggleBlockSegmentExclusionInBook
} from "../src/core/textbook";
import {
  createSourcesOnlyBundle,
  createTextbookExportBundle,
  createTextbookSourceBundle,
  packBundleBytes,
  parseAnyZipToStudioImport
} from "../src/core/textbook-export";
import { createWorkspaceFromConversation } from "../src/core/workspace";

function makeConv(id: string, title: string, capturedAt: string, imgPath?: string): ConversationDocument {
  return {
    id,
    title,
    sourceUrl: `https://chatgpt.com/c/${id}`,
    source: "api-json",
    messages: [
      { id: "u1", role: "user", label: "你", order: 0, blocks: [{ type: "text", value: `请讲 ${title} 第一部分` }] },
      {
        id: "a1",
        role: "assistant",
        label: "ChatGPT",
        order: 1,
        blocks: [
          { type: "markdown", value: `# ${title} - 概念\n\n核心段落\n\n废话段落` },
          ...(imgPath ? [{ type: "image" as const, src: imgPath, alt: "示意图" }] : [])
        ]
      },
      { id: "u2", role: "user", label: "你", order: 2, blocks: [{ type: "text", value: "再补充一个实验" }] },
      {
        id: "a2",
        role: "assistant",
        label: "ChatGPT",
        order: 3,
        blocks: [{ type: "markdown", value: `# ${title} - 实验\n\n动手步骤` }]
      }
    ],
    assets: imgPath
      ? [{
        id: `img-${id}`,
        kind: "image",
        mime: "image/png",
        localPath: imgPath,
        content: new Uint8Array([137, 80, 78, 71]),
        status: "downloaded"
      }]
      : [],
    metadata: { capturedAt, messageCount: 4 }
  };
}

describe("全局素材库与三级教材模型 (Chapter -> Lesson -> Block)", () => {
  it("支持按导入顺序、自然数标题顺序与创建时间排序素材", () => {
    const s10 = createSourceConversation(makeConv("c10", "第 10 讲：进阶", "2026-12-03T10:00:00Z"));
    const s2 = createSourceConversation(makeConv("c2", "第 2 讲：基础", "2026-12-01T10:00:00Z"));
    const s1 = createSourceConversation(makeConv("c1", "第 1 讲：导论", "2026-12-02T10:00:00Z"));

    expect(sortSources([s10, s2, s1], "selection").map((s) => s.id)).toEqual(["c10", "c2", "c1"]);
    expect(sortSources([s10, s2, s1], "natural-title").map((s) => s.id)).toEqual(["c1", "c2", "c10"]);
    expect(sortSources([s10, s2, s1], "created-time").map((s) => s.id)).toEqual(["c2", "c1", "c10"]);
  });

  it("支持 3 种快速建讲策略：助手回复一讲 / 一问一答一讲 / 整会话合一讲", () => {
    const src = createSourceConversation(makeConv("c1", "电路基础", "2026-12-01T00:00:00Z"));

    const byAssistant = buildChaptersFromSources([src], { strategy: "assistant-per-lesson" });
    expect(byAssistant).toHaveLength(1);
    expect(byAssistant[0]!.lessons).toHaveLength(2);
    expect(byAssistant[0]!.lessons[0]!.title).toBe("电路基础 - 概念");
    expect(byAssistant[0]!.lessons[0]!.blocks).toHaveLength(1);

    const byQa = buildChaptersFromSources([src], { strategy: "qa-pair-per-lesson" });
    expect(byQa[0]!.lessons).toHaveLength(2);
    expect(byQa[0]!.lessons[0]!.blocks).toHaveLength(2); // u1 + a1

    const whole = buildChaptersFromSources([src], { strategy: "whole-session-one-lesson" });
    expect(whole[0]!.lessons).toHaveLength(1);
    expect(whole[0]!.lessons[0]!.blocks).toHaveLength(4);
  });

  it("支持新建空白教材、跨会话引用拼装到同一讲、合并两讲、排序与非破坏性块裁剪", () => {
    const srcA = createSourceConversation(makeConv("ca", "会话 A", "2026-12-01T00:00:00Z", "assets/images/ca.png"));
    const srcB = createSourceConversation(makeConv("cb", "会话 B", "2026-12-02T00:00:00Z"));
    const sources = { [srcA.id]: srcA, [srcB.id]: srcB };

    let book = createEmptyTextbook("电路入门教材");
    expect(book.chapters).toHaveLength(0);

    const ch1 = addChapterToBook(book, "第一章");
    book = renameChapterInBook(ch1.book, ch1.chapter.id, "第 1 章：核心概念");

    const les1 = addLessonToChapter(book, ch1.chapter.id, "第 01 讲：初识电流");
    book = les1.book;

    // Add intro markdown + message from Session A + message from Session B into Lesson 1!
    const noteRes = addMarkdownBlockToLesson(book, les1.lesson.id, "本讲汇总自两次对话。", "导语");
    book = noteRes.book;
    const refA = addMessageRefBlockToLesson(book, les1.lesson.id, srcA, "a1");
    book = refA.book;
    const refB = addMessageRefBlockToLesson(book, les1.lesson.id, srcB, "a2");
    book = refB.book;

    // Exclude block index 2 ("废话段落") inside refA
    book = toggleBlockSegmentExclusionInBook(book, les1.lesson.id, refA.block!.id, 2);

    // Reorder: move refB before refA
    book = reorderBlockInLesson(book, les1.lesson.id, 2, 1);

    const materialized = materializeLessonDocument(book.chapters[0]!.lessons[0]!, book.chapters[0], sources, {
      applyExclusions: true
    });
    expect(materialized.messages).toHaveLength(3);
    expect(materialized.messages[0]!.isCustomNote).toBe(true);
    expect(materialized.messages[1]!.sourceConversationId).toBe("cb");
    expect(materialized.messages[2]!.sourceConversationId).toBe("ca");
    const textA = materialized.messages[2]!.blocks.map((b) => ("value" in b ? b.value : "")).join("\n");
    expect(textA).toContain("核心段落");
    expect(textA).not.toContain("废话段落");

    // Add a 2nd lesson and merge it into lesson 1
    const les2 = addLessonToChapter(book, ch1.chapter.id, "临时补充");
    book = renameLessonInBook(les2.book, les2.lesson.id, "补充实验");
    book = addMarkdownBlockToLesson(book, les2.lesson.id, "课后练习题").book;
    const merged = mergeLessonIntoPrevious(book, les2.lesson.id);
    book = merged.book;
    expect(book.chapters[0]!.lessons).toHaveLength(1);
    expect(book.chapters[0]!.lessons[0]!.blocks).toHaveLength(4);

    // Move lesson across chapters & delete chapter preserving lessons
    const ch2 = addChapterToBook(book, "第 2 章");
    book = moveLessonInBook(ch2.book, les1.lesson.id, ch2.chapter.id, 0);
    expect(book.chapters[0]!.lessons).toHaveLength(0);
    expect(book.chapters[1]!.lessons).toHaveLength(1);
    book = deleteChapterFromBook(book, ch2.chapter.id, { preserveLessons: true });
    expect(book.chapters).toHaveLength(1);
    expect(book.chapters[0]!.lessons).toHaveLength(1);
    expect(countTextbookStats(book).referencedSources).toBe(2);
  });

  it("纯素材源包不创建教材；教材源包仅打包实际引用的会话并兼容导入 v1 包", () => {
    const srcA = createSourceConversation(makeConv("ca", "会话 A", "2026-12-01T00:00:00Z", "assets/images/ca.png"));
    const srcB = createSourceConversation(makeConv("cb", "会话 B（未引用）", "2026-12-02T00:00:00Z", "assets/images/cb.png"));
    const allSources = { [srcA.id]: srcA, [srcB.id]: srcB };

    // 1. Pure sources pack
    const pureZip = packBundleBytes(createSourcesOnlyBundle([srcA, srcB], "素材包"));
    const importedPure = parseAnyZipToStudioImport(pureZip);
    expect(importedPure.kind).toBe("sources");
    expect(importedPure.sources).toHaveLength(2);
    expect(importedPure.sources[0]!.document.assets[0]?.content).toEqual(new Uint8Array([137, 80, 78, 71]));

    // 2. Textbook pack referencing only srcA
    let book = createEmptyTextbook("仅引用 A 的教材");
    book = appendChaptersToTextbook(book, [srcA], { strategy: "assistant-per-lesson" }).book;
    expect(Array.from(getReferencedSourceIds(book))).toEqual(["ca"]);

    const bookZip = packBundleBytes(createTextbookSourceBundle(book, allSources));
    const rawZipFiles = unzipSync(bookZip);
    expect(rawZipFiles["sources/ca.json"]).toBeDefined();
    expect(rawZipFiles["sources/cb.json"]).toBeUndefined();
    expect(rawZipFiles["assets/images/ca.png"]).toBeDefined();
    expect(rawZipFiles["assets/images/cb.png"]).toBeUndefined();

    const importedBook = parseAnyZipToStudioImport(bookZip);
    expect(importedBook.kind).toBe("textbook");
    if (importedBook.kind === "textbook") {
      expect(importedBook.book.title).toBe("仅引用 A 的教材");
      expect(importedBook.sources).toHaveLength(1);
      expect(importedBook.sources[0]!.document.assets[0]?.content).toEqual(new Uint8Array([137, 80, 78, 71]));
    }

    // 3. V1 Workspace ZIP backward compatibility
    const v1Ws = createWorkspaceFromConversation(srcA.document, { selectedIds: ["a1"] });
    const v1Zip = packWorkspaceToSourceZipBytes(v1Ws);
    const migrated = parseAnyZipToStudioImport(v1Zip);
    expect(migrated.kind).toBe("textbook");
    if (migrated.kind === "textbook") {
      expect(migrated.book.chapters[0]?.lessons).toHaveLength(1);
      expect(migrated.sources).toHaveLength(1);
    }
  });

  it("支持 按讲分文件 (per-lesson)、按章分文件 (per-chapter) 与 整本单文件 (single) 导出", () => {
    const srcA = createSourceConversation(makeConv("ca", "基础概念", "2026-12-01T00:00:00Z", "assets/images/ca.png"));
    const srcB = createSourceConversation(makeConv("cb", "电路实战", "2026-12-02T00:00:00Z"));
    const sources = { [srcA.id]: srcA, [srcB.id]: srcB };

    let book = createEmptyTextbook("物理电路教材");
    book = appendChaptersToTextbook(book, [srcA, srcB], { strategy: "assistant-per-lesson" }).book;

    // 1. per-lesson HTML -> chapter folders + index.html + assets
    const perLessonHtml = createTextbookExportBundle(book, sources, "html-package", {
      ...DEFAULT_EXPORT_SETTINGS,
      splitMode: "per-lesson"
    });
    const lessonHtmlPaths = perLessonHtml.files.map((f) => f.path);
    expect(lessonHtmlPaths).toContain("index.html");
    expect(lessonHtmlPaths.some((p) => p.startsWith("01-基础概念/") && p.endsWith(".html"))).toBe(true);
    expect(lessonHtmlPaths.some((p) => p.startsWith("02-电路实战/") && p.endsWith(".html"))).toBe(true);
    expect(lessonHtmlPaths).toContain("assets/images/ca.png");
    const htmlIdx = perLessonHtml.files.find((f) => f.path === "index.html")!.content as string;
    expect(htmlIdx).toContain("index-chapter-heading");
    expect(htmlIdx).toContain("基础概念");
    expect(htmlIdx).toContain("电路实战");

    // 2. per-chapter Markdown-package -> 2 chapter files in chapters/
    const perChapterMd = createTextbookExportBundle(book, sources, "markdown-package", {
      ...DEFAULT_EXPORT_SETTINGS,
      splitMode: "per-chapter"
    });
    const chapterMdFiles = perChapterMd.files.filter((f) => f.path.startsWith("chapters/") && f.path.endsWith(".md"));
    expect(chapterMdFiles).toHaveLength(2);
    const ch1Md = chapterMdFiles[0]!.content as string;
    expect(ch1Md).toContain("基础概念 - 概念");
    expect(ch1Md).toContain("基础概念 - 实验");
    expect(ch1Md).toContain("../assets/images/ca.png");

    // 3. single Markdown -> 1 file with everything
    const singleMd = createTextbookExportBundle(book, sources, "markdown", {
      ...DEFAULT_EXPORT_SETTINGS,
      splitMode: "single"
    });
    expect(singleMd.files).toHaveLength(1);
    const allText = singleMd.files[0]!.content as string;
    expect(allText).toContain("基础概念 - 概念");
    expect(allText).toContain("电路实战 - 实验");
  });
});
