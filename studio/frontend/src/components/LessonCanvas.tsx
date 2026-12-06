import { useMemo } from "react";
import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  Eye,
  EyeOff,
  FilePlus2,
  Library,
  Pencil,
  Plus,
  Scissors,
  Sparkles,
  Trash2,
  Upload
} from "lucide-react";
import type {
  LessonBlock,
  SourceConversation,
  TextbookChapter,
  TextbookDocument,
  TextbookLesson
} from "@core/contracts";
import {
  getLessonExclusions,
  materializeLessonDocument,
  resolveLessonBlockMessage
} from "@core/textbook";
import { ConversationPreview } from "@runtime/ConversationPreview";
import { hydrateDocumentWithAssets } from "../loaders/importer";
import { Badge, Button, Input } from "./ui";

type LessonCanvasProps = {
  mode: "lesson" | "book";
  book: TextbookDocument;
  activeChapter?: TextbookChapter;
  activeLesson?: TextbookLesson;
  activeBlockId: string | null;
  sidebarOpen: boolean;
  trimMode: boolean;
  sources: Record<string, SourceConversation>;
  assetUrlMap: Record<string, string>;
  hideExcludedBlocks: boolean;
  onToggleTrimMode: () => void;
  onToggleHideExcluded: () => void;
  onSelectLesson: (lessonId: string) => void;
  onRenameLesson: (lessonId: string, title: string) => void;
  onEditBlock: (lessonId: string, blockId: string) => void;
  onRemoveBlock: (lessonId: string, blockId: string) => void;
  onReorderBlock: (lessonId: string, fromIndex: number, toIndex: number) => void;
  onToggleSegment: (lessonId: string, blockId: string, segmentIndex: number) => void;
  onResetBlockExclusions: (lessonId: string, blockId: string) => void;
  onAddNoteToLesson: (lessonId: string) => void;
  onOpenSourcesDrawer: () => void;
  onAddFirstChapter: () => void;
  onOpenQuickInit: () => void;
  onTriggerImport: () => void;
};

const SOURCE_PILL_STYLES = [
  "bg-blue-500/10 text-blue-700 dark:text-blue-300 border-blue-500/20",
  "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/20",
  "bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/20",
  "bg-purple-500/10 text-purple-700 dark:text-purple-300 border-purple-500/20",
  "bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/20"
];

