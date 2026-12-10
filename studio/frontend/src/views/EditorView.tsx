import { useEffect, useId, useMemo, useRef } from "react";
import type { PageBlock, SourceConversation, StudioProject } from "@core/contracts";
import { countProjectStats, findPageInProject, type NewPageBlockDraft } from "@core/project";
import { BlockInspector } from "../components/BlockInspector";
import { EditorToolbar } from "../components/EditorToolbar";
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
  saveState: "idle" | "saving" | "saved" | "error";
  lastSavedAt: Date | null;
  hideHiddenBlocks: boolean;
  outlineOpen: boolean;
  onToggleOutline: () => void;
  onChangeRightPanelMode: (mode: "closed" | "inspector" | "insert-sources") => void;
  onOpenExportModal: () => void;
  onToggleHideHidden: () => void;
  onSelectPage: (pageId: string) => void;
  onSelectBlock: (pageId: string, blockId: string) => void;
  onEditBlock: (pageId: string, blockId: string) => void;
  onAddSection: (title: string) => void;
  onRenameSection: (secId: string, title: string) => void;
  onToggleSectionCollapsed: (secId: string) => void;
  onReorderSection: (from: number, to: number) => void;
  onDeleteSection: (secId: string) => void;
  onAddPage: (secId: string, afterPageId?: string) => void;
  onRenamePage: (pageId: string, title: string) => void;
  onDeletePage: (pageId: string) => void;
  onMovePage: (pageId: string, targetSecId: string, idx?: number) => void;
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
  onOpenSourceInLibrary: (sourceId?: string) => void;
  onTriggerImport: () => void;
};

