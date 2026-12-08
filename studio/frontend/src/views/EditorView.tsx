import { useMemo } from "react";
import {
  AlertCircle,
  ChevronRight,
  Download,
  Library,
  Loader2,
  PanelLeft,
  PanelLeftClose,
  SlidersHorizontal
} from "lucide-react";
import type { PageBlock, SourceConversation, StudioProject } from "@core/contracts";
import { countProjectStats, findPageInProject, type NewPageBlockDraft } from "@core/project";
import { Button } from "@refolio/ui/components/button";
import { Kbd } from "@refolio/ui/components/kbd";
import { Separator } from "@refolio/ui/components/separator";
import { Tooltip, TooltipContent, TooltipTrigger } from "@refolio/ui/components/tooltip";
import { BlockInspector } from "../components/BlockInspector";
import { OutlineSidebar } from "../components/OutlineSidebar";
import { PageCanvas } from "../components/PageCanvas";
import { SourceInsertDrawer } from "../components/SourceInsertDrawer";

type EditorViewProps = {
  project: StudioProject;
  sourcesMap: Record<string, SourceConversation>;
  sourcesList: SourceConversation[];
  assetUrlMap: Record<string, string>;
  activePageId: string | null;
  editingBlockRef: { pageId: string; blockId: string } | null;
  rightPanelMode: "closed" | "inspector" | "insert-sources";
  hideHiddenBlocks: boolean;
  outlineOpen: boolean;
  saveState: "idle" | "saving" | "saved" | "error";
  lastSavedAt: Date | null;
  onToggleOutline: () => void;
  onChangeRightPanelMode: (mode: "closed" | "inspector" | "insert-sources") => void;
  onToggleHideHidden: () => void;
  onRenameProject: (title: string) => void;
  onSelectPage: (pageId: string) => void;
  onSelectBlock: (pageId: string, blockId: string) => void;
  onEditBlock: (pageId: string, blockId: string) => void;
  onAddSection: (title: string) => void;
  onRenameSection: (secId: string, title: string) => void;
  onToggleSectionCollapsed: (secId: string) => void;
  onReorderSection: (from: number, to: number) => void;
  onDeleteSection: (secId: string) => void;
  onAddPage: (secId: string) => void;
  onRenamePage: (pageId: string, title: string) => void;
  onTogglePageIncluded: (pageId: string) => void;
  onDeletePage: (pageId: string) => void;
  onMovePage: (pageId: string, targetSecId: string, idx?: number) => void;
  onMergePageIntoPrev: (pageId: string) => void;
  onAddFirstSection: () => void;
  onAddBlockToPage: (pageId: string, draft: NewPageBlockDraft, insertIndex?: number) => void;
  onUpdateBlock: (pageId: string, blockId: string, updater: (b: PageBlock) => PageBlock) => void;
  onToggleBlockIncluded: (pageId: string, blockId: string) => void;
  onRemoveBlock: (pageId: string, blockId: string) => void;
  onReorderBlock: (pageId: string, from: number, to: number) => void;
  onMergeBlockWithPrev: (pageId: string, blockId: string) => void;
  onRestoreBlock: (pageId: string, blockId: string) => void;
  onSplitMarkdownBlock: (pageId: string, blockId: string) => void;
  onSplitGalleryBlock: (pageId: string, blockId: string) => void;
  onConvertBlockToEditable: (pageId: string, blockId: string) => void;
  onAddMessageToCurrentPage: (source: SourceConversation, messageId: string) => void;
  onAddMessageAsNewPage: (source: SourceConversation, messageId: string) => void;
  onOpenQuickInit: (initialSourceIds?: string[]) => void;
  onOpenExportModal: () => void;
  onOpenSourceInLibrary: (sourceId?: string) => void;
  onTriggerImport: () => void;
};

