import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { backfillOwner } from "./backfill";
import { createDb } from "./db/client";
import { migrationsFolder, runRelease } from "./migrate";

// Integration tests run against real Postgres (docker compose up -d postgres).
const url = process.env.DATABASE_URL;
if (!url && process.env.CI) throw new Error("DATABASE_URL is required in CI");

const OWNER = "owner@example.com";
const env = { ALLOWED_EMAIL: OWNER };
const dbName = `week_release_${process.pid}`;
/** Tags of the spaces migrations (0012, 0013, 0014). */
const SPACES = ["_spaces", "tasks_space_not_null", "space_brand_accents"];
/** Tag of the history migration (0015), newer than everything above. */
const HISTORY = "task_history";

/** Copy of the migrations folder without the migrations whose tag contains one of `excluded`. */
function folderWithout(excluded: string[]): string {
  const dir = mkdtempSync(join(tmpdir(), "week-migrations-"));
  cpSync(migrationsFolder, dir, { recursive: true });
  const journalPath = join(dir, "meta", "_journal.json");
  const journal = JSON.parse(readFileSync(journalPath, "utf8")) as {
    entries: { tag: string }[];
  };
  journal.entries = journal.entries.filter((e) => !excluded.some((x) => e.tag.includes(x)));
  writeFileSync(journalPath, JSON.stringify(journal));
  return dir;
}

