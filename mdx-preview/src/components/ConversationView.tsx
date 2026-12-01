import type { ConversationDocument } from "../../../plugin/src/core/contracts";
import { BlockView } from "./Blocks";

export function ConversationView({ document }: { document: ConversationDocument }) {
  const assets = Object.fromEntries(
    document.assets.flatMap((asset) => {
      const path = asset.sourceUrl || asset.localPath || "";
      return [
        [asset.id, path],
        [asset.sourceUrl || asset.id, path]
      ];
    })
  );
  return <section className="conversation">
    {document.messages.map((message) => <article key={message.id}>
      <h2>{message.label || message.role}</h2>
      {message.blocks.map((block, index) => <BlockView key={`${message.id}-${index}`} block={block} assets={assets} />)}
    </article>)}
  </section>;
}
