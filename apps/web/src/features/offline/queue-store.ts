/**
 * The offline capture queue, kept in IndexedDB so it survives a reload or a browser restart.
 * `public/capture-sync.js` (the Background Sync handler in the service worker) reads the same
 * database: keep the names and the entry shape in sync with it.
 */
export const DB_NAME = "week-offline";
const QUEUE = "queue";
const META = "meta";

export interface QueuedTask {
  /** Client-generated idempotency key (a UUID); also the entry id. */
  key: string;
  /** Who queued it. The queue is per signed-in user. */
  userKey: string;
  title: string;
  /** The space it was captured in. Entries queued before spaces existed have none: default space. */
  spaceId?: string;
  /** The day it was planned to (`YYYY-MM-DD`); none means the backlog. */
  plannedDate?: string;
  createdAt: string;
  /** `waiting` entries are sent by the sync; `rejected` ones wait for the user's Retry. */
  state: "waiting" | "rejected";
  attempts: number;
  /** Epoch ms before which the sync leaves the entry alone (backoff). */
  nextAttemptAt: number;
  error?: string;
}

export interface QueueStore {
  list(userKey: string): Promise<QueuedTask[]>;
  put(entry: QueuedTask): Promise<void>;
  remove(key: string): Promise<void>;
  /** Drops every entry of one user. */
  clear(userKey: string): Promise<void>;
  /** Tells the service worker whose entries it may send. Null after sign-out. */
  setActiveUser(userKey: string | null): Promise<void>;
}

function wrap<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export function indexedDbAvailable(): boolean {
  return typeof indexedDB !== "undefined";
}

export function createIndexedDbStore(): QueueStore {
  let opened: Promise<IDBDatabase> | undefined;
  const open = () => {
    opened ??= new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        db.createObjectStore(QUEUE, { keyPath: "key" }).createIndex("userKey", "userKey");
        db.createObjectStore(META, { keyPath: "name" });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => {
        opened = undefined;
        reject(request.error);
      };
    });
    return opened;
  };
  return {
    async list(userKey) {
      const db = await open();
      const all = await wrap<QueuedTask[]>(
        db.transaction(QUEUE).objectStore(QUEUE).index("userKey").getAll(userKey),
      );
      return all.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    },
    async put(entry) {
      const db = await open();
      const tx = db.transaction(QUEUE, "readwrite");
      tx.objectStore(QUEUE).put(entry);
      await done(tx);
    },
    async remove(key) {
      const db = await open();
      const tx = db.transaction(QUEUE, "readwrite");
      tx.objectStore(QUEUE).delete(key);
      await done(tx);
    },
    async clear(userKey) {
      const db = await open();
      const tx = db.transaction(QUEUE, "readwrite");
      const store = tx.objectStore(QUEUE);
      for (const key of await wrap(store.index("userKey").getAllKeys(userKey))) store.delete(key);
      await done(tx);
    },
    async setActiveUser(userKey) {
      const db = await open();
      const tx = db.transaction(META, "readwrite");
      tx.objectStore(META).put({ name: "activeUser", value: userKey });
      await done(tx);
    },
  };
}

/** In-memory store for tests and for browsers without IndexedDB (nothing survives a reload). */
export function createMemoryStore(): QueueStore {
  const entries = new Map<string, QueuedTask>();
  return {
    async list(userKey) {
      return [...entries.values()]
        .filter((e) => e.userKey === userKey)
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
        .map((e) => ({ ...e }));
    },
    async put(entry) {
      entries.set(entry.key, { ...entry });
    },
    async remove(key) {
      entries.delete(key);
    },
    async clear(userKey) {
      for (const [key, e] of entries) if (e.userKey === userKey) entries.delete(key);
    },
    async setActiveUser() {},
  };
}