function formatSavedTime(date: Date): string {
  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

export function EditorView({
  project,
  sourcesMap,
  sourcesList,
  assetUrlMap,
  activePageId,
  editingBlockRef,
  rightPanelMode,
  hideHiddenBlocks,
  outlineOpen,
  saveState,
  lastSavedAt,
  onToggleOutline,
  onChangeRightPanelMode,
  onToggleHideHidden,
  onSelectPage,
  onSelectBlock,
  onEditBlock,
  onAddSection,
  onRenameSection,
  onToggleSectionCollapsed,
  onReorderSection,
  onDeleteSection,
  onAddPage,
  onRenamePage,
  onTogglePageIncluded,
  onDeletePage,
  onMovePage,
  onMergePageIntoPrev,
  onAddFirstSection,
  onAddBlockToPage,
  onUpdateBlock,
  onToggleBlockIncluded,
  onRemoveBlock,
  onReorderBlock,
  onMergeBlockWithPrev,
  onRestoreBlock,
  onSplitMarkdownBlock,
  onSplitGalleryBlock,
  onConvertBlockToEditable,
  onAddMessageToCurrentPage,
  onAddMessageAsNewPage,
  onOpenQuickInit,
  onOpenExportModal,
  onOpenSourceInLibrary,
  onTriggerImport
}: EditorViewProps) {
  const stats = useMemo(() => countProjectStats(project), [project]);
  const activePair = useMemo(() => findPageInProject(project, activePageId), [project, activePageId]);

  const activeEditingBlock = useMemo(() => {
    if (!editingBlockRef) return undefined;
    const found = findPageInProject(project, editingBlockRef.pageId);
    const blk = found?.page.blocks.find((b) => b.id === editingBlockRef.blockId);
    return blk ? { pageId: editingBlockRef.pageId, block: blk } : undefined;
  }, [project, editingBlockRef]);

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-background">
      {/* Slim Editor Toolbar (40px): Breadcrumb + quiet save indicator + primary actions */}
      <div className="relative z-10 flex h-10 w-full shrink-0 items-center justify-between gap-3 border-b border-border bg-background px-3">
        <div className="flex min-w-0 flex-1 items-center gap-1.5">
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className="text-muted-foreground hover:text-foreground"
                  onClick={onToggleOutline}
                  aria-label={outlineOpen ? "收起目录" : "展开目录"}
                />
              }
            >
              {outlineOpen ? <PanelLeftClose className="size-4" aria-hidden="true" /> : <PanelLeft className="size-4" aria-hidden="true" />}
            </TooltipTrigger>
            <TooltipContent side="bottom">
              <span>{outlineOpen ? "收起目录" : "展开目录"}</span>
              <Kbd>⌘\</Kbd>
            </TooltipContent>
          </Tooltip>

          {/* Location breadcrumb (replaces duplicated project title) */}
          <nav aria-label="当前页面位置" className="flex min-w-0 items-center gap-1 text-xs">
            {activePair ? (
              <>
                <span className="max-w-44 truncate text-muted-foreground">
                  {activePair.section.title}
                </span>
                <ChevronRight className="size-3 shrink-0 text-muted-foreground/60" aria-hidden="true" />
                <span className="max-w-72 truncate font-medium text-foreground">
                  {activePair.page.title || "未命名页面"}
                </span>
              </>
            ) : (
              <span className="truncate text-muted-foreground">
                {project.title || "未命名项目"}
              </span>
            )}
          </nav>

          {/* Quiet save status indicator */}
          {saveState !== "idle" && (
            <Tooltip>
              <TooltipTrigger
                render={
                  <span className="ml-1 hidden shrink-0 items-center gap-1.5 rounded-md px-1.5 py-0.5 text-[11px] text-muted-foreground tabular-nums sm:inline-flex" />
                }
              >
                {saveState === "saving" && (
                  <>
                    <Loader2 className="size-3 motion-safe:animate-spin text-muted-foreground" aria-hidden="true" />
                    <span>保存中…</span>
                  </>
                )}
                {saveState === "saved" && (
                  <>
                    <span className="size-1.5 rounded-full bg-primary" aria-hidden="true" />
                    <span>{lastSavedAt ? `${formatSavedTime(lastSavedAt)} 已保存` : "已保存"}</span>
                  </>
                )}
                {saveState === "error" && (
                  <>
                    <AlertCircle className="size-3 text-destructive" aria-hidden="true" />
                    <span className="text-destructive">保存失败</span>
                  </>
                )}
              </TooltipTrigger>
              {lastSavedAt && (
                <TooltipContent side="bottom">
                  最近保存于 {lastSavedAt.toLocaleString()}
                </TooltipContent>
              )}
            </Tooltip>
          )}
        </div>

        {/* Right: Quiet ghost tools + single Bookcloth Primary CTA */}
        <div className="flex shrink-0 items-center gap-1">
          <Button
            variant={rightPanelMode === "insert-sources" ? "secondary" : "ghost"}
            size="sm"
            className={`h-7 gap-1.5 px-2.5 text-xs ${
              rightPanelMode === "insert-sources" ? "bg-accent text-accent-foreground" : "text-muted-foreground hover:text-foreground"
            }`}
            onClick={() =>
              onChangeRightPanelMode(rightPanelMode === "insert-sources" ? "closed" : "insert-sources")
            }
          >
            <Library className="size-3.5" aria-hidden="true" />
            <span>插入素材</span>
            {sourcesList.length > 0 && (
              <span className="rounded bg-muted px-1.5 py-0 text-[10px] font-medium text-muted-foreground tabular-nums">
                {sourcesList.length}
              </span>
            )}
          </Button>

          <Button
            variant={rightPanelMode === "inspector" ? "secondary" : "ghost"}
            size="sm"
            className={`h-7 gap-1.5 px-2.5 text-xs ${
              rightPanelMode === "inspector" ? "bg-accent text-accent-foreground" : "text-muted-foreground hover:text-foreground"
            }`}
            onClick={() =>
              onChangeRightPanelMode(rightPanelMode === "inspector" ? "closed" : "inspector")
            }
          >
            <SlidersHorizontal className="size-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">块属性</span>
          </Button>

          <Separator orientation="vertical" className="mx-1 h-4" />

          <Button
            variant="default"
            size="sm"
            className="h-7 gap-1.5 px-3 text-xs"
            disabled={stats.includedPages === 0}
            onClick={onOpenExportModal}
          >
            <Download className="size-3.5" aria-hidden="true" />
            <span>导出</span>
          </Button>
        </div>
      </div>

      {/* Focused Three-Pane Editor Interior */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {outlineOpen && (
          <OutlineSidebar
            project={project}
            activePageId={activePageId}
            sourceCount={sourcesList.length}
            onSelectPage={onSelectPage}
            onAddSection={onAddSection}
            onRenameSection={onRenameSection}
            onToggleSectionCollapsed={onToggleSectionCollapsed}
            onReorderSection={onReorderSection}
            onDeleteSection={onDeleteSection}
            onAddPage={onAddPage}
            onRenamePage={onRenamePage}
            onTogglePageIncluded={onTogglePageIncluded}
            onDeletePage={onDeletePage}
            onMovePage={onMovePage}
            onMergePageIntoPrev={onMergePageIntoPrev}
            onOpenQuickInit={() => onOpenQuickInit()}
          />
        )}

        <PageCanvas
          project={project}
          activeSection={activePair?.section}
          activePage={activePair?.page}
          activeBlockId={editingBlockRef?.blockId || null}
          sidebarOpen={outlineOpen}
          hideHiddenBlocks={hideHiddenBlocks}
          sources={sourcesMap}
          assetUrlMap={assetUrlMap}
          onToggleHideHidden={onToggleHideHidden}
          onRenamePage={onRenamePage}
          onSelectBlock={onSelectBlock}
          onEditBlock={onEditBlock}
          onUpdateBlock={onUpdateBlock}
          onToggleBlockIncluded={onToggleBlockIncluded}
          onRemoveBlock={onRemoveBlock}
          onReorderBlock={onReorderBlock}
          onMergeBlockWithPrev={onMergeBlockWithPrev}
          onAddBlockToPage={onAddBlockToPage}
          onOpenSourcesDrawer={() => onChangeRightPanelMode("insert-sources")}
          onAddFirstSection={onAddFirstSection}
          onOpenQuickInit={() => onOpenQuickInit()}
          onTriggerImport={onTriggerImport}
        />

        {rightPanelMode === "inspector" && (
          <BlockInspector
            sources={sourcesList}
            assetUrlMap={assetUrlMap}
            editingBlock={activeEditingBlock}
            onClose={() => onChangeRightPanelMode("closed")}
            onOpenSourceInLibrary={(sourceId) => onOpenSourceInLibrary(sourceId)}
            onUpdateBlock={onUpdateBlock}
            onRestoreBlock={onRestoreBlock}
            onSplitMarkdownBlock={onSplitMarkdownBlock}
            onSplitGalleryBlock={onSplitGalleryBlock}
            onConvertBlockToEditable={onConvertBlockToEditable}
          />
        )}

        {rightPanelMode === "insert-sources" && (
          <SourceInsertDrawer
            sources={sourcesList}
            currentProject={project}
            activePageId={activePageId}
            onClose={() => onChangeRightPanelMode("closed")}
            onOpenFullLibrary={(sourceId) => onOpenSourceInLibrary(sourceId)}
            onQuickCreateSectionFromSource={(src) => onOpenQuickInit([src.id])}
            onAddMessageToCurrentPage={onAddMessageToCurrentPage}
            onAddMessageAsNewPage={onAddMessageAsNewPage}
          />
        )}
      </div>
    </div>
  );
}
