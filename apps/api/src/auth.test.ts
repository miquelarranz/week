import { type AccessToken, type CreatedAccessToken, errorSchema } from "@week/shared";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "./app";
import { createAuthService } from "./services/auth";
import { createSpaceService } from "./services/spaces";
import { createTaskService, DEFAULT_USER_ID } from "./services/tasks";
import { MemorySpaceStore } from "./store/space-store.memory";
import { MemoryTaskStore } from "./store/task-store.memory";
import { ALLOWED_EMAIL, createTestApp, SESSION_TTL_SECONDS } from "./test-helpers";

let t: Awaited<ReturnType<typeof createTestApp>>;
let clock: number;

beforeEach(async () => {
  clock = Date.parse("2026-12-02T10:00:00Z");
  t = await createTestApp(createTaskService(new MemoryTaskStore()), () => clock);
});

const cookieValue = (res: Response, name: string) => {
  for (const line of res.headers.getSetCookie()) {
    const [pair] = line.split(";");
    if (pair?.startsWith(`${name}=`)) return pair.slice(name.length + 1) || undefined;
  }
  return undefined;
};

/** Runs login, returning the state Google would echo back (also set as a cookie). */
async function startLogin() {
  const res = await t.app.request("/auth/login");
  expect(res.status).toBe(302);
  const state = cookieValue(res, "week_oauth_state") as string;
  expect(res.headers.get("location")).toContain(`state=${state}`);
  return state;
}

const callback = (query: string, state?: string) =>
  t.app.request(`/auth/callback?${query}`, {
    headers: state ? { cookie: `week_oauth_state=${state}` } : {},
  });

async function signIn() {
  const state = await startLogin();
  const res = await callback(`code=abc&state=${state}`, state);
  const session = cookieValue(res, "week_session") as string;
  return { res, session, cookie: `week_session=${session}` };
}

describe("authentication", () => {
  it("returns 401 without a session or token on every route except health and sign-in", async () => {
    const calls: [string, string][] = [
      ["GET", "/tasks"],
      ["POST", "/tasks"],
      ["GET", "/tokens"],
      ["POST", "/tokens"],
      ["DELETE", "/tokens/01900000-0000-7000-8000-00000000000a"],
      ["GET", "/auth/me"],
      ["GET", "/openapi.json"],
      ["GET", "/nope"],
    ];
    for (const [method, path] of calls) {
      const res = await t.app.request(path, { method });
      expect(res.status, `${method} ${path}`).toBe(401);
      expect(errorSchema.parse(await res.json()).error).toBe("unauthorized");
    }
    expect((await t.app.request("/health")).status).toBe(200);
    expect((await t.app.request("/status")).status).toBe(200);
  });

  it("accepts a valid token", async () => {
    expect((await t.request("/tasks")).status).toBe(200);
  });

  it("rejects an unknown, malformed or wrong-scheme token", async () => {
    for (const authorization of ["Bearer wk_nope", "Bearer garbage", "Basic abc", "Bearer"]) {
      const res = await t.app.request("/tasks", { headers: { authorization } });
      expect(res.status, authorization).toBe(401);
    }
  });

  it("does not fall back to a session when the bearer token is bad", async () => {
    const { cookie } = await signIn();
    const res = await t.app.request("/tasks", {
      headers: { cookie, authorization: "Bearer wk_nope" },
    });
    expect(res.status).toBe(401);
  });
});

