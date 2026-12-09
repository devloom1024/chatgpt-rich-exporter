import type { Ref } from "react";
import { AlertCircle, Library, Loader2, SlidersHorizontal } from "lucide-react";
import { Button } from "@refolio/ui/components/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@refolio/ui/components/tooltip";

type EditorToolbarProps = {
  rightPanelMode: "closed" | "inspector" | "insert-sources";
  rightPanelId: string;
  sourcesButtonRef: Ref<HTMLButtonElement>;
  inspectorButtonRef: Ref<HTMLButtonElement>;
  saveState: "idle" | "saving" | "saved" | "error";
  lastSavedAt: Date | null;
  canExport: boolean;
  onChangeRightPanelMode: (mode: EditorToolbarProps["rightPanelMode"]) => void;
  onOpenExportModal: () => void;
};

export function EditorToolbar({
  rightPanelMode,
  rightPanelId,
  sourcesButtonRef,
  inspectorButtonRef,
  saveState,
  lastSavedAt,
  canExport,
  onChangeRightPanelMode,
  onOpenExportModal
}: EditorToolbarProps) {
  const sourcesOpen = rightPanelMode === "insert-sources";
  const inspectorOpen = rightPanelMode === "inspector";

  return (
    <div role="group" aria-label="编辑器操作" className="flex shrink-0 items-center gap-1">
      <span role="status" className="flex items-center gap-1 whitespace-nowrap text-xs">
        {saveState === "saving" && (
          <span className="inline-flex items-center gap-1 text-muted-foreground">
            <Loader2 className="size-3.5 motion-safe:animate-spin" aria-hidden="true" />
            <span className="sr-only sm:not-sr-only">保存中…</span>
          </span>
        )}
        {saveState === "error" && (
          <span
            className="inline-flex items-center gap-1 text-destructive"
            title={lastSavedAt ? `最近保存于 ${lastSavedAt.toLocaleString()}` : undefined}
          >
            <AlertCircle className="size-3.5" aria-hidden="true" />
            保存失败
          </span>
        )}
      </span>

      <Tooltip>
        <TooltipTrigger render={
          <Button
            variant="ghost"
            size="icon"
            ref={sourcesButtonRef}
            aria-label="插入素材"
            aria-expanded={sourcesOpen}
            aria-controls={sourcesOpen ? rightPanelId : undefined}
            onClick={() => onChangeRightPanelMode(sourcesOpen ? "closed" : "insert-sources")}
          />
        }>
          <Library aria-hidden="true" />
        </TooltipTrigger>
        <TooltipContent side="bottom">{sourcesOpen ? "收起素材面板" : "插入素材"}</TooltipContent>
      </Tooltip>

      <Tooltip>
        <TooltipTrigger render={
          <Button
            variant="ghost"
            size="icon"
            ref={inspectorButtonRef}
            aria-label="块属性"
            aria-expanded={inspectorOpen}
            aria-controls={inspectorOpen ? rightPanelId : undefined}
            onClick={() => onChangeRightPanelMode(inspectorOpen ? "closed" : "inspector")}
          />
        }>
          <SlidersHorizontal aria-hidden="true" />
        </TooltipTrigger>
        <TooltipContent side="bottom">{inspectorOpen ? "收起块属性" : "块属性"}</TooltipContent>
      </Tooltip>

      <Button variant="ghost" disabled={!canExport} onClick={onOpenExportModal}>
        导出
      </Button>
    </div>
  );
}
