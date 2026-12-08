import type { Task } from "@week/shared";
import { describe, expect, it } from "vitest";
import { formatReport, runImport } from "./import";
import { MappingError, mapPage, type NotionPage, weekdayToDate } from "./mapping";
import { fetchPages, NotionError } from "./notion";
import { WeekApiError, WeekClient } from "./week-client";

// 2026-12-02 is a Wednesday; its week is Mon 2026-11-30 .. Sun 2026-12-06.
const TODAY = "2026-12-02";

function page(
  id: string,
  title: string,
  extra: { quadrant?: string; day?: string; status?: string } = {},
): NotionPage {
  return {
    id,
    properties: {
      Task: { title: [{ plain_text: title }] },
      Quadrant: { select: extra.quadrant ? { name: extra.quadrant } : null },
      "Planned day": { select: extra.day ? { name: extra.day } : null },
      Status: { status: extra.status ? { name: extra.status } : null },
    },
  };
}

describe("mapping", () => {
  it("maps every field", () => {
    expect(
      mapPage(page("p1", "Write", { quadrant: "Do", day: "Friday", status: "In progress" }), TODAY),
    ).toEqual({
      notionId: "p1",
      title: "Write",
      quadrant: "do",
      plannedDate: "2026-12-04",
      status: "in_progress",
    });
  });

  it("no day means backlog, no status means todo, no quadrant keeps the default", () => {
    expect(mapPage(page("p1", "x"), TODAY)).toMatchObject({
      quadrant: undefined,
      plannedDate: null,
      status: "todo",
    });
  });

  it("maps weekday names to the current week", () => {
    expect(weekdayToDate("Monday", TODAY)).toBe("2026-11-30");
    expect(weekdayToDate("sunday", TODAY)).toBe("2026-12-06");
  });

  it("rejects unknown quadrant, status, day and empty title", () => {
    expect(() => mapPage(page("p", "x", { quadrant: "Urgent" }), TODAY)).toThrow(
      /unknown quadrant "Urgent"/,
    );
    expect(() => mapPage(page("p", "x", { status: "Blocked" }), TODAY)).toThrow(
      /unknown status "Blocked"/,
    );
    expect(() => mapPage(page("p", "x", { day: "Someday" }), TODAY)).toThrow(MappingError);
    expect(() => mapPage(page("p", "  "), TODAY)).toThrow(/no Task title/);
  });
});

/** A fake Week API holding tasks in memory. */
function fakeWeek(options: { token?: string } = {}) {
  const tasks: Task[] = [];
  const calls: string[] = [];
  const fetchFn: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    const method = init?.method ?? "GET";
    calls.push(`${method} ${url.pathname}`);
    if (
      init?.headers &&
      (init.headers as Record<string, string>).authorization !==
        `Bearer ${options.token ?? "wk_ok"}`
    ) {
      return Response.json({ error: "unauthorized", message: "no" }, { status: 401 });
    }
    const body = init?.body ? JSON.parse(String(init.body)) : {};
    const json = (value: unknown, status = 200) => Response.json(value, { status });
    if (method === "GET") return json({ tasks });
    if (method === "POST") {
      const task: Task = {
        id: crypto.randomUUID(),
        title: body.title,
        notes: body.notes,
        quadrant: "do",
        plannedDate: null,
        status: "todo",
        position: tasks.length,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        spaceId: "01900000-0000-7000-8000-0000000000e1",
        archivedAt: null,
      };
      tasks.push(task);
      return json(task, 201);
    }
    const [, , id, field] = url.pathname.split("/");
    const task = tasks.find((t) => t.id === id);
    if (!task) return json({ error: "not_found", message: "task not found" }, 404);
    if (field === "quadrant") task.quadrant = body.quadrant;
    if (field === "planned-date") task.plannedDate = body.plannedDate;
    if (field === "status") task.status = body.status;
    return json(task);
  };
  const client = new WeekClient({ baseUrl: "http://week.test", token: "wk_ok", fetch: fetchFn });
  return { tasks, calls, client, fetchFn };
}

const pages = [
  page("a", "Plan trip", { quadrant: "Schedule", day: "Friday", status: "To do" }),
  page("b", "Inbox", { quadrant: "Do" }),
  page("c", "Done thing", { quadrant: "Eliminate", status: "Done" }),
];

