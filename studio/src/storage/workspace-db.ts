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
  try {
    return typeof localStorage !== "undefined" ? localStorage.getItem(LAST_ACTIVE_KEY) : null;
  } catch {
    return null;
  }
}

export function setLastActiveWorkspaceId(id: string | null): void {
  try {
    if (typeof localStorage === "undefined") return;
    if (id) localStorage.setItem(LAST_ACTIVE_KEY, id);
    else localStorage.removeItem(LAST_ACTIVE_KEY);
  } catch {
    // Ignore storage errors.
  }
}
