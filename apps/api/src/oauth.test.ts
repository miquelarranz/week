import { createHash, randomBytes } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { OAUTH_RETURN_COOKIE, SESSION_COOKIE } from "./handlers/require-auth";
import { createAuthService } from "./services/auth";
import { ACCESS_TTL_SECONDS, CODE_TTL_SECONDS, createOAuthService } from "./services/oauth";
import { createTaskService } from "./services/tasks";
import { MemoryTaskStore } from "./store/task-store.memory";
import {
  ALLOWED_EMAIL,
  BASE_URL,
  createTwoUserApp,
  OTHER_EMAIL,
  SESSION_TTL_SECONDS,
} from "./test-helpers";

const REDIRECT = "https://claude.ai/api/mcp/auth_callback";

let clock: number;
let t: Awaited<ReturnType<typeof createTwoUserApp>>;

beforeEach(async () => {
  clock = Date.parse("2026-12-04T10:00:00Z");
  t = await createTwoUserApp(createTaskService(new MemoryTaskStore()), () => clock);
});

/** The same stores with a shorter allowlist: what a restart with a smaller ALLOWED_EMAILS does. */
const shrunkAuth = () =>
  createAuthService(
    t.tokens,
    t.users,
    {
      allowedEmails: [ALLOWED_EMAIL],
      sessionSecret: "test-secret-test-secret-test-secret-1234",
      sessionTtlSeconds: SESSION_TTL_SECONDS,
      now: () => clock,
    },
    t.oauthStore,
  );

const pkce = () => {
  const verifier = randomBytes(32).toString("base64url");
  return { verifier, challenge: createHash("sha256").update(verifier).digest("base64url") };
};

const form = (body: Record<string, string>) => ({
  method: "POST",
  headers: { "content-type": "application/x-www-form-urlencoded" },
  body: new URLSearchParams(body).toString(),
});

async function register(redirectUris: string[] = [REDIRECT], name = "Claude") {
  const res = await t.front.request("/register", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ client_name: name, redirect_uris: redirectUris }),
  });
  return { res, body: (await res.json()) as Record<string, unknown> };
}

/** A session cookie for the signed-in user (A by default). */
async function sessionCookie(email = ALLOWED_EMAIL) {
  const user = await t.auth.signIn(email);
  if (!user) throw new Error("not allowed");
  return `${SESSION_COOKIE}=${t.auth.createSession(user)}`;
}

interface Flow {
  clientId: string;
  verifier: string;
  challenge: string;
  query: URLSearchParams;
}

async function startFlow(over: Record<string, string | undefined> = {}): Promise<Flow> {
  const clientId = (await register()).body.client_id as string;
  const { verifier, challenge } = pkce();
  const params: Record<string, string | undefined> = {
    client_id: clientId,
    redirect_uri: REDIRECT,
    response_type: "code",
    code_challenge: challenge,
    code_challenge_method: "S256",
    state: "xyz",
    ...over,
  };
  const query = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined) query.set(k, v);
  return { clientId, verifier, challenge, query };
}

const hiddenFields = (html: string) =>
  Object.fromEntries(
    [...html.matchAll(/<input type="hidden" name="(\w+)" value="([^"]*)">/g)].map((m) => [
      m[1] as string,
      m[2] as string,
    ]),
  );

/** Signs in, approves on the consent page and returns the authorization code. */
async function approve(flow: Flow, email = ALLOWED_EMAIL): Promise<string> {
  const cookie = await sessionCookie(email);
  const consent = await t.front.request(`/authorize?${flow.query}`, { headers: { cookie } });
  expect(consent.status).toBe(200);
  const fields = hiddenFields(await consent.text());
  const res = await t.front.request("/authorize", {
    ...form({ ...fields, decision: "approve" }),
    headers: { cookie, "content-type": "application/x-www-form-urlencoded" },
  });
  expect(res.status).toBe(302);
  const location = new URL(res.headers.get("location") as string);
  expect(location.origin + location.pathname).toBe(REDIRECT);
  expect(location.searchParams.get("state")).toBe(flow.query.get("state"));
  return location.searchParams.get("code") as string;
}