describe("runImport", () => {
  it("dry run lists items and changes nothing", async () => {
    const { tasks, calls, client } = fakeWeek();
    const report = await runImport({ pages, client, today: TODAY, dryRun: true });
    expect(report.imported).toHaveLength(3);
    expect(tasks).toHaveLength(0);
    expect(calls).toEqual(["GET /tasks"]);
    expect(formatReport(report)).toContain("Would import: Plan trip [schedule, 2026-12-04, todo]");
  });

  it("imports every item with correct fields", async () => {
    const { tasks, client } = fakeWeek();
    await runImport({ pages, client, today: TODAY, dryRun: false });
    expect(tasks.map((t) => [t.title, t.quadrant, t.plannedDate, t.status])).toEqual([
      ["Plan trip", "schedule", "2026-12-04", "todo"],
      ["Inbox", "do", null, "todo"],
      ["Done thing", "eliminate", null, "done"],
    ]);
  });

  it("a second run adds nothing", async () => {
    const { tasks, client } = fakeWeek();
    await runImport({ pages, client, today: TODAY, dryRun: false });
    const second = await runImport({ pages, client, today: TODAY, dryRun: false });
    expect(tasks).toHaveLength(3);
    expect(second.imported).toHaveLength(0);
    expect(second.skipped).toHaveLength(3);
  });

  it("leaves a past weekday in the backlog with a warning", async () => {
    const { tasks, client } = fakeWeek();
    const report = await runImport({
      pages: [page("m", "Old", { day: "Monday" })],
      client,
      today: TODAY,
      dryRun: false,
    });
    expect(tasks[0]?.plannedDate).toBeNull();
    expect(report.warnings[0]).toMatch(/already past/);
  });

  it("reports unknown values, imports the rest and keeps going", async () => {
    const { tasks, client } = fakeWeek();
    const report = await runImport({
      pages: [page("x", "Bad", { quadrant: "Urgent" }), page("y", "Good")],
      client,
      today: TODAY,
      dryRun: false,
    });
    expect(tasks.map((t) => t.title)).toEqual(["Good"]);
    expect(report.failed).toEqual([{ notionId: "x", reason: 'unknown quadrant "Urgent"' }]);
  });

  it("fails clearly on an invalid Week token", async () => {
    const { fetchFn } = fakeWeek();
    const client = new WeekClient({ baseUrl: "http://week.test", token: "bad", fetch: fetchFn });
    await expect(runImport({ pages, client, today: TODAY, dryRun: true })).rejects.toThrow(
      WeekApiError,
    );
  });
});

describe("fetchPages", () => {
  const ok = (body: unknown, status = 200) => Response.json(body, { status });

  it("follows pagination", async () => {
    const bodies: unknown[] = [];
    const fetchFn: typeof fetch = async (_url, init) => {
      bodies.push(JSON.parse(String(init?.body)));
      return bodies.length === 1
        ? ok({ results: [page("a", "A")], has_more: true, next_cursor: "c1" })
        : ok({ results: [page("b", "B")], has_more: false, next_cursor: null });
    };
    const result = await fetchPages({ token: "secret", databaseId: "db", fetch: fetchFn });
    expect(result.map((p) => p.id)).toEqual(["a", "b"]);
    expect(bodies[1]).toMatchObject({ start_cursor: "c1" });
  });

  it("explains an invalid token", async () => {
    const fetchFn: typeof fetch = async () => ok({ message: "API token is invalid." }, 401);
    await expect(fetchPages({ token: "x", databaseId: "db", fetch: fetchFn })).rejects.toThrow(
      /rejected the token/,
    );
  });

  it("surfaces a Notion API error", async () => {
    const fetchFn: typeof fetch = async () => ok({ message: "Could not find database" }, 404);
    await expect(fetchPages({ token: "x", databaseId: "db", fetch: fetchFn })).rejects.toThrow(
      "The Notion API returned 404: Could not find database",
    );
  });

  it("reports an unreachable API and missing config", async () => {
    const fetchFn: typeof fetch = async () => {
      throw new Error("down");
    };
    await expect(fetchPages({ token: "x", databaseId: "db", fetch: fetchFn })).rejects.toThrow(
      NotionError,
    );
    await expect(fetchPages({ token: "", databaseId: "db" })).rejects.toThrow(/NOTION_TOKEN/);
    await expect(fetchPages({ token: "x", databaseId: undefined })).rejects.toThrow(
      /NOTION_DATABASE_ID/,
    );
  });
});
