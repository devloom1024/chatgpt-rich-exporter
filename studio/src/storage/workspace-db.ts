import type { WorkspaceDocument } from "@core/contracts";
import { countWorkspaceStats } from "@core/workspace";

const DB_NAME = "chatgpt-export-studio-db";
const DB_VERSION = 1;
const STORE_NAME = "workspaces";
const LAST_ACTIVE_KEY = "chatgpt-studio-last-workspace-id-v1";

export type SavedWorkspaceSummary = {
  id: string;
  title: string;
  updatedAt: string;
  conversations: number;
  includedItems: number;
  chapters: number;
};

// In-memory fallback for environments without IndexedDB (e.g. unit tests)
const memoryFallback = new Map<string, WorkspaceDocument>();
let cachedEmbeddedLastActiveId: string | null = null;

export function isEmbeddedExtensionStudio(): boolean {
  if (typeof window === "undefined") return false;
  if (!window.parent || window.parent === window) return false;
  try {
    return new URLSearchParams(window.location.search).get("embedded") === "1";
  } catch {
    return false;
  }
}

function callParentDb<T>(action: string, payload?: unknown): Promise<T> {
  const requestId = `db-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  return new Promise<T>((resolve, reject) => {
    const timeout = setTimeout(() => {
      window.removeEventListener("message", onMessage);
      reject(new Error(`Studio DB bridge timeout: ${action}`));
    }, 8000);

    const onMessage = (event: MessageEvent) => {
      const data = event.data as {
        type?: string;
        requestId?: string;
        ok?: boolean;
        result?: T;
        error?: string;
      } | undefined;
      if (!data || data.type !== "STUDIO_DB_RESPONSE" || data.requestId !== requestId) return;
      clearTimeout(timeout);
      window.removeEventListener("message", onMessage);
      if (data.ok) resolve(data.result as T);
      else reject(new Error(data.error || `Studio DB bridge error: ${action}`));
    };

    window.addEventListener("message", onMessage);
    window.parent.postMessage({ type: "STUDIO_DB_REQUEST", requestId, action, payload }, "*");
  });
}

function hasIndexedDb(): boolean {
  return typeof indexedDB !== "undefined";
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: "id" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("IndexedDB open failed"));
  });
}

function summarize(ws: WorkspaceDocument): SavedWorkspaceSummary {
  const stats = countWorkspaceStats(ws);
  return {
    id: ws.id,
    title: ws.title || "未命名教程工程",
    updatedAt: ws.updatedAt || ws.createdAt,
    conversations: stats.conversations,
    includedItems: stats.includedItems,
    chapters: stats.chapters
  };
}

export async function saveWorkspaceToDb(workspace: WorkspaceDocument): Promise<void> {
  if (isEmbeddedExtensionStudio()) {
    await callParentDb<void>("save", workspace);
    return;
  }
  if (!hasIndexedDb()) {
    memoryFallback.set(workspace.id, workspace);
    return;
  }
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).put(workspace);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error("IndexedDB write failed"));
    });
  } finally {
    db.close();
  }
}

export async function loadWorkspaceFromDb(id: string): Promise<WorkspaceDocument | undefined> {
  if (isEmbeddedExtensionStudio()) {
    return callParentDb<WorkspaceDocument | undefined>("load", id);
  }
  if (!hasIndexedDb()) {
    return memoryFallback.get(id);
  }
  const db = await openDb();
  try {
    return await new Promise<WorkspaceDocument | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).get(id);
      req.onsuccess = () => resolve(req.result as WorkspaceDocument | undefined);
      req.onerror = () => reject(req.error || new Error("IndexedDB read failed"));
    });
  } finally {
    db.close();
  }
}

export async function listSavedWorkspaces(): Promise<SavedWorkspaceSummary[]> {
  if (isEmbeddedExtensionStudio()) {
    const res = await callParentDb<{ list: SavedWorkspaceSummary[]; lastActiveId: string | null }>("list");
    cachedEmbeddedLastActiveId = res.lastActiveId;
    return res.list;
  }
  if (!hasIndexedDb()) {
    return Array.from(memoryFallback.values())
      .map(summarize)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }
  const db = await openDb();
  try {
    const all = await new Promise<WorkspaceDocument[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => resolve((req.result as WorkspaceDocument[]) || []);
      req.onerror = () => reject(req.error || new Error("IndexedDB list failed"));
    });
    return all.map(summarize).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  } finally {
    db.close();
  }
}

export async function deleteWorkspaceFromDb(id: string): Promise<void> {
  if (isEmbeddedExtensionStudio()) {
    await callParentDb<void>("delete", id);
    return;
  }
  if (!hasIndexedDb()) {
    memoryFallback.delete(id);
    return;
  }
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error("IndexedDB delete failed"));
    });
  } finally {
    db.close();
  }
}

export function getLastActiveWorkspaceId(): string | null {
  if (isEmbeddedExtensionStudio()) {
    return cachedEmbeddedLastActiveId;
  }
  try {
    return typeof localStorage !== "undefined" ? localStorage.getItem(LAST_ACTIVE_KEY) : null;
  } catch {
    return null;
  }
}

export function setLastActiveWorkspaceId(id: string | null): void {
  if (isEmbeddedExtensionStudio()) {
    cachedEmbeddedLastActiveId = id;
    void callParentDb<void>("setLastActive", id).catch(() => undefined);
    return;
  }
  try {
    if (typeof localStorage === "undefined") return;
    if (id) localStorage.setItem(LAST_ACTIVE_KEY, id);
    else localStorage.removeItem(LAST_ACTIVE_KEY);
  } catch {
    // Ignore storage errors.
  }
}
