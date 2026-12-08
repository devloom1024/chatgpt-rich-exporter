import { useMemo, useState } from "react";
import {
  Archive,
  ExternalLink,
  FilePlus2,
  FolderKanban,
  Library,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Upload
} from "lucide-react";
import type { SourceConversation, StudioProject } from "@core/contracts";
import { extractMessageTitle } from "@core/bundle";
import { ConversationPreview } from "@runtime/ConversationPreview";
import { hydrateDocumentWithAssets } from "../loaders/importer";
import { isDesktopRuntime, openExternalUrl } from "../storage/studio-db";
import { Badge } from "@ui/badge";
import { Button } from "@ui/button";
import { Input } from "@ui/input";
import { ConfirmDialog } from "../components/ConfirmDialog";

type SourcesViewProps = {
  macDesktop: boolean;
  sources: SourceConversation[];
  projects: StudioProject[];
  activeProject: StudioProject | null;
  activePageId: string | null;
  selectedSourceId?: string;
  assetUrlMap: Record<string, string>;
  onSelectSource: (sourceId: string) => void;
  onTriggerImport: () => void;
  onExportSourcesPack: () => void;
  onCreateProjectFromSource: (source: SourceConversation) => void;
  onAppendSourceToActiveProject: (source: SourceConversation) => void;
  onDeleteSource: (sourceId: string) => void;
  onOpenProject: (projectId: string) => void;
  onAddMessageToActivePage: (source: SourceConversation, messageId: string) => void;
  onAddMessageAsNewPage: (source: SourceConversation, messageId: string) => void;
};

type SourceFilter = "all" | "unused" | "picked";
type MessageFilter = "all" | "assistant" | "picked";

