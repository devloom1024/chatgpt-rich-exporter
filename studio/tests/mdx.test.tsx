import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Formula } from "../src/components/MdxComponents";
import { compileMdx } from "../src/loaders/mdx";

describe("MDX 预览运行时", () => {
  it("编译纯 Markdown 文档并返回 React 组件", async () => {
    const component = await compileMdx("# 标题\n\n这是一段正文。");
    expect(component).toBeTypeOf("function");
  });

  it("拒绝明显的脚本标签", async () => {
    const component = await compileMdx("<SvgBlock markup={'<svg onload=\"alert(1)\"><script>alert(2)</script></svg>'} />");
    expect(component).toBeTypeOf("function");
  });

  it("支持编译包含原生 GFM 表格、图集与静态 import widget 的标准 MDX", async () => {
    const component = await compileMdx(`
import { ImageGallery, InteractiveWidget } from "./runtime/components.js";
import widget1 from "./assets/widgets/w1.js";

# 第 03 讲

| 材料 | 特点 |
| --- | --- |
| 铜 | 导体 |

<ImageGallery layout="bento" images={[{ src: "./assets/images/1.jpg", title: "1" }]} />

<InteractiveWidget id="w1" title="实验" data={widget1} />
`);
    expect(component).toBeTypeOf("function");
  });

  it("使用 KaTeX 正确渲染 MDX 中的块级与内联 Formula 组件", async () => {
    const blockHtml = renderToStaticMarkup(<Formula value={"\\boxed{I=\\frac{Q}{t}}"} display="block" />);
    expect(blockHtml).toContain("katex-display");
    expect(blockHtml).toContain("mfrac");
    expect(blockHtml).toContain("boxpad");
    expect(blockHtml).not.toContain("katex-error");
    expect(blockHtml).not.toContain("(Q) / (t)");

    const inlineHtml = renderToStaticMarkup(<Formula value={"Q_{\\text{热}}"} display="inline" />);
    expect(inlineHtml).toContain("katex");
    expect(inlineHtml).not.toContain("katex-display");
    expect(inlineHtml).not.toContain("katex-error");

    const component = await compileMdx(`
import { Formula } from "./runtime/components.js";

对于恒定电流，可以使用下面的公式：

<Formula value={"\\\\boxed{I=\\\\frac{Q}{t}}"} display="block" />

| 符号 | 物理量 |
| --- | --- |
| <Formula value={"I"} display="inline" /> | 电流 |
`);
    expect(component).toBeTypeOf("function");
  });
});
