import { ApiError, type WeekApi } from "@/api/client";
import type { QueuedTask, QueueStore } from "./queue-store";

const BASE_DELAY_MS = 2_000;
const MAX_DELAY_MS = 5 * 60_000;

/** Wait before the next try after `attempts` failures: 2 s, 4 s, 8 s ... capped at 5 minutes. */
export function backoffMs(attempts: number): number {
  return Math.min(MAX_DELAY_MS, BASE_DELAY_MS * 2 ** Math.max(0, attempts - 1));
}

/** A failure that says nothing about the task itself: no connection, a 5xx or a 429. */
export function isTransient(err: unknown): boolean {
  return err instanceof ApiError && (err.status === 0 || err.status >= 500 || err.status === 429);
}

export function newEntry(
  userKey: string,
  title: string,
  now: number,
  spaceId?: string,
  plannedDate?: string,
): QueuedTask {
  return {
    key: crypto.randomUUID(),
    userKey,
    title,
    createdAt: new Date(now).toISOString(),
    state: "waiting",
    attempts: 0,
    nextAttemptAt: now,
    ...(spaceId ? { spaceId } : {}),
    ...(plannedDate ? { plannedDate } : {}),
  };
}

export interface SyncResult {
  /** Tasks the server accepted in this run. */
  sent: number;
  /** Why the run stopped early, if it did. */
  stoppedBy: "unreachable" | "signed-out" | null;
  /** Tasks saved to the default space because their own space was archived or gone. */
  fellBack: number;
}

/**
 * Sends the user's waiting entries in order, each with its idempotency key, so a retry (a lost
 * response, two tabs, the service worker) never creates a second task.
 * - accepted: removed.
 * - 404 for an entry with a space: that space is archived or gone, so the task is sent again
 *   (same key) without it and lands in the default space.
 * - 401: the session is gone; the entry is kept as rejected and the run stops.
 * - another 4xx (for example 422): kept as rejected with the message, the run goes on.
 * - no connection, 5xx, 429: stays waiting with a backoff and the run stops (the rest would fail too).
 */
export async function syncQueue(options: {
  store: QueueStore;
  api: Pick<WeekApi, "createTask">;
  userKey: string;
  now: number;
  /** Send entries that are backing off too (the connection just came back, or the user asked). */
  ignoreBackoff?: boolean;
}): Promise<SyncResult> {
  const { store, api, userKey, now, ignoreBackoff } = options;
  const result: SyncResult = { sent: 0, stoppedBy: null, fellBack: 0 };
  const entries = await store.list(userKey);
  for (const entry of entries) {
    if (entry.state !== "waiting") continue;
    if (entry.nextAttemptAt > now && !ignoreBackoff) {
      // Backing off: keep the order and wait for the next run.
      result.stoppedBy = "unreachable";
      return result;
    }
    try {
      const sentToSpace = await createInSpace(api, entry);
      if (sentToSpace === "default") result.fellBack += 1;
      await store.remove(entry.key);
      result.sent += 1;
    } catch (err) {
      const message = err instanceof Error ? err.message : "request failed";
      if (isTransient(err)) {
        const attempts = entry.attempts + 1;
        await store.put({
          ...entry,
          attempts,
          nextAttemptAt: now + backoffMs(attempts),
          error: message,
        });
        result.stoppedBy = "unreachable";
        return result;
      }
      const signedOut = err instanceof ApiError && err.status === 401;
      await store.put({
        ...entry,
        state: "rejected",
        error: signedOut ? "You were signed out. Sign in, then retry." : message,
      });
      if (signedOut) {
        result.stoppedBy = "signed-out";
        return result;
      }
    }
  }
  return result;
}

/**
 * Creates the entry's task in its space. A 404 means the space is archived or gone (nothing else
 * about creating a task is "not found"): send it again, same key, to the default space. The
 * failed first try stored nothing, so the key is still free.
 */
async function createInSpace(
  api: Pick<WeekApi, "createTask">,
  entry: QueuedTask,
): Promise<"space" | "default"> {
  const options = { idempotencyKey: entry.key };
  const day = entry.plannedDate ? { plannedDate: entry.plannedDate } : {};
  if (!entry.spaceId) {
    await api.createTask({ title: entry.title, ...day }, options);
    return "space";
  }
  try {
    await api.createTask({ title: entry.title, spaceId: entry.spaceId, ...day }, options);
    return "space";
  } catch (err) {
    if (!(err instanceof ApiError && err.status === 404)) throw err;
    await api.createTask({ title: entry.title, ...day }, options);
    return "default";
  }
}

/** Puts a rejected entry back in line, to be sent now. */
export async function retryEntry(store: QueueStore, entry: QueuedTask, now: number) {
  await store.put({
    ...entry,
    state: "waiting",
    attempts: 0,
    nextAttemptAt: now,
    error: undefined,
  });
}
