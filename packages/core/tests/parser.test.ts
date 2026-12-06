import { describe, expect, it } from "vitest";
import { identifyPage } from "../src/core/page";
import { parsePage } from "../src/core/parser";
import { createPanelSnapshot, getMessagesResponse } from "../src/core/panel";
import { documentFrom } from "./fixtures";

const targetUrl = "https://chatgpt.com/share/abc123";
const jsonWithTwoMessages = JSON.stringify({
  conversation: {
    messages: [
      { id: "m1", role: "user", content: { parts: ["你好"] } },
      { id: "m2", role: "assistant", content: { parts: ["你好，我可以帮忙。"] } }
    ]
  }
});

describe("页面识别与初始化", () => {
  it("SP-001 目标共享页被识别并响应 GET_MESSAGES", () => {
    const document = documentFrom("<article data-message-id='m1'>你好</article>", [jsonWithTwoMessages]);
    const page = identifyPage(targetUrl);
    const parsed = parsePage({ url: targetUrl, document });
    const response = getMessagesResponse(targetUrl, "共享对话", parsed.source, parsed.messages);

    expect(page.supported).toBe(true);
    expect(response.messageIds.length).toBeGreaterThan(0);
  });

  it("SP-002 查询参数和哈希不影响识别", () => {
    const url = `${targetUrl}?foo=1#message-2`;
    const result = identifyPage(url);

    expect(result.supported).toBe(true);
  });

  it.each([
    ["https://chatgpt.com/share/abc123", "share"],
    ["https://chatgpt.com/share/e/abc123", "share"],
    ["https://chatgpt.com/c/abc123", "conversation"],
    ["https://chatgpt.com/g/g-p-123/c/abc123", "conversation"],
    ["https://chatgpt.com/", "home"],
    ["https://chatgpt.com/?temporary-chat=true", "home"]
  ])("SP-002A 支持普通会话、项目会话、首页与共享链接: %s", (url, expectedType) => {
    expect(identifyPage(url)).toMatchObject({
      supported: true,
      pageType: expectedType
    });
  });

  it.each([
    "https://example.com/share/abc123",
    "https://chatgpt.com/c/",
    "https://chatgpt.com/auth/login"
  ])("SP-003 非目标域名或无效路径被拒绝: %s", (url) => {
    expect(identifyPage(url)).toMatchObject({
      supported: false,
      errorCode: "UNSUPPORTED_PAGE",
      message: "请打开 chatgpt.com 的对话页面"
    });
  });

  it("SP-004 缺少共享 ID 时返回 UNSUPPORTED_PAGE", () => {
    expect(identifyPage("https://chatgpt.com/share/")).toMatchObject({
      supported: false,
      errorCode: "UNSUPPORTED_PAGE"
    });
  });

  it("SP-005 Side Panel 初始连接返回摘要且默认无选择", () => {
    const document = documentFrom("<article data-message-id='m1'>你好</article>", [jsonWithTwoMessages]);
    const parsed = parsePage({ url: targetUrl, document });
    const response = getMessagesResponse(targetUrl, "共享对话", parsed.source, parsed.messages);
    const panel = createPanelSnapshot(parsed.messages);

    expect(response).toMatchObject({ url: targetUrl, title: "共享对话" });
    expect(response.summaries.length).toBeGreaterThan(0);
    expect(panel.selectedIds).toEqual([]);
  });

  it("SP-006 非目标活动页返回打开错误而不是空白列表", () => {
    const page = identifyPage("https://example.com/c/abc123");

    expect(page.errorCode).toBe("UNSUPPORTED_PAGE");
    expect(page.message).toContain("chatgpt.com");
  });
});

