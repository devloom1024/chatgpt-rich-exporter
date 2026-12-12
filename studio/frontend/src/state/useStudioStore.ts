import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  DEFAULT_SITE_CONFIG,
  type ExportFormat,
  type ExportSettings,
  type PageBlock,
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
  collectUsedProjectIds,
  convertBlockToEditable,
  createEmptyProject,
  deletePageFromProject,
  deleteSectionFromProject,
  findPageInProject,
  mergeBlockWithPreviousInPage,
  mergeSourceIntoRecord,
  movePageInProject,
  removeBlockFromPage,
  renamePageInProject,
  renameSectionInProject,
  reorderBlockInPage,
  reorderSectionsInProject,
  replacePageBlockWithBlocks,
  splitGalleryBlockToImagesInPage,
  splitMarkdownBlockInPage,
  toggleBlockIncludedInProject,
  toggleSectionCollapsedInProject,
  updatePageBlockInProject,
  type NewPageBlockDraft
} from "@core/project";
import { extractMessageTitle } from "@core/bundle";
import type { StudioImportResult } from "@core/project-export";
import { yieldToMain } from "@core/yield";
import { exportProjectAsync, exportSourcesPackAsync, triggerStudioDownload } from "../loaders/exporter";
import { importStudioFile, prepareImportedProject } from "../loaders/importer";
import { useProjectAssetUrls } from "./useProjectAssetUrls";
import { exportStaticSiteZipAsync, publishStaticSiteAsync, resolveSitePreviewUrl } from "../loaders/site-publisher";
import {
  approvePairRequest,
  createProjectVersion,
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
  restoreProjectVersion,
  saveProjectToDb,
  saveSiteConfig,
  saveSourcesToDb,
  setLastActiveProjectId,
  setStudioAuthToken,
  StudioUnauthorizedError,
  type PendingPairRequest,
  type SitePublishStatus
} from "../storage/studio-db";
import { formatStudioHash, type StudioRoute } from "../router";
import type { ProjectSourceOptions } from "../components/ProjectSourcePicker";

export type QuickInitTarget = { projectId: string; initialSourceIds?: string[] };

export type ProjectDetails = Pick<StudioProject, "title" | "description" | "logo">;

export type StatusBanner = {
  message: string;
  actionLabel?: string;
  onAction?: () => void;
};

export type ImportProgress =
  | { phase: "parsing"; fileName: string; parsed: number; total: number }
  | { phase: "saving" };

type ImportFailure = { file: File; message: string };

export type ImportReport = {
  succeeded: number;
  sourceIds: string[];
  failures: ImportFailure[];
};

export type StudioSnapshotStatus = "loading" | "ready" | "error";

