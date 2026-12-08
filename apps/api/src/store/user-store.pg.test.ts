import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb } from "../db/client";
import { runMigrations } from "../migrate";
import { StoreUnavailableError } from "./task-store";
import { PgUserStore } from "./user-store.pg";

const url = process.env.DATABASE_URL;
if (!url && process.env.CI) throw new Error("DATABASE_URL is required in CI");

const ID_1 = "01900000-0000-7000-8000-0000000000c1";
const ID_2 = "01900000-0000-7000-8000-0000000000c2";

describe.skipIf(!url)("PgUserStore (real Postgres)", () => {
  const { db, close } = createDb(url ?? "postgres://unused");
  const store = new PgUserStore(db);

  beforeAll(async () => {
    await runMigrations(url as string);
  });
  afterAll(() => close());

  it("creates once per email, ignoring case, even for concurrent first sign-ins", async () => {
    const email = `first-${Date.now()}@example.com`;
    const [a, b] = await Promise.all([
      store.findOrCreate({ id: ID_1, email: email.toUpperCase(), name: "first" }),
      store.findOrCreate({ id: ID_2, email, name: "first" }),
    ]);
    expect(a.id).toBe(b.id);
    expect(a.email).toBe(email);
    expect((await store.findById(a.id))?.email).toBe(email);
    expect((await store.findByEmail(email.toUpperCase()))?.id).toBe(a.id);
  });

  it("defaults to Europe/Madrid and changes the timezone of one user only", async () => {
    const a = await store.findOrCreate({
      id: randomUUID(),
      email: `tz-a-${Date.now()}@example.com`,
      name: "a",
    });
    const b = await store.findOrCreate({
      id: randomUUID(),
      email: `tz-b-${Date.now()}@example.com`,
      name: "b",
    });
    expect(a.timezone).toBe("Europe/Madrid");
    expect((await store.updateSettings(a.id, { timezone: "Asia/Tokyo" }))?.timezone).toBe(
      "Asia/Tokyo",
    );
    expect((await store.findById(a.id))?.timezone).toBe("Asia/Tokyo");
    expect((await store.findById(b.id))?.timezone).toBe("Europe/Madrid");
    const themed = await store.updateSettings(a.id, { theme: "fjord" });
    expect(themed).toMatchObject({ theme: "fjord", timezone: "Asia/Tokyo" });
    expect((await store.findById(b.id))?.theme).toBe("original");
    expect(
      await store.updateSettings("01900000-0000-7000-8000-0000000000ff", { timezone: "UTC" }),
    ).toBeNull();
  });

  it("returns null for an unknown id or email", async () => {
    expect(await store.findById("01900000-0000-7000-8000-0000000000ff")).toBeNull();
    expect(await store.findByEmail("nobody@example.com")).toBeNull();
  });
});

describe("PgUserStore without a database", () => {
  const { db, close } = createDb("postgres://week:week@127.0.0.1:1/week");
  const store = new PgUserStore(db);
  afterAll(() => close());

  it("wraps failures in StoreUnavailableError", async () => {
    await expect(store.findById(ID_1)).rejects.toBeInstanceOf(StoreUnavailableError);
    await expect(
      store.findOrCreate({ id: ID_1, email: "a@x.com", name: "a" }),
    ).rejects.toBeInstanceOf(StoreUnavailableError);
  });
});
