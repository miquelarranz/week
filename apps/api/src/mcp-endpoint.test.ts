import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { withMcp } from "./mcp-endpoint";
import { connectClient } from "./oauth-test-helpers";
import { createTaskService } from "./services/tasks";
import { MemoryTaskStore } from "./store/task-store.memory";
import { ALLOWED_EMAIL, BASE_URL, createTwoUserApp, OTHER_EMAIL } from "./test-helpers";
import { withWeb } from "./web";

const rpc = (method: string, params: unknown = {}, id = 1) => ({
  jsonrpc: "2.0",
  id,
  method,
  params,
});

const post = (token: string | undefined, body: unknown, extra: Record<string, string> = {}) => ({
  method: "POST",
  headers: {
    "content-type": "application/json",
    accept: "application/json, text/event-stream",
    ...(token ? { authorization: `Bearer ${token}` } : {}),
    ...extra,
  },
  body: typeof body === "string" ? body : JSON.stringify(body),
});

const call = (name: string, args: unknown = {}) => rpc("tools/call", { name, arguments: args });

async function toolText(res: Response): Promise<string> {
  const body = (await res.json()) as { result: { content: { text: string }[] } };
  return body.result.content.map((c) => c.text).join("\n");
}

let dir: string;
let t: Awaited<ReturnType<typeof createTwoUserApp>>;
let app: ReturnType<typeof withWeb>;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "week-mcp-"));
  mkdirSync(join(dir, "assets"));
  writeFileSync(join(dir, "index.html"), "<html>SPA</html>");
  t = await createTwoUserApp(createTaskService(new MemoryTaskStore()));
  // Same wiring as server.ts: /mcp first, then the web app around it.
  app = withWeb(withMcp(t.front, { publicUrl: BASE_URL }), dir);
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("/mcp", () => {
  it("lists tools and calls them with a valid token", async () => {
    const list = await app.request("/mcp", post(t.token, rpc("tools/list")));
    expect(list.status).toBe(200);
    const body = (await list.json()) as { result: { tools: { name: string }[] } };
    expect(body.result.tools.map((x) => x.name)).toContain("add_task");
  });

  it("is not swallowed by the SPA fallback, even for a browser navigation", async () => {
    const res = await app.request("/mcp", { headers: { accept: "text/html" } });
    expect(res.status).toBe(401);
    expect(await res.text()).not.toContain("SPA");
  });

  it("rejects requests without credentials, including GET", async () => {
    expect((await app.request("/mcp", post(undefined, rpc("tools/list")))).status).toBe(401);
    const get = await app.request("/mcp");
    expect(get.status).toBe(401);
    expect(get.headers.get("www-authenticate")).toContain("Bearer");
  });

  it("points the 401 at the protected resource metadata so connectors can sign in", async () => {
    const res = await app.request("/mcp", post(undefined, rpc("tools/list")));
    expect(res.status).toBe(401);
    const challenge = res.headers.get("www-authenticate") ?? "";
    expect(challenge).toContain(
      `resource_metadata="${BASE_URL}/.well-known/oauth-protected-resource"`,
    );
    expect(challenge).not.toContain("invalid_token");
    // The advertised document is served, through the web wrapper too.
    const meta = await app.request("/.well-known/oauth-protected-resource", {
      headers: { accept: "text/html" },
    });
    expect(await meta.json()).toMatchObject({ resource: `${BASE_URL}/mcp` });
    const bad = await app.request("/mcp", post("wk_oa_nope", rpc("tools/list")));
    expect(bad.headers.get("www-authenticate")).toContain('error="invalid_token"');
  });

  it("serves the OAuth endpoints before the SPA fallback", async () => {
    for (const path of ["/authorize", "/.well-known/oauth-authorization-server"]) {
      const res = await app.request(path, { headers: { accept: "text/html" } });
      expect(await res.text()).not.toContain("SPA");
    }
    const viaPrefix = await app.request("/api/.well-known/oauth-authorization-server");
    expect(viaPrefix.status).toBe(200);
  });

  it("accepts a connector (OAuth) token and scopes its tools to its user", async () => {
    const a = (await connectClient(app as never, t.auth, ALLOWED_EMAIL)).accessToken;
    const b = (await connectClient(app as never, t.auth, OTHER_EMAIL)).accessToken;
    await app.request("/mcp", post(a, call("add_task", { title: "Connector secret" })));
    const mine = await toolText(await app.request("/mcp", post(a, call("list_backlog"))));
    expect(mine).toContain("Connector secret");
    const theirs = await toolText(await app.request("/mcp", post(b, call("list_backlog"))));
    expect(theirs).not.toContain("Connector secret");
  });

  it("rejects an unknown or malformed token", async () => {
    expect((await app.request("/mcp", post("wk_nope", rpc("tools/list")))).status).toBe(401);
    expect((await app.request("/mcp", post("abc", rpc("tools/list")))).status).toBe(401);
  });

  it("scopes tools to the token's user (isolation)", async () => {
    await app.request("/mcp", post(t.token, call("add_task", { title: "A secret" })));
    const mine = await toolText(await app.request("/mcp", post(t.token, call("list_backlog"))));
    expect(mine).toContain("A secret");
    const theirs = await toolText(
      await app.request("/mcp", post(t.other.token, call("list_backlog"))),
    );
    expect(theirs).not.toContain("A secret");
  });

  it("rejects an oversized body with 413", async () => {
    const big = JSON.stringify(call("add_task", { title: "x".repeat(40 * 1024) }));
    const res = await app.request("/mcp", post(t.token, big));
    expect(res.status).toBe(413);
  });

  it("keeps serving the rest of the API and the web app", async () => {
    expect((await app.request("/health")).status).toBe(200);
    expect(
      (await app.request("/tasks", { headers: { authorization: `Bearer ${t.token}` } })).status,
    ).toBe(200);
    expect((await app.request("/capture", { headers: { accept: "text/html" } })).status).toBe(200);
  });
});

describe("/mcp rate limit", () => {
  it("answers 429 with retry-after once the limit is exceeded, per client, then recovers", async () => {
    let now = 1_000_000;
    const limited = withMcp(t.app, { limit: 2, windowMs: 60_000, now: () => now });
    const as = (ip: string) => ({
      ...post(t.token, rpc("tools/list")),
      headers: { ...post(t.token, {}).headers, "fly-client-ip": ip },
    });
    expect((await limited.request("/mcp", as("1.1.1.1"))).status).toBe(200);
    expect((await limited.request("/mcp", as("1.1.1.1"))).status).toBe(200);
    const blocked = await limited.request("/mcp", as("1.1.1.1"));
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get("retry-after"))).toBeGreaterThan(0);
    // Another client is not affected, and unauthenticated requests count too.
    expect((await limited.request("/mcp", as("2.2.2.2"))).status).toBe(200);
    now += 60_000;
    expect((await limited.request("/mcp", as("1.1.1.1"))).status).toBe(200);
  });

  it("does not rate limit other routes", async () => {
    const limited = withMcp(t.app, { limit: 1 });
    for (let i = 0; i < 3; i++) expect((await limited.request("/health")).status).toBe(200);
  });
});
