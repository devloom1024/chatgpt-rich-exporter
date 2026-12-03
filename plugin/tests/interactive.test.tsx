// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { createConversationDocument } from "../src/core/document";
import { localizeDocumentImages, type AssetProgress } from "../src/core/assets";
import { createHtmlBundle, createMdxBundle } from "../src/core/bundle";
import { DilRenderer } from "../src/core/dil-runtime";
import { exportDocumentSelected, packBundleToZipBytes } from "../src/core/export";
import type { InteractiveData } from "../src/core/contracts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const sampleDil: InteractiveData = {
  kind: "dil",
  constants: {
    "0": "交互实验：电荷量与电流",
    "1": "切换开关",
    "2": "已闭合",
    "3": "已断开",
    "4": "0 0 120 40"
  },
  requiredComponents: ["Link", "FileCite"],
  appData: {
    opGenui: {
      componentResults: {
        "file-1": {
          componentName: "FileCite",
          state: { file_name: "物理九年级.pdf", file_action_payload: { page_range_start: 44, page_range_end: 45 } }
        },
        "link-1": {
          componentName: "Link",
          state: { url: "https://example.com/circuit", title: "电路参考资料" }
        }
      }
    }
  },
  fallbackMarkdown: "# 交互实验\n\n静态回退文本",
  code: `
DIL.render(__dil.jsx(() => {
  const c = DIL.useConstants();
  const [q, setQ] = DIL.useState(4, { key: "q" });
  const [closed, setClosed] = DIL.useState(false, { key: "closed" });
  const [choice, setChoice] = DIL.useState("", { key: "choice" });
  return __dil.jsx("card", { gap: 3 },
    __dil.jsx("title", { size: "lg" }, c["0"]),
    __dil.jsx("svg", { viewBox: c["4"], width: "100%" },
      __dil.jsx("circle", { cx: 20, cy: 20, r: 8, fill: closed ? "#15803d" : "#94a3b8" }),
      __dil.jsx("text", { x: 60, y: 24, textAnchor: "middle" }, "Q=" + q)
    ),
    __dil.jsx("slider", { min: 0, max: 10, step: 1, value: q, onChange: setQ }),
    __dil.jsx("button", { onClick: () => setClosed((v) => !v) }, c["1"] + "：" + (closed ? c["2"] : c["3"])),
    __dil.jsx("radio-group", { value: choice, onChange: setChoice },
      __dil.jsx("radio", { value: "0" }, "正确选项"),
      __dil.jsx("radio", { value: "1" }, "干扰选项")
    ),
    choice !== "" ? __dil.jsx("text", { color: choice === "0" ? "success" : "danger" }, choice === "0" ? "回答正确" : "回答错误") : null,
    __dil.jsx(FileCite, { __resolutionId: "file-1" }),
    __dil.jsx(Link, { __resolutionId: "link-1" })
  );
}));
`
};

