import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../app";
import { createDb } from "../db/client";
import { tasks } from "../db/schema";
import { runMigrations } from "../migrate";
import { createTaskService } from "../services/tasks";
import { StoreUnavailableError } from "./task-store";
import { PgTaskStore } from "./task-store.pg";

// Integration tests run against real Postgres (docker compose up -d postgres).
const url = process.env.DATABASE_URL;
if (!url && process.env.CI) throw new Error("DATABASE_URL is required in CI");

describe.skipIf(!url)("PgTaskStore (real Postgres)", () => {
  const { db, close } = createDb(url ?? "postgres://unused");
  const store = new PgTaskStore(db);
  const app = createApp(createTaskService(store));

  beforeAll(() => runMigrations(url as string));
  beforeEach(async () => {
    await db.delete(tasks);
  });
  afterAll(() => close());

  it("persists a created task and returns it in the list", async () => {
    const res = await app.request("/tasks", {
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

    const list = (await (await app.request("/tasks")).json()) as { tasks: unknown[] };
    expect(list.tasks).toEqual([created]);
  });

  it("orders tasks by position, appending new ones at the end", async () => {
    for (const title of ["a", "b", "c"]) {
      await app.request("/tasks", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ title }),
      });
    }
    const list = (await (await app.request("/tasks")).json()) as {
      tasks: { title: string; position: number }[];
    };
    expect(list.tasks.map((t) => t.title)).toEqual(["a", "b", "c"]);
    expect(list.tasks.map((t) => t.position)).toEqual([1, 2, 3]);
  });

  it("reports healthy", async () => {
    expect(await store.ping()).toBe(true);
    expect((await app.request("/health")).status).toBe(200);
  });
});

describe("PgTaskStore with the database down", () => {
  // Nothing listens on port 1, so every query fails to connect.
  const { db, close } = createDb("postgres://week:week@127.0.0.1:1/week");
  const store = new PgTaskStore(db);
  afterAll(() => close());

  it("wraps failures in StoreUnavailableError and ping is false", async () => {
    await expect(store.list()).rejects.toBeInstanceOf(StoreUnavailableError);
    await expect(
      store.create({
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
    const app = createApp(createTaskService(store));
    expect((await app.request("/tasks")).status).toBe(503);
    expect((await app.request("/health")).status).toBe(503);
  });
});
