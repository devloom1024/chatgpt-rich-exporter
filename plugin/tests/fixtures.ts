import { JSDOM } from "jsdom";
import type { Block, Message } from "../src/core/contracts";

export function documentFrom(body: string, scripts: string[] = []): Document {
  const scriptHtml = scripts.map((script) => `<script type="application/json">${script}</script>`).join("");
  return new JSDOM(`<html><head>${scriptHtml}</head><body>${body}</body></html>`).window.document;
}

export function message(
  id: string,
  role: Message["role"],
  blocks: Block[],
  order = 0,
  label = role === "unknown" ? "未知角色" : role
): Message {
  return { id, role, label, blocks, order };
}

export const text = (value: string): Block => ({ type: "text", value });
