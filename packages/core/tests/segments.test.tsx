// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { localizeDocumentImages } from "../src/core/assets";
import type { InteractiveData } from "../src/core/contracts";
import { createConversationDocument, documentFromMessages } from "../src/core/document";
import { DilRenderer } from "../src/core/dil-runtime";
import { exportDocumentSelected } from "../src/core/export";
import {
  applyMessageExclusions,
  expandMessageBlocks,
  getMessageSegmentCount,
  splitMarkdownIntoBlocks,
  toggleMessageExclusion
} from "../src/core/segments";
import { ConversationPreview } from "../src/runtime/ConversationPreview";
import { message, text } from "./fixtures";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const multiBlockDil: InteractiveData = {
  kind: "dil",
  constants: {
    "0": "第 01 讲：电路基础",
    "1": "这是保留的正文说明。",
    "2": "img-res-1",
    "3": "互动开关实验",
    "4": "切换状态"
  },
  requiredComponents: ["AsyncImage"],
  appData: {
    opGenui: {
      componentResults: {
        "img-res-1": {
          componentName: "AsyncImage",
          state: {
            images: [
              { content_url: "https://cdn.example.test/excluded.jpg", title: "要排除的图" }
            ]
          }
        }
      }
    }
  },
  fallbackMarkdown: "# 第 01 讲：电路基础\n\n这是保留的正文说明。",
  code: `function __dilSafe(evaluate,failureValue){try{return evaluate()}catch{return failureValue}}
DIL.render(__dil.jsx(()=>{const c=DIL.useConstants();const [on,setOn]=DIL.useState(false);return __dil.jsx(__dil.Fragment,null,__dil.jsx("title",{size:"xl"},c["0"]),__dil.jsx("text",null,c["1"]),__dil.jsx(AsyncImage,{__resolutionId:c["2"]}),__dil.jsx("card",{gap:2},__dil.jsx("title",{size:"md"},c["3"]),__dil.jsx("button",{onClick:()=>setOn(v=>!v)},c["4"]+"："+(on?"开":"关"))));}));`
};

