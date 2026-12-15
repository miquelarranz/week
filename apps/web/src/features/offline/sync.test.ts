import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/api/client";
import { createIndexedDbStore, createMemoryStore, type QueueStore } from "./queue-store";
import { backoffMs, newEntry, retryEntry, syncQueue } from "./sync";

const NOW = 1_000_000;
const shared = createMemoryStore();

describe.each([
  ["memory", () => shared],
  ["indexeddb", () => createIndexedDbStore()],
])("queue store (%s)", (_name, make) => {
  let store: QueueStore;
  beforeEach(async () => {
    store = make();
    await store.clear("a");
    await store.clear("b");
  });

  it("keeps entries per user, in order, and clears one user only", async () => {
    const first = newEntry("a", "one", NOW);
    const second = newEntry("a", "two", NOW + 1);
    await store.put(second);
    await store.put(first);
    await store.put(newEntry("b", "other", NOW));
    expect((await store.list("a")).map((e) => e.title)).toEqual(["one", "two"]);
    await store.clear("a");
    expect(await store.list("a")).toEqual([]);
    expect(await store.list("b")).toHaveLength(1);
  });

  it("survives a new store instance (a reload)", async () => {
    await store.put(newEntry("a", "kept", NOW));
    expect((await make().list("a")).map((e) => e.title)).toEqual(["kept"]);
  });
});

describe("backoffMs", () => {
  it("doubles and caps", () => {
    expect(backoffMs(1)).toBe(2_000);
    expect(backoffMs(2)).toBe(4_000);
    expect(backoffMs(30)).toBe(300_000);
  });
});

