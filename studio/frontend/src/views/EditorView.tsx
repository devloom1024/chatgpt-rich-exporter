import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import type { PageBlock, SourceConversation, StudioProject } from "@core/contracts";
import { countProjectStats, findPageInProject, type NewPageBlockDraft } from "@core/project";
import { BlockInspector } from "../components/BlockInspector";
import { EditorToolbar } from "../components/EditorToolbar";
import { OutlineSidebar } from "../components/OutlineSidebar";
import { PageCanvas } from "../components/PageCanvas";
import { SourceInsertDrawer } from "../components/SourceInsertDrawer";
import { StudioPaneDivider } from "../components/StudioPaneDivider";
import {
  clampPaneWidth, EDITOR_DOCK_MIN_WIDTH, EDITOR_PANEL, getEditorPaneLayout,
  OUTLINE_PANE, usePaneContainerWidth, usePaneWidthPreference
} from "../lib/pane-width";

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
  onOpenVersionHistory?: () => void;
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
  onOpenVersionHistory,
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
  const [canvasMode, setCanvasMode] = useState<"edit" | "read">("edit");
  const panelId = useId();
  const inspectorTriggerRef = useRef<HTMLElement | null>(null);
  const sourcesButtonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const { ref: workspaceRef, width: workspaceWidth } = usePaneContainerWidth();
  const outlinePreference = usePaneWidthPreference(OUTLINE_PANE);
  const panelPreference = usePaneWidthPreference(EDITOR_PANEL);
  const panelDocked = rightPanelMode !== "closed" && workspaceWidth >= EDITOR_DOCK_MIN_WIDTH;
  const layoutKey = `${workspaceWidth}:${outlineOpen}:${panelDocked}`;
  // Keep the adjacent pane steady until the workspace or visible panes change.
  const [adjustedWidths, setAdjustedWidths] = useState<{ key: string; outline: number; panel: number } | null>(null);
  useLayoutEffect(() => {
    setAdjustedWidths((widths) => widths?.key === layoutKey ? widths : null);
  }, [layoutKey]);
  const adjustment = adjustedWidths?.key === layoutKey ? adjustedWidths : null;
  const layout = getEditorPaneLayout(
    workspaceWidth,
    outlineOpen,
    panelDocked,
    adjustment?.outline ?? outlinePreference.preferred ?? OUTLINE_PANE.initial,
    adjustment?.panel ?? panelPreference.preferred ?? EDITOR_PANEL.initial
  );
  const outlineWidth = clampPaneWidth(outlinePreference.preview ?? layout.outlineWidth, layout.outlineMin, layout.outlineMax);
  const panelWidth = clampPaneWidth(panelPreference.preview ?? layout.panelWidth, EDITOR_PANEL.min, layout.panelMax);

  function saveOutlineWidth(width: number | null) {
    setAdjustedWidths({
      key: layoutKey,
      outline: clampPaneWidth(width ?? OUTLINE_PANE.initial, layout.outlineMin, layout.outlineMax),
      panel: layout.panelWidth
    });
    outlinePreference.save(width);
  }

  function savePanelWidth(width: number | null) {
    setAdjustedWidths({
      key: layoutKey,
      outline: layout.outlineWidth,
      panel: clampPaneWidth(width ?? EDITOR_PANEL.initial, EDITOR_PANEL.min, layout.panelMax)
    });
    panelPreference.save(width);
  }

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

  const toggleCanvasMode = () => {
    setCanvasMode((prev) => {
      const next = prev === "edit" ? "read" : "edit";
      if (next === "read" && rightPanelMode !== "closed") {
        inspectorTriggerRef.current = null;
        onChangeRightPanelMode("closed");
      }
      return next;
    });
  };

  const rightPanel = rightPanelMode !== "closed" && (
    <div
      id={panelId}
      ref={panelRef}
      tabIndex={-1}
      role="region"
      aria-label={rightPanelMode === "inspector" ? "块属性" : "插入素材"}
      data-docked={panelDocked || undefined}
      className="studio-editor-panel min-h-0 min-w-0 border-s border-(--studio-chrome-border) bg-background outline-none"
      onKeyDown={(event) => {
        if (event.key !== "Escape" || event.defaultPrevented || !event.currentTarget.contains(event.target as Node)) return;
        event.preventDefault();
        closeRightPanel();
      }}
    >
      {panelDocked && layout.panelMax > EDITOR_PANEL.min && (
        <StudioPaneDivider
          paneId={panelId}
          label="调整编辑器右侧面板宽度"
          edge="start"
          width={panelWidth}
          min={EDITOR_PANEL.min}
          max={layout.panelMax}
          onPreview={panelPreference.setPreview}
          onSave={savePanelWidth}
        />
      )}
      {rightPanelMode === "inspector" ? (
        <BlockInspector
          sources={sourcesList}
          assetUrlMap={assetUrlMap}
          editingBlock={activeEditingBlock}
          onClose={closeRightPanel}
          onOpenSourceInLibrary={(sourceId) => onOpenSourceInLibrary(sourceId)}
          onUpdateBlock={onUpdateBlock}
          onSplitMarkdownBlock={onSplitMarkdownBlock}
          onSplitGalleryBlock={onSplitGalleryBlock}
          onConvertBlockToEditable={onConvertBlockToEditable}
        />
      ) : (
        <SourceInsertDrawer
          sources={sourcesList}
          activePageId={activePageId}
          onClose={closeRightPanel}
          onOpenFullLibrary={(sourceId) => onOpenSourceInLibrary(sourceId)}
          onAddMessageToCurrentPage={onAddMessageToCurrentPage}
          onAddMessageAsNewPage={onAddMessageAsNewPage}
        />
      )}
    </div>
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-background">
      <div
        ref={workspaceRef}
        className="relative flex min-h-0 flex-1 overflow-hidden"
        style={{ "--studio-editor-panel-width": `${panelWidth}px` } as CSSProperties}
      >
        <OutlineSidebar
          open={outlineOpen}
          width={outlineWidth}
          divider={layout.outlineMax > layout.outlineMin ? {
            min: layout.outlineMin,
            max: layout.outlineMax,
            onPreview: outlinePreference.setPreview,
            onSave: saveOutlineWidth
          } : undefined}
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
          canvasMode={canvasMode}
          actions={
            <EditorToolbar
              canvasMode={canvasMode}
              rightPanelMode={rightPanelMode}
              rightPanelId={panelId}
              sourcesButtonRef={sourcesButtonRef}
              saveState={saveState}
              lastSavedAt={lastSavedAt}
              onToggleCanvasMode={toggleCanvasMode}
              onOpenVersionHistory={onOpenVersionHistory}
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