const exchange = (flow: Flow, code: string, over: Record<string, string> = {}) =>
  t.front.request(
    "/token",
    form({
      grant_type: "authorization_code",
      client_id: flow.clientId,
      code,
      redirect_uri: REDIRECT,
      code_verifier: flow.verifier,
      ...over,
    }),
  );

interface Tokens {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  token_type: string;
}

async function connect(email = ALLOWED_EMAIL) {
  const flow = await startFlow();
  const res = await exchange(flow, await approve(flow, email));
  expect(res.status).toBe(200);
  return { flow, tokens: (await res.json()) as Tokens };
}

const bearer = (token: string) => ({ headers: { authorization: `Bearer ${token}` } });
const refresh = (flow: Flow, token: string) =>
  t.front.request(
    "/token",
    form({ grant_type: "refresh_token", client_id: flow.clientId, refresh_token: token }),
  );
const errorOf = async (res: Response) => ((await res.json()) as { error: string }).error;

describe("discovery", () => {
  it("serves the protected resource metadata for the MCP URL", async () => {
    for (const path of [
      "/.well-known/oauth-protected-resource",
      "/.well-known/oauth-protected-resource/mcp",
    ]) {
      const res = await t.front.request(path);
      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({
        resource: `${BASE_URL}/mcp`,
        authorization_servers: [BASE_URL],
      });
    }
  });

  it("serves the authorization server metadata: S256 only, public clients, registration", async () => {
    const res = await t.front.request("/.well-known/oauth-authorization-server");
    expect(await res.json()).toMatchObject({
      issuer: BASE_URL,
      authorization_endpoint: `${BASE_URL}/authorize`,
      token_endpoint: `${BASE_URL}/token`,
      registration_endpoint: `${BASE_URL}/register`,
      code_challenge_methods_supported: ["S256"],
      token_endpoint_auth_methods_supported: ["none"],
    });
  });
});

describe("POST /register", () => {
  it("registers a public client with a claude.ai callback or a loopback URI", async () => {
    const { res, body } = await register([REDIRECT, "http://localhost:3118/callback"]);
    expect(res.status).toBe(201);
    expect(body).toMatchObject({
      client_name: "Claude",
      token_endpoint_auth_method: "none",
      redirect_uris: [REDIRECT, "http://localhost:3118/callback"],
    });
    expect(typeof body.client_id).toBe("string");
  });

  it.each([
    ["plain http", ["http://example.com/cb"]],
    ["a fragment", ["https://example.com/cb#x"]],
    ["a custom scheme", ["myapp://cb"]],
    ["not a URL", ["nope"]],
    ["none at all", []],
    ["too many", Array.from({ length: 6 }, (_, i) => `https://example.com/${i}`)],
  ])("rejects redirect URIs with %s", async (_, uris) => {
    const { res, body } = await register(uris);
    expect(res.status).toBe(400);
    expect(body.error).toBe("invalid_redirect_uri");
  });

  it("rejects a confidential client and a body that is not JSON", async () => {
    const confidential = await t.front.request("/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        redirect_uris: [REDIRECT],
        token_endpoint_auth_method: "client_secret_basic",
      }),
    });
    expect(confidential.status).toBe(400);
    expect(await errorOf(confidential)).toBe("invalid_client_metadata");
    const text = await t.front.request("/register", { method: "POST", body: "nope" });
    expect(text.status).toBe(400);
  });

  it("rate limits per client", async () => {
    let last = 0;
    for (let i = 0; i < 21; i++) last = (await register()).res.status;
    expect(last).toBe(429);
  });
});

