import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { Task } from "@week/shared";
import { describe, expect, it, vi } from "vitest";
import { WeekClient } from "./client";
import { createServer } from "./server";
import { withSpaces } from "./test-helpers";

const ID = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";

const task = (over: Partial<Task> = {}): Task => ({
  id: ID,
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

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

async function call(fetchFn: Fetch, name: string, args: Record<string, unknown>) {
  const client = new WeekClient({
    baseUrl: "http://api.test",
    token: "wk_secret",
    fetch: withSpaces(fetchFn as unknown as typeof fetch),
  });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await createServer(client).connect(a);
  const mcp = new Client({ name: "test", version: "0" });
  await mcp.connect(b);
  return mcp.callTool({ name, arguments: args });
}

const textOf = (result: unknown) =>
  ((result as { content: { text: string }[] }).content[0] as { text: string }).text;

/** The first request a fetch mock saw. */
const sent = (fn: ReturnType<typeof vi.fn>) => {
  const [url, init] = fn.mock.calls[0] as unknown as [string, RequestInit];
  return { url, method: init.method, body: init.body ? JSON.parse(init.body as string) : null };
};

describe("more tools", () => {
  it("change_quadrant", async () => {
    const f = vi.fn(async () => json(task({ quadrant: "schedule" })));
    const r = await call(f, "change_quadrant", { id: ID, quadrant: "schedule" });
    expect(textOf(r)).toContain("Moved to schedule");
    expect(sent(f)).toEqual({
      url: `http://api.test/tasks/${ID}/quadrant`,
      method: "PUT",
      body: { quadrant: "schedule" },
    });
    const bad = await call(vi.fn(), "change_quadrant", { id: ID, quadrant: "now" });
    expect(bad.isError).toBe(true);
  });

  it("edit_task sends only what changes and needs a field", async () => {
    const f = vi.fn(async () => json(task({ title: "New" })));
    const r = await call(f, "edit_task", { id: ID, title: "New" });
    expect(textOf(r)).toContain("Updated: New");
    expect(sent(f)).toEqual({
      url: `http://api.test/tasks/${ID}`,
      method: "PATCH",
      body: { title: "New" },
    });
    const none = vi.fn();
    expect((await call(none, "edit_task", { id: ID })).isError).toBe(true);
    expect((await call(none, "edit_task", { id: ID, title: " " })).isError).toBe(true);
    expect(none).not.toHaveBeenCalled();
  });

  it("set_status passes expectedStatus and reports a stale status", async () => {
    const f = vi.fn(async () => json(task({ status: "todo" })));
    await call(f, "set_status", { id: ID, status: "todo", expectedStatus: "done" });
    expect(sent(f)).toMatchObject({
      method: "PATCH",
      body: { status: "todo", expectedStatus: "done" },
    });
    const stale = await call(
      async () => json({ error: "conflict", message: "task is already done" }, 409),
      "set_status",
      { id: ID, status: "in_progress", expectedStatus: "todo" },
    );
    expect(stale.isError).toBe(true);
    expect(textOf(stale)).toContain("409");
    expect((await call(vi.fn(), "set_status", { id: ID, status: "finished" })).isError).toBe(true);
  });

  it("delete_task is destructive, handles 204 and 404", async () => {
    const ok = await call(async () => new Response(null, { status: 204 }), "delete_task", {
      id: ID,
    });
    expect(ok.isError).toBeFalsy();
    expect(textOf(ok)).toContain("Deleted");
    const missing = await call(
      async () => json({ error: "not_found", message: "task not found" }, 404),
      "delete_task",
      { id: ID },
    );
    expect(missing.isError).toBe(true);
    expect(textOf(missing)).toContain("task not found");
    expect((await call(vi.fn(), "delete_task", { id: "nope" })).isError).toBe(true);
  });

  it("reorder_task sends the neighbours and surfaces conflicts", async () => {
    const f = vi.fn(async () => json(task()));
    await call(f, "reorder_task", { id: ID, previousId: null, nextId: OTHER });
    expect(sent(f)).toEqual({
      url: `http://api.test/tasks/${ID}/position`,
      method: "PUT",
      body: { previousId: null, nextId: OTHER },
    });
    const conflict = await call(
      async () => json({ error: "reorder_conflict", message: "neighbours changed" }, 409),
      "reorder_task",
      { id: ID, previousId: OTHER, nextId: null },
    );
    expect(conflict.isError).toBe(true);
    const bad = await call(vi.fn(), "reorder_task", { id: ID, previousId: "x", nextId: null });
    expect(bad.isError).toBe(true);
  });

  it("list_week groups open tasks by day of the current week", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-02T10:00:00Z"));
    try {
      const f: Fetch = async (url) =>
        url.endsWith("/me")
          ? json(ME)
          : json({
              tasks: [
                task({ title: "Wed", plannedDate: "2026-12-02" }),
                task({ title: "Done", plannedDate: "2026-12-02", status: "done" }),
                task({ title: "Backlog" }),
              ],
            });
      const out = textOf(await call(f, "list_week", {}));
      expect(out.split("\n").filter((l) => /^\d{4}-/.test(l))).toHaveLength(7);
      expect(out).toContain("2026-11-30: -");
      expect(out).toContain(`2026-12-02:\n- ${ID} Wed [todo, do, 2026-12-02]`);
      expect(out).not.toContain("Done");
      expect(out).not.toContain("Backlog");
    } finally {
      vi.useRealTimers();
    }
  });

  it("list_matrix groups open tasks by quadrant in position order", async () => {
    const f = vi.fn(async () =>
      json({
        tasks: [
          task({ title: "A", quadrant: "schedule", position: 2 }),
          task({ title: "B", quadrant: "schedule", position: 1 }),
          task({ title: "C", status: "done" }),
        ],
      }),
    );
    const out = textOf(await call(f, "list_matrix", {}));
    expect(out).toMatch(/^do: -\nschedule:\n- \S+ B .*\n- \S+ A /);
    expect(out).toContain("delegate: -");
    expect(out).not.toContain("C [");
  });

  it("a capture-only token gets a clear 403 message from every new tool", async () => {
    const forbidden: Fetch = async (url) =>
      url.endsWith("/me")
        ? json(ME)
        : json({ error: "forbidden", message: "this token can only create tasks" }, 403);
    for (const [name, args] of [
      ["change_quadrant", { id: ID, quadrant: "do" }],
      ["edit_task", { id: ID, title: "x" }],
      ["set_status", { id: ID, status: "done" }],
      ["delete_task", { id: ID }],
      ["reorder_task", { id: ID, previousId: null, nextId: null }],
      ["list_week", {}],
      ["list_matrix", {}],
    ] as const) {
      const r = await call(forbidden, name, args);
      expect(r.isError, name).toBe(true);
      expect(textOf(r), name).toContain("capture token");
    }
  });

  it("a revoked token gives the 401 message", async () => {
    const r = await call(
      async () => json({ error: "unauthorized", message: "x" }, 401),
      "delete_task",
      { id: ID },
    );
    expect(textOf(r)).toContain("revoked");
  });
});
