import { describe, expect, it } from "vitest";
import { type MetricsTask, weeklyMetrics } from "./metrics";

const ZONE = "Europe/Madrid";
/** Wednesday; its week starts on Monday 2026-12-21. */
const NOW = new Date("2026-12-23T12:00:00Z");

let counter = 0;
const task = (patch: Partial<MetricsTask> = {}): MetricsTask => ({
  id: `t${++counter}`,
  quadrant: "do",
  status: "todo",
  plannedDate: null,
  createdAt: "2026-12-23T09:00:00Z",
  completedAt: null,
  ...patch,
});
const done = (completedAt: string, patch: Partial<MetricsTask> = {}) =>
  task({ status: "done", completedAt, ...patch });
const metrics = (tasks: MetricsTask[], rolledOver: { taskId: string; at: string }[] = []) =>
  weeklyMetrics({ tasks, rolledOver, now: NOW, timeZone: ZONE });

describe("weeks", () => {
  it("returns 12 Monday-to-Sunday weeks, oldest first, with zeros when empty", () => {
    const { weeks } = metrics([]);
    expect(weeks).toHaveLength(12);
    expect(weeks[0]).toEqual({ weekStart: "2026-10-05", closed: 0, added: 0 });
    expect(weeks[11]).toEqual({ weekStart: "2026-12-21", closed: 0, added: 0 });
  });

  it("splits weeks at midnight in the user's timezone", () => {
    // Madrid is UTC+1: 22:59Z on Sunday is still Sunday, 23:00Z is already Monday.
    const { weeks } = metrics([
      done("2026-12-20T22:59:00Z", { createdAt: "2026-12-20T22:59:00Z" }),
      done("2026-12-20T23:00:00Z", { createdAt: "2026-12-20T23:00:00Z" }),
    ]);
    expect(weeks[10]).toEqual({ weekStart: "2026-12-14", closed: 1, added: 1 });
    expect(weeks[11]).toEqual({ weekStart: "2026-12-21", closed: 1, added: 1 });
  });

  it("ignores what happened before the first week", () => {
    const old = "2026-10-04T12:00:00Z";
    const { weeks, closedByQuadrant } = metrics([done(old, { createdAt: old })]);
    expect(weeks.every((w) => w.closed === 0 && w.added === 0)).toBe(true);
    expect(closedByQuadrant).toEqual({ do: 0, schedule: 0, delegate: 0, eliminate: 0 });
  });

  it("does not count a task that is no longer done as closed", () => {
    expect(metrics([task({ completedAt: null })]).weeks[11]?.closed).toBe(0);
  });
});

describe("closed by quadrant", () => {
  it("counts the tasks closed in the 12 weeks by their quadrant", () => {
    const at = "2026-12-01T10:00:00Z";
    expect(
      metrics([
        done(at),
        done(at, { quadrant: "schedule" }),
        done(at, { quadrant: "schedule" }),
        done(at, { quadrant: "eliminate" }),
        task({ quadrant: "delegate" }),
      ]).closedByQuadrant,
    ).toEqual({ do: 1, schedule: 2, delegate: 0, eliminate: 1 });
  });
});

describe("backlog", () => {
  it("counts open tasks with no day, by days since they were added", () => {
    const daysAgo = (n: number) =>
      task({ createdAt: new Date(NOW.getTime() - n * 86_400_000).toISOString() });
    expect(metrics([0, 6, 7, 29, 30, 90, 91, 400].map(daysAgo)).backlog).toEqual({
      total: 8,
      age: { underOneWeek: 2, oneToFourWeeks: 2, oneToThreeMonths: 2, overThreeMonths: 2 },
    });
  });

  it("leaves out planned and done tasks", () => {
    const { backlog } = metrics([
      task({ plannedDate: "2026-12-24" }),
      done("2026-12-22T10:00:00Z"),
    ]);
    expect(backlog.total).toBe(0);
  });
});

describe("this week", () => {
  it("counts tasks planned from Monday to Sunday, and those of them that are done", () => {
    const { thisWeek } = metrics([
      task({ plannedDate: "2026-12-21" }),
      task({ plannedDate: "2026-12-27" }),
      done("2026-12-22T10:00:00Z", { plannedDate: "2026-12-22" }),
      task({ plannedDate: "2026-12-28" }),
      done("2026-12-15T10:00:00Z", { plannedDate: "2026-12-15" }),
      done("2026-12-22T10:00:00Z"),
    ]);
    expect(thisWeek).toEqual({ weekStart: "2026-12-21", planned: 3, done: 1 });
  });

  it("counts a task rolled over this week as planned and not done", () => {
    const inBacklog = task();
    const doneSince = done("2026-12-22T10:00:00Z");
    const at = "2026-12-21T07:00:00Z";
    const { thisWeek } = metrics(
      [inBacklog, doneSince],
      [
        { taskId: inBacklog.id, at },
        { taskId: doneSince.id, at },
      ],
    );
    expect(thisWeek).toMatchObject({ planned: 2, done: 0 });
  });

  it("counts a rolled over task once, by its new day when planned again this week", () => {
    const again = done("2026-12-22T10:00:00Z", { plannedDate: "2026-12-22" });
    const at = "2026-12-21T07:00:00Z";
    const { thisWeek } = metrics(
      [again],
      [
        { taskId: again.id, at },
        { taskId: again.id, at },
      ],
    );
    expect(thisWeek).toMatchObject({ planned: 1, done: 1 });
  });

  it("ignores earlier rollovers and those of tasks not in the list", () => {
    const earlier = task();
    const { thisWeek } = metrics(
      [earlier],
      [
        { taskId: earlier.id, at: "2026-12-14T07:00:00Z" },
        { taskId: "gone", at: "2026-12-21T07:00:00Z" },
      ],
    );
    expect(thisWeek).toMatchObject({ planned: 0, done: 0 });
  });
});
