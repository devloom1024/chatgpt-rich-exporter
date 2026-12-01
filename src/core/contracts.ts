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

export type ExportFormat = "markdown" | "html";
export type ExportResult =
  | { ok: true; content: string; mime: string; extension: "md" | "html" }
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
