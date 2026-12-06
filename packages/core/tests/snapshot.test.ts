import { describe, expect, it } from "vitest";
import { parsePage } from "../src/core/parser";
import { renderSnapshotHtml } from "../src/core/snapshot";
import { documentFrom } from "./fixtures";

describe("共享页 HTML 快照", () => {
  it("按消息顺序提取选中的 DOM 并移除操作控件", () => {
    const state = JSON.stringify({ conversation: { messages: [
      { id: "m1", role: "user", content: "你好" },
      { id: "m2", role: "assistant", content: "回答" }
    ] } });
    const document = documentFrom(
      "<ol aria-label='对话'><li><h4 aria-label='你说：'>你说：</h4><p>你好</p><button>复制</button></li><li><h4 aria-label='ChatGPT 说：'>ChatGPT 说：</h4><div aria-hidden='true'></div><p>回答</p><button>分享</button></li></ol>",
      [state]
    );
    const messages = parsePage({ url: "https://chatgpt.com/share/abc123", document }).messages;
    const result = renderSnapshotHtml(document, messages, ["m2"]);

    expect(result).toMatchObject({ ok: true, extension: "html" });
    if (result?.ok) {
      expect(result.content).toContain("回答");
      expect(result.content).not.toContain("分享");
      expect(result.content).not.toContain("<h4");
      expect(result.content).not.toContain("aria-hidden");
      expect(result.content).toContain("color-scheme: light");
      expect(result.content).toContain("article, article *");
      expect(result.content).toContain("background-color: #ffffff !important");
    }
  });

  it("保留图形结构并移除快照中的脚本和事件属性", () => {
    const state = JSON.stringify({ conversation: { messages: [
      { id: "m1", role: "assistant", content: "图形" }
    ] } });
    const document = documentFrom(
      "<ol aria-label='对话'><li><p>图形</p><svg onload='alert(1)'><path d='M0 0'/></svg><script>alert(2)</script></li></ol>",
      [state]
    );
    const messages = parsePage({ url: "https://chatgpt.com/share/abc123", document }).messages;
    const result = renderSnapshotHtml(document, messages, ["m1"]);

    expect(result?.ok).toBe(true);
    if (result?.ok) {
      expect(result.content).toContain("<svg");
      expect(result.content).not.toContain("onload");
      expect(result.content).not.toContain("<script");
    }
  });

  it("按 data-chatgpt-search-message-ids 匹配普通对话页并忽略正文中的 ol", () => {
    const document = documentFrom(
      "<div data-chatgpt-search-unit-key='u1:0:user' data-chatgpt-search-message-ids='m1'><p>用户提问</p><button>复制消息</button></div>" +
      "<div data-chatgpt-search-unit-key='u1:2:assistant' data-chatgpt-search-message-ids='m2 m2'><h4 data-conversation-role='assistant'>ChatGPT 说：</h4><ol><li>步骤一</li></ol><div data-markdown-copy='exclude'><button>分享</button></div></div>"
    );
    const messages = parsePage({ url: "https://chatgpt.com/g/g-p-1/c/c-1", document }).messages;
    const result = renderSnapshotHtml(document, messages, ["m2"]);

    expect(result?.ok).toBe(true);
    if (result?.ok) {
      expect(result.content).toContain("步骤一");
      expect(result.content).not.toContain("ChatGPT 说：");
      expect(result.content).not.toContain("分享");
    }
  });

  it("选中消息因虚拟滚动不在 DOM 中时返回 undefined 以便回退 JSON 渲染", () => {
    const document = documentFrom(
      "<div data-chatgpt-search-unit-key='u2:2:assistant' data-chatgpt-search-message-ids='m2'><p>已渲染消息</p></div>"
    );
    const result = renderSnapshotHtml(document, [
      { id: "m1", role: "user", label: "user", blocks: [{ type: "text", value: "未挂载消息" }], order: 0 },
      { id: "m2", role: "assistant", label: "assistant", blocks: [{ type: "text", value: "已渲染消息" }], order: 1 }
    ], ["m1", "m2"]);

    expect(result).toBeUndefined();
  });
});
