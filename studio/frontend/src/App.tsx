import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BookOpen,
  ChevronDown,
  Download,
  Library,
  PanelLeft,
  PanelLeftClose,
  Plus,
  Sparkles,
  Trash2,
  Upload,
  X
} from "lucide-react";
import {
  DEFAULT_EXPORT_SETTINGS,
  type Block,
  type ExportFormat,
  type ExportSettings,
  type LessonInitStrategy,
  type SourceConversation,
  type TextbookDocument
} from "@core/contracts";
import { DIL_RUNTIME_CSS } from "@core/dil-runtime";
import { KATEX_INLINE_CSS } from "@core/generated-katex-css";
import {
  addChapterToBook,
  addLessonToChapter,
  addMarkdownBlockToLesson,
  addMessageRefBlockToLesson,
  appendChaptersToTextbook,
  collectAssetsForSources,
  countTextbookStats,
  createEmptyTextbook,
  deleteChapterFromBook,
  deleteLessonFromBook,
  findLessonInBook,
  mergeLessonIntoPrevious,
  mergeSourceIntoRecord,
  moveLessonInBook,
  removeBlockFromLesson,
  renameChapterInBook,
  renameLessonInBook,
  reorderBlockInLesson,
  reorderChaptersInBook,
  toggleBlockSegmentExclusionInBook,
  toggleChapterCollapsedInBook,
  toggleLessonIncludedInBook,
  updateLessonBlockInBook
} from "@core/textbook";
import { extractMessageTitle } from "@core/bundle";
import { EXPORT_PAGE_CSS } from "@runtime/ConversationPreview";
import { BookOutlineSidebar } from "./components/BookOutlineSidebar";
import { ExportModal } from "./components/ExportModal";
import { LessonCanvas } from "./components/LessonCanvas";
import { QuickInitModal } from "./components/QuickInitModal";
import { RightDrawer } from "./components/RightDrawer";
import { Button, FileInput, Input } from "./components/ui";
import { exportSourcesPackAsync, exportTextbookAsync, triggerStudioDownload } from "./loaders/exporter";
import { buildAssetUrlMap, importStudioFile } from "./loaders/importer";
import {
  approvePairRequest,
  deleteBookFromDb,
  deleteSourceFromDb,
  getStudioBackendMode,
  listPendingPairRequests,
  loadStudioSnapshot,
  rejectPairRequest,
  saveBookToDb,
  saveSourcesToDb,
  setLastActiveBookId,
  setStudioAuthToken,
  StudioUnauthorizedError,
  type PendingPairRequest
} from "./storage/studio-db";

function firstLessonId(book: TextbookDocument): string | null {
  for (const ch of book.chapters) {
    if (ch.lessons.length > 0) return ch.lessons[0]!.id;
  }
  return null;
}

