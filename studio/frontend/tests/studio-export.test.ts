import { describe, expect, it } from "vitest";
import { strFromU8, unzipSync } from "fflate";
import { DEFAULT_EXPORT_SETTINGS, type ConversationDocument } from "@core/contracts";
import {
  appendChaptersToTextbook,
  createEmptyTextbook,
  createSourceConversation
} from "@core/textbook";
import { createSourcesOnlyBundle, packBundleBytes } from "@core/textbook-export";
import { exportSourcesPack, exportTextbook } from "../src/loaders/exporter";
import { importStudioFile } from "../src/loaders/importer";
import {
  deleteBookFromDb,
  deleteSourceFromDb,
  loadStudioSnapshot,
  saveBookToDb,
  saveSourcesToDb
} from "../src/storage/studio-db";

function sampleConversation(id: string, title: string, imgPath: string): ConversationDocument {
  return {
    id,
    title,
    sourceUrl: `https://chatgpt.com/c/${id}`,
    source: "api-json",
    messages: [
      { id: "u1", role: "user", label: "你", order: 0, blocks: [{ type: "text", value: `讲一下 ${title}` }] },
      {
        id: "a1",
        role: "assistant",
        label: "ChatGPT",
        order: 1,
        blocks: [
          { type: "markdown", value: `# ${title}\n\n这是来自 **${title}** 的正文内容。` },
          { type: "image", src: imgPath, alt: `${title} 配图` }
        ]
      }
    ],
    assets: [
      {
        id: `img-${id}`,
        kind: "image",
        mime: "image/png",
        localPath: imgPath,
        content: new Uint8Array([137, 80, 78, 71]),
        status: "downloaded"
      }
    ],
    metadata: { capturedAt: "2026-12-05T00:00:00Z", messageCount: 2 }
  };
}

describe("Studio 全局素材库 + 三级教材导入导出与持久化", () => {
  it("导入纯素材源包存入全局素材库，快速建章后支持按讲/按章/整本与自包含源包导出", async () => {
    const src1 = createSourceConversation(sampleConversation("c1", "第 01 讲：概念", "assets/images/c1.png"));
    const src2 = createSourceConversation(sampleConversation("c2", "第 02 讲：实战", "assets/images/c2.png"));

    const file1 = new File([packBundleBytes(createSourcesOnlyBundle([src1])) as BlobPart], "c1-source.zip", { type: "application/zip" });
    const file2 = new File([packBundleBytes(createSourcesOnlyBundle([src2])) as BlobPart], "c2-source.zip", { type: "application/zip" });

    const imported1 = await importStudioFile(file1);
    const imported2 = await importStudioFile(file2);
    expect(imported1.kind).toBe("sources");
    expect(imported2.kind).toBe("sources");

    const sourcesRecord = {
      [imported1.sources[0]!.id]: imported1.sources[0]!,
      [imported2.sources[0]!.id]: imported2.sources[0]!
    };

    let book = createEmptyTextbook("完整电路教材");
    book = appendChaptersToTextbook(book, Object.values(sourcesRecord), {
      strategy: "assistant-per-lesson",
      sortOrder: "natural-title"
    }).book;

    expect(book.chapters).toHaveLength(2);
    expect(book.chapters[0]?.lessons).toHaveLength(1);

    // 1. per-lesson HTML export -> chapter subdirectories + assets
    const htmlOut = exportTextbook(book, sourcesRecord, "html-package", {
      ...DEFAULT_EXPORT_SETTINGS,
      splitMode: "per-lesson"
    });
    expect(htmlOut.filename).toBe("完整电路教材-html.zip");
    const htmlZip = unzipSync(new Uint8Array(await htmlOut.blob.arrayBuffer()));
    expect(htmlZip["index.html"]).toBeDefined();
    expect(htmlZip["assets/images/c1.png"]).toBeDefined();
    expect(htmlZip["assets/images/c2.png"]).toBeDefined();

    // 2. per-chapter Obsidian Markdown package -> 2 chapter files
    const mdPkgOut = exportTextbook(book, sourcesRecord, "markdown-package", {
      ...DEFAULT_EXPORT_SETTINGS,
      splitMode: "per-chapter"
    });
    const mdZip = unzipSync(new Uint8Array(await mdPkgOut.blob.arrayBuffer()));
    const chFiles = Object.keys(mdZip).filter((p) => p.startsWith("chapters/") && p.endsWith(".md"));
    expect(chFiles).toHaveLength(2);
    expect(strFromU8(mdZip[chFiles[0]!]!)).toContain("第 01 讲：概念");

    // 3. MDX package export (kept as export format even though MDX browser compiler was removed!)
    const mdxOut = exportTextbook(book, sourcesRecord, "mdx-package", {
      ...DEFAULT_EXPORT_SETTINGS,
      splitMode: "per-lesson"
    });
    const mdxZip = unzipSync(new Uint8Array(await mdxOut.blob.arrayBuffer()));
    expect(mdxZip["runtime/components.js"]).toBeDefined();
    expect(Object.keys(mdxZip).some((p) => p.endsWith(".mdx"))).toBe(true);

    // 4. Textbook lossless source package & pure sources backup
    const bookSourceOut = exportTextbook(book, sourcesRecord, "source-package", DEFAULT_EXPORT_SETTINGS);
    const reimportedBook = await importStudioFile(new File([bookSourceOut.blob], bookSourceOut.filename, { type: "application/zip" }));
    expect(reimportedBook.kind).toBe("textbook");

    const pureBackup = exportSourcesPack(Object.values(sourcesRecord), "素材备份");
    const reimportedSources = await importStudioFile(new File([pureBackup.blob], pureBackup.filename, { type: "application/zip" }));
    expect(reimportedSources.kind).toBe("sources");
    expect(reimportedSources.sources).toHaveLength(2);
  });

  it("双表持久化 (sources + books) 支持独立读写与删除", async () => {
    const src = createSourceConversation(sampleConversation("c-db", "持久化素材", "assets/images/c-db.png"));
    let book = createEmptyTextbook("持久化教材");
    book = appendChaptersToTextbook(book, [src], { strategy: "assistant-per-lesson" }).book;

    await saveSourcesToDb([src]);
    await saveBookToDb(book);

    const snap = await loadStudioSnapshot();
    expect(snap.sources.some((s) => s.id === "c-db")).toBe(true);
    expect(snap.books.some((b) => b.id === book.id)).toBe(true);

    await deleteBookFromDb(book.id);
    await deleteSourceFromDb(src.id);
    const after = await loadStudioSnapshot();
    expect(after.books.some((b) => b.id === book.id)).toBe(false);
    expect(after.sources.some((s) => s.id === "c-db")).toBe(false);
  });
});
