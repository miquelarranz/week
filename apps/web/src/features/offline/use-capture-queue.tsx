import { useQueryClient } from "@tanstack/react-query";
import type { Task } from "@week/shared";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useApi } from "@/api/context";
import { EXPIRED_KEY, forgetLastSession, SESSION_KEY } from "../session/use-session";
import { TASKS_KEY } from "../tasks/keys";
import {
  createIndexedDbStore,
  createMemoryStore,
  indexedDbAvailable,
  type QueuedTask,
  type QueueStore,
} from "./queue-store";
import { isTransient, newEntry, retryEntry, syncQueue } from "./sync";

/** Tag of the Background Sync registration; `public/capture-sync.js` listens for it. */
export const SYNC_TAG = "week-capture-sync";
/** How long the "synced" confirmation stays. */
export const SYNCED_NOTICE_MS = 4_000;

/** What `capture` did: the task the server made, or the key of the entry kept on the device. */
export type CaptureResult = { outcome: "sent"; task: Task } | { outcome: "queued"; key: string };

export interface CaptureQueue {
  entries: QueuedTask[];
  /** Waiting (not rejected) entries. */
  waiting: number;
  rejected: QueuedTask[];
  /** True for a few seconds after the queue emptied by syncing. */
  justSynced: boolean;
  /** Tasks the last syncs saved to the default space because their space was archived or gone. */
  fellBack: number;
  /** Hides the "saved to the default space" notice. */
  dismissFellBack(): void;
  /**
   * Creates the task. Resolves "sent" when the server has it, "queued" when it could not be sent
   * and was kept on the device (offline, unreachable, 5xx). Other failures (4xx) reject.
   */
  submit(title: string, spaceId?: string): Promise<"sent" | "queued">;
  /** Like `submit`, but says which task or queue entry it made, so it can be undone. */
  capture(title: string, spaceId?: string, plannedDate?: string): Promise<CaptureResult>;
  retry(key: string): Promise<void>;
  discard(key: string): Promise<void>;
  /** Forgets this user's queue (after sign-out). */
  clear(): Promise<void>;
  /** `force` also sends entries that are backing off. */
  syncNow(force?: boolean): Promise<void>;
}

const Ctx = createContext<CaptureQueue | null>(null);

function registerBackgroundSync() {
  if (!("serviceWorker" in navigator)) return;
  navigator.serviceWorker.ready
    .then((registration) => {
      const sync = (registration as ServiceWorkerRegistration & { sync?: SyncManager }).sync;
      return sync?.register(SYNC_TAG);
    })
    .catch(() => {
      // Not supported or not allowed: the app syncs on online, focus and a timer instead.
    });
}
interface SyncManager {
  register(tag: string): Promise<void>;
}

function newTaskBody(title: string, spaceId?: string, plannedDate?: string) {
  return { title, ...(spaceId ? { spaceId } : {}), ...(plannedDate ? { plannedDate } : {}) };
}

let defaultStore: QueueStore | undefined;

/** For tests: forget the shared store so the next provider starts empty. */
export function resetDefaultStore() {
  defaultStore = undefined;
}

function appStore(): QueueStore {
  defaultStore ??= indexedDbAvailable() ? createIndexedDbStore() : createMemoryStore();
  return defaultStore;
}