describe("syncQueue", () => {
  let store: QueueStore;
  beforeEach(() => {
    store = createMemoryStore();
  });
  const run = (createTask: ReturnType<typeof vi.fn>, now = NOW + 10) =>
    syncQueue({ store, api: { createTask } as never, userKey: "a", now });

  it("sends the planned day with the task, and keeps it when the space is gone", async () => {
    await store.put(newEntry("a", "dated", NOW, "space-1", "2026-12-18"));
    const createTask = vi
      .fn()
      .mockRejectedValueOnce(new ApiError(404, "space not found"))
      .mockResolvedValue({});
    await run(createTask);
    const [first, second] = createTask.mock.calls;
    expect(first?.[0]).toEqual({ title: "dated", spaceId: "space-1", plannedDate: "2026-12-18" });
    expect(second?.[0]).toEqual({ title: "dated", plannedDate: "2026-12-18" });
    expect(second?.[1]).toEqual(first?.[1]);
  });

  it("sends each entry once with its key, then removes it", async () => {
    const one = newEntry("a", "one", NOW);
    const two = newEntry("a", "two", NOW + 1);
    await store.put(one);
    await store.put(two);
    const createTask = vi.fn().mockResolvedValue({});
    expect(await run(createTask)).toEqual({ sent: 2, stoppedBy: null, fellBack: 0 });
    expect(createTask).toHaveBeenNthCalledWith(1, { title: "one" }, { idempotencyKey: one.key });
    expect(createTask).toHaveBeenNthCalledWith(2, { title: "two" }, { idempotencyKey: two.key });
    expect(await store.list("a")).toEqual([]);
  });

  it("sends the space chosen at capture time", async () => {
    const space = "01900000-0000-7000-8000-0000000000e2";
    const entry = newEntry("a", "in work", NOW, space);
    await store.put(entry);
    const createTask = vi.fn().mockResolvedValue({});
    await run(createTask);
    expect(createTask).toHaveBeenCalledWith(
      { title: "in work", spaceId: space },
      { idempotencyKey: entry.key },
    );
  });

  it("never touches another user's entries", async () => {
    await store.put(newEntry("b", "theirs", NOW));
    const createTask = vi.fn();
    await run(createTask);
    expect(createTask).not.toHaveBeenCalled();
    expect(await store.list("b")).toHaveLength(1);
  });

  it("keeps the entry and backs off when the server is down, and stops", async () => {
    await store.put(newEntry("a", "one", NOW));
    await store.put(newEntry("a", "two", NOW + 1));
    const createTask = vi.fn().mockRejectedValue(new ApiError(503, "down"));
    expect(await run(createTask)).toEqual({ sent: 0, stoppedBy: "unreachable", fellBack: 0 });
    expect(createTask).toHaveBeenCalledTimes(1);
    const [first] = await store.list("a");
    expect(first).toMatchObject({ state: "waiting", attempts: 1, nextAttemptAt: NOW + 2_010 });
    // Not due yet: the next run leaves it alone. Later it goes through.
    createTask.mockClear();
    await run(createTask, NOW + 1_000);
    expect(createTask).not.toHaveBeenCalled();
    createTask.mockResolvedValue({});
    expect((await run(createTask, NOW + 3_000)).sent).toBe(2);
  });

  it("treats a lost connection like a down server", async () => {
    await store.put(newEntry("a", "one", NOW));
    const createTask = vi.fn().mockRejectedValue(new ApiError(0, "could not reach the server"));
    expect((await run(createTask)).stoppedBy).toBe("unreachable");
    expect((await store.list("a"))[0]?.state).toBe("waiting");
  });

  it("keeps a rejected task with its error and goes on with the rest", async () => {
    await store.put(newEntry("a", "bad", NOW));
    await store.put(newEntry("a", "good", NOW + 1));
    const createTask = vi
      .fn()
      .mockRejectedValueOnce(new ApiError(422, "Idempotency-Key reused"))
      .mockResolvedValue({});
    expect(await run(createTask)).toEqual({ sent: 1, stoppedBy: null, fellBack: 0 });
    expect(await store.list("a")).toMatchObject([
      { title: "bad", state: "rejected", error: "Idempotency-Key reused" },
    ]);
  });

  it("stops on 401, keeps the entry as rejected, and Retry makes it wait again", async () => {
    await store.put(newEntry("a", "one", NOW));
    await store.put(newEntry("a", "two", NOW + 1));
    const createTask = vi.fn().mockRejectedValue(new ApiError(401, "unauthorized"));
    expect((await run(createTask)).stoppedBy).toBe("signed-out");
    expect(createTask).toHaveBeenCalledTimes(1);
    const [first, second] = await store.list("a");
    expect(first).toMatchObject({ state: "rejected" });
    expect(first?.error).toMatch(/signed out/i);
    expect(second?.state).toBe("waiting");

    if (first) await retryEntry(store, first, NOW + 5);
    createTask.mockReset().mockResolvedValue({});
    expect((await run(createTask, NOW + 5)).sent).toBe(2);
    expect(await store.list("a")).toEqual([]);
  });

  it("sends the same key again after a lost response, so the server can dedupe", async () => {
    const entry = newEntry("a", "one", NOW);
    await store.put(entry);
    const createTask = vi.fn().mockRejectedValueOnce(new ApiError(0, "lost")).mockResolvedValue({});
    await run(createTask);
    await run(createTask, NOW + 3_000);
    const keys = createTask.mock.calls.map((c) => c[1].idempotencyKey);
    expect(keys).toEqual([entry.key, entry.key]);
  });
  describe("spaces", () => {
    const SPACE = "01900000-0000-7000-8000-0000000000a1";

    it("sends the space of an entry, and nothing for an old entry without one", async () => {
      const withSpace = newEntry("a", "in X", NOW, SPACE);
      const old = newEntry("a", "legacy", NOW + 1);
      expect(old).not.toHaveProperty("spaceId");
      await store.put(withSpace);
      await store.put(old);
      const createTask = vi.fn().mockResolvedValue({});
      await run(createTask);
      expect(createTask).toHaveBeenNthCalledWith(
        1,
        { title: "in X", spaceId: SPACE },
        { idempotencyKey: withSpace.key },
      );
      expect(createTask).toHaveBeenNthCalledWith(
        2,
        { title: "legacy" },
        { idempotencyKey: old.key },
      );
    });

    it("round trips the spaceId through the store, and an entry saved without one", async () => {
      const withSpace = newEntry("a", "in X", NOW, SPACE);
      const old = newEntry("a", "legacy", NOW + 1);
      await store.put(withSpace);
      await store.put(old);
      const [first, second] = await store.list("a");
      expect(first?.spaceId).toBe(SPACE);
      expect(second?.spaceId).toBeUndefined();
    });

    it("falls back to the default space when the space is gone, with the same key", async () => {
      const entry = newEntry("a", "in X", NOW, SPACE);
      await store.put(entry);
      const createTask = vi
        .fn()
        .mockRejectedValueOnce(new ApiError(404, "space not found"))
        .mockResolvedValue({});
      expect(await run(createTask)).toEqual({ sent: 1, stoppedBy: null, fellBack: 1 });
      expect(createTask).toHaveBeenNthCalledWith(
        2,
        { title: "in X" },
        { idempotencyKey: entry.key },
      );
      expect(await store.list("a")).toEqual([]);
    });

    it("retries the same space with the same key after a lost response", async () => {
      const entry = newEntry("a", "in X", NOW, SPACE);
      await store.put(entry);
      const createTask = vi
        .fn()
        .mockRejectedValueOnce(new ApiError(0, "lost"))
        .mockResolvedValue({});
      await run(createTask);
      await run(createTask, NOW + 3_000);
      expect(createTask.mock.calls.map((c) => [c[0].spaceId, c[1].idempotencyKey])).toEqual([
        [SPACE, entry.key],
        [SPACE, entry.key],
      ]);
    });

    it("does not treat a 404 of an entry without a space as a fallback", async () => {
      await store.put(newEntry("a", "legacy", NOW));
      const createTask = vi.fn().mockRejectedValue(new ApiError(404, "nope"));
      expect((await run(createTask)).fellBack).toBe(0);
      expect((await store.list("a"))[0]?.state).toBe("rejected");
    });
  });
});