describe("内嵌 JSON 解析", () => {
  it("SP-007 从有效内嵌状态读取消息、顺序和角色", () => {
    const result = parsePage({ url: targetUrl, document: documentFrom("", [jsonWithTwoMessages]) });

    expect(result.source).toBe("embedded-json");
    expect(result.messages.map(({ id }) => id)).toEqual(["m1", "m2"]);
    expect(result.messages.map(({ role }) => role)).toEqual(["user", "assistant"]);
  });

  it("SP-008 跳过没有消息的第一个 JSON 节点", () => {
    const result = parsePage({
      url: targetUrl,
      document: documentFrom("", [JSON.stringify({ metadata: { title: "无消息" } }), jsonWithTwoMessages])
    });

    expect(result.source).toBe("embedded-json");
    expect(result.messages[0]?.id).toBe("m1");
  });

  it("SP-009 损坏 JSON 节点不阻塞后续节点", () => {
    const result = parsePage({ url: targetUrl, document: documentFrom("", ["{broken", jsonWithTwoMessages]) });

    expect(result.messages.map(({ id }) => id)).toContain("m1");
  });

  it("SP-010 有效但不支持的 JSON 结构降级 DOM", () => {
    const document = documentFrom(
      "<article data-message-id='m1' data-role='user'>DOM 消息</article>",
      [JSON.stringify({ data: { items: [{ kind: "metadata" }] } })]
    );
    const result = parsePage({ url: targetUrl, document });

    expect(result.source).toBe("dom");
    expect(result.messages.map(({ id }) => id)).toEqual(["m1"]);
  });

  it("SP-011 只有未知 JSON 组件时返回 NO_MESSAGES", () => {
    const document = documentFrom("", [JSON.stringify({ component: { type: "canvas_widget" } })]);
    const result = parsePage({ url: targetUrl, document });

    expect(result).toMatchObject({ source: "none", messages: [], errorCode: "NO_MESSAGES" });
  });

  it("SP-012 缺少稳定 ID 时生成可重复的本地 ID", () => {
    const fixture = JSON.stringify({ conversation: { messages: [
      { role: "user", content: { parts: ["第一条"] } },
      { role: "assistant", content: { parts: ["第二条"] } }
    ] } });
    const first = parsePage({ url: targetUrl, document: documentFrom("", [fixture]) });
    const second = parsePage({ url: targetUrl, document: documentFrom("", [fixture]) });

    expect(first.messages).toHaveLength(2);
    expect(new Set(first.messages.map(({ id }) => id)).size).toBe(2);
    expect(first.messages.map(({ id }) => id)).toEqual(second.messages.map(({ id }) => id));
  });

  it("SP-013 重复 ID 只保留首次消息", () => {
    const fixture = JSON.stringify({ conversation: { messages: [
      { id: "m1", role: "user", content: { parts: ["首次"] } },
      { id: "m1", role: "assistant", content: { parts: ["重复"] } }
    ] } });
    const result = parsePage({ url: targetUrl, document: documentFrom("", [fixture]) });

    expect(result.messages).toHaveLength(1);
    expect(result.messages[0]?.blocks).toContainEqual({ type: "text", value: "首次" });
  });

  it("SP-014 缺少角色时保留消息并标记未知角色", () => {
    const fixture = JSON.stringify({ conversation: { messages: [
      { id: "m1", content: { parts: ["无角色文本"] } }
    ] } });
    const result = parsePage({ url: targetUrl, document: documentFrom("", [fixture]) });

    expect(result.messages[0]).toMatchObject({ id: "m1", role: "unknown", label: "未知角色" });
    expect(result.messages[0]?.blocks).toContainEqual({ type: "text", value: "无角色文本" });
  });

  it("SP-014A 助手消息优先保留 fallbackMarkdown", () => {
    const fixture = JSON.stringify({ conversation: { messages: [
      { id: "m1", role: "assistant", content: "纯文本", source: { dil: { fallbackMarkdown: "# 标题\n\n**重点**" } } }
    ] } });
    const result = parsePage({ url: targetUrl, document: documentFrom("", [fixture]) });

    expect(result.messages[0]?.blocks).toEqual([{ type: "markdown", value: "# 标题\n\n**重点**" }]);
  });
});

describe("DOM 降级解析", () => {
  it("SP-015 从 DOM 读取消息和展示顺序", () => {
    const document = documentFrom(
      "<article data-message-id='m1' data-role='user'>第一条</article>" +
      "<article data-message-id='m2' data-role='assistant'>第二条</article>"
    );
    const result = parsePage({ url: targetUrl, document });

    expect(result.source).toBe("dom");
    expect(result.messages.map(({ id }) => id)).toEqual(["m1", "m2"]);
  });

  it("SP-016 DOM 消息没有 ID 时生成稳定本地 ID", () => {
    const html = "<article data-role='user'>第一条</article><article data-role='assistant'>第二条</article>";
    const first = parsePage({ url: targetUrl, document: documentFrom(html) });
    const second = parsePage({ url: targetUrl, document: documentFrom(html) });

    expect(first.messages).toHaveLength(2);
    expect(new Set(first.messages.map(({ id }) => id)).size).toBe(2);
    expect(first.messages.map(({ id }) => id)).toEqual(second.messages.map(({ id }) => id));
  });

  it("SP-017 忽略隐藏的 DOM 容器", () => {
    const document = documentFrom(
      "<article data-message-id='m1'>可见</article>" +
      "<article data-message-id='template' hidden>模板不应出现</article>"
    );
    const result = parsePage({ url: targetUrl, document });

    expect(result.messages.map(({ id }) => id)).toEqual(["m1"]);
    expect(JSON.stringify(result.messages)).not.toContain("模板不应出现");
  });

  it("SP-018 跳过空消息容器，全部为空时返回 NO_MESSAGES", () => {
    const result = parsePage({
      url: targetUrl,
      document: documentFrom("<article data-message-id='empty'>  </article><article data-message-id='m1'>有效消息</article>")
    });

    expect(result.messages).toHaveLength(1);
    expect(result.messages[0]?.id).toBe("m1");
  });

  it("SP-019 两种解析都没有消息时返回明确错误", () => {
    const result = parsePage({ url: targetUrl, document: documentFrom("<main>普通页面</main>") });

    expect(result).toMatchObject({ errorCode: "NO_MESSAGES", messages: [] });
  });

  it("SP-020 单个损坏 DOM 子组件降级且不影响其他文本", () => {
    const document = documentFrom(
      "<article data-message-id='m1'>前文<table><tr><td>异常" +
      "</article><span>后文</span>"
    );
    const result = parsePage({ url: targetUrl, document });
    const blocks = result.messages[0]?.blocks ?? [];

    expect(blocks).toContainEqual({ type: "text", value: expect.stringContaining("前文") });
    expect(blocks.some((block) => block.type === "unknown")).toBe(true);
    expect(JSON.stringify(blocks)).toContain("后文");
  });

  it("SP-020A DOM 图形和 MathML 被保留并清理脚本属性", () => {
    const document = documentFrom(
      "<article data-message-id='m1' data-role='assistant'><svg onload='alert(1)'><path d='M0 0'/></svg><math><mi>x</mi></math></article>"
    );
    const result = parsePage({ url: targetUrl, document });
    const blocks = result.messages[0]?.blocks ?? [];

    expect(blocks.some((block) => block.type === "svg")).toBe(true);
    expect(blocks.some((block) => block.type === "mathml")).toBe(true);
    expect(JSON.stringify(blocks)).not.toContain("onload");
  });
});
