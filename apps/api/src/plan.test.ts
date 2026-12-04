import type { Task } from "@week/shared";
import { beforeEach, describe, expect, it } from "vitest";
import { createTaskService, DEFAULT_USER_ID } from "./services/tasks";
import { MemoryTaskStore } from "./store/task-store.memory";
import { createTestApp } from "./test-helpers";

// Wednesday 2 Dec 2026, 11:00 in Madrid.
const NOW = new Date("2026-12-02T10:00:00Z");

let store: MemoryTaskStore;
let request: Awaited<ReturnType<typeof createTestApp>>["request"];

beforeEach(async () => {
  store = new MemoryTaskStore();
  ({ request } = await createTestApp(createTaskService(store, () => NOW)));
});

const json = (method: string, body: unknown) => ({
  method,
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

const create = async (title: string) =>
  (await (await request("/tasks", json("POST", { title }))).json()) as Task;

const plan = (id: string, body: unknown) => request(`/tasks/${id}/planned-date`, json("PUT", body));

describe("PUT /tasks/{id}/planned-date", () => {
  it("plans a task to Saturday and shows it in the list", async () => {
    const task = await create("Hike");
    const res = await plan(task.id, { plannedDate: "2026-12-05" });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ id: task.id, plannedDate: "2026-12-05" });
    const list = (await (await request("/tasks")).json()) as { tasks: Task[] };
    expect(list.tasks[0]?.plannedDate).toBe("2026-12-05");
  });

  it("allows today", async () => {
    const task = await create("Now");
    expect((await plan(task.id, { plannedDate: "2026-12-02" })).status).toBe(200);
  });

  it("uses the Madrid day for 'today', not UTC", async () => {
    // 23:30 UTC on 1 Dec is already 2 Dec in Madrid, so 1 Dec is the past.
    const late = new Date("2026-12-01T23:30:00Z");
    const t = await createTestApp(createTaskService(store, () => late));
    const task = (await (await t.request("/tasks", json("POST", { title: "x" }))).json()) as Task;
    const res = await t.request(
      `/tasks/${task.id}/planned-date`,
      json("PUT", { plannedDate: "2026-12-01" }),
    );
    expect(res.status).toBe(422);
  });

  it("clears the date with null", async () => {
    const task = await create("Back");
    await plan(task.id, { plannedDate: "2026-12-04" });
    const res = await plan(task.id, { plannedDate: null });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ plannedDate: null });
  });

  it("rejects an invalid date", async () => {
    const task = await create("x");
    for (const plannedDate of ["2026-02-30", "tomorrow", "2026-12-5", 20261205]) {
      const res = await plan(task.id, { plannedDate });
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ error: "invalid_request" });
    }
    expect((await plan(task.id, {})).status).toBe(400);
  });

  it("rejects a date in the past and leaves the task alone", async () => {
    const task = await create("x");
    const res = await plan(task.id, { plannedDate: "2026-12-01" });
    expect(res.status).toBe(422);
    expect(await res.json()).toMatchObject({ error: "planned_in_past" });
    expect((await store.list(DEFAULT_USER_ID))[0]?.plannedDate).toBeNull();
  });

  it("answers 404 for an unknown task id", async () => {
    const res = await plan("0198f1a2-0000-7000-8000-000000000000", { plannedDate: "2026-12-05" });
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ error: "task_not_found" });
  });

  it("answers 400 for an id that is not a UUID", async () => {
    expect((await plan("nope", { plannedDate: "2026-12-05" })).status).toBe(400);
  });

  it("answers 503 when the database is down", async () => {
    const task = await create("x");
    store.setAvailable(false);
    expect((await plan(task.id, { plannedDate: "2026-12-05" })).status).toBe(503);
  });
});
