import { strFromU8, unzipSync } from "fflate";
import type { ConversationDocument } from "../../../plugin/src/core/contracts";

export type LoadedPreviewBundle = {
  document?: ConversationDocument;
  mdx?: string;
};

export async function loadPreviewFile(file: File): Promise<LoadedPreviewBundle> {
  if (file.name.endsWith(".zip")) {
    const files = unzipSync(new Uint8Array(await file.arrayBuffer()));
    const document = files["conversation-data.json"]
      ? JSON.parse(strFromU8(files["conversation-data.json"])) as ConversationDocument
      : undefined;
    const mdx = files["conversation.mdx"] ? strFromU8(files["conversation.mdx"]) : undefined;
    if (!document && !mdx) throw new Error("资源包缺少 conversation-data.json 或 conversation.mdx");
    return { document, mdx };
  }

  const content = await file.text();
  if (file.name.endsWith(".mdx")) return { mdx: content };
  return { document: JSON.parse(content) as ConversationDocument };
}
