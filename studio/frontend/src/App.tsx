import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Globe,
  Library,
  Loader2,
  PanelLeft,
  PanelLeftClose,
  Sparkles,
  Upload,
  X
} from "lucide-react";
import {
  DEFAULT_EXPORT_SETTINGS,
  DEFAULT_SITE_CONFIG,
  type ExportFormat,
  type ExportSettings,
  type PageBlock,
  type PageInitStrategy,
  type SiteConfig,
  type SourceConversation,
  type StudioProject
} from "@core/contracts";
import { DIL_RUNTIME_CSS } from "@core/dil-runtime";
import { KATEX_INLINE_CSS } from "@core/generated-katex-css";
import {
  addBlockToPage,
  addMessageBlocksToPage,
  addPageToSection,
  addSectionToProject,
  appendSectionsToProject,
  collectAssetsForProject,
  collectUsedProjectIds,
  convertBlockToEditable,
  countProjectStats,
  createEmptyProject,
  deletePageFromProject,
  deleteSectionFromProject,
  findPageInProject,
  mergeBlockWithPreviousInPage,
  mergePageIntoPrevious,
  mergeSourceIntoRecord,
  movePageInProject,
  removeBlockFromPage,
  renamePageInProject,
  renameSectionInProject,
  reorderBlockInPage,
  reorderSectionsInProject,
  replacePageBlockWithBlocks,
  restoreBlockFromSource,
  splitGalleryBlockToImagesInPage,
  splitMarkdownBlockInPage,
  toggleBlockIncludedInProject,
  togglePageIncludedInProject,
  toggleSectionCollapsedInProject,
  updatePageBlockInProject,
  type NewPageBlockDraft
} from "@core/project";
import { extractMessageTitle } from "@core/bundle";
import { LONG_TASK_BUDGET_MS, yieldToMain } from "@core/yield";
import { EXPORT_PAGE_CSS } from "@runtime/ConversationPreview";
import { Button } from "@ui/button";
import { Input } from "@ui/input";
import { ExportModal } from "./components/ExportModal";
import { OutlineSidebar } from "./components/OutlineSidebar";
import { PageCanvas } from "./components/PageCanvas";
import { PublishSiteModal } from "./components/PublishSiteModal";
import { QuickInitModal } from "./components/QuickInitModal";
import { RightDrawer } from "./components/RightDrawer";
import { exportProjectAsync, exportSourcesPackAsync, triggerStudioDownload } from "./loaders/exporter";
import { buildAssetUrlMap, importStudioFile } from "./loaders/importer";
import { exportStaticSiteZipAsync, publishStaticSiteAsync, resolveSitePreviewUrl } from "./loaders/site-publisher";
import {
  approvePairRequest,
  deleteProjectFromDb,
  deleteSourceFromDb,
  getSitePublishStatus,
  getStudioBackendMode,
  isDesktopRuntime,
  listPendingPairRequests,
  loadSiteConfig,
  loadStudioSnapshot,
  openExternalUrl,
  rejectPairRequest,
  saveProjectToDb,
  saveSiteConfig,
  saveSourcesToDb,
  setLastActiveProjectId,
  setStudioAuthToken,
  StudioUnauthorizedError,
  type PendingPairRequest,
  type SitePublishStatus
} from "./storage/studio-db";

function firstPageId(project: StudioProject): string | null {
  for (const sec of project.sections) {
    if (sec.pages.length > 0) return sec.pages[0]!.id;
  }
  return null;
}

