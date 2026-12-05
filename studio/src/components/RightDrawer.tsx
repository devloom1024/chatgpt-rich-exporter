import { useMemo, useState } from "react";
import {
  Archive,
  ChevronDown,
  ChevronRight,
  FilePlus2,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  Upload,
  X
} from "lucide-react";
import type {
  Block,
  LessonBlock,
  Message,
  SourceConversation,
  TextbookDocument
} from "@core/contracts";
import { extractMessageTitle } from "@core/bundle";
import { renderMarkdown } from "@core/render";
import { Badge, Button, Input, Textarea } from "./ui";

type RightDrawerProps = {
  tab: "sources" | "editor";
  onChangeTab: (tab: "sources" | "editor") => void;
  onClose: () => void;
  sources: SourceConversation[];
  allBooks: TextbookDocument[];
  currentBook: TextbookDocument;
  activeLessonId: string | null;
  activeChapterId: string | null;
  editingBlock?: { lessonId: string; block: LessonBlock };
  onTriggerImport: () => void;
  onOpenQuickInit: () => void;
  onExportSourcesPack: () => void;
  onQuickCreateChapterFromSource: (source: SourceConversation) => void;
  onDeleteSource: (sourceId: string) => void;
  onAddMessageToCurrentLesson: (source: SourceConversation, messageId: string) => void;
  onAddMessageAsNewLesson: (source: SourceConversation, messageId: string) => void;
  onUpdateMarkdownBlock: (lessonId: string, blockId: string, title: string | undefined, markdown: string) => void;
  onUpdateMessageRefBlocks: (lessonId: string, blockId: string, blocks: Block[] | undefined) => void;
  onResetBlockExclusions: (lessonId: string, blockId: string) => void;
};

