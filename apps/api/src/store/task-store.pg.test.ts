import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createDb } from "../db/client";
import { tasks } from "../db/schema";
import { runMigrations } from "../migrate";
import { createTaskService } from "../services/tasks";
import { createTestApp } from "../test-helpers";
import { OTHER_USER_ID, seedUsers, USER_ID } from "./pg-test-user";
import { StoreUnavailableError } from "./task-store";
import { PgTaskStore } from "./task-store.pg";

// Integration tests run against real Postgres (docker compose up -d postgres).
const url = process.env.DATABASE_URL;
if (!url && process.env.CI) throw new Error("DATABASE_URL is required in CI");

describe.skipIf(!url)("PgTaskStore (real Postgres)", () => {
  const { db, close } = createDb(url ?? "postgres://unused");
  const store = new PgTaskStore(db);
  let request: Awaited<ReturnType<typeof createTestApp>>["request"];

  beforeAll(async () => {
    await runMigrations(url as string);
    await seedUsers(db);
    ({ request } = await createTestApp(createTaskService(store), undefined, undefined, {
      user: USER_ID,
      other: OTHER_USER_ID,
    }));
  });
  beforeEach(async () => {
    await db.delete(tasks);
  });
  afterAll(() => close());

  it("persists a created task and returns it in the list", async () => {
    const res = await request("/tasks", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ title: "Persisted", notes: "# notes" }),
    });
    expect(res.status).toBe(201);
    const created = await res.json();
    expect(created).toMatchObject({
      title: "Persisted",
      notes: "# notes",
      quadrant: "do",
      plannedDate: null,
      status: "todo",
    });

    const list = (await (await request("/tasks")).json()) as { tasks: unknown[] };
    expect(list.tasks).toEqual([created]);
  });

  it("persists edits, bumps updatedAt, and reports a missing task as 404", async () => {
    const created = (await (
      await request("/tasks", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ title: "Before" }),
      })
    ).json()) as { id: string; updatedAt: string };
    const res = await request(`/tasks/${created.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ title: "After", notes: "**bold**" }),
    });
    expect(res.status).toBe(200);
    const list = (await (await request("/tasks")).json()) as {
      tasks: { title: string; notes: string; updatedAt: string }[];
    };
    expect(list.tasks[0]).toMatchObject({ title: "After", notes: "**bold**" });
    expect((list.tasks[0]?.updatedAt ?? "") >= created.updatedAt).toBe(true);

    const missing = await request("/tasks/01900000-0000-7000-8000-00000000000a", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ title: "x" }),
    });
    expect(missing.status).toBe(404);
  });

  it("deletes a task for good and reports a second delete as 404", async () => {
    const created = (await (
      await request("/tasks", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ title: "Doomed" }),
      })
    ).json()) as { id: string };
    expect((await request(`/tasks/${created.id}`, { method: "DELETE" })).status).toBe(204);
    expect(((await (await request("/tasks")).json()) as { tasks: unknown[] }).tasks).toEqual([]);
    expect((await request(`/tasks/${created.id}`, { method: "DELETE" })).status).toBe(404);
  });

  it("orders tasks by position, appending new ones at the end", async () => {
    for (const title of ["a", "b", "c"]) {
      await request("/tasks", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ title }),
      });
    }
    const list = (await (await request("/tasks")).json()) as {
      tasks: { title: string; position: number }[];
    };
    expect(list.tasks.map((t) => t.title)).toEqual(["a", "b", "c"]);
    expect(list.tasks.map((t) => t.position)).toEqual([1, 2, 3]);
  });

  it("sets, clears and rejects the planned date of an unknown task", async () => {
    const created = await store.create(USER_ID, {
      id: "01900000-0000-7000-8000-000000000001",
      title: "plan me",
      notes: "",
      quadrant: "do",
      plannedDate: null,
      status: "todo",
    });
    const planned = await store.setPlannedDate(USER_ID, created.id, "2026-12-05");
    expect(planned?.plannedDate).toBe("2026-12-05");
    expect((await store.list(USER_ID))[0]?.plannedDate).toBe("2026-12-05");
    expect((await store.setPlannedDate(USER_ID, created.id, null))?.plannedDate).toBeNull();
    expect(
      await store.setPlannedDate(USER_ID, "01900000-0000-7000-8000-0000000000ff", "2026-12-05"),
    ).toBe(null);
  });

  it("sets the quadrant and returns null for an unknown task", async () => {
    const created = await store.create(USER_ID, {
      id: "01900000-0000-7000-8000-000000000002",
      title: "move me",
      notes: "",
      quadrant: "do",
      plannedDate: null,
      status: "todo",
    });
    expect((await store.setQuadrant(USER_ID, created.id, "delegate"))?.quadrant).toBe("delegate");
    expect((await store.list(USER_ID))[0]?.quadrant).toBe("delegate");
    expect(await store.setQuadrant(USER_ID, "01900000-0000-7000-8000-0000000000ff", "do")).toBe(
      null,
    );
  });

  it("reorders over the API, rebalances when the gap runs out, and persists the order", async () => {
    const put = (id: string, previousId: string | null, nextId: string | null) =>
      request(`/tasks/${id}/position`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ previousId, nextId }),
      });
    const ids: string[] = [];
    for (const title of ["a", "b", "m"]) {
      const res = await request("/tasks", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ title }),
      });
      ids.push(((await res.json()) as { id: string }).id);
    }
    const [a, b, m] = ids as [string, string, string];
    for (let i = 0; i < 60; i++) {
      expect((await put(m, a, b)).status).toBe(200);
      expect((await put(b, a, m)).status).toBe(200);
      expect((await put(b, m, null)).status).toBe(200);
    }
    const list = await store.list(USER_ID);
    expect(list.map((t) => t.title)).toEqual(["a", "m", "b"]);
    expect(new Set(list.map((t) => t.position)).size).toBe(3);
  });

  it("setPositions is all or nothing and setPosition returns null for an unknown task", async () => {
    const created = await store.create(USER_ID, {
      id: "01900000-0000-7000-8000-000000000003",
      title: "p",
      notes: "",
      quadrant: "do",
      plannedDate: null,
      status: "todo",
    });
    expect((await store.setPosition(USER_ID, created.id, 7.5))?.position).toBe(7.5);
    await store.setPositions(USER_ID, {
      [created.id]: 2,
      "01900000-0000-7000-8000-0000000000ff": 9,
    });
    expect((await store.list(USER_ID))[0]?.position).toBe(2);
    expect(await store.setPosition(USER_ID, "01900000-0000-7000-8000-0000000000ff", 1)).toBe(null);
  });

  it("reports healthy", async () => {
    expect(await store.ping()).toBe(true);
    expect((await request("/health")).status).toBe(200);
  });

  describe("status", () => {
    const create = async () =>
      (await (
        await request("/tasks", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ title: "s" }),
        })
      ).json()) as { id: string; updatedAt: string };

    it("persists complete and reopen", async () => {
      const task = await create();
      const done = await store.updateStatus(USER_ID, task.id, "done");
      expect(done).toMatchObject({ kind: "updated", task: { status: "done" } });
      expect((await store.list(USER_ID))[0]?.status).toBe("done");
      const reopened = await store.updateStatus(USER_ID, task.id, "todo", "done");
      expect(reopened).toMatchObject({ kind: "updated", task: { status: "todo" } });
    });

    it("reports not_found for an unknown id", async () => {
      expect(
        await store.updateStatus(USER_ID, "0192f0a0-0000-7000-8000-000000000000", "done"),
      ).toEqual({
        kind: "not_found",
      });
    });

    it("reports a conflict, without writing, when expectedStatus is stale", async () => {
      const task = await create();
      await store.updateStatus(USER_ID, task.id, "done");
      const result = await store.updateStatus(USER_ID, task.id, "in_progress", "todo");
      expect(result).toMatchObject({ kind: "conflict", task: { status: "done" } });
      expect((await store.list(USER_ID))[0]?.status).toBe("done");
    });

    it("lets exactly one of two concurrent edits from the same state win", async () => {
      const task = await create();
      const results = await Promise.all([
        store.updateStatus(USER_ID, task.id, "done", "todo"),
        store.updateStatus(USER_ID, task.id, "in_progress", "todo"),
      ]);
      expect(results.map((r) => r.kind).sort()).toEqual(["conflict", "updated"]);
    });
  });
});

describe("PgTaskStore with the database down", () => {
  // Nothing listens on port 1, so every query fails to connect.
  const { db, close } = createDb("postgres://week:week@127.0.0.1:1/week");
  const store = new PgTaskStore(db);
  afterAll(() => close());

  it("wraps failures in StoreUnavailableError and ping is false", async () => {
    await expect(store.list(USER_ID)).rejects.toBeInstanceOf(StoreUnavailableError);
    await expect(
      store.create(USER_ID, {
        id: "01900000-0000-7000-8000-000000000000",
        title: "x",
        notes: "",
        quadrant: "do",
        plannedDate: null,
        status: "todo",
      }),
    ).rejects.toBeInstanceOf(StoreUnavailableError);
    expect(await store.ping()).toBe(false);
  });

  it("the API answers 503", async () => {
    const { request } = await createTestApp(createTaskService(store), undefined, undefined, {
      user: USER_ID,
      other: OTHER_USER_ID,
    });
    expect((await request("/tasks")).status).toBe(503);
    expect((await request("/health")).status).toBe(503);
  });
});
