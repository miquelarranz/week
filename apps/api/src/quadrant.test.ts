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

const move = (id: string, body: unknown) => request(`/tasks/${id}/quadrant`, json("PUT", body));

describe("PUT /tasks/{id}/quadrant", () => {
  it("moves a task to each quadrant and persists it", async () => {
    const task = await create("Taxes");
    expect(task.quadrant).toBe("do");
    for (const quadrant of ["schedule", "delegate", "eliminate", "do"]) {
      const res = await move(task.id, { quadrant });
      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({ id: task.id, quadrant });
      const list = (await (await request("/tasks")).json()) as { tasks: Task[] };
      expect(list.tasks[0]?.quadrant).toBe(quadrant);
    }
  });

  it("rejects an invalid quadrant and leaves the task alone", async () => {
    const task = await create("x");
    for (const quadrant of ["urgent", "DO", "", 1, null]) {
      const res = await move(task.id, { quadrant });
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ error: "invalid_request" });
    }
    expect((await move(task.id, {})).status).toBe(400);
    expect((await store.list(DEFAULT_USER_ID))[0]?.quadrant).toBe("do");
  });

  it("answers 404 for an unknown task id", async () => {
    const res = await move("0198f1a2-0000-7000-8000-000000000000", { quadrant: "schedule" });
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ error: "task_not_found" });
  });

  it("answers 400 for an id that is not a UUID", async () => {
    expect((await move("nope", { quadrant: "schedule" })).status).toBe(400);
  });

  it("answers 503 when the database is down", async () => {
    const task = await create("x");
    store.setAvailable(false);
    expect((await move(task.id, { quadrant: "schedule" })).status).toBe(503);
  });
});
