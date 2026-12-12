import { collectAssetsForProject } from "@core/project";
import { DEFAULT_SITE_CONFIG, type ExportAsset, type ProjectLogo, type SiteConfig, type SourceConversation, type StudioProject } from "@core/contracts";

const LAST_PROJECT_KEY = "refolio-last-project-id-v3";
const REMOTE_TOKEN_KEY = "refolio-remote-token-v1";

export type StudioBackendMode = "local" | "desktop" | "remote" | "memory";

export type ProjectVersionSummary = {
  versionNo: number;
  createdAt: string;
  label?: string;
  restoredFromVersionNo?: number;
};

export type ProjectVersion = ProjectVersionSummary & { project: StudioProject };

export class ProjectWriteConflict extends Error {
  constructor() { super("此项目已在另一个窗口更新。请先复制本窗口未保存的内容，再刷新页面。"); }
}

export type StudioHealthInfo = {
  app: string;
  version: string;
  instanceId: string;
  mode: StudioBackendMode;
  port: number;
  requiresAuth: boolean;
};

export type PendingPairRequest = {
  id: string;
  clientName: string;
  origin?: string;
  code: string;
  status: string;
  createdAt: string;
  expiresAt: string;
};

export type BackendZipRequest = {
  filename?: string;
  files: Array<{ path: string; content: string; encoding?: "utf8" | "base64" }>;
  assetRefs?: Array<{ path: string; assetHash: string }>;
};

export type BackendPublishRequest = {
  files: Array<{ path: string; content: string; encoding?: "utf8" | "base64" }>;
  assetRefs?: Array<{ path: string; assetHash: string }>;
};

export type SitePublishStatus = {
  published: boolean;
  title?: string;
  theme?: string;
  publishedAt?: string;
  projectCount: number;
  pageCount: number;
  fileCount: number;
  singleProjectMode?: boolean;
  previewPath: string;
};

declare global {
  interface Window {
    __STUDIO_API_BASE__?: string;
    __STUDIO_LOCAL_TOKEN__?: string;
    __STUDIO_NATIVE_SAVE__?: (filename: string, bytes: Uint8Array) => Promise<boolean>;
  }
}

const memorySources = new Map<string, SourceConversation>();
const memoryProjects = new Map<string, StudioProject>();
const memoryProjectVersions = new Map<string, ProjectVersion[]>();
let memoryLastProjectId: string | null = null;
let memorySiteConfig: SiteConfig = { ...DEFAULT_SITE_CONFIG };
let memorySiteStatus: SitePublishStatus = {
  published: false,
  projectCount: 0,
  pageCount: 0,
  fileCount: 0,
  previewPath: "/site/"
};

let detectedMode: StudioBackendMode | null = null;
let cachedHealth: StudioHealthInfo | null = null;
let cachedToken: string | null = null;
let initPromise: Promise<StudioBackendMode> | null = null;

export function getStudioApiBaseUrl(): string {
  if (typeof window !== "undefined" && typeof window.__STUDIO_API_BASE__ === "string") {
    return window.__STUDIO_API_BASE__.replace(/\/+$/, "");
  }
  return "";
}

export function getStudioBackendMode(): StudioBackendMode {
  return detectedMode || "memory";
}

export function getStudioHealth(): StudioHealthInfo | null {
  return cachedHealth;
}

export function getStudioAuthToken(): string | null {
  if (cachedToken) return cachedToken;
  if (typeof window !== "undefined" && typeof window.__STUDIO_LOCAL_TOKEN__ === "string" && window.__STUDIO_LOCAL_TOKEN__) {
    cachedToken = window.__STUDIO_LOCAL_TOKEN__;
    return cachedToken;
  }
  try {
    if (typeof localStorage !== "undefined") {
      const saved = localStorage.getItem(REMOTE_TOKEN_KEY);
      if (saved) {
        cachedToken = saved;
        return saved;
      }
    }
  } catch {
    // Ignore storage errors.
  }
  return null;
}

export function setStudioAuthToken(token: string | null): void {
  cachedToken = token;
  try {
    if (typeof localStorage !== "undefined") {
      if (token) localStorage.setItem(REMOTE_TOKEN_KEY, token);
      else localStorage.removeItem(REMOTE_TOKEN_KEY);
    }
  } catch {
    // Ignore storage errors.
  }
}

