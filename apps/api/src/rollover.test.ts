import type { Task } from "@week/shared";
import { describe, expect, it } from "vitest";
import { createTaskService, DEFAULT_USER_ID } from "./services/tasks";
import { MemoryTaskStore } from "./store/task-store.memory";
import { createTestApp } from "./test-helpers";

// Week of Mon 30 Nov 2026. Wed 2 Dec, 11:00 in Madrid.
const WEDNESDAY = new Date("2026-12-02T10:00:00Z");
// Mon 7 Dec 2026, 09:00 in Madrid: the first request of the next week.
const NEXT_MONDAY = new Date("2026-12-07T08:00:00Z");

const json = (method: string, body: unknown) => ({
  method,
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

async function setup(initialNow = WEDNESDAY) {
  let now = initialNow;
  const store = new MemoryTaskStore();
  const service = createTaskService(store, () => now);
  const { request } = await createTestApp(service);
  const create = async (title: string, plannedDate: string | null, status?: string) => {
    const task = (await (await request("/tasks", json("POST", { title }))).json()) as Task;
    if (plannedDate) await request(`/tasks/${task.id}/planned-date`, json("PUT", { plannedDate }));
    if (status) await request(`/tasks/${task.id}/status`, json("PATCH", { status }));
    return task;
  };
  const list = async () => ((await (await request("/tasks")).json()) as { tasks: Task[] }).tasks;
  const notice = async () =>
    ((await (await request("/rollover/notice")).json()) as { moved: number }).moved;
  return {
    store,
    request,
    create,
    list,
    notice,
    setNow: (date: Date) => {
      now = date;
    },
  };
}

describe("weekly rollover", () => {
  it("moves only past, not-done tasks to the backlog on the first request of a new week", async () => {
    const t = await setup();
    const open = await t.create("Open", "2026-12-02");
    const started = await t.create("Started", "2026-12-04", "in_progress");
    const done = await t.create("Done", "2026-12-03", "done");
    await t.list(); // runs the rollover for this week: nothing is past yet
    expect(await t.notice()).toBe(0);

    t.setNow(NEXT_MONDAY);
    const planned = await t.create("This week", "2026-12-08");
    const tasks = await t.list();
    const byId = (id: string) => tasks.find((x) => x.id === id);
    expect(byId(open.id)?.plannedDate).toBeNull();
    expect(byId(started.id)?.plannedDate).toBeNull();
    expect(byId(started.id)?.status).toBe("in_progress");
    expect(byId(done.id)?.plannedDate).toBe("2026-12-03");
    expect(byId(planned.id)?.plannedDate).toBe("2026-12-08");
    expect(await t.notice()).toBe(2);
  });

  it("keeps tasks planned earlier in the current week", async () => {
    const t = await setup(new Date("2026-12-04T10:00:00Z"));
    const monday = await t.create("Mon", null);
    // Planned before 'today' is refused by the API, so go through the store.
    await t.store.setPlannedDate(DEFAULT_USER_ID, monday.id, "2026-11-30");
    const [task] = await t.list();
    expect(task?.plannedDate).toBe("2026-11-30");
  });

  it("is idempotent: a second run moves nothing and the notice does not grow", async () => {
    const t = await setup();
    await t.create("Old", "2026-12-02");
    t.setNow(NEXT_MONDAY);
    await t.list();
    expect(await t.notice()).toBe(1);
    await t.list();
    await t.list();
    expect(await t.store.rollover(DEFAULT_USER_ID, "2026-12-07")).toBeNull();
    expect(await t.notice()).toBe(1);
  });

  it("does not undo a task the user plans after the rollover", async () => {
    const t = await setup();
    await t.create("Old", "2026-12-02");
    t.setNow(NEXT_MONDAY);
    const [task] = await t.list();
    await t.request(`/tasks/${task?.id}/planned-date`, json("PUT", { plannedDate: "2026-12-09" }));
    expect((await t.list())[0]?.plannedDate).toBe("2026-12-09");
  });

  it("counts once when several first requests arrive at the same time", async () => {
    const t = await setup();
    await t.create("A", "2026-12-02");
    await t.create("B", "2026-12-03");
    t.setNow(NEXT_MONDAY);
    const results = await Promise.all([t.list(), t.list(), t.list()]);
    for (const tasks of results) expect(tasks.every((x) => x.plannedDate === null)).toBe(true);
    expect(await t.notice()).toBe(2);
  });

  it("a failed rollover answers 503, leaves the tasks alone and is retried next request", async () => {
    const t = await setup();
    await t.create("Old", "2026-12-02");
    t.setNow(NEXT_MONDAY);
    t.store.setAvailable(false);
    expect((await t.request("/tasks")).status).toBe(503);
    t.store.setAvailable(true);
    expect((await t.list())[0]?.plannedDate).toBeNull();
    expect(await t.notice()).toBe(1);
  });

  it("rolls over on a task write too, not only on the list", async () => {
    const t = await setup();
    const old = await t.create("Old", "2026-12-02");
    t.setNow(NEXT_MONDAY);
    await t.request(`/tasks/${old.id}`, json("PATCH", { title: "Renamed" }));
    expect(await t.notice()).toBe(1);
  });

  describe("at a daylight saving change", () => {
    it("starts the week at Madrid midnight when summer time begins (Sun 28 Mar 2027)", async () => {
      const t = await setup(new Date("2027-03-28T10:00:00Z"));
      const task = await t.create("Sunday", "2027-03-28");
      // 23:30 Madrid on Sunday (21:30Z) is still the same week.
      t.setNow(new Date("2027-03-28T21:30:00Z"));
      expect((await t.list())[0]?.plannedDate).toBe("2027-03-28");
      // 00:30 Madrid on Monday (22:30Z, still Sunday in UTC) is the new week.
      t.setNow(new Date("2027-03-28T22:30:00Z"));
      const [moved] = await t.list();
      expect(moved?.id).toBe(task.id);
      expect(moved?.plannedDate).toBeNull();
      expect(await t.notice()).toBe(1);
    });

    it("starts the week at Madrid midnight when summer time ends (Sun 25 Oct 2026)", async () => {
      const t = await setup(new Date("2026-10-25T10:00:00Z"));
      await t.create("Sunday", "2026-10-25");
      t.setNow(new Date("2026-10-25T22:30:00Z")); // 23:30 Madrid, still Sunday
      expect((await t.list())[0]?.plannedDate).toBe("2026-10-25");
      t.setNow(new Date("2026-10-25T23:30:00Z")); // 00:30 Madrid on Monday
      expect((await t.list())[0]?.plannedDate).toBeNull();
    });
  });
});

describe("rollover notice", () => {
  it("shows once: dismissing clears it", async () => {
    const t = await setup();
    await t.create("Old", "2026-12-02");
    t.setNow(NEXT_MONDAY);
    await t.list();
    expect(await t.notice()).toBe(1);

    expect((await t.request("/rollover/notice", { method: "DELETE" })).status).toBe(204);
    expect(await t.notice()).toBe(0);
    await t.list();
    expect(await t.notice()).toBe(0);
  });

  it("is 0 when nothing ever moved", async () => {
    const t = await setup();
    expect(await t.notice()).toBe(0);
  });

  it("requires authentication", async () => {
    const { app } = await createTestApp(createTaskService(new MemoryTaskStore()));
    expect((await app.request("/rollover/notice")).status).toBe(401);
    expect((await app.request("/rollover/notice", { method: "DELETE" })).status).toBe(401);
  });
});
