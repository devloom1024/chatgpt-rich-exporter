export type MessageRole = "user" | "assistant" | "system" | "unknown";

export type Block =
  | { type: "text"; value: string }
  | { type: "markdown"; value: string }
  | { type: "table"; headers: string[]; rows: string[][] }
  | { type: "formula"; value: string; display: "inline" | "block" }
  | { type: "mathml"; markup: string; display: "inline" | "block" }
  | { type: "svg"; markup: string }
  | { type: "image"; src: string; alt: string }
  | { type: "link"; href: string; label: string }
  | { type: "unknown"; component: string; fallback: string };

export type Message = {
  id: string;
  role: MessageRole;
  label: string;
  blocks: Block[];
  order: number;
};

export type ExportAsset = {
  id: string;
  kind: "image" | "svg" | "font" | "other";
  mime: string;
  sourceUrl?: string;
  localPath?: string;
  content?: string | Uint8Array;
  status: "embedded" | "downloaded" | "external" | "failed";
};

export type FidelitySnapshot = {
  messageFragments: Record<string, string>;
  stylesheets: string[];
  inlineStyles: string[];
};

export type ConversationMetadata = {
  capturedAt?: string;
  messageCount: number;
};

export type ConversationDocument = {
  id: string;
  title: string;
  sourceUrl: string;
  source: ParseSource;
  messages: Message[];
  assets: ExportAsset[];
  metadata: ConversationMetadata;
  fidelity?: FidelitySnapshot;
};

export type ExportBundleFile = {
  path: string;
  mime: string;
  content: string | Uint8Array;
};

export type ExportBundle = {
  entry: string;
  files: ExportBundleFile[];
};

export type ParseSource = "embedded-json" | "dom" | "none";
export type ErrorCode =
  | "UNSUPPORTED_PAGE"
  | "NO_MESSAGES"
  | "NO_SELECTION"
  | "STALE_SELECTION"
  | "CONTENT_DISCONNECTED"
  | "UNSUPPORTED_FORMAT"
  | "EMPTY_EXPORT"
  | "DOWNLOAD_FAILED"
  | "PARSE_FAILED";

export type ParseResult = {
  source: ParseSource;
  messages: Message[];
  errorCode?: "NO_MESSAGES" | "PARSE_FAILED";
};

export type PageResult = {
  supported: boolean;
  errorCode?: "UNSUPPORTED_PAGE";
  message: string;
};

export type ExportFormat = "markdown" | "markdown-package" | "mdx-package" | "html";
export type ExportResult =
  | { ok: true; content: string; mime: string; extension: "md" | "html"; encoding?: "utf8" }
  | { ok: true; content: string; mime: "application/zip"; extension: "zip"; encoding: "base64" }
  | { ok: false; errorCode: ErrorCode };

export type PanelSnapshot = {
  messages: Message[];
  selectedIds: string[];
  notice?: ErrorCode | "PARTIAL_SELECTION_INVALIDATED";
};

export type MessagesResponse = {
  url: string;
  title: string;
  source: ParseSource;
  summaries: Array<{ id: string; role: MessageRole; label: string; order: number; excerpt?: string }>;
  messageIds: string[];
  revision?: string;
};

export type MessagesErrorResponse = {
  ok: false;
  errorCode: ErrorCode;
  message: string;
};
