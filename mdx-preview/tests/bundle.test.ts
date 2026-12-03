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

  it("保留 MDX 内的相对路径并把 ZIP 内的 SVG 资源映射为可预览的 URL", async () => {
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
    expect(loaded.assetUrlMap?.["assets/svg/svg-1.svg"]).toMatch(/^data:image\/svg\+xml;base64,/);
    expect(loaded.mdx).toBe("![SVG 图形](assets/svg/svg-1.svg)");
  });

  it("加载 ZIP 内的 assets/dil/*.json 供 InteractiveDil 实时渲染", async () => {
    const dilPayload = {
      kind: "dil",
      code: 'DIL.render(__dil.jsx(() => __dil.jsx("text", null, "交互组件加载成功")))',
      constants: {},
      appData: {
        opGenui: {
          componentResults: {
            "img-1": {
              componentName: "AsyncImage",
              state: { images: [{ content_url: "assets/images/demo.png", title: "本地图" }] }
            }
          }
        }
      }
    };
    const file = new File([zipSync({
      "conversation-data.json": strToU8(JSON.stringify({
        id: "c3", title: "交互", sourceUrl: "", source: "api-json", messages: [], assets: [], metadata: { messageCount: 0 }
      })),
      "conversation.mdx": strToU8('<Message><InteractiveDil id="m1" src="assets/dil/m1.json" /></Message>'),
      "assets/dil/m1.json": strToU8(JSON.stringify(dilPayload)),
      "assets/images/demo.png": new Uint8Array([137, 80, 78, 71])
    })], "interactive.zip", { type: "application/zip" });

    const loaded = await loadPreviewFile(file);

    expect(loaded.interactiveMap?.["assets/dil/m1.json"]?.code).toContain("交互组件加载成功");
    expect(loaded.interactiveMap?.["m1"]?.code).toContain("交互组件加载成功");
    const resolvedState = (loaded.interactiveMap?.["m1"]?.appData as { opGenui: { componentResults: { "img-1": { state: { images: Array<{ content_url: string }> } } } } });
    expect(resolvedState.opGenui.componentResults["img-1"].state.images[0]?.content_url).toMatch(/^data:image\/png;base64,/);
    expect(loaded.mdx).toContain('src="assets/dil/m1.json"');
  });

  it("加载 ZIP 内的 assets/widgets/*.js ESM 模块供 InteractiveWidget 预览", async () => {
    const widgetPayload = {
      kind: "dil",
      code: 'DIL.render(__dil.jsx(() => __dil.jsx("text", null, "JS Widget OK")))',
      constants: {}
    };
    const file = new File([zipSync({
      "conversation.mdx": strToU8('import { InteractiveWidget } from "./runtime/components.js";\nimport widget1 from "./assets/widgets/m1-widget-1.js";\n\n<InteractiveWidget id={"m1-widget-1"} data={widget1} />'),
      "assets/widgets/m1-widget-1.js": strToU8(`export default ${JSON.stringify(widgetPayload)};\n`)
    })], "widget-esm.zip", { type: "application/zip" });

    const loaded = await loadPreviewFile(file);

    expect(loaded.interactiveMap?.["assets/widgets/m1-widget-1.js"]?.code).toContain("JS Widget OK");
    expect(loaded.interactiveMap?.["m1-widget-1"]?.code).toContain("JS Widget OK");
    expect(loaded.mdx).toContain('import widget1 from "./assets/widgets/m1-widget-1.js";');
  });
});