describe("GET /authorize", () => {
  it("never redirects for an unknown client or an unregistered redirect URI", async () => {
    const unknown = await startFlow({ client_id: "01900000-0000-7000-8000-00000000dead" });
    const res = await t.front.request(`/authorize?${unknown.query}`);
    expect(res.status).toBe(400);
    expect(res.headers.get("location")).toBeNull();

    const bad = await startFlow({ redirect_uri: "https://evil.example/cb" });
    const res2 = await t.front.request(`/authorize?${bad.query}`);
    expect(res2.status).toBe(400);
    expect(res2.headers.get("location")).toBeNull();

    const notUuid = await startFlow({ client_id: "nope" });
    expect((await t.front.request(`/authorize?${notUuid.query}`)).status).toBe(400);
  });

  it("reports PKCE and parameter errors to the registered redirect URI", async () => {
    for (const [over, error] of [
      [{ code_challenge: undefined }, "invalid_request"],
      [{ code_challenge_method: "plain" }, "invalid_request"],
      [{ code_challenge_method: undefined }, "invalid_request"],
      [{ response_type: "token" }, "unsupported_response_type"],
      [{ resource: "https://other.example/mcp" }, "invalid_target"],
    ] as const) {
      const flow = await startFlow(over);
      const res = await t.front.request(`/authorize?${flow.query}`);
      expect(res.status).toBe(302);
      const location = new URL(res.headers.get("location") as string);
      expect(location.searchParams.get("error")).toBe(error);
      expect(location.searchParams.get("state")).toBe("xyz");
    }
  });

  it("sends a signed-out visitor through the Google sign-in and resumes afterwards", async () => {
    const flow = await startFlow({ resource: `${BASE_URL}/mcp` });
    const res = await t.front.request(`/authorize?${flow.query}`);
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/auth/login");
    const returnCookie = /week_oauth_return=([^;]+)/.exec(res.headers.get("set-cookie") ?? "")?.[1];
    expect(returnCookie).toBeTruthy();

    // Google sends the browser to /auth/callback with the state cookie from /auth/login.
    const login = await t.front.request("/auth/login");
    const state = /week_oauth_state=([^;]+)/.exec(login.headers.get("set-cookie") ?? "")?.[1];
    const callback = await t.front.request(`/auth/callback?code=g&state=${state}`, {
      headers: { cookie: `week_oauth_state=${state}; ${OAUTH_RETURN_COOKIE}=${returnCookie}` },
    });
    expect(callback.status).toBe(302);
    expect(callback.headers.get("location")).toBe(`/authorize?${flow.query}`);
    expect(callback.headers.get("set-cookie")).toContain(SESSION_COOKIE);
  });

  it("does not resume for a Google account that is not on the allowlist", async () => {
    const flow = await startFlow();
    const first = await t.front.request(`/authorize?${flow.query}`);
    const returnCookie = /week_oauth_return=([^;]+)/.exec(
      first.headers.get("set-cookie") ?? "",
    )?.[1];
    t.google.profile = { email: "stranger@example.com", emailVerified: true };
    const login = await t.front.request("/auth/login");
    const state = /week_oauth_state=([^;]+)/.exec(login.headers.get("set-cookie") ?? "")?.[1];
    const callback = await t.front.request(`/auth/callback?code=g&state=${state}`, {
      headers: { cookie: `week_oauth_state=${state}; ${OAUTH_RETURN_COOKIE}=${returnCookie}` },
    });
    expect(callback.headers.get("location")).toBe("/?signin=not_allowed");
    expect(callback.headers.get("set-cookie") ?? "").not.toContain(`${SESSION_COOKIE}=ey`);
    expect(await t.auth.signIn("stranger@example.com")).toBeNull();
  });

  it("ignores a tampered or expired resume cookie", async () => {
    const flow = await startFlow();
    const first = await t.front.request(`/authorize?${flow.query}`);
    const returnCookie = /week_oauth_return=([^;]+)/.exec(
      first.headers.get("set-cookie") ?? "",
    )?.[1];
    const login = await t.front.request("/auth/login");
    const state = /week_oauth_state=([^;]+)/.exec(login.headers.get("set-cookie") ?? "")?.[1];
    clock += 11 * 60_000;
    const callback = await t.front.request(`/auth/callback?code=g&state=${state}`, {
      headers: { cookie: `week_oauth_state=${state}; ${OAUTH_RETURN_COOKIE}=${returnCookie}` },
    });
    expect(callback.headers.get("location")).toBe("/");
  });

  it("names the client and escapes it on the consent page", async () => {
    const clientId = (await register([REDIRECT], "<script>alert(1)</script>")).body
      .client_id as string;
    const { challenge } = pkce();
    const query = new URLSearchParams({
      client_id: clientId,
      redirect_uri: REDIRECT,
      response_type: "code",
      code_challenge: challenge,
      code_challenge_method: "S256",
    });
    const res = await t.front.request(`/authorize?${query}`, {
      headers: { cookie: await sessionCookie() },
    });
    const html = await res.text();
    expect(html).toContain("&#60;script&#62;");
    expect(html).not.toContain("<script>");
    expect(html).toContain(ALLOWED_EMAIL);
    expect(html).toContain("claude.ai");
    expect(res.headers.get("x-frame-options")).toBe("DENY");
  });
});

