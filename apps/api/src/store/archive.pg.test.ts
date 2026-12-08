import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createDb } from "../db/client";
import { tasks } from "../db/schema";
import { runMigrations } from "../migrate";
import { OTHER_SPACE_ID, OTHER_USER_ID, SPACE_ID, seedUsers, USER_ID } from "./pg-test-user";
import { StoreUnavailableError } from "./task-store";
import { PgTaskStore } from "./task-store.pg";

// Integration tests run against real Postgres (docker compose up -d postgres).
const url = process.env.DATABASE_URL;
if (!url && process.env.CI) throw new Error("DATABASE_URL is required in CI");

const DAY = 24 * 60 * 60 * 1000;
const daysAgo = (n: number) => new Date(Date.now() - n * DAY);
const cutoff = () => daysAgo(14);

let counter = 0;
const row = (
  title: string,
  status: "todo" | "in_progress" | "done",
  completedAt: Date | null,
  userId = USER_ID,
) => ({
  id: `01900000-0000-7000-8000-${String(++counter).padStart(12, "0")}`,
  title,
  status,
  completedAt,
  position: counter,
  userId,
  spaceId: userId === USER_ID ? SPACE_ID : OTHER_SPACE_ID,
});

describe.skipIf(!url)("PgTaskStore archive (real Postgres)", () => {
  const { db, close } = createDb(url ?? "postgres://unused");
  const store = new PgTaskStore(db);

  beforeAll(async () => {
    await runMigrations(url as string);
    await seedUsers(db);
  });
  beforeEach(async () => {
    await db.delete(tasks);
  });
  afterAll(() => close());

  const titles = async (userId = USER_ID) => (await store.list(userId)).map((t) => t.title).sort();
  const archivedTitles = async (userId = USER_ID) =>
    (await store.listArchived(userId)).map((t) => t.title).sort();

  it("archives only done tasks past the threshold, and a second run changes nothing", async () => {
    await db
      .insert(tasks)
      .values([
        row("old done", "done", daysAgo(15)),
        row("recent done", "done", daysAgo(13)),
        row("old todo", "todo", daysAgo(30)),
        row("old started", "in_progress", null),
      ]);

    expect(await store.archiveDoneBefore(USER_ID, cutoff())).toBe(1);
    expect(await titles()).toEqual(["old started", "old todo", "recent done"]);
    expect(await archivedTitles()).toEqual(["old done"]);

    const before = await store.listArchived(USER_ID);
    expect(await store.archiveDoneBefore(USER_ID, cutoff())).toBe(0);
    expect(await store.listArchived(USER_ID)).toEqual(before);
  });

  it("does not touch another user's tasks", async () => {
    await db
      .insert(tasks)
      .values([
        row("mine", "done", daysAgo(20)),
        row("theirs", "done", daysAgo(20), OTHER_USER_ID),
      ]);
    expect(await store.archiveDoneBefore(USER_ID, cutoff())).toBe(1);
    expect(await titles(OTHER_USER_ID)).toEqual(["theirs"]);
    expect(await archivedTitles(OTHER_USER_ID)).toEqual([]);
  });

  it("runs once when simultaneous first requests race", async () => {
    await db
      .insert(tasks)
      .values([
        row("a", "done", daysAgo(20)),
        row("b", "done", daysAgo(21)),
        row("c", "done", daysAgo(22)),
      ]);
    const results = await Promise.all(
      Array.from({ length: 5 }, () => store.archiveDoneBefore(USER_ID, cutoff())),
    );
    expect(results.reduce((a, b) => a + b, 0)).toBe(3);
    expect(await archivedTitles()).toEqual(["a", "b", "c"]);
  });

  it("stamps when a task becomes done, keeps it on a repeat, and clears it on reopen", async () => {
    const [created] = await db
      .insert(tasks)
      .values(row("t", "todo", null))
      .returning();
    const id = (created as { id: string }).id;
    const completed = async () =>
      (await db.select({ c: tasks.completedAt }).from(tasks).where(eq(tasks.id, id)))[0]?.c;

    await store.updateStatus(USER_ID, id, "done");
    const first = await completed();
    expect(first).toBeInstanceOf(Date);
    await store.updateStatus(USER_ID, id, "done");
    expect(await completed()).toEqual(first);
    await store.updateStatus(USER_ID, id, "todo");
    expect(await completed()).toBeNull();
  });

  it("archive by hand: done only, idempotent, user-scoped", async () => {
    const done = row("done", "done", daysAgo(1));
    const open = row("open", "todo", null);
    await db.insert(tasks).values([done, open]);

    expect((await store.archive(USER_ID, done.id)).kind).toBe("updated");
    const again = await store.archive(USER_ID, done.id);
    expect(again.kind).toBe("updated");
    expect((await store.archive(USER_ID, open.id)).kind).toBe("conflict");
    expect((await store.archive(USER_ID, "01900000-0000-7000-8000-00000000dead")).kind).toBe(
      "not_found",
    );
    expect((await store.archive(OTHER_USER_ID, done.id)).kind).toBe("not_found");
    expect(await archivedTitles()).toEqual(["done"]);
  });

  it("restore brings the task back as done with a fresh done clock", async () => {
    const old = row("old", "done", daysAgo(40));
    await db.insert(tasks).values(old);
    await store.archiveDoneBefore(USER_ID, cutoff());

    expect((await store.restore(OTHER_USER_ID, old.id)).kind).toBe("not_found");
    const restored = await store.restore(USER_ID, old.id);
    expect(restored).toMatchObject({ kind: "updated", task: { status: "done", archivedAt: null } });
    expect(await titles()).toEqual(["old"]);
    // The restart of the clock means the next run does not archive it again.
    expect(await store.archiveDoneBefore(USER_ID, cutoff())).toBe(0);
    // Not archived any more: restoring again is a conflict.
    expect((await store.restore(USER_ID, old.id)).kind).toBe("conflict");
  });

  it("archived tasks are out of reach of edits, but can be deleted", async () => {
    const old = row("old", "done", daysAgo(40));
    await db.insert(tasks).values(old);
    await store.archiveDoneBefore(USER_ID, cutoff());
    expect(await store.update(USER_ID, old.id, { title: "x" })).toBeNull();
    expect((await store.updateStatus(USER_ID, old.id, "todo")).kind).toBe("not_found");
    expect(await store.setQuadrant(USER_ID, old.id, "do")).toBeNull();
    expect(await store.delete(USER_ID, old.id)).toBe(true);
  });

  describe("a failure midway", () => {
    beforeAll(async () => {
      await db.execute(sql`
        create or replace function fail_archive_update() returns trigger as $$
        begin
          if new.archived_at is not null and old.title = 'boom' then
            raise exception 'simulated failure';
          end if;
          return new;
        end $$ language plpgsql`);
      await db.execute(sql`drop trigger if exists fail_archive on tasks`);
      await db.execute(sql`
        create trigger fail_archive before update on tasks
        for each row execute function fail_archive_update()`);
    });
    afterAll(async () => {
      await db.execute(sql`drop trigger if exists fail_archive on tasks`);
      await db.execute(sql`drop function if exists fail_archive_update()`);
    });

    it("archives nothing, then succeeds on retry", async () => {
      await db
        .insert(tasks)
        .values([row("first", "done", daysAgo(20)), row("boom", "done", daysAgo(20))]);

      await expect(store.archiveDoneBefore(USER_ID, cutoff())).rejects.toBeInstanceOf(
        StoreUnavailableError,
      );
      expect(await archivedTitles()).toEqual([]);
      expect(await titles()).toEqual(["boom", "first"]);

      await db.execute(sql`alter table tasks disable trigger fail_archive`);
      expect(await store.archiveDoneBefore(USER_ID, cutoff())).toBe(2);
      await db.execute(sql`alter table tasks enable trigger fail_archive`);
      expect(await archivedTitles()).toEqual(["boom", "first"]);
    });
  });
});