export function EditorView({
  project,
  sourcesMap,
  sourcesList,
  assetUrlMap,
  activePageId,
  editingBlockRef,
  rightPanelMode,
  saveState,
  lastSavedAt,
  hideHiddenBlocks,
  outlineOpen,
  onToggleOutline,
  onChangeRightPanelMode,
  onOpenExportModal,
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
  onDeletePage,
  onMovePage,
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
  onOpenSourceInLibrary,
  onTriggerImport
}: EditorViewProps) {
  const activePair = useMemo(() => findPageInProject(project, activePageId), [project, activePageId]);
  const canExport = useMemo(() => countProjectStats(project).includedPages > 0, [project]);
  const panelId = useId();
  const inspectorTriggerRef = useRef<HTMLElement | null>(null);
  const sourcesButtonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  const activeEditingBlock = useMemo(() => {
    if (!editingBlockRef) return undefined;
    const found = findPageInProject(project, editingBlockRef.pageId);
    const blk = found?.page.blocks.find((b) => b.id === editingBlockRef.blockId);
    return blk ? { pageId: editingBlockRef.pageId, block: blk } : undefined;
  }, [project, editingBlockRef]);

  useEffect(() => {
    const panel = panelRef.current;
    if (panel && (rightPanelMode === "inspector" || getComputedStyle(panel).position === "absolute")) {
      panel.focus({ preventScroll: true });
    }
  }, [rightPanelMode]);

  const closeRightPanel = () => {
    if (panelRef.current?.contains(document.activeElement)) {
      const trigger = rightPanelMode === "inspector" ? inspectorTriggerRef.current : sourcesButtonRef.current;
      trigger?.focus({ preventScroll: true });
      if (document.activeElement !== trigger) sourcesButtonRef.current?.focus({ preventScroll: true });
    }
    inspectorTriggerRef.current = null;
    onChangeRightPanelMode("closed");
  };

  const rightPanel = rightPanelMode !== "closed" && (
    <div
      id={panelId}
      ref={panelRef}
      tabIndex={-1}
      role="region"
      aria-label={rightPanelMode === "inspector" ? "块属性" : "插入素材"}
      className="studio-editor-panel min-h-0 min-w-0 border-s border-(--studio-chrome-border) bg-background outline-none"
      onKeyDown={(event) => {
        if (event.key !== "Escape" || event.defaultPrevented || !event.currentTarget.contains(event.target as Node)) return;
        event.preventDefault();
        closeRightPanel();
      }}
    >
      {rightPanelMode === "inspector" ? (
        <BlockInspector
          sources={sourcesList}
          assetUrlMap={assetUrlMap}
          editingBlock={activeEditingBlock}
          onClose={closeRightPanel}
          onOpenSourceInLibrary={(sourceId) => onOpenSourceInLibrary(sourceId)}
          onUpdateBlock={onUpdateBlock}
          onRestoreBlock={onRestoreBlock}
          onSplitMarkdownBlock={onSplitMarkdownBlock}
          onSplitGalleryBlock={onSplitGalleryBlock}
          onConvertBlockToEditable={onConvertBlockToEditable}
        />
      ) : (
        <SourceInsertDrawer
          sources={sourcesList}
          currentProject={project}
          activePageId={activePageId}
          onClose={closeRightPanel}
          onOpenFullLibrary={(sourceId) => onOpenSourceInLibrary(sourceId)}
          onQuickCreateSectionFromSource={(src) => onOpenQuickInit([src.id])}
          onAddMessageToCurrentPage={onAddMessageToCurrentPage}
          onAddMessageAsNewPage={onAddMessageAsNewPage}
        />
      )}
    </div>
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-background">
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        <OutlineSidebar
          open={outlineOpen}
          onToggle={onToggleOutline}
          project={project}
          activePageId={activePageId}
          sourceCount={sourcesList.length}
          canExport={canExport}
          onOpenExportModal={onOpenExportModal}
          onSelectPage={onSelectPage}
          onAddSection={onAddSection}
          onRenameSection={onRenameSection}
          onToggleSectionCollapsed={onToggleSectionCollapsed}
          onReorderSection={onReorderSection}
          onDeleteSection={onDeleteSection}
          onAddPage={onAddPage}
          onRenamePage={onRenamePage}
          onDeletePage={onDeletePage}
          onMovePage={onMovePage}
          onOpenQuickInit={() => onOpenQuickInit()}
        />

        <PageCanvas
          actions={
            <EditorToolbar
              rightPanelMode={rightPanelMode}
              rightPanelId={panelId}
              sourcesButtonRef={sourcesButtonRef}
              saveState={saveState}
              lastSavedAt={lastSavedAt}
              onChangeRightPanelMode={onChangeRightPanelMode}
            />
          }
          rightPanel={rightPanel}
          project={project}
          activePage={activePair?.page}
          activeBlockId={editingBlockRef?.blockId || null}
          sidebarOpen={outlineOpen}
          hideHiddenBlocks={hideHiddenBlocks}
          sources={sourcesMap}
          assetUrlMap={assetUrlMap}
          onToggleHideHidden={onToggleHideHidden}
          onRenamePage={onRenamePage}
          onSelectBlock={onSelectBlock}
          onEditBlock={(pageId, blockId, trigger) => {
            inspectorTriggerRef.current = trigger;
            if (rightPanelMode === "inspector") panelRef.current?.focus({ preventScroll: true });
            onEditBlock(pageId, blockId);
          }}
          onUpdateBlock={onUpdateBlock}
          onToggleBlockIncluded={onToggleBlockIncluded}
          onRemoveBlock={onRemoveBlock}
          onReorderBlock={onReorderBlock}
          onMergeBlockWithPrev={onMergeBlockWithPrev}
          onAddBlockToPage={(pageId, draft, insertIndex) => {
            const focused = document.activeElement;
            inspectorTriggerRef.current = focused instanceof HTMLElement ? focused : null;
            onAddBlockToPage(pageId, draft, insertIndex);
          }}
          onOpenSourcesDrawer={() => onChangeRightPanelMode("insert-sources")}
          onAddFirstSection={onAddFirstSection}
          onOpenQuickInit={() => onOpenQuickInit()}
          onTriggerImport={onTriggerImport}
        />
      </div>
    </div>
  );
}
