import type { Task } from "@week/shared";
import { describe, expect, it } from "vitest";
import { createTaskService, DEFAULT_USER_ID, IDEMPOTENCY_RETENTION_DAYS } from "./services/tasks";
import { MemoryTaskStore } from "./store/task-store.memory";
import { createTestApp } from "./test-helpers";

const DAY = 24 * 60 * 60 * 1000;
const KEY = "0190a000-0000-7000-8000-000000000001";
const KEY_2 = "0190a000-0000-7000-8000-000000000002";

function post(body: unknown, key?: string) {
  return {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(key === undefined ? {} : { "idempotency-key": key }),
    },
    body: JSON.stringify(body),
  };
}

async function setup() {
  let now = new Date("2026-12-20T10:00:00Z");
  const store = new MemoryTaskStore();
  const { request, app, auth } = await createTestApp(createTaskService(store, () => now));
  return {
    store,
    request,
    app,
    auth,
    advance: (days: number) => {
      now = new Date(now.getTime() + days * DAY);
    },
  };
}

describe("POST /tasks with an Idempotency-Key", () => {
  it("creates the task once and returns the same task on a repeat", async () => {
    const { request, store } = await setup();
    const first = await request("/tasks", post({ title: "Buy milk" }, KEY));
    expect(first.status).toBe(201);
    const task = (await first.json()) as Task;

    const again = await request("/tasks", post({ title: "Buy milk" }, KEY));
    expect(again.status).toBe(200);
    expect(await again.json()).toEqual(task);
    expect(await store.list(DEFAULT_USER_ID)).toHaveLength(1);
  });

  it("treats a missing notes field and notes: '' as the same body", async () => {
    const { request, store } = await setup();
    await request("/tasks", post({ title: "x" }, KEY));
    const again = await request("/tasks", post({ title: "x", notes: "" }, KEY));
    expect(again.status).toBe(200);
    expect(await store.list(DEFAULT_USER_ID)).toHaveLength(1);
  });

  it("creates one task for simultaneous requests with the same key", async () => {
    const { request, store } = await setup();
    const responses = await Promise.all(
      Array.from({ length: 5 }, () => request("/tasks", post({ title: "race" }, KEY))),
    );
    const tasks = (await Promise.all(responses.map((r) => r.json()))) as Task[];
    expect(new Set(tasks.map((t) => t.id)).size).toBe(1);
    expect(responses.filter((r) => r.status === 201)).toHaveLength(1);
    expect(await store.list(DEFAULT_USER_ID)).toHaveLength(1);
  });

  it("answers 422 when the key is reused with a different body, and creates nothing", async () => {
    const { request, store } = await setup();
    await request("/tasks", post({ title: "one" }, KEY));
    const res = await request("/tasks", post({ title: "two" }, KEY));
    expect(res.status).toBe(422);
    expect(await res.json()).toMatchObject({ error: "idempotency_key_reused" });
    const notes = await request("/tasks", post({ title: "one", notes: "n" }, KEY));
    expect(notes.status).toBe(422);
    expect((await store.list(DEFAULT_USER_ID)).map((t) => t.title)).toEqual(["one"]);
  });

  it("different keys create different tasks", async () => {
    const { request, store } = await setup();
    await request("/tasks", post({ title: "same" }, KEY));
    await request("/tasks", post({ title: "same" }, KEY_2));
    expect(await store.list(DEFAULT_USER_ID)).toHaveLength(2);
  });

  it.each(["not-a-uuid", "", "1234"])("rejects a malformed key %j with 400", async (key) => {
    const { request, store } = await setup();
    const res = await request("/tasks", post({ title: "x" }, key));
    expect(res.status).toBe(400);
    expect(await store.list(DEFAULT_USER_ID)).toHaveLength(0);
  });

  it("an invalid body with a key is 400 and does not use the key", async () => {
    const { request } = await setup();
    expect((await request("/tasks", post({ title: "" }, KEY))).status).toBe(400);
    expect((await request("/tasks", post({ title: "fine" }, KEY))).status).toBe(201);
  });

  it("forgets the key after the retention period: the same key creates a new task", async () => {
    const { request, store, advance } = await setup();
    await request("/tasks", post({ title: "old" }, KEY));
    advance(IDEMPOTENCY_RETENTION_DAYS - 1);
    expect((await request("/tasks", post({ title: "old" }, KEY))).status).toBe(200);
    advance(2);
    const res = await request("/tasks", post({ title: "new body" }, KEY));
    expect(res.status).toBe(201);
    expect((await store.list(DEFAULT_USER_ID)).map((t) => t.title)).toEqual(["old", "new body"]);
  });

  it("works with a capture token", async () => {
    const { app, auth, store } = await setup();
    const { token } = await auth.createToken(DEFAULT_USER_ID, "phone", "capture");
    const send = () =>
      app.request("/tasks", {
        ...post({ title: "from phone" }, KEY),
        headers: {
          authorization: `Bearer ${token}`,
          "content-type": "application/json",
          "idempotency-key": KEY,
        },
      });
    expect((await send()).status).toBe(201);
    expect((await send()).status).toBe(200);
    expect(await store.list(DEFAULT_USER_ID)).toHaveLength(1);
  });

  it("a request without the header still creates a new task every time", async () => {
    const { request, store } = await setup();
    expect((await request("/tasks", post({ title: "x" }))).status).toBe(201);
    expect((await request("/tasks", post({ title: "x" }))).status).toBe(201);
    expect(await store.list(DEFAULT_USER_ID)).toHaveLength(2);
  });

  it("answers 503 when the store is down", async () => {
    const { request, store } = await setup();
    store.setAvailable(false);
    expect((await request("/tasks", post({ title: "x" }, KEY))).status).toBe(503);
  });
});

describe("POST /tasks with a plannedDate", () => {
  it("plans the task on creation, with or without a key, and replays it once", async () => {
    const { request, store } = await setup();
    const plain = await request("/tasks", post({ title: "A", plannedDate: "2026-12-22" }));
    expect(((await plain.json()) as Task).plannedDate).toBe("2026-12-22");
    const first = await request("/tasks", post({ title: "B", plannedDate: "2026-12-23" }, KEY));
    const again = await request("/tasks", post({ title: "B", plannedDate: "2026-12-23" }, KEY));
    expect(again.status).toBe(200);
    expect(((await again.json()) as Task).plannedDate).toBe("2026-12-23");
    expect(first.status).toBe(201);
    expect(await store.list(DEFAULT_USER_ID)).toHaveLength(2);
  });

  it("rejects a bad date and a key reused with another day", async () => {
    const { request } = await setup();
    expect((await request("/tasks", post({ title: "A", plannedDate: "monday" }))).status).toBe(400);
    await request("/tasks", post({ title: "B", plannedDate: "2026-12-23" }, KEY));
    const clash = await request("/tasks", post({ title: "B", plannedDate: "2026-12-24" }, KEY));
    expect(clash.status).toBe(422);
  });

  it("is not allowed for a capture token", async () => {
    const { app, auth } = await setup();
    const { token } = await auth.createToken(DEFAULT_USER_ID, "phone", "capture");
    const res = await app.request("/tasks", {
      ...post({ title: "A", plannedDate: "2026-12-22" }),
      headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
    });
    expect(res.status).toBe(403);
  });
});
