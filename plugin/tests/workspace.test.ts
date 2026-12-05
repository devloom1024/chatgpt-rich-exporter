import { describe, expect, it } from "vitest";
import { strToU8, unzipSync, zipSync } from "fflate";
import type { ConversationDocument } from "../src/core/contracts";
import { buildExportFilename } from "../src/core/export";
import {
  createSourceBundle,
  packWorkspaceToSourceZipBytes,
  parseAnyZipToWorkspace,
  parseJsonToWorkspace,
  parseSourceZipFiles
} from "../src/core/source-bundle";
import {
  createCustomMarkdownItem,
  createEmptyWorkspace,
  createWorkspaceFromConversation,
  getWorkspaceExclusions,
  materializeWorkspaceDocument,
  mergeWorkspaceDocuments
} from "../src/core/workspace";

const makeConversation = (id: string, title: string, url: string, imgPath?: string): ConversationDocument => ({
  id,
  title,
  sourceUrl: url,
  source: "api-json",
  messages: [
    {
      id: "msg-1",
      role: "user",
      label: "你",
      order: 0,
      blocks: [{ type: "text", value: `${title} 提问` }]
    },
    {
      id: "msg-2",
      role: "assistant",
      label: "ChatGPT",
      order: 1,
      blocks: [
        { type: "markdown", value: `# ${title} 核心内容\n\n第一段说明\n\n第二段冗余` },
        ...(imgPath ? [{ type: "image" as const, src: imgPath, alt: "配图" }] : [])
      ]
    }
  ],
  assets: imgPath
    ? [{
      id: "img-shared",
      kind: "image",
      mime: "image/png",
      localPath: imgPath,
      content: new Uint8Array([137, 80, 78, 71, 13, 10]),
      status: "downloaded"
    }]
    : [],
  metadata: { capturedAt: "2026-12-05T00:00:00.000Z", messageCount: 2 }
});

