import { describe, expect, it } from "vitest";
import { documentFromMessages, selectMessages } from "../src/core/document";
import { message, text } from "./fixtures";

describe("规范化导出文档", () => {
  it("按稳定消息 ID 选择并保留原始顺序", () => {
    const document = documentFromMessages([
      message("m2", "assistant", [text("回答")], 1),
      message("m1", "user", [text("问题")], 0)
    ]);
    const selected = selectMessages(document, ["m2", "m1"]);

    expect(selected.messages.map((message) => message.id)).toEqual(["m1", "m2"]);
    expect(selected.metadata.messageCount).toBe(2);
  });
});
