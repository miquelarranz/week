import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { describe, expect, it, vi } from "vitest";
import { createHttpHandler } from "./http";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const ME = { id: "u", email: "a@b.c", name: "a", timezone: "Europe/Madrid", theme: "original" };

function upstream(valid = "wk_good") {
  return vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    const auth = new Headers(init?.headers).get("authorization");
    if (auth !== `Bearer ${valid}`) return json({ message: "no" }, 401);
    if (String(url).endsWith("/me")) return json(ME);
    if (String(url).endsWith("/spaces")) return json({ spaces: [] });
    return json({ tasks: [] });
  });
}

const handler = (fetchFn: ReturnType<typeof upstream>) =>
  createHttpHandler({ baseUrl: "http://api.test", fetch: fetchFn as unknown as typeof fetch });

const post = (headers: Record<string, string>, body: unknown) =>
  new Request("http://mcp.test/mcp", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      ...headers,
    },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

describe("http transport", () => {
  it("lists and calls tools with a valid token, as that token's user", async () => {
    const fetchFn = upstream();
    const h = handler(fetchFn);
    const client = new Client({ name: "t", version: "0" });
    await client.connect(
      new StreamableHTTPClientTransport(new URL("http://mcp.test/mcp"), {
        requestInit: { headers: { authorization: "Bearer wk_good" } },
        fetch: ((u: string | URL, init?: RequestInit) => h(new Request(u, init))) as typeof fetch,
      }),
    );
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name)).toContain("list_backlog");
    const result = await client.callTool({ name: "list_backlog", arguments: {} });
    expect(result.isError).toBeFalsy();
    for (const call of fetchFn.mock.calls) {
      expect(new Headers(call[1]?.headers).get("authorization")).toBe("Bearer wk_good");
    }
  });

  it.each([
    ["missing", {}],
    ["wrong prefix", { authorization: "Bearer abc" }],
    ["not bearer", { authorization: "Basic wk_good" }],
  ])("401 for %s token", async (_n, headers) => {
    const fetchFn = upstream();
    const res = await handler(fetchFn)(post(headers, {}));
    expect(res.status).toBe(401);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("points a 401 at the protected resource metadata when one is configured", async () => {
    const h = createHttpHandler({
      baseUrl: "http://api.test",
      fetch: upstream() as unknown as typeof fetch,
      resourceMetadataUrl: "https://mcp.test/.well-known/oauth-protected-resource",
    });
    const missing = await h(post({}, {}));
    expect(missing.headers.get("www-authenticate")).toBe(
      'Bearer realm="week", resource_metadata="https://mcp.test/.well-known/oauth-protected-resource"',
    );
    const revoked = await h(post({ authorization: "Bearer wk_revoked" }, {}));
    expect(revoked.headers.get("www-authenticate")).toBe(
      'Bearer realm="week", error="invalid_token", resource_metadata="https://mcp.test/.well-known/oauth-protected-resource"',
    );
    // Without the option the challenge stays as before.
    const plain = await handler(upstream())(post({}, {}));
    expect(plain.headers.get("www-authenticate")).toBe('Bearer realm="week"');
  });

  it("401 for an invalid or revoked token, without echoing it", async () => {
    const res = await handler(upstream())(post({ authorization: "Bearer wk_revoked" }, {}));
    expect(res.status).toBe(401);
    expect(await res.text()).not.toContain("wk_revoked");
  });

  it("400 for a malformed request", async () => {
    const res = await handler(upstream())(post({ authorization: "Bearer wk_good" }, "{nope"));
    expect(res.status).toBe(400);
  });

  it("502 when the API is down", async () => {
    const fetchFn = vi.fn(async () => {
      throw new Error("down");
    });
    const res = await createHttpHandler({
      baseUrl: "http://api.test",
      fetch: fetchFn as unknown as typeof fetch,
    })(post({ authorization: "Bearer wk_good" }, {}));
    expect(res.status).toBe(502);
  });

  it("returns upstream tool failures as tool errors", async () => {
    const fetchFn = vi.fn(async (url: string | URL | Request) =>
      String(url).endsWith("/me") ? json(ME) : json({ message: "boom" }, 500),
    );
    const h = createHttpHandler({
      baseUrl: "http://api.test",
      fetch: fetchFn as unknown as typeof fetch,
    });
    const res = await h(
      post(
        { authorization: "Bearer wk_good" },
        {
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: { name: "list_backlog", arguments: {} },
        },
      ),
    );
    const body = JSON.parse(await res.text());
    expect(body.result.isError).toBe(true);
  });
});
