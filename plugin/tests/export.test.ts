import { describe, expect, it } from "vitest";
import { unzipSync, strFromU8 } from "fflate";
import { buildExportFilename, downloadExport, exportBundleSelected, exportSelected } from "../src/core/export";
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
  });
});

function base64ToBytes(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}
