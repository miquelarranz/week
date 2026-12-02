import { describe, expect, it } from "vitest";
import { ApiError } from "./client";
import { createMockApi } from "./mock-api";

const NOW = new Date("2026-12-02T10:00:00Z");
const api = () => createMockApi(() => NOW);

describe("mock api", () => {
  it("is signed in and signs out", async () => {
    const mock = api();
    expect(await mock.session()).toEqual({ email: "preview@example.com" });
    await mock.logout();
    expect(await mock.session()).toBeNull();
  });

  it("seeds backlog, planned and done tasks", async () => {
    const tasks = await api().listTasks();
    expect(tasks.some((t) => t.plannedDate === null && t.status !== "done")).toBe(true);
    expect(tasks.some((t) => t.plannedDate === "2026-12-02")).toBe(true);
    expect(tasks.some((t) => t.status === "done")).toBe(true);
  });

  it("creates a task in the backlog and rejects an empty title", async () => {
    const mock = api();
    const task = await mock.createTask({ title: "  New  " });
    expect(task).toMatchObject({ title: "New", plannedDate: null, status: "todo" });
    expect((await mock.listTasks()).map((t) => t.id)).toContain(task.id);
    await expect(mock.createTask({ title: "  " })).rejects.toMatchObject({ status: 400 });
  });

  it("edits, plans, moves quadrant and sets status", async () => {
    const mock = api();
    const [first] = await mock.listTasks();
    if (!first) throw new Error("no seed");
    expect(await mock.updateTask(first.id, { title: "Renamed", notes: "n" })).toMatchObject({
      title: "Renamed",
      notes: "n",
    });
    expect((await mock.setPlannedDate(first.id, "2026-12-05")).plannedDate).toBe("2026-12-05");
    expect((await mock.setPlannedDate(first.id, null)).plannedDate).toBeNull();
    expect((await mock.setQuadrant(first.id, "eliminate")).quadrant).toBe("eliminate");
    expect((await mock.setTaskStatus(first.id, "done")).status).toBe("done");
    expect((await mock.listTasks()).find((t) => t.id === first.id)?.status).toBe("done");
  });

  it("fails with 404 for an unknown task and 409 for a stale status", async () => {
    const mock = api();
    await expect(mock.setQuadrant("nope", "do")).rejects.toBeInstanceOf(ApiError);
    const [first] = await mock.listTasks();
    if (!first) throw new Error("no seed");
    await expect(
      mock.setTaskStatus(first.id, "done", first.status === "done" ? "todo" : "done"),
    ).rejects.toMatchObject({ status: 409 });
  });
});