describe("WorkspaceDocument 与原始数据包 (source-package)", () => {
  it("从单会话无损创建 Workspace 并保留未选消息与非破坏性裁剪记录", () => {
    const conv = makeConversation("conv-a", "第一讲：基础", "https://chatgpt.com/c/aaa", "assets/images/img-a.png");
    const ws = createWorkspaceFromConversation(conv, {
      selectedIds: ["msg-2"],
      exclusions: { "msg-2": [2] }
    });

    expect(ws.schemaVersion).toBe(1);
    expect(ws.conversations["conv-a"]?.messages).toHaveLength(2);
    expect(ws.chapters).toHaveLength(1);
    expect(ws.chapters[0]?.items).toHaveLength(1);

    const item = ws.chapters[0]!.items[0]!;
    expect(item.kind).toBe("message");
    if (item.kind === "message") {
      expect(item.excludedSegments).toEqual([2]);
    }

    const exclusions = getWorkspaceExclusions(ws);
    expect(exclusions[item.id]).toEqual([2]);

    // Applying exclusions strips block index 2 ("第二段冗余")
    const materialized = materializeWorkspaceDocument(ws, { applyExclusions: true });
    expect(materialized.messages).toHaveLength(1);
    const renderedText = materialized.messages[0]!.blocks
      .map((b) => ("value" in b ? b.value : ""))
      .join("\n");
    expect(renderedText).toContain("第一段说明");
    expect(renderedText).not.toContain("第二段冗余");

    // Non-destructive preview keeps all blocks intact
    const fullPreview = materializeWorkspaceDocument(ws, { applyExclusions: false });
    const fullText = fullPreview.messages[0]!.blocks
      .map((b) => ("value" in b ? b.value : ""))
      .join("\n");
    expect(fullText).toContain("第二段冗余");
  });

  it("合并多个会话时自动消解同 msg-id 冲突并去重共享资源", () => {
    const convA = makeConversation("conv-a", "第一讲", "https://chatgpt.com/c/aaa", "assets/images/img-shared.png");
    const convB = makeConversation("conv-b", "第二讲", "https://chatgpt.com/c/bbb", "assets/images/img-shared.png");

    const wsA = createWorkspaceFromConversation(convA, { selectedIds: ["msg-2"] });
    const wsB = createWorkspaceFromConversation(convB, { selectedIds: ["msg-2"] });

    const merged = mergeWorkspaceDocuments(wsA, wsB);

    expect(Object.keys(merged.conversations)).toHaveLength(2);
    expect(merged.chapters).toHaveLength(2);
    expect(merged.assets).toHaveLength(1);

    const materialized = materializeWorkspaceDocument(merged);
    expect(materialized.messages).toHaveLength(2);
    expect(materialized.messages[0]!.id).not.toBe(materialized.messages[1]!.id);
    expect(materialized.messages[0]!.order).toBe(0);
    expect(materialized.messages[1]!.order).toBe(1);
  });

  it("支持自定义 Markdown 导语块与消息自定义标题", () => {
    const conv = makeConversation("conv-a", "第一讲", "https://chatgpt.com/c/aaa");
    const ws = createWorkspaceFromConversation(conv, { selectedIds: ["msg-2"] });
    const note = createCustomMarkdownItem("## 课程导读\n\n本教程汇总自两次对话。", "课程导读");
    ws.chapters[0]!.items.unshift(note);
    const msgItem = ws.chapters[0]!.items[1]!;
    if (msgItem.kind === "message") {
      msgItem.customTitle = "重命名后的标题";
    }

    const materialized = materializeWorkspaceDocument(ws);
    expect(materialized.messages).toHaveLength(2);
    expect(materialized.messages[0]!.isCustomNote).toBe(true);
    expect(materialized.messages[0]!.customTitle).toBe("课程导读");
    expect(materialized.messages[1]!.customTitle).toBe("重命名后的标题");
  });

  it("source-package ZIP 打包与解包往返完全无损（含二进制图片）", () => {
    const convA = makeConversation("conv-a", "会话 A", "https://chatgpt.com/c/aaa", "assets/images/img-a.png");
    const convB = makeConversation("conv-b", "会话 B", "https://chatgpt.com/c/bbb");
    const ws = mergeWorkspaceDocuments(
      createWorkspaceFromConversation(convA, { selectedIds: ["msg-1", "msg-2"], exclusions: { "msg-2": [1] } }),
      createWorkspaceFromConversation(convB, { selectedIds: ["msg-2"] })
    );

    const bundle = createSourceBundle(ws);
    expect(bundle.entry).toBe("workspace.json");
    expect(bundle.files.some((f) => f.path === "conversations/conv-a.json")).toBe(true);
    expect(bundle.files.some((f) => f.path === "conversations/conv-b.json")).toBe(true);
    expect(bundle.files.some((f) => f.path === "assets/images/img-a.png")).toBe(true);

    const zipBytes = packWorkspaceToSourceZipBytes(ws);
    const unzipped = unzipSync(zipBytes);
    const restored = parseSourceZipFiles(unzipped);

    expect(restored.title).toBe(ws.title);
    expect(Object.keys(restored.conversations)).toHaveLength(2);
    expect(restored.chapters).toHaveLength(2);
    expect(restored.assets).toHaveLength(1);
    expect(restored.assets[0]?.content).toBeInstanceOf(Uint8Array);
    expect(Array.from(restored.assets[0]?.content as Uint8Array)).toEqual([137, 80, 78, 71, 13, 10]);

    const parsedAny = parseAnyZipToWorkspace(zipBytes);
    expect(parsedAny.kind).toBe("source");
    expect(parsedAny.workspace.chapters).toHaveLength(2);
  });

  it("兼容导入历史 HTML 资源包 (data.js)、MDX 资源包与纯 JSON", () => {
    const conv = makeConversation("conv-legacy", "历史 HTML 会话", "https://chatgpt.com/c/old", "assets/images/old.png");
    const htmlZip = zipSync({
      "data.js": strToU8(`window.__CHATGPT_EXPORT_DATA__ = ${JSON.stringify({ ...conv, assets: [{ ...conv.assets[0], content: undefined }] })};\n`),
      "assets/images/old.png": new Uint8Array([1, 2, 3])
    });

    const fromHtml = parseAnyZipToWorkspace(htmlZip);
    expect(fromHtml.kind).toBe("legacy-html");
    expect(fromHtml.workspace.title).toBe("历史 HTML 会话");
    expect(fromHtml.workspace.assets[0]?.content).toEqual(new Uint8Array([1, 2, 3]));

    const fromJson = parseJsonToWorkspace(conv);
    expect(fromJson.conversations["conv-legacy"]?.messages).toHaveLength(2);

    const emptyMerged = mergeWorkspaceDocuments(createEmptyWorkspace(), fromJson);
    expect(emptyMerged.title).toBe("历史 HTML 会话");
  });

  it("生成正确的 source-package 下载文件名", () => {
    expect(buildExportFilename({
      documentTitle: "半导体课程合集",
      format: "source-package"
    })).toBe("半导体课程合集-source.zip");
  });
});
