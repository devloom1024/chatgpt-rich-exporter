import type {
  ConversationDocument,
  ExportAsset,
  Message,
  ParseResult,
  SourceContentKind,
  SourceProvider
} from "./contracts";

export type CreateDocumentOptions = {
  provider?: SourceProvider;
  contentKind?: SourceContentKind;
  providerMeta?: Record<string, unknown>;
};

export function createConversationDocument(
  url: string,
  title: string,
  result: ParseResult,
  assets: ExportAsset[] = [],
  options: CreateDocumentOptions = {}
): ConversationDocument {
  const provider = options.provider ?? result.provider;
  const contentKind = options.contentKind ?? result.contentKind;
  return {
    id: conversationId(url, title),
    title,
    sourceUrl: url,
    source: result.source,
    ...(provider ? { provider } : {}),
    ...(contentKind ? { contentKind } : {}),
    ...(options.providerMeta ? { providerMeta: options.providerMeta } : {}),
    messages: result.messages,
    assets,
    metadata: {
      capturedAt: new Date().toISOString(),
      messageCount: result.messages.length
    }
  };
}

export function selectMessages(
  document: ConversationDocument,
  selectedIds: string[]
): ConversationDocument {
  const selected = new Set(selectedIds);
  const messages = document.messages
    .filter((message) => selected.has(message.id))
    .sort((left, right) => left.order - right.order);
  return {
    ...document,
    messages,
    metadata: {
      ...document.metadata,
      messageCount: messages.length
    }
  };
}

export function documentFromMessages(
  messages: Message[],
  source: ConversationDocument["source"] = "none"
): ConversationDocument {
  return {
    id: "conversation-local",
    title: "ChatGPT 对话导出",
    sourceUrl: "",
    source,
    messages,
    assets: [],
    metadata: { messageCount: messages.length }
  };
}

function conversationId(url: string, title: string): string {
  const seed = `${url}|${title}`;
  let hash = 2166136261;
  for (let index = 0; index < seed.length; index += 1) {
    hash ^= seed.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return `conversation-${(hash >>> 0).toString(16)}`;
}
