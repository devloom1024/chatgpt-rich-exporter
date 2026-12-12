import type { Ref } from "react";
import { AlertCircle, BookOpen, History, Library, Loader2, Pencil } from "lucide-react";
import { Button } from "@refolio/ui/components/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@refolio/ui/components/tooltip";

type EditorToolbarProps = {
  canvasMode: "edit" | "read";
  rightPanelMode: "closed" | "inspector" | "insert-sources";
  rightPanelId: string;
  sourcesButtonRef: Ref<HTMLButtonElement>;
  saveState: "idle" | "saving" | "saved" | "error";
  lastSavedAt: Date | null;
  onToggleCanvasMode: () => void;
  onOpenVersionHistory?: () => void;
  onChangeRightPanelMode: (mode: "closed" | "insert-sources") => void;
};

export function EditorToolbar({
  canvasMode,
  rightPanelMode,
  rightPanelId,
  sourcesButtonRef,
  saveState,
  lastSavedAt,
  onToggleCanvasMode,
  onOpenVersionHistory,
  onChangeRightPanelMode
}: EditorToolbarProps) {
  const sourcesOpen = rightPanelMode === "insert-sources";
  const isReadMode = canvasMode === "read";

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
            aria-label={isReadMode ? "切换到编辑模式" : "切换到阅读模式"}
            aria-pressed={isReadMode}
            onClick={onToggleCanvasMode}
          />
        }>
          {isReadMode ? <Pencil aria-hidden="true" /> : <BookOpen aria-hidden="true" />}
        </TooltipTrigger>
        <TooltipContent side="bottom">{isReadMode ? "切换到编辑模式" : "切换到阅读模式"}</TooltipContent>
      </Tooltip>

      {onOpenVersionHistory && (
        <Tooltip>
          <TooltipTrigger render={<Button variant="ghost" size="icon" aria-label="版本历史" onClick={onOpenVersionHistory} />}>
            <History aria-hidden="true" />
          </TooltipTrigger>
          <TooltipContent side="bottom">版本历史</TooltipContent>
        </Tooltip>
      )}
      {!isReadMode && (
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
      )}
    </div>
  );
}
