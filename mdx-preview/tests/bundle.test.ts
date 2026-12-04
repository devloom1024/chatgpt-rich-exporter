import { zipSync, strToU8 } from "fflate";
import { describe, expect, it } from "vitest";
import { loadPreviewFile } from "../src/loaders/bundle";

describe("MDX 资源包加载", () => {
  it("读取 JSON 文档和标准 MDX 入口", async () => {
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
      "conversation.mdx": strToU8("# 你好\n\n这是标准 Markdown 正文。")
    })], "conversation-mdx.zip", { type: "application/zip" });

    const loaded = await loadPreviewFile(file);

    expect(loaded.document?.title).toBe("测试");
    expect(loaded.mdx).toContain("# 你好");
  });

  it("保留 MDX 内的相对路径并把 ZIP 内的 SVG 资源映射为可预览的 URL", async () => {
    const file = new File([zipSync({
      "conversation-data.json": strToU8(JSON.stringify({
        id: "c2", title: "图形", sourceUrl: "", source: "none", messages: [],
        assets: [{ id: "svg-1", kind: "svg", mime: "image/svg+xml", localPath: "assets/svg/svg-1.svg", status: "embedded" }],
        metadata: { messageCount: 0 }
      })),
      "conversation.mdx": strToU8("![SVG 图形](./assets/svg/svg-1.svg)"),
      "assets/svg/svg-1.svg": strToU8("<svg></svg>")
    })], "graphics-mdx.zip", { type: "application/zip" });

    const loaded = await loadPreviewFile(file);

    expect(loaded.document?.assets[0]?.sourceUrl).toMatch(/^data:image\/svg\+xml;base64,/);
    expect(loaded.assetUrlMap?.["assets/svg/svg-1.svg"]).toMatch(/^data:image\/svg\+xml;base64,/);
    expect(loaded.mdx).toBe("![SVG 图形](./assets/svg/svg-1.svg)");
  });

  it("加载 ZIP 内的 assets/widgets/*.js 并重写内部本地图片地址", async () => {
    const widgetPayload = {
      kind: "dil",
      code: 'DIL.render(__dil.jsx(() => __dil.jsx("text", null, "JS Widget OK")))',
      constants: {},
      appData: {
        opGenui: {
          componentResults: {
            "img-1": {
              componentName: "AsyncImage",
              state: { images: [{ content_url: "./assets/images/demo.png", title: "本地图" }] }
            }
          }
        }
      }
    };
    const file = new File([zipSync({
      "conversation.mdx": strToU8('import { InteractiveWidget } from "./runtime/components.js";\nimport widget1 from "./assets/widgets/m1-widget-1.js";\n\n<InteractiveWidget id={"m1-widget-1"} data={widget1} />'),
      "assets/widgets/m1-widget-1.js": strToU8(`export default ${JSON.stringify(widgetPayload)};\n`),
      "assets/images/demo.png": new Uint8Array([137, 80, 78, 71])
    })], "widget-esm-mdx.zip", { type: "application/zip" });

    const loaded = await loadPreviewFile(file);

    expect(loaded.interactiveMap?.["assets/widgets/m1-widget-1.js"]?.code).toContain("JS Widget OK");
    expect(loaded.interactiveMap?.["m1-widget-1"]?.code).toContain("JS Widget OK");
    const resolvedState = loaded.interactiveMap?.["m1-widget-1"]?.appData as {
      opGenui: { componentResults: { "img-1": { state: { images: Array<{ content_url: string }> } } } };
    };
    expect(resolvedState.opGenui.componentResults["img-1"].state.images[0]?.content_url).toMatch(/^data:image\/png;base64,/);
    expect(loaded.mdx).toContain('import widget1 from "./assets/widgets/m1-widget-1.js";');
  });

  it("兼容加载每条消息独立文件的 MDX 资源包（messages/*.mdx 与 ../assets/ 相对路径）", async () => {
    const file = new File([zipSync({
      "manifest.json": strToU8(JSON.stringify({
        version: 1,
        mode: "per-message",
        messageFiles: [
          { messageId: "m1", role: "user", title: "提问", path: "messages/01-提问.mdx" },
          { messageId: "m2", role: "assistant", title: "第 01 讲", path: "messages/02-第 01 讲.mdx" }
        ]
      })),
      "messages/01-提问.mdx": strToU8("请问导体是什么？\n"),
      "messages/02-第 01 讲.mdx": strToU8('import { Formula } from "../runtime/components.js";\n\n# 第 01 讲\n\n![示意图](../assets/svg/d1.svg)\n\n<Formula value={"I = U / R"} display="block" />\n'),
      "assets/svg/d1.svg": strToU8("<svg></svg>")
    })], "split-mdx.zip", { type: "application/zip" });

    const loaded = await loadPreviewFile(file);

    expect(loaded.mdxFiles).toHaveLength(2);
    expect(loaded.mdxFiles?.[0]?.path).toBe("messages/01-提问.mdx");
    expect(loaded.mdx).toContain("请问导体是什么？");
    expect(loaded.mdx).toContain("# 第 01 讲");
    expect(loaded.mdx).toContain("../assets/svg/d1.svg");
    expect(loaded.assetUrlMap?.["assets/svg/d1.svg"]).toMatch(/^data:image\/svg\+xml;base64,/);
  });
});
