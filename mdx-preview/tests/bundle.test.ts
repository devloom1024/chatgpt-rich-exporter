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

  it("把 ZIP 内的 SVG 资源转换为可预览的 data URL", async () => {
    const file = new File([zipSync({
      "conversation-data.json": strToU8(JSON.stringify({
        id: "c2", title: "图形", sourceUrl: "", source: "none", messages: [],
        assets: [{ id: "svg-1", kind: "svg", mime: "image/svg+xml", localPath: "assets/svg/svg-1.svg", status: "embedded" }],
        metadata: { messageCount: 0 }
      })),
      "conversation.mdx": strToU8("![SVG 图形](assets/svg/svg-1.svg)"),
      "assets/svg/svg-1.svg": strToU8("<svg></svg>")
    })], "graphics.zip", { type: "application/zip" });

    const loaded = await loadPreviewFile(file);

    expect(loaded.document?.assets[0]?.sourceUrl).toMatch(/^data:image\/svg\+xml;base64,/);
    expect(loaded.mdx).toContain("data:image\/svg+xml;base64,");
  });

  it("加载 ZIP 内的 assets/dil/*.json 供 InteractiveDil 实时渲染", async () => {
    const dilPayload = {
      kind: "dil",
      code: 'DIL.render(__dil.jsx(() => __dil.jsx("text", null, "交互组件加载成功")))',
      constants: {}
    };
    const file = new File([zipSync({
      "conversation-data.json": strToU8(JSON.stringify({
        id: "c3", title: "交互", sourceUrl: "", source: "api-json", messages: [], assets: [], metadata: { messageCount: 0 }
      })),
      "conversation.mdx": strToU8('<Message><InteractiveDil id="m1" src="assets/dil/m1.json" /></Message>'),
      "assets/dil/m1.json": strToU8(JSON.stringify(dilPayload))
    })], "interactive.zip", { type: "application/zip" });

    const loaded = await loadPreviewFile(file);

    expect(loaded.interactiveMap?.["assets/dil/m1.json"]?.code).toContain("交互组件加载成功");
    expect(loaded.interactiveMap?.["m1"]?.code).toContain("交互组件加载成功");
    expect(loaded.mdx).toContain('src="assets/dil/m1.json"');
  });
});
