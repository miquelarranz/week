import { and, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createDb } from "../db/client";
import { tasks } from "../db/schema";
import { runMigrations } from "../migrate";
import { OTHER_USER_ID, seedUsers, USER_ID } from "./pg-test-user";
import type { NewTask } from "./task-store";
import { PgTaskStore } from "./task-store.pg";

// Integration tests run against real Postgres (docker compose up -d postgres).
const url = process.env.DATABASE_URL;
if (!url && process.env.CI) throw new Error("DATABASE_URL is required in CI");

const KEY = "0190a000-0000-7000-8000-000000000001";
const DAY = 24 * 60 * 60 * 1000;
let counter = 0;
const newTask = (title: string): NewTask => ({
  id: `01900000-0000-7000-8000-${String(900 + ++counter).padStart(12, "0")}`,
  title,
  notes: "",
  quadrant: "do",
  plannedDate: null,
  status: "todo",
});
const idem = (hash = "h1") => ({
  key: KEY,
  hash,
  now: new Date(),
  expireBefore: new Date(Date.now() - 7 * DAY),
});

describe.skipIf(!url)("PgTaskStore.createIdempotent (real Postgres)", () => {
  const { db, close } = createDb(url ?? "postgres://unused");
  const store = new PgTaskStore(db);

  beforeAll(async () => {
    await runMigrations(url as string);
    await seedUsers(db);
  });
  beforeEach(async () => {
    await db.delete(tasks);
  });
  afterAll(() => close());

  it("creates once, then replays the same task", async () => {
    const first = await store.createIdempotent(USER_ID, newTask("a"), idem());
    const second = await store.createIdempotent(USER_ID, newTask("a"), idem());
    expect(first.kind).toBe("created");
    expect(second.kind).toBe("replayed");
    expect(second).toMatchObject({ task: (first as { task: unknown }).task });
    expect(await store.list(USER_ID)).toHaveLength(1);
  });

  it("reports a mismatch for another body and creates nothing", async () => {
    await store.createIdempotent(USER_ID, newTask("a"), idem("h1"));
    expect((await store.createIdempotent(USER_ID, newTask("b"), idem("h2"))).kind).toBe("mismatch");
    expect(await store.list(USER_ID)).toHaveLength(1);
  });

  it("creates exactly one row for simultaneous requests", async () => {
    const results = await Promise.all(
      Array.from({ length: 10 }, (_, i) =>
        store.createIdempotent(USER_ID, newTask(`r${i}`), idem()),
      ),
    );
    expect(results.filter((r) => r.kind === "created")).toHaveLength(1);
    expect(results.filter((r) => r.kind === "replayed")).toHaveLength(9);
    expect(await store.list(USER_ID)).toHaveLength(1);
  });

  it("does not clash across users", async () => {
    const a = await store.createIdempotent(USER_ID, newTask("a"), idem());
    const b = await store.createIdempotent(OTHER_USER_ID, newTask("b"), idem());
    expect([a.kind, b.kind]).toEqual(["created", "created"]);
    expect(await store.list(USER_ID)).toHaveLength(1);
    expect(await store.list(OTHER_USER_ID)).toHaveLength(1);
  });

  it("clears expired keys lazily and idempotently, keeping the tasks", async () => {
    await store.createIdempotent(USER_ID, newTask("old"), idem());
    await db
      .update(tasks)
      .set({ idempotencyAt: sql`now() - interval '8 days'` })
      .where(eq(tasks.userId, USER_ID));
    expect((await store.createIdempotent(USER_ID, newTask("fresh"), idem("h2"))).kind).toBe(
      "created",
    );
    expect((await store.list(USER_ID)).map((t) => t.title).sort()).toEqual(["fresh", "old"]);
    const keyed = await db
      .select({ title: tasks.title })
      .from(tasks)
      .where(and(eq(tasks.userId, USER_ID), eq(tasks.idempotencyKey, KEY)));
    expect(keyed).toEqual([{ title: "fresh" }]);
    // Running again changes nothing.
    expect((await store.createIdempotent(USER_ID, newTask("x"), idem("h2"))).kind).toBe("replayed");
  });

  it("a deleted task frees its key", async () => {
    const first = await store.createIdempotent(USER_ID, newTask("a"), idem());
    if (first.kind === "created") await store.delete(USER_ID, first.task.id);
    expect((await store.createIdempotent(USER_ID, newTask("a"), idem())).kind).toBe("created");
  });
});