export function resetStudioBackendCache(): void {
  detectedMode = null;
  cachedHealth = null;
  cachedToken = null;
  initPromise = null;
}

function canUseHttpBackend(): boolean {
  if (typeof window === "undefined" || typeof fetch === "undefined") return false;
  if (typeof window.__STUDIO_API_BASE__ === "string" && window.__STUDIO_API_BASE__) return true;
  const proto = window.location?.protocol || "";
  return proto === "http:" || proto === "https:" || proto === "wails:";
}

async function detectAndBootstrapBackend(): Promise<StudioBackendMode> {
  if (detectedMode) return detectedMode;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    if (!canUseHttpBackend()) {
      detectedMode = "memory";
      return detectedMode;
    }
    try {
      const base = getStudioApiBaseUrl();
      const res = await fetch(`${base}/api/health`, { method: "GET" });
      if (!res.ok) {
        detectedMode = "memory";
        return detectedMode;
      }
      const health = (await res.json()) as StudioHealthInfo;
      if (health?.app !== "refolio") {
        detectedMode = "memory";
        return detectedMode;
      }
      cachedHealth = health;
      detectedMode = health.mode || "local";

      // Desktop Wails WebView authenticates in-process via Middleware (no token needed).
      // Local HTTP dev mode bootstraps a per-process session token (ignoring stale remote tokens).
      if (detectedMode === "desktop") {
        cachedToken = null;
      } else if (detectedMode === "local") {
        const sessRes = await fetch(`${base}/api/session/local`, { method: "GET" });
        if (sessRes.ok) {
          const sess = (await sessRes.json()) as { token?: string };
          if (sess.token) cachedToken = sess.token;
        }
      }
      return detectedMode;
    } catch {
      detectedMode = "memory";
      return detectedMode;
    } finally {
      initPromise = null;
    }
  })();

  return initPromise;
}

export class StudioUnauthorizedError extends Error {
  constructor(message = "需要提供有效的 Studio API Token") {
    super(message);
    this.name = "StudioUnauthorizedError";
  }
}

async function apiFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const base = getStudioApiBaseUrl();
  const headers = new Headers(init.headers || {});
  // In desktop mode, Wails Assets.Middleware authenticates in-process WebView calls directly.
  if (detectedMode !== "desktop") {
    const token = getStudioAuthToken();
    if (token) headers.set("Authorization", `Bearer ${token}`);
  }
  const res = await fetch(`${base}${path}`, { ...init, headers });
  if (res.status === 401) {
    throw new StudioUnauthorizedError();
  }
  return res;
}

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await crypto.subtle.digest("SHA-256", copy);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function assetBytes(asset: ExportAsset): Uint8Array | null {
  if (asset.content == null) return null;
  if (typeof asset.content === "string") return new TextEncoder().encode(asset.content);
  return asset.content;
}

/**
 * Uploads any in-memory binary assets using two-phase SHA-256 deduplication,
 * then returns sanitized SourceConversation clones with binary `content` stripped
 * and `assetHash` populated so SQLite stays lightweight.
 */
async function uploadAssetsAndStripBinaries(assets: ExportAsset[]): Promise<Map<ExportAsset, ExportAsset>> {
  const assetEntries: Array<{ hash: string; bytes: Uint8Array; asset: ExportAsset }> = [];
  const byHash = new Map<string, { bytes: Uint8Array; asset: ExportAsset }>();
  const assetHashLookup = new WeakMap<ExportAsset, string>();

  for (const asset of assets) {
    const bytes = assetBytes(asset);
    if (!bytes || bytes.byteLength === 0) continue;
    const hash = await sha256Hex(bytes);
    if (asset.assetHash && asset.assetHash !== hash) {
      throw new Error(`附件校验失败：${asset.localPath || asset.id}`);
    }
    assetHashLookup.set(asset, hash);
    if (!byHash.has(hash)) {
      byHash.set(hash, { bytes, asset });
      assetEntries.push({ hash, bytes, asset });
    }
  }

  if (assetEntries.length > 0) {
    const checkRes = await apiFetch("/api/sources/check-assets", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ hashes: assetEntries.map((e) => e.hash) })
    });
    if (!checkRes.ok) throw new Error(`check-assets failed: ${checkRes.status}`);
    const checkData = (await checkRes.json()) as { missing?: string[] };
    const missing = new Set(checkData.missing || []);

    for (const entry of assetEntries) {
      if (!missing.has(entry.hash)) continue;
      const bodyCopy = new Uint8Array(entry.bytes.byteLength);
      bodyCopy.set(entry.bytes);
      const putRes = await apiFetch(`/api/assets/${entry.hash}`, {
        method: "PUT",
        headers: {
          "Content-Type": entry.asset.mime || "application/octet-stream",
          "X-Asset-Mime": entry.asset.mime || "application/octet-stream",
          "X-Asset-Kind": entry.asset.kind || "image",
          ...(entry.asset.sourceUrl ? { "X-Asset-Source-Url": entry.asset.sourceUrl } : {})
        },
        body: bodyCopy
      });
      if (!putRes.ok) throw new Error(`upload asset ${entry.hash} failed: ${putRes.status}`);
    }
  }

  return new Map(assets.map((asset) => {
    const hash = assetHashLookup.get(asset) || asset.assetHash;
    if (!hash) return [asset, asset];
    const { content: _content, ...metadata } = asset;
    return [asset, { ...metadata, assetHash: hash }];
  }));
}

