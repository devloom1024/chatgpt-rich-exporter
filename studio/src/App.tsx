import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ComponentType } from "react";
import {
  DEFAULT_EXPORT_SETTINGS,
  type ExportFormat,
  type ExportSettings,
  type InteractiveData,
  type WorkspaceDocument
} from "@core/contracts";
import { DIL_RUNTIME_CSS } from "@core/dil-runtime";
import { KATEX_INLINE_CSS } from "@core/generated-katex-css";
import {
  countWorkspaceStats,
  createEmptyWorkspace,
  getWorkspaceExclusions,
  materializeWorkspaceDocument,
  mergeWorkspaceDocuments
} from "@core/workspace";
import { ConversationPreview, EXPORT_PAGE_CSS } from "@runtime/ConversationPreview";
import { AssetUrlContext, InteractiveDilContext } from "./components/MdxComponents";
import { Badge, Button, FileInput, Input, Select, Textarea } from "./components/ui";
import {
  buildAssetUrlMapFromAssets,
  hydrateDocumentWithAssetUrls,
  loadPreviewFile
} from "./loaders/bundle";
import {
  buildMdxPreviewFromWorkspace,
  generateStudioExport,
  triggerStudioDownload
} from "./loaders/exporter";
import { compileMdx } from "./loaders/mdx";

type ViewMode = "preview" | "split" | "source" | "sources";

const sampleMdx = `# ChatGPT Export Studio 已就绪

点击右上角 **导入 / 追加** 或直接将导出的文件拖入窗口即可开始整理教程：

| 支持的文件 | 说明 |
| --- | --- |
| **原始数据包（\`*-source.zip\`）** | 无损保存完整会话、交互组件与高清原图，支持多次拖入**合并多个会话** |
| **MDX / HTML 资源包（\`.zip\`）** | 兼容导入历史导出包，可直接合并并重新导出为其他格式 |
| **JSON / MDX（\`.json\` / \`.mdx\`）** | 导入结构化会话数据或直接实时编辑 MDX 源码 |`;