describe("POST /authorize", () => {
  it("denies: redirects with access_denied and no code", async () => {
    const flow = await startFlow();
    const cookie = await sessionCookie();
    const consent = await t.front.request(`/authorize?${flow.query}`, { headers: { cookie } });
    const res = await t.front.request("/authorize", {
      ...form({ ...hiddenFields(await consent.text()), decision: "deny" }),
      headers: { cookie, "content-type": "application/x-www-form-urlencoded" },
    });
    const location = new URL(res.headers.get("location") as string);
    expect(location.searchParams.get("error")).toBe("access_denied");
    expect(location.searchParams.get("code")).toBeNull();
  });

  it("refuses without a session, with a missing or foreign CSRF value, or from another origin", async () => {
    const flow = await startFlow();
    const cookie = await sessionCookie();
    const consent = await t.front.request(`/authorize?${flow.query}`, { headers: { cookie } });
    const fields = hiddenFields(await consent.text());
    const post = (extra: Record<string, string>, headers: Record<string, string>) =>
      t.front.request("/authorize", {
        ...form({ ...fields, decision: "approve", ...extra }),
        headers: { "content-type": "application/x-www-form-urlencoded", ...headers },
      });

    expect((await post({}, {})).status).toBe(403);
    expect((await post({ csrf: "" }, { cookie })).status).toBe(403);
    expect((await post({}, { cookie: await sessionCookie(OTHER_EMAIL) })).status).toBe(403);
    expect((await post({}, { cookie, origin: "https://evil.example" })).status).toBe(403);
    expect((await post({}, { cookie, origin: BASE_URL })).status).toBe(302);
  });

  it("serves the consent page with a same-origin referrer policy so the browser sends the Origin header", async () => {
    const flow = await startFlow();
    const cookie = await sessionCookie();
    const consent = await t.front.request(`/authorize?${flow.query}`, { headers: { cookie } });
    expect(consent.headers.get("referrer-policy")).toBe("same-origin");
  });

  it("completes approve and deny with the headers Chrome sends on the consent form", async () => {
    const browser = (cookie: string) => ({
      cookie,
      "content-type": "application/x-www-form-urlencoded",
      origin: BASE_URL,
      referer: `${BASE_URL}/authorize`,
      "sec-fetch-site": "same-origin",
      "sec-fetch-mode": "navigate",
    });
    for (const decision of ["approve", "deny"]) {
      const flow = await startFlow();
      const cookie = await sessionCookie();
      const consent = await t.front.request(`/authorize?${flow.query}`, { headers: { cookie } });
      const res = await t.front.request("/authorize", {
        ...form({ ...hiddenFields(await consent.text()), decision }),
        headers: browser(cookie),
      });
      expect(res.status).toBe(302);
      const location = new URL(res.headers.get("location") as string);
      expect(location.searchParams.has("code")).toBe(decision === "approve");
      expect(location.searchParams.get("error")).toBe(
        decision === "approve" ? null : "access_denied",
      );
    }
  });

  it("refuses an opaque Origin and an expired session on submit", async () => {
    const flow = await startFlow();
    const cookie = await sessionCookie();
    const consent = await t.front.request(`/authorize?${flow.query}`, { headers: { cookie } });
    const fields = { ...hiddenFields(await consent.text()), decision: "approve" };
    const post = (headers: Record<string, string>) =>
      t.front.request("/authorize", {
        ...form(fields),
        headers: { "content-type": "application/x-www-form-urlencoded", ...headers },
      });
    expect((await post({ cookie, origin: "null" })).status).toBe(403);
    expect((await post({ origin: BASE_URL })).status).toBe(403);
  });

  it("revalidates the redirect URI on submit", async () => {
    const flow = await startFlow();
    const cookie = await sessionCookie();
    const consent = await t.front.request(`/authorize?${flow.query}`, { headers: { cookie } });
    const res = await t.front.request("/authorize", {
      ...form({
        ...hiddenFields(await consent.text()),
        redirect_uri: "https://evil.example/cb",
        decision: "approve",
      }),
      headers: { cookie, "content-type": "application/x-www-form-urlencoded" },
    });
    expect(res.status).toBe(400);
    expect(res.headers.get("location")).toBeNull();
  });
});

