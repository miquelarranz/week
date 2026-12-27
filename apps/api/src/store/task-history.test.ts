import { asc, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createDb } from "../db/client";
import { taskHistory, tasks, userRolloverState } from "../db/schema";
import { runMigrations } from "../migrate";
import { OTHER_USER_ID, seedUsers, USER_ID } from "./pg-test-user";
import { type NewTask, StoreUnavailableError, type TaskStore } from "./task-store";
import { MemoryTaskStore } from "./task-store.memory";
import { PgTaskStore } from "./task-store.pg";

// The same behaviour on both stores; the Postgres half needs a real database.
const url = process.env.DATABASE_URL;
if (!url && process.env.CI) throw new Error("DATABASE_URL is required in CI");

const DAY = 24 * 60 * 60 * 1000;
const daysFromNow = (n: number) => new Date(Date.now() + n * DAY);

let counter = 0;
const newTask = (patch: Partial<NewTask> = {}): NewTask => ({
  id: `01900000-0000-7000-8000-${String(++counter).padStart(12, "0")}`,
  title: `task ${counter}`,
  notes: "",
  quadrant: "do",
  plannedDate: null,
  status: "todo",
  ...patch,
});

interface Entry {
  taskId: string;
  event: string;
  plannedDate: string | null;
}

interface Harness {
  store: TaskStore;
  /** The user's history, oldest first. */
  history(userId?: string): Promise<Entry[]>;
  completedAt(id: string): Promise<string | null>;
}

function contract(makeHarness: () => Harness) {
  let h: Harness;
  beforeEach(() => {
    h = makeHarness();
  });

  const events = async () => (await h.history()).map((e) => [e.event, e.plannedDate]);
  const create = async (patch: Partial<NewTask> = {}) => h.store.create(USER_ID, newTask(patch));

  it("records nothing for a task created in the backlog", async () => {
    await create();
    expect(await h.history()).toEqual([]);
  });

  it("records a task created with a planned date, once even when the request is retried", async () => {
    const task = newTask({ plannedDate: "2026-12-07" });
    const idempotency = {
      key: "0190a000-0000-7000-8000-000000000001",
      hash: "h",
      now: new Date(),
      expireBefore: daysFromNow(-7),
    };
    await h.store.createIdempotent(USER_ID, task, idempotency);
    await h.store.createIdempotent(USER_ID, newTask(), idempotency);
    expect(await h.history()).toEqual([
      { taskId: task.id, event: "planned", plannedDate: "2026-12-07" },
    ]);
  });

  it("records planning, replanning and unplanning, and nothing for a repeat", async () => {
    const { id } = await create();
    for (const date of ["2026-12-07", "2026-12-07", "2026-12-08", null, null]) {
      await h.store.setPlannedDate(USER_ID, id, date);
    }
    expect(await events()).toEqual([
      ["planned", "2026-12-07"],
      ["planned", "2026-12-08"],
      ["unplanned", "2026-12-08"],
    ]);
  });

  it("records completing and reopening, and nothing for other status changes", async () => {
    const { id } = await create({ plannedDate: "2026-12-07" });
    for (const status of ["in_progress", "done", "done", "todo", "todo"] as const) {
      await h.store.updateStatus(USER_ID, id, status);
    }
    await h.store.updateStatus(USER_ID, id, "done", "in_progress");
    expect(await events()).toEqual([
      ["planned", "2026-12-07"],
      ["completed", "2026-12-07"],
      ["reopened", "2026-12-07"],
    ]);
  });

  it("records a deletion once and keeps the earlier entries", async () => {
    const { id } = await create({ plannedDate: "2026-12-07" });
    expect(await h.store.delete(USER_ID, id)).toBe(true);
    expect(await h.store.delete(USER_ID, id)).toBe(false);
    expect(await events()).toEqual([
      ["planned", "2026-12-07"],
      ["deleted", "2026-12-07"],
    ]);
  });

  it("records the date each rolled over task had been planned for, once", async () => {
    const first = await create({ plannedDate: "2026-11-30" });
    const second = await create({ plannedDate: "2026-12-02" });
    await create({ plannedDate: "2026-12-07" });
    await create({ plannedDate: "2026-12-01", status: "done" });
    const seeded = (await h.history()).length;

    await h.store.rollover(USER_ID, "2026-12-07");
    await h.store.rollover(USER_ID, "2026-12-07");

    const rolled = (await h.history()).slice(seeded);
    expect(rolled.sort((a, b) => a.taskId.localeCompare(b.taskId))).toEqual([
      { taskId: first.id, event: "rolled_over", plannedDate: "2026-11-30" },
      { taskId: second.id, event: "rolled_over", plannedDate: "2026-12-02" },
    ]);
  });

  it("reads what the metrics need: the user's tasks, archived too, and recent rollovers", async () => {
    const done = await create({ status: "done", quadrant: "schedule" });
    await h.store.archive(USER_ID, done.id);
    const rolled = await create({ plannedDate: "2026-11-30" });
    const gone = await create();
    await h.store.delete(USER_ID, gone.id);
    await h.store.create(OTHER_USER_ID, newTask());
    const before = new Date(Date.now() - 60_000);
    await h.store.rollover(USER_ID, "2026-12-07");

    const data = await h.store.metricsData(USER_ID, before);
    expect(data.tasks.map((t) => t.id).sort()).toEqual([done.id, rolled.id].sort());
    expect(data.tasks.find((t) => t.id === done.id)).toMatchObject({
      quadrant: "schedule",
      status: "done",
      completedAt: await h.completedAt(done.id),
      createdAt: done.createdAt,
      spaceId: expect.anything(),
    });
    expect(data.rolledOver).toEqual([{ taskId: rolled.id, at: expect.any(String) }]);
    expect((await h.store.metricsData(USER_ID, daysFromNow(1))).rolledOver).toEqual([]);
  });

  it("records nothing for another user's requests", async () => {
    const { id } = await create();
    await h.store.setPlannedDate(OTHER_USER_ID, id, "2026-12-07");
    await h.store.updateStatus(OTHER_USER_ID, id, "done");
    await h.store.delete(OTHER_USER_ID, id);
    expect(await h.history()).toEqual([]);
    expect(await h.history(OTHER_USER_ID)).toEqual([]);
  });

  it("keeps the original completion date on restore and restarts the archive timer", async () => {
    const { id } = await create();
    await h.store.updateStatus(USER_ID, id, "done");
    const completed = await h.completedAt(id);
    expect(await h.store.archiveDoneBefore(USER_ID, daysFromNow(1))).toBe(1);
    const restoreAfter = new Date();
    await new Promise((resolve) => setTimeout(resolve, 20));
    await h.store.restore(USER_ID, id);

    expect(await h.completedAt(id)).toBe(completed);
    // A cutoff after the completion but before the restore does not archive it again.
    expect(await h.store.archiveDoneBefore(USER_ID, restoreAfter)).toBe(0);
    expect(await h.store.archiveDoneBefore(USER_ID, daysFromNow(1))).toBe(1);
  });

  it("starts a new timer when a restored task is reopened and completed again", async () => {
    const { id } = await create({ status: "done" });
    await h.store.archive(USER_ID, id);
    await h.store.restore(USER_ID, id);
    await h.store.updateStatus(USER_ID, id, "todo");
    expect(await h.completedAt(id)).toBeNull();
    await h.store.updateStatus(USER_ID, id, "done");
    expect(await h.store.archiveDoneBefore(USER_ID, daysFromNow(1))).toBe(1);
  });
}

