import { describe, expect, it } from "vitest";
import { renderHtml, renderMarkdown } from "../src/core/render";
import { message, text } from "./fixtures";

describe("内容归一化与组件降级", () => {
  it("SP-021 文本保留段落和换行", () => {
    const messages = [message("m1", "user", [text("第一行\n第二行")])];

    expect(renderMarkdown(messages)).toContain("第一行\n第二行");
    expect(renderHtml(messages)).toMatch(/第一行(?:<br|<p|\n)[^]*第二行/);
  });

  it("SP-022 表格导出为 Markdown 和 HTML", () => {
    const messages = [message("m1", "assistant", [{
      type: "table",
      headers: ["名称", "值"],
      rows: [["温度", "20°C"]]
    }])];

    expect(renderMarkdown(messages)).toContain("| 名称 | 值 |\n| --- | --- |\n| 温度 | 20°C |");
    expect(renderHtml(messages)).toMatch(/<table[\s\S]*<thead[\s\S]*<th[\s\S]*名称[\s\S]*<tbody[\s\S]*<td[\s\S]*20°C/);
  });

  it("SP-023 安全处理表格单元格中的管道符和换行", () => {
    const messages = [message("m1", "assistant", [{
      type: "table",
      headers: ["列"],
      rows: [["a | b\nc"]]
    }])];
    const markdown = renderMarkdown(messages);
    const html = renderHtml(messages);

    expect(markdown).toContain("a \\| b");
    expect(markdown.split("\n").filter((line) => line.startsWith("|"))).toHaveLength(3);
    expect(html).toContain("a | b");
    expect(html).toContain("c");
  });

  it("SP-024 内联和块级公式保留原始分隔符", () => {
    const messages = [message("m1", "assistant", [
      { type: "formula", value: "\\(x^2 + y^2\\)", display: "inline" },
      { type: "formula", value: "\\[a^2+b^2=c^2\\]", display: "block" }
    ])];

    expect(renderMarkdown(messages)).toContain("\\(x^2 + y^2\\)");
    expect(renderMarkdown(messages)).toContain("\\[a^2+b^2=c^2\\]");
    expect(renderHtml(messages)).toMatch(/class=["']formula["'][^>]*>[^<]*x\^2/);
    expect(renderHtml(messages)).not.toContain("<script");
  });

  it("SP-025 图片保留来源和替代文本", () => {
    const messages = [message("m1", "assistant", [{
      type: "image",
      src: "https://cdn.example.test/a.png",
      alt: "示例图"
    }])];

    expect(renderMarkdown(messages)).toContain("![示例图](https://cdn.example.test/a.png)");
    expect(renderHtml(messages)).toContain('src="https://cdn.example.test/a.png"');
    expect(renderHtml(messages)).toContain('alt="示例图"');
  });

  it("SP-026 缺少 alt 时使用空替代文本", () => {
    const messages = [message("m1", "assistant", [{
      type: "image",
      src: "https://cdn.example.test/a.png",
      alt: ""
    }])];

    expect(renderMarkdown(messages)).toContain("![](https://cdn.example.test/a.png)");
    expect(renderHtml(messages)).toContain('alt=""');
    expect(renderMarkdown(messages)).not.toContain("undefined");
  });

  it("SP-027 链接保留标签和地址并生成安全外链", () => {
    const messages = [message("m1", "assistant", [{
      type: "link",
      href: "https://openai.com",
      label: "OpenAI"
    }])];

    expect(renderMarkdown(messages)).toContain("[OpenAI](https://openai.com)");
    expect(renderHtml(messages)).toContain('<a href="https://openai.com"');
    expect(renderHtml(messages)).toContain("target=\"_blank\"");
    expect(renderHtml(messages)).toContain("rel=\"noopener noreferrer\"");
  });

  it("SP-028 不安全链接协议降级为普通文本", () => {
    const messages = [message("m1", "assistant", [{
      type: "link",
      href: "javascript:alert(1)",
      label: "危险链接"
    }])];

    expect(renderMarkdown(messages)).toContain("危险链接");
    expect(renderMarkdown(messages)).not.toContain("javascript:");
    expect(renderHtml(messages)).toContain("危险链接");
    expect(renderHtml(messages)).not.toContain("href=\"javascript:");
  });

  it("SP-029 未知组件降级并保留可用文本", () => {
    const withText = [message("m1", "assistant", [{
      type: "unknown",
      component: "canvas_widget",
      fallback: "图表暂不支持"
    }])];
    const withoutText = [message("m2", "assistant", [{
      type: "unknown",
      component: "canvas_widget",
      fallback: ""
    }])];

    expect(renderMarkdown(withText)).toContain("图表暂不支持");
    expect(renderHtml(withText)).toContain("未知组件");
    expect(renderMarkdown(withoutText)).toContain("暂不支持的组件");
    expect(() => renderHtml(withText)).not.toThrow();
  });

  it("SP-030 未知角色使用安全标签", () => {
    const messages = [message("m1", "unknown", [text("工具输出")], 0, "未知角色")];

    expect(renderMarkdown(messages)).toContain("## 未知角色");
    expect(renderMarkdown(messages)).not.toContain("## tool");
    expect(renderHtml(messages)).toContain("未知角色");
    expect(renderHtml(messages)).not.toContain("<tool>");
  });

  it("SP-030A Markdown block keeps source syntax and renders a safe preview", () => {
    const messages = [message("m1", "assistant", [{ type: "markdown", value: "# 标题\n\n**重点**\n\n- 一项" }])];
    const markdown = renderMarkdown(messages);
    const html = renderHtml(messages);

    expect(markdown).toContain("# 标题");
    expect(markdown).toContain("**重点**");
    expect(html).toContain("<h1>标题</h1>");
    expect(html).toContain("<strong>重点</strong>");
    expect(html).toContain("<li>一项</li>");
  });

  it("SP-030B SVG and MathML keep visual markup without event handlers", () => {
    const messages = [message("m1", "assistant", [
      { type: "svg", markup: "<svg onload=\"alert(1)\"><path d=\"M0 0\"/></svg>" },
      { type: "mathml", markup: "<math><mi>x</mi></math>", display: "inline" }
    ])];
    const markdown = renderMarkdown(messages);
    const html = renderHtml(messages);

    expect(markdown).toContain("<svg");
    expect(html).toContain("<math>");
    expect(html).not.toContain("onload");
  });

  it("SP-030C Sanitizer strips dangerous SVG vectors (foreignObject, animate, entity-encoded javascript URLs, external use)", () => {
    const hostileSvg = [
      '<svg viewBox="0 0 100 100">',
      '<foreignObject><iframe src="https://evil.example"></iframe></foreignObject>',
      '<animate onbegin="alert(1)" attributeName="x"/>',
      '<a xlink:href="&#x6a;avascript:alert(1)"><rect width="10" height="10"/></a>',
      '<use href="https://evil.example/sprite.svg#x"/>',
      '<use href="#local-shape"/>',
      '<circle cx="10" cy="10" r="5" fill="red"/>',
      "</svg>"
    ].join("");
    const html = renderHtml([message("m1", "assistant", [{ type: "svg", markup: hostileSvg }])]);

    expect(html).not.toMatch(/foreignobject/i);
    expect(html).not.toMatch(/<iframe/i);
    expect(html).not.toMatch(/<animate/i);
    expect(html).not.toMatch(/onbegin/i);
    expect(html).not.toMatch(/javascript:/i);
    expect(html).not.toContain("evil.example");
    expect(html).toContain('href="#local-shape"');
    expect(html).toContain('<circle cx="10" cy="10" r="5" fill="red">');
  });
});
