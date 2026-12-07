import type { PageResult, ParseResult, SourceContentKind, SourceProvider } from "../contracts";

export type SourceAdapterCapability =
  | "live-page"
  | "batch-url"
  | "interactive-dil"
  | "dom-fallback";

export type SourceAdapterDescriptor = {
  id: string;
  name: string;
  provider: SourceProvider;
  contentKind: SourceContentKind;
  supportedHosts: readonly string[];
  capabilities: readonly SourceAdapterCapability[];
};

export type PurePageParserAdapter = {
  descriptor: SourceAdapterDescriptor;
  identifyPage(url: string): PageResult;
  parsePage(input: { document: Document; url: string }): ParseResult;
};
