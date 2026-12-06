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

export type ClientDefinedWidgetData = {
  category?: string;
  widgetType?: string;
  language?: string;
  content?: string;
  matchedText?: string;
};

export type InteractiveData = {
  kind: "dil";
  code?: string;
  constants?: Record<string, unknown>;
  requiredComponents?: string[];
  appData?: Record<string, unknown>;
  clientDefinedWidgets?: Record<string, ClientDefinedWidgetData>;
  rawSource?: string;
  fallbackMarkdown?: string;
};

export type Message = {
  id: string;
  role: MessageRole;
  label: string;
  blocks: Block[];
  order: number;
  interactive?: InteractiveData;
  customTitle?: string;
  chapterId?: string;
  chapterTitle?: string;
  sourceConversationId?: string;
  sourceConversationTitle?: string;
  isCustomNote?: boolean;
};

export type ExportAsset = {
  id: string;
  kind: "image" | "svg" | "font" | "other";
  mime: string;
  sourceUrl?: string;
  localPath?: string;
  assetHash?: string;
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
  conversationCreatedAt?: string;
  messageCount: number;
};

export type ExportPageNavigation = {
  indexHref?: string;
  indexLabel?: string;
  prevHref?: string;
  prevLabel?: string;
  nextHref?: string;
  nextLabel?: string;
  positionLabel?: string;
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
  navigation?: ExportPageNavigation;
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

export type ParseSource = "api-json" | "embedded-json" | "dom" | "none";
export type PageType = "conversation" | "share" | "home" | "unsupported";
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
  title?: string;
  errorCode?: "NO_MESSAGES" | "PARSE_FAILED";
};

export type PageResult = {
  supported: boolean;
  pageType?: PageType;
  conversationId?: string;
  shareId?: string;
  errorCode?: "UNSUPPORTED_PAGE";
  message: string;
};

export type ExportFormat = "source-package" | "markdown" | "markdown-package" | "mdx-package" | "html" | "html-package";
export type ExportSplitMode = "single" | "per-message" | "per-lesson" | "per-chapter";
export type PerMessageNaming = "index-title" | "index-role" | "title-only";

export type SourceConversation = {
  id: string;
  document: ConversationDocument;
  importedAt: string;
  selectedMessageIds?: string[];
  initialExclusions?: MessageExclusions;
};

export type LessonMessageRefBlock = {
  kind: "message-ref";
  id: string;
  conversationId: string;
  messageId: string;
  excludedSegments?: number[];
  editedBlocks?: Block[];
  included?: boolean;
};

export type LessonMarkdownBlock = {
  kind: "markdown";
  id: string;
  title?: string;
  markdown: string;
  included?: boolean;
};

export type LessonBlock = LessonMessageRefBlock | LessonMarkdownBlock;

export type TextbookLesson = {
  id: string;
  title: string;
  summary?: string;
  included?: boolean;
  blocks: LessonBlock[];
};

export type TextbookChapter = {
  id: string;
  title: string;
  collapsed?: boolean;
  lessons: TextbookLesson[];
};

export type LessonInitStrategy =
  | "assistant-per-lesson"
  | "qa-pair-per-lesson"
  | "whole-session-one-lesson";

export type SourceSortOrder = "selection" | "natural-title" | "created-time";

export type TextbookDocument = {
  schemaVersion: 2;
  id: string;
  title: string;
  description?: string;
  createdAt: string;
  updatedAt: string;
  chapters: TextbookChapter[];
  exportSettings?: ExportSettings;
};

export type WorkspaceMessageItem = {
  kind: "message";
  id: string;
  conversationId: string;
  messageId: string;
  customTitle?: string;
  excludedSegments?: number[];
  editedBlocks?: Block[];
  included?: boolean;
};

export type WorkspaceMarkdownItem = {
  kind: "custom-markdown";
  id: string;
  title?: string;
  markdown: string;
  included?: boolean;
};

export type WorkspaceItem = WorkspaceMessageItem | WorkspaceMarkdownItem;

export type WorkspaceChapter = {
  id: string;
  title: string;
  items: WorkspaceItem[];
};

export type WorkspaceDocument = {
  schemaVersion: 1;
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  conversations: Record<string, ConversationDocument>;
  chapters: WorkspaceChapter[];
  assets: ExportAsset[];
  exportSettings?: ExportSettings;
};

export type ExportSettings = {
  splitMode: ExportSplitMode;
  perMessageNaming: PerMessageNaming;
  includeIndex: boolean;
  showBlockTrimControls: boolean;
  hideExcludedBlocks: boolean;
  resetSelectionAfterExport: boolean;
};

export const DEFAULT_EXPORT_SETTINGS: ExportSettings = {
  splitMode: "single",
  perMessageNaming: "index-title",
  includeIndex: true,
  showBlockTrimControls: true,
  hideExcludedBlocks: false,
  resetSelectionAfterExport: false
};

export type MessageExclusions = Record<string, number[]>;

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
  summaries: Array<{ id: string; role: MessageRole; label: string; order: number; excerpt?: string; hasInteractive?: boolean }>;
  messageIds: string[];
  revision?: string;
};

export type MessagesErrorResponse = {
  ok: false;
  errorCode: ErrorCode;
  message: string;
};
