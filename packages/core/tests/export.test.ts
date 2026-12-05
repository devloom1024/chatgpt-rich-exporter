import { describe, expect, it } from "vitest";
import { unzipSync, strFromU8 } from "fflate";
import {
  buildExportFilename,
  downloadExport,
  exportBundleSelected,
  exportDocumentSelected,
  exportSelected
} from "../src/core/export";
import { documentFromMessages } from "../src/core/document";
import { renderHtml, renderMarkdown } from "../src/core/render";
import { message, text } from "./fixtures";

const completeMessages = [
  message("m1", "user", [text("你好，🌏")], 0),
  message("m2", "assistant", [
    { type: "table", headers: ["名称", "值"], rows: [["温度", "20°C"]] },
    { type: "formula", value: "\\[E=mc^2\\]", display: "block" },
    { type: "image", src: "https://cdn.example.test/a.png", alt: "示例图" },
    { type: "link", href: "https://openai.com", label: "OpenAI" }
  ], 1)
];

describe("Markdown 和 HTML 导出", () => {
  it("SP-039 导出完整 Markdown 消息及下载元数据", () => {
    const result = exportSelected(completeMessages, ["m1", "m2"], "markdown");

    expect(result).toMatchObject({ ok: true, mime: "text/markdown;charset=utf-8", extension: "md" });
    if (result.ok) {
      expect(result.content).toContain("## user");
      expect(result.content).toContain("## assistant");
      expect(result.content).toContain("20°C");
      expect(result.content).toContain("E=mc^2");
      expect(result.content).toContain("![示例图]");
      expect(result.content).toContain("[OpenAI]");
    }
  });

  it("SP-040 导出完整 HTML 文档及下载元数据", () => {
    const result = exportSelected(completeMessages, ["m1", "m2"], "html");

    expect(result).toMatchObject({ ok: true, mime: "text/html;charset=utf-8", extension: "html" });
    if (result.ok) {
      expect(result.content).toMatch(/<!doctype html>[\s\S]*<html[\s\S]*<head>[\s\S]*<body>/i);
      expect(result.content).toMatch(/<article[\s\S]*<table[\s\S]*<code[^>]*class=["']formula/);
      expect(result.content).toContain("<img");
      expect(result.content).toContain("<a");
    }
  });

  it("SP-041 HTML 文本和属性正确转义", () => {
    const messages = [message("m1", "user", [
      text("<script>alert(1)</script>"),
      { type: "link", href: "https://example.com/?q=1&x=2", label: "<b>名称</b>" }
    ])];
    const html = renderHtml(messages);
    const markdown = renderMarkdown(messages);

    expect(html).not.toContain("<script>alert(1)</script>");
    expect(html).toContain("&lt;script&gt;");
    expect(html).toContain("&lt;b&gt;名称&lt;/b&gt;");
    expect(markdown).toContain("<script>alert(1)</script>");
  });

  it("SP-042 Markdown 导出保持 Unicode 和 UTF-8 MIME", () => {
    const result = exportSelected([message("m1", "user", [text("中文、emoji 😀、é")])], ["m1"], "markdown");

    expect(result).toMatchObject({ ok: true, mime: "text/markdown;charset=utf-8" });
    if (result.ok) expect(result.content).toContain("中文、emoji 😀、é");
  });

  it("SP-043 下载 API 失败返回 DOWNLOAD_FAILED 且不改变预览输入", () => {
    const rendered = {
      ok: true as const,
      content: "## user\n\n你好",
      mime: "text/markdown;charset=utf-8",
      extension: "md" as const
    };
    const failed = downloadExport(rendered, () => {
      throw new Error("downloads.download failed");
    });

    expect(failed).toEqual({ ok: false, errorCode: "DOWNLOAD_FAILED" });
    expect(rendered).toMatchObject({ ok: true });
  });

  it("SP-044 不支持的导出格式返回 UNSUPPORTED_FORMAT 且不下载", () => {
    const result = exportSelected(completeMessages, ["m1"], "pdf");

    expect(result).toEqual({ ok: false, errorCode: "UNSUPPORTED_FORMAT" });
  });

  it("SP-045 选中消息没有可见内容时返回 EMPTY_EXPORT", () => {
    const result = exportSelected([message("m1", "assistant", [{
      type: "unknown",
      component: "empty_widget",
      fallback: ""
    }])], ["m1"], "markdown");

    expect(result).toEqual({ ok: false, errorCode: "EMPTY_EXPORT" });
  });

  it("SP-046 仅包含 SVG 或 MathML 的消息可以导出", () => {
    const result = exportSelected([message("m1", "assistant", [
      { type: "svg", markup: "<svg><path d=\"M0 0\"/></svg>" },
      { type: "mathml", markup: "<math><mi>x</mi></math>", display: "inline" }
    ])], ["m1"], "markdown");

    expect(result).toMatchObject({ ok: true, extension: "md" });
    if (result.ok) {
      expect(result.content).toContain("<svg>");
      expect(result.content).toContain("<math>");
    }
  });

  it("SP-047 Markdown 资源包包含入口、清单和 SVG 资源", () => {
    const document = documentFromMessages([message("m1", "assistant", [
      { type: "svg", markup: "<svg><path d=\"M0 0\"/></svg>" }
    ])]);
    const result = exportBundleSelected(document, ["m1"], "markdown-package");

    expect(result).toMatchObject({ ok: true, mime: "application/zip", extension: "zip" });
    if (result.ok) {
      const files = unzipSync(base64ToBytes(result.content));
      expect(Object.keys(files)).toEqual(expect.arrayContaining([
        "conversation.md",
        "manifest.json",
        expect.stringMatching(/^assets\/svg\//)
      ]));
      expect(strFromU8(files["conversation.md"])).toContain("assets/svg/");
    }
  });

  it("SP-048 MDX 资源包保留原生 Markdown 并附带运行时与规范化数据", () => {
    const document = documentFromMessages([message("m1", "assistant", [
      text("你好")
    ])]);
    const result = exportBundleSelected(document, ["m1"], "mdx-package");

    expect(result.ok).toBe(true);
    if (result.ok) {
      const files = unzipSync(base64ToBytes(result.content));
      const mdx = strFromU8(files["conversation.mdx"]);
      expect(mdx).toContain("你好");
      expect(mdx).not.toContain("<Message");
      expect(files["runtime/components.js"]).toBeDefined();
      expect(files["runtime/components.tsx"]).toBeUndefined();
      expect(files["jsconfig.json"]).toBeDefined();
      const runtimeCode = strFromU8(files["runtime/components.js"]);
      expect(runtimeCode).toContain("InteractiveWidget");
      expect(runtimeCode).not.toContain("import type");
      expect(strFromU8(files["conversation-data.json"])).toContain("\"messageCount\": 1");
    }
  });

  it("SP-049 Markdown 资源包将 Markdown 中的 SVG 代码块外置", () => {
    const markup = "<svg viewBox=\"0 0 10 10\"><circle r=\"5\" /></svg>";
    const markdownValue = ["图形：", "", "```svg", markup, "```"].join("\n");
    const document = documentFromMessages([message("m1", "assistant", [
      { type: "markdown", value: markdownValue }
    ])]);
    const result = exportBundleSelected(document, ["m1"], "markdown-package");

    expect(result.ok).toBe(true);
    if (result.ok) {
      const files = unzipSync(base64ToBytes(result.content));
      const markdown = strFromU8(files["conversation.md"]);
      expect(markdown).toContain("![SVG 图形](assets/svg/");
      expect(markdown).not.toContain("```svg");
      expect(Object.keys(files)).toEqual(expect.arrayContaining([expect.stringMatching(/^assets\/svg\//)]));
    }
  });

  it("SP-050 按格式生成带明确后缀的导出文件名，单条带标题消息优先使用消息主标题", () => {
    const lesson = message("m3", "assistant", [{ type: "markdown", value: "# 第 03 讲：导体、绝缘体与半导体\n\n正文内容" }], 0);
    const other = message("m4", "user", [text("继续下一讲")], 1);

    expect(buildExportFilename({
      documentTitle: "重新组织课程大纲",
      selectedMessages: [lesson],
      format: "mdx-package"
    })).toBe("第 03 讲：导体、绝缘体与半导体-mdx.zip");

    expect(buildExportFilename({
      documentTitle: "重新组织课程大纲",
      selectedMessages: [lesson],
      format: "html-package"
    })).toBe("第 03 讲：导体、绝缘体与半导体-html.zip");

    expect(buildExportFilename({
      documentTitle: "重新组织课程大纲",
      selectedMessages: [lesson],
      format: "markdown-package"
    })).toBe("第 03 讲：导体、绝缘体与半导体-markdown.zip");

    expect(buildExportFilename({
      documentTitle: "重新组织课程大纲",
      selectedMessages: [lesson],
      format: "markdown"
    })).toBe("第 03 讲：导体、绝缘体与半导体.md");

    expect(buildExportFilename({
      documentTitle: "重新组织课程大纲",
      selectedMessages: [other, lesson],
      format: "mdx-package"
    })).toBe("重新组织课程大纲-mdx.zip");

    expect(buildExportFilename({
      documentTitle: "重新组织课程大纲",
      selectedMessages: [other, lesson],
      format: "markdown",
      splitMode: "per-message"
    })).toBe("重新组织课程大纲-markdown-files.zip");

    expect(buildExportFilename({
      documentTitle: "重新组织课程大纲",
      selectedMessages: [lesson],
      format: "markdown",
      splitMode: "per-message"
    })).toBe("第 03 讲：导体、绝缘体与半导体.md");
  });

  it("SP-051 Markdown 资源包支持每条消息独立文件、目录索引与 ../assets/ 相对路径重写", () => {
    const doc = documentFromMessages([
      message("m1", "user", [text("介绍一下欧姆定律")], 0),
      message("m2", "assistant", [
        { type: "markdown", value: "# 欧姆定律\n\n正文说明\n\n不想导出的附言" },
        { type: "svg", markup: '<svg viewBox="0 0 10 10"><rect width="10" height="10"/></svg>' }
      ], 1)
    ]);

    const result = exportBundleSelected(doc, ["m1", "m2"], "markdown-package", {
      splitMode: "per-message",
      perMessageNaming: "index-title",
      includeIndex: true,
      exclusions: { m2: [2] }
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      const files = unzipSync(base64ToBytes(result.content));
      const names = Object.keys(files);
      expect(names).toContain("index.md");
      expect(names).toContain("manifest.json");
      expect(names).toContain("messages/01-介绍一下欧姆定律.md");
      expect(names).toContain("messages/02-欧姆定律.md");
      expect(names).toEqual(expect.arrayContaining([expect.stringMatching(/^assets\/svg\//)]));

      const indexMd = strFromU8(files["index.md"]!);
      expect(indexMd).toContain("messages/");
      const m2Md = strFromU8(files["messages/02-欧姆定律.md"]!);
      expect(m2Md).toContain("# 欧姆定律");
      expect(m2Md).toContain("正文说明");
      expect(m2Md).not.toContain("不想导出的附言");
      expect(m2Md).toContain("../assets/svg/");

      const manifest = JSON.parse(strFromU8(files["manifest.json"]!));
      expect(manifest.mode).toBe("per-message");
      expect(manifest.messageFiles).toHaveLength(2);
    }
  });

  it("SP-052 纯 Markdown 分文件模式在多条消息时打包 ZIP，单条保持 .md", () => {
    const doc = documentFromMessages([
      message("m1", "user", [text("问题一")], 0),
      message("m2", "assistant", [{ type: "markdown", value: "# 回答一\n\n内容" }], 1)
    ]);

    const multi = exportDocumentSelected(doc, ["m1", "m2"], "markdown", {
      splitMode: "per-message",
      perMessageNaming: "index-role",
      includeIndex: false
    });
    expect(multi).toMatchObject({ ok: true, mime: "application/zip", extension: "zip" });
    if (multi.ok) {
      const files = unzipSync(base64ToBytes(multi.content));
      expect(files["index.md"]).toBeUndefined();
      expect(files["messages/01-你.md"]).toBeDefined();
      expect(files["messages/02-ChatGPT.md"]).toBeDefined();
    }

    const single = exportDocumentSelected(doc, ["m2"], "markdown", {
      splitMode: "per-message"
    });
    expect(single).toMatchObject({ ok: true, extension: "md" });
  });

  it("SP-053 HTML 与 MDX 资源包均支持每条消息独立文件，共享运行时与资源并支持重名去重", () => {
    const doc = {
      ...documentFromMessages([
        message("m1", "assistant", [
          { type: "markdown", value: "# 同名章节\n\n第一条正文" },
          { type: "image", src: "assets/images/img-a.png", alt: "图A" }
        ], 0),
        message("m2", "assistant", [
          { type: "markdown", value: "# 同名章节\n\n第二条正文" },
          { type: "formula", value: "E=mc^2", display: "block" }
        ], 1)
      ]),
      assets: [{
        id: "img-a",
        kind: "image" as const,
        mime: "image/png",
        localPath: "assets/images/img-a.png",
        content: new Uint8Array([137, 80, 78, 71]),
        status: "downloaded" as const
      }]
    };

    const htmlRes = exportBundleSelected(doc, ["m1", "m2"], "html-package", {
      splitMode: "per-message",
      perMessageNaming: "title-only",
      includeIndex: true
    });
    expect(htmlRes.ok).toBe(true);
    if (htmlRes.ok) {
      const files = unzipSync(base64ToBytes(htmlRes.content));
      expect(files["index.html"]).toBeDefined();
      expect(files["runtime.js"]).toBeDefined();
      expect(files["assets/images/img-a.png"]).toBeDefined();
      expect(files["messages/同名章节.html"]).toBeDefined();
      expect(files["messages/同名章节-2.html"]).toBeDefined();
      const firstPage = strFromU8(files["messages/同名章节.html"]!);
      expect(firstPage).toContain('src="../runtime.js"');
      expect(firstPage).toContain("../assets/images/img-a.png");
      expect(firstPage).toContain("../index.html");
      expect(firstPage).toContain("1 / 2");
    }

    const mdxRes = exportBundleSelected(doc, ["m1", "m2"], "mdx-package", {
      splitMode: "per-message",
      perMessageNaming: "index-title",
      includeIndex: true
    });
    expect(mdxRes.ok).toBe(true);
    if (mdxRes.ok) {
      const files = unzipSync(base64ToBytes(mdxRes.content));
      expect(files["runtime/components.js"]).toBeDefined();
      expect(files["messages/01-同名章节.mdx"]).toBeDefined();
      expect(files["messages/02-同名章节.mdx"]).toBeDefined();
      expect(strFromU8(files["messages/01-同名章节.mdx"]!)).toContain("../assets/images/img-a.png");
      expect(strFromU8(files["messages/02-同名章节.mdx"]!)).toContain('from "../runtime/components.js"');
      expect(strFromU8(files["README.md"]!)).toContain("## 消息索引");
    }
  });
});

function base64ToBytes(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}
