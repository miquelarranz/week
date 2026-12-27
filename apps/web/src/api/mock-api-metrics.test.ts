import { describe, expect, it } from "vitest";
import { createMockApi } from "./mock-api";

const NOW = new Date("2026-12-02T10:00:00Z");
const WORK_ID = "01900000-0000-7000-8000-0000000000e2";

const closed = (m: { weeks: { closed: number }[] }) => m.weeks.at(-1)?.closed ?? 0;

describe("mock metrics", () => {
  it("counts the sample tasks, archived ones included, and only a space's when asked", async () => {
    const api = createMockApi(() => NOW);
    const all = await api.metrics();
    expect(all.weeks).toHaveLength(12);
    expect(all.backlog.total).toBeGreaterThan(0);
    expect(closed(all)).toBeGreaterThan(0);
    const work = await api.metrics(WORK_ID);
    expect(work.backlog.total).toBeLessThan(all.backlog.total);
    expect((await api.metrics("01900000-0000-7000-8000-0000000000ff")).backlog.total).toBe(0);
  });

  it("follows status changes and deletions", async () => {
    const api = createMockApi(() => NOW);
    const before = await api.metrics();
    const task = (await api.listTasks()).find((t) => t.status === "todo");
    if (!task) throw new Error("no open task in the seed");
    await api.setTaskStatus(task.id, "done");
    expect(closed(await api.metrics())).toBe(closed(before) + 1);
    await api.setTaskStatus(task.id, "todo");
    expect(closed(await api.metrics())).toBe(closed(before));
    await api.deleteTask(task.id);
    expect((await api.metrics()).weeks.at(-1)?.added).toBe((before.weeks.at(-1)?.added ?? 0) - 1);
  });

  it("fails like an unreachable server when the browser is offline", async () => {
    const api = createMockApi(() => NOW);
    Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
    await expect(api.metrics()).rejects.toThrow("you're offline");
    Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
  });
});
