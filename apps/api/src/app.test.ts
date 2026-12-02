import { NOTES_MAX_LENGTH, type Task, TITLE_MAX_LENGTH } from "@week/shared";
import { beforeEach, describe, expect, it } from "vitest";
import { MAX_BODY_BYTES } from "./app";
import { createTaskService } from "./services/tasks";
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
    expect(await store.list()).toHaveLength(0);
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
      "DELETE /tokens/{id}",
      "GET /auth/callback",
      "GET /auth/login",
      "GET /auth/me",
      "GET /health",
      "GET /tasks",
      "GET /tokens",
      "POST /auth/logout",
      "POST /tasks",
      "POST /tokens",
    ]);
  });
});
