import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createDb } from "../db/client";
import { accessTokens, tasks } from "../db/schema";
import { runMigrations } from "../migrate";
import { OTHER_USER_ID, seedUsers, USER_ID } from "./pg-test-user";
import type { TaskStore } from "./task-store";
import { MemoryTaskStore } from "./task-store.memory";
import { PgTaskStore } from "./task-store.pg";
import type { TokenStore } from "./token-store";
import { MemoryTokenStore } from "./token-store.memory";
import { PgTokenStore } from "./token-store.pg";

// A user only ever sees and changes their own tasks and tokens, in both store implementations.
const url = process.env.DATABASE_URL;
if (!url && process.env.CI) throw new Error("DATABASE_URL is required in CI");

const newTask = (id: string, title: string) => ({
  id,
  title,
  notes: "",
  quadrant: "do" as const,
  plannedDate: null,
  status: "todo" as const,
});
const T1 = "01900000-0000-7000-8000-0000000001a1";
const T2 = "01900000-0000-7000-8000-0000000001a2";
const K1 = "01900000-0000-7000-8000-0000000002a1";

function taskIsolation(make: () => Promise<TaskStore> | TaskStore) {
  let store: TaskStore;
  beforeEach(async () => {
    store = await make();
    await store.create(USER_ID, newTask(T1, "mine"));
    await store.create(OTHER_USER_ID, newTask(T2, "theirs"));
  });

  it("lists only the user's own tasks", async () => {
    expect((await store.list(USER_ID)).map((t) => t.title)).toEqual(["mine"]);
    expect((await store.list(OTHER_USER_ID)).map((t) => t.title)).toEqual(["theirs"]);
  });

  it("numbers positions per user", async () => {
    expect((await store.list(USER_ID))[0]?.position).toBe(1);
    expect((await store.list(OTHER_USER_ID))[0]?.position).toBe(1);
  });

  it("cannot read or change another user's task by id", async () => {
    expect(await store.update(USER_ID, T2, { title: "x" })).toBeNull();
    expect(await store.setPlannedDate(USER_ID, T2, "2026-12-05")).toBeNull();
    expect(await store.setQuadrant(USER_ID, T2, "delegate")).toBeNull();
    expect(await store.setPosition(USER_ID, T2, 9)).toBeNull();
    expect(await store.updateStatus(USER_ID, T2, "done")).toEqual({ kind: "not_found" });
    expect(await store.updateStatus(USER_ID, T2, "done", "todo")).toEqual({ kind: "not_found" });
    expect(await store.delete(USER_ID, T2)).toBe(false);
    await store.setPositions(USER_ID, { [T2]: 42 });
    expect(await store.list(OTHER_USER_ID)).toMatchObject([
      { title: "theirs", status: "todo", quadrant: "do", plannedDate: null, position: 1 },
    ]);
  });
}

function tokenIsolation(make: () => Promise<TokenStore> | TokenStore) {
  let store: TokenStore;
  beforeEach(async () => {
    store = await make();
    await store.create(OTHER_USER_ID, { id: K1, name: "theirs", tokenHash: "h1", scope: "full" });
  });

  it("lists only the user's own tokens", async () => {
    expect(await store.list(USER_ID)).toEqual([]);
    expect((await store.list(OTHER_USER_ID)).map((t) => t.name)).toEqual(["theirs"]);
  });

  it("cannot see another user's last-used time", async () => {
    await store.touch(K1, new Date());
    expect((await store.list(USER_ID)).length).toBe(0);
  });

  it("cannot revoke another user's token", async () => {
    expect(await store.revoke(USER_ID, K1)).toBe(false);
    expect(await store.findActive("h1")).toEqual({ id: K1, userId: OTHER_USER_ID, scope: "full" });
  });
}

describe("memory stores: ownership", () => {
  describe("tasks", () => taskIsolation(() => new MemoryTaskStore()));
  describe("tokens", () => tokenIsolation(() => new MemoryTokenStore()));
});

describe.skipIf(!url)("Pg stores: ownership (real Postgres)", () => {
  const { db, close } = createDb(url ?? "postgres://unused");
  beforeAll(async () => {
    await runMigrations(url as string);
    await seedUsers(db);
  });
  afterAll(() => close());

  describe("tasks", () =>
    taskIsolation(async () => {
      await db.delete(tasks);
      return new PgTaskStore(db);
    }));
  describe("tokens", () =>
    tokenIsolation(async () => {
      await db.delete(accessTokens);
      return new PgTokenStore(db);
    }));
});