describe("Google sign-in", () => {
  it("signs in the allowed email and the session works", async () => {
    const { res, cookie } = await signIn();
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/");
    const setCookie = res.headers.getSetCookie().find((c) => c.startsWith("week_session="));
    expect(setCookie).toMatch(/HttpOnly/i);
    expect(setCookie).toMatch(/SameSite=Lax/i);
    expect(setCookie).toContain(`Max-Age=${SESSION_TTL_SECONDS}`);

    expect((await t.app.request("/tasks", { headers: { cookie } })).status).toBe(200);
    const me = await t.app.request("/auth/me", { headers: { cookie } });
    expect(await me.json()).toEqual({
      id: DEFAULT_USER_ID,
      email: ALLOWED_EMAIL,
      name: "me",
      timezone: "Europe/Madrid",
      theme: "original",
    });
  });

  it("matches the allowed email case-insensitively", async () => {
    t.google.profile = { email: "ME@Example.com", emailVerified: true };
    expect((await signIn()).session).toBeTruthy();
  });

  it("refuses another Google account", async () => {
    t.google.profile = { email: "other@example.com", emailVerified: true };
    const { res, session } = await signIn();
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/?signin=not_allowed");
    expect(session).toBeUndefined();
  });

  it("refuses an unverified email", async () => {
    t.google.profile = { email: ALLOWED_EMAIL, emailVerified: false };
    const { res, session } = await signIn();
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/?signin=not_allowed");
    expect(session).toBeUndefined();
  });

  it("refuses a callback whose state does not match the cookie", async () => {
    const state = await startLogin();
    const res = await callback("code=abc&state=tampered", state);
    expect(res.status).toBe(400);
    expect(errorSchema.parse(await res.json()).error).toBe("invalid_state");
    expect(cookieValue(res, "week_session")).toBeUndefined();
  });

  it("refuses a callback without the state cookie or without state", async () => {
    const state = await startLogin();
    expect((await callback(`code=abc&state=${state}`)).status).toBe(400);
    expect((await callback("code=abc", state)).status).toBe(400);
    expect((await callback("code=abc")).status).toBe(400);
  });

  it("refuses when the user denied access at Google or no code came back", async () => {
    const state = await startLogin();
    expect((await callback(`error=access_denied&state=${state}`, state)).status).toBe(403);
    expect((await callback(`state=${state}`, state)).status).toBe(403);
  });

  it("answers 502 when Google refuses the code", async () => {
    t.google.fail = true;
    const { res, session } = await signIn();
    expect(res.status).toBe(502);
    expect(errorSchema.parse(await res.json()).error).toBe("oauth_failed");
    expect(session).toBeUndefined();
  });

  it("clears the state cookie after the callback", async () => {
    const state = await startLogin();
    const res = await callback(`code=abc&state=${state}`, state);
    expect(res.headers.getSetCookie().some((c) => /^week_oauth_state=;/.test(c))).toBe(true);
  });
});

describe("session cookie", () => {
  it("expires", async () => {
    const { cookie } = await signIn();
    clock += (SESSION_TTL_SECONDS - 1) * 1000;
    expect((await t.app.request("/tasks", { headers: { cookie } })).status).toBe(200);
    clock += 2000;
    expect((await t.app.request("/tasks", { headers: { cookie } })).status).toBe(401);
  });

  it("is refused when tampered with", async () => {
    const { session } = await signIn();
    const [payload, signature] = session.split(".") as [string, string];
    const forged = Buffer.from(
      JSON.stringify({ uid: DEFAULT_USER_ID, email: ALLOWED_EMAIL, exp: 9_999_999_999 }),
    ).toString("base64url");
    for (const value of [`${forged}.${signature}`, `${payload}.${signature}x`, payload, "a.b.c"]) {
      const res = await t.app.request("/tasks", { headers: { cookie: `week_session=${value}` } });
      expect(res.status, value).toBe(401);
    }
  });

  it("logout clears the cookie", async () => {
    const res = await t.app.request("/auth/logout", { method: "POST" });
    expect(res.status).toBe(204);
    expect(res.headers.getSetCookie().some((c) => /^week_session=;/.test(c))).toBe(true);
  });
});

