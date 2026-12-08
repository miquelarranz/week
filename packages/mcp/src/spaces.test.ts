import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { Space, Task } from "@week/shared";
import { describe, expect, it, vi } from "vitest";
import { WeekClient } from "./client";
import { createServer } from "./server";

const PERSONAL = "01900000-0000-7000-8000-0000000000e1";
const WORK = "01900000-0000-7000-8000-0000000000e2";
const TASK_ID = "11111111-1111-4111-8111-111111111111";

const space = (id: string, name: string, position: number, emoji: string | null = null): Space => ({
  id,
  name,
  emoji,
  accent: null,
  position,
  archivedAt: null,
  createdAt: "2026-12-01T10:00:00.000Z",
});
// "Old" is an archived space: GET /spaces does not return it.
const SPACES = [space(PERSONAL, "Personal", 0, "🏠"), space(WORK, "Work", 1)];

const task = (over: Partial<Task>): Task => ({
  id: TASK_ID,
  title: "Buy milk",
  notes: "",
  quadrant: "do",
  plannedDate: null,
  status: "todo",
  position: 0,
  createdAt: "2026-12-01T10:00:00.000Z",
  updatedAt: "2026-12-01T10:00:00.000Z",
  spaceId: PERSONAL,
  archivedAt: null,
  ...over,
});

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const ME = {
  id: "u",
  email: "a@b.c",
  name: "a",
  timezone: "Europe/Madrid",
  theme: "original",
  defaultSpaceId: WORK,
};

type FakeApi = ReturnType<typeof api>;

/** A fake API: spaces, me, and the given tasks for the task routes. */
function api(tasks: Task[] = [], archived: Task[] = []) {
  return vi.fn(async (url: string, init?: RequestInit) => {
    const u = new URL(url);
    if (u.pathname === "/spaces") return json({ spaces: SPACES });
    if (u.pathname === "/me") return json(ME);
    if (u.pathname === "/tasks/archived") return json({ tasks: archived });
    if (u.pathname === "/tasks" && init?.method === "POST") {
      const body = JSON.parse(init.body as string);
      return json(task({ title: body.title, spaceId: body.spaceId ?? WORK }), 201);
    }
    if (u.pathname === "/tasks") {
      const only = u.searchParams.get("space");
      return json({ tasks: only ? tasks.filter((t) => t.spaceId === only) : tasks });
    }
    if (u.pathname.endsWith("/space")) {
      return json(task({ spaceId: JSON.parse(init?.body as string).spaceId }));
    }
    return json({ message: "unexpected" }, 500);
  });
}

async function call(fetchFn: FakeApi, name: string, args: Record<string, unknown>) {
  const client = new WeekClient({
    baseUrl: "http://api.test",
    token: "wk_secret",
    fetch: fetchFn as unknown as typeof fetch,
  });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await createServer(client).connect(a);
  const mcp = new Client({ name: "test", version: "0" });
  await mcp.connect(b);
  const result = await mcp.callTool({ name, arguments: args });
  const text = (result.content as { text: string }[])[0]?.text ?? "";
  return { text, isError: result.isError === true };
}

const bodiesOf = (fn: FakeApi, method: string) =>
  fn.mock.calls
    .filter(([, init]) => init?.method === method)
    .map(([, init]) => JSON.parse((init?.body as string) ?? "null"));

const LISTS = ["list_backlog", "list_today", "list_week", "list_matrix", "list_archived"];
const today = new Date().toISOString().slice(0, 10);
const tasks = [
  task({ title: "Home thing", spaceId: PERSONAL, plannedDate: today }),
  task({
    id: "22222222-2222-4222-8222-222222222222",
    title: "Work thing",
    spaceId: WORK,
    plannedDate: today,
  }),
];

describe("list_spaces", () => {
  it("lists live spaces and marks the default", async () => {
    const r = await call(api(), "list_spaces", {});
    expect(r.text).toBe(`- 🏠 Personal (id ${PERSONAL})\n- Work (id ${WORK}) [default]`);
  });
});

describe("add_task with space", () => {
  it("without space uses the default and says which", async () => {
    const fetchFn = api();
    const r = await call(fetchFn, "add_task", { title: "A" });
    expect(bodiesOf(fetchFn, "POST")[0]).not.toHaveProperty("spaceId");
    expect(r.text).toContain("in space Work (default)");
  });

  it("with a space name sends its id", async () => {
    const fetchFn = api();
    const r = await call(fetchFn, "add_task", { title: "A", space: "personal" });
    expect(bodiesOf(fetchFn, "POST")[0].spaceId).toBe(PERSONAL);
    expect(r.text).toContain("in space Personal:");
    expect(r.text).not.toContain("(default)");
  });

  it("with a space id sends it", async () => {
    const fetchFn = api();
    await call(fetchFn, "add_task", { title: "A", space: PERSONAL });
    expect(bodiesOf(fetchFn, "POST")[0].spaceId).toBe(PERSONAL);
  });

  it("an unknown or archived space is a clear error and creates nothing", async () => {
    for (const name of ["Nope", "Old"]) {
      const fetchFn = api();
      const r = await call(fetchFn, "add_task", { title: "A", space: name });
      expect(r.isError).toBe(true);
      expect(r.text).toContain(`No live space "${name}"`);
      expect(r.text).toContain("Personal, Work");
      expect(bodiesOf(fetchFn, "POST")).toEqual([]);
    }
  });
});

/** The backlog only shows unplanned tasks; the other lists need a planned day. */
const forList = (name: string) =>
  name === "list_backlog" ? tasks.map((t) => ({ ...t, plannedDate: null })) : tasks;

describe("list tools with space", () => {
  it.each(LISTS)("%s without space shows all spaces, with names", async (name) => {
    const r = await call(api(forList(name), forList(name)), name, {});
    expect(r.text).toContain("Home thing");
    expect(r.text).toContain("Work thing");
    expect(r.text).toContain("space Personal");
    expect(r.text).toContain("space Work");
  });

  it.each(LISTS)("%s with space filters to it", async (name) => {
    const r = await call(api(forList(name), forList(name)), name, { space: "Work" });
    expect(r.text).toContain("Work thing");
    expect(r.text).not.toContain("Home thing");
  });

  it.each(LISTS)("%s with an unknown or archived space is an error", async (name) => {
    for (const space of ["Nope", "Old"]) {
      const r = await call(api(forList(name), forList(name)), name, { space });
      expect(r.isError).toBe(true);
      expect(r.text).toContain(`No live space "${space}"`);
    }
  });
});

describe("move_to_space", () => {
  it("moves a task by space name", async () => {
    const fetchFn = api();
    const r = await call(fetchFn, "move_to_space", { id: TASK_ID, space: "work" });
    expect(bodiesOf(fetchFn, "PUT")).toEqual([{ spaceId: WORK }]);
    expect(r.text).toContain("Moved to space Work");
  });

  it("refuses an unknown or archived space without moving", async () => {
    const fetchFn = api();
    const r = await call(fetchFn, "move_to_space", { id: TASK_ID, space: "Old" });
    expect(r.isError).toBe(true);
    expect(bodiesOf(fetchFn, "PUT")).toEqual([]);
  });

  it("rejects a bad task id", async () => {
    const r = await call(api(), "move_to_space", { id: "x", space: "Work" });
    expect(r.isError).toBe(true);
  });
});
