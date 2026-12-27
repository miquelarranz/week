import { NOTES_MAX_LENGTH, type Task, TITLE_MAX_LENGTH } from "@week/shared";
import { beforeEach, describe, expect, it } from "vitest";
import { MAX_BODY_BYTES } from "./app";
import { createTaskService, DEFAULT_USER_ID } from "./services/tasks";
import { MemoryTaskStore } from "./store/task-store.memory";
import { createTestApp } from "./test-helpers";

let store: MemoryTaskStore;
let app: Awaited<ReturnType<typeof createTestApp>>["app"];
let request: Awaited<ReturnType<typeof createTestApp>>["request"];

beforeEach(async () => {
  store = new MemoryTaskStore();
  ({ app, request } = await createTestApp(createTaskService(store)));
});

const post = (body: unknown) =>
  request("/tasks", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

describe("POST /tasks and GET /tasks", () => {
  it("creates a task with the defaults and lists it", async () => {
    const res = await post({ title: "Buy milk", notes: "**2 litres**" });
    expect(res.status).toBe(201);
    const task = (await res.json()) as Task;
    expect(task).toMatchObject({
      title: "Buy milk",
      notes: "**2 litres**",
      quadrant: "do",
      plannedDate: null,
      status: "todo",
    });
    expect(task.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[0-9a-f]{4}-[0-9a-f]{12}$/);

    const list = (await (await request("/tasks")).json()) as { tasks: Task[] };
    expect(list.tasks).toEqual([task]);
  });

  it("lists tasks in creation order", async () => {
    await post({ title: "first" });
    await post({ title: "second" });
    const list = (await (await request("/tasks")).json()) as { tasks: Task[] };
    expect(list.tasks.map((t) => t.title)).toEqual(["first", "second"]);
  });

  it("rejects an empty title", async () => {
    for (const title of ["", "   "]) {
      const res = await post({ title });
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ error: "invalid_request" });
    }
    expect(await store.list(DEFAULT_USER_ID)).toHaveLength(0);
  });

  it("rejects a missing title and malformed JSON", async () => {
    expect((await post({})).status).toBe(400);
    expect((await post("{not json")).status).toBe(400);
  });

  it("rejects an oversized title or notes", async () => {
    expect((await post({ title: "a".repeat(TITLE_MAX_LENGTH + 1) })).status).toBe(400);
    expect((await post({ title: "x", notes: "a".repeat(NOTES_MAX_LENGTH + 1) })).status).toBe(400);
  });

  it("rejects a body over the byte limit with 413", async () => {
    const res = await post({ title: "x", notes: "a".repeat(MAX_BODY_BYTES) });
    expect(res.status).toBe(413);
    expect(await res.json()).toMatchObject({ error: "payload_too_large" });
  });

  it("answers 503 when the database is down", async () => {
    store.setAvailable(false);
    const created = await post({ title: "x" });
    expect(created.status).toBe(503);
    expect(await created.json()).toMatchObject({ error: "database_unavailable" });
    expect((await request("/tasks")).status).toBe(503);
  });
});