describe("消息内容块拆分与按块排除", () => {
  it("将包含标题、段落、列表、代码块、公式块、表格和图片的 Markdown 准确拆分为独立内容块", () => {
    const md = [
      "# 主标题",
      "",
      "第一段正文内容，",
      "同一段第二行。",
      "",
      "- 列表项 1",
      "- 列表项 2",
      "",
      "```ts",
      "const x = 1;",
      "```",
      "",
      "$$",
      "E = mc^2",
      "$$",
      "",
      "| 列A | 列B |",
      "| --- | --- |",
      "| 1 | 2 |",
      "",
      "![示例图](https://cdn.example.test/pic.png)",
      "",
      "> 引用内容"
    ].join("\n");

    const chunks = splitMarkdownIntoBlocks(md);
    expect(chunks).toHaveLength(8);
    expect(chunks[0]).toBe("# 主标题");
    expect(chunks[1]).toContain("第一段正文内容");
    expect(chunks[2]).toContain("- 列表项 1");
    expect(chunks[3]).toContain("```ts");
    expect(chunks[4]).toContain("E = mc^2");
    expect(chunks[5]).toContain("| 列A | 列B |");
    expect(chunks[6]).toBe("![示例图](https://cdn.example.test/pic.png)");
    expect(chunks[7]).toBe("> 引用内容");
  });

  it("按块排除普通消息中的指定段落后，仅导出保留的块，全部排除时返回 EMPTY_EXPORT", () => {
    const msg = message("m1", "assistant", [{
      type: "markdown",
      value: "# 标题\n\n第一段\n\n不想导出的结尾寒暄"
    }], 0);

    expect(expandMessageBlocks(msg)).toHaveLength(3);
    const doc = documentFromMessages([msg]);
    const trimmed = applyMessageExclusions(doc, { m1: [2] });
    expect(trimmed.messages).toHaveLength(1);
    expect(trimmed.messages[0]!.blocks).toHaveLength(2);

    const exported = exportDocumentSelected(doc, ["m1"], "markdown", { exclusions: { m1: [2] } });
    expect(exported.ok).toBe(true);
    if (exported.ok) {
      expect(exported.content).toContain("# 标题");
      expect(exported.content).toContain("第一段");
      expect(exported.content).not.toContain("不想导出的结尾寒暄");
    }

    const emptyExport = exportDocumentSelected(doc, ["m1"], "markdown", { exclusions: { m1: [0, 1, 2] } });
    expect(emptyExport).toEqual({ ok: false, errorCode: "EMPTY_EXPORT" });
  });

  it("按块排除 DIL 交互消息中的图片块后，不下载已排除图片且剩余交互组件仍正常工作", async () => {
    const msg = {
      id: "dil-1",
      role: "assistant" as const,
      label: "assistant",
      order: 0,
      blocks: [{ type: "markdown" as const, value: multiBlockDil.fallbackMarkdown! }],
      interactive: multiBlockDil
    };
    expect(getMessageSegmentCount(msg)).toBe(4);

    const doc = createConversationDocument("https://chatgpt.com/c/demo", "电路基础", {
      source: "api-json",
      messages: [msg]
    });

    // Exclude index 1 (text) and index 2 (AsyncImage)
    const trimmed = applyMessageExclusions(doc, { "dil-1": [1, 2] });
    expect(trimmed.messages).toHaveLength(1);
    const keptInteractive = trimmed.messages[0]!.interactive!;
    expect(keptInteractive.code).toBeTruthy();

    // Excluded image must NOT be fetched during localization!
    const fetchSpy = vi.fn();
    await localizeDocumentImages(trimmed, { fetchImpl: fetchSpy });
    expect(fetchSpy).not.toHaveBeenCalled();

    // Remaining DIL code still renders and stays interactive!
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => {
      root.render(<DilRenderer interactive={keptInteractive} />);
    });

    expect(container.textContent).toContain("第 01 讲：电路基础");
    expect(container.textContent).not.toContain("这是保留的正文说明");
    expect(container.textContent).toContain("切换状态：关");

    const btn = container.querySelector("button")!;
    await act(async () => { btn.click(); });
    expect(btn.textContent).toContain("切换状态：开");

    await act(async () => { root.unmount(); });
    container.remove();
  });

  it("预览模式在每块左侧渲染勾选框，支持普通块与 DIL 顶层块裁剪，导出态不含裁剪控件且支持导航栏", async () => {
    const doc = documentFromMessages([
      message("u1", "user", [text("第一段问题\n\n第二段补充")], 0),
      {
        id: "a1",
        role: "assistant",
        label: "assistant",
        order: 1,
        blocks: [{ type: "markdown", value: multiBlockDil.fallbackMarkdown! }],
        interactive: multiBlockDil
      }
    ]);

    const onToggle = vi.fn();
    const onReset = vi.fn();
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    // 1. Preview with left-side trim checkboxes
    await act(async () => {
      root.render(
        <ConversationPreview
          doc={doc}
          compact
          trimConfig={{
            enabled: true,
            hideExcluded: false,
            exclusions: { u1: [1], a1: [1] },
            onToggleSegment: onToggle,
            onResetMessage: onReset
          }}
        />
      );
    });

    const checkboxes = Array.from(container.querySelectorAll<HTMLInputElement>("input.export-trim-checkbox"));
    // u1 has 2 paragraphs + a1 has 4 DIL top-level blocks = 6 checkboxes
    expect(checkboxes).toHaveLength(6);
    expect(checkboxes[0]!.checked).toBe(true);
    expect(checkboxes[1]!.checked).toBe(false);
    expect(container.querySelectorAll(".export-trim-excluded-tag")).toHaveLength(2);

    await act(async () => { checkboxes[0]!.click(); });
    expect(onToggle).toHaveBeenCalledWith("u1", 0);

    // 2. Preview with hideExcluded=true hides excluded rows
    await act(async () => {
      root.render(
        <ConversationPreview
          doc={doc}
          compact
          trimConfig={{
            enabled: true,
            hideExcluded: true,
            exclusions: { u1: [1], a1: [1] },
            onToggleSegment: onToggle,
            onResetMessage: onReset
          }}
        />
      );
    });
    expect(container.querySelectorAll("input.export-trim-checkbox")).toHaveLength(4);
    expect(container.textContent).not.toContain("第二段补充");
    expect(container.textContent).not.toContain("这是保留的正文说明");

    // 3. Exported HTML mode (no trimConfig) has zero trim checkboxes and renders navigation bar
    await act(async () => {
      root.render(
        <ConversationPreview
          doc={{
            ...doc,
            navigation: {
              indexHref: "../index.html",
              indexLabel: "返回目录",
              prevHref: "./01-prev.html",
              nextHref: "./03-next.html",
              positionLabel: "2 / 3"
            }
          }}
        />
      );
    });
    expect(container.querySelectorAll("input.export-trim-checkbox")).toHaveLength(0);
    expect(container.querySelector("nav.export-page-nav")?.textContent).toContain("返回目录");
    expect(container.querySelector("nav.export-page-nav")?.textContent).toContain("2 / 3");
    expect(container.querySelector('a[href="./01-prev.html"]')).not.toBeNull();
    expect(container.querySelector('a[href="./03-next.html"]')).not.toBeNull();

    await act(async () => { root.unmount(); });
    container.remove();
  });

  it("toggleMessageExclusion 正确增删并保持索引有序", () => {
    let state = toggleMessageExclusion({}, "m1", 3);
    state = toggleMessageExclusion(state, "m1", 1);
    expect(state).toEqual({ m1: [1, 3] });
    state = toggleMessageExclusion(state, "m1", 1);
    expect(state).toEqual({ m1: [3] });
    state = toggleMessageExclusion(state, "m1", 3);
    expect(state).toEqual({});
  });
});
