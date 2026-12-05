import { afterEach, describe, expect, it } from "vitest";
import { strFromU8, unzipSync } from "fflate";
import { parseConversationPayload, parsePage } from "@core/parser";
import { clearCachedAccessToken, type FetchLike } from "../src/extension/chatgpt-api";
import { clearPageCache, handlePageRequestAsync, readPageAsync } from "../src/extension/page-session";
import { documentFrom } from "../../packages/core/tests/fixtures";

const backendPayload = {
  title: "重新组织课程大纲",
  current_node: "node-hidden-tail",
  mapping: {
    "node-root": {
      id: "node-root",
      parent: null,
      children: ["node-u1"],
      message: {
        id: "sys-0",
        author: { role: "system" },
        content: { content_type: "text", parts: [""] },
        metadata: { is_visually_hidden_from_conversation: true }
      }
    },
    "node-u1": {
      id: "node-u1",
      parent: "node-root",
      children: ["node-tool", "node-thought"],
      message: {
        id: "u1",
        author: { role: "user" },
        recipient: "all",
        content: { content_type: "text", parts: ["请讲第 04 讲电流"] },
        metadata: {}
      }
    },
    "node-thought": {
      id: "node-thought",
      parent: "node-u1",
      children: ["node-a1"],
      message: {
        id: "t1",
        author: { role: "assistant" },
        recipient: "all",
        content: { content_type: "thoughts", thoughts: [{ summary: "思考过程" }] },
        metadata: {}
      }
    },
    "node-a1": {
      id: "node-a1",
      parent: "node-thought",
      children: ["node-hidden-tail"],
      message: {
        id: "a1",
        author: { role: "assistant" },
        recipient: "all",
        content: { content_type: "text", parts: ["{@body const [closed,setClosed]=useState(false)}"] },
        metadata: {
          model_dil_v2: {
            code: "DIL.render(__dil.jsx(()=>{}))",
            constants: { "0": "circuit" },
            requiredComponents: ["FileCite", "Link"],
            appData: { opGenui: { version: 2 } },
            fallbackMarkdown: "# 第 04 讲：电流的形成\n\n**重点内容**\n\n```svg\n<svg viewBox=\"0 0 10 10\"><circle r=\"4\"/></svg>\n```"
          }
        }
      }
    },
    "node-hidden-tail": {
      id: "node-hidden-tail",
      parent: "node-a1",
      children: [],
      message: {
        id: "a1-hidden",
        author: { role: "assistant" },
        recipient: "all",
        content: { content_type: "text", parts: ["{@body internal duplicate}"] },
        metadata: { is_visually_hidden_from_conversation: true }
      }
    }
  }
};

function mockResponse(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body
  } as unknown as Response;
}

afterEach(() => {
  clearPageCache();
  clearCachedAccessToken();
});

