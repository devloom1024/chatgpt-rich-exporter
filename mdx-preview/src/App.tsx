import { useEffect, useMemo, useState } from "react";
import type { ComponentType } from "react";
import type { InteractiveData } from "../../plugin/src/core/contracts";
import { DIL_RUNTIME_CSS } from "../../plugin/src/core/dil-runtime";
import { ConversationView } from "./components/ConversationView";
import { InteractiveDilContext } from "./components/MdxComponents";
import { Badge, Button, Card, FileInput, Textarea } from "./components/ui";
import { loadPreviewFile } from "./loaders/bundle";
import { compileMdx } from "./loaders/mdx";
import { emptyDocument, type PreviewDocument } from "./types";

const sampleMdx = `<Message role="assistant" label="assistant">

<p>MDX 预览已就绪。加载包含交互式组件的 MDX ZIP 包或 JSON 即可体验实时可视化交互。</p>

<ConversationTable headers={["章节", "内容"]} rows={[["第一讲", "运动和力"]]} />

</Message>`;

export function App() {
  const [document, setDocument] = useState<PreviewDocument>(emptyDocument);
  const [interactiveMap, setInteractiveMap] = useState<Record<string, InteractiveData>>({});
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
  const interactiveCount = useMemo(
    () => document.messages.filter((m) => m.interactive?.kind === "dil" && Boolean(m.interactive.code)).length,
    [document.messages]
  );
  const MdxComponent = mdxComponent;

  const loadFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const loaded = await loadPreviewFile(file);
      if (loaded.document) setDocument(loaded.document);
      if (loaded.interactiveMap) setInteractiveMap(loaded.interactiveMap);
      if (loaded.mdx) setSource(loaded.mdx);
      setError("");
    } catch {
      setError("预览文件加载失败");
    }
  };

  return <InteractiveDilContext.Provider value={interactiveMap}>
    <style>{DIL_RUNTIME_CSS}</style>
    <main className="min-h-screen bg-muted p-6 text-foreground">
      <div className="mx-auto flex max-w-6xl flex-col gap-5">
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div><p className="text-xs font-medium uppercase tracking-[0.18em] text-muted-foreground">ChatGPT Exporter</p><h1 className="mt-1 text-2xl font-semibold tracking-tight">MDX 预览</h1><p className="mt-2 text-sm text-muted-foreground">加载导出的 JSON、MDX 或 ZIP 资源包，查看结构化内容和可交互可视化组件。</p></div>
          <Badge>{document.metadata.messageCount} 条消息 · {assetCount} 个资源{interactiveCount > 0 ? ` · ${interactiveCount} 个交互视图` : ""}</Badge>
        </header>
        <Card className="grid gap-4 p-4 md:grid-cols-[1fr_auto] md:items-end">
          <label className="grid gap-2 text-sm font-medium">加载导出文件<FileInput accept=".json,.mdx,.zip,application/json,application/zip,text/mdx" onChange={loadFile} /></label>
          <Button variant="outline" onClick={() => { setSource(sampleMdx); setInteractiveMap({}); }}>加载示例</Button>
        </Card>
        <div className="grid gap-5 xl:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
          <Card className="flex min-h-[36rem] flex-col p-4"><div className="mb-3 flex items-center justify-between"><div><h2 className="text-sm font-semibold">MDX 源码</h2><p className="mt-1 text-xs text-muted-foreground">{document.title}</p></div><Badge>实时编译</Badge></div><Textarea className="min-h-0 flex-1" value={source} onChange={(event) => setSource(event.target.value)} aria-label="MDX 源码" />{error && <p className="mt-3 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>}</Card>
          <Card className="min-h-[36rem] overflow-hidden p-4"><div className="mb-3"><h2 className="text-sm font-semibold">MDX 组件预览</h2><p className="mt-1 text-xs text-muted-foreground">使用受控 React 与 DIL 运行时渲染</p></div><section className="min-h-[30rem] rounded-lg border bg-background p-5">{MdxComponent ? <MdxComponent /> : <p className="text-sm text-muted-foreground">等待 MDX 编译</p>}</section></Card>
        </div>
        <Card className="p-5"><div className="mb-3"><h2 className="text-sm font-semibold">规范化文档预览</h2><p className="mt-1 text-xs text-muted-foreground">所有导出格式共享同一份 ConversationDocument</p></div><ConversationView document={document} /></Card>
      </div>
    </main>
  </InteractiveDilContext.Provider>;
}