export async function prepareProjectAssets(project: StudioProject): Promise<StudioProject> {
  const assets = collectAssetsForProject(project, {});
  if (await detectAndBootstrapBackend() === "memory") return { ...project, assets };
  const uploaded = await uploadAssetsAndStripBinaries(assets);
  return { ...project, assets: assets.map((asset) => uploaded.get(asset) ?? asset) };
}

export async function uploadImageAssetFile(file: File): Promise<{
  src: string;
  assetHash?: string;
  dataUrl?: string;
}> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const extMatch = /\.([a-zA-Z0-9]+)$/.exec(file.name);
  const ext = (extMatch?.[1] || "png").toLowerCase();
  const mime = file.type || (ext === "svg" ? "image/svg+xml" : `image/${ext === "jpg" ? "jpeg" : ext}`);
  const hash = await sha256Hex(bytes);
  const localPath = `assets/images/${hash.slice(0, 16)}.${ext}`;
  const mode = await detectAndBootstrapBackend();

  if (mode === "memory") {
    let binary = "";
    for (let offset = 0; offset < bytes.length; offset += 0x8000) {
      binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
    }
    const dataUrl = `data:${mime};base64,${btoa(binary)}`;
    return { src: dataUrl, assetHash: hash, dataUrl };
  }

  const bodyCopy = new Uint8Array(bytes.byteLength);
  bodyCopy.set(bytes);
  const res = await apiFetch(`/api/assets/${hash}`, {
    method: "PUT",
    headers: {
      "Content-Type": mime,
      "X-Asset-Mime": mime,
      "X-Asset-Kind": mime.includes("svg") ? "svg" : "image"
    },
    body: bodyCopy
  });
  if (!res.ok) throw new Error(`图片上传失败 (${res.status})`);
  return { src: localPath, assetHash: hash };
}

export async function prepareProjectLogoFile(file: File): Promise<File> {
  if (file.size > 2 * 1024 * 1024) throw new Error("项目 Logo 不能超过 2 MB。");
  const header = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const startsWith = (signature: number[], offset = 0) => signature.every((byte, index) => header[index + offset] === byte);
  if (startsWith([137, 80, 78, 71, 13, 10, 26, 10])) return new File([file], "logo.png", { type: "image/png" });
  if (startsWith([255, 216, 255])) return new File([file], "logo.jpg", { type: "image/jpeg" });
  if (startsWith([82, 73, 70, 70]) && startsWith([87, 69, 66, 80], 8)) {
    return new File([file], "logo.webp", { type: "image/webp" });
  }
  throw new Error("请选择 PNG、JPEG 或 WebP 图片。");
}

export async function saveProjectLogoFile(file: File): Promise<ProjectLogo> {
  const image = await prepareProjectLogoFile(file);
  const { assetHash, dataUrl } = await uploadImageAssetFile(image);
  if (!assetHash) throw new Error("无法保存项目 Logo。");
  return { assetHash, mime: image.type as ProjectLogo["mime"], ...(dataUrl ? { dataUrl } : {}) };
}

