import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Sparkles } from "lucide-react";
import type { PageInitStrategy, SourceConversation, SourceSortOrder } from "@core/contracts";
import { sortSources } from "@core/project";
import { Button } from "@refolio/ui/components/button";
import { Checkbox } from "@refolio/ui/components/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@refolio/ui/components/dialog";

type QuickInitModalProps = {
  sources: SourceConversation[];
  initialSelectedIds?: string[];
  mode?: "new-project" | "append-project";
  onConfirm: (selectedOrderedSources: SourceConversation[], options: {
    strategy: PageInitStrategy;
    useSelectedOnly: boolean;
  }) => void;
  onClose: () => void;
};

export function QuickInitModal({
  sources,
  initialSelectedIds,
  mode = "append-project",
  onConfirm,
  onClose
}: QuickInitModalProps) {
  const [sortOrder, setSortOrder] = useState<SourceSortOrder>("selection");
  const [orderedIds, setOrderedIds] = useState<string[]>(() => sources.map((s) => s.id));
  const [selectedIds, setSelectedIds] = useState<string[]>(() =>
    initialSelectedIds?.length ? initialSelectedIds : sources.map((s) => s.id)
  );
  const [strategy, setStrategy] = useState<PageInitStrategy>("assistant-per-page");
  const [useSelectedOnly, setUseSelectedOnly] = useState(true);

  const sourceMap = useMemo(() => new Map(sources.map((s) => [s.id, s])), [sources]);

  const displayedSources = useMemo(() => {
    const base = orderedIds.map((id) => sourceMap.get(id)).filter((s): s is SourceConversation => Boolean(s));
    return sortOrder === "selection" ? base : sortSources(base, sortOrder);
  }, [orderedIds, sourceMap, sortOrder]);

  const moveSource = (index: number, delta: number) => {
    const currentOrder = displayedSources.map((s) => s.id);
    const nextIdx = index + delta;
    if (nextIdx < 0 || nextIdx >= currentOrder.length) return;
    const [moved] = currentOrder.splice(index, 1);
    currentOrder.splice(nextIdx, 0, moved!);
    setSortOrder("selection");
    setOrderedIds(currentOrder);
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleConfirm = () => {
    const picked = displayedSources.filter((s) => selectedIds.includes(s.id));
    if (!picked.length) return;
    onConfirm(picked, { strategy, useSelectedOnly });
  };

  return (
    <Dialog open onOpenChange={(nextOpen) => { if (!nextOpen) onClose(); }}>
      <DialogContent className="flex max-h-[85vh] flex-col gap-0 overflow-hidden p-0 sm:max-w-lg">
        <DialogHeader className="border-b border-border px-5 py-3.5 pr-12">
          <DialogTitle className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
            <Sparkles className="size-4" aria-hidden="true" />
            <span>从素材库快速生成分组与页面</span>
          </DialogTitle>
          <DialogDescription className="text-[11px]">
            选定会话顺序与拆页方式，消息会自动拆解为可独立编辑的原子内容块
          </DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4 text-xs">
          {/* Step 1: Select & Order Sources */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-foreground">1. 选择素材会话并确定顺序 ({selectedIds.length}/{sources.length})</span>
              <div className="flex items-center gap-1 rounded-full bg-muted p-0.5 text-[10.5px]" role="group" aria-label="排序方式">
                {([
                  ["selection", "手动顺序"],
                  ["natural-title", "标题编号"],
                  ["created-time", "时间顺序"]
                ] as const).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={sortOrder === key}
                    onClick={() => setSortOrder(key)}
                    className={`cursor-pointer rounded-full px-2 py-0.5 font-medium transition-colors focus-visible:outline-2 focus-visible:outline-ring ${
                      sortOrder === key ? "bg-background text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="max-h-44 space-y-1 overflow-y-auto rounded-xl border border-border bg-background/60 p-2">
              {displayedSources.map((src, idx) => {
                const checked = selectedIds.includes(src.id);
                const checkboxId = `quick-init-src-${src.id}`;
                return (
                  <div
                    key={src.id}
                    className="flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 hover:bg-secondary/60"
                  >
                    <label htmlFor={checkboxId} className="flex min-w-0 flex-1 cursor-pointer items-center gap-2">
                      <Checkbox
                        id={checkboxId}
                        checked={checked}
                        onCheckedChange={() => toggleSelect(src.id)}
                      />
                      <span className="font-mono text-[10.5px] text-muted-foreground">{idx + 1}.</span>
                      <span className="truncate font-medium text-foreground">{src.document.title || src.id}</span>
                      <span className="shrink-0 text-[10.5px] text-muted-foreground">
                        ({src.selectedMessageIds?.length && useSelectedOnly
                          ? `${src.selectedMessageIds.length}/${src.document.messages.length}`
                          : src.document.messages.length}条)
                      </span>
                    </label>
                    <div className="flex shrink-0 items-center gap-0.5">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => moveSource(idx, -1)}
                        aria-label={`上移 ${src.document.title || src.id}`}
                        className="inline-flex min-h-6 min-w-6 cursor-pointer items-center justify-center rounded p-1 text-muted-foreground hover:bg-background hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-30"
                      >
                        <ArrowUp className="size-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === displayedSources.length - 1}
                        onClick={() => moveSource(idx, 1)}
                        aria-label={`下移 ${src.document.title || src.id}`}
                        className="inline-flex min-h-6 min-w-6 cursor-pointer items-center justify-center rounded p-1 text-muted-foreground hover:bg-background hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-30"
                      >
                        <ArrowDown className="size-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Step 2: Page Strategy */}
          <fieldset className="border-0 p-0">
            <legend className="mb-2.5 font-semibold text-foreground">2. 每个会话如何拆分为「页面（Page）」？</legend>
            <div className="space-y-1.5">
              {([
                ["assistant-per-page", "每条助手回复建 1 页（推荐）", "自动跳过用户提问 prompt，以每条 ChatGPT 回复的主标题独立建页并拆解为可编辑块"],
                ["qa-pair-per-page", "一问一答配对建 1 页", "将相邻的「提问 + 回复」合并到同一页，各自拆为可独立编辑的内容块"],
                ["whole-session-one-page", "整个会话合并为 1 页", "适合整个会话围绕同一主题展开，将全部内容块依次排入同一页面"]
              ] as const).map(([key, title, desc]) => (
                <label
                  key={key}
                  className={`flex cursor-pointer items-start gap-2.5 rounded-xl border p-2.5 transition-colors ${
                    strategy === key ? "border-primary bg-secondary/50" : "border-border hover:bg-secondary/30"
                  }`}
                >
                  <input
                    type="radio"
                    name="page-strategy"
                    checked={strategy === key}
                    onChange={() => setStrategy(key)}
                    className="mt-0.5 accent-primary"
                  />
                  <div>
                    <div className="font-medium text-foreground">{title}</div>
                    <div className="mt-0.5 text-[11px] text-muted-foreground">{desc}</div>
                  </div>
                </label>
              ))}
            </div>
          </fieldset>

          <label htmlFor="quick-init-selected-only" className="flex cursor-pointer items-center justify-between gap-2 rounded-xl border border-border bg-background/60 px-3 py-2">
            <span className="text-foreground">若插件导入时已勾选部分消息，优先仅使用已勾选消息</span>
            <Checkbox
              id="quick-init-selected-only"
              checked={useSelectedOnly}
              onCheckedChange={(checked) => setUseSelectedOnly(Boolean(checked))}
            />
          </label>
        </div>

        <DialogFooter className="mx-0 mb-0 rounded-b-xl border-t border-border bg-muted/40 px-5 py-3">
          <Button type="button" variant="ghost" onClick={onClose}>取消</Button>
          <Button type="button" autoFocus disabled={!selectedIds.length} onClick={handleConfirm}>
            {mode === "new-project" ? "创建新项目并生成" : "生成并追加到当前项目"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
