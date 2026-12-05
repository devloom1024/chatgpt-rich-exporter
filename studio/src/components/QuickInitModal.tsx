import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Sparkles, X } from "lucide-react";
import type { LessonInitStrategy, SourceConversation, SourceSortOrder } from "@core/contracts";
import { sortSources } from "@core/textbook";
import { Button } from "./ui";

type QuickInitModalProps = {
  sources: SourceConversation[];
  initialSelectedIds?: string[];
  onConfirm: (selectedOrderedSources: SourceConversation[], options: {
    strategy: LessonInitStrategy;
    useSelectedOnly: boolean;
  }) => void;
  onClose: () => void;
};

export function QuickInitModal({
  sources,
  initialSelectedIds,
  onConfirm,
  onClose
}: QuickInitModalProps) {
  const [sortOrder, setSortOrder] = useState<SourceSortOrder>("selection");
  const [orderedIds, setOrderedIds] = useState<string[]>(() => sources.map((s) => s.id));
  const [selectedIds, setSelectedIds] = useState<string[]>(() =>
    initialSelectedIds?.length ? initialSelectedIds : sources.map((s) => s.id)
  );
  const [strategy, setStrategy] = useState<LessonInitStrategy>("assistant-per-lesson");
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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-xs" onClick={onClose}>
      <div
        className="flex max-h-[85vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
          <div>
            <h2 className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
              <Sparkles className="size-4" />
              <span>从素材库快速生成章节</span>
            </h2>
            <p className="mt-0.5 text-[11px] text-muted-foreground">
              选定会话顺序与建讲方式，一键铺出初始章节目录，后续可任意拖拽拆分与精修
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="关闭" className="cursor-pointer rounded-lg p-1 text-muted-foreground hover:bg-secondary">
            <X className="size-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4 text-xs">
          {/* Step 1: Select & Order Sources */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-foreground">1. 选择素材会话并确定顺序 ({selectedIds.length}/{sources.length})</span>
              <div className="flex items-center gap-1 rounded-full bg-muted p-0.5 text-[10.5px]">
                {([
                  ["selection", "手动顺序"],
                  ["natural-title", "标题编号"],
                  ["created-time", "时间顺序"]
                ] as const).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setSortOrder(key)}
                    className={`cursor-pointer rounded-full px-2 py-0.5 font-medium transition-colors ${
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
                return (
                  <div
                    key={src.id}
                    className="flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 hover:bg-secondary/60"
                  >
                    <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleSelect(src.id)}
                        className="accent-primary"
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
                        aria-label="上移"
                        className="cursor-pointer rounded p-1 text-muted-foreground hover:bg-background hover:text-foreground disabled:opacity-30"
                      >
                        <ArrowUp className="size-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === displayedSources.length - 1}
                        onClick={() => moveSource(idx, 1)}
                        aria-label="下移"
                        className="cursor-pointer rounded p-1 text-muted-foreground hover:bg-background hover:text-foreground disabled:opacity-30"
                      >
                        <ArrowDown className="size-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Step 2: Lesson Strategy */}
          <div className="space-y-2">
            <div className="font-semibold text-foreground">2. 每个会话如何切分为「讲（Lesson）」？</div>
            <div className="space-y-1.5">
              {([
                ["assistant-per-lesson", "每条助手回复建 1 讲（推荐）", "自动跳过用户提问 prompt，以每条 ChatGPT 回复的主标题独立建讲"],
                ["qa-pair-per-lesson", "一问一答配对建 1 讲", "将相邻的「提问 + 回复」合并为同一讲中的 2 个内容块"],
                ["whole-session-one-lesson", "整个会话合并为 1 讲", "适合整个会话都在反复打磨同一节课，将全部内容块放入同一讲"]
              ] as const).map(([key, title, desc]) => (
                <label
                  key={key}
                  className={`flex cursor-pointer items-start gap-2.5 rounded-xl border p-2.5 transition-colors ${
                    strategy === key ? "border-primary bg-secondary/50" : "border-border hover:bg-secondary/30"
                  }`}
                >
                  <input
                    type="radio"
                    name="lesson-strategy"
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
          </div>

          <label className="flex cursor-pointer items-center justify-between rounded-xl border border-border bg-background/60 px-3 py-2">
            <span className="text-foreground">若插件导入时已勾选部分消息，优先仅使用已勾选消息</span>
            <input
              type="checkbox"
              checked={useSelectedOnly}
              onChange={(e) => setUseSelectedOnly(e.target.checked)}
              className="accent-primary"
            />
          </label>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-border px-5 py-3">
          <Button variant="ghost" onClick={onClose}>取消</Button>
          <Button disabled={!selectedIds.length} onClick={handleConfirm}>
            生成并追加到当前教材
          </Button>
        </div>
      </div>
    </div>
  );
}