function formatSavedTime(date: Date): string {
  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

function isMacDesktop(): boolean {
  if (typeof navigator === "undefined") return false;
  return getStudioBackendMode() === "desktop" && /Mac|Darwin/i.test(navigator.platform || navigator.userAgent || "");
}

export function App() {
  const [sourcesMap, setSourcesMap] = useState<Record<string, SourceConversation>>({});
  const [projects, setProjects] = useState<StudioProject[]>([]);
  const [project, setProject] = useState<StudioProject>(() => createEmptyProject("未命名项目"));
  const [dbReady, setDbReady] = useState(false);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [lastSavedAt, setLastSavedAt] = useState<Date | null>(null);

  // Layout state
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [rightDrawerOpen, setRightDrawerOpen] = useState(false);
  const [rightDrawerTab, setRightDrawerTab] = useState<"sources" | "editor">("sources");
  const [canvasMode, setCanvasMode] = useState<"page" | "overview">("page");
  const [activePageId, setActivePageId] = useState<string | null>(null);
  const [editingBlockRef, setEditingBlockRef] = useState<{ pageId: string; blockId: string } | null>(null);
  const [hideHiddenBlocks, setHideHiddenBlocks] = useState(false);

  // Modals
  const [quickInitOpen, setQuickInitOpen] = useState(false);
  const [quickInitInitialIds, setQuickInitInitialIds] = useState<string[] | undefined>(undefined);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [publishModalOpen, setPublishModalOpen] = useState(false);
  const [siteConfig, setSiteConfig] = useState<SiteConfig>({ ...DEFAULT_SITE_CONFIG });
  const [sitePublishStatus, setSitePublishStatus] = useState<SitePublishStatus | null>(null);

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

  // Collect assets from BOTH sources and the project's own assetHash-backed image blocks
  const allAssets = useMemo(
    () => collectAssetsForProject(project, sourcesMap),
    [project, sourcesMap]
  );
  const assetUrlMap = useMemo(() => buildAssetUrlMap(allAssets), [allAssets]);
  const stats = useMemo(() => countProjectStats(project), [project]);

  const activePair = useMemo(() => findPageInProject(project, activePageId), [project, activePageId]);
  const activeEditingBlock = useMemo(() => {
    if (!editingBlockRef) return undefined;
    const found = findPageInProject(project, editingBlockRef.pageId);
    const blk = found?.page.blocks.find((b) => b.id === editingBlockRef.blockId);
    return blk ? { pageId: editingBlockRef.pageId, block: blk } : undefined;
  }, [project, editingBlockRef]);

  const flashBanner = useCallback((message: string, actionLabel?: string, onAction?: () => void) => {
    setStatusBanner({ message, actionLabel, onAction });
  }, []);

  const loadSnapshotFromBackend = useCallback(async (initial = false) => {
    try {
      const snap = await loadStudioSnapshot();
      setNeedsRemoteToken(false);
      const srcRecord = Object.fromEntries(snap.sources.map((s) => [s.id, s]));
      setSourcesMap(srcRecord);
      setProjects(snap.projects);
      if (initial) {
        void loadSiteConfig().then(setSiteConfig).catch(() => undefined);
        void getSitePublishStatus().then(setSitePublishStatus).catch(() => undefined);
      }
      if (initial) {
        const target = (snap.lastActiveProjectId
          ? snap.projects.find((p) => p.id === snap.lastActiveProjectId)
          : undefined) || snap.projects[0];
        if (target) {
          setProject(target);
          setActivePageId(firstPageId(target));
          setSaveState("saved");
          setLastSavedAt(target.updatedAt ? new Date(target.updatedAt) : new Date());
          setRightDrawerOpen(target.sections.length === 0 && snap.sources.length > 0);
        } else {
          setRightDrawerOpen(snap.sources.length > 0);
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

  useEffect(() => {
    void loadSnapshotFromBackend(true);
  }, [loadSnapshotFromBackend]);

  useEffect(() => {
    const onFocus = () => {
      if (getStudioBackendMode() !== "memory" && !needsRemoteToken) {
        void loadSnapshotFromBackend(false);
      }
    };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [loadSnapshotFromBackend, needsRemoteToken]);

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

  useEffect(() => {
    if (activePageId && findPageInProject(project, activePageId)) return;
    setActivePageId(firstPageId(project));
  }, [project, activePageId]);

  // Debounced auto-save current project
  useEffect(() => {
    if (!dbReady) return;
    const existsInDb = projects.some((p) => p.id === project.id);
    if (project.sections.length === 0 && !existsInDb) return;
    setSaveState("saving");
    const timer = setTimeout(() => {
      void saveProjectToDb(project)
        .then(() => {
          setLastActiveProjectId(project.id);
          setProjects((prev) => {
            const others = prev.filter((p) => p.id !== project.id);
            return [project, ...others].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
          });
          setSaveState("saved");
          setLastSavedAt(new Date());
        })
        .catch(() => setSaveState("error"));
    }, 300);
    return () => clearTimeout(timer);
  }, [project, dbReady]);

  const handleFiles = useCallback(async (fileList: FileList | File[]) => {
    const files = Array.from(fileList);
    if (!files.length) return;
    setError("");

    try {
      let nextSourcesMap = { ...sourcesMap };
      const addedSources: SourceConversation[] = [];
      let importedProject: StudioProject | null = null;

      let deadline = performance.now() + LONG_TASK_BUDGET_MS;
      for (const file of files) {
        const result = await importStudioFile(file);
        for (const src of result.sources) {
          const merged = mergeSourceIntoRecord(nextSourcesMap, src);
          nextSourcesMap = merged.sources;
          const resolved = nextSourcesMap[merged.resolvedId];
          if (resolved) addedSources.push(resolved);
        }
        if (result.kind === "project") {
          importedProject = result.project;
        }
        if (performance.now() >= deadline) {
          await yieldToMain();
          deadline = performance.now() + LONG_TASK_BUDGET_MS;
        }
      }

      if (addedSources.length > 0) {
        const saved = await saveSourcesToDb(addedSources).catch(() => addedSources);
        const updatedMap = { ...nextSourcesMap };
        for (const s of saved) updatedMap[s.id] = s;
        setSourcesMap(updatedMap);
      }

      if (importedProject) {
        setProject(importedProject);
        setActivePageId(firstPageId(importedProject));
        setLastActiveProjectId(importedProject.id);
        await saveProjectToDb(importedProject).catch(() => undefined);
        setProjects((prev) => [importedProject!, ...prev.filter((p) => p.id !== importedProject!.id)]);
        flashBanner(`已导入项目《${importedProject.title}》（同时同步 ${addedSources.length} 个会话至素材库）`);
      } else if (addedSources.length > 0) {
        const addedIds = addedSources.map((s) => s.id);
        setRightDrawerOpen(true);
        setRightDrawerTab("sources");
        flashBanner(
          `已将 ${addedSources.length} 个会话存入全局素材库（未修改当前项目目录）`,
          "立即生成页面",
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

  const handleCreateNewProject = () => {
    const fresh = createEmptyProject(`新项目 ${projects.length + 1}`);
    setProject(fresh);
    setActivePageId(null);
    setEditingBlockRef(null);
    setSaveState("idle");
    setLastSavedAt(null);
    setRightDrawerOpen(true);
    setRightDrawerTab("sources");
    flashBanner("已创建空白项目，可手动新建分组或从右侧素材库快速生成");
  };

  const handleSelectProject = (target: StudioProject) => {
    setProject(target);
    setActivePageId(firstPageId(target));
    setEditingBlockRef(null);
    setLastActiveProjectId(target.id);
    setSaveState("saved");
    setLastSavedAt(target.updatedAt ? new Date(target.updatedAt) : new Date());
  };

  const handleDeleteProject = async (id: string) => {
    await deleteProjectFromDb(id).catch(() => undefined);
    const remaining = projects.filter((p) => p.id !== id);
    setProjects(remaining);
    if (project.id === id) {
      if (remaining.length > 0) {
        handleSelectProject(remaining[0]!);
      } else {
        const fresh = createEmptyProject("未命名项目");
        setProject(fresh);
        setActivePageId(null);
        setEditingBlockRef(null);
        setLastActiveProjectId(null);
        setSaveState("idle");
        setLastSavedAt(null);
      }
    }
  };

  const handleQuickInitConfirm = (
    selectedSources: SourceConversation[],
    options: { strategy: PageInitStrategy; useSelectedOnly: boolean }
  ) => {
    const res = appendSectionsToProject(project, selectedSources, {
      strategy: options.strategy,
      sortOrder: "selection",
      useSelectedOnly: options.useSelectedOnly
    });
    const nextProject = project.sections.length === 0 && project.title === "未命名项目" && selectedSources.length === 1
      ? { ...res.project, title: selectedSources[0]!.document.title || res.project.title }
      : res.project;
    setProject(nextProject);
    const firstNewPage = res.addedSections[0]?.pages[0]?.id;
    if (firstNewPage) {
      setActivePageId(firstNewPage);
      setCanvasMode("page");
    }
    setQuickInitOpen(false);
    setQuickInitInitialIds(undefined);
    flashBanner(`已生成 ${res.addedSections.length} 个分组 · ${res.addedSections.reduce((n, s) => n + s.pages.length, 0)} 个页面`);
  };

  const handleDeleteSource = async (sourceId: string) => {
    await deleteSourceFromDb(sourceId).catch(() => undefined);
    setSourcesMap((prev) => {
      const { [sourceId]: _removed, ...rest } = prev;
      return rest;
    });
  };

  const handleAddFirstSection = () => {
    const secRes = addSectionToProject(project, "分组 1");
    const pageRes = addPageToSection(secRes.project, secRes.section.id, "页面 01");
    setProject(pageRes.project);
    setActivePageId(pageRes.page.id);
    setCanvasMode("page");
  };

  const handleExport = (format: ExportFormat, settings: ExportSettings) => {
    setError("");
    const nextProject = { ...project, exportSettings: settings };
    setProject(nextProject);
    void (async () => {
      try {
        const output = await exportProjectAsync(nextProject, sourcesMap, format, settings);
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
        const output = await exportSourcesPackAsync(sourcesList, "Refolio-素材库备份");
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

  const persistSiteAndProjects = async (nextConfig: SiteConfig, updatedProjects: StudioProject[]) => {
    setSiteConfig(nextConfig);
    await saveSiteConfig(nextConfig).catch(() => undefined);

    const existingById = new Map(projects.map((p) => [p.id, p]));
    for (const p of updatedProjects) {
      const prev = existingById.get(p.id);
      if (!prev || prev.updatedAt !== p.updatedAt) {
        await saveProjectToDb(p).catch(() => undefined);
      }
    }
    setProjects(updatedProjects);
    const updatedCurrent = updatedProjects.find((p) => p.id === project.id);
    if (updatedCurrent && updatedCurrent.updatedAt !== project.updatedAt) {
      setProject(updatedCurrent);
    }
  };

  useEffect(() => {
    const onDocumentClick = (event: MouseEvent) => {
      if (event.defaultPrevented || !isDesktopRuntime()) return;
      const target = event.target as HTMLElement | null;
      const anchor = target?.closest<HTMLAnchorElement>('a[target="_blank"][href]');
      if (!anchor) return;
      const href = anchor.getAttribute("href")?.trim() || "";
      if (!/^https?:\/\//i.test(href)) return;
      event.preventDefault();
      void openExternalUrl(href);
    };
    document.addEventListener("click", onDocumentClick);
    return () => document.removeEventListener("click", onDocumentClick);
  }, []);

  const handlePublishStaticSite = async (
    nextConfig: SiteConfig,
    updatedProjects: StudioProject[],
    selectedProjects: StudioProject[]
  ) => {
    setError("");
    await persistSiteAndProjects(nextConfig, updatedProjects);
    const { result, status } = await publishStaticSiteAsync(nextConfig, selectedProjects, sourcesMap);
    setSitePublishStatus(status);
    const previewUrl = resolveSitePreviewUrl(status);
    flashBanner(
      `静态教程站已发布（${result.stats.projectCount} 个项目 · ${result.stats.pageCount} 页）`,
      "打开读者端",
      () => { void openExternalUrl(previewUrl); }
    );
  };

  const handleDownloadStaticSiteZip = async (
    nextConfig: SiteConfig,
    updatedProjects: StudioProject[],
    selectedProjects: StudioProject[]
  ) => {
    setError("");
    await persistSiteAndProjects(nextConfig, updatedProjects);
    const { result, output } = await exportStaticSiteZipAsync(nextConfig, selectedProjects, sourcesMap);
    await triggerStudioDownload(output);
    flashBanner(`已打包可部署静态站 ${output.filename}（${result.stats.pageCount} 页）`);
  };

  const handleAddBlockToPage = (pageId: string, draft: NewPageBlockDraft, insertIndex?: number) => {
    const res = addBlockToPage(project, pageId, draft, insertIndex);
    setProject(res.project);
    setEditingBlockRef({ pageId, blockId: res.block.id });
    setRightDrawerOpen(true);
    setRightDrawerTab("editor");
  };

  return (
    <>
      <style>{`${KATEX_INLINE_CSS}\n${DIL_RUNTIME_CSS}\n${EXPORT_PAGE_CSS}`}</style>
      <div
        className="relative flex h-screen w-full flex-col overflow-hidden bg-background text-foreground"
        onDragOver={(e) => {
          const isFiles = Array.from(e.dataTransfer?.types || []).includes("Files");
          if (!isFiles) return;
          e.preventDefault();
          if (!dragging) setDragging(true);
        }}
        onDragLeave={(e) => {
          if (!dragging) return;
          const related = e.relatedTarget as Node | null;
          if (!related || !e.currentTarget.contains(related)) {
            setDragging(false);
          }
        }}
        onDrop={(e) => {
          setDragging(false);
          const isFiles = Array.from(e.dataTransfer?.types || []).includes("Files");
          if (!isFiles) return;
          e.preventDefault();
          if (e.dataTransfer.files?.length) void handleFiles(e.dataTransfer.files);
        }}
      >
        {/* Minimalist 48px Top Header */}
        <header
          className={`wails-drag-bar relative z-20 flex h-12 w-full shrink-0 items-center justify-between gap-3 border-b border-border bg-card pr-3.5 ${
            isMacDesktop() ? "pl-20" : "pl-3.5"
          }`}
        >
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <Button
              variant="ghost"
              size="sm"
              className="h-7 w-7 shrink-0 px-0 text-muted-foreground hover:text-foreground"
              onClick={() => setSidebarOpen((v) => !v)}
              title={sidebarOpen ? "收起目录" : "展开目录"}
              aria-label={sidebarOpen ? "收起目录" : "展开目录"}
            >
              {sidebarOpen ? <PanelLeftClose className="size-4" /> : <PanelLeft className="size-4" />}
            </Button>

            {!sidebarOpen && (
              <button
                type="button"
                onClick={() => setSidebarOpen(true)}
                title="点击展开目录切换或管理项目"
                className="max-w-48 cursor-pointer truncate rounded-md px-1.5 py-0.5 text-xs font-semibold text-foreground hover:bg-secondary"
              >
                {project.title}
              </button>
            )}

            {saveState !== "idle" && (
              <span
                className="hidden shrink-0 items-center gap-1.5 text-[11px] text-muted-foreground sm:inline-flex"
                title={lastSavedAt ? `最近保存时间：${lastSavedAt.toLocaleString()}` : undefined}
              >
                {saveState === "saving" && (
                  <>
                    <Loader2 className="size-3 motion-safe:animate-spin text-muted-foreground" aria-hidden="true" />
                    <span>保存中…</span>
                  </>
                )}
                {saveState === "saved" && (
                  <>
                    <CheckCircle2 className="size-3 text-emerald-600 dark:text-emerald-400" />
                    <span>已保存{lastSavedAt ? ` · ${formatSavedTime(lastSavedAt)}` : ""}</span>
                  </>
                )}
                {saveState === "error" && (
                  <>
                    <AlertCircle className="size-3 text-destructive" />
                    <span className="text-destructive">保存失败</span>
                  </>
                )}
              </span>
            )}
          </div>

          {/* Center: Single Page vs Full Overview */}
          <nav className="flex shrink-0 items-center gap-0.5 rounded-full border border-border bg-muted/70 p-0.5" aria-label="画布视图">
            {([
              ["page", "单页编辑"],
              ["overview", "全文通览"]
            ] as const).map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                aria-pressed={canvasMode === mode}
                onClick={() => setCanvasMode(mode)}
                className={`cursor-pointer rounded-full px-3 py-1 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-ring ${
                  canvasMode === mode ? "bg-card text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {label}
              </button>
            ))}
          </nav>

          {/* Right: Import + Source Drawer + Primary Export */}
          <div className="flex flex-1 shrink-0 items-center justify-end gap-1.5">
            <input
              ref={fileInputRef}
              type="file"
              className="sr-only"
              aria-label="导入会话源包或项目工程"
              multiple
              accept=".zip,.json,application/zip,application/json"
              onChange={(e) => {
                if (e.target.files?.length) void handleFiles(e.target.files);
                e.target.value = "";
              }}
            />
            <Button
              variant="ghost"
              size="sm"
              className="h-7 w-7 rounded-full px-0 text-muted-foreground hover:text-foreground"
              onClick={() => fileInputRef.current?.click()}
              title="导入素材或项目（.zip / .json）"
              aria-label="导入素材"
            >
              <Upload className="size-3.5" />
            </Button>
            <Button
              variant={rightDrawerOpen ? "secondary" : "outline"}
              size="sm"
              className="h-7 gap-1.5 rounded-full px-2.5 text-xs"
              onClick={() => setRightDrawerOpen((v) => !v)}
              title="打开或收起全局素材库"
            >
              <Library className="size-3.5" />
              <span>素材库</span>
              {sourcesList.length > 0 && (
                <span className="rounded-full bg-muted px-1.5 py-0 text-[10px] font-medium text-muted-foreground">
                  {sourcesList.length}
                </span>
              )}
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="h-7 gap-1.5 rounded-full px-2.5 text-xs"
              disabled={stats.includedPages === 0 && !projects.some((p) => countProjectStats(p).includedPages > 0)}
              onClick={() => setPublishModalOpen(true)}
              title="编译静态博客/教程站并发布或下载可部署包"
            >
              <Globe className="size-3.5" />
              <span>发布站点</span>
            </Button>
            <Button
              variant="default"
              size="sm"
              className="h-7 gap-1.5 rounded-full px-3 text-xs"
              disabled={stats.includedPages === 0}
              onClick={() => setExportModalOpen(true)}
            >
              <Download className="size-3.5" />
              <span>导出</span>
            </Button>
          </div>
        </header>

        {/* Remote Studio Bearer Token bar */}
        {needsRemoteToken && getStudioBackendMode() === "remote" && (
          <form
            className="flex shrink-0 items-center justify-between gap-3 border-b border-border bg-secondary px-4 py-2 text-xs"
            onSubmit={(e) => {
              e.preventDefault();
              void handleSubmitRemoteToken();
            }}
          >
            <label htmlFor="remote-studio-token" className="font-medium text-foreground">
              远程 Studio 需要 API Token 认证：
            </label>
            <div className="flex items-center gap-2">
              <Input
                id="remote-studio-token"
                type="password"
                autoComplete="current-password"
                value={tokenInput}
                onChange={(e) => setTokenInput(e.target.value)}
                placeholder="输入 Bearer Token (rfl_...)"
                className="h-7 w-64 text-xs"
              />
              <Button type="submit" size="sm" variant="default" className="h-7 px-3 text-xs">
                连接
              </Button>
            </div>
          </form>
        )}

        {/* Pending Chrome Extension pairing requests */}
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
            <OutlineSidebar
              project={project}
              projects={projects}
              activePageId={activePageId}
              sourceCount={sourcesList.length}
              onSelectProject={handleSelectProject}
              onCreateNewProject={handleCreateNewProject}
              onRenameProject={(title) => setProject((prev) => ({ ...prev, title, updatedAt: new Date().toISOString() }))}
              onDeleteProject={(projectId) => { void handleDeleteProject(projectId); }}
              onSelectPage={(pageId) => {
                setActivePageId(pageId);
                setCanvasMode("page");
                setEditingBlockRef(null);
              }}
              onAddSection={(title) => setProject((prev) => addSectionToProject(prev, title).project)}
              onRenameSection={(secId, title) => setProject((prev) => renameSectionInProject(prev, secId, title))}
              onToggleSectionCollapsed={(secId) => setProject((prev) => toggleSectionCollapsedInProject(prev, secId))}
              onReorderSection={(from, to) => setProject((prev) => reorderSectionsInProject(prev, from, to))}
              onDeleteSection={(secId) => setProject((prev) => deleteSectionFromProject(prev, secId, { preservePages: true }))}
              onAddPage={(secId) => {
                const res = addPageToSection(project, secId, `页面 ${stats.pages + 1}`);
                setProject(res.project);
                setActivePageId(res.page.id);
                setCanvasMode("page");
              }}
              onRenamePage={(pageId, title) => setProject((prev) => renamePageInProject(prev, pageId, title))}
              onTogglePageIncluded={(pageId) => setProject((prev) => togglePageIncludedInProject(prev, pageId))}
              onDeletePage={(pageId) => setProject((prev) => deletePageFromProject(prev, pageId))}
              onMovePage={(pageId, targetSecId, idx) => setProject((prev) => movePageInProject(prev, pageId, targetSecId, idx))}
              onMergePageIntoPrev={(pageId) => {
                const res = mergePageIntoPrevious(project, pageId);
                setProject(res.project);
                if (res.targetPageId) setActivePageId(res.targetPageId);
                flashBanner("已将该页内容块合并到上一页");
              }}
              onOpenQuickInit={() => {
                setQuickInitInitialIds(undefined);
                setQuickInitOpen(true);
              }}
            />
          )}

          <PageCanvas
            mode={canvasMode}
            project={project}
            activeSection={activePair?.section}
            activePage={activePair?.page}
            activeBlockId={editingBlockRef?.blockId || null}
            sidebarOpen={sidebarOpen}
            hideHiddenBlocks={hideHiddenBlocks}
            sources={sourcesMap}
            assetUrlMap={assetUrlMap}
            onToggleHideHidden={() => setHideHiddenBlocks((v) => !v)}
            onSelectPage={(pageId) => {
              setActivePageId(pageId);
              setCanvasMode("page");
            }}
            onRenamePage={(pageId, title) => setProject((prev) => renamePageInProject(prev, pageId, title))}
            onSelectBlock={(pageId, blockId) => {
              setEditingBlockRef({ pageId, blockId });
            }}
            onEditBlock={(pageId, blockId) => {
              setEditingBlockRef({ pageId, blockId });
              setRightDrawerOpen(true);
              setRightDrawerTab("editor");
            }}
            onUpdateBlock={(pageId, blockId, updater: (b: PageBlock) => PageBlock) => {
              setProject((prev) => updatePageBlockInProject(prev, pageId, blockId, updater));
            }}
            onToggleBlockIncluded={(pageId, blockId) =>
              setProject((prev) => toggleBlockIncludedInProject(prev, pageId, blockId))
            }
            onRemoveBlock={(pageId, blockId) => {
              setProject((prev) => removeBlockFromPage(prev, pageId, blockId));
              if (editingBlockRef?.blockId === blockId) setEditingBlockRef(null);
            }}
            onReorderBlock={(pageId, from, to) => setProject((prev) => reorderBlockInPage(prev, pageId, from, to))}
            onMergeBlockWithPrev={(pageId, blockId) => {
              const res = mergeBlockWithPreviousInPage(project, pageId, blockId);
              setProject(res.project);
              if (res.targetBlockId && editingBlockRef?.blockId === blockId) {
                setEditingBlockRef({ pageId, blockId: res.targetBlockId });
              }
            }}
            onAddBlockToPage={handleAddBlockToPage}
            onOpenSourcesDrawer={() => {
              setRightDrawerOpen(true);
              setRightDrawerTab("sources");
            }}
            onAddFirstSection={handleAddFirstSection}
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
              allProjects={projects.some((p) => p.id === project.id) ? projects : [project, ...projects]}
              currentProject={project}
              activePageId={activePageId}
              assetUrlMap={assetUrlMap}
              editingBlock={activeEditingBlock}
              onExportSourcesPack={handleExportSourcesPack}
              onQuickCreateSectionFromSource={(src) => {
                setQuickInitInitialIds([src.id]);
                setQuickInitOpen(true);
              }}
              onDeleteSource={(id) => { void handleDeleteSource(id); }}
              onAddMessageToCurrentPage={(src, msgId) => {
                if (!activePageId) return;
                const res = addMessageBlocksToPage(project, activePageId, src, msgId);
                setProject(res.project);
                flashBanner(`已将消息拆解为 ${res.blocks.length} 个独立内容块并加入当前页`);
              }}
              onAddMessageAsNewPage={(src, msgId) => {
                const msg = src.document.messages.find((m) => m.id === msgId);
                const title = msg ? extractMessageTitle(msg) : "新页面";
                const created = addPageToSection(project, activePair?.section.id, title);
                const withBlocks = addMessageBlocksToPage(created.project, created.page.id, src, msgId);
                setProject(withBlocks.project);
                setActivePageId(created.page.id);
                setCanvasMode("page");
                flashBanner(`已新建页面《${title}》（拆解出 ${withBlocks.blocks.length} 个内容块）`);
              }}
              onUpdateBlock={(pageId, blockId, updater: (b: PageBlock) => PageBlock) => {
                setProject((prev) => updatePageBlockInProject(prev, pageId, blockId, updater));
              }}
              onRestoreBlock={(pageId, blockId) => {
                setProject((prev) => updatePageBlockInProject(prev, pageId, blockId, (blk) =>
                  restoreBlockFromSource(blk, sourcesMap) || blk
                ));
                flashBanner("已将该内容块恢复为素材原文");
              }}
              onSplitMarkdownBlock={(pageId, blockId) => {
                const res = splitMarkdownBlockInPage(project, pageId, blockId);
                setProject(res.project);
                flashBanner(`已拆分为 ${res.blocks.length} 个独立 Markdown 块`);
              }}
              onSplitGalleryBlock={(pageId, blockId) => {
                const res = splitGalleryBlockToImagesInPage(project, pageId, blockId);
                setProject(res.project);
                if (res.blocks[0]) setEditingBlockRef({ pageId, blockId: res.blocks[0].id });
                flashBanner(`已将图集拆分为 ${res.blocks.length} 个独立图片块`);
              }}
              onConvertBlockToEditable={(pageId, blockId) => {
                const found = findPageInProject(project, pageId);
                const target = found?.page.blocks.find((b) => b.id === blockId);
                if (!target) return;
                const { blockIds } = collectUsedProjectIds(project);
                const converted = convertBlockToEditable(target, blockIds);
                setProject(replacePageBlockWithBlocks(project, pageId, blockId, converted));
                if (converted[0]) setEditingBlockRef({ pageId, blockId: converted[0].id });
                flashBanner("已转换为可编辑内容块");
              }}
            />
          )}
        </main>

        {/* Modals */}
        {quickInitOpen && (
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
            projectTitle={project.title}
            sectionCount={stats.sections}
            pageCount={stats.includedPages}
            initialSettings={project.exportSettings || { ...DEFAULT_EXPORT_SETTINGS, splitMode: "per-page" }}
            onExport={handleExport}
            onClose={() => setExportModalOpen(false)}
          />
        )}

        {publishModalOpen && (
          <PublishSiteModal
            projects={projects.some((p) => p.id === project.id) ? projects : [project, ...projects]}
            currentProjectId={project.id}
            initialConfig={siteConfig}
            publishStatus={sitePublishStatus}
            backendMode={getStudioBackendMode()}
            onPublish={handlePublishStaticSite}
            onDownloadZip={handleDownloadStaticSiteZip}
            onClose={() => setPublishModalOpen(false)}
          />
        )}

        {/* Drag-and-drop overlay */}
        {dragging && (
          <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-background/80 backdrop-blur-xs">
            <div className="rounded-3xl border-2 border-dashed border-primary bg-card px-10 py-8 text-center shadow-xl">
              <Upload className="mx-auto size-8 text-primary" />
              <p className="mt-3 text-sm font-semibold text-foreground">松开导入会话源包或项目工程</p>
              <p className="mt-1 text-xs text-muted-foreground">支持多个 -source.zip / -mdx.zip / -html.zip / .json 同时拖入</p>
            </div>
          </div>
        )}
      </div>
    </>
  );
}
