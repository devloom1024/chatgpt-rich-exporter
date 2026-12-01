import type { ConversationDocument, Message } from "../../plugin/src/core/contracts";

export type PreviewDocument = ConversationDocument;
export type PreviewMessage = Message;

export const emptyDocument = (): PreviewDocument => ({
  id: "preview-empty",
  title: "未加载对话",
  sourceUrl: "",
  source: "none",
  messages: [],
  assets: [],
  metadata: { messageCount: 0 }
});