export function formatImportFailureSummary(succeeded: number, failedCount: number): string {
  return succeeded === 0
    ? `${failedCount} 个文件导入失败`
    : `已导入 ${succeeded} 个文件，${failedCount} 个失败`;
}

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
  const [snapshotStatus, setSnapshotStatus] = useState<StudioSnapshotStatus>("loading");
  const dbReady = snapshotStatus === "ready";
  const initialSnapshotRequested = useRef(false);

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
  const [siteLoadStatus, setSiteLoadStatus] = useState<StudioSnapshotStatus>("loading");
  const siteLoadRequest = useRef(0);

  // Feedback, pairing & remote auth
  const [error, setError] = useState("");
  const [statusBanner, setStatusBanner] = useState<StatusBanner | null>(null);
  const [importProgress, setImportProgress] = useState<ImportProgress | null>(null);
  const [importReport, setImportReport] = useState<ImportReport | null>(null);
  const [pendingPairs, setPendingPairs] = useState<PendingPairRequest[]>([]);
  const [needsRemoteToken, setNeedsRemoteToken] = useState(false);
  const importRunning = useRef(false);
  const currentRoute = useRef(route);
  const sourcesRef = useRef(sourcesMap);
  const sourceWrites = useRef<Promise<unknown>>(Promise.resolve());

  useLayoutEffect(() => {
    currentRoute.current = route;
  }, [route]);

  const writeSources = useCallback(<T,>(write: () => Promise<T>): Promise<T> => {
    const result = sourceWrites.current.then(write);
    sourceWrites.current = result.catch(() => undefined);
    return result;
  }, []);

  const replaceSources = useCallback((next: Record<string, SourceConversation>) => {
    sourcesRef.current = next;
    setSourcesMap(next);
  }, []);

  // Debounced project persistence tracking
  const projectsRef = useRef<StudioProject[]>([]);
  const openProjectIdsRef = useRef<string[]>([]);
  const dirtyProjectIdsRef = useRef<Set<string>>(new Set());
  const projectWrites = useRef(new Map<string, Promise<unknown>>());
  const draftRevisions = useRef<Record<string, number>>({});
  const saveTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>());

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

  const assetUrlMap = useProjectAssetUrls(activeProject, sourcesMap);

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

  const queueProjectWrite = useCallback(<T,>(projectId: string, write: () => Promise<T>) => {
    const writes = projectWrites.current;
    const previous = writes.get(projectId);
    const save = (previous?.catch(() => undefined) ?? Promise.resolve()).then(write);
    writes.set(projectId, save);
    const clear = () => {
      if (writes.get(projectId) === save) writes.delete(projectId);
    };
    void save.then(clear, clear);
    return save;
  }, []);

  const writeDraft = useCallback(async (project: StudioProject) => {
    const revision = await saveProjectToDb(project, draftRevisions.current[project.id] ?? 0);
    if (revision !== undefined) draftRevisions.current[project.id] = revision;
  }, []);

  const saveProjectRevision = useCallback((project: StudioProject) =>
    queueProjectWrite(project.id, () => writeDraft(project)), [queueProjectWrite, writeDraft]);

  const cancelScheduledSave = useCallback((projectId: string) => {
    const timer = saveTimers.current.get(projectId);
    if (timer !== undefined) clearTimeout(timer);
    saveTimers.current.delete(projectId);
  }, []);

  const scheduleProjectSave = useCallback((updated: StudioProject) => {
    dirtyProjectIdsRef.current.add(updated.id);
    setSaveState("saving");
    cancelScheduledSave(updated.id);
    saveTimers.current.set(updated.id, setTimeout(() => {
      saveTimers.current.delete(updated.id);
      const latest = projectsRef.current.find((project) => project.id === updated.id);
      if (!latest) return;
      void saveProjectRevision(latest)
        .then(() => {
          if (projectsRef.current.find((project) => project.id === latest.id) !== latest) return;
          dirtyProjectIdsRef.current.delete(updated.id);
          setSaveState("saved");
          setLastSavedAt(new Date());
        })
        .catch((reason) => {
          setSaveState("error");
          if (reason instanceof Error) setError(reason.message);
        });
    }, 300));
  }, [cancelScheduledSave, saveProjectRevision]);

  useEffect(() => {
    return () => {
      for (const timer of saveTimers.current.values()) clearTimeout(timer);
    };
  }, []);

  const mutateProject = useCallback((
    projectId: string,
    updater: (prev: StudioProject) => StudioProject
  ) => {
    const existing = projectsRef.current.find((p) => p.id === projectId);
    if (!existing) return;
    const nextProj = updater(existing);
    const nextList = projectsRef.current
      .map((p) => (p.id === projectId ? nextProj : p))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    projectsRef.current = nextList;
    setProjects(nextList);

    scheduleProjectSave(nextProj);
  }, [scheduleProjectSave]);

  const reloadSite = useCallback(async () => {
    const request = ++siteLoadRequest.current;
    setSiteLoadStatus((previous) => previous === "ready" ? previous : "loading");
    try {
      const [config, publishStatus] = await Promise.all([loadSiteConfig(), getSitePublishStatus()]);
      if (request !== siteLoadRequest.current) return;
      setSiteConfig(config);
      setSitePublishStatus(publishStatus);
      setSiteLoadStatus("ready");
    } catch {
      if (request !== siteLoadRequest.current) return;
      setSiteLoadStatus((previous) => previous === "ready" ? previous : "error");
    }
  }, []);

  const loadSnapshotFromBackend = useCallback(async (initial = false) => {
    if (initial) setSnapshotStatus((previous) => previous === "error" ? "loading" : previous);
    const sourcesBeforeLoad = sourcesRef.current;
    try {
      const snap = await loadStudioSnapshot();
      setNeedsRemoteToken(false);
      const srcRecord = Object.fromEntries(snap.sources.map((s) => [s.id, s]));
      if (sourcesBeforeLoad === sourcesRef.current) replaceSources(srcRecord);
      const preserve = new Set<string>();
      for (const [id, revision] of Object.entries(snap.draftRevisions ?? {})) {
        if (!initial && (dirtyProjectIdsRef.current.has(id) || projectWrites.current.has(id)
            || revision < (draftRevisions.current[id] ?? 0))) {
          preserve.add(id);
        } else {
          draftRevisions.current[id] = revision;
        }
      }
      setProjects((prev) => {
        const byId = new Map(snap.projects.map((remote) => [remote.id, remote]));
        if (!initial) {
          for (const local of prev) {
            if (preserve.has(local.id) || dirtyProjectIdsRef.current.has(local.id) || projectWrites.current.has(local.id)) {
              byId.set(local.id, local);
            }
          }
        }
        return [...byId.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      });
      if (initial) {
        void reloadSite();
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
      setSnapshotStatus("ready");
    } catch (err) {
      if (err instanceof StudioUnauthorizedError && getStudioBackendMode() === "remote") {
        setNeedsRemoteToken(true);
      }
      setSnapshotStatus((previous) => previous === "ready" ? previous : "error");
    }
  }, [reloadSite, replaceSources]);

  useEffect(() => {
    if (initialSnapshotRequested.current) return;
    initialSnapshotRequested.current = true;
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
    if ((route.view === "editor" || route.view === "project-details") && !projects.some((p) => p.id === route.projectId)) {
      navigate({ view: "projects" }, { replace: true });
    }
  }, [dbReady, route, projects, navigate]);

  // Refresh snapshot on window focus (e.g. after Chrome extension pushes a new source)
  useEffect(() => {
    const onFocus = () => {
      if (dbReady && getStudioBackendMode() !== "memory" && !needsRemoteToken) {
        void loadSnapshotFromBackend(false);
      }
    };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [dbReady, loadSnapshotFromBackend, needsRemoteToken]);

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
    if (route.view === "editor" || route.view === "create-project" || route.view === "project-details") {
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

  const handleCreateNewProject = useCallback(async (
    details: ProjectDetails,
    generation?: { sources: SourceConversation[]; options: ProjectSourceOptions }
  ) => {
    const base = { ...createEmptyProject(details.title), ...details };
    const created = generation
      ? appendSectionsToProject(base, generation.sources, {
        ...generation.options,
        sortOrder: "selection",
        useSelectedOnly: false
      }).project
      : base;

    if (generation && created.sections.length === 0) {
      throw new Error("所选素材无法按当前选项生成页面，请调整素材或拆页方式。");
    }
    await saveProjectRevision(created);

    const projects = [created, ...projectsRef.current];
    projectsRef.current = projects;
    setProjects(projects);
    setActivePageIdByProject((previous) => ({ ...previous, [created.id]: firstPageId(created) }));
    openProjectInEditor(created.id);
    setSaveState("saved");
    setLastSavedAt(new Date());
    flashBanner(`已创建《${created.title}》`);
  }, [openProjectInEditor, flashBanner, saveProjectRevision]);

  const saveProjectDetails = useCallback(async (projectId: string, details: ProjectDetails) => {
    const current = projectsRef.current.find((project) => project.id === projectId);
    if (!current) throw new Error("项目不存在。");
    const updated = { ...current, ...details, updatedAt: new Date().toISOString() };
    const projects = [updated, ...projectsRef.current.filter((project) => project.id !== projectId)];
    projectsRef.current = projects;
    setProjects(projects);
    dirtyProjectIdsRef.current.add(projectId);
    setSaveState("saving");
    try {
      await saveProjectRevision(updated);
      if (projectsRef.current.find((project) => project.id === projectId) === updated) {
        dirtyProjectIdsRef.current.delete(projectId);
        setSaveState("saved");
        setLastSavedAt(new Date());
      }
    } catch (error) {
      setSaveState("error");
      throw error;
    }
  }, [saveProjectRevision]);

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

  const saveImportedSources = useCallback((incoming: SourceConversation[]) => writeSources(async () => {
    if (!incoming.length) return [];
    let merged = sourcesRef.current;
    const ids = new Set<string>();
    for (const source of incoming) {
      const result = mergeSourceIntoRecord(merged, source);
      merged = result.sources;
      ids.add(result.resolvedId);
    }
    const saved = await saveSourcesToDb(Array.from(ids, (id) => merged[id]!));
    replaceSources({ ...sourcesRef.current, ...Object.fromEntries(saved.map((source) => [source.id, source])) });
    return saved.map((source) => source.id);
  }), [replaceSources, writeSources]);

  const handleFiles = useCallback(async (fileList: FileList | File[], previous?: ImportReport) => {
    const files = Array.from(fileList);
    const firstFile = files[0];
    if (!firstFile || importRunning.current) return;
    importRunning.current = true;
    const startingRoute = currentRoute.current;
    const wasEmpty = Object.keys(sourcesRef.current).length === 0;
    setError("");
    setStatusBanner(null);
    setImportReport(null);
    setImportProgress({ phase: "parsing", fileName: firstFile.name, parsed: 0, total: files.length });

    const failures: ImportFailure[] = [];
    const parsedFiles: { file: File; result: StudioImportResult }[] = [];
    const sourceIds = new Set(previous?.sourceIds);
    let succeeded = previous?.succeeded ?? 0;
    let lastImportedProject: StudioProject | undefined;

    try {
      await yieldToMain();
      for (const file of files) {
        setImportProgress({ phase: "parsing", fileName: file.name, parsed: parsedFiles.length, total: files.length });
        try {
          const result = await importStudioFile(file);
          if (result.kind === "sources" && result.sources.length === 0) {
            throw new Error("文件中没有可导入的会话");
          }
          parsedFiles.push({ file, result });
        } catch (reason) {
          const message = reason instanceof SyntaxError
            ? "JSON 格式不正确"
            : reason instanceof Error ? reason.message : "无法解析文件";
          failures.push({ file, message });
        }
      }

      if (parsedFiles.length) {
        setImportProgress({ phase: "saving" });
        await yieldToMain();
      }
      for (const { file, result } of parsedFiles) {
        try {
          const project = result.kind === "project" ? await prepareImportedProject(result) : undefined;
          for (const id of await saveImportedSources(result.sources)) sourceIds.add(id);
          if (project) {
            await saveProjectRevision(project);
            const nextProjects = [project, ...projectsRef.current.filter((existing) => existing.id !== project.id)]
              .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
            projectsRef.current = nextProjects;
            setProjects(nextProjects);
            setActivePageIdByProject((prev) => ({ ...prev, [project.id]: firstPageId(project) }));
            lastImportedProject = project;
          }
          succeeded += 1;
        } catch (reason) {
          const message = reason instanceof StudioUnauthorizedError ? reason.message : "未能保存到 Studio，请重试。";
          failures.push({ file, message });
        }
      }

      const importedIds = [...sourceIds];
      const latestRoute = currentRoute.current;
      const viewImportedSources = () => {
        navigate({ view: "sources", sourceId: importedIds[0] });
        setStatusBanner(null);
      };

      if (wasEmpty && latestRoute.view === "sources" && !latestRoute.sourceId && importedIds[0]) {
        navigate({ view: "sources", sourceId: importedIds[0] }, { replace: true });
      }

      if (failures.length) {
        setImportReport({ succeeded, sourceIds: importedIds, failures });
        if (latestRoute.view !== "sources") {
          flashBanner(formatImportFailureSummary(succeeded, failures.length), "查看导入结果", viewImportedSources);
        }
      } else if (lastImportedProject) {
        const project = lastImportedProject;
        if (formatStudioHash(latestRoute) === formatStudioHash(startingRoute)) openProjectInEditor(project.id);
        flashBanner(`已导入项目《${project.title}》`, "打开项目", () => {
          openProjectInEditor(project.id);
          setStatusBanner(null);
        });
      } else if (latestRoute.view === "editor" && startingRoute.view === "editor"
        && latestRoute.projectId === startingRoute.projectId && importedIds.length) {
        const projectId = latestRoute.projectId;
        setRightPanelMode("insert-sources");
        flashBanner(`已导入 ${importedIds.length} 个会话`, "生成到当前项目", () => {
          setQuickInitTarget({ projectId, initialSourceIds: importedIds });
          setStatusBanner(null);
        });
      } else {
        flashBanner(`已导入 ${importedIds.length} 个会话`, "查看导入结果", viewImportedSources);
      }
    } finally {
      importRunning.current = false;
      setImportProgress(null);
    }
  }, [flashBanner, navigate, openProjectInEditor, saveImportedSources, saveProjectRevision]);

  const retryFailedImports = useCallback(() => {
    if (importReport) return handleFiles(importReport.failures.map(({ file }) => file), importReport);
  }, [handleFiles, importReport]);

  const handleQuickInitConfirm = useCallback(async (
    selectedSources: SourceConversation[],
    options: ProjectSourceOptions
  ) => {
    if (!quickInitTarget) return;

    const targetProj = projects.find((p) => p.id === quickInitTarget.projectId);
    if (!targetProj) {
      setQuickInitTarget(null);
      return;
    }
    const res = appendSectionsToProject(targetProj, selectedSources, {
      strategy: options.strategy,
      sortOrder: "selection",
      useSelectedOnly: false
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
    try {
      await writeSources(async () => {
        await deleteSourceFromDb(sourceId);
        const { [sourceId]: _removed, ...rest } = sourcesRef.current;
        replaceSources(rest);
      });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "删除素材失败");
      return;
    }
    if (route.view === "sources" && route.sourceId === sourceId) {
      navigate({ view: "sources" }, { replace: true });
    }
    flashBanner("素材已删除");
  }, [route, navigate, flashBanner, replaceSources, writeSources]);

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

  const saveVersion = useCallback((projectId: string, label = "") => {
    cancelScheduledSave(projectId);
    return queueProjectWrite(projectId, async () => {
      const draft = projectsRef.current.find((project) => project.id === projectId);
      if (!draft) throw new Error("项目不存在");
      if (dirtyProjectIdsRef.current.has(projectId)) await writeDraft(draft);
      const version = await createProjectVersion(projectId, label, draftRevisions.current[projectId]);
      if (projectsRef.current.find((project) => project.id === projectId) === draft) {
        dirtyProjectIdsRef.current.delete(projectId);
        setSaveState("saved");
        setLastSavedAt(new Date());
      }
      return version;
    });
  }, [cancelScheduledSave, queueProjectWrite, writeDraft]);

  const restoreVersion = useCallback((projectId: string, number: number) => {
    cancelScheduledSave(projectId);
    return queueProjectWrite(projectId, async () => {
      const draft = projectsRef.current.find((project) => project.id === projectId);
      if (!draft) throw new Error("项目不存在");
      if (dirtyProjectIdsRef.current.has(projectId)) await writeDraft(draft);
      const { version, draftRevision } = await restoreProjectVersion(projectId, number, draftRevisions.current[projectId]);
      if (draftRevision !== undefined) draftRevisions.current[projectId] = draftRevision;
      dirtyProjectIdsRef.current.delete(projectId);
      const updated = projectsRef.current.map((project) => project.id === projectId ? version.project : project);
      projectsRef.current = updated;
      setProjects(updated);
      setActivePageId(projectId, firstPageId(version.project));
      setSaveState("saved");
      setLastSavedAt(new Date());
      flashBanner(`已从 v${number} 恢复为 v${version.versionNo}`);
      return version;
    });
  }, [cancelScheduledSave, queueProjectWrite, writeDraft, setActivePageId, flashBanner]);

  const exportVersion = useCallback(async (project: StudioProject, versionNo: number) => {
    const output = await exportProjectAsync(project, {}, "source-package");
    output.filename = output.filename.replace(/\.zip$/, `-v${versionNo}.zip`);
    await triggerStudioDownload(output);
    flashBanner(`已导出 ${output.filename}`);
  }, [flashBanner]);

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
        await saveProjectRevision(p);
      }
    }
    const next = [...updatedProjects].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    projectsRef.current = next;
    setProjects(next);
  }, [projects, saveProjectRevision]);

  const handlePublishStaticSite = useCallback(async (
    nextConfig: SiteConfig,
    updatedProjects: StudioProject[],
    selectedProjects: StudioProject[]
  ) => {
    setError("");
    await persistSiteAndProjects(nextConfig, updatedProjects);
    const versions = await Promise.all(selectedProjects.map((project) => saveVersion(project.id, "发布快照")));
    const { result, status } = await publishStaticSiteAsync(nextConfig, versions.map((version) => version.project), sourcesMap,
      Object.fromEntries(versions.map((version) => [version.project.id, version.versionNo])));
    setSitePublishStatus(status);
    const previewUrl = resolveSitePreviewUrl(status);
    flashBanner(
      `静态教程站已发布（${result.stats.projectCount} 个项目 · ${result.stats.pageCount} 页）`,
      "打开读者端",
      () => { void openExternalUrl(previewUrl); }
    );
  }, [persistSiteAndProjects, saveVersion, sourcesMap, flashBanner]);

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
      addPage: (secId: string, afterPageId?: string) => {
        if (!pid) return;
        const latestProject = projectsRef.current.find((project) => project.id === pid);
        if (!latestProject) return;
        const totalPages = latestProject.sections.reduce((n, s) => n + s.pages.length, 0);
        const res = addPageToSection(latestProject, secId, `页面 ${totalPages + 1}`, [], afterPageId);
        mutateProject(pid, () => res.project);
        setActivePageId(pid, res.page.id);
      },
      renamePage: (pageId: string, title: string) => {
        if (!pid) return;
        mutateProject(pid, (prev) => renamePageInProject(prev, pageId, title));
      },
      deletePage: (pageId: string) => {
        if (!pid) return;
        mutateProject(pid, (prev) => deletePageFromProject(prev, pageId));
      },
      movePage: (pageId: string, targetSecId: string, idx?: number) => {
        if (!pid) return;
        mutateProject(pid, (prev) => movePageInProject(prev, pageId, targetSecId, idx));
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
        if (res.blocks.length) flashBanner(`已加入《${findPageInProject(res.project, pageId)?.page.title || "未命名页面"}》`);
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
    snapshotStatus,
    saveState,
    lastSavedAt,
    siteConfig,
    sitePublishStatus,
    siteLoadStatus,
    pendingPairs,
    needsRemoteToken,
    error,
    statusBanner,
    importProgress,
    importReport,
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
    saveProjectDetails,
    handleRenameProject,
    handleDeleteProject,
    handleFiles,
    retryFailedImports,
    dismissImportReport: () => setImportReport(null),
    handleQuickInitConfirm,
    handleDeleteSource,
    handleExportProject,
    saveVersion,
    restoreVersion,
    exportVersion,
    handleExportSourcesPack,
    handleApprovePair,
    handleRejectPair,
    handleUpdateRemoteToken,
    persistSiteAndProjects,
    handlePublishStaticSite,
    handleDownloadStaticSiteZip,
    reloadSnapshot: () => loadSnapshotFromBackend(!dbReady),
    reloadSite,
    editorActions
  };
}
