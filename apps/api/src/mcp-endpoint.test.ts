import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { withMcp } from "./mcp-endpoint";
import { createTaskService } from "./services/tasks";
import { MemoryTaskStore } from "./store/task-store.memory";
import { createTwoUserApp } from "./test-helpers";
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
  app = withWeb(withMcp(t.app), dir);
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