function messageToMarkdown(message: Message): string {
  return renderMarkdown([message]).replace(/^## (?:user|assistant|system|未知角色)\n\n/, "").trim();
}

export function RightDrawer({
  tab,
  onChangeTab,
  onClose,
  sources,
  allBooks,
  currentBook,
  activeLessonId,
  editingBlock,
  onTriggerImport,
  onOpenQuickInit,
  onExportSourcesPack,
  onQuickCreateChapterFromSource,
  onDeleteSource,
  onAddMessageToCurrentLesson,
  onAddMessageAsNewLesson,
  onUpdateMarkdownBlock,
  onUpdateMessageRefBlocks,
  onResetBlockExclusions
}: RightDrawerProps) {
  const [search, setSearch] = useState("");
  const [expandedSourceIds, setExpandedSourceIds] = useState<Record<string, boolean>>({});

  const citedInCurrentBook = useMemo(() => {
    const set = new Set<string>();
    for (const ch of currentBook.chapters) {
      for (const l of ch.lessons) {
        for (const b of l.blocks) {
          if (b.kind === "message-ref") set.add(`${b.conversationId}::${b.messageId}`);
        }
      }
    }
    return set;
  }, [currentBook]);

  const referenceCountBySource = useMemo(() => {
    const map = new Map<string, number>();
    for (const b of allBooks) {
      const seenInBook = new Set<string>();
      for (const ch of b.chapters) {
        for (const l of ch.lessons) {
          for (const blk of l.blocks) {
            if (blk.kind === "message-ref") seenInBook.add(blk.conversationId);
          }
        }
      }
      for (const srcId of seenInBook) map.set(srcId, (map.get(srcId) || 0) + 1);
    }
    return map;
  }, [allBooks]);

  const filteredSources = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return sources;
    return sources.filter((s) =>
      (s.document.title || "").toLowerCase().includes(q)
      || s.document.messages.some((m) => extractMessageTitle(m).toLowerCase().includes(q))
    );
  }, [sources, search]);

  const toggleExpand = (id: string) => {
    setExpandedSourceIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  // Resolve editing block source message if in editor tab
  const editingSourceMsg = useMemo(() => {
    if (!editingBlock || editingBlock.block.kind !== "message-ref") return undefined;
    const { conversationId, messageId } = editingBlock.block;
    const src = sources.find((s) => s.id === conversationId);
    return src?.document.messages.find((m) => m.id === messageId);
  }, [editingBlock, sources]);

  const editingIsDil = Boolean(editingSourceMsg?.interactive?.kind === "dil" && editingSourceMsg.interactive.code);

  return (
    <aside className="flex h-full w-90 shrink-0 flex-col border-l border-border bg-card/80">
      {/* Drawer header tabs */}
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border px-3 py-2">
        <div className="flex items-center gap-1 rounded-full bg-muted p-0.5">
          <button
            type="button"
            onClick={() => onChangeTab("sources")}
            className={`cursor-pointer rounded-full px-3 py-1 text-xs font-medium transition-colors ${
              tab === "sources" ? "bg-background text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground"
            }`}
          >
            全局素材库 ({sources.length})
          </button>
          <button
            type="button"
            onClick={() => onChangeTab("editor")}
            className={`cursor-pointer rounded-full px-3 py-1 text-xs font-medium transition-colors ${
              tab === "editor" ? "bg-background text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground"
            }`}
          >
            块编辑器
          </button>
        </div>
        <button
          type="button"
          onClick={onClose}
          title="收起右侧抽屉"
          aria-label="收起右侧抽屉"
          className="cursor-pointer rounded-lg p-1 text-muted-foreground hover:bg-secondary hover:text-foreground"
        >
          <X className="size-4" />
        </button>
      </div>

      {/* Tab A: Global Source Library */}
      {tab === "sources" && (
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="shrink-0 space-y-2 border-b border-border p-3">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2 size-3.5 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="搜索素材会话或消息标题…"
                className="w-full pl-8"
              />
            </div>
            <div className="flex items-center gap-1.5">
              <Button variant="default" size="sm" className="flex-1 gap-1" onClick={onTriggerImport}>
                <Upload className="size-3.5" />
                <span>导入会话</span>
              </Button>
              <Button variant="secondary" size="sm" className="flex-1 gap-1" disabled={!sources.length} onClick={onOpenQuickInit}>
                <Sparkles className="size-3.5" />
                <span>批量生成</span>
              </Button>
              {sources.length > 0 && (
                <Button variant="outline" size="sm" className="gap-1 px-2.5" onClick={onExportSourcesPack} title="备份导出全局素材库为源包">
                  <Archive className="size-3.5" />
                </Button>
              )}
            </div>
          </div>

          <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto p-3">
            {filteredSources.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-border px-4 py-10 text-center text-xs text-muted-foreground">
                {sources.length === 0
                  ? "素材库为空。导入的会话只会存入这里，不会自动打乱教材目录。"
                  : "没有匹配的素材会话"}
              </div>
            ) : (
              filteredSources.map((src) => {
                const expanded = Boolean(expandedSourceIds[src.id]);
                const refBooks = referenceCountBySource.get(src.id) || 0;
                const selectedSet = src.selectedMessageIds?.length ? new Set(src.selectedMessageIds) : null;

                return (
                  <div key={src.id} className="rounded-2xl border border-border bg-background/80">
                    <div className="p-3">
                      <div className="flex items-start justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => toggleExpand(src.id)}
                          className="min-w-0 flex-1 cursor-pointer text-left"
                        >
                          <div className="flex items-center gap-1.5">
                            <span className="text-muted-foreground">
                              {expanded ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
                            </span>
                            <span className="truncate text-xs font-semibold text-foreground">
                              {src.document.title || src.id}
                            </span>
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10.5px] text-muted-foreground">
                            <span>{src.document.messages.length} 条消息</span>
                            {selectedSet && <span>· 插件已选 {selectedSet.size} 条</span>}
                            {refBooks > 0 && <span>· 被 {refBooks} 本教材引用</span>}
                          </div>
                        </button>
                      </div>

                      <div className="mt-2.5 flex items-center gap-1.5">
                        <Button
                          variant="secondary"
                          size="sm"
                          className="h-6 flex-1 px-2 text-[11px]"
                          onClick={() => toggleExpand(src.id)}
                        >
                          {expanded ? "收起消息" : "展开挑选消息"}
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-6 gap-1 px-2 text-[11px]"
                          onClick={() => onQuickCreateChapterFromSource(src)}
                          title="将此会话一键生成为当前教材的新章节"
                        >
                          <Sparkles className="size-3" />
                          <span>转为新章</span>
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-6 px-1.5 text-destructive hover:bg-destructive/10 hover:text-destructive"
                          title="删除此素材"
                          onClick={() => {
                            if (refBooks > 0 && !window.confirm(`此会话正被 ${refBooks} 本教材引用，删除后对应引用块将失效，确定删除吗？`)) {
                              return;
                            }
                            onDeleteSource(src.id);
                          }}
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      </div>
                    </div>

                    {expanded && (
                      <div className="space-y-1 border-t border-border/70 p-2">
                        {src.document.messages.map((msg, idx) => {
                          const isCited = citedInCurrentBook.has(`${src.id}::${msg.id}`);
                          const isPicked = selectedSet ? selectedSet.has(msg.id) : false;
                          const title = extractMessageTitle(msg).slice(0, 48);

                          return (
                            <div
                              key={msg.id}
                              className="rounded-xl border border-transparent bg-card/80 p-2 text-xs hover:border-border"
                            >
                              <div className="flex items-center justify-between gap-1.5">
                                <div className="flex items-center gap-1 text-[10.5px] text-muted-foreground">
                                  <span className="font-mono">#{idx + 1}</span>
                                  <span className={msg.role === "assistant" ? "font-medium text-foreground" : ""}>
                                    {msg.role === "user" ? "你" : "ChatGPT"}
                                  </span>
                                  {isPicked && <Badge className="px-1.5 py-0 text-[9.5px]">原勾选</Badge>}
                                  {isCited && (
                                    <Badge className="border-emerald-500/20 bg-emerald-500/10 px-1.5 py-0 text-[9.5px] text-emerald-700 dark:text-emerald-300">
                                      已引用
                                    </Badge>
                                  )}
                                </div>
                              </div>
                              <div className="mt-1 line-clamp-2 text-[11.5px] text-foreground">{title}</div>
                              <div className="mt-1.5 flex items-center gap-1.5">
                                <Button
                                  variant="secondary"
                                  size="sm"
                                  className="h-6 flex-1 gap-1 px-2 text-[10.5px]"
                                  disabled={!activeLessonId}
                                  onClick={() => onAddMessageToCurrentLesson(src, msg.id)}
                                  title={activeLessonId ? "将此消息追加为当前讲的一个内容块" : "请先在左侧选择或新建一讲"}
                                >
                                  <Plus className="size-3" />
                                  <span>加入本讲</span>
                                </Button>
                                <Button
                                  variant="outline"
                                  size="sm"
                                  className="h-6 flex-1 gap-1 px-2 text-[10.5px]"
                                  onClick={() => onAddMessageAsNewLesson(src, msg.id)}
                                >
                                  <FilePlus2 className="size-3" />
                                  <span>独立建讲</span>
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
        </div>
      )}

      {/* Tab B: Live Block Editor */}
      {tab === "editor" && (
        <div className="flex min-h-0 flex-1 flex-col p-4">
          {!editingBlock ? (
            <div className="flex flex-1 flex-col items-center justify-center text-center text-xs text-muted-foreground">
              <p>点击中间画布任意内容块右上角的「编辑」</p>
              <p className="mt-1 text-[11px]">支持实时改写 Markdown 正文，改动即时同步到左侧预览</p>
            </div>
          ) : editingBlock.block.kind === "markdown" ? (
            <div className="flex min-h-0 flex-1 flex-col space-y-3">
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-muted-foreground" htmlFor="note-title-input">
                  笔记小标题（可选）
                </label>
                <Input
                  id="note-title-input"
                  value={editingBlock.block.title || ""}
                  onChange={(e) => onUpdateMarkdownBlock(
                    editingBlock.lessonId,
                    editingBlock.block.id,
                    e.target.value || undefined,
                    editingBlock.block.kind === "markdown" ? editingBlock.block.markdown : ""
                  )}
                  placeholder="例如：本讲导语 / 课后思考"
                  className="w-full"
                />
              </div>
              <div className="flex min-h-0 flex-1 flex-col space-y-1">
                <span className="text-[11px] font-medium text-muted-foreground">Markdown 内容（实时同步）</span>
                <div className="min-h-0 flex-1 overflow-hidden rounded-xl border border-input bg-background">
                  <Textarea
                    value={editingBlock.block.markdown}
                    onChange={(e) => onUpdateMarkdownBlock(
                      editingBlock.lessonId,
                      editingBlock.block.id,
                      editingBlock.block.kind === "markdown" ? editingBlock.block.title : undefined,
                      e.target.value
                    )}
                    aria-label="编辑笔记 Markdown"
                    spellCheck={false}
                    className="p-3 text-xs leading-5"
                  />
                </div>
              </div>
            </div>
          ) : (
            <div className="flex min-h-0 flex-1 flex-col space-y-3">
              <div className="rounded-xl border border-border bg-background/80 p-3 text-xs space-y-1.5">
                <div className="font-semibold text-foreground">引用来源信息</div>
                <div className="text-[11px] text-muted-foreground">
                  会话：{(() => {
                    const convId = editingBlock.block.conversationId;
                    return sources.find((s) => s.id === convId)?.document.title || convId;
                  })()}
                </div>
                {(editingBlock.block.excludedSegments?.length ?? 0) > 0 && (
                  <div className="flex items-center justify-between pt-1">
                    <span className="text-[11px] text-destructive">
                      已裁剪 {editingBlock.block.excludedSegments!.length} 个段落
                    </span>
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-6 gap-1 px-2 text-[11px]"
                      onClick={() => onResetBlockExclusions(editingBlock.lessonId, editingBlock.block.id)}
                    >
                      <RotateCcw className="size-3" />
                      <span>恢复裁剪</span>
                    </Button>
                  </div>
                )}
              </div>

              {editingIsDil ? (
                <div className="rounded-xl border border-border bg-muted/40 p-3.5 text-xs leading-5 text-muted-foreground">
                  该内容块包含 ChatGPT 交互式 DIL 实验组件。请直接在中间画布悬停并点击段落或卡片右上角的剔除按钮进行非破坏性裁剪；如需重排，可直接调整块顺序或补充手写导语块。
                </div>
              ) : editingSourceMsg ? (
                <div className="flex min-h-0 flex-1 flex-col space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-medium text-muted-foreground">
                      改写正文（不影响素材库原文）
                    </span>
                    {editingBlock.block.editedBlocks && (
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-6 gap-1 px-2 text-[11px]"
                        onClick={() => onUpdateMessageRefBlocks(editingBlock.lessonId, editingBlock.block.id, undefined)}
                      >
                        <RotateCcw className="size-3" />
                        <span>恢复原文</span>
                      </Button>
                    )}
                  </div>
                  <div className="min-h-0 flex-1 overflow-hidden rounded-xl border border-input bg-background">
                    <Textarea
                      value={messageToMarkdown({
                        ...editingSourceMsg,
                        blocks: editingBlock.block.editedBlocks || editingSourceMsg.blocks
                      })}
                      onChange={(e) => onUpdateMessageRefBlocks(
                        editingBlock.lessonId,
                        editingBlock.block.id,
                        [{ type: "markdown", value: e.target.value }]
                      )}
                      aria-label="改写消息 Markdown"
                      spellCheck={false}
                      className="p-3 text-xs leading-5"
                    />
                  </div>
                </div>
              ) : (
                <div className="text-xs text-destructive">无法定位原始消息</div>
              )}
            </div>
          )}
        </div>
      )}
    </aside>
  );
}
