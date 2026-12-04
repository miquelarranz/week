import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createDb } from "../db/client";
import { oauthClients, oauthCodes, oauthTokens } from "../db/schema";
import { runMigrations } from "../migrate";
import { PgOAuthStore } from "./oauth-store.pg";
import { OTHER_USER_ID, seedUsers, USER_ID } from "./pg-test-user";
import { StoreUnavailableError } from "./task-store";

// Integration tests run against real Postgres (docker compose up -d postgres).
const url = process.env.DATABASE_URL;
if (!url && process.env.CI) throw new Error("DATABASE_URL is required in CI");

const CLIENT = "01900000-0000-7000-8000-0000000000e1";
const GRANT = "01900000-0000-7000-8000-0000000000e2";
const NOW = new Date("2026-12-04T10:00:00Z");
const later = (seconds: number) => new Date(NOW.getTime() + seconds * 1000);

const pair = (n: number, over: Partial<Parameters<PgOAuthStore["createTokens"]>[0]> = {}) => ({
  id: `01900000-0000-7000-8000-00000000f${String(n).padStart(3, "0")}`,
  grantId: GRANT,
  clientId: CLIENT,
  userId: USER_ID,
  accessHash: `access-${n}`,
  accessExpiresAt: later(3600),
  refreshHash: `refresh-${n}`,
  refreshExpiresAt: later(86400),
  ...over,
});

describe.skipIf(!url)("PgOAuthStore (real Postgres)", () => {
  const { db, close } = createDb(url ?? "postgres://unused");
  const store = new PgOAuthStore(db);

  beforeAll(async () => {
    await runMigrations(url as string);
    await seedUsers(db);
  });
  beforeEach(async () => {
    await db.delete(oauthTokens);
    await db.delete(oauthCodes);
    await db.delete(oauthClients);
    await store.createClient({
      id: CLIENT,
      name: "Claude",
      redirectUris: ["https://claude.ai/api/mcp/auth_callback"],
    });
  });
  afterAll(() => close());

  it("stores and finds a client with its redirect URIs", async () => {
    expect(await store.findClient(CLIENT)).toEqual({
      id: CLIENT,
      name: "Claude",
      redirectUris: ["https://claude.ai/api/mcp/auth_callback"],
    });
    expect(await store.findClient("01900000-0000-7000-8000-00000000dead")).toBeNull();
  });

  const code = {
    grantId: GRANT,
    clientId: CLIENT,
    userId: USER_ID,
    redirectUri: "https://claude.ai/api/mcp/auth_callback",
    codeChallenge: "c".repeat(43),
    expiresAt: later(60),
  };

  it("spends a code once and reports the replay", async () => {
    await store.createCode("h1", code);
    expect(await store.consumeCode("h1")).toEqual({ code, replay: false });
    expect(await store.consumeCode("h1")).toEqual({ code, replay: true });
    expect(await store.consumeCode("unknown")).toBeNull();
  });

  it("lets exactly one of many concurrent exchanges spend a code", async () => {
    await store.createCode("race", code);
    const results = await Promise.all(Array.from({ length: 8 }, () => store.consumeCode("race")));
    expect(results.filter((r) => r && !r.replay)).toHaveLength(1);
    expect(results.filter((r) => r?.replay)).toHaveLength(7);
  });

  it("finds a live access token and refuses expired or revoked ones", async () => {
    await store.createTokens(pair(1));
    expect(await store.findAccess("access-1", NOW)).toEqual({ userId: USER_ID });
    expect(await store.findAccess("access-1", later(3600))).toBeNull();
    expect(await store.findAccess("nope", NOW)).toBeNull();
    await store.revokeGrant(GRANT);
    expect(await store.findAccess("access-1", NOW)).toBeNull();
  });

  it("spends a refresh token once; a second use is reported as reuse", async () => {
    await store.createTokens(pair(1));
    expect(await store.takeRefresh("refresh-1", CLIENT, NOW)).toEqual({
      status: "ok",
      grantId: GRANT,
      userId: USER_ID,
    });
    expect(await store.takeRefresh("refresh-1", CLIENT, NOW)).toEqual({
      status: "reused",
      grantId: GRANT,
    });
  });

  it("lets exactly one concurrent refresh win", async () => {
    await store.createTokens(pair(1));
    const results = await Promise.all(
      Array.from({ length: 8 }, () => store.takeRefresh("refresh-1", CLIENT, NOW)),
    );
    expect(results.filter((r) => r.status === "ok")).toHaveLength(1);
  });

  it("refuses unknown, expired, revoked and other-client refresh tokens as invalid", async () => {
    await store.createTokens(pair(1));
    expect(await store.takeRefresh("nope", CLIENT, NOW)).toEqual({ status: "invalid" });
    expect(await store.takeRefresh("refresh-1", OTHER_USER_ID, NOW)).toEqual({ status: "invalid" });
    expect(await store.takeRefresh("refresh-1", CLIENT, later(86400))).toEqual({
      status: "invalid",
    });
    await store.revokeGrant(GRANT);
    expect(await store.takeRefresh("refresh-1", CLIENT, NOW)).toEqual({ status: "invalid" });
  });

  it("revokes every token of a grant, including ones issued by refreshing", async () => {
    await store.createTokens(pair(1));
    await store.takeRefresh("refresh-1", CLIENT, NOW);
    await store.createTokens(pair(2));
    await store.revokeGrant(GRANT);
    expect(await store.findAccess("access-2", NOW)).toBeNull();
  });

  it("lists only the caller's live grants, one per grant, and revokes only their own", async () => {
    const otherGrant = "01900000-0000-7000-8000-0000000000e3";
    await store.createTokens(pair(1));
    await store.takeRefresh("refresh-1", CLIENT, NOW);
    await store.createTokens(pair(2)); // the grant's current pair
    await store.createTokens(
      pair(3, { grantId: otherGrant, userId: OTHER_USER_ID, accessHash: "ob", refreshHash: "or" }),
    );

    const mine = await store.listGrants(USER_ID, NOW);
    expect(mine).toEqual([{ id: GRANT, clientName: "Claude", issuedAt: expect.any(String) }]);
    expect((await store.listGrants(OTHER_USER_ID, NOW)).map((g) => g.id)).toEqual([otherGrant]);

    expect(await store.revokeUserGrant(OTHER_USER_ID, GRANT)).toBe(false);
    expect(await store.findAccess("access-2", NOW)).toEqual({ userId: USER_ID });
    expect(await store.revokeUserGrant(USER_ID, GRANT)).toBe(true);
    expect(await store.listGrants(USER_ID, NOW)).toEqual([]);
    expect(await store.findAccess("ob", NOW)).toEqual({ userId: OTHER_USER_ID });
  });

  it("maps a database failure to StoreUnavailableError", async () => {
    const broken = new PgOAuthStore(createDb("postgres://nobody@127.0.0.1:1/none").db);
    await expect(broken.findClient(CLIENT)).rejects.toBeInstanceOf(StoreUnavailableError);
  });
});
