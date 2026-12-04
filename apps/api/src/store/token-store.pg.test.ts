import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createDb } from "../db/client";
import { accessTokens } from "../db/schema";
import { runMigrations } from "../migrate";
import { seedUsers, USER_ID } from "./pg-test-user";
import { StoreUnavailableError } from "./task-store";
import { PgTokenStore } from "./token-store.pg";

// Integration tests run against real Postgres (docker compose up -d postgres).
const url = process.env.DATABASE_URL;
if (!url && process.env.CI) throw new Error("DATABASE_URL is required in CI");

const ID_A = "01900000-0000-7000-8000-00000000000a";
const ID_B = "01900000-0000-7000-8000-00000000000b";

describe.skipIf(!url)("PgTokenStore (real Postgres)", () => {
  const { db, close } = createDb(url ?? "postgres://unused");
  const store = new PgTokenStore(db);

  beforeAll(async () => {
    await runMigrations(url as string);
    await seedUsers(db);
  });
  beforeEach(async () => {
    await db.delete(accessTokens);
  });
  afterAll(() => close());

  it("creates, lists newest first and never returns the hash", async () => {
    await store.create(USER_ID, { id: ID_A, name: "a", tokenHash: "hash-a", scope: "full" });
    await store.create(USER_ID, { id: ID_B, name: "b", tokenHash: "hash-b", scope: "full" });
    const list = await store.list(USER_ID);
    expect(list.map((t) => t.name)).toEqual(["b", "a"]);
    expect(list[0]).toEqual({
      id: ID_B,
      name: "b",
      scope: "full",
      createdAt: expect.any(String),
      revokedAt: null,
      lastUsedAt: null,
    });
  });

  it("revoked tokens are no longer active, and revoking is idempotent", async () => {
    await store.create(USER_ID, { id: ID_A, name: "a", tokenHash: "hash-a", scope: "full" });
    expect(await store.findActive("hash-a")).toEqual({ id: ID_A, userId: USER_ID, scope: "full" });
    expect(await store.findActive("other")).toBeNull();
    expect(await store.revoke(USER_ID, ID_A)).toBe(true);
    const revokedAt = (await store.list(USER_ID))[0]?.revokedAt;
    expect(revokedAt).toEqual(expect.any(String));
    expect(await store.revoke(USER_ID, ID_A)).toBe(true);
    expect((await store.list(USER_ID))[0]?.revokedAt).toBe(revokedAt);
    expect(await store.findActive("hash-a")).toBeNull();
  });

  it("keeps the scope, and the column defaults to full", async () => {
    await store.create(USER_ID, { id: ID_A, name: "a", tokenHash: "hash-a", scope: "capture" });
    expect(await store.findActive("hash-a")).toEqual({
      id: ID_A,
      userId: USER_ID,
      scope: "capture",
    });
    expect((await store.list(USER_ID))[0]?.scope).toBe("capture");
    await db
      .insert(accessTokens)
      .values({ id: ID_B, name: "old", tokenHash: "hash-b", userId: USER_ID });
    expect(await store.findActive("hash-b")).toEqual({ id: ID_B, userId: USER_ID, scope: "full" });
  });

  it("touch records the first use, then at most once a minute", async () => {
    await store.create(USER_ID, { id: ID_A, name: "a", tokenHash: "hash-a", scope: "full" });
    const t0 = new Date("2026-12-02T10:00:00Z");
    const lastUsed = async () => (await store.list(USER_ID))[0]?.lastUsedAt;
    await store.touch(ID_A, t0);
    expect(await lastUsed()).toBe(t0.toISOString());
    await store.touch(ID_A, new Date(t0.getTime() + 30_000));
    expect(await lastUsed()).toBe(t0.toISOString());
    const later = new Date(t0.getTime() + 61_000);
    await store.touch(ID_A, later);
    expect(await lastUsed()).toBe(later.toISOString());
  });

  it("rejects an unknown scope in the database", async () => {
    await expect(
      db
        .insert(accessTokens)
        .values({ id: ID_A, name: "x", tokenHash: "h", scope: "admin", userId: USER_ID }),
    ).rejects.toThrow();
  });

  it("revoke returns false for an unknown token", async () => {
    expect(await store.revoke(USER_ID, ID_B)).toBe(false);
  });
});

describe("PgTokenStore with the database down", () => {
  const { db, close } = createDb("postgres://week:week@127.0.0.1:1/week");
  const store = new PgTokenStore(db);
  afterAll(() => close());

  it("wraps failures in StoreUnavailableError", async () => {
    await expect(store.list(USER_ID)).rejects.toBeInstanceOf(StoreUnavailableError);
    await expect(store.findActive("x")).rejects.toBeInstanceOf(StoreUnavailableError);
  });
});
