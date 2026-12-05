import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ComponentType } from "react";
import {
  DEFAULT_EXPORT_SETTINGS,
  type Block,
  type ExportFormat,
  type ExportSettings,
  type InteractiveData,
  type PerMessageNaming,
  type WorkspaceDocument,
  type WorkspaceItem
} from "@core/contracts";
import { DIL_RUNTIME_CSS } from "@core/dil-runtime";
import { KATEX_INLINE_CSS } from "@core/generated-katex-css";
import { countExcludedSegments } from "@core/segments";
import {
  addChapterToWorkspace,
  addCustomNoteToChapter,
  addMessageFromSourceToChapter,
  countWorkspaceStats,
  createEmptyWorkspace,
  deleteChapterFromWorkspace,
  getWorkspaceExclusions,
  materializeWorkspaceDocument,
  mergeWorkspaceDocuments,
  moveItemInWorkspace,
  removeItemFromWorkspace,
  renameChapterInWorkspace,
  reorderChaptersInWorkspace,
  toggleItemIncludedInWorkspace,
  updateWorkspaceItem
} from "@core/workspace";
import { ConversationPreview, EXPORT_PAGE_CSS } from "@runtime/ConversationPreview";
import { ItemEditorPanel } from "./components/ItemEditorPanel";
import { AssetUrlContext, InteractiveDilContext } from "./components/MdxComponents";
import { OutlineSidebar } from "./components/OutlineSidebar";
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
import {
  deleteWorkspaceFromDb,
  getLastActiveWorkspaceId,
  listSavedWorkspaces,
  loadWorkspaceFromDb,
  saveWorkspaceToDb,
  setLastActiveWorkspaceId,
  type SavedWorkspaceSummary
} from "./storage/workspace-db";

type ViewMode = "studio" | "split" | "source";

const sampleMdx = `# ChatGPT Export Studio 已就绪

点击右上角 **导入文件** 或直接将导出的文件拖入窗口即可开始整理多会话教程：

| 支持的文件 | 说明 |
| --- | --- |
| **原始数据包（\`*-source.zip\`）** | 无损保存完整会话、交互组件与高清原图，支持多次拖入**合并多个会话** |
| **MDX / HTML 资源包（\`.zip\`）** | 兼容导入历史导出包，可直接合并并重新导出为其他格式 |
| **JSON / MDX（\`.json\` / \`.mdx\`）** | 导入结构化会话数据或直接实时编辑 MDX 源码 |`;

function findWorkspaceItem(workspace: WorkspaceDocument, itemId: string | null): WorkspaceItem | undefined {
  if (!itemId) return undefined;
  for (const ch of workspace.chapters) {
    const found = ch.items.find((item) => item.id === itemId);
    if (found) return found;
  }
  return undefined;
}

