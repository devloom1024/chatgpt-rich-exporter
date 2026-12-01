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
      "<ol aria-label='对话'><li><h4 aria-label='你说：'>你说：</h4><p>你好</p><button>复制</button></li><li><h4 aria-label='ChatGPT 说：'>ChatGPT 说：</h4><p>回答</p><button>分享</button></li></ol>",
      [state]
    );
    const messages = parsePage({ url: "https://chatgpt.com/share/abc123", document }).messages;
    const result = renderSnapshotHtml(document, messages, ["m2"]);

    expect(result).toMatchObject({ ok: true, extension: "html" });
    if (result?.ok) {
      expect(result.content).toContain("回答");
      expect(result.content).not.toContain("分享");
      expect(result.content).not.toContain("<h4");
    }
  });
});
