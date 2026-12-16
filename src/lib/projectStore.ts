/**
 * Browser-side project persistence (IndexedDB, no dependencies).
 * Stores the last completed studio project — source media blob, extracted
 * upload, transcript result, clips, generation settings, and analysis
 * profiles — so a refresh restores the session without re-spending quota.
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

const DB_NAME = "terrastium-studio";
const STORE = "project";
const KEY = "current";

function openDb(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    if (typeof indexedDB === "undefined") {
      resolve(null);
      return;
    }
    try {
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => {
        request.result.createObjectStore(STORE);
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
  return new Promise((resolve) => {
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