/** Keeps the signed-in user's offline queue and syncs it. `userKey` is the account's email. */
export function CaptureQueueProvider({
  userKey,
  store: given,
  children,
}: {
  userKey: string;
  store?: QueueStore;
  children: ReactNode;
}) {
  const api = useApi();
  const queryClient = useQueryClient();
  const store = useMemo(() => given ?? appStore(), [given]);
  const [entries, setEntries] = useState<QueuedTask[]>([]);
  const [justSynced, setJustSynced] = useState(false);
  const [fellBack, setFellBack] = useState(0);
  const running = useRef(false);
  const again = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const syncedTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const reloads = useRef(0);
  const reload = useCallback(async () => {
    const mine = ++reloads.current;
    const list = await store.list(userKey).catch(() => []);
    // Two reloads can overlap (two quick adds); only the latest one may set the state, or a
    // slower, older read would hide the newer entry.
    if (mine === reloads.current) setEntries(list);
    return list;
  }, [store, userKey]);

  const syncNow = useCallback(
    async (force = false) => {
      if (running.current) {
        // A run is in flight: go again right after it, so a "back online" is never lost.
        if (force) again.current = true;
        return;
      }
      running.current = true;
      try {
        const before = await store.list(userKey);
        if (before.every((e) => e.state !== "waiting")) return;
        const result = await syncQueue({
          store,
          api,
          userKey,
          now: Date.now(),
          ignoreBackoff: force,
        });
        const after = await reload();
        if (result.fellBack > 0) setFellBack((n) => n + result.fellBack);
        if (result.sent > 0) {
          queryClient.invalidateQueries({ queryKey: TASKS_KEY });
          if (after.length === 0) {
            setJustSynced(true);
            clearTimeout(syncedTimer.current);
            syncedTimer.current = setTimeout(() => setJustSynced(false), SYNCED_NOTICE_MS);
          }
        }
        if (result.stoppedBy === "signed-out") {
          forgetLastSession();
          queryClient.setQueryData(EXPIRED_KEY, true);
          queryClient.setQueryData(SESSION_KEY, null);
        }
        // Backoff: come back when the next waiting entry is due.
        clearTimeout(timer.current);
        const due = after.filter((e) => e.state === "waiting").map((e) => e.nextAttemptAt);
        if (due.length > 0 && result.stoppedBy !== "signed-out") {
          const wait = Math.max(1_000, Math.min(...due) - Date.now());
          timer.current = setTimeout(() => void syncNow(), wait);
        }
      } finally {
        running.current = false;
        if (again.current) {
          again.current = false;
          void syncNow(true);
        }
      }
    },
    [api, queryClient, reload, store, userKey],
  );

  useEffect(() => {
    void store.setActiveUser(userKey).catch(() => {});
    void reload().then(() => syncNow(true));
    const onOnline = () => void syncNow(true);
    const onVisible = () => {
      if (document.visibilityState === "visible") void syncNow(true);
    };
    window.addEventListener("online", onOnline);
    window.addEventListener("focus", onOnline);
    document.addEventListener("visibilitychange", onVisible);
    // The service worker, or another tab, changed the queue.
    const channel = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel(SYNC_TAG);
    if (channel) {
      channel.onmessage = (event) => {
        if (event.data === "fell-back") setFellBack((n) => n + 1);
        void reload();
        queryClient.invalidateQueries({ queryKey: TASKS_KEY });
      };
    }
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("focus", onOnline);
      document.removeEventListener("visibilitychange", onVisible);
      channel?.close();
      clearTimeout(timer.current);
      clearTimeout(syncedTimer.current);
    };
  }, [queryClient, reload, store, syncNow, userKey]);

  const enqueue = useCallback(
    async (title: string, key: string, spaceId?: string, plannedDate?: string) => {
      const entry = { ...newEntry(userKey, title, Date.now(), spaceId, plannedDate), key };
      await store.put(entry);
      await reload();
      registerBackgroundSync();
      // Try again soon, whatever else triggers.
      clearTimeout(timer.current);
      timer.current = setTimeout(() => void syncNow(), 2_000);
    },
    [reload, store, syncNow, userKey],
  );

  const value = useMemo<CaptureQueue>(
    () => ({
      entries,
      waiting: entries.filter((e) => e.state === "waiting").length,
      rejected: entries.filter((e) => e.state === "rejected"),
      justSynced,
      fellBack,
      dismissFellBack: () => setFellBack(0),
      async submit(title, spaceId) {
        return (await this.capture(title, spaceId)).outcome;
      },
      async capture(title, spaceId, plannedDate) {
        const key = crypto.randomUUID();
        if (navigator.onLine === false) {
          await enqueue(title, key, spaceId, plannedDate);
          return { outcome: "queued", key };
        }
        try {
          const task = await api.createTask(newTaskBody(title, spaceId, plannedDate), {
            idempotencyKey: key,
          });
          return { outcome: "sent", task };
        } catch (err) {
          if (!isTransient(err)) throw err;
          // Same key: if the server did get the first request, the retry will not duplicate it.
          await enqueue(title, key, spaceId, plannedDate);
          return { outcome: "queued", key };
        }
      },
      async retry(key) {
        const entry = (await store.list(userKey)).find((e) => e.key === key);
        if (entry) await retryEntry(store, entry, Date.now());
        await reload();
        await syncNow(true);
      },
      async discard(key) {
        await store.remove(key);
        await reload();
      },
      async clear() {
        clearTimeout(timer.current);
        await store.clear(userKey);
        await store.setActiveUser(null).catch(() => {});
        setEntries([]);
      },
      syncNow,
    }),
    [api, enqueue, entries, fellBack, justSynced, reload, store, syncNow, userKey],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/**
 * The offline capture queue. Without a provider (tests, signed-out screens) it sends straight
 * to the API with an idempotency key and never queues.
 */
export function useCaptureQueue(): CaptureQueue {
  const queue = useContext(Ctx);
  const api = useApi();
  return useMemo<CaptureQueue>(
    () =>
      queue ?? {
        entries: [],
        waiting: 0,
        rejected: [],
        justSynced: false,
        fellBack: 0,
        dismissFellBack() {},
        async submit(title, spaceId) {
          await api.createTask(spaceId ? { title, spaceId } : { title }, {
            idempotencyKey: crypto.randomUUID(),
          });
          return "sent";
        },
        async capture(title, spaceId, plannedDate) {
          const task = await api.createTask(newTaskBody(title, spaceId, plannedDate), {
            idempotencyKey: crypto.randomUUID(),
          });
          return { outcome: "sent", task };
        },
        async retry() {},
        async discard() {},
        async clear() {},
        async syncNow() {},
      },
    [api, queue],
  );
}
