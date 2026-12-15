import { describe, expect, it, vi } from "vitest";
import { ApiError } from "./client";
import { createMockApi } from "./mock-api";

const NOW = new Date("2026-12-02T10:00:00Z");
const api = () => createMockApi(() => NOW);

describe("mock api", () => {
  it("is signed in and signs out", async () => {
    const mock = api();
    expect(await mock.session()).toEqual({
      id: "00000000-0000-7000-8000-000000000001",
      email: "preview@example.com",
      name: "preview",
      timezone: "Europe/Madrid",
      theme: "original",
    });
    await mock.logout();
    expect(await mock.session()).toBeNull();
  });

  it("changes the timezone and refuses an invalid one", async () => {
    const mock = api();
    expect(await mock.setTimezone("Asia/Tokyo")).toBe("Asia/Tokyo");
    expect(await mock.session()).toMatchObject({ timezone: "Asia/Tokyo" });
    await expect(mock.setTimezone("Mars/Olympus")).rejects.toMatchObject({ status: 400 });
    expect(await mock.session()).toMatchObject({ timezone: "Asia/Tokyo" });
  });

  it("changes the theme and refuses an unknown one", async () => {
    const mock = api();
    expect(await mock.session()).toMatchObject({ theme: "original" });
    expect(await mock.setTheme("fjord")).toBe("fjord");
    expect(await mock.session()).toMatchObject({ theme: "fjord" });
    await expect(mock.setTheme("nope" as never)).rejects.toMatchObject({ status: 400 });
    expect(await mock.session()).toMatchObject({ theme: "fjord" });
  });

  it("lists, creates and revokes tokens, and refuses bad input", async () => {
    const mock = api();
    expect((await mock.listTokens()).length).toBe(1);
    const created = await mock.createToken({ name: " phone ", scope: "capture" });
    expect(created).toMatchObject({ name: "phone", scope: "capture", lastUsedAt: null });
    expect(created.token).toMatch(/^wk_/);
    const listed = await mock.listTokens();
    expect(listed[0]?.id).toBe(created.id);
    expect(JSON.stringify(listed)).not.toContain(created.token);
    await mock.revokeToken(created.id);
    expect((await mock.listTokens()).map((t) => t.id)).not.toContain(created.id);
    await expect(mock.revokeToken(created.id)).rejects.toMatchObject({ status: 404 });
    await expect(mock.createToken({ name: "  " })).rejects.toMatchObject({ status: 400 });
    await expect(mock.createToken({ name: "a".repeat(101) })).rejects.toMatchObject({
      status: 400,
    });
    await expect(mock.createToken({ name: "x", scope: "admin" as never })).rejects.toMatchObject({
      status: 400,
    });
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
    expect((await mock.createTask({ title: "Dated", plannedDate: "2026-12-18" })).plannedDate).toBe(
      "2026-12-18",
    );
  });

  it("creates once per Idempotency-Key and rejects a reused or malformed key", async () => {
    const mock = api();
    const key = "0190a000-0000-7000-8000-000000000001";
    const before = (await mock.listTasks()).length;
    const first = await mock.createTask({ title: "Once" }, { idempotencyKey: key });
    const again = await mock.createTask({ title: " Once " }, { idempotencyKey: key });
    expect(again).toEqual(first);
    expect(await mock.listTasks()).toHaveLength(before + 1);
    await expect(
      mock.createTask({ title: "Other" }, { idempotencyKey: key }),
    ).rejects.toMatchObject({ status: 422 });
    await expect(mock.createTask({ title: "x" }, { idempotencyKey: "nope" })).rejects.toMatchObject(
      { status: 400 },
    );
    // A deleted task frees its key.
    await mock.deleteTask(first.id);
    const fresh = await mock.createTask({ title: "Other" }, { idempotencyKey: key });
    expect(fresh.id).not.toBe(first.id);
    // Without a key every call creates a task.
    await mock.createTask({ title: "Once" });
    await mock.createTask({ title: "Once" });
    expect(await mock.listTasks()).toHaveLength(before + 3);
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

  it("deletes a task, 404 for an unknown one, and has no rollover notice", async () => {
    const mock = api();
    const [first] = await mock.listTasks();
    if (!first) throw new Error("no seed");
    await mock.deleteTask(first.id);
    expect((await mock.listTasks()).map((t) => t.id)).not.toContain(first.id);
    await expect(mock.deleteTask(first.id)).rejects.toMatchObject({ status: 404 });
    expect(await mock.rolloverNotice()).toBe(0);
    await expect(mock.dismissRolloverNotice()).resolves.toBeUndefined();
  });

  it("reorders a task between two neighbours and keeps the order", async () => {
    const mock = api();
    const [a, b, c] = await mock.listTasks();
    if (!a || !b || !c) throw new Error("no seed");
    await mock.reorderTask(c.id, a.id, b.id);
    const ids = (await mock.listTasks()).map((t) => t.id);
    expect(ids.slice(0, 3)).toEqual([a.id, c.id, b.id]);
    const moved = (await mock.listTasks()).find((t) => t.id === c.id);
    expect(moved?.position).toBeGreaterThan(a.position);
    expect(moved?.position).toBeLessThan(b.position);
  });

  it("rejects a reorder for an unknown task, itself, a missing or out-of-order neighbour", async () => {
    const mock = api();
    const [a, b, c] = await mock.listTasks();
    if (!a || !b || !c) throw new Error("no seed");
    await expect(mock.reorderTask("nope", null, null)).rejects.toMatchObject({ status: 404 });
    await expect(mock.reorderTask(a.id, a.id, null)).rejects.toMatchObject({ status: 422 });
    await expect(mock.reorderTask(a.id, "gone", null)).rejects.toMatchObject({ status: 409 });
    await expect(mock.reorderTask(c.id, b.id, a.id)).rejects.toMatchObject({ status: 409 });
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

  it("lists archived tasks newest first, apart from live ones", async () => {
    const mock = api();
    const archived = await mock.listArchived();
    expect(archived.map((t) => t.title)).toEqual(["Renew the passport", "Send the tax forms"]);
    expect((await mock.listTasks()).some((t) => t.archivedAt !== null)).toBe(false);
  });

  it("restores a task to done, and refuses a second restore or an unknown id", async () => {
    const mock = api();
    const [first] = await mock.listArchived();
    const restored = await mock.restoreTask(first?.id ?? "");
    expect(restored).toMatchObject({ archivedAt: null, status: "done" });
    expect((await mock.listTasks()).map((t) => t.id)).toContain(restored.id);
    await expect(mock.restoreTask(restored.id)).rejects.toMatchObject({ status: 409 });
    await expect(mock.restoreTask("nope")).rejects.toMatchObject({ status: 404 });
  });

  it("fails like an unreachable server while the browser is offline, so previews can queue", async () => {
    const mock = api();
    const onLine = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    try {
      await expect(mock.createTask({ title: "Offline" })).rejects.toMatchObject({ status: 0 });
      await expect(mock.listTasks()).rejects.toMatchObject({ status: 0 });
      expect(await mock.session()).not.toBeNull(); // the app still opens
    } finally {
      onLine.mockRestore();
    }
    expect(await mock.createTask({ title: "Online again" })).toMatchObject({
      title: "Online again",
    });
  });
});

describe("mock api spaces", () => {
  it("lists the spaces with a default, creates into one and moves a task", async () => {
    const mock = api();
    const spaces = await mock.listSpaces();
    const defaultSpaceId = await mock.defaultSpaceId();
    expect(spaces.map((s) => s.name)).toEqual(["Personal", "Work"]);
    expect(defaultSpaceId).toBe(spaces[0]?.id);
    const work = spaces[1]?.id ?? "";
    const created = await mock.createTask({ title: "In work", spaceId: work });
    expect(created.spaceId).toBe(work);
    const moved = await mock.setTaskSpace(created.id, defaultSpaceId ?? "");
    expect(moved.spaceId).toBe(defaultSpaceId);
  });

  it("rejects an unknown space", async () => {
    const mock = api();
    const [task] = await mock.listTasks();
    const gone = "01900000-0000-7000-8000-0000000000ff";
    await expect(mock.setTaskSpace(task?.id ?? "", gone)).rejects.toMatchObject({ status: 404 });
    await expect(mock.createTask({ title: "x", spaceId: gone })).rejects.toMatchObject({
      status: 404,
    });
  });
});
