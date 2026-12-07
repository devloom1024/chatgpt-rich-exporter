import { identifyPage } from "../page";
import { parseConversationPayload, parsePage } from "../parser";
import type { PurePageParserAdapter, SourceAdapterDescriptor } from "./types";

export const CHATGPT_ADAPTER_DESCRIPTOR: SourceAdapterDescriptor = {
  id: "chatgpt",
  name: "ChatGPT",
  provider: "chatgpt",
  contentKind: "conversation",
  supportedHosts: ["chatgpt.com"],
  capabilities: ["live-page", "batch-url", "interactive-dil", "dom-fallback"]
};

export const identifyChatgptPage = identifyPage;

export function parseChatgptPage(input: { document: Document; url: string }) {
  const parsed = parsePage(input);
  return {
    ...parsed,
    provider: "chatgpt" as const,
    contentKind: "conversation" as const
  };
}

export const parseChatgptPayload = parseConversationPayload;

export const chatgptCoreAdapter: PurePageParserAdapter = {
  descriptor: CHATGPT_ADAPTER_DESCRIPTOR,
  identifyPage: identifyChatgptPage,
  parsePage: parseChatgptPage
};
