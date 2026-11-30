import type { Message, ParseResult } from "./contracts";

export type ParseInput = {
  url: string;
  document: Document;
};

export function parsePage(_input: ParseInput): ParseResult {
  return { source: "none", messages: [], errorCode: "NO_MESSAGES" };
}

export function parseEmbeddedJson(_document: Document): Message[] {
  return [];
}

export function parseDom(_document: Document): Message[] {
  return [];
}
