import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import {
  Archive,
  ArrowLeft,
  ExternalLink,
  Library,
  MoreHorizontal,
  Plus,
  Search,
  Trash2
} from "lucide-react";
import type { SourceConversation, StudioProject } from "@core/contracts";
import { extractMessageTitle } from "@core/bundle";
import { ContentDocumentView } from "@refolio/core/content";
import { messageToContentBlocks } from "@refolio/core/conversation-preview";
import { hydrateContentBlocksWithAssets } from "../loaders/importer";
import { Badge } from "@refolio/ui/components/badge";
import { Button } from "@refolio/ui/components/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@refolio/ui/components/dropdown-menu";
import { Input } from "@refolio/ui/components/input";
import { ToggleGroup, ToggleGroupItem } from "@refolio/ui/components/toggle-group";
import { Tooltip, TooltipContent, TooltipTrigger } from "@refolio/ui/components/tooltip";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { ImportStatusCard } from "../components/ImportStatusCard";
import { StudioPaneDivider } from "../components/StudioPaneDivider";
import { clampPaneWidth, SOURCE_PANE, usePaneContainerWidth, usePaneWidthPreference } from "../lib/pane-width";
import { cn } from "../lib/utils";
import type { ImportProgress, ImportReport } from "../state/useStudioStore";

type SourcesViewProps = {
  macDesktop: boolean;
  sources: SourceConversation[];
  projects: StudioProject[];
  activeProject: StudioProject | null;
  activePageId: string | null;
  selectedSourceId?: string;
  assetUrlMap: Record<string, string>;
  importProgress: ImportProgress | null;
  importReport: ImportReport | null;
  onSelectSource: (sourceId: string) => void;
  onTriggerImport: () => void;
  onRetryImport: () => void;
  onDismissImportReport: () => void;
  onExportSourcesPack: () => void;
  onCreateProjectFromSource: (source: SourceConversation) => void;
  onAppendSourceToActiveProject: (source: SourceConversation) => void;
  onDeleteSource: (sourceId: string) => void;
  onOpenProject: (projectId: string) => void;
  onAddMessageToActivePage: (source: SourceConversation, messageId: string) => void;
  onAddMessageAsNewPage: (source: SourceConversation, messageId: string) => void;
};

type SourceFilter = "all" | "unused" | "picked";
type MessageFilter = "all" | "assistant" | "picked";
const SOURCE_READER_MIN_WIDTH = 360;

