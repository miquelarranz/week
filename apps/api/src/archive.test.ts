import type { Task } from "@week/shared";
import { describe, expect, it } from "vitest";
import { createTaskService, DEFAULT_USER_ID } from "./services/tasks";
import { MemoryTaskStore } from "./store/task-store.memory";
import { createTestApp } from "./test-helpers";

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date("2026-12-20T10:00:00Z");
const MISSING_ID = "01900000-0000-7000-8000-00000000dead";

const json = (method: string, body: unknown) => ({
  method,
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

async function setup(archiveAfterDays?: number) {
  let now = NOW;
  const store = new MemoryTaskStore();
  const service = createTaskService(store, () => now, { archiveAfterDays });
  const { request } = await createTestApp(service);
  /** A task done `daysAgo` days before NOW (or not done when `daysAgo` is null). */
  // Built through the store: a request would run the day's archive before the task is backdated.
  let counter = 0;
  const create = async (title: string, daysAgo: number | null) => {
    const id = `01900000-0000-7000-8000-${String(++counter).padStart(12, "0")}`;
    const task = await store.create(DEFAULT_USER_ID, {
      id,
      title,
      notes: "",
      quadrant: "do",
      plannedDate: null,
      status: "todo",
    });
    if (daysAgo !== null) {
      await store.updateStatus(DEFAULT_USER_ID, id, "done");
      store.setCompletedAt(id, new Date(NOW.getTime() - daysAgo * DAY));
    }
    return task;
  };
  const list = async () => ((await (await request("/tasks")).json()) as { tasks: Task[] }).tasks;
  const archived = async () =>
    ((await (await request("/tasks/archived")).json()) as { tasks: Task[] }).tasks;
  return {
    store,
    request,
    create,
    list,
    archived,
    setNow: (d: Date) => {
      now = d;
    },
  };
}

describe("automatic archive", () => {
  it("archives done tasks older than 14 days on the first request and keeps the rest", async () => {
    const t = await setup();
    // The service archives on the first request, so build the state through the store directly.
    const old = await t.create("old done", 15);
    const recent = await t.create("recent done", 13);
    const open = await t.create("open", null);

    expect((await t.list()).map((x) => x.id).sort()).toEqual([recent.id, open.id].sort());
    expect((await t.archived()).map((x) => x.id)).toEqual([old.id]);
    expect((await t.archived())[0]?.archivedAt).not.toBeNull();
  });

  it("a second run changes nothing", async () => {
    const t = await setup();
    await t.create("old", 20);
    await t.list();
    const first = await t.archived();
    t.setNow(new Date(NOW.getTime() + 3 * DAY));
    await t.list();
    expect(await t.archived()).toEqual(first);
    expect(await t.store.archiveDoneBefore(DEFAULT_USER_ID, NOW)).toBe(0);
  });

  it("the threshold is configurable", async () => {
    const t = await setup(3);
    const old = await t.create("four days", 4);
    const recent = await t.create("two days", 2);
    expect((await t.list()).map((x) => x.id)).toEqual([recent.id]);
    expect((await t.archived()).map((x) => x.id)).toEqual([old.id]);
  });

  it("archives a task once it crosses the threshold, on the first request of a later day", async () => {
    const t = await setup();
    const task = await t.create("almost", 13);
    expect(await t.list()).toHaveLength(1);
    t.setNow(new Date(NOW.getTime() + 2 * DAY));
    expect(await t.list()).toHaveLength(0);
    expect((await t.archived())[0]?.id).toBe(task.id);
  });

  it("archived tasks cannot be edited or moved until restored (404)", async () => {
    const t = await setup();
    const old = await t.create("old", 30);
    await t.list();
    expect((await t.request(`/tasks/${old.id}`, json("PATCH", { title: "x" }))).status).toBe(404);
    expect(
      (await t.request(`/tasks/${old.id}/status`, json("PATCH", { status: "todo" }))).status,
    ).toBe(404);
    expect(
      (await t.request(`/tasks/${old.id}/quadrant`, json("PUT", { quadrant: "do" }))).status,
    ).toBe(404);
  });

  it("a failure is not remembered: the next request retries", async () => {
    const t = await setup();
    await t.create("old", 30);
    t.store.setAvailable(false);
    expect((await t.request("/tasks")).status).toBe(503);
    t.store.setAvailable(true);
    expect(await t.list()).toHaveLength(0);
    expect(await t.archived()).toHaveLength(1);
  });
});

describe("archive by hand and restore", () => {
  it("archives a done task, which then leaves the list", async () => {
    const t = await setup();
    const done = await t.create("done today", 0);
    const res = await t.request(`/tasks/${done.id}/archive`, { method: "POST" });
    expect(res.status).toBe(200);
    expect(((await res.json()) as Task).archivedAt).not.toBeNull();
    expect(await t.list()).toEqual([]);
    expect((await t.archived()).map((x) => x.id)).toEqual([done.id]);
  });

  it("archiving twice is a no-op", async () => {
    const t = await setup();
    const done = await t.create("d", 0);
    await t.request(`/tasks/${done.id}/archive`, { method: "POST" });
    const first = await t.archived();
    expect((await t.request(`/tasks/${done.id}/archive`, { method: "POST" })).status).toBe(200);
    expect(await t.archived()).toEqual(first);
  });

  it("refuses to archive a task that is not done (409 task_not_done)", async () => {
    const t = await setup();
    const open = await t.create("open", null);
    const res = await t.request(`/tasks/${open.id}/archive`, { method: "POST" });
    expect(res.status).toBe(409);
    expect(((await res.json()) as { error: string }).error).toBe("task_not_done");
    expect(await t.archived()).toEqual([]);
  });

  it("restores a task as done and it shows in the list again", async () => {
    const t = await setup();
    const old = await t.create("old", 30);
    await t.list();
    const res = await t.request(`/tasks/${old.id}/restore`, { method: "POST" });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ id: old.id, status: "done", archivedAt: null });
    expect((await t.list()).map((x) => x.id)).toEqual([old.id]);
    expect(await t.archived()).toEqual([]);
  });

  it("a restored task is not archived again by the next run (its done clock restarts)", async () => {
    const t = await setup();
    const old = await t.create("old", 30);
    await t.list();
    await t.request(`/tasks/${old.id}/restore`, { method: "POST" });
    t.store.setCompletedAt(old.id, NOW); // the memory store stamps real time; pin it to the test clock
    t.setNow(new Date(NOW.getTime() + 2 * DAY));
    expect((await t.list()).map((x) => x.id)).toEqual([old.id]);
  });

  it("restoring a task that is not archived is 409 task_not_archived", async () => {
    const t = await setup();
    const live = await t.create("live", 0);
    const res = await t.request(`/tasks/${live.id}/restore`, { method: "POST" });
    expect(res.status).toBe(409);
    expect(((await res.json()) as { error: string }).error).toBe("task_not_archived");
  });

  it("unknown ids are 404 task_not_found and bad ids 400", async () => {
    const t = await setup();
    for (const action of ["archive", "restore"]) {
      const res = await t.request(`/tasks/${MISSING_ID}/${action}`, { method: "POST" });
      expect(res.status).toBe(404);
      expect(((await res.json()) as { error: string }).error).toBe("task_not_found");
      expect((await t.request(`/tasks/nope/${action}`, { method: "POST" })).status).toBe(400);
    }
  });

  it("answers 503 when the database is down", async () => {
    const t = await setup();
    const done = await t.create("d", 0);
    t.store.setAvailable(false);
    expect((await t.request(`/tasks/${done.id}/archive`, { method: "POST" })).status).toBe(503);
  });

  it("an archived task can still be deleted", async () => {
    const t = await setup();
    const old = await t.create("old", 30);
    await t.list();
    expect((await t.request(`/tasks/${old.id}`, { method: "DELETE" })).status).toBe(204);
    expect(await t.archived()).toEqual([]);
  });
});
