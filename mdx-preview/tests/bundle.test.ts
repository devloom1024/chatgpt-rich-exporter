import { zipSync, strToU8 } from "fflate";
import { describe, expect, it } from "vitest";
import { loadPreviewFile } from "../src/loaders/bundle";

describe("MDX 资源包加载", () => {
  it("读取 JSON 文档和 MDX 入口", async () => {
    const file = new File([zipSync({
      "conversation-data.json": strToU8(JSON.stringify({
        id: "c1",
        title: "测试",
        sourceUrl: "",
        source: "none",
        messages: [],
        assets: [],
        metadata: { messageCount: 0 }
      })),
      "conversation.mdx": strToU8("<Message>你好</Message>")
    })], "conversation.zip", { type: "application/zip" });

    const loaded = await loadPreviewFile(file);

    expect(loaded.document?.title).toBe("测试");
    expect(loaded.mdx).toContain("<Message>");
  });
});