export function SourcesView({
  macDesktop,
  sources,
  projects,
  activeProject,
  activePageId,
  selectedSourceId,
  assetUrlMap,
  onSelectSource,
  onTriggerImport,
  onExportSourcesPack,
  onCreateProjectFromSource,
  onAppendSourceToActiveProject,
  onDeleteSource,
  onOpenProject,
  onAddMessageToActivePage,
  onAddMessageAsNewPage
}: SourcesViewProps) {
  const [search, setSearch] = useState("");
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>("all");
  const [messageFilter, setMessageFilter] = useState<MessageFilter>("all");
  const [pendingDelete, setPendingDelete] = useState<{ source: SourceConversation; refCount: number } | null>(null);

  const referencingProjectsBySource = useMemo(() => {
    const map = new Map<string, StudioProject[]>();
    for (const proj of projects) {
      const seen = new Set<string>();
      for (const sec of proj.sections) {
        for (const p of sec.pages) {
          for (const blk of p.blocks) {
            if (blk.origin?.conversationId) seen.add(blk.origin.conversationId);
          }
        }
      }
      for (const srcId of seen) {
        const list = map.get(srcId) || [];
        list.push(proj);
        map.set(srcId, list);
      }
    }
    return map;
  }, [projects]);

  const citedMessagesInActiveProject = useMemo(() => {
    const set = new Set<string>();
    if (!activeProject) return set;
    for (const sec of activeProject.sections) {
      for (const p of sec.pages) {
        for (const b of p.blocks) {
          if (b.origin) set.add(`${b.origin.conversationId}::${b.origin.messageId}`);
        }
      }
    }
    return set;
  }, [activeProject]);

  const filteredSources = useMemo(() => {
    const q = search.trim().toLowerCase();
    return sources.filter((s) => {
      const refCount = referencingProjectsBySource.get(s.id)?.length || 0;
      if (sourceFilter === "unused" && refCount > 0) return false;
      if (sourceFilter === "picked" && !(s.selectedMessageIds && s.selectedMessageIds.length > 0)) return false;
      if (!q) return true;
      return (
        (s.document.title || "").toLowerCase().includes(q) ||
        s.document.messages.some((m) => extractMessageTitle(m).toLowerCase().includes(q))
      );
    });
  }, [sources, search, sourceFilter, referencingProjectsBySource]);

  const activeSource = useMemo(() => {
    if (selectedSourceId) {
      const exact = sources.find((s) => s.id === selectedSourceId);
      if (exact) return exact;
    }
    return filteredSources[0] || sources[0] || null;
  }, [selectedSourceId, filteredSources, sources]);

  const activeRefProjects = activeSource ? (referencingProjectsBySource.get(activeSource.id) || []) : [];
  const activeSelectedSet = useMemo(
    () => (activeSource?.selectedMessageIds?.length ? new Set(activeSource.selectedMessageIds) : null),
    [activeSource]
  );

  const displayedMessages = useMemo(() => {
    if (!activeSource) return [];
    return activeSource.document.messages.filter((msg) => {
      if (messageFilter === "assistant" && msg.role !== "assistant") return false;
      if (messageFilter === "picked" && (!activeSelectedSet || !activeSelectedSet.has(msg.id))) return false;
      return true;
    });
  }, [activeSource, messageFilter, activeSelectedSet]);

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      {/* Top Header (unified h-10 matching Left Rail & ProjectsTabBar) */}
      <header className={`wails-drag-bar flex h-10 shrink-0 items-center justify-between gap-3 border-b border-border bg-sidebar pr-4 ${macDesktop ? "pl-9" : "pl-5"}`}>
        <div className="flex min-w-0 items-center gap-2.5">
          <h1 className="truncate text-sm font-semibold text-foreground">全局素材库</h1>
          <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
            {sources.length} 个会话
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {sources.length > 0 && (
            <Button
              variant="outline"
              size="sm"
              className="h-7 gap-1.5 rounded-full px-3 text-xs"
              onClick={onExportSourcesPack}
            >
              <Archive className="size-3.5" aria-hidden="true" />
              <span>备份全库 (-source.zip)</span>
            </Button>
          )}
          <Button
            size="sm"
            className="h-7 gap-1.5 rounded-full px-3 text-xs"
            onClick={onTriggerImport}
          >
            <Upload className="size-3.5" aria-hidden="true" />
            <span>导入会话</span>
          </Button>
        </div>
      </header>

      {/* Body: Master-Detail Split */}
      {sources.length === 0 ? (
        <div className="flex min-h-0 flex-1 items-center justify-center overflow-y-auto px-6 py-16">
          <div className="max-w-md rounded-3xl border border-dashed border-border bg-card/70 px-8 py-12 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-border bg-background text-foreground shadow-xs">
              <Library className="size-6 stroke-[1.6]" aria-hidden="true" />
            </div>
            <h2 className="mt-4 text-base font-semibold text-foreground">全局素材库为空</h2>
            <p className="mt-2 text-xs leading-6 text-muted-foreground">
              从 Chrome 扩展直接推送，或将导出的 <code className="rounded bg-muted px-1 py-0.5 font-mono">-source.zip</code> / <code className="rounded bg-muted px-1 py-0.5 font-mono">.json</code> 拖入窗口。素材会以只读归档形式永久保存，供任意项目复用与溯源恢复。
            </p>
            <Button className="mt-5 gap-1.5" onClick={onTriggerImport}>
              <Upload className="size-3.5" aria-hidden="true" />
              <span>导入第一个会话</span>
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 overflow-hidden">
          {/* Left Master Pane */}
          <aside
            aria-label="素材会话列表"
            className="flex h-full w-80 shrink-0 flex-col border-r border-border bg-card/50"
          >
            <div className="space-y-2 border-b border-border p-3">
              <search className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-2 size-3.5 text-muted-foreground" aria-hidden="true" />
                <Input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="搜索会话标题或消息…"
                  aria-label="搜索素材会话"
                  className="h-8 w-full pl-8 text-xs"
                />
              </search>
              <div className="flex items-center gap-1" role="group" aria-label="筛选素材">
                {([
                  ["all", "全部"],
                  ["unused", "未引用"],
                  ["picked", "含原勾选"]
                ] as const).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={sourceFilter === key}
                    onClick={() => setSourceFilter(key)}
                    className={`flex-1 cursor-pointer rounded-lg py-1 text-[11px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-ring ${
                      sourceFilter === key
                        ? "bg-secondary text-foreground"
                        : "text-muted-foreground hover:bg-secondary/50 hover:text-foreground"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="studio-scroll-region min-h-0 flex-1 space-y-1.5 overflow-y-auto p-2.5">
              {filteredSources.length === 0 ? (
                <p className="px-3 py-8 text-center text-xs text-muted-foreground">没有匹配的素材会话</p>
              ) : (
                filteredSources.map((src) => {
                  const isActive = activeSource?.id === src.id;
                  const refCount = referencingProjectsBySource.get(src.id)?.length || 0;
                  const pickedCount = src.selectedMessageIds?.length || 0;

                  return (
                    <button
                      key={src.id}
                      type="button"
                      aria-current={isActive ? "true" : undefined}
                      onClick={() => onSelectSource(src.id)}
                      className={`w-full cursor-pointer rounded-xl border px-3 py-2.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-ring ${
                        isActive
                          ? "border-primary/40 bg-secondary text-foreground shadow-[inset_2px_0_0_0_var(--color-primary)]"
                          : "border-transparent bg-background/60 text-foreground/90 hover:border-border hover:bg-secondary/50"
                      }`}
                    >
                      <div className="line-clamp-2 text-xs font-semibold leading-4.5">
                        {src.document.title || src.id}
                      </div>
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[10.5px] text-muted-foreground">
                        <span>{src.document.messages.length} 条消息</span>
                        {pickedCount > 0 && <span>· 原选 {pickedCount}</span>}
                        {refCount > 0 ? (
                          <span className="text-emerald-700 dark:text-emerald-300">· 已用于 {refCount} 项目</span>
                        ) : (
                          <span>· 未引用</span>
                        )}
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </aside>

          {/* Right Detail Pane */}
          <section className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-background">
            {!activeSource ? (
              <div className="flex flex-1 items-center justify-center text-xs text-muted-foreground">
                在左侧选择一个会话以完整阅读与分拣
              </div>
            ) : (
              <>
                {/* Sticky Detail Header */}
                <div className="shrink-0 border-b border-border bg-card/80 px-6 py-4">
                  <div className="mx-auto max-w-4xl space-y-3">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1 space-y-1">
                        <h2 className="text-base font-bold text-foreground">
                          {activeSource.document.title || activeSource.id}
                        </h2>
                        <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                          <span>共 {activeSource.document.messages.length} 条消息</span>
                          {activeSelectedSet && <span>· 原插件勾选 {activeSelectedSet.size} 条</span>}
                          <span>· 导入于 {new Date(activeSource.importedAt).toLocaleString()}</span>
                          {activeSource.document.sourceUrl && /^https?:\/\//i.test(activeSource.document.sourceUrl) && (
                            <a
                              href={activeSource.document.sourceUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={(e) => {
                                if (isDesktopRuntime()) {
                                  e.preventDefault();
                                  void openExternalUrl(activeSource.document.sourceUrl);
                                }
                              }}
                              className="inline-flex items-center gap-1 text-foreground/80 underline-offset-2 hover:underline"
                            >
                              <span>原始对话</span>
                              <ExternalLink className="size-3" aria-hidden="true" />
                            </a>
                          )}
                        </div>
                      </div>

                      <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                        <Button
                          size="sm"
                          className="h-7 gap-1.5 rounded-full px-3 text-xs"
                          onClick={() => onCreateProjectFromSource(activeSource)}
                        >
                          <Sparkles className="size-3.5" aria-hidden="true" />
                          <span>以此创建新项目</span>
                        </Button>
                        {activeProject && (
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-7 gap-1.5 rounded-full px-3 text-xs"
                            onClick={() => onAppendSourceToActiveProject(activeSource)}
                            title={`追加生成到《${activeProject.title}》`}
                          >
                            <Plus className="size-3.5" aria-hidden="true" />
                            <span>追加到当前项目</span>
                          </Button>
                        )}
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-7 w-7 rounded-full px-0 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                          onClick={() => setPendingDelete({ source: activeSource, refCount: activeRefProjects.length })}
                          title="删除此原始素材"
                          aria-label="删除此原始素材"
                        >
                          <Trash2 className="size-3.5" aria-hidden="true" />
                        </Button>
                      </div>
                    </div>

                    {/* Referenced projects + Message Filter */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                        <span className="text-muted-foreground">关联项目：</span>
                        {activeRefProjects.length === 0 ? (
                          <span className="text-muted-foreground/80">暂未被任何项目引用</span>
                        ) : (
                          activeRefProjects.map((proj) => (
                            <button
                              key={proj.id}
                              type="button"
                              onClick={() => onOpenProject(proj.id)}
                              className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-border bg-background px-2.5 py-0.5 font-medium text-foreground transition-colors hover:bg-secondary focus-visible:outline-2 focus-visible:outline-ring"
                            >
                              <FolderKanban className="size-3 text-muted-foreground" aria-hidden="true" />
                              <span>{proj.title}</span>
                            </button>
                          ))
                        )}
                      </div>

                      <div className="flex items-center gap-1 rounded-full border border-border bg-muted/60 p-0.5 text-[11px]" role="group" aria-label="筛选消息视图">
                        {([
                          ["all", "全部消息"],
                          ["assistant", "仅助手回复"],
                          ...(activeSelectedSet ? [["picked", `原勾选 (${activeSelectedSet.size})`]] : [])
                        ] as Array<[MessageFilter, string]>).map(([key, label]) => (
                          <button
                            key={key}
                            type="button"
                            aria-pressed={messageFilter === key}
                            onClick={() => setMessageFilter(key)}
                            className={`cursor-pointer rounded-full px-2.5 py-0.5 font-medium transition-colors focus-visible:outline-2 focus-visible:outline-ring ${
                              messageFilter === key
                                ? "bg-card text-foreground shadow-2xs"
                                : "text-muted-foreground hover:text-foreground"
                            }`}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>

                {/* High-Fidelity Message Stream */}
                <div className="studio-scroll-region min-h-0 flex-1 overflow-y-auto px-6 py-6">
                  <div className="mx-auto max-w-4xl space-y-4">
                    {displayedMessages.length === 0 ? (
                      <div className="rounded-2xl border border-dashed border-border bg-card/50 px-6 py-12 text-center text-xs text-muted-foreground">
                        当前筛选条件下没有消息
                      </div>
                    ) : (
                      displayedMessages.map((msg) => {
                        const origIndex = activeSource.document.messages.findIndex((m) => m.id === msg.id);
                        const isPicked = activeSelectedSet ? activeSelectedSet.has(msg.id) : false;
                        const isCitedInActive = citedMessagesInActiveProject.has(`${activeSource.id}::${msg.id}`);
                        const singleDoc = hydrateDocumentWithAssets({
                          ...activeSource.document,
                          title: "",
                          messages: [msg]
                        }, assetUrlMap);

                        return (
                          <article
                            key={msg.id}
                            className="rounded-2xl border border-border bg-card p-5 shadow-2xs"
                          >
                            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-border/70 pb-2.5">
                              <div className="flex items-center gap-2 text-xs">
                                <span className="rounded-md bg-muted px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">
                                  #{origIndex + 1}
                                </span>
                                <span className={`font-semibold ${msg.role === "assistant" ? "text-foreground" : "text-muted-foreground"}`}>
                                  {msg.role === "user" ? "你" : (msg.label || "ChatGPT")}
                                </span>
                                {isPicked && (
                                  <Badge className="px-1.5 py-0 text-[10px]">原勾选</Badge>
                                )}
                                {isCitedInActive && (
                                  <Badge className="border-emerald-500/20 bg-emerald-500/10 px-1.5 py-0 text-[10px] text-emerald-700 dark:text-emerald-300">
                                    已加入当前项目
                                  </Badge>
                                )}
                              </div>

                              {activeProject && (
                                <div className="flex items-center gap-1.5">
                                  <Button
                                    variant="secondary"
                                    size="sm"
                                    className="h-6 gap-1 rounded-full px-2.5 text-[11px]"
                                    disabled={!activePageId}
                                    onClick={() => onAddMessageToActivePage(activeSource, msg.id)}
                                    title={activePageId ? `拆解并追加到《${activeProject.title}》当前页` : "当前项目还没有页面"}
                                  >
                                    <Plus className="size-3" aria-hidden="true" />
                                    <span>加入当前页</span>
                                  </Button>
                                  <Button
                                    variant="outline"
                                    size="sm"
                                    className="h-6 gap-1 rounded-full px-2.5 text-[11px]"
                                    onClick={() => onAddMessageAsNewPage(activeSource, msg.id)}
                                    title={`在《${activeProject.title}》中独立建页`}
                                  >
                                    <FilePlus2 className="size-3" aria-hidden="true" />
                                    <span>在当前项目建页</span>
                                  </Button>
                                </div>
                              )}
                            </div>

                            <div className="studio-block-preview">
                              <ConversationPreview doc={singleDoc} compact />
                            </div>
                          </article>
                        );
                      })
                    )}
                  </div>
                </div>
              </>
            )}
          </section>
        </div>
      )}

      <ConfirmDialog
        open={pendingDelete !== null}
        title="确认删除原始素材？"
        message={pendingDelete
          ? (pendingDelete.refCount > 0
            ? `此会话曾被导入到 ${pendingDelete.refCount} 个项目中。删除原始素材不会破坏项目里已拆解的内容，但将无法再「恢复原文」。确定删除吗？`
            : `确定从全局素材库永久删除《${pendingDelete.source.document.title || pendingDelete.source.id}》吗？`)
          : ""}
        confirmLabel="确认删除"
        cancelLabel="取消"
        destructive
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => {
          if (pendingDelete) onDeleteSource(pendingDelete.source.id);
          setPendingDelete(null);
        }}
      />
    </div>
  );
}
