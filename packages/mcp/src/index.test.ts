import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { Task } from "@week/shared";
import { describe, expect, it, vi } from "vitest";
import { WeekApiError, WeekClient } from "./client";
import { createServer } from "./server";

const task = (over: Partial<Task>): Task => ({
  id: "11111111-1111-4111-8111-111111111111",
  title: "Buy milk",
  notes: "",
  quadrant: "do",
  plannedDate: null,
  status: "todo",
  position: 0,
  createdAt: "2026-12-01T10:00:00.000Z",
  updatedAt: "2026-12-01T10:00:00.000Z",
  ...over,
});

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const asFetch = (fn: unknown) => fn as typeof fetch;

async function connect(fetchFn: typeof fetch) {
  const client = new WeekClient({
    baseUrl: "http://api.test/",
    token: "wk_secret",
    fetch: fetchFn,
  });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await createServer(client).connect(a);
  const mcp = new Client({ name: "test", version: "0" });
  await mcp.connect(b);
  return mcp;
}

const textOf = (result: unknown) =>
  ((result as { content: { text: string }[] }).content[0] as { text: string }).text;

describe("tools", () => {
  it("lists add_task and list_backlog", async () => {
    const mcp = await connect(asFetch(vi.fn()));
    const { tools } = await mcp.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(["add_task", "list_backlog"]);
  });

  it("add_task posts with the bearer token", async () => {
    const fetchFn = vi.fn(async () => json(task({ title: "Call dentist" }), 201));
    const mcp = await connect(asFetch(fetchFn));
    const result = await mcp.callTool({ name: "add_task", arguments: { title: "Call dentist" } });
    expect(result.isError).toBeFalsy();
    expect(textOf(result)).toContain("Call dentist");
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("http://api.test/tasks");
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>).authorization).toBe("Bearer wk_secret");
    expect(JSON.parse(init.body as string)).toEqual({ title: "Call dentist", notes: "" });
  });

  it("add_task rejects an empty title without calling the API", async () => {
    const fetchFn = vi.fn();
    const mcp = await connect(asFetch(fetchFn));
    const result = await mcp.callTool({ name: "add_task", arguments: { title: "  " } });
    expect(result.isError).toBe(true);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("list_backlog shows only unplanned, not-done tasks", async () => {
    const fetchFn = vi.fn(async () =>
      json({
        tasks: [
          task({ title: "In backlog" }),
          task({ title: "Planned", plannedDate: "2026-12-03" }),
          task({ title: "Finished", status: "done" }),
        ],
      }),
    );
    const mcp = await connect(asFetch(fetchFn));
    const text = textOf(await mcp.callTool({ name: "list_backlog", arguments: {} }));
    expect(text).toContain("In backlog");
    expect(text).not.toContain("Planned");
    expect(text).not.toContain("Finished");
  });

  it("list_backlog says when empty", async () => {
    const mcp = await connect(asFetch(async () => json({ tasks: [] })));
    expect(textOf(await mcp.callTool({ name: "list_backlog", arguments: {} }))).toBe(
      "The backlog is empty.",
    );
  });
});

describe("failure paths", () => {
  it("revoked token gives a clear tool error", async () => {
    const mcp = await connect(
      asFetch(async () =>
        json({ error: "unauthorized", message: "invalid or revoked token" }, 401),
      ),
    );
    const result = await mcp.callTool({ name: "list_backlog", arguments: {} });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toMatch(/revoked/);
  });

  it("unreachable API gives a clear tool error", async () => {
    const mcp = await connect(
      asFetch(async () => {
        throw new TypeError("fetch failed");
      }),
    );
    const result = await mcp.callTool({ name: "add_task", arguments: { title: "x" } });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toMatch(/Cannot reach the Week API at http:\/\/api\.test/);
  });

  it("server errors surface the API message", async () => {
    const mcp = await connect(
      asFetch(async () => json({ error: "unavailable", message: "database down" }, 503)),
    );
    const result = await mcp.callTool({ name: "list_backlog", arguments: {} });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain("503");
    expect(textOf(result)).toContain("database down");
  });

  it("non-JSON success body is an error", async () => {
    const mcp = await connect(asFetch(async () => new Response("<html>", { status: 200 })));
    const result = await mcp.callTool({ name: "list_backlog", arguments: {} });
    expect(result.isError).toBe(true);
  });

  it("missing token fails at construction with a clear message", () => {
    expect(() => new WeekClient({ baseUrl: "http://x", token: undefined })).toThrow(
      /WEEK_API_TOKEN is not set/,
    );
    expect(() => new WeekClient({ baseUrl: "http://x", token: "  " })).toThrow(WeekApiError);
  });

  it("missing URL fails at construction", () => {
    expect(() => new WeekClient({ baseUrl: undefined, token: "wk_a" })).toThrow(/WEEK_API_URL/);
  });
});
