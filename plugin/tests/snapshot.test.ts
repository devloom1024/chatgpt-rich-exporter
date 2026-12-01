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
});