describe("PATCH /tasks/{id}/status", () => {
  const patch = (id: string, body: unknown) =>
    request(`/tasks/${id}/status`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  const create = async () => (await (await post({ title: "t" })).json()) as Task;

  it("completes, starts and reopens a task, and the list reflects it", async () => {
    const task = await create();
    for (const status of ["done", "in_progress", "todo"] as const) {
      const res = await patch(task.id, { status });
      expect(res.status).toBe(200);
      const updated = (await res.json()) as Task;
      expect(updated.status).toBe(status);
      const list = (await (await request("/tasks")).json()) as { tasks: Task[] };
      expect(list.tasks[0]?.status).toBe(status);
    }
  });

  it("bumps updatedAt", async () => {
    const task = await create();
    await new Promise((r) => setTimeout(r, 5));
    const updated = (await (await patch(task.id, { status: "done" })).json()) as Task;
    expect(updated.updatedAt > task.updatedAt).toBe(true);
    expect(updated.createdAt).toBe(task.createdAt);
  });

  it("answers 404 for an unknown id", async () => {
    const res = await patch("0192f0a0-0000-7000-8000-000000000000", { status: "done" });
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ error: "not_found" });
  });

  it("answers 400 for a malformed id or an invalid status", async () => {
    const task = await create();
    expect((await patch("not-a-uuid", { status: "done" })).status).toBe(400);
    for (const body of [{ status: "finished" }, {}, { status: "done", expectedStatus: "x" }]) {
      const res = await patch(task.id, body);
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ error: "invalid_request" });
    }
    expect((await store.list(DEFAULT_USER_ID))[0]?.status).toBe("todo");
  });

  it("answers 409 when expectedStatus is stale and leaves the task unchanged", async () => {
    const task = await create();
    expect((await patch(task.id, { status: "done", expectedStatus: "todo" })).status).toBe(200);
    // A second client still thinks the task is "todo".
    const res = await patch(task.id, { status: "in_progress", expectedStatus: "todo" });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: "conflict" });
    expect((await store.list(DEFAULT_USER_ID))[0]?.status).toBe("done");
  });

  it("answers 503 when the database is down", async () => {
    const task = await create();
    store.setAvailable(false);
    expect((await patch(task.id, { status: "done" })).status).toBe(503);
  });
});

describe("GET /status", () => {
  it("returns a small status body", async () => {
    const res = await request("/status");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ name: "Week API", health: "/health" });
  });

  it("keeps the 404 shape for unknown paths", async () => {
    const res = await request("/nope");
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "not_found", message: "route not found" });
  });
});

describe("GET /health", () => {
  it("reports ok when the database answers", async () => {
    const res = await request("/health");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "ok", database: true });
  });

  it("reports degraded with 503 when the database is down", async () => {
    store.setAvailable(false);
    const res = await request("/health");
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ status: "degraded", database: false });
  });
});

describe("OpenAPI document", () => {
  it("documents exactly the real routes", async () => {
    const doc = (await (await request("/openapi.json")).json()) as {
      paths: Record<string, Record<string, unknown>>;
    };
    const documented = Object.entries(doc.paths)
      .flatMap(([path, methods]) => Object.keys(methods).map((m) => `${m.toUpperCase()} ${path}`))
      .sort();
    const real = [
      ...new Set(
        app.routes
          .filter((r) => r.method !== "ALL" && r.path !== "/openapi.json")
          .map((r) => `${r.method} ${r.path.replace(/:(\w+)/g, "{$1}")}`),
      ),
    ].sort();
    expect(documented).toEqual(real);
    expect(documented).toEqual([
      "DELETE /oauth/grants/{id}",
      "DELETE /rollover/notice",
      "DELETE /spaces/{id}",
      "DELETE /tasks/{id}",
      "DELETE /tokens/{id}",
      "GET /auth/callback",
      "GET /auth/login",
      "GET /auth/me",
      "GET /health",
      "GET /me",
      "GET /metrics",
      "GET /oauth/grants",
      "GET /rollover/notice",
      "GET /spaces",
      "GET /status",
      "GET /tasks",
      "GET /tasks/archived",
      "GET /tokens",
      "PATCH /me",
      "PATCH /spaces/{id}",
      "PATCH /tasks/{id}",
      "PATCH /tasks/{id}/status",
      "POST /auth/logout",
      "POST /spaces",
      "POST /tasks",
      "POST /tasks/{id}/archive",
      "POST /tasks/{id}/restore",
      "POST /tokens",
      "PUT /tasks/{id}/planned-date",
      "PUT /tasks/{id}/position",
      "PUT /tasks/{id}/quadrant",
      "PUT /tasks/{id}/space",
    ]);
  });
});

