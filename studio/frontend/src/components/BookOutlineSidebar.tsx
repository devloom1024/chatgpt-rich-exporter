import { useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpToLine,
  BookOpen,
  ChevronDown,
  ChevronRight,
  Eye,
  EyeOff,
  GripVertical,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
  X
} from "lucide-react";
import type { TextbookDocument } from "@core/contracts";
import { countTextbookStats } from "@core/textbook";
import { Button, Input } from "./ui";

type BookOutlineSidebarProps = {
  book: TextbookDocument;
  books: TextbookDocument[];
  activeLessonId: string | null;
  sourceCount: number;
  onSelectBook: (target: TextbookDocument) => void;
  onCreateNewBook: () => void;
  onRenameBook: (title: string) => void;
  onDeleteBook: (bookId: string) => void;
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
  books,
  activeLessonId,
  sourceCount,
  onSelectBook,
  onCreateNewBook,
  onRenameBook,
  onDeleteBook,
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
  const [bookMenuOpen, setBookMenuOpen] = useState(false);
  const [editingBookTitle, setEditingBookTitle] = useState(false);
  const [bookTitleDraft, setBookTitleDraft] = useState("");
  const [editingChapterId, setEditingChapterId] = useState<string | null>(null);
  const [chapterDraft, setChapterDraft] = useState("");
  const [editingLessonId, setEditingLessonId] = useState<string | null>(null);
  const [lessonDraft, setLessonDraft] = useState("");
  const [dragLessonId, setDragLessonId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<{ chapterId: string; index?: number } | null>(null);

  const commitBookTitle = () => {
    const trimmed = bookTitleDraft.trim();
    if (trimmed) onRenameBook(trimmed);
    setEditingBookTitle(false);
  };

  const commitChapter = (chapterId: string) => {
    if (chapterDraft.trim()) onRenameChapter(chapterId, chapterDraft.trim());
    setEditingChapterId(null);
  };

  const commitLesson = (lessonId: string) => {
    if (lessonDraft.trim()) onRenameLesson(lessonId, lessonDraft.trim());
    setEditingLessonId(null);
  };

  const totalLessons = book.chapters.reduce((n, c) => n + c.lessons.length, 0);

  return (
    <aside className="flex h-full w-68 shrink-0 flex-col border-r border-border bg-card/70">
      {/* Unified Book Switcher + Inline Title at the root of the outline tree */}
      <div className="relative shrink-0 border-b border-border px-3 py-2.5">
        {editingBookTitle ? (
          <Input
            autoFocus
            value={bookTitleDraft}
            onChange={(e) => setBookTitleDraft(e.target.value)}
            onBlur={commitBookTitle}
            onKeyDown={(e) => {
              if (e.key === "Enter") commitBookTitle();
              if (e.key === "Escape") setEditingBookTitle(false);
            }}
            aria-label="教材名称"
            className="h-7 w-full px-2 text-xs font-semibold"
          />
        ) : (
          <button
            type="button"
            onClick={() => setBookMenuOpen((v) => !v)}
            onDoubleClick={(e) => {
              e.stopPropagation();
              setBookMenuOpen(false);
              setBookTitleDraft(book.title);
              setEditingBookTitle(true);
            }}
            title="点击切换或管理教材，双击重命名"
            className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-1.5 py-1 text-left transition-colors hover:bg-secondary/80"
          >
            <BookOpen className="size-3.5 shrink-0 text-muted-foreground" />
            <span className="min-w-0 flex-1 truncate text-xs font-semibold text-foreground">
              {book.title}
            </span>
            <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
          </button>
        )}

        {/* Compact meta + icon-only chapter actions */}
        <div className="mt-1.5 flex items-center justify-between px-1.5">
          <span className="text-[11px] text-muted-foreground">
            {book.chapters.length} 章 · {totalLessons} 讲
          </span>
          <div className="flex items-center gap-0.5">
            <button
              type="button"
              onClick={() => onAddChapter(`第 ${book.chapters.length + 1} 章`)}
              title="新建章"
              aria-label="新建章"
              className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
            >
              <Plus className="size-3.5" />
            </button>
            <button
              type="button"
              disabled={sourceCount === 0}
              onClick={onOpenQuickInit}
              title={sourceCount === 0 ? "请先导入会话到素材库" : "从素材库快速生成章与讲"}
              aria-label="从素材库快速生成"
              className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground disabled:cursor-not-allowed disabled:opacity-35"
            >
              <Sparkles className="size-3.5" />
            </button>
          </div>
        </div>

        {/* Book library dropdown anchored right under the Book Switcher */}
        {bookMenuOpen && (
          <>
            <div className="fixed inset-0 z-30" onClick={() => setBookMenuOpen(false)} />
            <div className="absolute left-2.5 right-2.5 top-11 z-40 rounded-2xl border border-border bg-card p-2 shadow-lg">
              <div className="mb-1.5 flex items-center justify-between px-1.5 py-0.5">
                <span className="text-[11px] font-semibold text-muted-foreground">教材库 ({books.length})</span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      setBookMenuOpen(false);
                      setBookTitleDraft(book.title);
                      setEditingBookTitle(true);
                    }}
                    title="重命名当前教材"
                    className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-md text-muted-foreground hover:bg-secondary hover:text-foreground"
                  >
                    <Pencil className="size-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setBookMenuOpen(false);
                      onCreateNewBook();
                    }}
                    title="新建空白教材"
                    className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-full bg-primary px-2 text-[11px] font-medium text-primary-foreground hover:opacity-90"
                  >
                    <Plus className="size-3" />
                    <span>新建</span>
                  </button>
                </div>
              </div>
              <div className="max-h-60 space-y-0.5 overflow-y-auto">
                {books.length === 0 ? (
                  <p className="px-2 py-4 text-center text-xs text-muted-foreground">暂无已保存教材</p>
                ) : (
                  books.map((b) => {
                    const st = countTextbookStats(b);
                    const current = b.id === book.id;
                    return (
                      <div
                        key={b.id}
                        onClick={() => {
                          onSelectBook(b);
                          setBookMenuOpen(false);
                        }}
                        className={`group flex cursor-pointer items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-xs ${
                          current ? "bg-secondary font-medium text-foreground" : "hover:bg-secondary/60"
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="truncate">{b.title}</div>
                          <div className="text-[10px] text-muted-foreground">{st.chapters} 章 · {st.lessons} 讲</div>
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setBookMenuOpen(false);
                            onDeleteBook(b.id);
                          }}
                          title="删除教材"
                          aria-label={`删除教材 ${b.title}`}
                          className="cursor-pointer rounded p-1 text-muted-foreground opacity-0 hover:bg-destructive/10 hover:text-destructive group-hover:opacity-100"
                        >
                          <Trash2 className="size-3.5" />
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </>
        )}
      </div>

      {/* Chapter -> Lesson Outline Tree */}
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-2.5">
        {book.chapters.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border bg-background/60 px-4 py-8 text-center">
            <p className="text-xs font-medium text-foreground">空白教材目录</p>
            <p className="mt-1 text-[11px] leading-5 text-muted-foreground">
              手动新建章节，或从素材库快速生成初始骨架
            </p>
            <div className="mt-3 flex flex-col gap-1.5">
              <Button size="sm" variant="secondary" className="gap-1.5" onClick={() => onAddChapter("第 1 章")}>
                <Plus className="size-3.5" />
                <span>新建第 1 章</span>
              </Button>
              {sourceCount > 0 && (
                <Button size="sm" variant="outline" className="gap-1.5" onClick={onOpenQuickInit}>
                  <Sparkles className="size-3.5" />
                  <span>从素材库生成</span>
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
                    className="flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground"
                    aria-label={chapter.collapsed ? "展开章节" : "折叠章节"}
                  >
                    {chapter.collapsed ? <ChevronRight className="size-3.5" /> : <ChevronDown className="size-3.5" />}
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
                      className="cursor-pointer rounded p-1 text-muted-foreground hover:bg-background hover:text-foreground"
                    >
                      <Plus className="size-3" />
                    </button>
                    {chIdx > 0 && (
                      <button
                        type="button"
                        onClick={() => onReorderChapter(chIdx, chIdx - 1)}
                        title="章上移"
                        className="cursor-pointer rounded p-1 text-muted-foreground hover:bg-background hover:text-foreground"
                      >
                        <ArrowUp className="size-3" />
                      </button>
                    )}
                    {chIdx < book.chapters.length - 1 && (
                      <button
                        type="button"
                        onClick={() => onReorderChapter(chIdx, chIdx + 1)}
                        title="章下移"
                        className="cursor-pointer rounded p-1 text-muted-foreground hover:bg-background hover:text-foreground"
                      >
                        <ArrowDown className="size-3" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setEditingChapterId(chapter.id);
                        setChapterDraft(chapter.title);
                      }}
                      title="重命名章"
                      className="cursor-pointer rounded p-1 text-muted-foreground hover:bg-background hover:text-foreground"
                    >
                      <Pencil className="size-3" />
                    </button>
                    {book.chapters.length > 1 && (
                      <button
                        type="button"
                        onClick={() => onDeleteChapter(chapter.id)}
                        title="删除此章（章内各讲将移到首章）"
                        className="cursor-pointer rounded p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                      >
                        <Trash2 className="size-3" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Lessons inside chapter */}
                {!chapter.collapsed && (
                  <div className="mt-0.5 space-y-0.5 pl-3">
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
                            className={`group relative flex cursor-pointer items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs transition-colors ${
                              isDropBefore ? "border-t-2 border-t-primary" : ""
                            } ${
                              isActive
                                ? "bg-secondary font-medium text-foreground shadow-[inset_2px_0_0_0_var(--color-primary)]"
                                : "text-foreground/85 hover:bg-secondary/60"
                            } ${!included ? "opacity-45 line-through" : ""}`}
                          >
                            <span className="cursor-grab select-none text-muted-foreground/45 opacity-0 transition-opacity group-hover:opacity-100 active:cursor-grabbing">
                              <GripVertical className="size-3" />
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

                            <div className="hidden shrink-0 items-center gap-0.5 group-hover:flex">
                              {lesIdx > 0 && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onMergeLessonIntoPrev(lesson.id);
                                  }}
                                  title="合并到上一讲"
                                  className="cursor-pointer rounded p-1 text-muted-foreground hover:bg-background hover:text-foreground"
                                >
                                  <ArrowUpToLine className="size-3" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onToggleLessonIncluded(lesson.id);
                                }}
                                title={included ? "导出时跳过本讲" : "恢复导出本讲"}
                                className="cursor-pointer rounded p-1 text-muted-foreground hover:bg-background hover:text-foreground"
                              >
                                {included ? <Eye className="size-3" /> : <EyeOff className="size-3" />}
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onDeleteLesson(lesson.id);
                                }}
                                title="删除此讲"
                                className="cursor-pointer rounded p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                              >
                                <X className="size-3" />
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
    </aside>
  );
}