export function SourcesView({
  macDesktop,
  sources,
  projects,
  activeProject,
  activePageId,
  selectedSourceId,
  assetUrlMap,
  importProgress,
  importReport,
  onSelectSource,
  onTriggerImport,
  onRetryImport,
  onDismissImportReport,
  onExportSourcesPack,
  onCreateProjectFromSource,
  onAppendSourceToActiveProject,
  onDeleteSource,
  onOpenProject,
  onAddMessageToActivePage,
  onAddMessageAsNewPage
}: SourcesViewProps) {
  const [search, setSearch] = useState("");
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>("all");
  const [messageFilter, setMessageFilter] = useState<MessageFilter>("all");
  const [pendingDelete, setPendingDelete] = useState<{ source: SourceConversation; refCount: number } | null>(null);
  const [showListOnNarrow, setShowListOnNarrow] = useState(!selectedSourceId);
  const searchRef = useRef<HTMLInputElement>(null);
  const sourceListId = useId();
  const { ref: workspaceRef, width: workspaceWidth } = usePaneContainerWidth();
  const listPreference = usePaneWidthPreference(SOURCE_PANE);
  const listMax = clampPaneWidth(workspaceWidth - SOURCE_READER_MIN_WIDTH, SOURCE_PANE.min, SOURCE_PANE.max);
  const defaultListWidth = clampPaneWidth(workspaceWidth * 0.34, 256, 288);
  const listWidth = clampPaneWidth(listPreference.preview ?? listPreference.preferred ?? defaultListWidth, SOURCE_PANE.min, listMax);
  const backRef = useRef<HTMLButtonElement>(null);
  const readerRef = useRef<HTMLElement>(null);
  const previousShowListOnNarrow = useRef(showListOnNarrow);

  const referencingProjectsBySource = useMemo(() => {
    const map = new Map<string, StudioProject[]>();
    for (const proj of projects) {
      const seen = new Set<string>();
      for (const sec of proj.sections) {
        for (const p of sec.pages) {
          for (const blk of p.blocks) {
            if (blk.origin?.conversationId) seen.add(blk.origin.conversationId);
          }
        }
      }
      for (const srcId of seen) {
        const list = map.get(srcId) || [];
        list.push(proj);
        map.set(srcId, list);
      }
    }
    return map;
  }, [projects]);

  const citedMessagesInActiveProject = useMemo(() => {
    const set = new Set<string>();
    if (!activeProject) return set;
    for (const sec of activeProject.sections) {
      for (const p of sec.pages) {
        for (const b of p.blocks) {
          if (b.origin) set.add(`${b.origin.conversationId}::${b.origin.messageId}`);
        }
      }
    }
    return set;
  }, [activeProject]);

  const filteredSources = useMemo(() => {
    const q = search.trim().toLowerCase();
    return sources.filter((s) => {
      const refCount = referencingProjectsBySource.get(s.id)?.length || 0;
      if (sourceFilter === "unused" && refCount > 0) return false;
      if (sourceFilter === "picked" && !(s.selectedMessageIds && s.selectedMessageIds.length > 0)) return false;
      if (!q) return true;
      return (
        (s.document.title || "").toLowerCase().includes(q) ||
        s.document.messages.some((m) => extractMessageTitle(m).toLowerCase().includes(q))
      );
    });
  }, [sources, search, sourceFilter, referencingProjectsBySource]);

  const activeSource = useMemo(() => {
    if (selectedSourceId) {
      const exact = sources.find((s) => s.id === selectedSourceId);
      if (exact) return exact;
    }
    return filteredSources[0] || sources[0] || null;
  }, [selectedSourceId, filteredSources, sources]);

  const activeRefProjects = activeSource ? (referencingProjectsBySource.get(activeSource.id) || []) : [];
  const activeSelectedSet = useMemo(
    () => (activeSource?.selectedMessageIds?.length ? new Set(activeSource.selectedMessageIds) : null),
    [activeSource]
  );
  const currentMessageFilter = messageFilter === "picked" && !activeSelectedSet ? "all" : messageFilter;
  const activeSourceId = activeSource?.id;
  const lastReadSourceId = useRef(activeSourceId);
  const lastSelectedSourceId = useRef(selectedSourceId);

  useEffect(() => {
    if (importProgress && !selectedSourceId && lastReadSourceId.current) {
      // Pin the implicit selection before newly imported sources can reorder the list.
      lastSelectedSourceId.current = lastReadSourceId.current;
      onSelectSource(lastReadSourceId.current);
      return;
    }
    if (!importProgress) lastReadSourceId.current = activeSourceId;
    if (selectedSourceId !== lastSelectedSourceId.current) {
      lastSelectedSourceId.current = selectedSourceId;
      if (selectedSourceId) setShowListOnNarrow(false);
    }
  }, [activeSourceId, importProgress, onSelectSource, selectedSourceId]);

  useEffect(() => {
    if (readerRef.current) readerRef.current.scrollTop = 0;
  }, [activeSourceId]);

  useLayoutEffect(() => {
    if (previousShowListOnNarrow.current === showListOnNarrow) return;
    previousShowListOnNarrow.current = showListOnNarrow;
    const target = showListOnNarrow ? searchRef.current : backRef.current;
    if (target?.offsetWidth) target.focus({ preventScroll: true });
  }, [showListOnNarrow]);

  const displayedMessages = useMemo(() => {
    if (!activeSource) return [];
    return activeSource.document.messages.filter((msg) => {
      if (currentMessageFilter === "assistant" && msg.role !== "assistant") return false;
      if (currentMessageFilter === "picked" && !activeSelectedSet?.has(msg.id)) return false;
      return true;
    });
  }, [activeSource, currentMessageFilter, activeSelectedSet]);

  function selectSource(sourceId: string) {
    onSelectSource(sourceId);
    setShowListOnNarrow(false);
  }

  const libraryActions = (
    <div className="flex shrink-0 items-center gap-1">
      {sources.length > 0 && (
        <Tooltip>
          <TooltipTrigger render={<Button variant="ghost" size="icon" onClick={onExportSourcesPack} aria-label="备份全库" />}>
            <Archive aria-hidden="true" />
          </TooltipTrigger>
          <TooltipContent side="bottom">备份全库</TooltipContent>
        </Tooltip>
      )}
      <Button onClick={onTriggerImport} disabled={Boolean(importProgress)}>
        {importProgress ? "导入中…" : "导入"}
      </Button>
    </div>
  );

  const importStatus = (importProgress || importReport) && (
    <ImportStatusCard
      progress={importProgress}
      report={importReport}
      onRetry={onRetryImport}
      onDismiss={onDismissImportReport}
    />
  );

  return (
    <div ref={workspaceRef} className="studio-sources flex min-h-0 flex-1 flex-col overflow-hidden bg-background">
      {sources.length === 0 ? (
        <div className="studio-scroll-region min-h-0 flex-1 overflow-y-auto px-4 py-6 sm:px-7">
          <div className="mx-auto flex max-w-(--studio-page-width) flex-col gap-6">
            <header className={cn("wails-drag-bar flex flex-wrap items-center justify-between gap-3", macDesktop && "ps-5")}>
              <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">素材库</h1>
              {libraryActions}
            </header>
            {importStatus || <section className="flex flex-col items-center gap-3 rounded-xl border border-(--studio-chrome-border) px-4 py-12 text-center">
              <Library className="size-7 text-muted-foreground" strokeWidth={1.5} aria-hidden="true" />
              <h2 className="text-lg font-semibold tracking-tight">还没有素材</h2>
              <p className="text-sm leading-relaxed text-muted-foreground">
                从 Chrome 扩展推送会话，或将导出的会话包拖入窗口。
              </p>
            </section>}
          </div>
        </div>
      ) : (
        <div
          className="studio-source-body flex min-h-0 flex-1 overflow-hidden"
          data-pane={showListOnNarrow || !activeSource ? "list" : "reader"}
        >
          <aside
            id={sourceListId}
            aria-label="素材会话列表"
            className="studio-source-list relative flex h-full shrink-0 flex-col border-e border-(--studio-chrome-border) bg-sidebar/50"
            style={workspaceWidth ? { "--studio-source-list-width": `${listWidth}px` } as CSSProperties : undefined}
          >
            <header className={cn(
              "wails-drag-bar studio-scroll-header flex min-h-8 shrink-0 flex-wrap items-center justify-between gap-2 px-2 pt-6 pb-4",
              macDesktop && "ps-9"
            )}>
              <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">素材库</h1>
              {libraryActions}
            </header>
            <div className="studio-scroll-header flex flex-col gap-3 border-b border-(--studio-chrome-border) px-2 pb-3">
              {importStatus}
              <search className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                <Input
                  ref={searchRef}
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="搜索会话或消息"
                  aria-label="搜索素材会话"
                  className="w-full bg-background pl-9"
                />
              </search>
              <ToggleGroup
                size="sm"
                spacing={0}
                variant="outline"
                value={[sourceFilter]}
                aria-label="筛选素材"
                className="w-full"
                onValueChange={([value]) => {
                  if (value === "all" || value === "unused" || value === "picked") setSourceFilter(value);
                }}
              >
                <ToggleGroupItem className="flex-1" value="all">全部</ToggleGroupItem>
                <ToggleGroupItem className="flex-1" value="unused">未引用</ToggleGroupItem>
                <ToggleGroupItem className="flex-1" value="picked">含勾选</ToggleGroupItem>
              </ToggleGroup>
            </div>

            <div className="studio-scroll-region flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto p-2">
              {filteredSources.length === 0 ? (
                <p role="status" className="px-3 py-8 text-center text-sm text-muted-foreground">没有匹配的素材会话</p>
              ) : (
                filteredSources.map((src) => {
                  const isActive = activeSource?.id === src.id;
                  const refCount = referencingProjectsBySource.get(src.id)?.length || 0;
                  const pickedCount = src.selectedMessageIds?.length || 0;

                  return (
                    <button
                      key={src.id}
                      type="button"
                      aria-current={isActive ? "true" : undefined}
                      onClick={() => selectSource(src.id)}
                      className={`w-full shrink-0 cursor-pointer rounded-lg px-2.5 py-2.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-ring ${
                        isActive
                          ? "bg-accent text-accent-foreground"
                          : "text-foreground/85 hover:bg-sidebar-accent"
                      }`}
                    >
                      <div className="line-clamp-2 text-sm font-medium leading-snug">
                        {src.document.title || src.id}
                      </div>
                      <div className="mt-1.5 flex items-center justify-between gap-2 text-xs text-muted-foreground tabular-nums">
                        <span className="flex items-center gap-2">
                          <span>{src.document.messages.length} 条消息</span>
                          {pickedCount > 0 && <span>勾选 {pickedCount}</span>}
                        </span>
                        {refCount > 0 ? (
                          <span className="inline-flex items-center gap-1 font-medium text-primary">
                            <span className="size-1.5 rounded-full bg-primary" aria-hidden="true" />
                            <span>{refCount} 项目</span>
                          </span>
                        ) : (
                          <span>未引用</span>
                        )}
                      </div>
                    </button>
                  );
                })
              )}
            </div>
            {listMax > SOURCE_PANE.min && (
              <StudioPaneDivider
                paneId={sourceListId}
                label="调整素材列表宽度"
                edge="end"
                width={listWidth}
                min={SOURCE_PANE.min}
                max={listMax}
                onPreview={listPreference.setPreview}
                onSave={listPreference.save}
                className="studio-source-pane-divider"
              />
            )}
          </aside>

          <section
            ref={readerRef}
            aria-label="素材会话详情"
            className="studio-source-reader studio-scroll-region min-h-0 min-w-0 flex-1 overflow-y-auto bg-background px-4 py-6 sm:px-7"
          >
            {importStatus && <div className="studio-source-reader-import">{importStatus}</div>}
            {activeSource && (
              <div className="mx-auto flex max-w-(--studio-reading-width) flex-col gap-5">
                <header className="flex flex-col gap-4 border-b border-(--studio-chrome-border) pb-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex min-w-0 flex-[1_1_16rem] flex-col gap-2">
                      <div className="flex min-w-0 items-start gap-2">
                        <Tooltip>
                          <TooltipTrigger render={
                            <Button
                              ref={backRef}
                              variant="ghost"
                              size="icon"
                              className="studio-source-back"
                              onClick={() => setShowListOnNarrow(true)}
                              aria-label="返回素材列表"
                            />
                          }>
                            <ArrowLeft aria-hidden="true" />
                          </TooltipTrigger>
                          <TooltipContent side="bottom">返回素材列表</TooltipContent>
                        </Tooltip>
                        <h2 className="min-w-0 text-xl font-semibold tracking-tight break-anywhere sm:text-2xl">
                          {activeSource.document.title || activeSource.id}
                        </h2>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground tabular-nums">
                        <span>{activeSource.document.messages.length} 条消息</span>
                        {activeSelectedSet && <span>已勾选 {activeSelectedSet.size} 条</span>}
                        <span>导入于 {new Date(activeSource.importedAt).toLocaleString()}</span>
                        {activeSource.document.sourceUrl && /^https?:\/\//i.test(activeSource.document.sourceUrl) && (
                          <a
                            href={activeSource.document.sourceUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-primary underline-offset-2 hover:underline"
                          >
                            查看原对话
                            <ExternalLink className="size-3" aria-hidden="true" />
                          </a>
                        )}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <Button variant="outline" onClick={() => onCreateProjectFromSource(activeSource)}>创建项目</Button>
                      <DropdownMenu>
                        <DropdownMenuTrigger render={<Button variant="ghost" size="icon" aria-label="更多素材操作" />}>
                          <MoreHorizontal aria-hidden="true" />
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          {activeProject && (
                            <>
                              <DropdownMenuItem onClick={() => onAppendSourceToActiveProject(activeSource)}>
                                <Plus aria-hidden="true" />
                                追加到当前项目
                              </DropdownMenuItem>
                              <DropdownMenuSeparator />
                            </>
                          )}
                          <DropdownMenuItem
                            variant="destructive"
                            onClick={() => setPendingDelete({ source: activeSource, refCount: activeRefProjects.length })}
                          >
                            <Trash2 aria-hidden="true" />
                            删除此原始素材
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </div>

                  {activeRefProjects.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 text-xs">
                      <span className="text-muted-foreground">关联项目</span>
                      {activeRefProjects.map((proj) => (
                        <Button key={proj.id} size="xs" variant="outline" onClick={() => onOpenProject(proj.id)}>
                          {proj.title || "未命名项目"}
                        </Button>
                      ))}
                    </div>
                  )}

                  <ToggleGroup
                    size="sm"
                    spacing={0}
                    variant="outline"
                    aria-label="筛选消息视图"
                    value={[currentMessageFilter]}
                    onValueChange={([value]) => {
                      if (value === "all" || value === "assistant" || value === "picked") setMessageFilter(value);
                    }}
                  >
                    <ToggleGroupItem value="all">全部消息</ToggleGroupItem>
                    <ToggleGroupItem value="assistant">仅助手回复</ToggleGroupItem>
                    {activeSelectedSet && <ToggleGroupItem value="picked">原勾选 ({activeSelectedSet.size})</ToggleGroupItem>}
                  </ToggleGroup>
                </header>

                <div className="flex min-w-0 flex-col gap-5">
                  {displayedMessages.length === 0 ? (
                    <div role="status" className="px-4 py-12 text-center text-sm text-muted-foreground">
                      当前筛选条件下没有消息
                    </div>
                  ) : (
                    displayedMessages.map((msg) => {
                      const origIndex = activeSource.document.messages.findIndex((m) => m.id === msg.id);
                      const isPicked = activeSelectedSet ? activeSelectedSet.has(msg.id) : false;
                      const isCitedInActive = citedMessagesInActiveProject.has(`${activeSource.id}::${msg.id}`);
                      const isUser = msg.role === "user";
                      const contentBlocks = hydrateContentBlocksWithAssets(messageToContentBlocks(msg), assetUrlMap);

                      return (
                        <article
                          key={msg.id}
                          className={isUser
                            ? "group min-w-0 rounded-xl bg-muted/60 px-4 py-3.5 sm:px-5"
                            : "group min-w-0 border-b border-(--studio-chrome-border) px-1 pb-5 last:border-b-0"
                          }
                        >
                          <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2 text-xs">
                              <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                                #{origIndex + 1}
                              </span>
                              <span
                                className={`font-semibold ${
                                  isUser ? "text-muted-foreground" : "text-foreground"
                                }`}
                              >
                                {isUser ? "你" : (msg.label || "ChatGPT")}
                              </span>
                              {isPicked && (
                                <Badge variant="secondary" className="px-1.5 py-0 text-[10px]">
                                  原勾选
                                </Badge>
                              )}
                              {isCitedInActive && (
                                <Badge className="border-primary/25 bg-accent px-1.5 py-0 text-[10px] text-accent-foreground">
                                  已加入当前项目
                                </Badge>
                              )}
                            </div>

                            {activeProject && (
                              <div className="studio-hover-reveal flex items-center gap-1 opacity-80 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
                                <Button
                                  variant="ghost"
                                  size="xs"
                                  className="gap-1 text-[11px] text-muted-foreground hover:bg-background hover:text-foreground"
                                  disabled={!activePageId}
                                  onClick={() => onAddMessageToActivePage(activeSource, msg.id)}
                                  title={activePageId ? `拆解并追加到《${activeProject.title}》当前页` : "当前项目还没有页面"}
                                >
                                  <span>加入当前页</span>
                                </Button>
                                <Button
                                  variant="outline"
                                  size="xs"
                                  className="gap-1 text-[11px]"
                                  onClick={() => onAddMessageAsNewPage(activeSource, msg.id)}
                                  title={`在《${activeProject.title}》中独立建页`}
                                >
                                  <span>建为新页</span>
                                </Button>
                              </div>
                            )}
                          </div>

                          <div className="studio-block-preview">
                            <ContentDocumentView blocks={contentBlocks} />
                          </div>
                        </article>
                      );
                    })
                  )}
                </div>
              </div>
            )}
          </section>
        </div>
      )}

      <ConfirmDialog
        open={pendingDelete !== null}
        title="确认删除原始素材？"
        message={pendingDelete
          ? (pendingDelete.refCount > 0
            ? `此会话曾被导入到 ${pendingDelete.refCount} 个项目中。删除原始素材不会破坏项目里已拆解的内容，但将无法再「恢复原文」。确定删除吗？`
            : `确定从全局素材库永久删除《${pendingDelete.source.document.title || pendingDelete.source.id}》吗？`)
          : ""}
        confirmLabel="确认删除"
        cancelLabel="取消"
        destructive
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => {
          if (pendingDelete) onDeleteSource(pendingDelete.source.id);
          setPendingDelete(null);
        }}
      />
    </div>
  );
}
