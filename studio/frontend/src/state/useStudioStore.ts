import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  DEFAULT_SITE_CONFIG,
  type ExportFormat,
  type ExportSettings,
  type PageBlock,
  type PageInitStrategy,
  type SiteConfig,
  type SourceConversation,
  type StudioProject
} from "@core/contracts";
import {
  addBlockToPage,
  addMessageBlocksToPage,
  addPageToSection,
  addSectionToProject,
  appendSectionsToProject,
  collectAssetsForProject,
  collectUsedProjectIds,
  convertBlockToEditable,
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
import { exportProjectAsync, exportSourcesPackAsync, triggerStudioDownload } from "../loaders/exporter";
import { buildAssetUrlMap, importStudioFile } from "../loaders/importer";
import { exportStaticSiteZipAsync, publishStaticSiteAsync, resolveSitePreviewUrl } from "../loaders/site-publisher";
import {
  approvePairRequest,
  deleteProjectFromDb,
  deleteSourceFromDb,
  getSitePublishStatus,
  getStudioAuthToken,
  getStudioBackendMode,
  getStudioHealth,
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
} from "../storage/studio-db";
import type { StudioRoute } from "../router";

export type QuickInitTarget =
  | { mode: "new-project"; initialSourceIds?: string[] }
  | { mode: "append-project"; projectId: string; initialSourceIds?: string[] };

export type StatusBanner = {
  message: string;
  actionLabel?: string;
  onAction?: () => void;
};

export function firstPageId(project?: StudioProject | null): string | null {
  if (!project) return null;
  for (const sec of project.sections) {
    if (sec.pages.length > 0) return sec.pages[0]!.id;
  }
  return null;
}

export function isMacDesktop(): boolean {
  if (typeof navigator === "undefined") return false;
  return getStudioBackendMode() === "desktop" && /Mac|Darwin/i.test(navigator.platform || navigator.userAgent || "");
}

export function useStudioStore(
  route: StudioRoute,
  navigate: (next: StudioRoute, options?: { replace?: boolean }) => void
) {
  const [sourcesMap, setSourcesMap] = useState<Record<string, SourceConversation>>({});
  const [projects, setProjects] = useState<StudioProject[]>([]);
  const [lastActiveProjectId, setLastActiveProjectIdState] = useState<string | null>(null);
  const [openProjectIds, setOpenProjectIds] = useState<string[]>([]);
  const [lastProjectsTab, setLastProjectsTab] = useState<"all" | string>("all");
  const [dbReady, setDbReady] = useState(false);

  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [lastSavedAt, setLastSavedAt] = useState<Date | null>(null);

  // Editor transient state (preserved when temporarily switching to Sources/Site via Icon Rail)
  const [activePageIdByProject, setActivePageIdByProject] = useState<Record<string, string | null>>({});
  const [editingBlockRef, setEditingBlockRef] = useState<{ pageId: string; blockId: string } | null>(null);
  const [rightPanelMode, setRightPanelMode] = useState<"closed" | "inspector" | "insert-sources">("closed");
  const [hideHiddenBlocks, setHideHiddenBlocks] = useState(false);
  const [outlineOpen, setOutlineOpen] = useState(true);

  // Modals
  const [quickInitTarget, setQuickInitTarget] = useState<QuickInitTarget | null>(null);
  const [exportTargetProjectId, setExportTargetProjectId] = useState<string | null>(null);

  // Site state
  const [siteConfig, setSiteConfig] = useState<SiteConfig>({ ...DEFAULT_SITE_CONFIG });
  const [sitePublishStatus, setSitePublishStatus] = useState<SitePublishStatus | null>(null);

  // Feedback, pairing & remote auth
  const [error, setError] = useState("");
  const [statusBanner, setStatusBanner] = useState<StatusBanner | null>(null);
  const [pendingPairs, setPendingPairs] = useState<PendingPairRequest[]>([]);
  const [needsRemoteToken, setNeedsRemoteToken] = useState(false);

  // Debounced project persistence tracking
  const projectsRef = useRef<StudioProject[]>([]);
  const openProjectIdsRef = useRef<string[]>([]);
  const dirtyProjectIdsRef = useRef<Set<string>>(new Set());
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    projectsRef.current = projects;
  }, [projects]);

  useEffect(() => {
    openProjectIdsRef.current = openProjectIds;
  }, [openProjectIds]);

  const sourcesList = useMemo(
    () => Object.values(sourcesMap).sort((a, b) => b.importedAt.localeCompare(a.importedAt)),
    [sourcesMap]
  );

  const currentProjectId = route.view === "editor"
    ? route.projectId
    : (lastProjectsTab !== "all" ? lastProjectsTab : lastActiveProjectId);
  const activeProject = useMemo(
    () => (currentProjectId ? projects.find((p) => p.id === currentProjectId) || null : null),
    [projects, currentProjectId]
  );

  const openProjects = useMemo(() => {
    const byId = new Map(projects.map((p) => [p.id, p]));
    return openProjectIds
      .map((id) => byId.get(id))
      .filter((p): p is StudioProject => Boolean(p));
  }, [projects, openProjectIds]);

  const activePageId = useMemo(() => {
    if (!activeProject) return null;
    const savedPageId = activePageIdByProject[activeProject.id];
    if (savedPageId && findPageInProject(activeProject, savedPageId)) {
      return savedPageId;
    }
    return firstPageId(activeProject);
  }, [activeProject, activePageIdByProject]);

  // Global asset URL map covering all sources + currently active project images
  const allAssets = useMemo(() => {
    const projectForAssets = activeProject || createEmptyProject("");
    return collectAssetsForProject(projectForAssets, sourcesMap);
  }, [activeProject, sourcesMap]);
  const assetUrlMap = useMemo(() => buildAssetUrlMap(allAssets), [allAssets]);

  const bannerTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const flashBanner = useCallback((message: string, actionLabel?: string, onAction?: () => void) => {
    setStatusBanner({ message, actionLabel, onAction });
    if (bannerTimerRef.current) clearTimeout(bannerTimerRef.current);
    bannerTimerRef.current = setTimeout(() => {
      setStatusBanner(null);
    }, actionLabel ? 10000 : 5000);
  }, []);

  useEffect(() => {
    return () => {
      if (bannerTimerRef.current) clearTimeout(bannerTimerRef.current);
    };
  }, []);

  const scheduleProjectSave = useCallback((updated: StudioProject) => {
    dirtyProjectIdsRef.current.add(updated.id);
    setSaveState("saving");
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => {
      void saveProjectToDb(updated)
        .then(() => {
          dirtyProjectIdsRef.current.delete(updated.id);
          setSaveState("saved");
          setLastSavedAt(new Date());
        })
        .catch(() => setSaveState("error"));
    }, 300);
  }, []);

  useEffect(() => {
    return () => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    };
  }, []);

  const mutateProject = useCallback((
    projectId: string,
    updater: (prev: StudioProject) => StudioProject,
    options?: { immediateSave?: boolean }
  ) => {
    const existing = projectsRef.current.find((p) => p.id === projectId);
    if (!existing) return;
    const nextProj = updater(existing);
    const nextList = projectsRef.current
      .map((p) => (p.id === projectId ? nextProj : p))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    projectsRef.current = nextList;
    setProjects(nextList);

    if (options?.immediateSave) {
      setSaveState("saving");
      void saveProjectToDb(nextProj)
        .then(() => {
          setSaveState("saved");
          setLastSavedAt(new Date());
        })
        .catch(() => setSaveState("error"));
    } else {
      scheduleProjectSave(nextProj);
    }
  }, [scheduleProjectSave]);

  const loadSnapshotFromBackend = useCallback(async (initial = false) => {
    try {
      const snap = await loadStudioSnapshot();
      setNeedsRemoteToken(false);
      const srcRecord = Object.fromEntries(snap.sources.map((s) => [s.id, s]));
      setSourcesMap(srcRecord);
      setProjects((prev) => {
        // Preserve any locally dirty projects in flight
        if (!initial && dirtyProjectIdsRef.current.size > 0) {
          const localById = new Map(prev.map((p) => [p.id, p]));
          return snap.projects
            .map((remote) => (dirtyProjectIdsRef.current.has(remote.id) ? (localById.get(remote.id) || remote) : remote))
            .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
        }
        return [...snap.projects].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      });
      if (initial) {
        void loadSiteConfig().then(setSiteConfig).catch(() => undefined);
        void getSitePublishStatus().then(setSitePublishStatus).catch(() => undefined);
        const preferred = (snap.lastActiveProjectId && snap.projects.some((p) => p.id === snap.lastActiveProjectId))
          ? snap.lastActiveProjectId
          : (snap.projects[0]?.id || null);
        setLastActiveProjectIdState(preferred);
        if (preferred) {
          const target = snap.projects.find((p) => p.id === preferred);
          if (target) {
            setSaveState("saved");
            setLastSavedAt(target.updatedAt ? new Date(target.updatedAt) : new Date());
          }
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

  // Keep open tabs and lastActiveProjectId synchronized when entering editor or switching to all projects
  useEffect(() => {
    if (route.view === "editor" && projects.some((p) => p.id === route.projectId)) {
      setOpenProjectIds((prev) => (prev.includes(route.projectId) ? prev : [...prev, route.projectId]));
      setLastProjectsTab(route.projectId);
      setLastActiveProjectIdState(route.projectId);
      setLastActiveProjectId(route.projectId);
      const target = projects.find((p) => p.id === route.projectId);
      if (target && !dirtyProjectIdsRef.current.has(target.id)) {
        setSaveState("saved");
        setLastSavedAt(target.updatedAt ? new Date(target.updatedAt) : new Date());
      }
    } else if (route.view === "projects") {
      setLastProjectsTab("all");
    }
  }, [route, projects]);

  // Prune any open tab IDs that no longer exist in projects once DB is ready
  useEffect(() => {
    if (!dbReady) return;
    const validIds = new Set(projects.map((p) => p.id));
    setOpenProjectIds((prev) => {
      const filtered = prev.filter((id) => validIds.has(id));
      return filtered.length === prev.length ? prev : filtered;
    });
  }, [dbReady, projects]);

  // If deep-linked to a deleted/missing project after DB loads, redirect gracefully to projects hub
  useEffect(() => {
    if (!dbReady) return;
    if (route.view === "editor" && !projects.some((p) => p.id === route.projectId)) {
      navigate({ view: "projects" }, { replace: true });
    }
  }, [dbReady, route, projects, navigate]);

  // Refresh snapshot on window focus (e.g. after Chrome extension pushes a new source)
  useEffect(() => {
    const onFocus = () => {
      if (getStudioBackendMode() !== "memory" && !needsRemoteToken) {
        void loadSnapshotFromBackend(false);
      }
    };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [loadSnapshotFromBackend, needsRemoteToken]);

  // Poll pending Chrome extension pair requests in local / desktop mode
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
    void poll();
    const timer = setInterval(() => { void poll(); }, 2500);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [dbReady]);

  const openProjectInEditor = useCallback((projectId: string) => {
    setOpenProjectIds((prev) => (prev.includes(projectId) ? prev : [...prev, projectId]));
    setLastProjectsTab(projectId);
    setLastActiveProjectIdState(projectId);
    setLastActiveProjectId(projectId);
    setEditingBlockRef(null);
    setRightPanelMode("closed");
    navigate({ view: "editor", projectId });
  }, [navigate]);

  const closeProjectTab = useCallback((projectId: string) => {
    const prev = openProjectIdsRef.current;
    const idx = prev.indexOf(projectId);
    if (idx === -1) {
      if (route.view === "editor" && route.projectId === projectId) {
        setEditingBlockRef(null);
        setRightPanelMode("closed");
        setLastProjectsTab("all");
        navigate({ view: "projects" });
      }
      return;
    }

    const nextIds = prev.filter((id) => id !== projectId);
    openProjectIdsRef.current = nextIds;
    setOpenProjectIds(nextIds);

    if (route.view === "editor" && route.projectId === projectId) {
      setEditingBlockRef(null);
      setRightPanelMode("closed");
      const fallbackId = nextIds[idx] ?? nextIds[idx - 1];
      if (fallbackId) {
        setLastProjectsTab(fallbackId);
        navigate({ view: "editor", projectId: fallbackId });
      } else {
        setLastProjectsTab("all");
        navigate({ view: "projects" });
      }
    } else if (lastProjectsTab === projectId) {
      setLastProjectsTab(nextIds[idx] ?? nextIds[idx - 1] ?? "all");
    }
  }, [route, lastProjectsTab, navigate]);

  const activateProjectsDomain = useCallback(() => {
    // Clicking "项目" while already editing a project tab returns to "全部项目"
    if (route.view === "editor") {
      setLastProjectsTab("all");
      navigate({ view: "projects" });
      return;
    }
    // Returning from Sources/Site/Settings restores the last active project tab if still open
    if (
      route.view !== "projects" &&
      lastProjectsTab !== "all" &&
      openProjectIds.includes(lastProjectsTab) &&
      projects.some((p) => p.id === lastProjectsTab)
    ) {
      navigate({ view: "editor", projectId: lastProjectsTab });
      return;
    }
    navigate({ view: "projects" });
  }, [route.view, lastProjectsTab, openProjectIds, projects, navigate]);

  const activateAllProjectsTab = useCallback(() => {
    setLastProjectsTab("all");
    navigate({ view: "projects" });
  }, [navigate]);

  const setActivePageId = useCallback((projectId: string, pageId: string | null) => {
    setActivePageIdByProject((prev) => ({ ...prev, [projectId]: pageId }));
    setEditingBlockRef(null);
  }, []);

  const handleCreateNewProject = useCallback(async (title?: string) => {
    const fresh = createEmptyProject(title || `新项目 ${projects.length + 1}`);
    const nextList = [fresh, ...projectsRef.current];
    projectsRef.current = nextList;
    setProjects(nextList);
    setOpenProjectIds((prev) => [...prev, fresh.id]);
    setLastProjectsTab(fresh.id);
    setLastActiveProjectIdState(fresh.id);
    setLastActiveProjectId(fresh.id);
    setEditingBlockRef(null);
    setRightPanelMode(sourcesList.length > 0 ? "insert-sources" : "closed");
    setSaveState("saving");
    try {
      await saveProjectToDb(fresh);
      setSaveState("saved");
      setLastSavedAt(new Date());
    } catch {
      setSaveState("error");
    }
    navigate({ view: "editor", projectId: fresh.id });
    flashBanner("已创建空白项目，可手动新建分组或从素材库快速生成");
    return fresh;
  }, [projects.length, sourcesList.length, navigate, flashBanner]);

  const handleRenameProject = useCallback((projectId: string, title: string) => {
    const trimmed = title.trim();
    if (!trimmed) return;
    mutateProject(projectId, (prev) => ({
      ...prev,
      title: trimmed,
      updatedAt: new Date().toISOString()
    }));
  }, [mutateProject]);

  const handleDeleteProject = useCallback(async (projectId: string) => {
    await deleteProjectFromDb(projectId).catch(() => undefined);
    const remaining = projectsRef.current.filter((p) => p.id !== projectId);
    projectsRef.current = remaining;
    setProjects(remaining);
    if (lastActiveProjectId === projectId) {
      const nextId = remaining[0]?.id || null;
      setLastActiveProjectIdState(nextId);
      setLastActiveProjectId(nextId);
    }
    closeProjectTab(projectId);
    flashBanner("项目已删除");
  }, [lastActiveProjectId, closeProjectTab, flashBanner]);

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
        const proj = importedProject;
        await saveProjectToDb(proj).catch(() => undefined);
        const nextList = [proj, ...projectsRef.current.filter((p) => p.id !== proj.id)]
          .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
        projectsRef.current = nextList;
        setProjects(nextList);
        setOpenProjectIds((prev) => (prev.includes(proj.id) ? prev : [...prev, proj.id]));
        setLastProjectsTab(proj.id);
        setLastActiveProjectIdState(proj.id);
        setLastActiveProjectId(proj.id);
        setActivePageIdByProject((prev) => ({ ...prev, [proj.id]: firstPageId(proj) }));
        navigate({ view: "editor", projectId: proj.id });
        flashBanner(`已导入项目《${proj.title}》（同时同步 ${addedSources.length} 个会话至素材库）`);
      } else if (addedSources.length > 0) {
        const addedIds = addedSources.map((s) => s.id);
        if (route.view === "editor" && activeProject) {
          setRightPanelMode("insert-sources");
          flashBanner(
            `已将 ${addedSources.length} 个会话存入全局素材库`,
            "生成到当前项目",
            () => {
              setQuickInitTarget({ mode: "append-project", projectId: activeProject.id, initialSourceIds: addedIds });
              setStatusBanner(null);
            }
          );
        } else {
          if (route.view === "sources") {
            navigate({ view: "sources", sourceId: addedIds[0] }, { replace: true });
          }
          flashBanner(
            `已导入 ${addedSources.length} 个会话到全局素材库`,
            "立即创建项目",
            () => {
              setQuickInitTarget({ mode: "new-project", initialSourceIds: addedIds });
              setStatusBanner(null);
            }
          );
        }
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "导入失败，请确认文件为导出的 .zip 或 .json");
    }
  }, [sourcesMap, route.view, activeProject, navigate, flashBanner]);

  const handleQuickInitConfirm = useCallback(async (
    selectedSources: SourceConversation[],
    options: { strategy: PageInitStrategy; useSelectedOnly: boolean }
  ) => {
    if (!quickInitTarget) return;

    if (quickInitTarget.mode === "new-project") {
      const defaultTitle = selectedSources.length === 1
        ? (selectedSources[0]!.document.title || `新项目 ${projects.length + 1}`)
        : `新项目 ${projects.length + 1}`;
      const base = createEmptyProject(defaultTitle);
      const res = appendSectionsToProject(base, selectedSources, {
        strategy: options.strategy,
        sortOrder: "selection",
        useSelectedOnly: options.useSelectedOnly
      });
      const createdProject = res.project;
      const nextList = [createdProject, ...projectsRef.current]
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      projectsRef.current = nextList;
      setProjects(nextList);
      setOpenProjectIds((prev) => [...prev, createdProject.id]);
      setLastProjectsTab(createdProject.id);
      setLastActiveProjectIdState(createdProject.id);
      setLastActiveProjectId(createdProject.id);
      const firstNewPage = res.addedSections[0]?.pages[0]?.id || firstPageId(createdProject);
      setActivePageIdByProject((prev) => ({ ...prev, [createdProject.id]: firstNewPage }));
      setQuickInitTarget(null);
      setRightPanelMode("closed");
      setSaveState("saving");
      try {
        await saveProjectToDb(createdProject);
        setSaveState("saved");
        setLastSavedAt(new Date());
      } catch {
        setSaveState("error");
      }
      navigate({ view: "editor", projectId: createdProject.id });
      flashBanner(
        `已创建《${createdProject.title}》（${res.addedSections.length} 个分组 · ${res.addedSections.reduce((n, s) => n + s.pages.length, 0)} 个页面）`
      );
      return;
    }

    // append-project mode
    const targetProj = projects.find((p) => p.id === quickInitTarget.projectId);
    if (!targetProj) {
      setQuickInitTarget(null);
      return;
    }
    const res = appendSectionsToProject(targetProj, selectedSources, {
      strategy: options.strategy,
      sortOrder: "selection",
      useSelectedOnly: options.useSelectedOnly
    });
    const nextProject = targetProj.sections.length === 0 && targetProj.title.startsWith("新项目") && selectedSources.length === 1
      ? { ...res.project, title: selectedSources[0]!.document.title || res.project.title }
      : res.project;
    mutateProject(targetProj.id, () => nextProject);
    const firstNewPage = res.addedSections[0]?.pages[0]?.id;
    if (firstNewPage) {
      setActivePageIdByProject((prev) => ({ ...prev, [targetProj.id]: firstNewPage }));
    }
    setQuickInitTarget(null);
    navigate({ view: "editor", projectId: targetProj.id });
    flashBanner(`已生成 ${res.addedSections.length} 个分组 · ${res.addedSections.reduce((n, s) => n + s.pages.length, 0)} 个页面`);
  }, [quickInitTarget, projects, mutateProject, navigate, flashBanner]);

  const handleDeleteSource = useCallback(async (sourceId: string) => {
    await deleteSourceFromDb(sourceId).catch(() => undefined);
    setSourcesMap((prev) => {
      const { [sourceId]: _removed, ...rest } = prev;
      return rest;
    });
    if (route.view === "sources" && route.sourceId === sourceId) {
      navigate({ view: "sources" }, { replace: true });
    }
    flashBanner("已从全局素材库移除该会话");
  }, [route, navigate, flashBanner]);

  const handleExportProject = useCallback((projectId: string, format: ExportFormat, settings: ExportSettings) => {
    const target = projects.find((p) => p.id === projectId);
    if (!target) return;
    setError("");
    const nextProject = { ...target, exportSettings: settings, updatedAt: new Date().toISOString() };
    mutateProject(projectId, () => nextProject);
    void (async () => {
      try {
        const output = await exportProjectAsync(nextProject, sourcesMap, format, settings);
        await triggerStudioDownload(output);
        flashBanner(`导出成功：${output.filename}`);
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : "导出失败");
      }
    })();
  }, [projects, sourcesMap, mutateProject, flashBanner]);

  const handleExportSourcesPack = useCallback(() => {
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
  }, [sourcesList, flashBanner]);

  const handleApprovePair = useCallback(async (id: string) => {
    try {
      await approvePairRequest(id);
      setPendingPairs((prev) => prev.filter((p) => p.id !== id));
      flashBanner("已批准 Chrome 扩展配对连接");
    } catch (err) {
      setError(err instanceof Error ? err.message : "配对批准失败");
    }
  }, [flashBanner]);

  const handleRejectPair = useCallback(async (id: string) => {
    await rejectPairRequest(id).catch(() => undefined);
    setPendingPairs((prev) => prev.filter((p) => p.id !== id));
  }, []);

  const handleUpdateRemoteToken = useCallback(async (token: string | null) => {
    const trimmed = token?.trim() || null;
    setStudioAuthToken(trimmed);
    await loadSnapshotFromBackend(true);
    if (trimmed) {
      flashBanner("已更新远程 Studio API Token");
    } else {
      flashBanner("已清除本地保存的远程 API Token");
    }
  }, [loadSnapshotFromBackend, flashBanner]);

  const persistSiteAndProjects = useCallback(async (nextConfig: SiteConfig, updatedProjects: StudioProject[]) => {
    setSiteConfig(nextConfig);
    await saveSiteConfig(nextConfig).catch(() => undefined);

    const existingById = new Map(projects.map((p) => [p.id, p]));
    for (const p of updatedProjects) {
      const prev = existingById.get(p.id);
      if (!prev || prev.updatedAt !== p.updatedAt) {
        await saveProjectToDb(p).catch(() => undefined);
      }
    }
    setProjects([...updatedProjects].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)));
  }, [projects]);

  const handlePublishStaticSite = useCallback(async (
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
  }, [persistSiteAndProjects, sourcesMap, flashBanner]);

  const handleDownloadStaticSiteZip = useCallback(async (
    nextConfig: SiteConfig,
    updatedProjects: StudioProject[],
    selectedProjects: StudioProject[]
  ) => {
    setError("");
    await persistSiteAndProjects(nextConfig, updatedProjects);
    const { result, output } = await exportStaticSiteZipAsync(nextConfig, selectedProjects, sourcesMap);
    await triggerStudioDownload(output);
    flashBanner(`已打包可部署静态站 ${output.filename}（${result.stats.pageCount} 页）`);
  }, [persistSiteAndProjects, sourcesMap, flashBanner]);

  // Editor-specific mutations scoped to activeProject
  const editorActions = useMemo(() => {
    const pid = activeProject?.id;
    return {
      addFirstSection: () => {
        if (!pid || !activeProject) return;
        const secRes = addSectionToProject(activeProject, "分组 1");
        const pageRes = addPageToSection(secRes.project, secRes.section.id, "页面 01");
        mutateProject(pid, () => pageRes.project);
        setActivePageId(pid, pageRes.page.id);
      },
      addSection: (title: string) => {
        if (!pid) return;
        mutateProject(pid, (prev) => addSectionToProject(prev, title).project);
      },
      renameSection: (secId: string, title: string) => {
        if (!pid) return;
        mutateProject(pid, (prev) => renameSectionInProject(prev, secId, title));
      },
      toggleSectionCollapsed: (secId: string) => {
        if (!pid) return;
        mutateProject(pid, (prev) => toggleSectionCollapsedInProject(prev, secId));
      },
      reorderSection: (from: number, to: number) => {
        if (!pid) return;
        mutateProject(pid, (prev) => reorderSectionsInProject(prev, from, to));
      },
      deleteSection: (secId: string) => {
        if (!pid) return;
        mutateProject(pid, (prev) => deleteSectionFromProject(prev, secId, { preservePages: true }));
      },
      addPage: (secId: string) => {
        if (!pid || !activeProject) return;
        const totalPages = activeProject.sections.reduce((n, s) => n + s.pages.length, 0);
        const res = addPageToSection(activeProject, secId, `页面 ${totalPages + 1}`);
        mutateProject(pid, () => res.project);
        setActivePageId(pid, res.page.id);
      },
      renamePage: (pageId: string, title: string) => {
        if (!pid) return;
        mutateProject(pid, (prev) => renamePageInProject(prev, pageId, title));
      },
      togglePageIncluded: (pageId: string) => {
        if (!pid) return;
        mutateProject(pid, (prev) => togglePageIncludedInProject(prev, pageId));
      },
      deletePage: (pageId: string) => {
        if (!pid) return;
        mutateProject(pid, (prev) => deletePageFromProject(prev, pageId));
      },
      movePage: (pageId: string, targetSecId: string, idx?: number) => {
        if (!pid) return;
        mutateProject(pid, (prev) => movePageInProject(prev, pageId, targetSecId, idx));
      },
      mergePageIntoPrev: (pageId: string) => {
        if (!pid || !activeProject) return;
        const res = mergePageIntoPrevious(activeProject, pageId);
        mutateProject(pid, () => res.project);
        if (res.targetPageId) setActivePageId(pid, res.targetPageId);
        flashBanner("已将该页内容块合并到上一页");
      },
      addBlockToPage: (pageId: string, draft: NewPageBlockDraft, insertIndex?: number) => {
        if (!pid || !activeProject) return;
        const res = addBlockToPage(activeProject, pageId, draft, insertIndex);
        mutateProject(pid, () => res.project);
        setEditingBlockRef({ pageId, blockId: res.block.id });
        setRightPanelMode("inspector");
      },
      updateBlock: (pageId: string, blockId: string, updater: (b: PageBlock) => PageBlock) => {
        if (!pid) return;
        mutateProject(pid, (prev) => updatePageBlockInProject(prev, pageId, blockId, updater));
      },
      toggleBlockIncluded: (pageId: string, blockId: string) => {
        if (!pid) return;
        mutateProject(pid, (prev) => toggleBlockIncludedInProject(prev, pageId, blockId));
      },
      removeBlock: (pageId: string, blockId: string) => {
        if (!pid) return;
        mutateProject(pid, (prev) => removeBlockFromPage(prev, pageId, blockId));
        if (editingBlockRef?.blockId === blockId) {
          setEditingBlockRef(null);
        }
      },
      reorderBlock: (pageId: string, from: number, to: number) => {
        if (!pid) return;
        mutateProject(pid, (prev) => reorderBlockInPage(prev, pageId, from, to));
      },
      mergeBlockWithPrev: (pageId: string, blockId: string) => {
        if (!pid || !activeProject) return;
        const res = mergeBlockWithPreviousInPage(activeProject, pageId, blockId);
        mutateProject(pid, () => res.project);
        if (res.targetBlockId && editingBlockRef?.blockId === blockId) {
          setEditingBlockRef({ pageId, blockId: res.targetBlockId });
        }
      },
      restoreBlock: (pageId: string, blockId: string) => {
        if (!pid) return;
        mutateProject(pid, (prev) =>
          updatePageBlockInProject(prev, pageId, blockId, (blk) => restoreBlockFromSource(blk, sourcesMap) || blk)
        );
        flashBanner("已将该内容块恢复为素材原文");
      },
      splitMarkdownBlock: (pageId: string, blockId: string) => {
        if (!pid || !activeProject) return;
        const res = splitMarkdownBlockInPage(activeProject, pageId, blockId);
        mutateProject(pid, () => res.project);
        flashBanner(`已拆分为 ${res.blocks.length} 个独立 Markdown 块`);
      },
      splitGalleryBlock: (pageId: string, blockId: string) => {
        if (!pid || !activeProject) return;
        const res = splitGalleryBlockToImagesInPage(activeProject, pageId, blockId);
        mutateProject(pid, () => res.project);
        if (res.blocks[0]) setEditingBlockRef({ pageId, blockId: res.blocks[0].id });
        flashBanner(`已将图集拆分为 ${res.blocks.length} 个独立图片块`);
      },
      convertBlockToEditable: (pageId: string, blockId: string) => {
        if (!pid || !activeProject) return;
        const found = findPageInProject(activeProject, pageId);
        const target = found?.page.blocks.find((b) => b.id === blockId);
        if (!target) return;
        const { blockIds } = collectUsedProjectIds(activeProject);
        const converted = convertBlockToEditable(target, blockIds);
        mutateProject(pid, (prev) => replacePageBlockWithBlocks(prev, pageId, blockId, converted));
        if (converted[0]) setEditingBlockRef({ pageId, blockId: converted[0].id });
        flashBanner("已转换为可编辑内容块");
      },
      addMessageToPage: (targetProjectId: string, targetPageId: string | null, src: SourceConversation, msgId: string) => {
        const targetProj = projects.find((p) => p.id === targetProjectId);
        if (!targetProj) return;
        const pageId = targetPageId || firstPageId(targetProj);
        if (!pageId) return;
        const res = addMessageBlocksToPage(targetProj, pageId, src, msgId);
        mutateProject(targetProjectId, () => res.project);
        flashBanner(`已将消息拆解为 ${res.blocks.length} 个内容块并加入页面`);
      },
      addMessageAsNewPage: (targetProjectId: string, sectionId: string | undefined, src: SourceConversation, msgId: string) => {
        const targetProj = projects.find((p) => p.id === targetProjectId);
        if (!targetProj) return;
        const msg = src.document.messages.find((m) => m.id === msgId);
        const title = msg ? extractMessageTitle(msg) : "新页面";
        const created = addPageToSection(targetProj, sectionId, title);
        const withBlocks = addMessageBlocksToPage(created.project, created.page.id, src, msgId);
        mutateProject(targetProjectId, () => withBlocks.project);
        setActivePageId(targetProjectId, created.page.id);
        flashBanner(`已新建页面《${title}》（拆解出 ${withBlocks.blocks.length} 个内容块）`);
      }
    };
  }, [activeProject, projects, sourcesMap, editingBlockRef, mutateProject, setActivePageId, flashBanner]);

  return {
    // Core data
    sourcesMap,
    sourcesList,
    projects,
    openProjects,
    activeProject,
    activePageId,
    assetUrlMap,
    dbReady,
    saveState,
    lastSavedAt,
    siteConfig,
    sitePublishStatus,
    pendingPairs,
    needsRemoteToken,
    error,
    statusBanner,
    backendMode: getStudioBackendMode(),
    studioHealth: getStudioHealth(),
    savedRemoteToken: getStudioAuthToken(),

    // Editor UI state
    editingBlockRef,
    setEditingBlockRef,
    rightPanelMode,
    setRightPanelMode,
    hideHiddenBlocks,
    setHideHiddenBlocks,
    outlineOpen,
    setOutlineOpen,

    // Modals
    quickInitTarget,
    setQuickInitTarget,
    exportTargetProjectId,
    setExportTargetProjectId,

    // Actions
    setError,
    setStatusBanner,
    flashBanner,
    openProjectInEditor,
    closeProjectTab,
    activateProjectsDomain,
    activateAllProjectsTab,
    setActivePageId,
    handleCreateNewProject,
    handleRenameProject,
    handleDeleteProject,
    handleFiles,
    handleQuickInitConfirm,
    handleDeleteSource,
    handleExportProject,
    handleExportSourcesPack,
    handleApprovePair,
    handleRejectPair,
    handleUpdateRemoteToken,
    persistSiteAndProjects,
    handlePublishStaticSite,
    handleDownloadStaticSiteZip,
    reloadSnapshot: () => loadSnapshotFromBackend(false),
    editorActions
  };
}