export function App() {
  const [workspace, setWorkspace] = useState<WorkspaceDocument>(() => createEmptyWorkspace("未命名教程工程"));
  const [dbInitialized, setDbInitialized] = useState(false);
  const [savedProjects, setSavedProjects] = useState<SavedWorkspaceSummary[]>([]);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved">("idle");
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [editingItemId, setEditingItemId] = useState<string | null>(null);

  const [standaloneMdxMode, setStandaloneMdxMode] = useState(false);
  const [interactiveMap, setInteractiveMap] = useState<Record<string, InteractiveData>>({});
  const [assetUrlMap, setAssetUrlMap] = useState<Record<string, string>>({});
  const [source, setSource] = useState(sampleMdx);
  const [mdxComponent, setMdxComponent] = useState<ComponentType | null>(null);
  const [viewMode, setViewMode] = useState<ViewMode>("studio");
  const [exportFormat, setExportFormat] = useState<ExportFormat>("html-package");
  const [exportSettings, setExportSettings] = useState<ExportSettings>({ ...DEFAULT_EXPORT_SETTINGS });
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [error, setError] = useState("");
  const [statusMessage, setStatusMessage] = useState("");
  const [dragging, setDragging] = useState(false);
  const [copied, setCopied] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const previewScrollRef = useRef<HTMLDivElement | null>(null);

  const stats = useMemo(() => countWorkspaceStats(workspace), [workspace]);
  const hasWorkspaceContent = stats.conversations > 0 || stats.totalItems > 0;

  const editingItem = useMemo(
    () => findWorkspaceItem(workspace, editingItemId),
    [workspace, editingItemId]
  );

  // Load saved projects from IndexedDB on initial mount
  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const list = await listSavedWorkspaces();
        if (!active) return;
        setSavedProjects(list);
        const lastId = getLastActiveWorkspaceId();
        const targetId = (lastId && list.some((p) => p.id === lastId) ? lastId : list[0]?.id) || null;
        if (targetId) {
          const loaded = await loadWorkspaceFromDb(targetId);
          if (active && loaded) {
            setWorkspace(loaded);
            if (loaded.exportSettings) setExportSettings(loaded.exportSettings);
            setSaveState("saved");
          }
        }
      } catch {
        // IndexedDB may be disabled in restricted browsing contexts.
      } finally {
        if (active) setDbInitialized(true);
      }
    })();
    return () => { active = false; };
  }, []);

  // Debounced auto-save to IndexedDB whenever workspace changes
  useEffect(() => {
    if (!dbInitialized) return;
    if (!hasWorkspaceContent && !savedProjects.some((p) => p.id === workspace.id)) return;
    setSaveState("saving");
    const timer = setTimeout(() => {
      const toSave: WorkspaceDocument = {
        ...workspace,
        exportSettings
      };
      void saveWorkspaceToDb(toSave)
        .then(() => {
          setLastActiveWorkspaceId(toSave.id);
          return listSavedWorkspaces();
        })
        .then((list) => {
          setSavedProjects(list);
          setSaveState("saved");
        })
        .catch(() => {
          setSaveState("idle");
        });
    }, 350);
    return () => clearTimeout(timer);
  }, [workspace, exportSettings, dbInitialized, hasWorkspaceContent]);

  const workspaceAssetUrlMap = useMemo(
    () => buildAssetUrlMapFromAssets(workspace.assets),
    [workspace.assets]
  );

  const previewDocument = useMemo(() => {
    if (!hasWorkspaceContent) return null;
    const materialized = materializeWorkspaceDocument(workspace, { applyExclusions: false });
    return hydrateDocumentWithAssetUrls(materialized, workspaceAssetUrlMap);
  }, [workspace, hasWorkspaceContent, workspaceAssetUrlMap]);

  const workspaceExclusions = useMemo(() => getWorkspaceExclusions(workspace), [workspace]);
  const totalExcludedCount = useMemo(
    () => countExcludedSegments(workspaceExclusions),
    [workspaceExclusions]
  );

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
        setViewMode("studio");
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
  }, [workspace, flashStatus]);

  const handleSelectProject = useCallback(async (id: string) => {
    const loaded = await loadWorkspaceFromDb(id);
    if (!loaded) return;
    setStandaloneMdxMode(false);
    setWorkspace(loaded);
    setSelectedItemId(null);
    setEditingItemId(null);
    setLastActiveWorkspaceId(loaded.id);
    if (loaded.exportSettings) setExportSettings(loaded.exportSettings);
    flashStatus(`已切换工程：${loaded.title}`);
  }, [flashStatus]);

  const handleCreateProject = useCallback(() => {
    const fresh = createEmptyWorkspace("未命名教程工程");
    setStandaloneMdxMode(false);
    setWorkspace(fresh);
    setSelectedItemId(null);
    setEditingItemId(null);
    setSaveState("idle");
    setLastActiveWorkspaceId(null);
    flashStatus("已新建空白工程，可拖入多个会话源包开始整理");
  }, [flashStatus]);

  const handleDeleteProject = useCallback(async (id: string) => {
    await deleteWorkspaceFromDb(id);
    const list = await listSavedWorkspaces();
    setSavedProjects(list);
    if (list.length > 0) {
      const next = await loadWorkspaceFromDb(list[0]!.id);
      if (next) {
        setWorkspace(next);
        setLastActiveWorkspaceId(next.id);
        setSelectedItemId(null);
        setEditingItemId(null);
        flashStatus("已删除工程并切换到最近工程");
        return;
      }
    }
    handleCreateProject();
  }, [handleCreateProject, flashStatus]);

  const scrollToItem = useCallback((itemId: string) => {
    setSelectedItemId(itemId);
    setViewMode("studio");
    setTimeout(() => {
      const container = previewScrollRef.current;
      if (!container) return;
      const escaped = typeof CSS !== "undefined" && typeof CSS.escape === "function"
        ? CSS.escape(itemId)
        : itemId.replace(/["\\]/g, "\\$&");
      const target = container.querySelector(`[data-message-id="${escaped}"]`);
      if (target && "scrollIntoView" in target) {
        target.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    }, 30);
  }, []);

  const onToggleSegment = useCallback((itemId: string, segmentIndex: number) => {
    setWorkspace((prev) => updateWorkspaceItem(prev, itemId, (item) => {
      if (item.kind !== "message") return item;
      const current = item.excludedSegments || [];
      const next = current.includes(segmentIndex)
        ? current.filter((idx) => idx !== segmentIndex)
        : [...current, segmentIndex].sort((a, b) => a - b);
      return { ...item, excludedSegments: next.length ? next : undefined };
    }));
  }, []);

  const onResetMessageExclusions = useCallback((itemId: string) => {
    setWorkspace((prev) => updateWorkspaceItem(prev, itemId, (item) =>
      item.kind === "message" ? { ...item, excludedSegments: undefined } : item
    ));
  }, []);

  const onResetAllExclusions = useCallback(() => {
    setWorkspace((prev) => ({
      ...prev,
      updatedAt: new Date().toISOString(),
      chapters: prev.chapters.map((ch) => ({
        ...ch,
        items: ch.items.map((item) =>
          item.kind === "message" ? { ...item, excludedSegments: undefined } : item
        )
      }))
    }));
  }, []);

  const handleSaveItemTitle = useCallback((itemId: string, title: string | undefined) => {
    setWorkspace((prev) => updateWorkspaceItem(prev, itemId, (item) =>
      item.kind === "message"
        ? { ...item, customTitle: title }
        : { ...item, title }
    ));
    flashStatus("已保存标题更改");
  }, [flashStatus]);

  const handleSaveCustomMarkdown = useCallback((itemId: string, title: string | undefined, markdown: string) => {
    setWorkspace((prev) => updateWorkspaceItem(prev, itemId, (item) =>
      item.kind === "custom-markdown"
        ? { ...item, title, markdown }
        : item
    ));
    flashStatus("已保存笔记内容");
  }, [flashStatus]);

  const handleSaveEditedBlocks = useCallback((itemId: string, blocks: Block[] | undefined) => {
    setWorkspace((prev) => updateWorkspaceItem(prev, itemId, (item) =>
      item.kind === "message"
        ? { ...item, editedBlocks: blocks }
        : item
    ));
    flashStatus(blocks ? "已保存正文更改" : "已恢复为原始消息内容");
  }, [flashStatus]);

  const handleAddCustomNote = useCallback((chapterId: string) => {
    setWorkspace((prev) => {
      const { workspace: next, item } = addCustomNoteToChapter(
        prev,
        chapterId,
        "章节导读",
        "## 章节导读\n\n在此补充本节背景说明或过渡内容。"
      );
      setSelectedItemId(item.id);
      setEditingItemId(item.id);
      setViewMode("studio");
      return next;
    });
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
    setEditingItemId(null);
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
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <Button
                variant="ghost"
                size="sm"
                className="h-7 px-2 text-xs"
                onClick={() => setSidebarOpen((open) => !open)}
                title={sidebarOpen ? "收起大纲侧边栏" : "展开大纲侧边栏"}
              >
                {sidebarOpen ? "◧" : "◨"}
              </Button>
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
              {hasWorkspaceContent && (
                <div className="hidden shrink-0 items-center gap-1.5 xl:flex">
                  <Badge>{stats.conversations} 会话</Badge>
                  <Badge>{stats.chapters} 章节</Badge>
                  <Badge>{stats.includedItems} 条</Badge>
                </div>
              )}
            </div>

            {/* View mode segmented switcher */}
            <nav className="flex shrink-0 items-center gap-0.5 rounded-full border border-border bg-background/80 p-0.5" aria-label="视图模式">
              {([
                ["studio", "编排与预览"],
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
                      variant={settingsOpen || exportSettings.splitMode === "per-message" ? "secondary" : "outline"}
                      onClick={() => setSettingsOpen((open) => !open)}
                      title="配置单文件/分文件与章节索引选项"
                    >
                      {exportSettings.splitMode === "per-message" ? "分文件" : "设置"}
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
            </div>
          </header>

          {/* Collapsible Export Settings Bar */}
          {settingsOpen && hasWorkspaceContent && exportFormat !== "source-package" && (
            <div className="flex shrink-0 flex-wrap items-center justify-end gap-4 border-b border-border bg-card px-4 py-2 text-xs">
              <label className="flex items-center gap-1.5">
                <span className="text-muted-foreground">组织方式</span>
                <Select
                  className="h-7 rounded-lg px-2 text-xs"
                  value={exportSettings.splitMode}
                  onChange={(e) => setExportSettings((prev) => ({
                    ...prev,
                    splitMode: e.target.value as ExportSettings["splitMode"]
                  }))}
                >
                  <option value="single">合并单文件</option>
                  <option value="per-message">每条独立文件（按章节分组目录）</option>
                </Select>
              </label>
              {exportSettings.splitMode === "per-message" && (
                <>
                  <label className="flex items-center gap-1.5">
                    <span className="text-muted-foreground">命名</span>
                    <Select
                      className="h-7 rounded-lg px-2 text-xs"
                      value={exportSettings.perMessageNaming}
                      onChange={(e) => setExportSettings((prev) => ({
                        ...prev,
                        perMessageNaming: e.target.value as PerMessageNaming
                      }))}
                    >
                      <option value="index-title">序号 + 标题</option>
                      <option value="index-role">序号 + 角色</option>
                      <option value="title-only">仅标题</option>
                    </Select>
                  </label>
                  <label className="flex cursor-pointer items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={exportSettings.includeIndex}
                      onChange={(e) => setExportSettings((prev) => ({ ...prev, includeIndex: e.target.checked }))}
                      className="accent-primary"
                    />
                    <span>生成目录索引页</span>
                  </label>
                </>
              )}
              <Button variant="ghost" size="sm" onClick={() => setSettingsOpen(false)}>完成</Button>
            </div>
          )}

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

          {/* Main body: Left Outline Sidebar + Right Workspace */}
          <main className="flex min-h-0 flex-1 overflow-hidden">
            {sidebarOpen && (
              <OutlineSidebar
                workspace={workspace}
                savedProjects={savedProjects}
                saveState={saveState}
                selectedItemId={selectedItemId}
                onSelectProject={(id) => { void handleSelectProject(id); }}
                onCreateProject={handleCreateProject}
                onDeleteProject={(id) => { void handleDeleteProject(id); }}
                onSelectItem={scrollToItem}
                onEditItem={(itemId) => {
                  setSelectedItemId(itemId);
                  setEditingItemId((cur) => (cur === itemId ? null : itemId));
                  setViewMode("studio");
                }}
                onToggleItem={(itemId) => setWorkspace((prev) => toggleItemIncludedInWorkspace(prev, itemId))}
                onRemoveItem={(itemId) => {
                  setWorkspace((prev) => removeItemFromWorkspace(prev, itemId));
                  if (editingItemId === itemId) setEditingItemId(null);
                  if (selectedItemId === itemId) setSelectedItemId(null);
                }}
                onMoveItem={(itemId, targetChapterId, targetIndex) =>
                  setWorkspace((prev) => moveItemInWorkspace(prev, itemId, targetChapterId, targetIndex))
                }
                onAddChapter={(title) => setWorkspace((prev) => addChapterToWorkspace(prev, title).workspace)}
                onRenameChapter={(chapterId, title) => setWorkspace((prev) => renameChapterInWorkspace(prev, chapterId, title))}
                onDeleteChapter={(chapterId) => setWorkspace((prev) => deleteChapterFromWorkspace(prev, chapterId, { preserveItems: true }))}
                onReorderChapter={(from, to) => setWorkspace((prev) => reorderChaptersInWorkspace(prev, from, to))}
                onAddCustomNote={handleAddCustomNote}
                onAddMessageFromSource={(convId, msgId, chapterId) => {
                  setWorkspace((prev) => {
                    const { workspace: next, itemId } = addMessageFromSourceToChapter(prev, convId, msgId, chapterId);
                    if (itemId) setSelectedItemId(itemId);
                    return next;
                  });
                  flashStatus("已从会话池添加到大纲");
                }}
                onRemoveConversationSource={removeConversationSource}
                onTriggerImport={() => fileInputRef.current?.click()}
              />
            )}

            {/* Studio Preview & Inline Editor View */}
            {viewMode === "studio" && (
              <section aria-label="编排与高保真预览" className="flex min-h-0 flex-1 flex-col overflow-hidden bg-background">
                {/* Preview utility bar */}
                {hasWorkspaceContent && (
                  <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border bg-card/50 px-4 py-1.5 text-xs">
                    <div className="flex items-center gap-2 text-muted-foreground">
                      <span>可视化预览 · 悬停内容块可点击剔除</span>
                      {totalExcludedCount > 0 && (
                        <span className="rounded-full bg-destructive/10 px-2 py-0.5 text-[10.5px] font-medium text-destructive">
                          已排除 {totalExcludedCount} 块
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5">
                      {(totalExcludedCount > 0 || exportSettings.hideExcludedBlocks) && (
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-6 px-2.5 text-[11px]"
                          onClick={() => setExportSettings((prev) => ({
                            ...prev,
                            hideExcludedBlocks: !prev.hideExcludedBlocks
                          }))}
                        >
                          {exportSettings.hideExcludedBlocks ? "显示已排除" : "隐藏已排除"}
                        </Button>
                      )}
                      {totalExcludedCount > 0 && (
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-6 px-2.5 text-[11px]"
                          onClick={onResetAllExclusions}
                        >
                          恢复全部裁剪
                        </Button>
                      )}
                    </div>
                  </div>
                )}

                {/* Collapsible Item Inline Editor */}
                {editingItem && (
                  <ItemEditorPanel
                    workspace={workspace}
                    item={editingItem}
                    onSaveTitle={handleSaveItemTitle}
                    onSaveCustomMarkdown={handleSaveCustomMarkdown}
                    onSaveEditedBlocks={handleSaveEditedBlocks}
                    onResetExclusions={onResetMessageExclusions}
                    onSwitchToMdx={() => setViewMode("split")}
                    onClose={() => setEditingItemId(null)}
                  />
                )}

                {/* Main preview scroll pane */}
                <div ref={previewScrollRef} className="min-h-0 flex-1 overflow-y-auto">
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
                      <p className="text-base font-semibold text-foreground">欢迎使用 ChatGPT Export Studio</p>
                      <p className="mt-2 text-xs leading-6 text-muted-foreground">
                        在浏览器插件中选择「原始数据包（Studio 编辑）」导出 `*-source.zip`，将多个会话的源包拖入此处即可按章节编排、拖拽排序、裁剪冗余段落、插入导语笔记，并一键导出离线 HTML / VS Code MDX / Obsidian Markdown。
                      </p>
                      <div className="mt-5 flex items-center gap-2">
                        <Button onClick={() => fileInputRef.current?.click()}>
                          导入 / 追加会话包
                        </Button>
                        <Button variant="outline" onClick={() => setViewMode("split")}>
                          查看 MDX 分栏示例
                        </Button>
                      </div>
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
