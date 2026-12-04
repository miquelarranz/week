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
    await store.create(USER_ID, { id: ID_A, name: "a", tokenHash: "hash-a" });
    await store.create(USER_ID, { id: ID_B, name: "b", tokenHash: "hash-b" });
    const list = await store.list(USER_ID);
    expect(list.map((t) => t.name)).toEqual(["b", "a"]);
    expect(list[0]).toEqual({
      id: ID_B,
      name: "b",
      createdAt: expect.any(String),
      revokedAt: null,
    });
  });

  it("revoked tokens are no longer active, and revoking is idempotent", async () => {
    await store.create(USER_ID, { id: ID_A, name: "a", tokenHash: "hash-a" });
    expect(await store.findActiveOwner("hash-a")).toBe(USER_ID);
    expect(await store.findActiveOwner("other")).toBeNull();
    expect(await store.revoke(USER_ID, ID_A)).toBe(true);
    const revokedAt = (await store.list(USER_ID))[0]?.revokedAt;
    expect(revokedAt).toEqual(expect.any(String));
    expect(await store.revoke(USER_ID, ID_A)).toBe(true);
    expect((await store.list(USER_ID))[0]?.revokedAt).toBe(revokedAt);
    expect(await store.findActiveOwner("hash-a")).toBeNull();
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
    await expect(store.findActiveOwner("x")).rejects.toBeInstanceOf(StoreUnavailableError);
  });
});
