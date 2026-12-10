import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import {
  Archive,
  ArrowLeft,
  ExternalLink,
  Library,
  MoreHorizontal,
  Search,
  Trash2
} from "lucide-react";
import type { SourceConversation } from "@core/contracts";
import { extractMessageTitle } from "@core/bundle";
import { ContentDocumentView } from "@refolio/core/content";
import { messageToContentBlocks } from "@refolio/core/conversation-preview";
import { buildAssetUrlMap, hydrateContentBlocksWithAssets } from "../loaders/importer";
import { Button } from "@refolio/ui/components/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@refolio/ui/components/dropdown-menu";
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
  selectedSourceId?: string;
  importProgress: ImportProgress | null;
  importReport: ImportReport | null;
  onSelectSource: (sourceId: string) => void;
  onTriggerImport: () => void;
  onRetryImport: () => void;
  onDismissImportReport: () => void;
  onExportSourcesPack: () => void;
  onCreateProjectFromSource: (source: SourceConversation) => void;
  onDeleteSource: (sourceId: string) => void;
};

type MessageFilter = "all" | "assistant";
const SOURCE_READER_MIN_WIDTH = 360;

export function SourcesView({
  macDesktop,
  sources,
  selectedSourceId,
  importProgress,
  importReport,
  onSelectSource,
  onTriggerImport,
  onRetryImport,
  onDismissImportReport,
  onExportSourcesPack,
  onCreateProjectFromSource,
  onDeleteSource,
}: SourcesViewProps) {
  const [search, setSearch] = useState("");
  const [messageFilter, setMessageFilter] = useState<MessageFilter>("all");
  const [pendingDelete, setPendingDelete] = useState<SourceConversation | null>(null);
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

  const filteredSources = useMemo(() => {
    const q = search.trim().toLowerCase();
    return sources.filter((s) => {
      if (!q) return true;
      return (
        (s.document.title || "").toLowerCase().includes(q) ||
        s.document.messages.some((m) => extractMessageTitle(m).toLowerCase().includes(q))
      );
    });
  }, [sources, search]);

  const activeSource = useMemo(() => {
    if (selectedSourceId) {
      const exact = sources.find((s) => s.id === selectedSourceId);
      if (exact) return exact;
    }
    return filteredSources[0] || sources[0] || null;
  }, [selectedSourceId, filteredSources, sources]);

  const assetUrlMap = useMemo(() => buildAssetUrlMap(activeSource?.document.assets ?? []), [activeSource]);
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
    const messages = activeSource.document.messages;
    return messageFilter === "assistant" ? messages.filter((msg) => msg.role === "assistant") : messages;
  }, [activeSource, messageFilter]);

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
            </div>

            <div className="studio-scroll-region flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto p-2">
              {filteredSources.length === 0 ? (
                <p role="status" className="px-3 py-8 text-center text-sm text-muted-foreground">没有匹配的素材会话</p>
              ) : (
                filteredSources.map((src) => {
                  const isActive = activeSource?.id === src.id;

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
                        <span>{src.document.messages.length} 条消息</span>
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
                          <DropdownMenuItem
                            variant="destructive"
                            onClick={() => setPendingDelete(activeSource)}
                          >
                            <Trash2 aria-hidden="true" />
                            删除此原始素材
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </div>

                  <ToggleGroup
                    size="sm"
                    spacing={0}
                    variant="outline"
                    aria-label="筛选消息视图"
                    value={[messageFilter]}
                    onValueChange={([value]) => {
                      if (value === "all" || value === "assistant") setMessageFilter(value);
                    }}
                  >
                    <ToggleGroupItem value="all">全部消息</ToggleGroupItem>
                    <ToggleGroupItem value="assistant">仅助手回复</ToggleGroupItem>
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
                            </div>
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
          ? `确定删除《${pendingDelete.document.title || pendingDelete.id}》吗？已生成的项目文档和历史版本会保留。`
          : ""}
        confirmLabel="确认删除"
        cancelLabel="取消"
        destructive
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => {
          if (pendingDelete) onDeleteSource(pendingDelete.id);
          setPendingDelete(null);
        }}
      />
    </div>
  );
}
