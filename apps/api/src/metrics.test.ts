import type { Metrics, Space, Task } from "@week/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMemoryBackend, createTestApp } from "./test-helpers";

const json = (method: string, body: unknown) => ({
  method,
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

let backend: ReturnType<typeof createMemoryBackend>;
let t: Awaited<ReturnType<typeof createTestApp>>;

beforeEach(async () => {
  // Wednesday of the week before the one the tests read.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-16T12:00:00Z"));
  backend = createMemoryBackend();
  t = await createTestApp(
    backend.service,
    undefined,
    undefined,
    undefined,
    false,
    undefined,
    backend.spaceStore,
  );
});
afterEach(() => vi.useRealTimers());

/** A later day, with a token that has not expired. */
const travelTo = (iso: string) => vi.setSystemTime(new Date(iso));
const create = async (body: object = {}) =>
  (await (await t.request("/tasks", json("POST", { title: "task", ...body }))).json()) as Task;
const complete = (id: string) =>
  t.request(`/tasks/${id}/status`, json("PATCH", { status: "done" }));
const read = async (query = "") => {
  const res = await t.request(`/metrics${query}`);
  expect(res.status).toBe(200);
  return (await res.json()) as Metrics;
};

describe("GET /metrics", () => {
  it("is all zeros with no tasks", async () => {
    const body = await read();
    expect(body.weeks).toHaveLength(12);
    expect(body.backlog.total).toBe(0);
    expect(body.thisWeek).toEqual({ weekStart: "2026-12-14", planned: 0, done: 0 });
  });

  it("includes archived tasks and leaves deleted ones out", async () => {
    const archived = await create();
    await complete(archived.id);
    await t.request(`/tasks/${archived.id}/archive`, { method: "POST" });
    const deleted = await create();
    await complete(deleted.id);
    await t.request(`/tasks/${deleted.id}`, { method: "DELETE" });

    const body = await read();
    expect(body.weeks[11]).toMatchObject({ closed: 1, added: 1 });
    expect(body.closedByQuadrant.do).toBe(1);
  });

  it("uses each task's current quadrant", async () => {
    const task = await create();
    await complete(task.id);
    await t.request(`/tasks/${task.id}/quadrant`, json("PUT", { quadrant: "delegate" }));
    expect((await read()).closedByQuadrant).toMatchObject({ do: 0, delegate: 1 });
  });

  it("runs the rollover first and counts what it moved as planned and not done", async () => {
    const rolled = await create({ plannedDate: "2026-12-17" });
    travelTo("2026-12-16T12:30:00Z");
    travelTo("2026-12-21T00:30:00Z");

    const body = await read();
    expect(body.thisWeek).toEqual({ weekStart: "2026-12-21", planned: 1, done: 0 });
    expect(body.backlog.total).toBe(1);
    // Completing it from the backlog does not make it "done as planned".
    await complete(rolled.id);
    expect((await read()).thisWeek).toMatchObject({ planned: 1, done: 0 });
  });

  it("uses the user's timezone for the weeks", async () => {
    await t.request("/me", json("PATCH", { timezone: "Pacific/Auckland" }));
    // Sunday noon in UTC is already Monday in Auckland.
    travelTo("2026-12-20T12:00:00Z");
    expect((await read()).thisWeek.weekStart).toBe("2026-12-21");
  });

  it("filters by space", async () => {
    const { spaces } = (await (await t.request("/spaces")).json()) as { spaces: Space[] };
    const [first, second] = spaces as [Space, Space];
    await create({ spaceId: first.id });
    await create({ spaceId: second.id, plannedDate: "2026-12-17" });
    await create({ spaceId: second.id });

    expect((await read()).backlog.total).toBe(2);
    const body = await read(`?space=${second.id}`);
    expect(body.backlog.total).toBe(1);
    expect(body.weeks[11]?.added).toBe(2);
    expect(body.thisWeek.planned).toBe(1);
  });

  it("rejects a space that is not a UUID", async () => {
    expect((await t.request("/metrics?space=nope")).status).toBe(400);
  });

  it("is 401 without sign-in", async () => {
    expect((await t.app.request("/metrics")).status).toBe(401);
  });

  it("is 503 when the database is down", async () => {
    backend.tasks.setAvailable(false);
    expect((await t.request("/metrics")).status).toBe(503);
  });
});