describe("POST /token: authorization code", () => {
  it("issues short-lived tokens that work on the REST API and /mcp as that user", async () => {
    const { tokens } = await connect();
    expect(tokens.token_type).toBe("Bearer");
    expect(tokens.expires_in).toBe(ACCESS_TTL_SECONDS);
    expect(tokens.access_token.startsWith("wk_oa_")).toBe(true);
    expect((await t.app.request("/me", bearer(tokens.access_token))).status).toBe(200);
    const created = await t.app.request("/tasks", {
      method: "POST",
      headers: {
        authorization: `Bearer ${tokens.access_token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ title: "from claude.ai" }),
    });
    expect(created.status).toBe(201);
    const mine = (await (await t.request("/tasks")).json()) as { tasks: { title: string }[] };
    expect(mine.tasks.map((x) => x.title)).toEqual(["from claude.ai"]);
  });

  it("stores only hashes of codes and tokens", async () => {
    const { tokens } = await connect();
    const stored = JSON.stringify(t.oauthStore, (_, v) => (v instanceof Map ? [...v] : v));
    expect(stored).not.toContain(tokens.access_token);
    expect(stored).not.toContain(tokens.refresh_token);
  });

  it("refuses a wrong PKCE verifier, and the code is then spent", async () => {
    const flow = await startFlow();
    const code = await approve(flow);
    const wrong = await exchange(flow, code, { code_verifier: pkce().verifier });
    expect(wrong.status).toBe(400);
    expect(await errorOf(wrong)).toBe("invalid_grant");
    expect(await errorOf(await exchange(flow, code))).toBe("invalid_grant");
  });

  it("refuses a missing verifier", async () => {
    const flow = await startFlow();
    const res = await exchange(flow, await approve(flow), { code_verifier: "" });
    expect(await errorOf(res)).toBe("invalid_request");
  });

  it("refuses a reused code and revokes the tokens it produced", async () => {
    const flow = await startFlow();
    const code = await approve(flow);
    const first = (await (await exchange(flow, code)).json()) as Tokens;
    expect((await t.app.request("/me", bearer(first.access_token))).status).toBe(200);
    const again = await exchange(flow, code);
    expect(await errorOf(again)).toBe("invalid_grant");
    expect((await t.app.request("/me", bearer(first.access_token))).status).toBe(401);
    expect((await refresh(flow, first.refresh_token)).status).toBe(400);
  });

  it("refuses an expired code", async () => {
    const flow = await startFlow();
    const code = await approve(flow);
    clock += (CODE_TTL_SECONDS + 1) * 1000;
    expect(await errorOf(await exchange(flow, code))).toBe("invalid_grant");
  });

  it("refuses an unknown code, another redirect URI and another client's code", async () => {
    const flow = await startFlow();
    expect(await errorOf(await exchange(flow, "nope"))).toBe("invalid_grant");
    const code = await approve(flow);
    expect(await errorOf(await exchange(flow, code, { redirect_uri: "https://x.example/" }))).toBe(
      "invalid_grant",
    );
    const flow2 = await startFlow();
    const code2 = await approve(flow2);
    expect(await errorOf(await exchange(flow, code2, { client_id: flow.clientId }))).toBe(
      "invalid_grant",
    );
  });

  it("refuses an unknown client, a missing client and an unsupported grant", async () => {
    const flow = await startFlow();
    const unknown = await exchange(flow, "x", {
      client_id: "01900000-0000-7000-8000-00000000dead",
    });
    expect(unknown.status).toBe(401);
    expect(await errorOf(unknown)).toBe("invalid_client");
    expect((await exchange(flow, "x", { client_id: "" })).status).toBe(400);
    const grant = await t.front.request(
      "/token",
      form({ grant_type: "password", client_id: flow.clientId }),
    );
    expect(await errorOf(grant)).toBe("unsupported_grant_type");
  });

  it("does not issue tokens once the user left the allowlist", async () => {
    const flow = await startFlow();
    const code = await approve(flow, OTHER_EMAIL);
    const shrunk = shrunkAuth();
    const oauth = createOAuthService(t.oauthStore, shrunk, {
      resource: `${BASE_URL}/mcp`,
      now: () => clock,
    });
    await expect(
      oauth.exchangeCode({
        clientId: flow.clientId,
        code,
        redirectUri: REDIRECT,
        codeVerifier: flow.verifier,
      }),
    ).rejects.toMatchObject({ code: "invalid_grant" });
  });

  it("rate limits the token endpoint", async () => {
    const flow = await startFlow();
    let last = 0;
    for (let i = 0; i < 61; i++) last = (await exchange(flow, "nope")).status;
    expect(last).toBe(429);
  });

  it("sends no-store on token responses", async () => {
    const flow = await startFlow();
    const res = await exchange(flow, await approve(flow));
    expect(res.headers.get("cache-control")).toBe("no-store");
  });
});

describe("access token lifetime and scope", () => {
  it("expires after an hour", async () => {
    const { tokens } = await connect();
    clock += (ACCESS_TTL_SECONDS - 1) * 1000;
    expect((await t.app.request("/me", bearer(tokens.access_token))).status).toBe(200);
    clock += 2000;
    expect((await t.app.request("/me", bearer(tokens.access_token))).status).toBe(401);
  });

  it("is limited to the calls the MCP tools make", async () => {
    const { tokens } = await connect();
    const call = (method: string, path: string) =>
      Promise.resolve(t.app.request(path, { method, ...bearer(tokens.access_token) })).then(
        (r) => r.status,
      );
    expect(await call("POST", "/tokens")).toBe(403);
    expect(await call("GET", "/tokens")).toBe(403);
    expect(await call("GET", "/oauth/grants")).toBe(403);
    expect(await call("DELETE", "/oauth/grants/01900000-0000-7000-8000-00000000dead")).toBe(403);
    expect(await call("PATCH", "/me")).toBe(403);
    expect(await call("GET", "/auth/me")).toBe(403);
    expect(await call("GET", "/openapi.json")).toBe(403);
    expect(await call("GET", "/tasks")).toBe(200);
    expect(await call("GET", "/tasks/archived")).toBe(200);
    // allowed through the scope check: an unknown id is a 404, not a 403
    expect(await call("POST", "/tasks/01900000-0000-7000-8000-00000000dead/restore")).toBe(404);
    // the move, edit, delete, status and reorder tools (MIQ-69)
    const dead = "/tasks/01900000-0000-7000-8000-00000000dead";
    expect(await call("DELETE", dead)).toBe(404);
    expect(await call("PATCH", dead)).not.toBe(403);
    expect(await call("PATCH", `${dead}/status`)).not.toBe(403);
    expect(await call("PUT", `${dead}/quadrant`)).not.toBe(403);
    expect(await call("PUT", `${dead}/position`)).not.toBe(403);
    expect(await call("POST", "/tasks/01900000-0000-7000-8000-00000000dead/archive")).toBe(403);
  });

  it("stops working, and cannot be refreshed, when the user leaves the allowlist", async () => {
    const { flow, tokens } = await connect(OTHER_EMAIL);
    expect((await t.auth.verifyToken(tokens.access_token))?.user.email).toBe(OTHER_EMAIL);
    const shrunk = shrunkAuth();
    expect(await shrunk.verifyToken(tokens.access_token)).toBeNull();
    const oauth = createOAuthService(t.oauthStore, shrunk, {
      resource: `${BASE_URL}/mcp`,
      now: () => clock,
    });
    await expect(
      oauth.refresh({ clientId: flow.clientId, refreshToken: tokens.refresh_token }),
    ).rejects.toMatchObject({ code: "invalid_grant" });
  });
});

describe("POST /token: refresh", () => {
  it("rotates: the new pair works, the old refresh token does not", async () => {
    const { flow, tokens } = await connect();
    const res = await refresh(flow, tokens.refresh_token);
    expect(res.status).toBe(200);
    const next = (await res.json()) as Tokens;
    expect(next.access_token).not.toBe(tokens.access_token);
    expect(next.refresh_token).not.toBe(tokens.refresh_token);
    expect((await t.app.request("/me", bearer(next.access_token))).status).toBe(200);
    expect((await refresh(flow, next.refresh_token)).status).toBe(200);
  });

  it("treats a reused refresh token as theft and revokes the whole grant", async () => {
    const { flow, tokens } = await connect();
    const next = (await (await refresh(flow, tokens.refresh_token)).json()) as Tokens;
    const replay = await refresh(flow, tokens.refresh_token);
    expect(replay.status).toBe(400);
    expect(await errorOf(replay)).toBe("invalid_grant");
    expect((await t.app.request("/me", bearer(next.access_token))).status).toBe(401);
    expect((await refresh(flow, next.refresh_token)).status).toBe(400);
  });

  it("refuses unknown, expired, foreign-client and malformed refresh tokens", async () => {
    const { flow, tokens } = await connect();
    expect(await errorOf(await refresh(flow, "wk_or_nope"))).toBe("invalid_grant");
    expect(await errorOf(await refresh(flow, "garbage"))).toBe("invalid_grant");
    const other = await startFlow();
    expect(await errorOf(await refresh(other, tokens.refresh_token))).toBe("invalid_grant");
    clock += 31 * 24 * 3600 * 1000;
    expect(await errorOf(await refresh(flow, tokens.refresh_token))).toBe("invalid_grant");
  });
});

describe("revoking a connector", () => {
  it("lists grants, and deleting one kills its access and refresh tokens", async () => {
    const { flow, tokens } = await connect();
    const list = (await (await t.request("/oauth/grants")).json()) as {
      grants: { id: string; clientName: string }[];
    };
    expect(list.grants).toHaveLength(1);
    expect(list.grants[0]?.clientName).toBe("Claude");
    const del = await t.request(`/oauth/grants/${list.grants[0]?.id}`, { method: "DELETE" });
    expect(del.status).toBe(204);
    expect((await t.app.request("/me", bearer(tokens.access_token))).status).toBe(401);
    expect((await refresh(flow, tokens.refresh_token)).status).toBe(400);
    const after = (await (await t.request("/oauth/grants")).json()) as { grants: unknown[] };
    expect(after.grants).toEqual([]);
  });
});

describe("personal access tokens", () => {
  it("keep working next to connector tokens", async () => {
    await connect();
    expect((await t.request("/tasks")).status).toBe(200);
    expect((await t.request("/tokens")).status).toBe(200);
    const created = await t.request("/tokens", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "cli" }),
    });
    expect(created.status).toBe(201);
  });

  it("are not accepted at the connector token endpoint as refresh tokens", async () => {
    const flow = await startFlow();
    expect(await errorOf(await refresh(flow, t.token))).toBe("invalid_grant");
  });
});