export function App() {
  const [sourcesMap, setSourcesMap] = useState<Record<string, SourceConversation>>({});
  const [books, setBooks] = useState<TextbookDocument[]>([]);
  const [book, setBook] = useState<TextbookDocument>(() => createEmptyTextbook("未命名教材"));
  const [dbReady, setDbReady] = useState(false);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved">("idle");

  // Layout state
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [rightDrawerOpen, setRightDrawerOpen] = useState(true);
  const [rightDrawerTab, setRightDrawerTab] = useState<"sources" | "editor">("sources");
  const [canvasMode, setCanvasMode] = useState<"lesson" | "book">("lesson");
  const [activeLessonId, setActiveLessonId] = useState<string | null>(null);
  const [editingBlockRef, setEditingBlockRef] = useState<{ lessonId: string; blockId: string } | null>(null);
  const [hideExcludedBlocks, setHideExcludedBlocks] = useState(false);

  // Popovers & Modals
  const [bookMenuOpen, setBookMenuOpen] = useState(false);
  const [quickInitOpen, setQuickInitOpen] = useState(false);
  const [quickInitInitialIds, setQuickInitInitialIds] = useState<string[] | undefined>(undefined);
  const [exportModalOpen, setExportModalOpen] = useState(false);

  // Feedback & Backend Pairing / Remote Auth
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState("");
  const [statusBanner, setStatusBanner] = useState<{ message: string; actionLabel?: string; onAction?: () => void } | null>(null);
  const [pendingPairs, setPendingPairs] = useState<PendingPairRequest[]>([]);
  const [needsRemoteToken, setNeedsRemoteToken] = useState(false);
  const [tokenInput, setTokenInput] = useState("");

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const sourcesList = useMemo(
    () => Object.values(sourcesMap).sort((a, b) => b.importedAt.localeCompare(a.importedAt)),
    [sourcesMap]
  );

  const allAssets = useMemo(() => collectAssetsForSources(sourcesMap), [sourcesMap]);
  const assetUrlMap = useMemo(() => buildAssetUrlMap(allAssets), [allAssets]);
  const stats = useMemo(() => countTextbookStats(book), [book]);

  const activePair = useMemo(() => findLessonInBook(book, activeLessonId), [book, activeLessonId]);
  const activeEditingBlock = useMemo(() => {
    if (!editingBlockRef) return undefined;
    const found = findLessonInBook(book, editingBlockRef.lessonId);
    const blk = found?.lesson.blocks.find((b) => b.id === editingBlockRef.blockId);
    return blk ? { lessonId: editingBlockRef.lessonId, block: blk } : undefined;
  }, [book, editingBlockRef]);

  const flashBanner = useCallback((message: string, actionLabel?: string, onAction?: () => void) => {
    setStatusBanner({ message, actionLabel, onAction });
  }, []);

  const loadSnapshotFromBackend = useCallback(async (initial = false) => {
    try {
      const snap = await loadStudioSnapshot();
      setNeedsRemoteToken(false);
      const srcRecord = Object.fromEntries(snap.sources.map((s) => [s.id, s]));
      setSourcesMap(srcRecord);
      setBooks(snap.books);
      if (initial) {
        const target = (snap.lastActiveBookId ? snap.books.find((b) => b.id === snap.lastActiveBookId) : undefined)
          || snap.books[0];
        if (target) {
          setBook(target);
          setActiveLessonId(firstLessonId(target));
          setSaveState("saved");
        }
      }
    } catch (err) {
      if (err instanceof StudioUnauthorizedError && getStudioBackendMode() === "remote") {
        setNeedsRemoteToken(true);
      }
    } finally {
      if (initial) setDbReady(true);
    }
  }, []);

  // Load persisted Global Sources + Books from Go SQLite backend
  useEffect(() => {
    void loadSnapshotFromBackend(true);
  }, [loadSnapshotFromBackend]);

  // Refresh sources when window regains focus (e.g. after Chrome extension pushes new sessions)
  useEffect(() => {
    const onFocus = () => {
      if (getStudioBackendMode() !== "memory" && !needsRemoteToken) {
        void loadSnapshotFromBackend(false);
      }
    };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [loadSnapshotFromBackend, needsRemoteToken]);

  // Poll pending Chrome extension pairing requests in local / desktop mode
  useEffect(() => {
    let alive = true;
    const poll = async () => {
      const mode = getStudioBackendMode();
      if (mode !== "local" && mode !== "desktop") return;
      try {
        const list = await listPendingPairRequests();
        if (!alive) return;
        setPendingPairs((prev) => {
          if (
            prev.length === list.length &&
            prev.every((item, idx) => item.id === list[idx]?.id && item.status === list[idx]?.status)
          ) {
            return prev;
          }
          return list;
        });
      } catch {
        // Ignore transient poll errors.
      }
    };
    const timer = setInterval(() => { void poll(); }, 2500);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [dbReady]);

  // Keep activeLessonId valid whenever book changes
  useEffect(() => {
    if (activeLessonId && findLessonInBook(book, activeLessonId)) return;
    setActiveLessonId(firstLessonId(book));
  }, [book, activeLessonId]);

  // Debounced auto-save current book to IndexedDB
  useEffect(() => {
    if (!dbReady) return;
    const existsInDb = books.some((b) => b.id === book.id);
    if (book.chapters.length === 0 && !existsInDb) return;
    setSaveState("saving");
    const timer = setTimeout(() => {
      void saveBookToDb(book)
        .then(() => {
          setLastActiveBookId(book.id);
          setBooks((prev) => {
            const others = prev.filter((b) => b.id !== book.id);
            return [book, ...others].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
          });
          setSaveState("saved");
        })
        .catch(() => setSaveState("idle"));
    }, 300);
    return () => clearTimeout(timer);
  }, [book, dbReady]);

  // Universal file drop / import (Pure sources -> Global Source Library ONLY; Textbook pack -> Sources + Open Book)
  const handleFiles = useCallback(async (fileList: FileList | File[]) => {
    const files = Array.from(fileList);
    if (!files.length) return;
    setError("");

    try {
      let nextSourcesMap = { ...sourcesMap };
      const addedSources: SourceConversation[] = [];
      let importedBook: TextbookDocument | null = null;

      for (const file of files) {
        const result = await importStudioFile(file);
        for (const src of result.sources) {
          const merged = mergeSourceIntoRecord(nextSourcesMap, src);
          nextSourcesMap = merged.sources;
          const resolved = nextSourcesMap[merged.resolvedId];
          if (resolved) addedSources.push(resolved);
        }
        if (result.kind === "textbook") {
          importedBook = result.book;
        }
      }

      if (addedSources.length > 0) {
        const saved = await saveSourcesToDb(addedSources).catch(() => addedSources);
        const updatedMap = { ...nextSourcesMap };
        for (const s of saved) updatedMap[s.id] = s;
        setSourcesMap(updatedMap);
      }

      if (importedBook) {
        setBook(importedBook);
        setActiveLessonId(firstLessonId(importedBook));
        setLastActiveBookId(importedBook.id);
        await saveBookToDb(importedBook).catch(() => undefined);
        setBooks((prev) => [importedBook!, ...prev.filter((b) => b.id !== importedBook!.id)]);
        flashBanner(`已导入教材工程《${importedBook.title}》（同时同步 ${addedSources.length} 个会话至素材库）`);
      } else if (addedSources.length > 0) {
        const addedIds = addedSources.map((s) => s.id);
        setRightDrawerOpen(true);
        setRightDrawerTab("sources");
        flashBanner(
          `已将 ${addedSources.length} 个会话存入全局素材库（未修改当前教材目录）`,
          "立即转为章节",
          () => {
            setQuickInitInitialIds(addedIds);
            setQuickInitOpen(true);
            setStatusBanner(null);
          }
        );
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "导入失败，请确认文件为导出的 .zip 或 .json");
    }
  }, [sourcesMap, flashBanner]);

  const handleCreateNewBook = () => {
    const fresh = createEmptyTextbook(`新教材 ${books.length + 1}`);
    setBook(fresh);
    setActiveLessonId(null);
    setEditingBlockRef(null);
    setSaveState("idle");
    setBookMenuOpen(false);
    setRightDrawerOpen(true);
    setRightDrawerTab("sources");
    flashBanner("已创建空白教材，可手动新建章节或从右侧素材库快速生成");
  };

  const handleSelectBook = (target: TextbookDocument) => {
    setBook(target);
    setActiveLessonId(firstLessonId(target));
    setEditingBlockRef(null);
    setLastActiveBookId(target.id);
    setBookMenuOpen(false);
  };

  const handleDeleteBook = async (id: string) => {
    await deleteBookFromDb(id).catch(() => undefined);
    const remaining = books.filter((b) => b.id !== id);
    setBooks(remaining);
    if (book.id === id) {
      if (remaining.length > 0) {
        handleSelectBook(remaining[0]!);
      } else {
        const fresh = createEmptyTextbook("未命名教材");
        setBook(fresh);
        setActiveLessonId(null);
        setEditingBlockRef(null);
        setLastActiveBookId(null);
      }
    }
    setBookMenuOpen(false);
  };

  const handleQuickInitConfirm = (
    selectedSources: SourceConversation[],
    options: { strategy: LessonInitStrategy; useSelectedOnly: boolean }
  ) => {
    const res = appendChaptersToTextbook(book, selectedSources, {
      strategy: options.strategy,
      sortOrder: "selection",
      useSelectedOnly: options.useSelectedOnly
    });
    const nextBook = book.chapters.length === 0 && book.title === "未命名教材" && selectedSources.length === 1
      ? { ...res.book, title: selectedSources[0]!.document.title || res.book.title }
      : res.book;
    setBook(nextBook);
    const firstNewLesson = res.addedChapters[0]?.lessons[0]?.id;
    if (firstNewLesson) {
      setActiveLessonId(firstNewLesson);
      setCanvasMode("lesson");
    }
    setQuickInitOpen(false);
    setQuickInitInitialIds(undefined);
    flashBanner(`已生成 ${res.addedChapters.length} 章 · ${res.addedChapters.reduce((n, c) => n + c.lessons.length, 0)} 讲`);
  };

  const handleDeleteSource = async (sourceId: string) => {
    await deleteSourceFromDb(sourceId).catch(() => undefined);
    setSourcesMap((prev) => {
      const { [sourceId]: _removed, ...rest } = prev;
      return rest;
    });
  };

  const handleAddFirstChapter = () => {
    const chRes = addChapterToBook(book, "第 1 章");
    const lesRes = addLessonToChapter(chRes.book, chRes.chapter.id, "第 01 讲");
    setBook(lesRes.book);
    setActiveLessonId(lesRes.lesson.id);
    setCanvasMode("lesson");
  };

  const handleExport = (format: ExportFormat, settings: ExportSettings) => {
    setError("");
    const nextBook = { ...book, exportSettings: settings };
    setBook(nextBook);
    void (async () => {
      try {
        const output = await exportTextbookAsync(nextBook, sourcesMap, format, settings);
        await triggerStudioDownload(output);
        flashBanner(`导出成功：${output.filename}`);
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : "导出失败");
      }
    })();
  };

  const handleExportSourcesPack = () => {
    if (!sourcesList.length) return;
    void (async () => {
      try {
        const output = await exportSourcesPackAsync(sourcesList, "ChatGPT-素材库备份");
        await triggerStudioDownload(output);
        flashBanner(`已导出素材库备份：${output.filename}`);
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : "备份导出失败");
      }
    })();
  };

  const handleApprovePair = async (id: string) => {
    try {
      await approvePairRequest(id);
      setPendingPairs((prev) => prev.filter((p) => p.id !== id));
      flashBanner("已批准 Chrome 扩展配对连接");
    } catch (err) {
      setError(err instanceof Error ? err.message : "配对批准失败");
    }
  };

  const handleRejectPair = async (id: string) => {
    await rejectPairRequest(id).catch(() => undefined);
    setPendingPairs((prev) => prev.filter((p) => p.id !== id));
  };

  const handleSubmitRemoteToken = async () => {
    const trimmed = tokenInput.trim();
    if (!trimmed) return;
    setStudioAuthToken(trimmed);
    setTokenInput("");
    await loadSnapshotFromBackend(true);
  };

  return (
    <>
      <style>{`${KATEX_INLINE_CSS}\n${DIL_RUNTIME_CSS}\n${EXPORT_PAGE_CSS}`}</style>
      <div
        className="relative flex h-screen w-full flex-col overflow-hidden bg-background text-foreground"
        onDragOver={(e) => {
          e.preventDefault();
          if (!dragging) setDragging(true);
        }}
        onDragLeave={(e) => {
          if (e.currentTarget === e.target) setDragging(false);
        }}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          if (e.dataTransfer.files?.length) void handleFiles(e.dataTransfer.files);
        }}
      >
        {/* Minimalist 48px Top Header */}
        <header className="relative z-20 flex h-12 w-full shrink-0 items-center justify-between gap-3 border-b border-border bg-card px-3.5">
          {/* Left: Sidebar toggle + Book library menu + Inline title */}
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <Button
              variant="ghost"
              size="sm"
              className="h-7 w-7 px-0"
              onClick={() => setSidebarOpen((v) => !v)}
              title={sidebarOpen ? "收起目录" : "展开目录"}
              aria-label={sidebarOpen ? "收起目录" : "展开目录"}
            >
              {sidebarOpen ? <PanelLeftClose className="size-4" /> : <PanelLeft className="size-4" />}
            </Button>

            <div className="relative">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setBookMenuOpen((v) => !v)}
                className="gap-1.5"
              >
                <BookOpen className="size-3.5" />
                <span>教材库</span>
                <ChevronDown className="size-3 text-muted-foreground" />
              </Button>
              {bookMenuOpen && (
                <>
                  <div className="fixed inset-0 z-30" onClick={() => setBookMenuOpen(false)} />
                  <div className="absolute left-0 top-9 z-40 w-72 overflow-hidden rounded-2xl border border-border bg-card p-2 shadow-xl">
                    <div className="flex items-center justify-between px-2 py-1.5">
                      <span className="text-[11px] font-semibold text-muted-foreground">本地教材 ({books.length})</span>
                      <Button size="sm" variant="default" className="h-6 gap-1 px-2.5 text-[11px]" onClick={handleCreateNewBook}>
                        <Plus className="size-3" />
                        <span>新建空白教材</span>
                      </Button>
                    </div>
                    <div className="mt-1 max-h-60 space-y-0.5 overflow-y-auto">
                      {books.length === 0 ? (
                        <div className="px-2 py-4 text-center text-[11px] text-muted-foreground">暂无已保存教材</div>
                      ) : (
                        books.map((b) => {
                          const st = countTextbookStats(b);
                          const current = b.id === book.id;
                          return (
                            <div
                              key={b.id}
                              onClick={() => handleSelectBook(b)}
                              className={`group flex cursor-pointer items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-xs ${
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
                                  void handleDeleteBook(b.id);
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

            <Input
              value={book.title}
              onChange={(e) => setBook((prev) => ({ ...prev, title: e.target.value, updatedAt: new Date().toISOString() }))}
              aria-label="教材名称"
              className="h-7 max-w-xs border-transparent bg-transparent px-1.5 text-sm font-semibold hover:border-border focus:border-input focus:bg-background"
            />

            <span className="hidden shrink-0 text-[11px] text-muted-foreground sm:inline">
              {saveState === "saving" ? "保存中…" : saveState === "saved" ? "· 已自动保存" : ""}
            </span>
          </div>

          {/* Center: Focused Lesson vs Full Book Overview */}
          <nav className="flex shrink-0 items-center gap-0.5 rounded-full border border-border bg-muted/70 p-0.5" aria-label="画布视图">
            {([
              ["lesson", "按讲编辑"],
              ["book", "整本通览"]
            ] as const).map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                onClick={() => setCanvasMode(mode)}
                className={`cursor-pointer rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                  canvasMode === mode ? "bg-card text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {label}
              </button>
            ))}
          </nav>

          {/* Right: Import + Source Drawer Toggle + Export Modal */}
          <div className="flex shrink-0 items-center gap-1.5">
            <FileInput
              ref={fileInputRef}
              aria-label="导入会话源包或教材工程"
              multiple
              accept=".zip,.json,application/zip,application/json"
              onChange={(e) => {
                if (e.target.files?.length) void handleFiles(e.target.files);
                e.target.value = "";
              }}
            />
            <Button variant="outline" size="sm" className="gap-1.5" onClick={() => fileInputRef.current?.click()}>
              <Upload className="size-3.5" />
              <span>导入素材</span>
            </Button>
            <Button
              variant={rightDrawerOpen ? "secondary" : "outline"}
              size="sm"
              className="gap-1.5"
              onClick={() => setRightDrawerOpen((v) => !v)}
            >
              <Library className="size-3.5" />
              <span>素材库 ({sourcesList.length})</span>
            </Button>
            <Button
              variant="default"
              size="sm"
              className="gap-1.5"
              disabled={stats.includedLessons === 0}
              onClick={() => setExportModalOpen(true)}
            >
              <Download className="size-3.5" />
              <span>导出</span>
            </Button>
          </div>
        </header>

        {/* Remote Studio Bearer Token authentication bar (remote server deployment only) */}
        {needsRemoteToken && getStudioBackendMode() === "remote" && (
          <div className="flex shrink-0 items-center justify-between gap-3 border-b border-border bg-secondary px-4 py-2 text-xs">
            <span className="font-medium text-foreground">远程 Studio 需要 API Token 认证：</span>
            <div className="flex items-center gap-2">
              <Input
                type="password"
                value={tokenInput}
                onChange={(e) => setTokenInput(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") void handleSubmitRemoteToken(); }}
                placeholder="输入 Bearer Token (cgs_...)"
                className="h-7 w-64 text-xs"
              />
              <Button size="sm" variant="default" className="h-7 px-3 text-xs" onClick={() => { void handleSubmitRemoteToken(); }}>
                连接
              </Button>
            </div>
          </div>
        )}

        {/* Pending Chrome Extension pairing requests (local / desktop mode) */}
        {pendingPairs.map((pair) => (
          <div
            key={pair.id}
            role="status"
            className="flex shrink-0 items-center justify-between gap-3 border-b border-primary/30 bg-primary/10 px-4 py-2 text-xs text-foreground"
          >
            <span>
              <strong>{pair.clientName}</strong> 请求连接到本地 Studio · 确认码：
              <code className="ml-1 rounded bg-background px-1.5 py-0.5 font-mono font-semibold">{pair.code}</code>
            </span>
            <div className="flex items-center gap-1.5">
              <Button size="sm" variant="default" className="h-6 px-2.5 text-[11px]" onClick={() => { void handleApprovePair(pair.id); }}>
                允许配对
              </Button>
              <Button size="sm" variant="outline" className="h-6 px-2.5 text-[11px]" onClick={() => { void handleRejectPair(pair.id); }}>
                拒绝
              </Button>
            </div>
          </div>
        ))}

        {/* Lightweight toast/action banner */}
        {(error || statusBanner) && (
          <div
            role={error ? "alert" : "status"}
            className={`flex shrink-0 items-center justify-between gap-3 border-b px-4 py-1.5 text-xs ${
              error
                ? "border-destructive/30 bg-destructive/10 text-destructive"
                : "border-border bg-secondary/60 text-foreground"
            }`}
          >
            <span>{error || statusBanner?.message}</span>
            <div className="flex items-center gap-2">
              {!error && statusBanner?.actionLabel && statusBanner.onAction && (
                <Button size="sm" variant="default" className="h-6 gap-1 px-2.5 text-[11px]" onClick={statusBanner.onAction}>
                  <Sparkles className="size-3" />
                  <span>{statusBanner.actionLabel}</span>
                </Button>
              )}
              <button
                type="button"
                onClick={() => {
                  setError("");
                  setStatusBanner(null);
                }}
                aria-label="关闭提示"
                className="cursor-pointer rounded p-0.5 opacity-70 hover:opacity-100"
              >
                <X className="size-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Three-Pane Main Workspace */}
        <main className="flex min-h-0 flex-1 overflow-hidden">
          {sidebarOpen && (
            <BookOutlineSidebar
              book={book}
              activeLessonId={activeLessonId}
              sourceCount={sourcesList.length}
              onSelectLesson={(lessonId) => {
                setActiveLessonId(lessonId);
                setCanvasMode("lesson");
                setEditingBlockRef(null);
              }}
              onAddChapter={(title) => setBook((prev) => addChapterToBook(prev, title).book)}
              onRenameChapter={(chId, title) => setBook((prev) => renameChapterInBook(prev, chId, title))}
              onToggleChapterCollapsed={(chId) => setBook((prev) => toggleChapterCollapsedInBook(prev, chId))}
              onReorderChapter={(from, to) => setBook((prev) => reorderChaptersInBook(prev, from, to))}
              onDeleteChapter={(chId) => setBook((prev) => deleteChapterFromBook(prev, chId, { preserveLessons: true }))}
              onAddLesson={(chId) => {
                const res = addLessonToChapter(book, chId, `第 ${stats.lessons + 1} 讲`);
                setBook(res.book);
                setActiveLessonId(res.lesson.id);
                setCanvasMode("lesson");
              }}
              onRenameLesson={(lesId, title) => setBook((prev) => renameLessonInBook(prev, lesId, title))}
              onToggleLessonIncluded={(lesId) => setBook((prev) => toggleLessonIncludedInBook(prev, lesId))}
              onDeleteLesson={(lesId) => setBook((prev) => deleteLessonFromBook(prev, lesId))}
              onMoveLesson={(lesId, targetChId, idx) => setBook((prev) => moveLessonInBook(prev, lesId, targetChId, idx))}
              onMergeLessonIntoPrev={(lesId) => {
                const res = mergeLessonIntoPrevious(book, lesId);
                setBook(res.book);
                if (res.targetLessonId) setActiveLessonId(res.targetLessonId);
                flashBanner("已将该讲内容块合并到上一讲");
              }}
              onOpenQuickInit={() => {
                setQuickInitInitialIds(undefined);
                setQuickInitOpen(true);
              }}
            />
          )}

          <LessonCanvas
            mode={canvasMode}
            book={book}
            activeChapter={activePair?.chapter}
            activeLesson={activePair?.lesson}
            activeBlockId={editingBlockRef?.blockId || null}
            sources={sourcesMap}
            assetUrlMap={assetUrlMap}
            hideExcludedBlocks={hideExcludedBlocks}
            onToggleHideExcluded={() => setHideExcludedBlocks((v) => !v)}
            onSelectLesson={(lessonId) => {
              setActiveLessonId(lessonId);
              setCanvasMode("lesson");
            }}
            onRenameLesson={(lesId, title) => setBook((prev) => renameLessonInBook(prev, lesId, title))}
            onEditBlock={(lessonId, blockId) => {
              setEditingBlockRef({ lessonId, blockId });
              setRightDrawerOpen(true);
              setRightDrawerTab("editor");
            }}
            onRemoveBlock={(lessonId, blockId) => {
              setBook((prev) => removeBlockFromLesson(prev, lessonId, blockId));
              if (editingBlockRef?.blockId === blockId) setEditingBlockRef(null);
            }}
            onReorderBlock={(lessonId, from, to) => setBook((prev) => reorderBlockInLesson(prev, lessonId, from, to))}
            onToggleSegment={(lessonId, blockId, segIdx) =>
              setBook((prev) => toggleBlockSegmentExclusionInBook(prev, lessonId, blockId, segIdx))
            }
            onResetBlockExclusions={(lessonId, blockId) =>
              setBook((prev) => updateLessonBlockInBook(prev, lessonId, blockId, (blk) =>
                blk.kind === "message-ref" ? { ...blk, excludedSegments: undefined } : blk
              ))
            }
            onAddNoteToLesson={(lessonId) => {
              const res = addMarkdownBlockToLesson(book, lessonId, "## 小节导语\n\n在此补充过渡说明或课后思考。", "导语");
              setBook(res.book);
              setEditingBlockRef({ lessonId, blockId: res.block.id });
              setRightDrawerOpen(true);
              setRightDrawerTab("editor");
            }}
            onOpenSourcesDrawer={() => {
              setRightDrawerOpen(true);
              setRightDrawerTab("sources");
            }}
            onAddFirstChapter={handleAddFirstChapter}
            onOpenQuickInit={() => {
              setQuickInitInitialIds(undefined);
              setQuickInitOpen(true);
            }}
            onTriggerImport={() => fileInputRef.current?.click()}
          />

          {rightDrawerOpen && (
            <RightDrawer
              tab={rightDrawerTab}
              onChangeTab={setRightDrawerTab}
              onClose={() => setRightDrawerOpen(false)}
              sources={sourcesList}
              allBooks={books.some((b) => b.id === book.id) ? books : [book, ...books]}
              currentBook={book}
              activeLessonId={activeLessonId}
              activeChapterId={activePair?.chapter.id || null}
              editingBlock={activeEditingBlock}
              onTriggerImport={() => fileInputRef.current?.click()}
              onOpenQuickInit={() => {
                setQuickInitInitialIds(undefined);
                setQuickInitOpen(true);
              }}
              onExportSourcesPack={handleExportSourcesPack}
              onQuickCreateChapterFromSource={(src) => {
                setQuickInitInitialIds([src.id]);
                setQuickInitOpen(true);
              }}
              onDeleteSource={(id) => { void handleDeleteSource(id); }}
              onAddMessageToCurrentLesson={(src, msgId) => {
                if (!activeLessonId) return;
                const res = addMessageRefBlockToLesson(book, activeLessonId, src, msgId);
                setBook(res.book);
                flashBanner("已将消息引用追加到当前讲");
              }}
              onAddMessageAsNewLesson={(src, msgId) => {
                const msg = src.document.messages.find((m) => m.id === msgId);
                const title = msg ? extractMessageTitle(msg) : "新的一讲";
                const created = addLessonToChapter(book, activePair?.chapter.id, title);
                const withBlock = addMessageRefBlockToLesson(created.book, created.lesson.id, src, msgId);
                setBook(withBlock.book);
                setActiveLessonId(created.lesson.id);
                setCanvasMode("lesson");
                flashBanner(`已新建一讲《${title}》`);
              }}
              onUpdateMarkdownBlock={(lessonId, blockId, title, markdown) => {
                setBook((prev) => updateLessonBlockInBook(prev, lessonId, blockId, (blk) =>
                  blk.kind === "markdown" ? { ...blk, title, markdown } : blk
                ));
              }}
              onUpdateMessageRefBlocks={(lessonId, blockId, editedBlocks: Block[] | undefined) => {
                setBook((prev) => updateLessonBlockInBook(prev, lessonId, blockId, (blk) =>
                  blk.kind === "message-ref" ? { ...blk, editedBlocks } : blk
                ));
              }}
              onResetBlockExclusions={(lessonId, blockId) => {
                setBook((prev) => updateLessonBlockInBook(prev, lessonId, blockId, (blk) =>
                  blk.kind === "message-ref" ? { ...blk, excludedSegments: undefined } : blk
                ));
              }}
            />
          )}
        </main>

        {/* Modals */}
        {quickInitOpen && sourcesList.length > 0 && (
          <QuickInitModal
            sources={sourcesList}
            initialSelectedIds={quickInitInitialIds}
            onConfirm={handleQuickInitConfirm}
            onClose={() => {
              setQuickInitOpen(false);
              setQuickInitInitialIds(undefined);
            }}
          />
        )}

        {exportModalOpen && (
          <ExportModal
            bookTitle={book.title}
            chapterCount={stats.chapters}
            lessonCount={stats.includedLessons}
            initialSettings={book.exportSettings || { ...DEFAULT_EXPORT_SETTINGS, splitMode: "per-lesson" }}
            onExport={handleExport}
            onClose={() => setExportModalOpen(false)}
          />
        )}

        {/* Full-screen Drag & Drop overlay */}
        {dragging && (
          <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-background/85 backdrop-blur-sm">
            <div className="rounded-2xl border-2 border-dashed border-input bg-card px-10 py-8 text-center shadow-lg">
              <p className="text-base font-semibold text-foreground">释放文件以导入全局素材库</p>
              <p className="mt-1 text-xs text-muted-foreground">
                支持 `*-source.zip`、历史 `*-mdx.zip` / `*-html.zip` 或 `.json`（纯会话包将自动入库而不覆盖当前教材）
              </p>
            </div>
          </div>
        )}
      </div>
    </>
  );
}
