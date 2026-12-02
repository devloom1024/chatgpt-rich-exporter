import type { ConversationDocument } from "../../../plugin/src/core/contracts";
import { DilRenderer } from "../../../plugin/src/core/dil-runtime";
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
      {message.interactive?.kind === "dil" && message.interactive.code ? (
        <DilRenderer
          interactive={message.interactive}
          fallbackMarkdown={message.interactive.fallbackMarkdown || message.blocks.find((block) => block.type === "markdown")?.value}
        />
      ) : (
        message.blocks.map((block, index) => <BlockView key={`${message.id}-${index}`} block={block} assets={assets} />)
      )}
    </article>)}
  </section>;
}
