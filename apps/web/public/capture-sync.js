/*
 * Background Sync for the offline capture queue (imported by the generated service worker).
 * When the browser regains a connection it fires `sync` with the tag below, even if the app is
 * closed, and this sends the waiting tasks. Browsers without Background Sync never fire it:
 * the app syncs on online, focus and a timer instead.
 *
 * Keep in step with src/features/offline/queue-store.ts (database "week-offline", stores
 * "queue" and "meta") and src/features/offline/sync.ts (same rules, same idempotency key).
 * An entry may carry a plannedDate (sent with the task) and a spaceId; a 404 for it (space archived or gone) is retried without it.
 * Only entries of the "activeUser" set by the app are sent, so a queue never goes out under
 * another account's session. The API base is the default "/api"; with a custom VITE_API_URL
 * the app's own sync does the work.
 */
const SYNC_TAG = "week-capture-sync";
const API_BASE = "/api";

function request(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function openDb() {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open("week-offline", 1);
    // The app creates the schema; if it never ran there is nothing to send.
    open.onupgradeneeded = () => {
      open.transaction.abort();
    };
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
}

async function syncWaitingTasks() {
  let db;
  try {
    db = await openDb();
  } catch {
    return;
  }
  const meta = await request(db.transaction("meta").objectStore("meta").get("activeUser"));
  const userKey = meta?.value;
  if (!userKey) return;
  const entries = await request(
    db.transaction("queue").objectStore("queue").index("userKey").getAll(userKey),
  );
  entries.sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  let failed = false;
  let sent = 0;
  let fellBack = 0;
  for (const entry of entries) {
    if (entry.state !== "waiting") continue;
    let response;
    const post = (body) =>
      fetch(`${API_BASE}/tasks`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json", "Idempotency-Key": entry.key },
        body: JSON.stringify(body),
      });
    try {
      // Entries queued before spaces existed have no spaceId: the server picks the default.
      const day = entry.plannedDate ? { plannedDate: entry.plannedDate } : {};
      response = await post(
        entry.spaceId
          ? { title: entry.title, spaceId: entry.spaceId, ...day }
          : { title: entry.title, ...day },
      );
      if (entry.spaceId && response.status === 404) {
        // The space is archived or gone: same key, default space.
        response = await post({ title: entry.title, ...day });
        if (response.ok) fellBack += 1;
      }
    } catch {
      failed = true;
      break;
    }
    const tx = db.transaction("queue", "readwrite");
    const store = tx.objectStore("queue");
    if (response.ok) {
      store.delete(entry.key);
      sent += 1;
    } else if (response.status >= 500 || response.status === 429) {
      failed = true;
    } else {
      const signedOut = response.status === 401;
      store.put({
        ...entry,
        state: "rejected",
        error: signedOut
          ? "You were signed out. Sign in, then retry."
          : `request failed (${response.status})`,
      });
    }
    await new Promise((resolve) => {
      tx.oncomplete = resolve;
      tx.onerror = resolve;
      tx.onabort = resolve;
    });
    if (failed || response.status === 401) break;
  }
  db.close();
  if (sent > 0 || failed || fellBack > 0) {
    // Tell any open tab to reload its queue and its task list.
    const channel = new BroadcastChannel(SYNC_TAG);
    channel.postMessage("changed");
    for (let i = 0; i < fellBack; i += 1) channel.postMessage("fell-back");
    channel.close();
  }
  // Throwing makes the browser retry the sync later with its own backoff.
  if (failed) throw new Error("capture sync failed");
}

self.addEventListener("sync", (event) => {
  if (event.tag === SYNC_TAG) event.waitUntil(syncWaitingTasks());
});