describe("several allowed users", () => {
  const OTHER = "you@example.com";
  const THIRD = "third@example.com";
  let m: Awaited<ReturnType<typeof createTestApp>>;

  beforeEach(async () => {
    m = await createTestApp(createTaskService(new MemoryTaskStore()), () => clock, [
      ALLOWED_EMAIL,
      OTHER,
    ]);
  });

  async function signInAs(email: string, verified = true) {
    m.google.profile = { email, emailVerified: verified };
    const login = await m.app.request("/auth/login");
    const state = cookieValue(login, "week_oauth_state") as string;
    const res = await m.app.request(`/auth/callback?code=abc&state=${state}`, {
      headers: { cookie: `week_oauth_state=${state}` },
    });
    const session = cookieValue(res, "week_session");
    return { res, cookie: `week_session=${session}`, session };
  }

  const me = async (cookie: string) => m.app.request("/auth/me", { headers: { cookie } });

  it("gives each allowed email its own user and refuses a third", async () => {
    const a = await signInAs(ALLOWED_EMAIL);
    const b = await signInAs("You@Example.com");
    expect(a.res.status).toBe(302);
    expect(b.res.status).toBe(302);
    const userA = (await (await me(a.cookie)).json()) as { id: string; email: string };
    const userB = (await (await me(b.cookie)).json()) as { id: string; email: string };
    expect(userA.id).toBe(DEFAULT_USER_ID);
    expect(userB.email).toBe(OTHER);
    expect(userB.id).not.toBe(userA.id);

    const before = m.users.size;
    const c = await signInAs(THIRD);
    expect(c.res.status).toBe(302);
    expect(c.res.headers.get("location")).toBe("/?signin=not_allowed");
    expect(c.session).toBeUndefined();
    expect(m.users.size).toBe(before);
  });

  it("signing in twice reuses the same user", async () => {
    const first = (await (await me((await signInAs(OTHER)).cookie)).json()) as { id: string };
    const second = (await (await me((await signInAs(OTHER)).cookie)).json()) as { id: string };
    expect(second.id).toBe(first.id);
  });

  it("refuses an unverified email on the list", async () => {
    const { res, session } = await signInAs(OTHER, false);
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/?signin=not_allowed");
    expect(session).toBeUndefined();
    expect(m.users.size).toBe(1);
  });

  it("tokens are created for the signed-in user and resolve to them", async () => {
    const b = await signInAs(OTHER);
    const created = (await (
      await m.app.request("/tokens", {
        method: "POST",
        headers: { cookie: b.cookie, "content-type": "application/json" },
        body: JSON.stringify({ name: "mine" }),
      })
    ).json()) as CreatedAccessToken;
    const who = await m.app.request("/auth/me", {
      headers: { authorization: `Bearer ${created.token}` },
    });
    expect(((await who.json()) as { email: string }).email).toBe(OTHER);
    // The other user does not see it.
    const list = (await (await m.request("/tokens")).json()) as { tokens: AccessToken[] };
    expect(list.tokens.map((x) => x.name)).toEqual(["test"]);
  });

  it("removing an email locks out its sessions and tokens on the next request", async () => {
    const b = await signInAs(OTHER);
    const created = (await (
      await m.app.request("/tokens", {
        method: "POST",
        headers: { cookie: b.cookie, "content-type": "application/json" },
        body: JSON.stringify({ name: "mine" }),
      })
    ).json()) as CreatedAccessToken;
    expect((await me(b.cookie)).status).toBe(200);

    // Same stores, shorter list: what a restart with a smaller ALLOWED_EMAILS does.
    const shrunk = createAuthService(m.tokens, m.users, {
      allowedEmails: [ALLOWED_EMAIL],
      sessionSecret: "test-secret-test-secret-test-secret-1234",
      sessionTtlSeconds: SESSION_TTL_SECONDS,
      now: () => clock,
    });
    const app = createApp(createTaskService(new MemoryTaskStore()), {
      auth: shrunk,
      oauth: m.oauth,
      spaces: createSpaceService(new MemorySpaceStore()),
      google: m.google,
      cookies: { secureCookies: false, afterLoginUrl: "/", sessionTtlSeconds: 1 },
    });
    expect((await app.request("/auth/me", { headers: { cookie: b.cookie } })).status).toBe(401);
    const viaToken = await app.request("/tasks", {
      headers: { authorization: `Bearer ${created.token}` },
    });
    expect(viaToken.status).toBe(401);
    // The remaining user is unaffected.
    expect(
      (await app.request("/tasks", { headers: { authorization: `Bearer ${m.token}` } })).status,
    ).toBe(200);
  });
});