export async function loadStudioSnapshot(): Promise<{
  sources: SourceConversation[];
  projects: StudioProject[];
  lastActiveProjectId: string | null;
  draftRevisions: Record<string, number>;
}> {
  const mode = await detectAndBootstrapBackend();
  if (mode === "memory") {
    return {
      sources: Array.from(memorySources.values()).sort((a, b) => b.importedAt.localeCompare(a.importedAt)),
      projects: Array.from(memoryProjects.values()).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
      lastActiveProjectId: getLastActiveProjectId(),
      draftRevisions: {}
    };
  }

  const res = await apiFetch("/api/snapshot", { method: "GET" });
  if (!res.ok) throw new Error(`loadSnapshot failed: ${res.status}`);
  const data = (await res.json()) as {
    sources?: SourceConversation[];
    projects?: StudioProject[];
    lastActiveProjectId?: string | null;
    draftRevisions?: Record<string, number>;
  };
  return {
    sources: data.sources || [],
    projects: data.projects || [],
    lastActiveProjectId: data.lastActiveProjectId ?? null,
    draftRevisions: data.draftRevisions ?? {}
  };
}

export async function searchSourcesInDb(query: string): Promise<SourceConversation[]> {
  const mode = await detectAndBootstrapBackend();
  if (mode === "memory") {
    const q = query.trim().toLowerCase();
    const list = Array.from(memorySources.values());
    if (!q) return list;
    return list.filter((s) => (s.document.title || "").toLowerCase().includes(q));
  }
  const res = await apiFetch(`/api/sources?q=${encodeURIComponent(query)}`, { method: "GET" });
  if (!res.ok) throw new Error(`searchSources failed: ${res.status}`);
  const data = (await res.json()) as { sources?: SourceConversation[] };
  return data.sources || [];
}

export async function saveSourcesToDb(sources: SourceConversation[]): Promise<SourceConversation[]> {
  if (!sources.length) return [];
  const mode = await detectAndBootstrapBackend();
  if (mode === "memory") {
    for (const s of sources) memorySources.set(s.id, s);
    return sources;
  }

  const uploaded = await uploadAssetsAndStripBinaries(sources.flatMap((source) => source.document.assets));
  const sanitized = sources.map((source) => ({
    ...source,
    document: {
      ...source.document,
      assets: source.document.assets.map((asset) => uploaded.get(asset) ?? asset)
    }
  }));
  const res = await apiFetch("/api/sources", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ sources: sanitized })
  });
  if (!res.ok) throw new Error(`saveSources failed: ${res.status}`);
  return sanitized;
}

export async function deleteSourceFromDb(id: string): Promise<void> {
  const mode = await detectAndBootstrapBackend();
  if (mode === "memory") {
    memorySources.delete(id);
    return;
  }
  const res = await apiFetch(`/api/sources/${encodeURIComponent(id)}`, { method: "DELETE" });
  if (!res.ok) throw new Error(`deleteSource failed: ${res.status}`);
}

export async function pruneUnusedAssets(): Promise<number> {
  const response = await apiFetch("/api/assets/prune", { method: "POST" });
  if (!response.ok) throw new Error(`无法清理未使用的文件（${response.status}）`);
  const result = await response.json() as { removed: number };
  return result.removed;
}

function projectHeaders(expectedRevision?: number): HeadersInit {
  return {
    "Content-Type": "application/json",
    ...(expectedRevision === undefined ? {} : { "If-Match": `"${expectedRevision}"` })
  };
}

async function readProjectResponse<T>(response: Response): Promise<T> {
  if (response.status === 409) throw new ProjectWriteConflict();
  if (!response.ok) throw new Error(`无法保存或读取项目（${response.status}）`);
  return response.json() as Promise<T>;
}

function addMemoryProjectVersion(project: StudioProject, label?: string, restoredFromVersionNo?: number): ProjectVersion {
  const versions = memoryProjectVersions.get(project.id) ?? [];
  const snapshot = { versionNo: versions.length + 1, createdAt: new Date().toISOString(),
    label, restoredFromVersionNo, project: structuredClone(project) };
  memoryProjectVersions.set(project.id, [...versions, snapshot]);
  return snapshot;
}

export async function saveProjectToDb(project: StudioProject, expectedRevision?: number): Promise<number | undefined> {
  const mode = await detectAndBootstrapBackend();
  const draft = await prepareProjectAssets(project);
  if (mode === "memory") {
    if (!memoryProjects.has(project.id)) addMemoryProjectVersion(draft);
    memoryProjects.set(project.id, draft);
    return;
  }
  const res = await apiFetch(`/api/projects/${encodeURIComponent(project.id)}`, {
    method: "PUT",
    headers: projectHeaders(expectedRevision),
    body: JSON.stringify(draft)
  });
  const data = await readProjectResponse<{ draftRevision?: number }>(res);
  return data.draftRevision;
}

