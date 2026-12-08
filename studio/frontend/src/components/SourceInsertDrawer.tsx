import { useMemo, useState } from "react";
import {
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
  FilePlus2,
  Library,
  Plus,
  Search,
  Sparkles,
  X
} from "lucide-react";
import type { SourceConversation, StudioProject } from "@core/contracts";
import { extractMessageTitle } from "@core/bundle";
import { Badge } from "@ui/badge";
import { Button } from "@ui/button";
import { Input } from "@ui/input";

type SourceInsertDrawerProps = {
  sources: SourceConversation[];
  currentProject: StudioProject;
  activePageId: string | null;
  onClose: () => void;
  onOpenFullLibrary: (sourceId?: string) => void;
  onQuickCreateSectionFromSource: (source: SourceConversation) => void;
  onAddMessageToCurrentPage: (source: SourceConversation, messageId: string) => void;
  onAddMessageAsNewPage: (source: SourceConversation, messageId: string) => void;
};

export function SourceInsertDrawer({
  sources,
  currentProject,
  activePageId,
  onClose,
  onOpenFullLibrary,
  onQuickCreateSectionFromSource,
  onAddMessageToCurrentPage,
  onAddMessageAsNewPage
}: SourceInsertDrawerProps) {
  const [search, setSearch] = useState("");
  const [expandedSourceIds, setExpandedSourceIds] = useState<Record<string, boolean>>({});

  const citedInCurrentProject = useMemo(() => {
    const set = new Set<string>();
    for (const sec of currentProject.sections) {
      for (const p of sec.pages) {
        for (const b of p.blocks) {
          if (b.origin) set.add(`${b.origin.conversationId}::${b.origin.messageId}`);
        }
      }
    }
    return set;
  }, [currentProject]);

  const filteredSources = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return sources;
    return sources.filter((s) =>
      (s.document.title || "").toLowerCase().includes(q) ||
      s.document.messages.some((m) => extractMessageTitle(m).toLowerCase().includes(q))
    );
  }, [sources, search]);

  const toggleExpand = (id: string) => {
    setExpandedSourceIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <aside
      aria-label="插入素材选择器"
      className="flex h-full w-88 shrink-0 flex-col border-l border-border bg-card/85"
    >
      {/* Header */}
      <div className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-border px-3.5">
        <div className="flex min-w-0 items-center gap-2">
          <Library className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span className="truncate text-xs font-semibold text-foreground">
            从素材库插入 ({sources.length})
          </span>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onOpenFullLibrary()}
            title="在全局素材库中完整阅读与管理"
            className="inline-flex h-6 cursor-pointer items-center gap-0.5 rounded-md px-1.5 text-[11px] font-medium text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
          >
            <span>完整素材库</span>
            <ArrowUpRight className="size-3" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={onClose}
            title="收起插入面板"
            aria-label="收起插入面板"
            className="inline-flex min-h-7 min-w-7 cursor-pointer items-center justify-center rounded-lg p-1 text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Search */}
      <div className="shrink-0 border-b border-border p-3">
        <search className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-2 size-3.5 text-muted-foreground" aria-hidden="true" />
          <Input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="搜索素材会话或消息标题…"
            aria-label="搜索要插入的素材"
            className="h-8 w-full pl-8 text-xs"
          />
        </search>
      </div>

      {/* Source list */}
      <div className="studio-scroll-region min-h-0 flex-1 space-y-2 overflow-y-auto p-3">
        {filteredSources.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border px-4 py-10 text-center text-xs text-muted-foreground">
            {sources.length === 0
              ? "素材库为空。拖入导出的 -source.zip 或 .json 即可在此挑选消息插入。"
              : "没有匹配的素材会话"}
          </div>
        ) : (
          filteredSources.map((src) => {
            const expanded = Boolean(expandedSourceIds[src.id]);
            const selectedSet = src.selectedMessageIds?.length ? new Set(src.selectedMessageIds) : null;

            return (
              <div key={src.id} className="rounded-2xl border border-border bg-background/80">
                <div className="flex items-start justify-between gap-2 p-2.5">
                  <button
                    type="button"
                    onClick={() => toggleExpand(src.id)}
                    aria-expanded={expanded}
                    title={expanded ? "收起消息列表" : "展开挑选消息"}
                    className="min-w-0 flex-1 cursor-pointer rounded text-left focus-visible:outline-2 focus-visible:outline-ring"
                  >
                    <div className="flex items-center gap-1.5">
                      <span className="shrink-0 text-muted-foreground">
                        {expanded ? <ChevronDown className="size-3.5" aria-hidden="true" /> : <ChevronRight className="size-3.5" aria-hidden="true" />}
                      </span>
                      <span className="truncate text-xs font-semibold text-foreground">
                        {src.document.title || src.id}
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 pl-5 text-[10.5px] text-muted-foreground">
                      <span>{src.document.messages.length} 条消息</span>
                      {selectedSet && <span>· 原选 {selectedSet.size}</span>}
                    </div>
                  </button>

                  <div className="flex shrink-0 items-center gap-0.5 pt-0.5">
                    <button
                      type="button"
                      onClick={() => onQuickCreateSectionFromSource(src)}
                      title="将此会话一键转为当前项目新分组"
                      aria-label={`将 ${src.document.title || src.id} 转为新分组`}
                      className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
                    >
                      <Sparkles className="size-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenFullLibrary(src.id)}
                      title="在素材库中完整阅读"
                      aria-label={`在素材库中查看 ${src.document.title || src.id}`}
                      className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
                    >
                      <ArrowUpRight className="size-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>

                {expanded && (
                  <div className="space-y-1 border-t border-border/70 p-2">
                    {src.document.messages.map((msg, idx) => {
                      const isCited = citedInCurrentProject.has(`${src.id}::${msg.id}`);
                      const isPicked = selectedSet ? selectedSet.has(msg.id) : false;
                      const title = extractMessageTitle(msg).slice(0, 64);

                      return (
                        <div
                          key={msg.id}
                          className="rounded-xl border border-transparent bg-card/80 p-2 text-xs hover:border-border"
                        >
                          <div className="flex items-center gap-1 text-[10.5px] text-muted-foreground">
                            <span className="font-mono">#{idx + 1}</span>
                            <span className={msg.role === "assistant" ? "font-medium text-foreground" : ""}>
                              {msg.role === "user" ? "你" : "ChatGPT"}
                            </span>
                            {isPicked && <Badge className="px-1.5 py-0 text-[9.5px]">原勾选</Badge>}
                            {isCited && (
                              <Badge className="border-emerald-500/20 bg-emerald-500/10 px-1.5 py-0 text-[9.5px] text-emerald-700 dark:text-emerald-300">
                                已加入
                              </Badge>
                            )}
                          </div>
                          <div className="mt-1 line-clamp-2 text-[11.5px] text-foreground">{title}</div>
                          <div className="mt-1.5 flex items-center gap-1.5">
                            <Button
                              variant="secondary"
                              size="sm"
                              className="h-6 flex-1 gap-1 px-2 text-[10.5px]"
                              disabled={!activePageId}
                              onClick={() => onAddMessageToCurrentPage(src, msg.id)}
                              title={activePageId ? "将此消息拆解为原子块并追加到当前页" : "请先在左侧选择或新建页面"}
                            >
                              <Plus className="size-3" aria-hidden="true" />
                              <span>加入本页</span>
                            </Button>
                            <Button
                              variant="outline"
                              size="sm"
                              className="h-6 flex-1 gap-1 px-2 text-[10.5px]"
                              onClick={() => onAddMessageAsNewPage(src, msg.id)}
                            >
                              <FilePlus2 className="size-3" aria-hidden="true" />
                              <span>独立建页</span>
                            </Button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
}