describe("PATCH /tasks/{id}", () => {
  const patch = (id: string, body: unknown) =>
    request(`/tasks/${id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: typeof body === "string" ? body : JSON.stringify(body),
    });
  const create = async () => (await (await post({ title: "old", notes: "n" })).json()) as Task;

  it("edits the title and notes and keeps the rest", async () => {
    const task = await create();
    const res = await patch(task.id, { title: " new ", notes: "# hi" });
    expect(res.status).toBe(200);
    const updated = (await res.json()) as Task;
    expect(updated).toMatchObject({ id: task.id, title: "new", notes: "# hi", quadrant: "do" });
    const list = (await (await request("/tasks")).json()) as { tasks: Task[] };
    expect(list.tasks).toEqual([updated]);
  });

  it("edits one field at a time and can clear the notes", async () => {
    const task = await create();
    expect(((await (await patch(task.id, { notes: "" })).json()) as Task).notes).toBe("");
    expect(((await (await patch(task.id, { title: "t" })).json()) as Task).title).toBe("t");
  });

  it("stores an unsafe HTML payload as plain text without touching it", async () => {
    const task = await create();
    const notes = '<script>alert(1)</script><img src=x onerror="alert(1)">';
    expect(((await (await patch(task.id, { notes })).json()) as Task).notes).toBe(notes);
  });

  it("rejects an empty title, an empty edit, and oversized fields", async () => {
    const task = await create();
    expect((await patch(task.id, { title: "   " })).status).toBe(400);
    expect((await patch(task.id, {})).status).toBe(400);
    expect((await patch(task.id, { title: "a".repeat(TITLE_MAX_LENGTH + 1) })).status).toBe(400);
    expect((await patch(task.id, { notes: "a".repeat(NOTES_MAX_LENGTH + 1) })).status).toBe(400);
    expect((await patch(task.id, "{not json")).status).toBe(400);
    const list = (await (await request("/tasks")).json()) as { tasks: Task[] };
    expect(list.tasks[0]?.title).toBe("old");
  });

  it("rejects a body over the byte limit with 413", async () => {
    const task = await create();
    expect((await patch(task.id, { notes: "a".repeat(MAX_BODY_BYTES) })).status).toBe(413);
  });

  it("answers 404 for an unknown task and 400 for a bad id", async () => {
    const res = await patch("01900000-0000-7000-8000-00000000000a", { title: "x" });
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ error: "not_found" });
    expect((await patch("nope", { title: "x" })).status).toBe(400);
  });

  it("answers 503 when the database is down", async () => {
    const task = await create();
    store.setAvailable(false);
    expect((await patch(task.id, { title: "x" })).status).toBe(503);
  });

  it("requires authentication", async () => {
    expect((await app.request("/tasks/x", { method: "PATCH" })).status).toBe(401);
  });
});

describe("DELETE /tasks/{id}", () => {
  const del = (id: string) => request(`/tasks/${id}`, { method: "DELETE" });
  const create = async (title: string) => (await (await post({ title })).json()) as Task;

  it("deletes the task, which then disappears from the list", async () => {
    const keep = await create("keep");
    const gone = await create("gone");
    const res = await del(gone.id);
    expect(res.status).toBe(204);
    expect(await res.text()).toBe("");
    const list = (await (await request("/tasks")).json()) as { tasks: Task[] };
    expect(list.tasks).toEqual([keep]);
  });

  it("answers 404 when deleting twice or for an unknown task, and 400 for a bad id", async () => {
    const task = await create("once");
    expect((await del(task.id)).status).toBe(204);
    const again = await del(task.id);
    expect(again.status).toBe(404);
    expect(await again.json()).toMatchObject({ error: "not_found" });
    expect((await del("01900000-0000-7000-8000-00000000000a")).status).toBe(404);
    expect((await del("nope")).status).toBe(400);
  });

  it("answers 503 when the database is down", async () => {
    const task = await create("x");
    store.setAvailable(false);
    expect((await del(task.id)).status).toBe(503);
  });

  it("requires authentication", async () => {
    expect((await app.request("/tasks/x", { method: "DELETE" })).status).toBe(401);
  });
});