describe("personal access tokens", () => {
  const json = (body: unknown) => ({
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

  it("creates a capture token that can only POST /tasks", async () => {
    const created = (await (
      await t.request("/tokens", json({ name: "phone", scope: "capture" }))
    ).json()) as CreatedAccessToken;
    expect(created.scope).toBe("capture");
    const call = (path: string, init: RequestInit = {}) =>
      t.app.request(path, {
        ...init,
        headers: {
          authorization: `Bearer ${created.token}`,
          "content-type": "application/json",
        },
      });
    const add = await call("/tasks", { method: "POST", body: JSON.stringify({ title: "idea" }) });
    expect(add.status).toBe(201);
    expect(await add.json()).toMatchObject({ title: "idea", plannedDate: null });

    const refused: [string, string][] = [
      ["GET", "/tasks"],
      ["PATCH", "/tasks/01900000-0000-7000-8000-00000000000a"],
      ["DELETE", "/tasks/01900000-0000-7000-8000-00000000000a"],
      ["PUT", "/tasks/01900000-0000-7000-8000-00000000000a/planned-date"],
      ["GET", "/tokens"],
      ["POST", "/tokens"],
      ["GET", "/auth/me"],
      ["GET", "/me"],
      ["GET", "/rollover/notice"],
      ["GET", "/openapi.json"],
    ];
    for (const [method, path] of refused) {
      const res = await call(path, { method, body: method === "GET" ? undefined : "{}" });
      expect([method, path, res.status]).toEqual([method, path, 403]);
      expect(await res.json()).toMatchObject({ error: "forbidden" });
    }
    const list = (await (await t.request("/tasks")).json()) as { tasks: { title: string }[] };
    expect(list.tasks.map((x) => x.title)).toEqual(["idea"]);
  });

  it("refuses a capture token once it is revoked", async () => {
    const created = (await (
      await t.request("/tokens", json({ name: "phone", scope: "capture" }))
    ).json()) as CreatedAccessToken;
    await t.request(`/tokens/${created.id}`, { method: "DELETE" });
    const res = await t.app.request("/tasks", {
      method: "POST",
      headers: { authorization: `Bearer ${created.token}`, "content-type": "application/json" },
      body: JSON.stringify({ title: "x" }),
    });
    expect(res.status).toBe(401);
  });

  it("rejects an invalid scope and keeps full as the default", async () => {
    expect((await t.request("/tokens", json({ name: "x", scope: "admin" }))).status).toBe(400);
    const made = (await (
      await t.request("/tokens", json({ name: "y" }))
    ).json()) as CreatedAccessToken;
    expect(made.scope).toBe("full");
  });

  it("creates a token that works, lists it without the secret, and revokes it", async () => {
    const created = (await (
      await t.request("/tokens", json({ name: "mcp" }))
    ).json()) as CreatedAccessToken;
    expect(created).toMatchObject({ name: "mcp", scope: "full", revokedAt: null });
    expect(created.token).toMatch(/^wk_[A-Za-z0-9_-]{43}$/);

    const bearer = { authorization: `Bearer ${created.token}` };
    expect((await t.app.request("/tasks", { headers: bearer })).status).toBe(200);

    const text = await (await t.request("/tokens")).text();
    expect(text).not.toContain(created.token);
    const list = JSON.parse(text) as { tokens: AccessToken[] };
    expect(list.tokens.map((x) => x.name)).toEqual(["mcp", "test"]);

    expect((await t.request(`/tokens/${created.id}`, { method: "DELETE" })).status).toBe(204);
    expect((await t.app.request("/tasks", { headers: bearer })).status).toBe(401);
    const after = (await (await t.request("/tokens")).json()) as { tokens: AccessToken[] };
    expect(after.tokens.find((x) => x.id === created.id)?.revokedAt).toEqual(expect.any(String));
    // Revoking again is fine.
    expect((await t.request(`/tokens/${created.id}`, { method: "DELETE" })).status).toBe(204);
  });

  it("can be managed with a session cookie", async () => {
    const { cookie } = await signIn();
    const res = await t.app.request("/tokens", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ name: "from session" }),
    });
    expect(res.status).toBe(201);
  });

  it("rejects an empty or oversized name", async () => {
    for (const name of ["", "  ", "a".repeat(101)]) {
      expect((await t.request("/tokens", json({ name }))).status).toBe(400);
    }
    expect((await t.request("/tokens", json({}))).status).toBe(400);
  });

  it("answers 404 for an unknown token and 400 for a bad id", async () => {
    const unknown = "01900000-0000-7000-8000-00000000000a";
    expect((await t.request(`/tokens/${unknown}`, { method: "DELETE" })).status).toBe(404);
    expect((await t.request("/tokens/not-a-uuid", { method: "DELETE" })).status).toBe(400);
  });

  it("lists lastUsedAt: null until used, then updates at most once a minute", async () => {
    const lastUsed = async () => (await t.tokens.list(DEFAULT_USER_ID))[0]?.lastUsedAt;
    expect(await lastUsed()).toBeNull();
    await t.request("/tasks");
    const first = new Date(clock).toISOString();
    expect(await lastUsed()).toBe(first);
    clock += 30_000;
    await t.request("/tasks");
    expect(await lastUsed()).toBe(first);
    clock += 31_000;
    await t.request("/tasks");
    expect(await lastUsed()).toBe(new Date(clock).toISOString());
    const body = (await (await t.request("/tokens")).json()) as { tokens: AccessToken[] };
    expect(body.tokens[0]?.lastUsedAt).toEqual(expect.any(String));
  });

  it("a failed last-used write does not reject a valid token", async () => {
    t.tokens.touch = async () => {
      throw new Error("db down");
    };
    expect((await t.request("/tasks")).status).toBe(200);
  });

  it("a revoked token gets 401 on the next request", async () => {
    const [record] = await t.tokens.list(DEFAULT_USER_ID);
    await t.tokens.revoke(DEFAULT_USER_ID, (record as AccessToken).id);
    expect((await t.request("/tasks")).status).toBe(401);
  });

  it("answers 503 when the database is down", async () => {
    t.tokens.setAvailable(false);
    expect((await t.request("/tokens")).status).toBe(503);
  });
});
