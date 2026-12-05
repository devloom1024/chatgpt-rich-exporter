import type { SourceConversation, TextbookDocument, WorkspaceDocument } from "../core/contracts";
import { mergeSourceIntoRecord, migrateV1WorkspaceToTextbook } from "../core/textbook";
import { countWorkspaceStats, createEmptyWorkspace } from "../core/workspace";

const DB_NAME = "chatgpt-export-studio-db";
const DB_VERSION = 2;
const SOURCES_STORE = "sources";
const BOOKS_STORE = "books";
const LEGACY_STORE = "workspaces";
const LAST_ACTIVE_KEY = "chatgpt-studio-last-workspace-id-v1";
const LAST_BOOK_KEY = "chatgpt-studio-last-book-id-v2";
const STAGING_ID_KEY = "chatgpt-plugin-staging-workspace-id-v1";

export type SavedWorkspaceSummary = {
  id: string;
  title: string;
  updatedAt: string;
  conversations: number;
  includedItems: number;
  chapters: number;
};

const memorySources = new Map<string, SourceConversation>();
const memoryBooks = new Map<string, TextbookDocument>();
const memoryFallback = new Map<string, WorkspaceDocument>();

function hasIndexedDb(): boolean {
  return typeof indexedDB !== "undefined";
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(SOURCES_STORE)) {
        db.createObjectStore(SOURCES_STORE, { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains(BOOKS_STORE)) {
        db.createObjectStore(BOOKS_STORE, { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains(LEGACY_STORE)) {
        db.createObjectStore(LEGACY_STORE, { keyPath: "id" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("IndexedDB open failed"));
  });
}

async function migrateLegacyWorkspacesIfNeeded(db: IDBDatabase): Promise<void> {
  if (!db.objectStoreNames.contains(LEGACY_STORE)) return;
  const legacyItems = await new Promise<WorkspaceDocument[]>((resolve, reject) => {
    const tx = db.transaction(LEGACY_STORE, "readonly");
    const req = tx.objectStore(LEGACY_STORE).getAll();
    req.onsuccess = () => resolve((req.result as WorkspaceDocument[]) || []);
    req.onerror = () => reject(req.error);
  });
  if (!legacyItems.length) return;

  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction([SOURCES_STORE, BOOKS_STORE, LEGACY_STORE], "readwrite");
    const srcStore = tx.objectStore(SOURCES_STORE);
    const bookStore = tx.objectStore(BOOKS_STORE);
    const oldStore = tx.objectStore(LEGACY_STORE);

    for (const oldWs of legacyItems) {
      if (!oldWs || oldWs.schemaVersion !== 1) continue;
      const { book, sources } = migrateV1WorkspaceToTextbook(oldWs);
      for (const s of sources) srcStore.put(s);
      if (book.chapters.length > 0) bookStore.put(book);
      oldStore.delete(oldWs.id);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

// ---------- V2 Dual-Store API (Global Sources + Books) ----------

export async function loadStudioSnapshot(): Promise<{
  sources: SourceConversation[];
  books: TextbookDocument[];
  lastActiveBookId: string | null;
}> {
  if (!hasIndexedDb()) {
    return {
      sources: Array.from(memorySources.values()).sort((a, b) => b.importedAt.localeCompare(a.importedAt)),
      books: Array.from(memoryBooks.values()).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
      lastActiveBookId: getLastActiveBookId()
    };
  }
  const db = await openDb();
  try {
    await migrateLegacyWorkspacesIfNeeded(db).catch(() => undefined);
    const [sources, books] = await Promise.all([
      new Promise<SourceConversation[]>((resolve, reject) => {
        const tx = db.transaction(SOURCES_STORE, "readonly");
        const req = tx.objectStore(SOURCES_STORE).getAll();
        req.onsuccess = () => resolve((req.result as SourceConversation[]) || []);
        req.onerror = () => reject(req.error);
      }),
      new Promise<TextbookDocument[]>((resolve, reject) => {
        const tx = db.transaction(BOOKS_STORE, "readonly");
        const req = tx.objectStore(BOOKS_STORE).getAll();
        req.onsuccess = () => resolve((req.result as TextbookDocument[]) || []);
        req.onerror = () => reject(req.error);
      })
    ]);
    return {
      sources: sources.sort((a, b) => b.importedAt.localeCompare(a.importedAt)),
      books: books.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
      lastActiveBookId: getLastActiveBookId()
    };
  } finally {
    db.close();
  }
}

export async function listSourcesFromDb(): Promise<SourceConversation[]> {
  const { sources } = await loadStudioSnapshot();
  return sources;
}

export async function saveSourcesToDb(incomingList: SourceConversation[]): Promise<void> {
  if (!incomingList.length) return;
  if (!hasIndexedDb()) {
    let record = Object.fromEntries(memorySources.entries());
    for (const incoming of incomingList) {
      record = mergeSourceIntoRecord(record, incoming).sources;
    }
    memorySources.clear();
    for (const [k, v] of Object.entries(record)) memorySources.set(k, v);
    return;
  }

  const existing = await listSourcesFromDb();
  let record = Object.fromEntries(existing.map((s) => [s.id, s]));
  const updatedIds = new Set<string>();
  for (const incoming of incomingList) {
    const res = mergeSourceIntoRecord(record, incoming);
    record = res.sources;
    updatedIds.add(res.resolvedId);
  }

  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(SOURCES_STORE, "readwrite");
      const store = tx.objectStore(SOURCES_STORE);
      for (const id of updatedIds) {
        if (record[id]) store.put(record[id]);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export async function deleteSourceFromDb(id: string): Promise<void> {
  if (!hasIndexedDb()) {
    memorySources.delete(id);
    return;
  }
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(SOURCES_STORE, "readwrite");
      tx.objectStore(SOURCES_STORE).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export async function clearAllSourcesInDb(): Promise<void> {
  if (!hasIndexedDb()) {
    memorySources.clear();
    return;
  }
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(SOURCES_STORE, "readwrite");
      tx.objectStore(SOURCES_STORE).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export async function saveBookToDb(book: TextbookDocument): Promise<void> {
  if (!hasIndexedDb()) {
    memoryBooks.set(book.id, book);
    return;
  }
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(BOOKS_STORE, "readwrite");
      tx.objectStore(BOOKS_STORE).put(book);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export async function deleteBookFromDb(id: string): Promise<void> {
  if (!hasIndexedDb()) {
    memoryBooks.delete(id);
    return;
  }
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(BOOKS_STORE, "readwrite");
      tx.objectStore(BOOKS_STORE).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export function getLastActiveBookId(): string | null {
  try {
    return typeof localStorage !== "undefined" ? localStorage.getItem(LAST_BOOK_KEY) : null;
  } catch {
    return null;
  }
}

export function setLastActiveBookId(id: string | null): void {
  try {
    if (typeof localStorage === "undefined") return;
    if (id) localStorage.setItem(LAST_BOOK_KEY, id);
    else localStorage.removeItem(LAST_BOOK_KEY);
  } catch {
    // Ignore storage errors.
  }
}

// ---------- Legacy V1 Staging Helpers (kept for backward compatibility) ----------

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
      const tx = db.transaction(LEGACY_STORE, "readwrite");
      tx.objectStore(LEGACY_STORE).put(workspace);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error("IndexedDB write failed"));
    });
  } finally {
    db.close();
  }
}

export async function loadWorkspaceFromDb(id: string): Promise<WorkspaceDocument | undefined> {
  if (!hasIndexedDb()) return memoryFallback.get(id);
  const db = await openDb();
  try {
    return await new Promise<WorkspaceDocument | undefined>((resolve, reject) => {
      const tx = db.transaction(LEGACY_STORE, "readonly");
      const req = tx.objectStore(LEGACY_STORE).get(id);
      req.onsuccess = () => resolve(req.result as WorkspaceDocument | undefined);
      req.onerror = () => reject(req.error || new Error("IndexedDB read failed"));
    });
  } finally {
    db.close();
  }
}

export async function listSavedWorkspaces(): Promise<SavedWorkspaceSummary[]> {
  if (!hasIndexedDb()) {
    return Array.from(memoryFallback.values()).map(summarize).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }
  const db = await openDb();
  try {
    const all = await new Promise<WorkspaceDocument[]>((resolve, reject) => {
      const tx = db.transaction(LEGACY_STORE, "readonly");
      const req = tx.objectStore(LEGACY_STORE).getAll();
      req.onsuccess = () => resolve((req.result as WorkspaceDocument[]) || []);
      req.onerror = () => reject(req.error);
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
      const tx = db.transaction(LEGACY_STORE, "readwrite");
      tx.objectStore(LEGACY_STORE).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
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

export function getStagingWorkspaceId(): string | null {
  try {
    return typeof localStorage !== "undefined" ? localStorage.getItem(STAGING_ID_KEY) : null;
  } catch {
    return null;
  }
}

export function setStagingWorkspaceId(id: string | null): void {
  try {
    if (typeof localStorage === "undefined") return;
    if (id) localStorage.setItem(STAGING_ID_KEY, id);
    else localStorage.removeItem(STAGING_ID_KEY);
  } catch {
    // Ignore storage errors.
  }
}

export async function loadStagingWorkspace(): Promise<WorkspaceDocument> {
  const id = getStagingWorkspaceId();
  if (id) {
    const existing = await loadWorkspaceFromDb(id);
    if (existing) return existing;
  }
  return createEmptyWorkspace("多会话教程合集");
}

export async function persistStagingWorkspace(workspace: WorkspaceDocument): Promise<void> {
  await saveWorkspaceToDb(workspace);
  setStagingWorkspaceId(workspace.id);
}

export async function resetStagingWorkspace(): Promise<WorkspaceDocument> {
  const id = getStagingWorkspaceId();
  if (id) await deleteWorkspaceFromDb(id).catch(() => undefined);
  setStagingWorkspaceId(null);
  return createEmptyWorkspace("多会话教程合集");
}
