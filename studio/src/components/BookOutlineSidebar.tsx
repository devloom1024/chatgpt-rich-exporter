import { useState } from "react";
import type { TextbookDocument } from "@core/contracts";
import { Button, Input } from "./ui";

type BookOutlineSidebarProps = {
  book: TextbookDocument;
  activeLessonId: string | null;
  sourceCount: number;
  onSelectLesson: (lessonId: string) => void;
  onAddChapter: (title: string) => void;
  onRenameChapter: (chapterId: string, title: string) => void;
  onToggleChapterCollapsed: (chapterId: string) => void;
  onReorderChapter: (fromIndex: number, toIndex: number) => void;
  onDeleteChapter: (chapterId: string) => void;
  onAddLesson: (chapterId: string) => void;
  onRenameLesson: (lessonId: string, title: string) => void;
  onToggleLessonIncluded: (lessonId: string) => void;
  onDeleteLesson: (lessonId: string) => void;
  onMoveLesson: (lessonId: string, targetChapterId: string, targetIndex?: number) => void;
  onMergeLessonIntoPrev: (lessonId: string) => void;
  onOpenQuickInit: () => void;
};

export function BookOutlineSidebar({
  book,
  activeLessonId,
  sourceCount,
  onSelectLesson,
  onAddChapter,
  onRenameChapter,
  onToggleChapterCollapsed,
  onReorderChapter,
  onDeleteChapter,
  onAddLesson,
  onRenameLesson,
  onToggleLessonIncluded,
  onDeleteLesson,
  onMoveLesson,
  onMergeLessonIntoPrev,
  onOpenQuickInit
}: BookOutlineSidebarProps) {
  const [editingChapterId, setEditingChapterId] = useState<string | null>(null);
  const [chapterDraft, setChapterDraft] = useState("");
  const [editingLessonId, setEditingLessonId] = useState<string | null>(null);
  const [lessonDraft, setLessonDraft] = useState("");
  const [dragLessonId, setDragLessonId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<{ chapterId: string; index?: number } | null>(null);

  const commitChapter = (chapterId: string) => {
    if (chapterDraft.trim()) onRenameChapter(chapterId, chapterDraft.trim());
    setEditingChapterId(null);
  };

  const commitLesson = (lessonId: string) => {
    if (lessonDraft.trim()) onRenameLesson(lessonId, lessonDraft.trim());
    setEditingLessonId(null);
  };

  return (
    <aside className="flex h-full w-68 shrink-0 flex-col border-r border-border bg-card/70">
      <div className="flex shrink-0 items-center justify-between border-b border-border px-3.5 py-2.5">
        <span className="text-[11px] font-semibold tracking-wide text-muted-foreground">教材目录</span>
        <span className="text-[11px] text-muted-foreground">
          {book.chapters.length} 章 · {book.chapters.reduce((n, c) => n + c.lessons.length, 0)} 讲
        </span>
      </div>

      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-2.5">
        {book.chapters.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border bg-background/60 px-4 py-8 text-center">
            <p className="text-xs font-medium text-foreground">空白教材目录</p>
            <p className="mt-1 text-[11px] leading-5 text-muted-foreground">
              手动新建章节，或从右侧素材库快速生成初始骨架
            </p>
            <div className="mt-3 flex flex-col gap-1.5">
              <Button size="sm" variant="default" onClick={() => onAddChapter("第 1 章")}>
                + 新建第 1 章
              </Button>
              {sourceCount > 0 && (
                <Button size="sm" variant="outline" onClick={onOpenQuickInit}>
                  ⚡ 从素材库快速生成
                </Button>
              )}
            </div>
          </div>
        ) : (
          book.chapters.map((chapter, chIdx) => {
            const isChapterDrop = dropTarget?.chapterId === chapter.id && dropTarget.index === undefined;
            return (
              <div
                key={chapter.id}
                onDragOver={(e) => {
                  e.preventDefault();
                  if (dragLessonId) setDropTarget({ chapterId: chapter.id });
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  const id = e.dataTransfer.getData("text/plain") || dragLessonId;
                  if (id) onMoveLesson(id, chapter.id, chapter.lessons.length);
                  setDragLessonId(null);
                  setDropTarget(null);
                }}
                className={`rounded-xl transition-colors ${
                  isChapterDrop ? "bg-primary/5 ring-1 ring-primary/40" : ""
                }`}
              >
                {/* Chapter row */}
                <div className="group flex items-center gap-1 rounded-lg px-1.5 py-1.5 hover:bg-secondary/70">
                  <button
                    type="button"
                    onClick={() => onToggleChapterCollapsed(chapter.id)}
                    className="flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded text-[10px] text-muted-foreground hover:bg-accent hover:text-foreground"
                    aria-label={chapter.collapsed ? "展开章节" : "折叠章节"}
                  >
                    {chapter.collapsed ? "▸" : "▾"}
                  </button>

                  {editingChapterId === chapter.id ? (
                    <Input
                      autoFocus
                      value={chapterDraft}
                      onChange={(e) => setChapterDraft(e.target.value)}
                      onBlur={() => commitChapter(chapter.id)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") commitChapter(chapter.id);
                        if (e.key === "Escape") setEditingChapterId(null);
                      }}
                      className="h-6 flex-1 px-1.5 text-xs font-semibold"
                    />
                  ) : (
                    <button
                      type="button"
                      onDoubleClick={() => {
                        setEditingChapterId(chapter.id);
                        setChapterDraft(chapter.title);
                      }}
                      onClick={() => onToggleChapterCollapsed(chapter.id)}
                      title="双击重命名章节"
                      className="min-w-0 flex-1 cursor-pointer truncate text-left text-xs font-semibold text-foreground"
                    >
                      {chapter.title}
                    </button>
                  )}

                  <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
                    <button
                      type="button"
                      onClick={() => onAddLesson(chapter.id)}
                      title="在本章新建一讲"
                      className="cursor-pointer rounded px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground hover:bg-background hover:text-foreground"
                    >
                      +
                    </button>
                    {chIdx > 0 && (
                      <button
                        type="button"
                        onClick={() => onReorderChapter(chIdx, chIdx - 1)}
                        title="章上移"
                        className="cursor-pointer rounded px-1 py-0.5 text-[10px] text-muted-foreground hover:bg-background hover:text-foreground"
                      >
                        ↑
                      </button>
                    )}
                    {chIdx < book.chapters.length - 1 && (
                      <button
                        type="button"
                        onClick={() => onReorderChapter(chIdx, chIdx + 1)}
                        title="章下移"
                        className="cursor-pointer rounded px-1 py-0.5 text-[10px] text-muted-foreground hover:bg-background hover:text-foreground"
                      >
                        ↓
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setEditingChapterId(chapter.id);
                        setChapterDraft(chapter.title);
                      }}
                      title="重命名章"
                      className="cursor-pointer rounded px-1 py-0.5 text-[10px] text-muted-foreground hover:bg-background hover:text-foreground"
                    >
                      ✎
                    </button>
                    {book.chapters.length > 1 && (
                      <button
                        type="button"
                        onClick={() => onDeleteChapter(chapter.id)}
                        title="删除此章（章内各讲将移到首章）"
                        className="cursor-pointer rounded px-1 py-0.5 text-[10px] text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                      >
                        ✕
                      </button>
                    )}
                  </div>
                </div>

                {/* Lessons inside chapter */}
                {!chapter.collapsed && (
                  <div className="mt-0.5 space-y-0.5 pl-4">
                    {chapter.lessons.length === 0 ? (
                      <button
                        type="button"
                        onClick={() => onAddLesson(chapter.id)}
                        className="w-full cursor-pointer rounded-lg border border-dashed border-border/80 px-2.5 py-1.5 text-left text-[11px] text-muted-foreground hover:border-input hover:text-foreground"
                      >
                        + 添加第一讲…
                      </button>
                    ) : (
                      chapter.lessons.map((lesson, lesIdx) => {
                        const isActive = activeLessonId === lesson.id;
                        const included = lesson.included !== false;
                        const isDropBefore = dropTarget?.chapterId === chapter.id && dropTarget.index === lesIdx;

                        return (
                          <div
                            key={lesson.id}
                            draggable
                            onDragStart={(e) => {
                              setDragLessonId(lesson.id);
                              e.dataTransfer.setData("text/plain", lesson.id);
                              e.dataTransfer.effectAllowed = "move";
                            }}
                            onDragEnd={() => {
                              setDragLessonId(null);
                              setDropTarget(null);
                            }}
                            onDragOver={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              if (dragLessonId && dragLessonId !== lesson.id) {
                                setDropTarget({ chapterId: chapter.id, index: lesIdx });
                              }
                            }}
                            onDrop={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              const id = e.dataTransfer.getData("text/plain") || dragLessonId;
                              if (id && id !== lesson.id) onMoveLesson(id, chapter.id, lesIdx);
                              setDragLessonId(null);
                              setDropTarget(null);
                            }}
                            onClick={() => onSelectLesson(lesson.id)}
                            className={`group flex cursor-pointer items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs transition-colors ${
                              isDropBefore ? "border-t-2 border-t-primary" : ""
                            } ${
                              isActive
                                ? "bg-secondary font-medium text-foreground shadow-[inset_0_0_0_1px_var(--color-border)]"
                                : "text-foreground/85 hover:bg-secondary/60"
                            } ${!included ? "opacity-45 line-through" : ""}`}
                          >
                            <span className="cursor-grab select-none text-[10px] text-muted-foreground/60 active:cursor-grabbing">
                              ⋮⋮
                            </span>

                            {editingLessonId === lesson.id ? (
                              <Input
                                autoFocus
                                value={lessonDraft}
                                onClick={(e) => e.stopPropagation()}
                                onChange={(e) => setLessonDraft(e.target.value)}
                                onBlur={() => commitLesson(lesson.id)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") commitLesson(lesson.id);
                                  if (e.key === "Escape") setEditingLessonId(null);
                                }}
                                className="h-6 flex-1 px-1.5 text-xs"
                              />
                            ) : (
                              <span
                                onDoubleClick={(e) => {
                                  e.stopPropagation();
                                  setEditingLessonId(lesson.id);
                                  setLessonDraft(lesson.title);
                                }}
                                className="min-w-0 flex-1 truncate"
                                title={lesson.title}
                              >
                                {lesson.title}
                              </span>
                            )}

                            <span className="shrink-0 text-[10px] text-muted-foreground group-hover:hidden">
                              {lesson.blocks.length}
                            </span>

                            <div className="hidden shrink-0 items-center gap-0.5 group-hover:flex">
                              {lesIdx > 0 && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onMergeLessonIntoPrev(lesson.id);
                                  }}
                                  title="将本讲所有内容块合并到上一讲"
                                  className="cursor-pointer rounded px-1 py-0.5 text-[10px] text-muted-foreground hover:bg-background hover:text-foreground"
                                >
                                  ⤒
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onToggleLessonIncluded(lesson.id);
                                }}
                                title={included ? "导出时跳过本讲" : "恢复导出本讲"}
                                className="cursor-pointer rounded px-1 py-0.5 text-[10px] text-muted-foreground hover:bg-background hover:text-foreground"
                              >
                                {included ? "👁" : "⊘"}
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onDeleteLesson(lesson.id);
                                }}
                                title="删除此讲（原始素材仍保留在素材库）"
                                className="cursor-pointer rounded px-1 py-0.5 text-[10px] text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                              >
                                ✕
                              </button>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Clean bottom action bar */}
      <div className="flex shrink-0 items-center gap-1.5 border-t border-border p-2.5">
        <Button
          variant="secondary"
          size="sm"
          className="flex-1"
          onClick={() => onAddChapter(`第 ${book.chapters.length + 1} 章`)}
        >
          + 新建章
        </Button>
        <Button
          variant="outline"
          size="sm"
          className="flex-1"
          disabled={sourceCount === 0}
          onClick={onOpenQuickInit}
          title={sourceCount === 0 ? "请先导入会话到素材库" : "从素材库批量快速生成章与讲"}
        >
          ⚡ 快速生成
        </Button>
      </div>
    </aside>
  );
}
