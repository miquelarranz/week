import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { Task } from "@week/shared";
import { describe, expect, it, vi } from "vitest";
import { WeekApiError, WeekClient } from "./client";
import { createServer } from "./server";
import { withSpaces } from "./test-helpers";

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
  spaceId: "01900000-0000-7000-8000-0000000000e1",
  archivedAt: null,
  ...over,
});

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const ME = {
  id: "user-1",
  email: "me@example.com",
  name: "me",
  timezone: "Europe/Madrid",
  theme: "original",
};
const asFetch = (fn: unknown) => fn as typeof fetch;

async function connect(fetchFn: typeof fetch) {
  const client = new WeekClient({
    baseUrl: "http://api.test/",
    token: "wk_secret",
    fetch: withSpaces(fetchFn),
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
    expect(tools.map((t) => t.name).sort()).toEqual([
      "add_task",
      "change_quadrant",
      "complete_task",
      "delete_task",
      "edit_task",
      "list_archived",
      "list_backlog",
      "list_matrix",
      "list_spaces",
      "list_today",
      "list_week",
      "move_to_space",
      "plan_task",
      "reorder_task",
      "restore_task",
      "set_status",
    ]);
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

const ID = "11111111-1111-4111-8111-111111111111";

describe("plan and complete", () => {
  it("plan_task puts the date to the API", async () => {
    const fetchFn = vi.fn(async () => json(task({ plannedDate: "2099-01-05" })));
    const mcp = await connect(asFetch(fetchFn));
    const result = await mcp.callTool({
      name: "plan_task",
      arguments: { id: ID, date: "2099-01-05" },
    });
    expect(result.isError).toBeFalsy();
    expect(textOf(result)).toContain("2099-01-05");
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`http://api.test/tasks/${ID}/planned-date`);
    expect(init.method).toBe("PUT");
    expect(JSON.parse(init.body as string)).toEqual({ plannedDate: "2099-01-05" });
  });

  it("plan_task rejects an invalid date without calling the API", async () => {
    const fetchFn = vi.fn();
    const mcp = await connect(asFetch(fetchFn));
    for (const date of ["monday", "2026-02-30"]) {
      const result = await mcp.callTool({ name: "plan_task", arguments: { id: ID, date } });
      expect(result.isError).toBe(true);
    }
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("plan_task surfaces a past date and an unknown task", async () => {
    const past = await connect(
      asFetch(async () => json({ error: "planned_in_past", message: "date is in the past" }, 422)),
    );
    const r1 = await past.callTool({
      name: "plan_task",
      arguments: { id: ID, date: "2020-01-01" },
    });
    expect(r1.isError).toBe(true);
    expect(textOf(r1)).toContain("in the past");
    const missing = await connect(
      asFetch(async () => json({ error: "task_not_found", message: "task not found" }, 404)),
    );
    const r2 = await missing.callTool({
      name: "plan_task",
      arguments: { id: ID, date: "2099-01-05" },
    });
    expect(r2.isError).toBe(true);
    expect(textOf(r2)).toContain("404");
  });

  it("list_today shows only today's open tasks", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-02T10:00:00Z"));
    try {
      const mcp = await connect(
        asFetch(async (url: string) =>
          url.endsWith("/me")
            ? json(ME)
            : json({
                tasks: [
                  task({ title: "Today one", plannedDate: "2026-12-02" }),
                  task({ title: "Today done", plannedDate: "2026-12-02", status: "done" }),
                  task({ title: "Tomorrow", plannedDate: "2026-12-03" }),
                  task({ title: "Backlog" }),
                ],
              }),
        ),
      );
      const text = textOf(await mcp.callTool({ name: "list_today", arguments: {} }));
      expect(text).toContain("Today one");
      expect(text).not.toMatch(/Today done|Tomorrow|Backlog/);
    } finally {
      vi.useRealTimers();
    }
  });

  it("list_today uses the user's timezone", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-02T23:30:00Z"));
    try {
      const mcp = await connect(
        asFetch(async (url: string) =>
          url.endsWith("/me")
            ? json({ ...ME, timezone: "America/Los_Angeles" })
            : json({ tasks: [task({ title: "LA day", plannedDate: "2026-12-02" })] }),
        ),
      );
      expect(textOf(await mcp.callTool({ name: "list_today", arguments: {} }))).toContain("LA day");
    } finally {
      vi.useRealTimers();
    }
  });

  it("list_today fails clearly when the settings cannot be read", async () => {
    const mcp = await connect(
      asFetch(async () =>
        json({ error: "unauthorized", message: "invalid or revoked token" }, 401),
      ),
    );
    const result = await mcp.callTool({ name: "list_today", arguments: {} });
    expect(result.isError).toBe(true);
  });

  it("list_today says when empty", async () => {
    const mcp = await connect(
      asFetch(async (url: string) => (url.endsWith("/me") ? json(ME) : json({ tasks: [] }))),
    );
    expect(textOf(await mcp.callTool({ name: "list_today", arguments: {} }))).toBe(
      "Nothing is planned for today.",
    );
  });

  it("complete_task sets the status to done", async () => {
    const fetchFn = vi.fn(async () => json(task({ status: "done" })));
    const mcp = await connect(asFetch(fetchFn));
    const result = await mcp.callTool({ name: "complete_task", arguments: { id: ID } });
    expect(textOf(result)).toContain("Completed: Buy milk");
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`http://api.test/tasks/${ID}/status`);
    expect(init.method).toBe("PATCH");
    expect(JSON.parse(init.body as string)).toEqual({ status: "done" });
  });

  it("complete_task fails clearly for an unknown task and a bad id", async () => {
    const missing = await connect(
      asFetch(async () => json({ error: "task_not_found", message: "task not found" }, 404)),
    );
    const r1 = await missing.callTool({ name: "complete_task", arguments: { id: ID } });
    expect(r1.isError).toBe(true);
    expect(textOf(r1)).toContain("task not found");

    const fetchFn = vi.fn();
    const bad = await connect(asFetch(fetchFn));
    const r2 = await bad.callTool({ name: "complete_task", arguments: { id: "nope" } });
    expect(r2.isError).toBe(true);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("a revoked token is a clear error on every new tool", async () => {
    const mcp = await connect(
      asFetch(async () => json({ error: "unauthorized", message: "revoked" }, 401)),
    );
    for (const [name, args] of [
      ["complete_task", { id: ID }],
      ["plan_task", { id: ID, date: "2099-01-05" }],
      ["list_today", {}],
      ["list_archived", {}],
      ["restore_task", { id: ID }],
    ] as const) {
      const r = await mcp.callTool({ name, arguments: args });
      expect(r.isError).toBe(true);
      expect(textOf(r)).toMatch(/revoked/);
    }
  });
});

describe("archive", () => {
  it("list_archived lists the archive from GET /tasks/archived", async () => {
    const fetchFn = vi.fn(async () =>
      json({ tasks: [task({ status: "done", archivedAt: "2026-12-02T10:00:00.000Z" })] }),
    );
    const mcp = await connect(asFetch(fetchFn));
    const result = await mcp.callTool({ name: "list_archived", arguments: {} });
    expect(textOf(result)).toContain("Buy milk (id 11111111-1111-4111-8111-111111111111)");
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("http://api.test/tasks/archived");
    expect(init.method).toBe("GET");
  });

  it("list_archived says when empty", async () => {
    const mcp = await connect(asFetch(async () => json({ tasks: [] })));
    const result = await mcp.callTool({ name: "list_archived", arguments: {} });
    expect(textOf(result)).toBe("The archive is empty.");
  });

  it("restore_task posts to the restore route", async () => {
    const fetchFn = vi.fn(async () => json(task({ status: "done" })));
    const mcp = await connect(asFetch(fetchFn));
    const result = await mcp.callTool({ name: "restore_task", arguments: { id: ID } });
    expect(textOf(result)).toContain("Restored: Buy milk");
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`http://api.test/tasks/${ID}/restore`);
    expect(init.method).toBe("POST");
  });

  it("restore_task fails clearly for an unknown task, a task not archived and a bad id", async () => {
    const missing = await connect(
      asFetch(async () => json({ error: "task_not_found", message: "task not found" }, 404)),
    );
    const r1 = await missing.callTool({ name: "restore_task", arguments: { id: ID } });
    expect(r1.isError).toBe(true);
    expect(textOf(r1)).toContain("task not found");

    const conflict = await connect(
      asFetch(async () => json({ error: "task_state", message: "task is not archived" }, 409)),
    );
    const r2 = await conflict.callTool({ name: "restore_task", arguments: { id: ID } });
    expect(r2.isError).toBe(true);
    expect(textOf(r2)).toContain("409");
    expect(textOf(r2)).toContain("task is not archived");

    const fetchFn = vi.fn();
    const bad = await connect(asFetch(fetchFn));
    const r3 = await bad.callTool({ name: "restore_task", arguments: { id: "nope" } });
    expect(r3.isError).toBe(true);
    expect(fetchFn).not.toHaveBeenCalled();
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
