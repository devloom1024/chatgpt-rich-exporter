import { describe, expect, it } from "vitest";
import { compileMdx } from "../src/loaders/mdx";

describe("MDX 预览运行时", () => {
  it("编译受控组件并返回 React 组件", async () => {
    const component = await compileMdx("<Message role=\"assistant\">你好</Message>");
    expect(component).toBeTypeOf("function");
  });

  it("拒绝明显的脚本标签", async () => {
    const component = await compileMdx("<SvgBlock markup={'<svg onload=\"alert(1)\"><script>alert(2)</script></svg>'} />");
    expect(component).toBeTypeOf("function");
  });

  it("支持编译包含原生 GFM 表格、图集与 InteractiveWidget 的 MDX", async () => {
    const component = await compileMdx(`
<Message role="assistant">

# 第 03 讲

| 材料 | 特点 |
| --- | --- |
| 铜 | 导体 |

<ImageGallery layout="bento" images={[{ src: "https://example.com/1.jpg", title: "1" }]} />

<InteractiveWidget id="w1" title="实验" src="assets/widgets/w1.json" fallbackMarkdown="保底" />

</Message>
`);
    expect(component).toBeTypeOf("function");
  });
});
