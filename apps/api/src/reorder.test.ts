import type { Task } from "@week/shared";
import { beforeEach, describe, expect, it } from "vitest";
import { createTaskService, DEFAULT_USER_ID } from "./services/tasks";
import { MemoryTaskStore } from "./store/task-store.memory";
import { createTestApp } from "./test-helpers";

let store: MemoryTaskStore;
let request: Awaited<ReturnType<typeof createTestApp>>["request"];

beforeEach(async () => {
  store = new MemoryTaskStore();
  ({ request } = await createTestApp(createTaskService(store)));
});

const json = (method: string, body: unknown) => ({
  method,
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});
const create = async (title: string) =>
  (await (await request("/tasks", json("POST", { title }))).json()) as Task;
const three = async () => {
  const a = await create("a");
  const b = await create("b");
  const c = await create("c");
  return { a, b, c };
};
const place = (id: string, previousId: string | null, nextId: string | null) =>
  request(`/tasks/${id}/position`, json("PUT", { previousId, nextId }));
const titles = async () =>
  ((await (await request("/tasks")).json()) as { tasks: Task[] }).tasks.map((t) => t.title);

const NO_TASK = "0198f1a2-0000-7000-8000-000000000000";

describe("PUT /tasks/{id}/position", () => {
  it("moves a task between two others and the order persists", async () => {
    const { a, b, c } = await three();
    const res = await place(c.id, a.id, b.id);
    expect(res.status).toBe(200);
    expect(await titles()).toEqual(["a", "c", "b"]);
  });

  it("moves to the top and to the bottom", async () => {
    const { a, b, c } = await three();
    await place(c.id, null, a.id);
    expect(await titles()).toEqual(["c", "a", "b"]);
    await place(c.id, b.id, null);
    expect(await titles()).toEqual(["a", "b", "c"]);
  });

  it("rebalances when positions run out and keeps the order", async () => {
    const a = await create("a");
    const b = await create("b");
    const m = await create("m");
    // Squeeze m towards a again and again until the gap is gone.
    for (let i = 0; i < 60; i++) {
      expect((await place(m.id, a.id, b.id)).status).toBe(200);
      expect((await place(b.id, a.id, m.id)).status).toBe(200);
      expect((await place(b.id, m.id, null)).status).toBe(200);
    }
    expect(await titles()).toEqual(["a", "m", "b"]);
    const positions = (await store.list(DEFAULT_USER_ID)).map((t) => t.position);
    expect(new Set(positions).size).toBe(3);
  });

  it("answers 409 when a neighbour is gone", async () => {
    const a = await create("a");
    const b = await create("b");
    const res = await place(b.id, NO_TASK, a.id);
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: "reorder_conflict" });
    expect(await titles()).toEqual(["a", "b"]);
  });

  it("answers 409 when concurrent reorders left the neighbours out of order", async () => {
    const { a, b, c } = await three();
    // The client believes b is above a, but a is above b.
    const res = await place(c.id, b.id, a.id);
    expect(res.status).toBe(409);
    expect(await titles()).toEqual(["a", "b", "c"]);
  });

  it("keeps every task when two clients reorder at the same time", async () => {
    const { a, b, c } = await three();
    const results = await Promise.all([place(c.id, a.id, b.id), place(b.id, null, a.id)]);
    expect(results.map((r) => r.status)).toEqual([200, 200]);
    expect([...(await titles())].sort()).toEqual(["a", "b", "c"]);
  });

  it("answers 422 when a task is placed next to itself", async () => {
    const a = await create("a");
    const res = await place(a.id, a.id, null);
    expect(res.status).toBe(422);
    expect(await res.json()).toMatchObject({ error: "invalid_reorder" });
  });

  it("answers 404 for an unknown task", async () => {
    const res = await place(NO_TASK, null, null);
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ error: "task_not_found" });
  });

  it("answers 400 for bad ids or a missing field", async () => {
    const a = await create("a");
    expect((await place("nope", null, null)).status).toBe(400);
    expect((await place(a.id, "nope", null)).status).toBe(400);
    const missing = await request(`/tasks/${a.id}/position`, json("PUT", { previousId: null }));
    expect(missing.status).toBe(400);
  });

  it("answers 503 when the database is down", async () => {
    const a = await create("a");
    store.setAvailable(false);
    expect((await place(a.id, null, null)).status).toBe(503);
  });
});