export function App() {
  const [workspace, setWorkspace] = useState<WorkspaceDocument>(() => createEmptyWorkspace("未命名教程工程"));
  const [standaloneMdxMode, setStandaloneMdxMode] = useState(false);
  const [interactiveMap, setInteractiveMap] = useState<Record<string, InteractiveData>>({});
  const [assetUrlMap, setAssetUrlMap] = useState<Record<string, string>>({});
  const [source, setSource] = useState(sampleMdx);
  const [mdxComponent, setMdxComponent] = useState<ComponentType | null>(null);
  const [viewMode, setViewMode] = useState<ViewMode>("split");
  const [exportFormat, setExportFormat] = useState<ExportFormat>("html-package");
  const [exportSettings, setExportSettings] = useState<ExportSettings>({ ...DEFAULT_EXPORT_SETTINGS });
  const [error, setError] = useState("");
  const [statusMessage, setStatusMessage] = useState("");
  const [dragging, setDragging] = useState(false);
  const [copied, setCopied] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const replaceInputRef = useRef<HTMLInputElement | null>(null);

  const stats = useMemo(() => countWorkspaceStats(workspace), [workspace]);
  const hasWorkspaceContent = stats.conversations > 0 || stats.totalItems > 0;

  const workspaceAssetUrlMap = useMemo(
    () => buildAssetUrlMapFromAssets(workspace.assets),
    [workspace.assets]
  );

  // Materialized ConversationDocument (non-destructive exclusions kept separate so preview shows trim controls!)
  const previewDocument = useMemo(() => {
    if (!hasWorkspaceContent) return null;
    const materialized = materializeWorkspaceDocument(workspace, { applyExclusions: false });
    return hydrateDocumentWithAssetUrls(materialized, workspaceAssetUrlMap);
  }, [workspace, hasWorkspaceContent, workspaceAssetUrlMap]);

  const workspaceExclusions = useMemo(() => getWorkspaceExclusions(workspace), [workspace]);

  // Keep MDX source synchronized whenever workspace changes (unless in standalone .mdx edit mode)
  useEffect(() => {
    if (standaloneMdxMode) return;
    if (!hasWorkspaceContent) {
      setSource(sampleMdx);
      setInteractiveMap({});
      setAssetUrlMap({});
      return;
    }
    try {
      const built = buildMdxPreviewFromWorkspace(workspace);
      setSource(built.mdx);
      setInteractiveMap(built.interactiveMap);
      setAssetUrlMap(built.assetUrlMap);
    } catch {
      // Keep previous MDX preview if synthesis fails.
    }
  }, [workspace, hasWorkspaceContent, standaloneMdxMode]);

  useEffect(() => {
    if (viewMode !== "split" && viewMode !== "source") return;
    void compileMdx(source).then((component) => {
      setMdxComponent(() => component);
      setError("");
    }).catch((reason: unknown) => {
      setMdxComponent(null);
      setError(reason instanceof Error ? reason.message : "MDX 编译失败");
    });
  }, [source, viewMode]);

  const lineCount = useMemo(() => source.split("\n").length, [source]);
  const MdxComponent = mdxComponent;

  const flashStatus = useCallback((msg: string) => {
    setStatusMessage(msg);
    setTimeout(() => {
      setStatusMessage((cur) => (cur === msg ? "" : cur));
    }, 3500);
  }, []);

  const handleFiles = useCallback(async (fileList: FileList | File[], mode: "merge" | "replace" = "merge") => {
    const files = Array.from(fileList);
    if (!files.length) return;
    setError("");

    try {
      let nextWorkspace = mode === "replace" ? createEmptyWorkspace("未命名教程工程") : workspace;
      let loadedAnyWorkspace = false;
      let loadedCount = 0;

      for (const file of files) {
        const loaded = await loadPreviewFile(file);
        if (loaded.workspace) {
          nextWorkspace = mergeWorkspaceDocuments(nextWorkspace, loaded.workspace);
          loadedAnyWorkspace = true;
          loadedCount += 1;
        } else if (loaded.mdx) {
          setStandaloneMdxMode(true);
          setSource(loaded.mdx);
          setInteractiveMap(loaded.interactiveMap || {});
          setAssetUrlMap(loaded.assetUrlMap || {});
          setViewMode("split");
          flashStatus(`已加载 MDX 文件：${file.name}`);
          return;
        }
      }

      if (loadedAnyWorkspace) {
        setStandaloneMdxMode(false);
        setWorkspace(nextWorkspace);
        if (nextWorkspace.exportSettings) {
          setExportSettings(nextWorkspace.exportSettings);
        }
        setViewMode((current) => (current === "split" && !hasWorkspaceContent ? "preview" : current));
        const nextStats = countWorkspaceStats(nextWorkspace);
        flashStatus(
          mode === "replace"
            ? `已打开工程：${nextStats.conversations} 个会话 · ${nextStats.includedItems} 条消息`
            : `已合并 ${loadedCount} 个文件：当前共 ${nextStats.conversations} 个会话 · ${nextStats.includedItems} 条消息`
        );
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "文件加载失败，请确认文件为导出的 .zip / .json / .mdx");
    }
  }, [workspace, hasWorkspaceContent, flashStatus]);

  const onToggleSegment = useCallback((itemId: string, segmentIndex: number) => {
    setWorkspace((prev) => ({
      ...prev,
      updatedAt: new Date().toISOString(),
      chapters: prev.chapters.map((chapter) => ({
        ...chapter,
        items: chapter.items.map((item) => {
          if (item.kind !== "message" || item.id !== itemId) return item;
          const current = item.excludedSegments || [];
          const next = current.includes(segmentIndex)
            ? current.filter((idx) => idx !== segmentIndex)
            : [...current, segmentIndex].sort((a, b) => a - b);
          return {
            ...item,
            excludedSegments: next.length ? next : undefined
          };
        })
      }))
    }));
  }, []);

  const onResetMessageExclusions = useCallback((itemId: string) => {
    setWorkspace((prev) => ({
      ...prev,
      updatedAt: new Date().toISOString(),
      chapters: prev.chapters.map((chapter) => ({
        ...chapter,
        items: chapter.items.map((item) =>
          item.kind === "message" && item.id === itemId
            ? { ...item, excludedSegments: undefined }
            : item
        )
      }))
    }));
  }, []);

  const removeConversationSource = useCallback((conversationId: string) => {
    setWorkspace((prev) => {
      const { [conversationId]: _removed, ...restConvs } = prev.conversations;
      const chapters = prev.chapters
        .map((ch) => ({
          ...ch,
          items: ch.items.filter((item) => item.kind !== "message" || item.conversationId !== conversationId)
        }))
        .filter((ch) => ch.items.length > 0);
      return {
        ...prev,
        updatedAt: new Date().toISOString(),
        conversations: restConvs,
        chapters
      };
    });
  }, []);

  const handleExport = () => {
    if (!hasWorkspaceContent) return;
    setError("");
    try {
      const output = generateStudioExport(workspace, exportFormat, exportSettings);
      triggerStudioDownload(output);
      flashStatus(`已导出：${output.filename}`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "导出失败");
    }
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

  const resetWorkspace = () => {
    setStandaloneMdxMode(false);
    setWorkspace(createEmptyWorkspace("未命名教程工程"));
    setInteractiveMap({});
    setAssetUrlMap({});
    setSource(sampleMdx);
    setViewMode("split");
    setError("");
    setStatusMessage("");
  };

  return (
    <AssetUrlContext.Provider value={assetUrlMap}>
      <InteractiveDilContext.Provider value={interactiveMap}>
        <style>{`${KATEX_INLINE_CSS}\n${DIL_RUNTIME_CSS}\n${EXPORT_PAGE_CSS}`}</style>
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
            if (event.dataTransfer.files?.length) {
              void handleFiles(event.dataTransfer.files, "merge");
            }
          }}
        >
          {/* Fixed compact top bar */}
          <header className="flex min-h-13 w-full shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/70 px-4 py-2">
            <div className="flex min-w-0 flex-1 items-center gap-2.5">
              {hasWorkspaceContent ? (
                <Input
                  value={workspace.title}
                  onChange={(event) => setWorkspace((prev) => ({
                    ...prev,
                    title: event.target.value,
                    updatedAt: new Date().toISOString()
                  }))}
                  aria-label="工程标题"
                  className="max-w-xs border-transparent bg-transparent px-1.5 text-sm font-semibold hover:border-border focus:border-input focus:bg-background"
                />
              ) : (
                <h1 className="truncate text-sm font-semibold text-foreground">ChatGPT Export Studio</h1>
              )}
              {hasWorkspaceContent && (
                <div className="hidden shrink-0 items-center gap-1.5 sm:flex">
                  <Badge>{stats.conversations} 个会话</Badge>
                  <Badge>{stats.includedItems} 条消息</Badge>
                  {stats.assets > 0 && <Badge>{stats.assets} 个资源</Badge>}
                </div>
              )}
            </div>

            {/* View mode segmented switcher */}
            <nav className="flex shrink-0 items-center gap-0.5 rounded-full border border-border bg-background/80 p-0.5" aria-label="视图模式">
              {([
                ["preview", "预览与裁剪"],
                ["sources", "来源会话"],
                ["split", "MDX 分栏"],
                ["source", "MDX 源码"]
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

            {/* Import & Export actions */}
            <div className="flex shrink-0 items-center gap-1.5">
              <FileInput
                ref={fileInputRef}
                aria-label="导入或追加文件"
                multiple
                accept=".json,.mdx,.zip,application/json,application/zip,text/mdx"
                onChange={(event) => {
                  if (event.target.files?.length) void handleFiles(event.target.files, "merge");
                  event.target.value = "";
                }}
              />
              <FileInput
                ref={replaceInputRef}
                aria-label="新建并替换工程"
                multiple
                accept=".json,.mdx,.zip,application/json,application/zip,text/mdx"
                onChange={(event) => {
                  if (event.target.files?.length) void handleFiles(event.target.files, "replace");
                  event.target.value = "";
                }}
              />
              <Button variant="outline" onClick={() => fileInputRef.current?.click()}>
                {hasWorkspaceContent ? "+ 追加合并" : "导入文件"}
              </Button>
              {hasWorkspaceContent && (
                <>
                  <Select
                    aria-label="导出格式"
                    value={exportFormat}
                    onChange={(event) => setExportFormat(event.target.value as ExportFormat)}
                  >
                    <option value="source-package">原始数据包 (-source.zip)</option>
                    <option value="html-package">HTML 资源包</option>
                    <option value="mdx-package">MDX 资源包</option>
                    <option value="markdown-package">Markdown 资源包</option>
                    <option value="markdown">Markdown</option>
                  </Select>
                  {exportFormat !== "source-package" && (
                    <Button
                      variant={exportSettings.splitMode === "per-message" ? "secondary" : "outline"}
                      onClick={() => setExportSettings((prev) => ({
                        ...prev,
                        splitMode: prev.splitMode === "single" ? "per-message" : "single"
                      }))}
                      title="切换合并单文件或每条消息独立文件"
                    >
                      {exportSettings.splitMode === "per-message" ? "分文件" : "单文件"}
                    </Button>
                  )}
                  <Button variant="default" onClick={handleExport}>
                    导出
                  </Button>
                </>
              )}
              {(viewMode === "split" || viewMode === "source") && (
                <Button variant="ghost" className="hidden lg:inline-flex" onClick={copySource}>
                  {copied ? "已复制" : "复制 MDX"}
                </Button>
              )}
              {hasWorkspaceContent && (
                <Button variant="ghost" onClick={resetWorkspace} title="清空当前工程">
                  重置
                </Button>
              )}
            </div>
          </header>

          {/* Status & Error Banners */}
          {(statusMessage || error) && (
            <div className={`shrink-0 border-b px-4 py-1.5 text-xs ${
              error
                ? "border-destructive/30 bg-destructive/10 text-destructive"
                : "border-border bg-secondary/50 text-foreground"
            }`} role={error ? "alert" : "status"}>
              {error || statusMessage}
            </div>
          )}

          {/* Main workspace */}
          <main className="flex min-h-0 flex-1 overflow-hidden">
            {/* High-fidelity ConversationPreview with interactive block trimming */}
            {viewMode === "preview" && (
              <section aria-label="高保真预览" className="min-h-0 flex-1 overflow-y-auto bg-background">
                {previewDocument && previewDocument.messages.length > 0 ? (
                  <ConversationPreview
                    doc={previewDocument}
                    trimConfig={{
                      enabled: true,
                      hideExcluded: exportSettings.hideExcludedBlocks,
                      exclusions: workspaceExclusions,
                      onToggleSegment,
                      onResetMessage: onResetMessageExclusions
                    }}
                  />
                ) : (
                  <div className="mx-auto flex max-w-xl flex-col items-center justify-center px-6 py-24 text-center">
                    <p className="text-base font-semibold text-foreground">拖入一个或多个原始数据包开始编辑</p>
                    <p className="mt-2 text-xs leading-6 text-muted-foreground">
                      在插件中选择「原始数据包（Studio 编辑）」导出 `*-source.zip`，支持一次或多次拖入多个会话包自动合并整理。
                    </p>
                    <Button className="mt-5" onClick={() => fileInputRef.current?.click()}>
                      选择文件导入
                    </Button>
                  </div>
                )}
              </section>
            )}

            {/* Source Conversations Management */}
            {viewMode === "sources" && (
              <section aria-label="来源会话" className="min-h-0 flex-1 overflow-y-auto bg-background">
                <div className="mx-auto w-full max-w-4xl space-y-5 px-6 py-8">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <h2 className="text-base font-semibold text-foreground">已合并的来源会话</h2>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        当前工程包含 {stats.conversations} 个会话、{stats.chapters} 个章节、{stats.includedItems} 条待导出消息。
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <Button variant="outline" onClick={() => fileInputRef.current?.click()}>
                        + 追加更多会话包
                      </Button>
                      <Button variant="ghost" onClick={() => replaceInputRef.current?.click()}>
                        打开新工程
                      </Button>
                    </div>
                  </div>

                  {Object.keys(workspace.conversations).length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-border py-16 text-center text-xs text-muted-foreground">
                      暂无来源会话，请点击「+ 追加更多会话包」或直接拖入 `*-source.zip` / `*-mdx.zip` / `*-html.zip`。
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {Object.values(workspace.conversations).map((conv) => {
                        const usedCount = workspace.chapters.reduce(
                          (acc, ch) => acc + ch.items.filter((i) => i.kind === "message" && i.conversationId === conv.id && i.included !== false).length,
                          0
                        );
                        return (
                          <div
                            key={conv.id}
                            className="flex items-start justify-between gap-4 rounded-2xl border border-border bg-card p-4"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2">
                                <h3 className="truncate text-sm font-semibold text-foreground">{conv.title || conv.id}</h3>
                                <Badge>已纳入 {usedCount} / {conv.messages.length} 条</Badge>
                              </div>
                              {conv.sourceUrl && (
                                <a
                                  href={conv.sourceUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="mt-1 block truncate text-xs text-muted-foreground hover:underline"
                                >
                                  {conv.sourceUrl}
                                </a>
                              )}
                              <div className="mt-1.5 text-[11px] text-muted-foreground">
                                ID: {conv.id} {conv.metadata?.capturedAt ? `· 采集于 ${new Date(conv.metadata.capturedAt).toLocaleString()}` : ""}
                              </div>
                            </div>
                            <Button
                              variant="destructive"
                              size="sm"
                              onClick={() => removeConversationSource(conv.id)}
                            >
                              移出工程
                            </Button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </section>
            )}

            {/* MDX Source editor pane */}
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
                    onChange={(event) => {
                      setStandaloneMdxMode(true);
                      setSource(event.target.value);
                    }}
                    aria-label="MDX 源码"
                    spellCheck={false}
                  />
                </div>
              </section>
            )}

            {/* Rendered MDX reading pane */}
            {viewMode === "split" && (
              <section aria-label="MDX 渲染预览" className="flex min-h-0 w-1/2 flex-col bg-background">
                <div className="flex shrink-0 items-center justify-between border-b border-border px-4 py-1.5 text-[11px] text-muted-foreground">
                  <span>MDX 实时渲染</span>
                  {error ? <span className="text-destructive">编译出错</span> : <span>已同步</span>}
                </div>
                <div className="min-h-0 flex-1 overflow-y-auto">
                  <div className="mx-auto w-full max-w-3xl px-5 py-6">
                    {MdxComponent ? <div className="mdx-prose"><MdxComponent /></div> : (
                      <p className="py-12 text-center text-sm text-muted-foreground">等待 MDX 编译…</p>
                    )}
                  </div>
                </div>
              </section>
            )}
          </main>

          {/* Full-screen drag & drop overlay */}
          {dragging && (
            <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-background/85 backdrop-blur-sm">
              <div className="rounded-2xl border-2 border-dashed border-input bg-card px-10 py-8 text-center">
                <p className="text-base font-semibold text-foreground">
                  {hasWorkspaceContent ? "释放文件以追加合并到当前工程" : "释放文件以导入 ChatGPT Export Studio"}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  支持多选拖入 `*-source.zip`、`*-mdx.zip`、`*-html.zip`、`.json` 或 `.mdx`
                </p>
              </div>
            </div>
          )}
        </div>
      </InteractiveDilContext.Provider>
    </AssetUrlContext.Provider>
  );
}
