import { describe, expect, it } from "vitest";
import { strFromU8, unzipSync } from "fflate";
import { DEFAULT_EXPORT_SETTINGS, type ConversationDocument } from "@core/contracts";
import { packWorkspaceToSourceZipBytes } from "@core/source-bundle";
import { createWorkspaceFromConversation, mergeWorkspaceDocuments } from "@core/workspace";
import { loadPreviewFile } from "../src/loaders/bundle";
import { buildMdxPreviewFromWorkspace, generateStudioExport } from "../src/loaders/exporter";
import {
  deleteWorkspaceFromDb,
  listSavedWorkspaces,
  loadWorkspaceFromDb,
  saveWorkspaceToDb
} from "../src/storage/workspace-db";

function sampleConversation(id: string, title: string, imgPath: string): ConversationDocument {
  return {
    id,
    title,
    sourceUrl: `https://chatgpt.com/c/${id}`,
    source: "api-json",
    messages: [
      {
        id: "m1",
        role: "assistant",
        label: "ChatGPT",
        order: 0,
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
    metadata: { messageCount: 1 }
  };
}

describe("Studio 多源包合并与再导出", () => {
  it("连续加载两个 source-package、合并后可重新导出 HTML / MDX / Markdown / Source 包", async () => {
    const ws1 = createWorkspaceFromConversation(sampleConversation("c1", "第 01 讲：概念", "assets/images/c1.png"));
    const ws2 = createWorkspaceFromConversation(sampleConversation("c2", "第 02 讲：实战", "assets/images/c2.png"));

    const file1 = new File([packWorkspaceToSourceZipBytes(ws1) as BlobPart], "c1-source.zip", { type: "application/zip" });
    const file2 = new File([packWorkspaceToSourceZipBytes(ws2) as BlobPart], "c2-source.zip", { type: "application/zip" });

    const loaded1 = await loadPreviewFile(file1);
    const loaded2 = await loadPreviewFile(file2);
    expect(loaded1.sourceKind).toBe("source");
    expect(loaded2.sourceKind).toBe("source");
    expect(loaded1.workspace).toBeDefined();
    expect(loaded2.workspace).toBeDefined();

    const merged = mergeWorkspaceDocuments(loaded1.workspace!, loaded2.workspace!);
    merged.title = "完整教程合集";

    // MDX preview synthesis
    const preview = buildMdxPreviewFromWorkspace(merged);
    expect(preview.mdx).toContain("第 01 讲：概念");
    expect(preview.mdx).toContain("第 02 讲：实战");
    expect(preview.assetUrlMap["assets/images/c1.png"]).toMatch(/^data:image\/png;base64,/);
    expect(preview.assetUrlMap["assets/images/c2.png"]).toMatch(/^data:image\/png;base64,/);

    // Re-export HTML package
    const htmlOut = generateStudioExport(merged, "html-package", DEFAULT_EXPORT_SETTINGS);
    expect(htmlOut.filename).toBe("完整教程合集-html.zip");
    const htmlZip = unzipSync(new Uint8Array(await htmlOut.blob.arrayBuffer()));
    expect(htmlZip["index.html"]).toBeDefined();
    expect(htmlZip["assets/images/c1.png"]).toBeDefined();
    expect(htmlZip["assets/images/c2.png"]).toBeDefined();
    const dataJs = strFromU8(htmlZip["data.js"]!);
    expect(dataJs).toContain("第 01 讲：概念");
    expect(dataJs).toContain("第 02 讲：实战");

    // Re-export MDX package (per-message split)
    const mdxOut = generateStudioExport(merged, "mdx-package", { ...DEFAULT_EXPORT_SETTINGS, splitMode: "per-message" });
    const mdxZip = unzipSync(new Uint8Array(await mdxOut.blob.arrayBuffer()));
    const mdxPaths = Object.keys(mdxZip).filter((p) => p.startsWith("messages/") && p.endsWith(".mdx"));
    expect(mdxPaths).toHaveLength(2);
    expect(mdxZip["assets/images/c1.png"]).toBeDefined();
    expect(mdxZip["assets/images/c2.png"]).toBeDefined();

    // Re-export Obsidian Markdown package
    const mdPkgOut = generateStudioExport(merged, "markdown-package", DEFAULT_EXPORT_SETTINGS);
    const mdPkgZip = unzipSync(new Uint8Array(await mdPkgOut.blob.arrayBuffer()));
    const mdText = strFromU8(mdPkgZip["conversation.md"]!);
    expect(mdText).toContain("第 01 讲：概念");
    expect(mdText).toContain("第 02 讲：实战");

    // Re-export updated source package
    const sourceOut = generateStudioExport(merged, "source-package", DEFAULT_EXPORT_SETTINGS);
    expect(sourceOut.filename).toBe("完整教程合集-source.zip");
    const sourceZip = unzipSync(new Uint8Array(await sourceOut.blob.arrayBuffer()));
    expect(sourceZip["workspace.json"]).toBeDefined();
    expect(sourceZip["conversations/c1.json"]).toBeDefined();
    expect(sourceZip["conversations/c2.json"]).toBeDefined();
  });

  it("支持多工程本地持久化读写、列表与删除", async () => {
    const ws = createWorkspaceFromConversation(sampleConversation("c-db", "持久化工程", "assets/images/c-db.png"));
    await saveWorkspaceToDb(ws);

    const list = await listSavedWorkspaces();
    expect(list.some((item) => item.id === ws.id && item.title === "持久化工程")).toBe(true);

    const loaded = await loadWorkspaceFromDb(ws.id);
    expect(loaded?.id).toBe(ws.id);
    expect(loaded?.assets[0]?.content).toEqual(new Uint8Array([137, 80, 78, 71]));

    await deleteWorkspaceFromDb(ws.id);
    const afterDelete = await loadWorkspaceFromDb(ws.id);
    expect(afterDelete).toBeUndefined();
  });
});
