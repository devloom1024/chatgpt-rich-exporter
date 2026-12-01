import { useEffect, useMemo, useState } from "react";
import type { ComponentType } from "react";
import { ConversationView } from "./components/ConversationView";
import { loadPreviewFile } from "./loaders/bundle";
import { compileMdx } from "./loaders/mdx";
import { emptyDocument, type PreviewDocument } from "./types";

const sampleMdx = `<Message role="assistant" label="assistant">

<p>MDX 预览已就绪。</p>

<ConversationTable headers={["章节", "内容"]} rows={[["第一讲", "运动和力"]]} />

</Message>`;

export function App() {
  const [document, setDocument] = useState<PreviewDocument>(emptyDocument);
  const [source, setSource] = useState(sampleMdx);
  const [mdxComponent, setMdxComponent] = useState<ComponentType | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    void compileMdx(source).then((component) => {
      setMdxComponent(() => component);
      setError("");
    }).catch((reason: unknown) => {
      setMdxComponent(null);
      setError(reason instanceof Error ? reason.message : "MDX 编译失败");
    });
  }, [source]);

  const assetCount = useMemo(() => document.assets.length, [document.assets]);
  const MdxComponent = mdxComponent;

  const loadFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const loaded = await loadPreviewFile(file);
      if (loaded.document) setDocument(loaded.document);
      if (loaded.mdx) setSource(loaded.mdx);
      setError("");
    } catch {
      setError("预览文件加载失败");
    }
  };

  return <main className="app">
    <h1>ChatGPT MDX 预览</h1>
    <p>{document.title} · {document.metadata.messageCount} 条消息 · {assetCount} 个资源</p>
    <div className="toolbar">
      <label>加载文档 <input type="file" accept=".json,.mdx,.zip,application/json,application/zip,text/mdx" onChange={loadFile} /></label>
      <button type="button" onClick={() => setSource(sampleMdx)}>加载示例</button>
    </div>
    <textarea className="source" value={source} onChange={(event) => setSource(event.target.value)} aria-label="MDX 源码" />
    {error && <p className="error">{error}</p>}
    <section className="preview">
      {MdxComponent ? <MdxComponent /> : <p>等待 MDX 编译</p>}
    </section>
    <ConversationView document={document} />
  </main>;
}