describe("task history (memory store)", () => {
  contract(() => {
    const store = new MemoryTaskStore();
    return {
      store,
      history: async (userId = USER_ID) => store.historyOf(userId),
      completedAt: async (id) => store.completedAtOf(id),
    };
  });
});

describe.skipIf(!url)("task history (real Postgres)", () => {
  const { db, close } = createDb(url ?? "postgres://unused");
  const store = new PgTaskStore(db);

  beforeAll(async () => {
    await runMigrations(url as string);
    await seedUsers(db);
  });
  beforeEach(async () => {
    await db.delete(tasks);
    await db.delete(taskHistory);
    await db.delete(userRolloverState);
  });
  afterAll(() => close());

  const harness: Harness = {
    store,
    history: async (userId = USER_ID) =>
      (await db.select().from(taskHistory).orderBy(asc(taskHistory.id)))
        .filter((e) => e.userId === userId)
        .map(({ taskId, event, plannedDate }) => ({ taskId, event, plannedDate })),
    completedAt: async (id) =>
      (await db.select().from(tasks)).find((t) => t.id === id)?.completedAt?.toISOString() ?? null,
  };
  contract(() => harness);

  it("leaves one entry when identical requests race", async () => {
    const { id } = await store.create(USER_ID, newTask());
    await Promise.all(Array.from({ length: 5 }, () => store.updateStatus(USER_ID, id, "done")));
    expect((await harness.history()).map((e) => e.event)).toEqual(["completed"]);
  });

  describe("when the history cannot be written", () => {
    const block = async () => {
      await db.execute(sql`
        create or replace function fail_history() returns trigger as $$
        begin raise exception 'simulated failure'; end $$ language plpgsql`);
      await db.execute(sql`
        create or replace trigger fail_history before insert on task_history
        for each row execute function fail_history()`);
    };
    const unblock = async () => {
      await db.execute(sql`drop trigger if exists fail_history on task_history`);
      await db.execute(sql`drop function if exists fail_history()`);
    };
    afterAll(unblock);
    beforeEach(unblock);

    const snapshot = () => db.select().from(tasks).orderBy(asc(tasks.id));

    it("does not apply any change to the task", async () => {
      const todo = await store.create(USER_ID, newTask({ plannedDate: "2026-11-30" }));
      const done = await store.create(USER_ID, newTask({ status: "done" }));
      const before = await snapshot();
      await block();

      const changes = [
        () => store.create(USER_ID, newTask({ plannedDate: "2026-12-07" })),
        () =>
          store.createIdempotent(USER_ID, newTask({ plannedDate: "2026-12-07" }), {
            key: "0190a000-0000-7000-8000-000000000002",
            hash: "h",
            now: new Date(),
            expireBefore: daysFromNow(-7),
          }),
        () => store.setPlannedDate(USER_ID, todo.id, "2026-12-07"),
        () => store.setPlannedDate(USER_ID, todo.id, null),
        () => store.updateStatus(USER_ID, todo.id, "done"),
        () => store.updateStatus(USER_ID, done.id, "todo"),
        () => store.delete(USER_ID, todo.id),
        () => store.rollover(USER_ID, "2026-12-07"),
      ];
      for (const change of changes) {
        await expect(change()).rejects.toBeInstanceOf(StoreUnavailableError);
      }
      expect(await snapshot()).toEqual(before);
      expect(await db.select().from(userRolloverState)).toEqual([]);
    });
  });
});