describe.skipIf(!url)("release command on a populated database (real Postgres)", () => {
  const admin = createDb(url ?? "postgres://unused");
  let target = "";
  let old = "";
  let beforeOauth = "";
  let beforeArchive = "";
  let beforeIdempotency = "";
  let beforeSpaces = "";
  let conn: ReturnType<typeof createDb>;

  const dbUrl = () => {
    const u = new URL(url as string);
    u.pathname = `/${dbName}`;
    return u.toString();
  };

  /**
   * `backfillOwner` writes every column the schema knows, so it cannot run before the theme
   * migration: create the owner and assign the rows by hand for the states older than it.
   */
  const ownerWithoutTheme = async () => {
    await conn.sql`insert into users (id, email, name)
      values ('01900000-0000-7000-8000-0000000000a1', ${OWNER}, 'owner')`;
    await conn.sql`update tasks set user_id = '01900000-0000-7000-8000-0000000000a1'`;
    await conn.sql`update access_tokens set user_id = '01900000-0000-7000-8000-0000000000a1'`;
  };

  beforeAll(() => {
    old = folderWithout([
      "add_users_and_ownership",
      "user_rollover_state",
      "user_timezone",
      "token_scope",
      "oauth",
      "token_last_used",
      "archive_done_tasks",
      "idempotency_keys",
      "user_theme",
      ...SPACES,
      HISTORY,
    ]);
    beforeOauth = folderWithout([
      "oauth",
      "token_last_used",
      "archive_done_tasks",
      "idempotency_keys",
      "user_theme",
      ...SPACES,
      HISTORY,
    ]);
    beforeArchive = folderWithout([
      "archive_done_tasks",
      "idempotency_keys",
      "user_theme",
      ...SPACES,
      HISTORY,
    ]);
    beforeIdempotency = folderWithout(["idempotency_keys", "user_theme", ...SPACES, HISTORY]);
    beforeSpaces = folderWithout([...SPACES, HISTORY]);
  });
  beforeEach(async () => {
    await conn?.close();
    await admin.sql.unsafe(`drop database if exists ${dbName} with (force)`);
    await admin.sql.unsafe(`create database ${dbName}`);
    target = dbUrl();
    conn = createDb(target);
    // The production state before this change: old schema with data in it.
    await migrate(conn.db, { migrationsFolder: old });
    await conn.db.execute(sql`
      insert into tasks (id, title, position) values
        ('01900000-0000-7000-8000-000000000001', 'a', 1),
        ('01900000-0000-7000-8000-000000000002', 'b', 2)`);
    await conn.db.execute(sql`
      insert into access_tokens (id, name, token_hash) values
        ('01900000-0000-7000-8000-0000000000b1', 'cli', 'hash-1')`);
  });
  afterAll(async () => {
    await conn?.close();
    await admin.sql.unsafe(`drop database if exists ${dbName} with (force)`);
    await admin.close();
    rmSync(old, { recursive: true, force: true });
    rmSync(beforeOauth, { recursive: true, force: true });
    rmSync(beforeArchive, { recursive: true, force: true });
  });

  const ownership = async () => {
    const rows = await conn.sql`
      select
        (select count(*)::int from tasks) as tasks,
        (select count(*)::int from tasks where user_id = u.id) as owned_tasks,
        (select count(*)::int from access_tokens) as tokens,
        (select count(*)::int from access_tokens where user_id = u.id) as owned_tokens,
        (select count(*)::int from users) as users
      from users u where u.email = ${OWNER}`;
    return rows[0];
  };

  it("gives every existing task and token to the owner and loses nothing", async () => {
    await runRelease(target, env);
    expect(await ownership()).toEqual({
      tasks: 2,
      owned_tasks: 2,
      tokens: 1,
      owned_tokens: 1,
      users: 1,
    });
  });

  it("gives existing users the Europe/Madrid timezone and keeps a chosen one on re-run", async () => {
    await runRelease(target, env);
    expect(await conn.sql`select timezone from users`).toEqual([{ timezone: "Europe/Madrid" }]);
    await conn.sql`update users set timezone = 'Asia/Tokyo'`;
    await runRelease(target, env);
    expect(await conn.sql`select timezone from users`).toEqual([{ timezone: "Asia/Tokyo" }]);
  });

  it("gives existing users the original theme, keeps a chosen one on re-run and refuses unknown ones", async () => {
    await runRelease(target, env);
    expect(await conn.sql`select theme from users`).toEqual([{ theme: "original" }]);
    await conn.sql`update users set theme = 'fjord'`;
    await runRelease(target, env);
    expect(await conn.sql`select theme from users`).toEqual([{ theme: "fjord" }]);
    await expect(conn.sql`update users set theme = 'neon'`).rejects.toThrow();
  });

  it("adds last_used_at (null) to existing tokens and keeps them working", async () => {
    await runRelease(target, env);
    expect(
      await conn.sql`select name, last_used_at from access_tokens where token_hash = 'hash-1'`,
    ).toEqual([{ name: "cli", last_used_at: null }]);
  });

  it("changes nothing when run again", async () => {
    await runRelease(target, env);
    const first = await conn.sql`select id, user_id from tasks order by id`;
    const user = await conn.sql`select id, created_at from users`;
    await runRelease(target, env);
    expect(await conn.sql`select id, user_id from tasks order by id`).toEqual(first);
    expect(await conn.sql`select id, created_at from users`).toEqual(user);
  });

  it("does not take tasks that already have another owner", async () => {
    await runRelease(target, env);
    await conn.sql`insert into users (id, email, name) values ('01900000-0000-7000-8000-0000000000c1', 'x@example.com', 'x')`;
    await conn.sql`insert into spaces (id, user_id, name, position) values ('01900000-0000-7000-8000-0000000000c2', '01900000-0000-7000-8000-0000000000c1', 'Personal', 1)`;
    await conn.sql`update tasks set user_id = '01900000-0000-7000-8000-0000000000c1', space_id = '01900000-0000-7000-8000-0000000000c2' where title = 'b'`;
    await runRelease(target, env);
    const rows = await conn.sql`select title, user_id from tasks order by title`;
    expect(rows[1]?.user_id).toBe("01900000-0000-7000-8000-0000000000c1");
    expect(rows[0]?.user_id).not.toBe(rows[1]?.user_id);
  });

  it("moves the single rollover row to the owner and keeps its notice", async () => {
    await conn.sql`insert into rollover_state (id, week_start, pending_moved) values (1, '2026-11-30', 3)`;
    await runRelease(target, env);
    const rows = await conn.sql`
      select u.email, r.week_start::text as week_start, r.pending_moved
      from user_rollover_state r join users u on u.id = r.user_id`;
    expect(rows).toEqual([{ email: OWNER, week_start: "2026-11-30", pending_moved: 3 }]);
  });

  it("copies the rollover row once: a later run keeps the owner's newer state", async () => {
    await conn.sql`insert into rollover_state (id, week_start, pending_moved) values (1, '2026-11-30', 3)`;
    await runRelease(target, env);
    await conn.sql`update user_rollover_state set week_start = '2026-12-07', pending_moved = 0`;
    await runRelease(target, env);
    const rows =
      await conn.sql`select week_start::text as week_start, pending_moved from user_rollover_state`;
    expect(rows).toEqual([{ week_start: "2026-12-07", pending_moved: 0 }]);
  });

  it("adds the OAuth tables to a populated, already-released database without touching its data", async () => {
    // Production before the OAuth change: everything up to the token scope, owner backfilled.
    await migrate(conn.db, { migrationsFolder: beforeOauth });
    await ownerWithoutTheme();
    await conn.sql`update users set timezone = 'Asia/Tokyo'`;
    await conn.sql`insert into access_tokens (id, name, token_hash, scope, user_id)
      select '01900000-0000-7000-8000-0000000000b2', 'phone', 'hash-2', 'capture', id from users`;
    expect(await conn.sql`select to_regclass('public.oauth_tokens') as t`).toEqual([{ t: null }]);
    const snapshot = async () => ({
      tasks: await conn.sql`select id, title, user_id, position from tasks order by id`,
      tokens: await conn.sql`select id, token_hash, scope, user_id from access_tokens order by id`,
      users: await conn.sql`select id, email, timezone from users`,
    });
    const before = await snapshot();

    await runRelease(target, env);

    expect(await snapshot()).toEqual(before);
    const tables = await conn.sql`select table_name from information_schema.tables
      where table_schema = 'public' and table_name like 'oauth_%' order by table_name`;
    expect(tables.map((r) => r.table_name)).toEqual([
      "oauth_clients",
      "oauth_codes",
      "oauth_tokens",
    ]);
    // Re-running the release is still a no-op, and the new tables accept a full flow.
    await runRelease(target, env);
    expect(await snapshot()).toEqual(before);
    const [owner] = await conn.sql`select id from users`;
    await conn.sql`insert into oauth_clients (id, name, redirect_uris)
      values ('01900000-0000-7000-8000-0000000000d1', 'Claude', '["https://claude.ai/api/mcp/auth_callback"]')`;
    await conn.sql`insert into oauth_tokens (id, grant_id, client_id, user_id, access_hash, access_expires_at, refresh_hash, refresh_expires_at)
      values ('01900000-0000-7000-8000-0000000000d2', '01900000-0000-7000-8000-0000000000d3',
        '01900000-0000-7000-8000-0000000000d1', ${owner?.id as string}, 'a', now(), 'r', now())`;
  });

  it("adds the archive columns to a populated, released database: nothing archived, done clock backfilled", async () => {
    // Production before the archive change: everything up to OAuth, owner backfilled, real data.
    await migrate(conn.db, { migrationsFolder: beforeArchive });
    await ownerWithoutTheme();
    await conn.sql`update tasks set status = 'done', updated_at = '2026-11-01T10:00:00Z' where title = 'a'`;
    const snapshot = () =>
      conn.sql`select id, title, status, position, user_id, updated_at from tasks order by id`;
    const before = await snapshot();

    await runRelease(target, env);

    expect(await snapshot()).toEqual(before);
    expect(
      await conn.sql`select title, completed_at::text as completed_at, archived_at from tasks order by title`,
    ).toEqual([
      { title: "a", completed_at: "2026-11-01 10:00:00+00", archived_at: null },
      { title: "b", completed_at: null, archived_at: null },
    ]);
    // Re-running the release changes nothing.
    await runRelease(target, env);
    expect(await snapshot()).toEqual(before);
  });

  it("adds the idempotency columns to a populated, released database: keys empty, one key per user", async () => {
    await migrate(conn.db, { migrationsFolder: beforeIdempotency });
    await ownerWithoutTheme();
    const snapshot = () =>
      conn.sql`select id, title, status, position, user_id, updated_at from tasks order by id`;
    const before = await snapshot();

    await runRelease(target, env);
    expect(await snapshot()).toEqual(before);
    expect(
      await conn.sql`select count(*)::int as n from tasks where idempotency_key is null and idempotency_hash is null and idempotency_at is null`,
    ).toEqual([{ n: 2 }]);

    // Many keyless rows per user are fine; a key is unique per user.
    const [owner] = await conn.sql`select id from users limit 1`;
    const key = "0190a000-0000-7000-8000-000000000001";
    await conn.sql`update tasks set idempotency_key = ${key} where title = 'a'`;
    await expect(
      conn.sql`update tasks set idempotency_key = ${key} where title = 'b'`,
    ).rejects.toThrow(/tasks_user_idempotency_key_idx/);
    expect(owner).toBeDefined();
    // Re-running the release changes nothing.
    await runRelease(target, env);
    expect(await conn.sql`select title from tasks where idempotency_key = ${key}`).toEqual([
      { title: "a" },
    ]);
  });

  it("gives every user Personal and Work and every task a space on a populated, released database", async () => {
    // Production before spaces: owner backfilled, a second user with a task of their own.
    await migrate(conn.db, { migrationsFolder: beforeSpaces });
    await ownerWithoutTheme();
    await conn.sql`insert into users (id, email, name) values ('01900000-0000-7000-8000-0000000000c1', 'x@example.com', 'x')`;
    await conn.sql`insert into tasks (id, title, position, user_id) values ('01900000-0000-7000-8000-000000000003', 'c', 3, '01900000-0000-7000-8000-0000000000c1')`;
    const snapshot = () =>
      conn.sql`select id, title, status, position, user_id, updated_at from tasks order by id`;
    const before = await snapshot();

    await runRelease(target, env);

    expect(await snapshot()).toEqual(before);
    expect(
      await conn.sql`select u.email, s.name, s.position, s.archived_at from spaces s
        join users u on u.id = s.user_id order by u.email, s.position`,
    ).toEqual([
      { email: OWNER, name: "Personal", position: 1, archived_at: null },
      { email: OWNER, name: "Work", position: 2, archived_at: null },
      { email: "x@example.com", name: "Personal", position: 1, archived_at: null },
      { email: "x@example.com", name: "Work", position: 2, archived_at: null },
    ]);
    // Every task is in its own owner's Personal, and space_id is now NOT NULL.
    expect(
      await conn.sql`select t.title, s.name, s.user_id = t.user_id as same_owner
        from tasks t join spaces s on s.id = t.space_id order by t.title`,
    ).toEqual([
      { title: "a", name: "Personal", same_owner: true },
      { title: "b", name: "Personal", same_owner: true },
      { title: "c", name: "Personal", same_owner: true },
    ]);
    expect(
      await conn.sql`select is_nullable from information_schema.columns
        where table_name = 'tasks' and column_name = 'space_id'`,
    ).toEqual([{ is_nullable: "NO" }]);
    expect(await conn.sql`select default_space_id from users where email = ${OWNER}`).toEqual([
      { default_space_id: null },
    ]);
    // Re-running changes nothing.
    await runRelease(target, env);
    expect(await conn.sql`select count(*)::int as n from spaces`).toEqual([{ n: 4 }]);
    expect(await snapshot()).toEqual(before);
  });

  it("gives the default spaces their brand accents, keeps a chosen accent, and is a no-op on re-run", async () => {
    // Released state: spaces exist (MIQ-114) but the brand-accent migration has not run.
    await migrate(conn.db, { migrationsFolder: folderWithout(["space_brand_accents", HISTORY]) });
    await conn.sql`insert into users (id, email, name) values ('01900000-0000-7000-8000-0000000000d1', 'a@example.com', 'a')`;
    await conn.sql`insert into spaces (id, user_id, name, accent, position) values
      ('01900000-0000-7000-8000-0000000000d2', '01900000-0000-7000-8000-0000000000d1', 'Personal', null, 1),
      ('01900000-0000-7000-8000-0000000000d3', '01900000-0000-7000-8000-0000000000d1', 'Work', '#123456', 2),
      ('01900000-0000-7000-8000-0000000000d4', '01900000-0000-7000-8000-0000000000d1', 'Gym', null, 3)`;
    const read = () =>
      conn.sql`select name, accent from spaces where user_id = '01900000-0000-7000-8000-0000000000d1' order by position`;

    await migrate(conn.db, { migrationsFolder });
    const after = await read();
    expect(after).toEqual([
      { name: "Personal", accent: "#6c5ce7" },
      { name: "Work", accent: "#123456" },
      { name: "Gym", accent: null },
    ]);
    await migrate(conn.db, { migrationsFolder });
    expect(await read()).toEqual(after);
  });

  it("adds history to a released database: starting entries for planned tasks, tasks unchanged", async () => {
    await migrate(conn.db, { migrationsFolder: folderWithout([HISTORY]) });
    const user = "01900000-0000-7000-8000-0000000000e1";
    const space = "01900000-0000-7000-8000-0000000000e2";
    await conn.sql`delete from tasks`;
    await conn.sql`insert into users (id, email, name) values (${user}, ${OWNER}, 'owner')`;
    await conn.sql`insert into spaces (id, user_id, name, position) values (${space}, ${user}, 'Personal', 1)`;
    await conn.sql`insert into tasks (id, title, position, user_id, space_id, planned_date, status, completed_at, archived_at) values
      ('01900000-0000-7000-8000-000000000011', 'planned', 1, ${user}, ${space}, '2026-12-07', 'todo', null, null),
      ('01900000-0000-7000-8000-000000000012', 'planned done', 2, ${user}, ${space}, '2026-12-08', 'done', now(), null),
      ('01900000-0000-7000-8000-000000000013', 'backlog', 3, ${user}, ${space}, null, 'todo', null, null),
      ('01900000-0000-7000-8000-000000000014', 'archived', 4, ${user}, ${space}, '2026-11-02', 'done', now(), now())`;
    // Every column that existed before the migration.
    const snapshot =
      () => conn.sql`select id, title, notes, quadrant, planned_date, status, position,
      created_at, updated_at, completed_at, archived_at, user_id, space_id from tasks order by id`;
    const before = await snapshot();

    await runRelease(target, env);
    await runRelease(target, env);

    expect(await snapshot()).toEqual(before);
    expect(
      await conn.sql`select t.title, h.event, h.planned_date::text as planned_date, h.user_id
        from task_history h join tasks t on t.id = h.task_id order by t.title`,
    ).toEqual([
      { title: "planned", event: "planned", planned_date: "2026-12-07", user_id: user },
      { title: "planned done", event: "planned", planned_date: "2026-12-08", user_id: user },
    ]);
  });

  it("gives the tasks of a database from before ownership a space once the owner exists", async () => {
    await runRelease(target, env);
    expect(
      await conn.sql`select s.name, count(*)::int as n from tasks t
        join spaces s on s.id = t.space_id group by s.name`,
    ).toEqual([{ name: "Personal", n: 2 }]);
  });

  it("works on a database with no data", async () => {
    await conn.sql`delete from tasks`;
    await conn.sql`delete from access_tokens`;
    await runRelease(target, env);
    expect(await ownership()).toMatchObject({ tasks: 0, tokens: 0, users: 1 });
  });

  it("with no owner email, fails clearly before touching the database", async () => {
    await expect(runRelease(target, {})).rejects.toThrow("No owner email configured");
    const tables = await conn.sql`select to_regclass('public.users') as users`;
    expect(tables[0]?.users).toBeNull();
  });

  it("a failure midway leaves no user and no half-assigned rows, and a retry succeeds", async () => {
    await migrate(conn.db, { migrationsFolder });
    await conn.sql`
      create function fail_token_update() returns trigger language plpgsql as
      $$ begin raise exception 'boom'; end $$`;
    await conn.sql`create trigger fail_token before update on access_tokens
      for each row execute function fail_token_update()`;
    await expect(backfillOwner(conn.db, OWNER)).rejects.toThrow();
    expect((await conn.sql`select count(*)::int as n from users`)[0]?.n).toBe(0);
    expect(
      (await conn.sql`select count(*)::int as n from tasks where user_id is not null`)[0]?.n,
    ).toBe(0);
    await conn.sql`drop trigger fail_token on access_tokens`;
    await runRelease(target, env);
    expect(await ownership()).toMatchObject({ owned_tasks: 2, owned_tokens: 1 });
  });
});
