import { sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createDb } from "../db/client";
import { tasks, userRolloverState } from "../db/schema";
import { runMigrations } from "../migrate";
import { SPACE_ID, seedUsers, USER_ID } from "./pg-test-user";
import { StoreUnavailableError } from "./task-store";
import { PgTaskStore } from "./task-store.pg";

// Integration tests run against real Postgres (docker compose up -d postgres).
const url = process.env.DATABASE_URL;
if (!url && process.env.CI) throw new Error("DATABASE_URL is required in CI");

let counter = 0;
const row = (plannedDate: string | null, status: "todo" | "in_progress" | "done" = "todo") => ({
  id: `01900000-0000-7000-8000-${String(++counter).padStart(12, "0")}`,
  title: `task ${counter}`,
  plannedDate,
  status,
  position: counter,
  userId: USER_ID,
  spaceId: SPACE_ID,
});

describe.skipIf(!url)("PgTaskStore weekly rollover (real Postgres)", () => {
  const { db, close } = createDb(url ?? "postgres://unused");
  const store = new PgTaskStore(db);

  beforeAll(async () => {
    await runMigrations(url as string);
    await seedUsers(db);
  });
  beforeEach(async () => {
    await db.delete(tasks);
    await db.delete(userRolloverState);
  });
  afterAll(() => close());

  const plannedDates = async () =>
    Object.fromEntries((await store.list(USER_ID)).map((t) => [t.title, t.plannedDate]));

  it("moves only past tasks that are not done, and a second run changes nothing", async () => {
    await db.insert(tasks).values([
      { ...row("2026-11-30"), title: "past todo" },
      { ...row("2026-12-06", "in_progress"), title: "past started" },
      { ...row("2026-12-03", "done"), title: "past done" },
      { ...row("2026-12-07"), title: "this week" },
      { ...row("2026-12-13"), title: "later" },
      { ...row(null), title: "backlog" },
    ]);

    expect(await store.rollover(USER_ID, "2026-12-07")).toBe(2);
    expect(await plannedDates()).toEqual({
      "past todo": null,
      "past started": null,
      "past done": "2026-12-03",
      "this week": "2026-12-07",
      later: "2026-12-13",
      backlog: null,
    });
    expect(await store.rolloverNotice(USER_ID)).toBe(2);

    expect(await store.rollover(USER_ID, "2026-12-07")).toBeNull();
    expect(await store.rolloverNotice(USER_ID)).toBe(2);
  });

  it("does nothing for an earlier week than the one already run", async () => {
    await store.rollover(USER_ID, "2026-12-07");
    await db.insert(tasks).values(row("2026-12-01"));
    expect(await store.rollover(USER_ID, "2026-11-30")).toBeNull();
    expect((await store.list(USER_ID))[0]?.plannedDate).toBe("2026-12-01");
  });

  it("runs once when two first requests race", async () => {
    await db.insert(tasks).values([row("2026-11-30"), row("2026-12-01"), row("2026-12-02")]);
    const results = await Promise.all(
      Array.from({ length: 5 }, () => store.rollover(USER_ID, "2026-12-07")),
    );
    expect(results.filter((r) => r === null)).toHaveLength(4);
    expect(results.find((r) => r !== null)).toBe(3);
    expect(await store.rolloverNotice(USER_ID)).toBe(3);
  });

  it("dismissing clears the notice", async () => {
    await db.insert(tasks).values(row("2026-11-30"));
    await store.rollover(USER_ID, "2026-12-07");
    await store.dismissRolloverNotice(USER_ID);
    expect(await store.rolloverNotice(USER_ID)).toBe(0);
  });

  it("is 0 before any rollover ran", async () => {
    expect(await store.rolloverNotice(USER_ID)).toBe(0);
    await store.dismissRolloverNotice(USER_ID);
  });

  describe("a failure midway", () => {
    beforeAll(async () => {
      await db.execute(sql`
        create or replace function fail_rollover_update() returns trigger as $$
        begin
          if old.title = 'boom' then raise exception 'simulated failure'; end if;
          return new;
        end $$ language plpgsql`);
      await db.execute(sql`drop trigger if exists fail_rollover on tasks`);
      await db.execute(sql`
        create trigger fail_rollover before update on tasks
        for each row execute function fail_rollover_update()`);
    });
    afterAll(async () => {
      await db.execute(sql`drop trigger if exists fail_rollover on tasks`);
      await db.execute(sql`drop function if exists fail_rollover_update()`);
    });

    it("rolls everything back, then succeeds on retry", async () => {
      await db.insert(tasks).values([
        { ...row("2026-11-30"), title: "first" },
        { ...row("2026-12-01"), title: "boom" },
      ]);

      await expect(store.rollover(USER_ID, "2026-12-07")).rejects.toBeInstanceOf(
        StoreUnavailableError,
      );
      // Neither the tasks nor the week marker nor the notice changed.
      expect(await plannedDates()).toEqual({ first: "2026-11-30", boom: "2026-12-01" });
      expect(await db.select().from(userRolloverState)).toEqual([]);
      expect(await store.rolloverNotice(USER_ID)).toBe(0);

      await db.execute(sql`alter table tasks disable trigger fail_rollover`);
      expect(await store.rollover(USER_ID, "2026-12-07")).toBe(2);
      await db.execute(sql`alter table tasks enable trigger fail_rollover`);
      expect(await store.rolloverNotice(USER_ID)).toBe(2);
    });
  });
});
