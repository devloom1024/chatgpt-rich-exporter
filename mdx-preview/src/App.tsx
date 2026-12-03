import { useEffect, useMemo, useRef, useState } from "react";
import type { ComponentType } from "react";
import type { InteractiveData } from "../../plugin/src/core/contracts";
import { DIL_RUNTIME_CSS } from "../../plugin/src/core/dil-runtime";
import { ConversationView } from "./components/ConversationView";
import { AssetUrlContext, InteractiveDilContext } from "./components/MdxComponents";
import { Button, FileInput, Textarea } from "./components/ui";
import { loadPreviewFile } from "./loaders/bundle";
import { compileMdx } from "./loaders/mdx";
import { emptyDocument, type PreviewDocument } from "./types";

type ViewMode = "preview" | "split" | "source" | "document";

const sampleMdx = `# MDX 预览已就绪

点击右上角 **导入文件** 或直接拖入导出的 **.zip / .mdx / .json** 文件即可预览。

| 格式 | 说明 |
| --- | --- |
| MDX 资源包（.zip） | 原生 Markdown + 本地原图 + 外置 SVG + 局部微组件 |
| conversation.mdx | 实时编辑并预览 Markdown 与组件 |
| conversation-data.json | 查看规范化对话文档结构 |`;

export function App() {
  const [document, setDocument] = useState<PreviewDocument>(emptyDocument);
  const [interactiveMap, setInteractiveMap] = useState<Record<string, InteractiveData>>({});
  const [assetUrlMap, setAssetUrlMap] = useState<Record<string, string>>({});
  const [source, setSource] = useState(sampleMdx);
  const [mdxComponent, setMdxComponent] = useState<ComponentType | null>(null);
  const [viewMode, setViewMode] = useState<ViewMode>("split");
  const [error, setError] = useState("");
  const [dragging, setDragging] = useState(false);
  const [copied, setCopied] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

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
  const lineCount = useMemo(() => source.split("\n").length, [source]);
  const MdxComponent = mdxComponent;

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      const loaded = await loadPreviewFile(file);
      if (loaded.document) setDocument(loaded.document);
      if (loaded.interactiveMap) setInteractiveMap(loaded.interactiveMap);
      setAssetUrlMap(loaded.assetUrlMap || {});
      if (loaded.mdx) {
        setSource(loaded.mdx);
      } else if (loaded.document) {
        setViewMode("document");
      }
      setError("");
    } catch {
      setError("预览文件加载失败，请确认文件为导出的 .zip / .mdx / .json");
    }
  };

  const onFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    await handleFile(file);
    event.target.value = "";
  };

  const copySource = async () => {
    try {
      await navigator.clipboard.writeText(source);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard API may be unavailable in insecure contexts.
    }
  };

  const resetSample = () => {
    setDocument(emptyDocument());
    setInteractiveMap({});
    setAssetUrlMap({});
    setSource(sampleMdx);
    setViewMode("split");
    setError("");
  };

  return (
    <AssetUrlContext.Provider value={assetUrlMap}>
    <InteractiveDilContext.Provider value={interactiveMap}>
      <style>{DIL_RUNTIME_CSS}</style>
      <div
        className="relative flex h-screen w-full flex-col overflow-hidden bg-background text-foreground"
        onDragOver={(event) => {
          event.preventDefault();
          if (!dragging) setDragging(true);
        }}
        onDragLeave={(event) => {
          if (event.currentTarget === event.target) setDragging(false);
        }}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          const file = event.dataTransfer.files?.[0];
          void handleFile(file);
        }}
      >
        {/* Fixed compact top bar */}
        <header className="flex h-13 w-full shrink-0 items-center justify-between gap-3 border-b border-border bg-muted px-4">
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            <h1 className="truncate text-sm font-semibold text-foreground">
              {document.title && document.title !== "未加载对话" ? document.title : "MDX 预览"}
            </h1>
            {document.metadata.messageCount > 0 && (
              <span className="hidden shrink-0 text-xs text-muted-foreground sm:inline">
                {document.metadata.messageCount} 条消息 · {assetCount} 个资源
              </span>
            )}
          </div>

          {/* View mode segmented switcher */}
          <nav className="flex shrink-0 items-center gap-0.5 rounded-full bg-background/70 p-0.5 border border-border" aria-label="视图模式">
            {([
              ["preview", "预览"],
              ["split", "分栏"],
              ["source", "源码"],
              ["document", "结构"]
            ] as const).map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                onClick={() => setViewMode(mode)}
                className={`cursor-pointer rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                  viewMode === mode
                    ? "bg-secondary text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {label}
              </button>
            ))}
          </nav>

          {/* Actions */}
          <div className="flex shrink-0 items-center gap-1.5">
            <FileInput
              ref={fileInputRef}
              aria-label="加载导出文件"
              accept=".json,.mdx,.zip,application/json,application/zip,text/mdx"
              onChange={onFileChange}
            />
            <Button variant="default" onClick={() => fileInputRef.current?.click()}>
              导入文件
            </Button>
            <Button variant="outline" className="hidden md:inline-flex" onClick={copySource}>
              {copied ? "已复制" : "复制源码"}
            </Button>
            <Button variant="ghost" className="hidden sm:inline-flex" onClick={resetSample}>
              示例
            </Button>
          </div>
        </header>

        {/* Main independent scrollable workspace */}
        <main className="flex min-h-0 flex-1 overflow-hidden">
          {/* Source editor pane */}
          {(viewMode === "split" || viewMode === "source") && (
            <section
              aria-label="MDX 源码"
              className={`flex min-h-0 flex-col bg-muted/40 ${
                viewMode === "split" ? "w-1/2 border-r border-border" : "w-full"
              }`}
            >
              <div className="flex shrink-0 items-center justify-between border-b border-border px-4 py-1.5 text-[11px] text-muted-foreground">
                <span>conversation.mdx</span>
                <span>{lineCount} 行 · {source.length.toLocaleString()} 字符</span>
              </div>
              <div className="min-h-0 flex-1 overflow-hidden">
                <Textarea
                  value={source}
                  onChange={(event) => setSource(event.target.value)}
                  aria-label="MDX 源码"
                  spellCheck={false}
                />
              </div>
              {error && (
                <div
                  role="alert"
                  className="shrink-0 border-t border-destructive/30 bg-destructive/10 px-4 py-2 text-xs text-destructive"
                >
                  {error}
                </div>
              )}
            </section>
          )}

          {/* Rendered MDX reading pane */}
          {(viewMode === "split" || viewMode === "preview") && (
            <section
              aria-label="MDX 渲染预览"
              className={`flex min-h-0 flex-col bg-background ${
                viewMode === "split" ? "w-1/2" : "w-full"
              }`}
            >
              {viewMode === "split" && (
                <div className="flex shrink-0 items-center justify-between border-b border-border px-4 py-1.5 text-[11px] text-muted-foreground">
                  <span>实时渲染</span>
                  {error ? <span className="text-destructive">编译出错</span> : <span>已同步</span>}
                </div>
              )}
              <div className="min-h-0 flex-1 overflow-y-auto">
                <div className={`mx-auto w-full ${viewMode === "preview" ? "max-w-3xl px-6 py-8" : "max-w-3xl px-5 py-6"}`}>
                  {error && viewMode === "preview" && (
                    <div
                      role="alert"
                      className="mb-4 rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-2.5 text-xs text-destructive"
                    >
                      {error}
                    </div>
                  )}
                  {MdxComponent ? <div className="mdx-prose"><MdxComponent /></div> : (
                    <p className="py-12 text-center text-sm text-muted-foreground">等待 MDX 编译…</p>
                  )}
                </div>
              </div>
            </section>
          )}

          {/* Normalized ConversationDocument view (on-demand tab, no longer duplicated below preview) */}
          {viewMode === "document" && (
            <section aria-label="文档结构" className="min-h-0 flex-1 overflow-y-auto bg-background">
              <div className="mx-auto w-full max-w-3xl px-6 py-8">
                {document.messages.length > 0 ? (
                  <ConversationView document={document} />
                ) : (
                  <div className="py-20 text-center text-sm text-muted-foreground">
                    当前未加载 `conversation-data.json`，请导入 MDX 资源包或 JSON 文件查看结构化数据。
                  </div>
                )}
              </div>
            </section>
          )}
        </main>

        {/* Full-screen drag & drop overlay */}
        {dragging && (
          <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-background/85 backdrop-blur-sm">
            <div className="rounded-2xl border-2 border-dashed border-input bg-card px-10 py-8 text-center">
              <p className="text-base font-semibold text-foreground">释放文件以导入预览</p>
              <p className="mt-1 text-xs text-muted-foreground">支持 .zip 资源包、.mdx 文件或 conversation-data.json</p>
            </div>
          </div>
        )}
      </div>
    </InteractiveDilContext.Provider>
    </AssetUrlContext.Provider>
  );
}