function projectVersionsUrl(projectId: string) {
  return `/api/projects/${encodeURIComponent(projectId)}/versions`;
}

export async function listProjectVersions(projectId: string): Promise<ProjectVersionSummary[]> {
  if (await detectAndBootstrapBackend() === "memory") {
    return (memoryProjectVersions.get(projectId) ?? []).map(({ project: _project, ...summary }) => summary).reverse();
  }
  return readProjectResponse(await apiFetch(projectVersionsUrl(projectId)));
}

export async function getProjectVersion(projectId: string, versionNo: number): Promise<ProjectVersion> {
  if (await detectAndBootstrapBackend() === "memory") {
    const entry = memoryProjectVersions.get(projectId)?.find((version) => version.versionNo === versionNo);
    if (!entry) throw new Error("项目版本不存在");
    return structuredClone(entry);
  }
  return readProjectResponse(await apiFetch(`${projectVersionsUrl(projectId)}/${versionNo}`));
}

export async function createProjectVersion(projectId: string, label: string, revision?: number): Promise<ProjectVersion> {
  if (await detectAndBootstrapBackend() === "memory") {
    const project = memoryProjects.get(projectId);
    if (!project) throw new Error("项目不存在");
    return addMemoryProjectVersion(project, label);
  }
  return readProjectResponse(await apiFetch(projectVersionsUrl(projectId), {
    method: "POST", headers: projectHeaders(revision), body: JSON.stringify({ label })
  }));
}

export async function restoreProjectVersion(projectId: string, versionNo: number, revision?: number): Promise<{
  version: ProjectVersion;
  draftRevision?: number;
}> {
  if (await detectAndBootstrapBackend() === "memory") {
    const original = await getProjectVersion(projectId, versionNo);
    const draft = memoryProjects.get(projectId);
    const latest = memoryProjectVersions.get(projectId)?.at(-1);
    if (draft && latest && JSON.stringify(draft) !== JSON.stringify(latest.project)) {
      addMemoryProjectVersion(draft, "恢复前的草稿");
    }
    const restored = { ...original.project, publishStatus: draft?.publishStatus, updatedAt: new Date().toISOString() };
    memoryProjects.set(projectId, restored);
    return { version: addMemoryProjectVersion(restored, undefined, versionNo) };
  }
  return readProjectResponse(await apiFetch(`${projectVersionsUrl(projectId)}/${versionNo}/restore`, {
    method: "POST", headers: projectHeaders(revision)
  }));
}

export async function deleteProjectFromDb(id: string): Promise<void> {
  const mode = await detectAndBootstrapBackend();
  if (mode === "memory") {
    memoryProjects.delete(id);
    memoryProjectVersions.delete(id);
    return;
  }
  const res = await apiFetch(`/api/projects/${encodeURIComponent(id)}`, { method: "DELETE" });
  if (!res.ok) throw new Error(`deleteProject failed: ${res.status}`);
}

export function getLastActiveProjectId(): string | null {
  try {
    if (typeof localStorage !== "undefined") {
      return localStorage.getItem(LAST_PROJECT_KEY) || memoryLastProjectId;
    }
  } catch {
    // Ignore storage errors.
  }
  return memoryLastProjectId;
}

export function setLastActiveProjectId(id: string | null): void {
  memoryLastProjectId = id;
  try {
    if (typeof localStorage !== "undefined") {
      if (id) localStorage.setItem(LAST_PROJECT_KEY, id);
      else localStorage.removeItem(LAST_PROJECT_KEY);
    }
  } catch {
    // Ignore storage errors.
  }
  if (detectedMode && detectedMode !== "memory") {
    void apiFetch("/api/state/last-active-project", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ projectId: id })
    }).catch(() => undefined);
  }
}

export async function listPendingPairRequests(): Promise<PendingPairRequest[]> {
  const mode = await detectAndBootstrapBackend();
  if (mode === "memory" || mode === "remote") return [];
  const res = await apiFetch("/api/pair/pending", { method: "GET" });
  if (!res.ok) return [];
  const data = (await res.json()) as { requests?: PendingPairRequest[] };
  return data.requests || [];
}

