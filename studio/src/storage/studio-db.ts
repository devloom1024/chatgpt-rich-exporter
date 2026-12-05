import type { SourceConversation, TextbookDocument, WorkspaceDocument } from "@core/contracts";
import { migrateV1WorkspaceToTextbook } from "@core/textbook";

const DB_NAME = "chatgpt-export-studio-db";
const DB_VERSION = 2;
const SOURCES_STORE = "sources";
const BOOKS_STORE = "books";
const LEGACY_STORE = "workspaces";
const LAST_BOOK_KEY = "chatgpt-studio-last-book-id-v2";

const memorySources = new Map<string, SourceConversation>();
const memoryBooks = new Map<string, TextbookDocument>();
let cachedEmbeddedLastBookId: string | null = null;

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
    }, 10_000);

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

export async function loadStudioSnapshot(): Promise<{
  sources: SourceConversation[];
  books: TextbookDocument[];
  lastActiveBookId: string | null;
}> {
  if (isEmbeddedExtensionStudio()) {
    const res = await callParentDb<{
      sources: SourceConversation[];
      books: TextbookDocument[];
      lastActiveBookId: string | null;
    }>("loadSnapshot");
    cachedEmbeddedLastBookId = res.lastActiveBookId;
    return res;
  }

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

export async function saveSourcesToDb(sources: SourceConversation[]): Promise<void> {
  if (!sources.length) return;
  if (isEmbeddedExtensionStudio()) {
    await callParentDb<void>("saveSources", sources);
    return;
  }
  if (!hasIndexedDb()) {
    for (const s of sources) memorySources.set(s.id, s);
    return;
  }
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(SOURCES_STORE, "readwrite");
      const store = tx.objectStore(SOURCES_STORE);
      for (const s of sources) store.put(s);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export async function deleteSourceFromDb(id: string): Promise<void> {
  if (isEmbeddedExtensionStudio()) {
    await callParentDb<void>("deleteSource", id);
    return;
  }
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

export async function saveBookToDb(book: TextbookDocument): Promise<void> {
  if (isEmbeddedExtensionStudio()) {
    await callParentDb<void>("saveBook", book);
    return;
  }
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
  if (isEmbeddedExtensionStudio()) {
    await callParentDb<void>("deleteBook", id);
    return;
  }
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
  if (isEmbeddedExtensionStudio()) return cachedEmbeddedLastBookId;
  try {
    return typeof localStorage !== "undefined" ? localStorage.getItem(LAST_BOOK_KEY) : null;
  } catch {
    return null;
  }
}

export function setLastActiveBookId(id: string | null): void {
  if (isEmbeddedExtensionStudio()) {
    cachedEmbeddedLastBookId = id;
    void callParentDb<void>("setLastActiveBook", id).catch(() => undefined);
    return;
  }
  try {
    if (typeof localStorage === "undefined") return;
    if (id) localStorage.setItem(LAST_BOOK_KEY, id);
    else localStorage.removeItem(LAST_BOOK_KEY);
  } catch {
    // Ignore storage errors.
  }
}