describe("ChatGPT 后端 JSON 解析与异步会话读取", () => {
  it("从 mapping + current_node 提取当前分支可见消息并保留 DIL 交互元数据", () => {
    const parsed = parseConversationPayload(backendPayload);

    expect(parsed.title).toBe("重新组织课程大纲");
    expect(parsed.messages.map(({ id, role }) => ({ id, role }))).toEqual([
      { id: "u1", role: "user" },
      { id: "a1", role: "assistant" }
    ]);
    expect(parsed.messages[1]?.blocks).toEqual([{
      type: "markdown",
      value: expect.stringContaining("# 第 04 讲：电流的形成")
    }]);
    expect(parsed.messages[1]?.interactive).toMatchObject({
      kind: "dil",
      code: "DIL.render(__dil.jsx(()=>{}))",
      requiredComponents: ["FileCite", "Link"],
      appData: { opGenui: { version: 2 } },
      rawSource: "{@body const [closed,setClosed]=useState(false)}"
    });
  });

  it("普通项目会话通过 /backend-api/conversation/:id 读取完整消息并导出包含交互元数据的 MDX 资源包", async () => {
    const calls: string[] = [];
    const fetchImpl: FetchLike = async (url, init) => {
      calls.push(url);
      if (url === "/api/auth/session") return mockResponse(200, { accessToken: "tok-123" });
      if (url === "/backend-api/conversation/00000000-0000-0000-0000-000000000001") {
        expect((init?.headers as Record<string, string>)?.Authorization).toBe("Bearer tok-123");
        return mockResponse(200, backendPayload);
      }
      return mockResponse(404, {});
    };

    const url = "https://chatgpt.com/g/g-p-00000000000000000000000000000001/c/00000000-0000-0000-0000-000000000001";
    const document = documentFrom("<div>空 DOM（模拟虚拟滚动未挂载）</div>");
    const { response } = await readPageAsync(document, url, { fetchImpl });

    expect("errorCode" in response).toBe(false);
    if (!("errorCode" in response)) {
      expect(response.source).toBe("api-json");
      expect(response.title).toBe("重新组织课程大纲");
      expect(response.messageIds).toEqual(["u1", "a1"]);
      expect(response.summaries[1]?.hasInteractive).toBe(true);
    }

    const previewRes = await handlePageRequestAsync({
      type: "EXPORT_PREVIEW",
      selectedIds: ["u1", "a1"],
      format: "document"
    }, document, url, fetchImpl) as { ok: true; document: { messages: Array<{ id: string; interactive?: { kind: string } }> } };
    expect(previewRes.ok).toBe(true);
    expect(previewRes.document.messages).toHaveLength(2);
    expect(previewRes.document.messages[1]?.interactive?.kind).toBe("dil");

    const mdxExport = await handlePageRequestAsync({
      type: "EXPORT_DOWNLOAD",
      selectedIds: ["u1", "a1"],
      format: "mdx-package"
    }, document, url, fetchImpl) as { ok: true; content: string; extension: string };

    expect(mdxExport.ok).toBe(true);
    const files = unzipSync(Uint8Array.from(atob(mdxExport.content), (c) => c.charCodeAt(0)));
    const dataJson = JSON.parse(strFromU8(files["conversation-data.json"]));
    expect(dataJson.messages[1].interactive.code).toContain("DIL.render");
    expect(dataJson.messages[1].interactive.appData).toEqual({ opGenui: { version: 2 } });

    // Second request used cache rather than refetching backend API
    expect(calls.filter((call) => call.startsWith("/backend-api/"))).toHaveLength(1);
  });

  it("共享链接支持 /backend-api/share/:id 且无需登录态即可解析", async () => {
    const fetchImpl: FetchLike = async (url) => {
      if (url === "/api/auth/session") return mockResponse(401, {});
      if (url === "/backend-api/share/00000000-0000-0000-0000-000000000002") return mockResponse(200, backendPayload);
      return mockResponse(404, {});
    };

    const url = "https://chatgpt.com/share/00000000-0000-0000-0000-000000000002";
    const document = documentFrom("<div>share page</div>");
    const { response } = await readPageAsync(document, url, { fetchImpl });

    expect("errorCode" in response).toBe(false);
    if (!("errorCode" in response)) {
      expect(response.source).toBe("api-json");
      expect(response.messageIds).toEqual(["u1", "a1"]);
    }
  });

  it("接口失败时降级到新版 ChatGPT DOM 解析并解码 data:image/svg+xml 与 KaTeX", async () => {
    const fetchImpl: FetchLike = async () => mockResponse(500, {});
    const svg = encodeURIComponent('<svg viewBox="0 0 20 20"><rect width="10" height="10"/></svg>');
    const document = documentFrom(
      `<div data-chatgpt-search-unit-key="u1:0:user" data-chatgpt-search-message-ids="u1"><div data-user-message-bubble="true">继续下一讲</div><div data-markdown-copy="exclude"><button><svg width="1em" height="1em"></svg>复制</button></div></div>` +
      `<div data-chatgpt-search-unit-key="u1:2:assistant" data-chatgpt-search-message-ids="a1 a1"><h4 data-conversation-role="assistant">ChatGPT 说：</h4><p>电流公式：</p><span class="katex"><math><annotation encoding="application/x-tex">I=Q/t</annotation></math></span><img src="data:image/svg+xml;charset=utf-8,${svg}" alt=""></div>`
    );

    const url = "https://chatgpt.com/c/fallback-test";
    const { response, parsed } = await readPageAsync(document, url, { fetchImpl });

    expect("errorCode" in response).toBe(false);
    expect(parsed.source).toBe("dom");
    expect(parsed.messages.map(({ id, role }) => ({ id, role }))).toEqual([
      { id: "u1", role: "user" },
      { id: "a1", role: "assistant" }
    ]);
    expect(parsed.messages[0]?.blocks).toEqual([{ type: "text", value: "继续下一讲" }]);
    expect(parsed.messages[1]?.blocks.some((b) => b.type === "formula" && b.value.includes("I=Q/t"))).toBe(true);
    expect(parsed.messages[1]?.blocks.some((b) => b.type === "svg" && b.markup.includes("<rect"))).toBe(true);
    expect(parsed.messages[1]?.blocks.some((b) => b.type === "mathml")).toBe(false);
  });

  it("普通会话页同步 parsePage 不读取残留的 script[type='application/json'] 避免 SPA 串台", () => {
    const staleJson = JSON.stringify({ conversation: { messages: [{ id: "old", role: "user", content: "旧对话" }] } });
    const document = documentFrom("<article data-message-id='new1' data-role='user'>新对话</article>", [staleJson]);
    const parsed = parsePage({ url: "https://chatgpt.com/c/new-conv", document });

    expect(parsed.source).toBe("dom");
    expect(parsed.messages.map(({ id }) => id)).toEqual(["new1"]);
  });

  it("支持通过 FETCH_CONVERSATION_BY_URL 批量按链接抓取其他会话与 EXPORT_PREVIEW full-document 无损读取", async () => {
    const fetchImpl: FetchLike = async (url) => {
      if (url === "/api/auth/session") return mockResponse(200, { accessToken: "tok-batch" });
      if (url === "/backend-api/conversation/00000000-0000-0000-0000-000000000099") {
        return mockResponse(200, backendPayload);
      }
      return mockResponse(404, {});
    };

    const doc = documentFrom("<div>current tab</div>");
    const targetUrl = "https://chatgpt.com/c/00000000-0000-0000-0000-000000000099";
    const fetched = await handlePageRequestAsync({
      type: "FETCH_CONVERSATION_BY_URL",
      url: targetUrl
    }, doc, "https://chatgpt.com/c/current-tab", fetchImpl) as { ok: true; document: { title: string; sourceUrl: string; messages: Array<{ id: string }> } };

    expect(fetched.ok).toBe(true);
    expect(fetched.document.title).toBe("重新组织课程大纲");
    expect(fetched.document.sourceUrl).toBe(targetUrl);
    expect(fetched.document.messages.map((m) => m.id)).toEqual(["u1", "a1"]);

    const invalid = await handlePageRequestAsync({
      type: "FETCH_CONVERSATION_BY_URL",
      url: "https://example.com/not-chatgpt"
    }, doc, "https://chatgpt.com/c/current-tab", fetchImpl) as { ok: false; errorCode: string };
    expect(invalid.ok).toBe(false);
    expect(invalid.errorCode).toBe("UNSUPPORTED_PAGE");

    const fullDocRes = await handlePageRequestAsync({
      type: "EXPORT_PREVIEW",
      selectedIds: ["a1"],
      format: "full-document"
    }, doc, targetUrl, fetchImpl) as { ok: true; document: { messages: Array<{ id: string }> } };
    expect(fullDocRes.ok).toBe(true);
    expect(fullDocRes.document.messages.map((m) => m.id)).toEqual(["u1", "a1"]);
  });
});
