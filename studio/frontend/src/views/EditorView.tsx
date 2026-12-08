import { useMemo, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Library,
  Loader2,
  PanelLeft,
  PanelLeftClose,
  SlidersHorizontal
} from "lucide-react";
import type { PageBlock, SourceConversation, StudioProject } from "@core/contracts";
import { countProjectStats, findPageInProject, type NewPageBlockDraft } from "@core/project";
import { Button } from "@ui/button";
import { Input } from "@ui/input";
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
  onRenameProject,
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
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState("");

  const stats = useMemo(() => countProjectStats(project), [project]);
  const activePair = useMemo(() => findPageInProject(project, activePageId), [project, activePageId]);

  const activeEditingBlock = useMemo(() => {
    if (!editingBlockRef) return undefined;
    const found = findPageInProject(project, editingBlockRef.pageId);
    const blk = found?.page.blocks.find((b) => b.id === editingBlockRef.blockId);
    return blk ? { pageId: editingBlockRef.pageId, block: blk } : undefined;
  }, [project, editingBlockRef]);

  const commitTitle = () => {
    if (titleDraft.trim()) onRenameProject(titleDraft.trim());
    setEditingTitle(false);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      {/* Compact Editor Action Bar (sits cleanly beneath the ProjectsTabBar) */}
      <div className="relative z-10 flex h-10 w-full shrink-0 items-center justify-between gap-3 border-b border-border bg-card px-3.5">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <Button
            variant="ghost"
            size="sm"
            className="h-7 w-7 shrink-0 px-0 text-muted-foreground hover:text-foreground"
            onClick={onToggleOutline}
            title={outlineOpen ? "收起目录 (⌘\\)" : "展开目录 (⌘\\)"}
            aria-label={outlineOpen ? "收起目录" : "展开目录"}
          >
            {outlineOpen ? <PanelLeftClose className="size-4" aria-hidden="true" /> : <PanelLeft className="size-4" aria-hidden="true" />}
          </Button>

          {editingTitle ? (
            <Input
              autoFocus
              value={titleDraft}
              onChange={(e) => setTitleDraft(e.target.value)}
              onBlur={commitTitle}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                  e.preventDefault();
                  commitTitle();
                }
                if (e.key === "Escape") setEditingTitle(false);
              }}
              aria-label="项目名称"
              className="h-7 max-w-64 px-2 text-xs font-semibold"
            />
          ) : (
            <button
              type="button"
              onClick={() => {
                setTitleDraft(project.title);
                setEditingTitle(true);
              }}
              title="点击重命名项目"
              className="max-w-64 cursor-pointer truncate rounded-md px-1.5 py-0.5 text-left text-xs font-semibold text-foreground transition-colors hover:bg-secondary focus-visible:outline-2 focus-visible:outline-ring"
            >
              {project.title || "未命名项目"}
            </button>
          )}

          {saveState !== "idle" && (
            <span
              className="hidden shrink-0 items-center gap-1.5 text-[11px] text-muted-foreground sm:inline-flex"
              title={lastSavedAt ? `最近保存时间：${lastSavedAt.toLocaleString()}` : undefined}
            >
              {saveState === "saving" && (
                <>
                  <Loader2 className="size-3 motion-safe:animate-spin text-muted-foreground" aria-hidden="true" />
                  <span>保存中…</span>
                </>
              )}
              {saveState === "saved" && (
                <>
                  <CheckCircle2 className="size-3 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                  <span>已保存{lastSavedAt ? ` · ${formatSavedTime(lastSavedAt)}` : ""}</span>
                </>
              )}
              {saveState === "error" && (
                <>
                  <AlertCircle className="size-3 text-destructive" aria-hidden="true" />
                  <span className="text-destructive">保存失败</span>
                </>
              )}
            </span>
          )}
        </div>

        {/* Right: Insert Sources + Block Inspector + Export current project */}
        <div className="flex shrink-0 items-center gap-1.5">
          <Button
            variant={rightPanelMode === "insert-sources" ? "secondary" : "outline"}
            size="sm"
            className="h-7 gap-1.5 rounded-full px-2.5 text-xs"
            onClick={() =>
              onChangeRightPanelMode(rightPanelMode === "insert-sources" ? "closed" : "insert-sources")
            }
            title="从全局素材库挑选消息插入本页"
          >
            <Library className="size-3.5" aria-hidden="true" />
            <span>插入素材</span>
            {sourcesList.length > 0 && (
              <span className="rounded-full bg-muted px-1.5 py-0 text-[10px] font-medium text-muted-foreground">
                {sourcesList.length}
              </span>
            )}
          </Button>

          <Button
            variant={rightPanelMode === "inspector" ? "secondary" : "ghost"}
            size="sm"
            className="h-7 gap-1.5 rounded-full px-2.5 text-xs"
            onClick={() =>
              onChangeRightPanelMode(rightPanelMode === "inspector" ? "closed" : "inspector")
            }
            title="展开或收起块属性检查器"
          >
            <SlidersHorizontal className="size-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">块属性</span>
          </Button>

          <Button
            variant="default"
            size="sm"
            className="h-7 gap-1.5 rounded-full px-3 text-xs"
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