describe("交互式 DIL 运行时与 HTML / MDX 导出", () => {
  it("DilRenderer 完整支持 slider、button、radio-group、SVG 与扩展组件交互", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(<DilRenderer interactive={sampleDil} fallbackMarkdown={sampleDil.fallbackMarkdown} />);
    });

    expect(container.textContent).toContain("交互实验：电荷量与电流");
    expect(container.textContent).toContain("Q=4");
    expect(container.textContent).toContain("切换开关：已断开");
    expect(container.textContent).toContain("物理九年级.pdf P.44-45");
    expect(container.querySelector("a.dil-link-pill")?.getAttribute("href")).toBe("https://example.com/circuit");
    // SVG <text> must remain an SVG text element
    expect(container.querySelector("svg text")?.textContent).toBe("Q=4");

    // Click button to toggle switch
    const switchBtn = Array.from(container.querySelectorAll("button")).find((b) => b.textContent?.includes("切换开关"))!;
    await act(async () => {
      switchBtn.click();
    });
    expect(switchBtn.textContent).toContain("已闭合");
    expect(container.querySelector("svg circle")?.getAttribute("fill")).toBe("#15803d");

    // Select radio option
    const radioInput = container.querySelector('input[type="radio"][value="0"]') as HTMLInputElement;
    await act(async () => {
      radioInput.click();
    });
    expect(container.textContent).toContain("回答正确");

    // Change slider value
    const slider = container.querySelector('input[type="range"]') as HTMLInputElement;
    const valueSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    await act(async () => {
      valueSetter.call(slider, "9");
      slider.dispatchEvent(new Event("input", { bubbles: true }));
      slider.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(container.querySelector("svg text")?.textContent).toBe("Q=9");

    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it("DIL 代码损坏时自动回退到 fallbackMarkdown", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(<DilRenderer interactive={{ kind: "dil", code: "throw new Error('boom')" }} fallbackMarkdown="# 静态保底" />);
    });

    expect(container.textContent).toContain("# 静态保底");

    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it("含 DIL 消息导出 html 时默认生成离线交互式 HTML 并自适应浅深色主题", () => {
    const doc = createConversationDocument("https://chatgpt.com/c/demo", "物理实验", {
      source: "api-json",
      messages: [
        { id: "a1", role: "assistant", label: "assistant", order: 0, blocks: [{ type: "markdown", value: sampleDil.fallbackMarkdown! }], interactive: sampleDil }
      ]
    });

    const interactiveHtml = exportDocumentSelected(doc, ["a1"], "html");
    expect(interactiveHtml.ok).toBe(true);
    if (interactiveHtml.ok) {
      expect(interactiveHtml.content).toContain('id="chatgpt-export-data"');
      expect(interactiveHtml.content).toContain('<div id="app"></div>');
      expect(interactiveHtml.content).toContain("__CHATGPT_EXPORT_DATA__");
      expect(interactiveHtml.content).toContain("prefers-color-scheme: dark");
      expect(interactiveHtml.content).toContain("<noscript>");
    }

    const unsupported = exportDocumentSelected(doc, ["a1"], "html-static");
    expect(unsupported).toEqual({ ok: false, errorCode: "UNSUPPORTED_FORMAT" });
  });

  it("含 DIL 消息导出 mdx-package 时拆分为原生 Markdown、静态 SVG 与局部 InteractiveWidget", () => {
    const multiChildDil: InteractiveData = {
      kind: "dil",
      constants: { "0": "第 03 讲", "1": "这是正文段落。", "2": "铜导线示意图", "3": "互动实验", "4": "切换" },
      code: `function __dilSafe(evaluate,failureValue){try{return evaluate()}catch{return failureValue}}
DIL.render(__dil.jsx(()=>{
  const __dilConstants = DIL.useConstants();
  const [on, setOn] = DIL.useState(false);
  return __dil.jsx(__dil.Fragment,null,
    __dil.jsx("title",{"size":"xl"},__dilConstants["0"]),
    __dil.jsx("text",null,__dilConstants["1"]),
    __dil.jsx("table",null,
      __dil.jsx("table-row",null,__dil.jsx("table-cell",{"header":true},"材料"),__dil.jsx("table-cell",{"header":true},"性质")),
      __dil.jsx("table-row",null,__dil.jsx("table-cell",null,"铜"),__dil.jsx("table-cell",null,"导体"))
    ),
    __dil.jsx("card",{"gap":2},
      __dil.jsx("svg",{"viewBox":"0 0 100 40"},__dil.jsx("rect",{"x":0,"y":0,"width":50,"height":20,"strokeWidth":2})),
      __dil.jsx("caption",null,__dilConstants["2"])
    ),
    __dil.jsx("card",{"gap":3},
      __dil.jsx("title",{"size":"lg"},__dilConstants["3"]),
      __dil.jsx("button",{"onClick":()=>setOn(v=>!v)},__dilConstants["4"])
    )
  );
}));`
    };
    const doc = createConversationDocument("https://chatgpt.com/c/demo", "物理实验", {
      source: "api-json",
      messages: [
        { id: "u1", role: "user", label: "user", order: 0, blocks: [{ type: "text", value: "继续下一讲" }] },
        { id: "a1", role: "assistant", label: "assistant", order: 1, blocks: [{ type: "markdown", value: "# 保底" }], interactive: multiChildDil }
      ]
    });

    const mdxPkg = exportDocumentSelected(doc, ["u1", "a1"], "mdx-package");
    expect(mdxPkg.ok).toBe(true);
    if (mdxPkg.ok) {
      const files = unzipSync(Uint8Array.from(atob(mdxPkg.content), (ch) => ch.charCodeAt(0)));
      const mdx = strFromU8(files["conversation.mdx"]);
      // Native Markdown for user text, heading, paragraph, table, and static SVG diagram!
      expect(mdx).toContain("继续下一讲");
      expect(mdx).not.toContain("<TextBlock");
      expect(mdx).toContain('from "./runtime/components.js"');
      expect(mdx).toContain('import widget1 from "./assets/widgets/a1-widget-1.js"');
      expect(mdx).toContain("# 第 03 讲");
      expect(mdx).toContain("这是正文段落。");
      expect(mdx).toContain("| 材料 | 性质 |");
      expect(mdx).toContain("| 铜 | 导体 |");
      expect(mdx).toContain("![铜导线示意图](./assets/svg/a1-diagram-1.svg)");
      expect(strFromU8(files["assets/svg/a1-diagram-1.svg"])).toContain("stroke-width=\"2\"");
      // Only the truly interactive card becomes an <InteractiveWidget /> with static JS import!
      expect(mdx).toContain("<InteractiveWidget");
      expect(mdx).toContain("data={widget1}");
      expect(mdx).not.toContain("<InteractiveDil");
      expect(files["runtime/components.js"]).toBeDefined();
      const widgetJs = strFromU8(files["assets/widgets/a1-widget-1.js"]);
      expect(widgetJs.startsWith("export default ")).toBe(true);
      const widgetJson = JSON.parse(widgetJs.replace(/^export default /, "").replace(/;\s*$/, ""));
      expect(widgetJson.code).toContain("DIL.render");
      expect(widgetJson.code).not.toContain("这是正文段落");
    }

    // Obsidian-native Markdown 资源包 must emit zero JSX / imports and preserve all content + SVG!
    const mdPkg = exportDocumentSelected(doc, ["u1", "a1"], "markdown-package");
    expect(mdPkg.ok).toBe(true);
    if (mdPkg.ok) {
      const files = unzipSync(Uint8Array.from(atob(mdPkg.content), (ch) => ch.charCodeAt(0)));
      const md = strFromU8(files["conversation.md"]);
      expect(md).toContain("> **你：** 继续下一讲");
      expect(md).toContain("# 第 03 讲");
      expect(md).toContain("| 材料 | 性质 |");
      expect(md).toContain("![铜导线示意图](./assets/svg/a1-diagram-1.svg)");
      expect(md).toContain("> [!note] 互动实验");
      expect(md).not.toContain("<InteractiveWidget");
      expect(md).not.toContain("import ");
      expect(files["assets/svg/a1-diagram-1.svg"]).toBeDefined();
    }
  });

  it("非 SVG 可视化卡片（如柱状图）在 MDX 中保留为组件渲染、在 Markdown 资源包中转为表格，且单 SVG box 正常提取", () => {
    const chartDil: InteractiveData = {
      kind: "dil",
      constants: { "0": "常见金属的电导率对比", "1": "单位：10⁶ S/m", "2": "补充参考数据", "3": "三类材料谱图" },
      code: `function __dilSafe(evaluate,failureValue){try{return evaluate()}catch{return failureValue}}
DIL.render(__dil.jsx(()=>{
  const __dilConstants = DIL.useConstants();
  return __dil.jsx(__dil.Fragment,null,
    __dil.jsx("card",{"gap":3},
      __dil.jsx("title",null,__dilConstants["0"]),
      __dil.jsx("caption",null,__dilConstants["1"]),
      __dilSafe(()=>([{n:"银",v:63},{n:"铜",v:59.6}].map((item)=>
        __dil.jsx("row",{"align":"center","gap":2},
          __dil.jsx("text",{"weight":item.n==="铜"?"medium":"normal","width":"25px","size":"sm"},item.n),
          __dil.jsx("box",{"flex":1},
            __dil.jsx("box",{"height":"23px","radius":"sm","background":"surface-tertiary","clip":true},
              __dil.jsx("box",{"height":"23px","radius":"sm","width":\`\${item.v/63*100}%\`,"background":item.n==="铜"?"#bf8b50":"#879bb1"})
            )
          ),
          __dil.jsx("text",{"width":"40px","textAlign":"end","tabularNums":true,"size":"sm"},item.v.toFixed(1))
        )
      )),[]),
      __dil.jsx("caption",null,__dilConstants["2"])
    ),
    __dil.jsx("box",{"border":true,"radius":"lg","padding":3,"gap":2},
      __dil.jsx("svg",{"viewBox":"0 0 200 60"},__dil.jsx("rect",{"x":0,"y":0,"width":200,"height":20})),
      __dil.jsx("caption",null,__dilConstants["3"])
    )
  );
}));`
    };
    const doc = createConversationDocument("https://chatgpt.com/c/demo", "柱状图测试", {
      source: "api-json",
      messages: [
        { id: "c1", role: "assistant", label: "assistant", order: 0, blocks: [{ type: "markdown", value: "# 保底" }], interactive: chartDil }
      ]
    });

    const mdxPkg = exportDocumentSelected(doc, ["c1"], "mdx-package");
    expect(mdxPkg.ok).toBe(true);
    if (mdxPkg.ok) {
      const files = unzipSync(Uint8Array.from(atob(mdxPkg.content), (ch) => ch.charCodeAt(0)));
      const mdx = strFromU8(files["conversation.mdx"]);
      // Bar chart preserved as faithful visual widget, NOT flattened into blockquote!
      expect(mdx).toContain('title={"常见金属的电导率对比"}');
      expect(mdx).toContain("data={widget1}");
      expect(mdx).not.toContain("> 银");
      // Single-SVG <box border> extracted cleanly as standalone SVG!
      expect(mdx).toContain("![三类材料谱图](./assets/svg/c1-diagram-1.svg)");
      expect(files["assets/svg/c1-diagram-1.svg"]).toBeDefined();
    }

    const mdPkg = exportDocumentSelected(doc, ["c1"], "markdown-package");
    expect(mdPkg.ok).toBe(true);
    if (mdPkg.ok) {
      const files = unzipSync(Uint8Array.from(atob(mdPkg.content), (ch) => ch.charCodeAt(0)));
      const md = strFromU8(files["conversation.md"]);
      expect(md).toContain("### 常见金属的电导率对比");
      expect(md).toContain("| 项目 | 数值 |");
      expect(md).toContain("| **铜** | 59.6 |");
      expect(md).toContain("![三类材料谱图](./assets/svg/c1-diagram-1.svg)");
    }
  });

  it("AsyncImageGroup 还原 Bento 拼图并支持点击灯箱，AsyncImage 按比例裁剪且不输出杂乱来源标题", async () => {
    const img = (n: number) => ({
      content_url: `https://example.com/img-${n}.jpg`,
      title: `Long noisy website title ${n}`,
      url: `https://source.example.com/${n}`
    });
    const imageDil: InteractiveData = {
      kind: "dil",
      requiredComponents: ["AsyncImage", "AsyncImageGroup"],
      appData: {
        opGenui: {
          componentResults: {
            "group-1": {
              componentName: "AsyncImageGroup",
              state: { layout: "bento", images: [img(1), img(2), img(3), img(4), img(5), img(6)] }
            },
            "single-1": {
              componentName: "AsyncImage",
              state: { frame_aspect_ratio: "1:1", images: [img(7)] }
            }
          }
        }
      },
      code: `
DIL.render(__dil.jsx(() => __dil.jsx(__dil.Fragment, null,
  __dil.jsx(AsyncImageGroup, { __resolutionId: "group-1" }),
  __dil.jsx(AsyncImage, { aspectRatio: "1:1", __resolutionId: "single-1" })
)));
`
    };

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(<DilRenderer interactive={imageDil} />);
    });

    // Bento shows 3 tiles + count badge 6, and does NOT dump long website titles into page text
    expect(container.querySelectorAll(".dil-bento-grid .dil-bento-tile")).toHaveLength(3);
    expect(container.querySelector(".dil-bento-count")?.textContent).toContain("6");
    expect(container.textContent).not.toContain("Long noisy website title");
    expect((container.querySelector(".dil-async-image") as HTMLElement)?.style.aspectRatio).toBe("1 / 1");

    // Clicking hero tile opens lightbox with all 6 thumbnails
    await act(async () => {
      (container.querySelector(".dil-bento-hero") as HTMLButtonElement).click();
    });
    expect(container.querySelector(".dil-lightbox")).not.toBeNull();
    expect(container.querySelectorAll(".dil-lightbox-thumb")).toHaveLength(6);

    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it("优先下载原始大图并回退备用地址，打包 HTML 资源包与 MDX 资源包均包含本地图片", async () => {
    const pngBytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
    const progressEvents: AssetProgress[] = [];
    const requestedUrls: string[] = [];

    const mockFetch = async (url: string) => {
      requestedUrls.push(url);
      if (url === "https://images.openai.com/original-1.png") {
        return {
          ok: true,
          status: 200,
          headers: { get: () => "image/png" },
          arrayBuffer: async () => pngBytes.buffer.slice(0)
        } as unknown as Response;
      }
      if (url === "https://images.openai.com/broken-2.png") {
        return { ok: false, status: 404, headers: { get: () => "text/plain" }, arrayBuffer: async () => new ArrayBuffer(0) } as unknown as Response;
      }
      if (url === "https://cdn.example.com/fallback-2.jpg") {
        return {
          ok: true,
          status: 200,
          headers: { get: () => "image/jpeg" },
          arrayBuffer: async () => new Uint8Array([255, 216, 255]).buffer
        } as unknown as Response;
      }
      return { ok: false, status: 500, headers: { get: () => "text/plain" }, arrayBuffer: async () => new ArrayBuffer(0) } as unknown as Response;
    };

    const dilWithImages: InteractiveData = {
      kind: "dil",
      code: 'DIL.render(__dil.jsx(() => __dil.jsx("text", null, "ok")))',
      appData: {
        opGenui: {
          componentResults: {
            "g1": {
              componentName: "AsyncImageGroup",
              state: {
                layout: "bento",
                images: [
                  { content_url: "https://images.openai.com/original-1.png", thumbnail_url: "https://images.openai.com/thumb-1.jpg", title: "图1" },
                  { content_url: "https://images.openai.com/broken-2.png", original_content_url: "https://cdn.example.com/fallback-2.jpg", title: "图2" }
                ]
              }
            }
          }
        }
      }
    };

    const doc = createConversationDocument("https://chatgpt.com/c/demo", "图片本地化测试", {
      source: "api-json",
      messages: [
        { id: "m1", role: "assistant", label: "assistant", order: 0, blocks: [{ type: "markdown", value: "说明" }], interactive: dilWithImages }
      ]
    });

    const localized = await localizeDocumentImages(doc, {
      fetchImpl: mockFetch,
      onProgress: (p) => progressEvents.push(p)
    });

    expect(requestedUrls).toContain("https://images.openai.com/original-1.png");
    expect(requestedUrls).toContain("https://images.openai.com/broken-2.png");
    expect(requestedUrls).toContain("https://cdn.example.com/fallback-2.jpg");
    expect(progressEvents[progressEvents.length - 1]).toEqual({ stage: "downloading", completed: 2, total: 2, failed: 0 });

    const htmlZip = unzipSync(packBundleToZipBytes(createHtmlBundle(localized, ["m1"])));
    expect(Object.keys(htmlZip)).toEqual(expect.arrayContaining([
      "index.html",
      "data.js",
      "runtime.js",
      "manifest.json",
      expect.stringMatching(/^assets\/images\/img-.*\.png$/),
      expect.stringMatching(/^assets\/images\/img-.*\.jpg$/)
    ]));
    expect(strFromU8(htmlZip["index.html"])).toContain('<script src="./data.js"></script>');
    expect(strFromU8(htmlZip["data.js"])).toContain("assets/images/img-");
    const dataJson = JSON.parse(strFromU8(htmlZip["data.js"]).replace(/^window\.__CHATGPT_EXPORT_DATA__\s*=\s*/, "").replace(/;\s*$/, ""));
    const localizedImages = dataJson.messages[0].interactive.appData.opGenui.componentResults.g1.state.images;
    expect(localizedImages[0].content_url).toMatch(/^assets\/images\/img-.*\.png$/);
    expect(localizedImages[1].content_url).toMatch(/^assets\/images\/img-.*\.jpg$/);

    const mdxZip = unzipSync(packBundleToZipBytes(createMdxBundle(localized, ["m1"])));
    expect(Object.keys(mdxZip)).toEqual(expect.arrayContaining([
      "conversation.mdx",
      "runtime/components.js",
      "assets/widgets/m1.js",
      expect.stringMatching(/^assets\/images\/img-.*\.png$/),
      expect.stringMatching(/^assets\/images\/img-.*\.jpg$/)
    ]));
    expect(strFromU8(mdxZip["assets/widgets/m1.js"])).toContain("assets/images/img-");
  });
});