export async function approvePairRequest(id: string): Promise<void> {
  const res = await apiFetch(`/api/pair/approve/${encodeURIComponent(id)}`, { method: "POST" });
  if (!res.ok) throw new Error(`approve pair failed: ${res.status}`);
}

export async function rejectPairRequest(id: string): Promise<void> {
  const res = await apiFetch(`/api/pair/reject/${encodeURIComponent(id)}`, { method: "POST" });
  if (!res.ok) throw new Error(`reject pair failed: ${res.status}`);
}

export async function packZipOnBackend(req: BackendZipRequest): Promise<Blob> {
  const mode = await detectAndBootstrapBackend();
  if (mode === "memory") {
    throw new Error("Backend ZIP packing unavailable without HTTP server");
  }
  const res = await apiFetch("/api/export/zip", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(req)
  });
  if (!res.ok) throw new Error(`backend export zip failed: ${res.status}`);
  return res.blob();
}

export async function loadSitePreviewAsset(hash: string, signal: AbortSignal): Promise<Blob> {
  const response = await apiFetch(`/api/assets/${encodeURIComponent(hash)}`, { signal });
  if (!response.ok) throw new Error(`读取预览资源失败 (${response.status})`);
  return response.blob();
}

export async function loadSiteConfig(): Promise<SiteConfig> {
  const mode = await detectAndBootstrapBackend();
  if (mode === "memory") {
    return { ...memorySiteConfig };
  }
  const res = await apiFetch("/api/site/config", { method: "GET" });
  if (!res.ok) throw new Error(`读取站点配置失败 (${res.status})`);
  const data = (await res.json()) as { config?: Partial<SiteConfig> | null };
  if (!data.config) return { ...DEFAULT_SITE_CONFIG };
  return { ...DEFAULT_SITE_CONFIG, ...data.config };
}

export async function saveSiteConfig(config: SiteConfig): Promise<SiteConfig> {
  const mode = await detectAndBootstrapBackend();
  if (mode === "memory") {
    memorySiteConfig = { ...config };
    return { ...memorySiteConfig };
  }
  const res = await apiFetch("/api/site/config", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(config)
  });
  if (!res.ok) throw new Error(`保存站点配置失败 (${res.status})`);
  return config;
}

export async function getSitePublishStatus(): Promise<SitePublishStatus> {
  const mode = await detectAndBootstrapBackend();
  if (mode === "memory") {
    return { ...memorySiteStatus };
  }
  const res = await apiFetch("/api/site/status", { method: "GET" });
  if (!res.ok) throw new Error(`读取站点发布状态失败 (${res.status})`);
  return (await res.json()) as SitePublishStatus;
}

export async function publishSiteToBackend(req: BackendPublishRequest): Promise<SitePublishStatus> {
  const mode = await detectAndBootstrapBackend();
  if (mode === "memory") {
    memorySiteStatus = {
      published: true,
      publishedAt: new Date().toISOString(),
      projectCount: 1,
      pageCount: 1,
      fileCount: req.files.length + (req.assetRefs?.length || 0),
      previewPath: "/site/"
    };
    return { ...memorySiteStatus };
  }
  const res = await apiFetch("/api/site/publish", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(req)
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(errText || `发布站点失败 (${res.status})`);
  }
  const data = (await res.json()) as { status: SitePublishStatus };
  return data.status;
}

export function isDesktopRuntime(): boolean {
  if (getStudioBackendMode() === "desktop") return true;
  if (typeof window !== "undefined" && window.location?.protocol === "wails:") return true;
  return false;
}

export async function openExternalUrl(rawUrl: string): Promise<boolean> {
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;

  let targetUrl = trimmed;
  if (trimmed.startsWith("/") && isDesktopRuntime() && cachedHealth?.port) {
    targetUrl = `http://127.0.0.1:${cachedHealth.port}${trimmed}`;
  }

  if (isDesktopRuntime()) {
    try {
      const base = getStudioApiBaseUrl();
      const res = await fetch(`${base}/api/desktop/open-url`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: targetUrl })
      });
      if (res.ok) return true;
    } catch {
      // Fall through to window.open fallback.
    }
  }

  if (typeof window !== "undefined") {
    window.open(targetUrl, "_blank", "noopener,noreferrer");
    return true;
  }
  return false;
}
