/**
 * Browser-side project persistence (IndexedDB, no dependencies).
 * Stores the last completed studio project — source media blob, extracted
 * upload, transcript result, clips, generation settings, and analysis
 * profiles — plus a 7-day project history, so a refresh restores the session
 * without re-spending quota and old projects do not pile up in storage.
 * YouTube sources keep only metadata plus stream paths (never media bytes).
 */

export type StoredSourceMeta = {
  name: string;
  kind: "audio" | "video" | "youtube";
  youtubeId?: string;
  poster?: string;
  author?: string | null;
  durationSeconds?: number;
  embeddable?: boolean;
  streamVideoUrl?: string;
  streamAudioUrl?: string;
};

export type StoredProject = {
  version: 1;
  savedAt: number;
  sourceMeta: StoredSourceMeta;
  fileBlob?: Blob;
  uploadBlob?: Blob;
  uploadName?: string;
  uploadType?: string;
  result: unknown;
  clips: unknown[];
  genSettings: unknown;
  duration: number;
  sceneCuts: number[];
  badVisual: unknown[];
  energyProfile: number[];
  poseProfile: number[];
  objectProfile: unknown[];
};

export type HistoryEntry = {
  id: string;
  savedAt: number;
  name: string;
  kind: StoredSourceMeta["kind"];
  duration: number;
  clipCount: number;
  result: unknown;
  clips: unknown[];
  genSettings: unknown;
};

const DB_NAME = "terrastium-studio";
const DB_VERSION = 2;
const STORE = "project";
const HISTORY = "history";
const KEY = "current";
const HISTORY_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const HISTORY_MAX_ENTRIES = 20;

function openDb(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    if (typeof indexedDB === "undefined") {
      resolve(null);
      return;
    }
    try {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
        if (!db.objectStoreNames.contains(HISTORY)) db.createObjectStore(HISTORY);
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function loadStoredProject(): Promise<StoredProject | null> {
  const db = await openDb();
  if (!db) return null;
  const stored = await new Promise<StoredProject | null>((resolve) => {
    try {
      const tx = db.transaction(STORE, "readonly");
      const request = tx.objectStore(STORE).get(KEY);
      request.onsuccess = () => {
        const value = request.result as StoredProject | undefined;
        resolve(value && value.version === 1 ? value : null);
      };
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  // The resumed project follows the same 7-day retention as the history.
  if (stored && Date.now() - stored.savedAt > HISTORY_MAX_AGE_MS) {
    await clearStoredProject();
    return null;
  }
  return stored;
}

export async function saveStoredProject(project: StoredProject): Promise<void> {
  const db = await openDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).put(project, KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function clearStoredProject(): Promise<void> {
  const db = await openDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).delete(KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

/** Reads the history, deleting entries older than 7 days on the way. */
export async function loadHistory(): Promise<HistoryEntry[]> {
  const db = await openDb();
  if (!db) return [];
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(HISTORY, "readwrite");
      const store = tx.objectStore(HISTORY);
      const request = store.getAll();
      request.onsuccess = () => {
        const now = Date.now();
        const all = (request.result || []) as HistoryEntry[];
        const fresh = all.filter((entry) => now - entry.savedAt <= HISTORY_MAX_AGE_MS);
        for (const entry of all) {
          if (!fresh.includes(entry)) store.delete(entry.id);
        }
        resolve(fresh.sort((a, b) => b.savedAt - a.savedAt));
      };
      request.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

export async function saveHistoryEntry(entry: HistoryEntry): Promise<void> {
  const db = await openDb();
  if (!db) return;
  const existing = await loadHistory();
  const merged = [entry, ...existing.filter((item) => item.id !== entry.id)]
    .sort((a, b) => b.savedAt - a.savedAt)
    .slice(0, HISTORY_MAX_ENTRIES);
  const dropped = existing.filter(
    (item) => !merged.some((kept) => kept.id === item.id)
  );
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(HISTORY, "readwrite");
      const store = tx.objectStore(HISTORY);
      for (const item of merged) store.put(item, item.id);
      for (const item of dropped) store.delete(item.id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function deleteHistoryEntry(id: string): Promise<void> {
  const db = await openDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(HISTORY, "readwrite");
      tx.objectStore(HISTORY).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function clearHistory(): Promise<void> {
  const db = await openDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(HISTORY, "readwrite");
      tx.objectStore(HISTORY).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}