export function LessonCanvas({
  mode,
  book,
  activeChapter,
  activeLesson,
  activeBlockId,
  sidebarOpen,
  trimMode,
  sources,
  assetUrlMap,
  hideExcludedBlocks,
  onToggleTrimMode,
  onToggleHideExcluded,
  onSelectLesson,
  onRenameLesson,
  onEditBlock,
  onRemoveBlock,
  onReorderBlock,
  onToggleSegment,
  onResetBlockExclusions,
  onAddNoteToLesson,
  onOpenSourcesDrawer,
  onAddFirstChapter,
  onOpenQuickInit,
  onTriggerImport
}: LessonCanvasProps) {
  const sourceList = useMemo(() => Object.values(sources), [sources]);
  const sourceColorMap = useMemo(() => {
    const map = new Map<string, string>();
    sourceList.forEach((s, idx) => map.set(s.id, SOURCE_PILL_STYLES[idx % SOURCE_PILL_STYLES.length]!));
    return map;
  }, [sourceList]);

  // Empty textbook welcome canvas
  const totalLessons = book.chapters.reduce((n, c) => n + c.lessons.length, 0);
  if (totalLessons === 0) {
    return (
      <section className="flex min-h-0 flex-1 flex-col items-center justify-center overflow-y-auto px-6 py-16 text-center">
        <div className="max-w-lg space-y-4">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-border bg-card text-foreground shadow-xs">
            <BookOpen className="size-6 stroke-[1.6]" />
          </div>
          <h2 className="text-lg font-semibold text-foreground">
            开始编排《{book.title || "未命名教材"}》
          </h2>
          <p className="text-xs leading-6 text-muted-foreground">
            导入的 ChatGPT 会话会沉淀在右侧<strong>全局素材库</strong>中（当前已有 {sourceList.length} 个会话）。
            你可以从零手动建立「章 → 讲」并按需引用任意会话片段，也可以一键从素材库快速铺出初始目录。
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
            {sourceList.length > 0 ? (
              <>
                <Button className="gap-1.5" onClick={onOpenQuickInit}>
                  <Sparkles className="size-3.5" />
                  <span>从素材库快速生成目录</span>
                </Button>
                <Button variant="outline" className="gap-1.5" onClick={onAddFirstChapter}>
                  <Plus className="size-3.5" />
                  <span>手动新建第 1 章 / 第 1 讲</span>
                </Button>
                <Button variant="ghost" className="gap-1.5" onClick={onOpenSourcesDrawer}>
                  <Library className="size-3.5" />
                  <span>浏览素材库 ({sourceList.length})</span>
                </Button>
              </>
            ) : (
              <>
                <Button className="gap-1.5" onClick={onTriggerImport}>
                  <Upload className="size-3.5" />
                  <span>导入会话源包 (-source.zip)</span>
                </Button>
                <Button variant="outline" className="gap-1.5" onClick={onAddFirstChapter}>
                  <Plus className="size-3.5" />
                  <span>手动新建空白章节</span>
                </Button>
              </>
            )}
          </div>
        </div>
      </section>
    );
  }

  // Mode 2: Full-book reading overview
  if (mode === "book") {
    return (
      <section aria-label="整本通览" className="min-h-0 flex-1 overflow-y-auto px-6 py-8">
        <div className="mx-auto max-w-3xl space-y-10">
          <header className="border-b border-border pb-5">
            <h1 className="text-2xl font-bold tracking-tight text-foreground">{book.title}</h1>
            <p className="mt-1.5 text-xs text-muted-foreground">
              整本通览模式 · 共 {book.chapters.length} 章 · {book.chapters.reduce((n, c) => n + c.lessons.filter((l) => l.included !== false).length, 0)} 讲参与导出
            </p>
          </header>

          {book.chapters.map((chapter, chIdx) => {
            const visibleLessons = chapter.lessons.filter((l) => l.included !== false);
            if (!visibleLessons.length) return null;
            return (
              <div key={chapter.id} className="space-y-6">
                <div className="flex items-center gap-3">
                  <span className="rounded-full bg-secondary px-2.5 py-0.5 font-mono text-[11px] font-semibold text-muted-foreground">
                    CHAPTER {chIdx + 1}
                  </span>
                  <h2 className="text-base font-bold text-foreground">{chapter.title}</h2>
                  <div className="h-px flex-1 bg-border" />
                </div>

                {visibleLessons.map((lesson) => {
                  const doc = hydrateDocumentWithAssets(
                    materializeLessonDocument(lesson, chapter, sources, { applyExclusions: true }),
                    assetUrlMap
                  );
                  return (
                    <article key={lesson.id} className="rounded-2xl border border-border bg-card p-6 shadow-xs">
                      <div className="mb-4 flex items-center justify-between gap-3 border-b border-border/70 pb-3">
                        <h3 className="text-base font-semibold text-foreground">{lesson.title}</h3>
                        <Button variant="outline" size="sm" onClick={() => onSelectLesson(lesson.id)}>
                          编辑本讲
                        </Button>
                      </div>
                      {doc.messages.length > 0 ? (
                        <div className="studio-block-preview">
                          <ConversationPreview doc={doc} />
                        </div>
                      ) : (
                        <p className="py-4 text-xs text-muted-foreground">本讲暂无可见内容</p>
                      )}
                    </article>
                  );
                })}
              </div>
            );
          })}
        </div>
      </section>
    );
  }

  // Mode 1: Focused Single-Lesson Authoring Canvas
  if (!activeLesson || !activeChapter) {
    return (
      <section className="flex min-h-0 flex-1 items-center justify-center text-xs text-muted-foreground">
        请在左侧目录选择一讲开始编辑
      </section>
    );
  }

  const lessonExclusions = getLessonExclusions(activeLesson);
  const totalExcludedInLesson = Object.values(lessonExclusions).reduce((n, arr) => n + arr.length, 0);

  return (
    <section aria-label="按讲编辑画布" className="flex min-h-0 flex-1 flex-col overflow-hidden">
      {/* Focused lesson header: full-width title + graded icon toolbar */}
      <div className="shrink-0 border-b border-border bg-card/60 px-6 py-2.5">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            {!sidebarOpen && (
              <div className="truncate text-[11px] font-medium text-muted-foreground">
                {activeChapter.title}
              </div>
            )}
            <Input
              value={activeLesson.title}
              onChange={(e) => onRenameLesson(activeLesson.id, e.target.value)}
              aria-label="当前讲标题"
              className="h-8 w-full border-transparent bg-transparent px-0 text-base font-bold text-foreground hover:border-border focus:border-input focus:bg-background focus:px-2"
            />
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <Button
              variant={trimMode ? "secondary" : "ghost"}
              size="sm"
              className="h-7 gap-1.5 rounded-full px-2.5 text-xs"
              onClick={onToggleTrimMode}
              title={trimMode ? "退出段落裁剪，恢复纯净阅读视图" : "开启段落勾选裁剪"}
            >
              <Scissors className="size-3.5" />
              <span>裁剪</span>
              {totalExcludedInLesson > 0 && (
                <span className="rounded-full bg-muted px-1.5 py-0 text-[10px] font-medium text-muted-foreground">
                  {totalExcludedInLesson}
                </span>
              )}
            </Button>
            {trimMode && totalExcludedInLesson > 0 && (
              <Button
                variant="ghost"
                size="sm"
                className="h-7 w-7 rounded-full px-0 text-muted-foreground hover:text-foreground"
                onClick={onToggleHideExcluded}
                title={hideExcludedBlocks ? "显示已排除段落" : "隐藏已排除段落"}
                aria-label={hideExcludedBlocks ? "显示已排除段落" : "隐藏已排除段落"}
              >
                {hideExcludedBlocks ? <Eye className="size-3.5" /> : <EyeOff className="size-3.5" />}
              </Button>
            )}
            <Button
              variant="ghost"
              size="sm"
              className="h-7 w-7 rounded-full px-0 text-muted-foreground hover:text-foreground"
              onClick={() => onAddNoteToLesson(activeLesson.id)}
              title="插入手写笔记"
              aria-label="插入手写笔记"
            >
              <FilePlus2 className="size-3.5" />
            </Button>
          </div>
        </div>
      </div>

      {/* Blocks inside the active lesson */}
      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-6">
        <div className="mx-auto max-w-3xl space-y-4">
          {activeLesson.blocks.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-border bg-card/60 px-6 py-14 text-center">
              <p className="text-sm font-medium text-foreground">本讲还没有内容块</p>
              <p className="mt-1 text-xs text-muted-foreground">
                点击下方按钮插入手写导语，或打开右侧素材库将多个会话的回答拼接到本讲中。
              </p>
              <div className="mt-4 flex items-center justify-center gap-2">
                <Button size="sm" onClick={onOpenSourcesDrawer}>+ 从素材库引用消息</Button>
                <Button size="sm" variant="outline" onClick={() => onAddNoteToLesson(activeLesson.id)}>+ 插入手写笔记</Button>
              </div>
            </div>
          ) : (
            activeLesson.blocks.map((block: LessonBlock, blockIdx: number) => {
              const isSelectedForEdit = activeBlockId === block.id;
              const resolvedMsg = resolveLessonBlockMessage(block, sources, 0, activeChapter, false);
              const srcConv = block.kind === "message-ref" ? sources[block.conversationId] : undefined;
              const isDil = Boolean(resolvedMsg?.interactive?.kind === "dil" && resolvedMsg.interactive.code);
              const excludedCount = block.kind === "message-ref" ? (block.excludedSegments?.length ?? 0) : 0;
              const pillStyle = block.kind === "message-ref" ? (sourceColorMap.get(block.conversationId) || "") : "";

              const singleBlockDoc = resolvedMsg
                ? hydrateDocumentWithAssets({
                  id: block.id,
                  title: "",
                  sourceUrl: srcConv?.document.sourceUrl || "",
                  source: srcConv?.document.source || "none",
                  messages: [resolvedMsg],
                  assets: srcConv?.document.assets || [],
                  metadata: { messageCount: 1 }
                }, assetUrlMap)
                : null;

              return (
                <div
                  key={block.id}
                  className={`rounded-2xl border bg-card transition-all ${
                    isSelectedForEdit
                      ? "border-primary/60 ring-2 ring-primary/10"
                      : "border-border shadow-[0_1px_2px_rgba(0,0,0,0.03)]"
                  }`}
                >
                  {/* Subtle block origin & action bar */}
                  <div className="flex items-center justify-between gap-2 border-b border-border/60 px-4 py-2 text-[11px]">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span className="font-mono text-muted-foreground">#{blockIdx + 1}</span>
                      {block.kind === "markdown" ? (
                        <Badge className="border-amber-500/20 bg-amber-500/10 text-amber-700 dark:text-amber-300">
                          手写笔记{block.title ? ` · ${block.title}` : ""}
                        </Badge>
                      ) : (
                        <>
                          <span className={`max-w-52 truncate rounded-full border px-2 py-0.5 font-medium ${pillStyle}`}>
                            {srcConv?.document.title || block.conversationId}
                          </span>
                          {resolvedMsg && (
                            <span className="text-muted-foreground">
                              {resolvedMsg.role === "user" ? "提问" : "回答"}
                            </span>
                          )}
                          {isDil && <Badge>交互组件</Badge>}
                          {block.editedBlocks && (
                            <Badge className="border-blue-500/20 bg-blue-500/10 text-blue-700 dark:text-blue-300">
                              已改写
                            </Badge>
                          )}
                          {excludedCount > 0 && (
                            <Badge className="border-destructive/20 bg-destructive/10 text-destructive">
                              已裁剪 {excludedCount} 段
                            </Badge>
                          )}
                        </>
                      )}
                    </div>

                    <div className="flex shrink-0 items-center gap-1">
                      {blockIdx > 0 && (
                        <button
                          type="button"
                          onClick={() => onReorderBlock(activeLesson.id, blockIdx, blockIdx - 1)}
                          title="上移此块"
                          className="cursor-pointer rounded p-1 text-muted-foreground hover:bg-secondary hover:text-foreground"
                        >
                          <ArrowUp className="size-3.5" />
                        </button>
                      )}
                      {blockIdx < activeLesson.blocks.length - 1 && (
                        <button
                          type="button"
                          onClick={() => onReorderBlock(activeLesson.id, blockIdx, blockIdx + 1)}
                          title="下移此块"
                          className="cursor-pointer rounded p-1 text-muted-foreground hover:bg-secondary hover:text-foreground"
                        >
                          <ArrowDown className="size-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onEditBlock(activeLesson.id, block.id)}
                        className={`inline-flex cursor-pointer items-center gap-1 rounded px-2 py-0.5 font-medium transition-colors ${
                          isSelectedForEdit
                            ? "bg-primary text-primary-foreground"
                            : "text-muted-foreground hover:bg-secondary hover:text-foreground"
                        }`}
                      >
                        <Pencil className="size-3" />
                        <span>{isSelectedForEdit ? "编辑中" : "编辑"}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onRemoveBlock(activeLesson.id, block.id)}
                        title="从此讲移出（不影响素材库原消息）"
                        className="cursor-pointer rounded p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Rendered block body: clean reading by default, soft checkboxes in trim mode */}
                  <div className="studio-block-preview px-5 py-4">
                    {singleBlockDoc ? (
                      <ConversationPreview
                        doc={singleBlockDoc}
                        trimConfig={block.kind === "message-ref" ? {
                          enabled: trimMode,
                          hideExcluded: trimMode ? hideExcludedBlocks : true,
                          exclusions: block.excludedSegments?.length ? { [block.id]: block.excludedSegments } : {},
                          onToggleSegment: (_msgId, segIdx) => onToggleSegment(activeLesson.id, block.id, segIdx),
                          onResetMessage: () => onResetBlockExclusions(activeLesson.id, block.id)
                        } : undefined}
                      />
                    ) : (
                      <div className="py-3 text-xs text-destructive">
                        引用的原始消息在素材库中不存在（可能已被删除）
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </section>
  );
}
