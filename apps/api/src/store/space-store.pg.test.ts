import { randomUUID } from "node:crypto";
import { MAX_LIVE_SPACES } from "@week/shared";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb } from "../db/client";
import { spaces, tasks, users } from "../db/schema";
import { runMigrations } from "../migrate";
import { createSpaceService, SpaceLimitError, SpaceNameTakenError } from "../services/spaces";
import { seedUsers } from "./pg-test-user";
import { PgSpaceStore } from "./space-store.pg";
import { PgTaskStore } from "./task-store.pg";
import { PgUserStore } from "./user-store.pg";

// Integration tests run against real Postgres (docker compose up -d postgres).
const url = process.env.DATABASE_URL;
if (!url && process.env.CI) throw new Error("DATABASE_URL is required in CI");

const newUser = (db: ReturnType<typeof createDb>["db"]) =>
  new PgUserStore(db).findOrCreate({
    id: randomUUID(),
    email: `space-${randomUUID()}@example.com`,
    name: "space",
  });

describe.skipIf(!url)("spaces (real Postgres)", () => {
  const { db, close } = createDb(url ?? "postgres://unused");
  const store = new PgSpaceStore(db);
  const service = createSpaceService(store);
  const taskStore = new PgTaskStore(db);

  beforeAll(async () => {
    await runMigrations(url as string);
    await seedUsers(db);
  });
  afterAll(() => close());

  it("gives a new user Personal then Work on first sign-in, once, even concurrently", async () => {
    const users = new PgUserStore(db);
    const email = `seed-${randomUUID()}@example.com`;
    const [a, b] = await Promise.all([
      users.findOrCreate({ id: randomUUID(), email, name: "seed" }),
      users.findOrCreate({ id: randomUUID(), email, name: "seed" }),
    ]);
    await users.findOrCreate({ id: randomUUID(), email, name: "seed" });
    expect(a.id).toBe(b.id);
    expect((await store.list(a.id)).map((s) => [s.name, s.position, s.accent])).toEqual([
      ["Personal", 1, "#6c5ce7"],
      ["Work", 2, "#2b5bdc"],
    ]);
  });

  it("seeding is idempotent and never brings back a renamed or archived default", async () => {
    const user = await newUser(db);
    await db.update(spaces).set({ archivedAt: new Date() }).where(eq(spaces.userId, user.id));
    await store.seedDefaults(user.id);
    await store.seedDefaults(user.id);
    expect(await store.list(user.id)).toEqual([]);
    const [{ n }] = (await db.execute(
      sql`select count(*)::int as n from spaces where user_id = ${user.id}`,
    )) as unknown as [{ n: number }];
    expect(n).toBe(2);
  });

  it("keeps a name unique per user, but another user may reuse it", async () => {
    const a = await newUser(db);
    const b = await newUser(db);
    const created = await service.create(a.id, { name: "Side projects" });
    expect(created.position).toBe(3);
    await expect(service.create(a.id, { name: "Side projects" })).rejects.toBeInstanceOf(
      SpaceNameTakenError,
    );
    await expect(service.create(a.id, { name: "Personal" })).rejects.toBeInstanceOf(
      SpaceNameTakenError,
    );
    await expect(service.create(b.id, { name: "Side projects" })).resolves.toMatchObject({
      name: "Side projects",
    });
  });

  it("enforces the cap of live spaces, and an archived space frees a slot", async () => {
    const user = await newUser(db);
    for (let i = 3; i <= MAX_LIVE_SPACES; i++) await service.create(user.id, { name: `S${i}` });
    expect(await store.list(user.id)).toHaveLength(MAX_LIVE_SPACES);
    await expect(service.create(user.id, { name: "One too many" })).rejects.toBeInstanceOf(
      SpaceLimitError,
    );
    await db
      .update(spaces)
      .set({ archivedAt: new Date() })
      .where(sql`${spaces.userId} = ${user.id} and ${spaces.name} = 'S3'`);
    await expect(service.create(user.id, { name: "One more" })).resolves.toBeDefined();
  });

  it("refuses a task that references another user's space", async () => {
    const owner = await newUser(db);
    const stranger = await newUser(db);
    const [theirs] = await store.list(stranger.id);
    await expect(
      db.insert(tasks).values({
        id: randomUUID(),
        title: "x",
        position: 1,
        userId: owner.id,
        spaceId: (theirs as { id: string }).id,
      }),
    ).rejects.toMatchObject({ cause: { constraint_name: "tasks_space_owner_fk" } });
  });

  it("does not find another user's space", async () => {
    const a = await newUser(db);
    const b = await newUser(db);
    const [mine] = await store.list(a.id);
    expect(await store.findById(b.id, (mine as { id: string }).id)).toBeNull();
    expect(await store.findById(a.id, (mine as { id: string }).id)).toMatchObject({
      name: "Personal",
    });
  });

  it("puts new tasks in the user's first space, or their default space when set", async () => {
    const user = await newUser(db);
    const [personal, work] = await store.list(user.id);
    const first = await taskStore.create(user.id, {
      id: randomUUID(),
      title: "t1",
      notes: "",
      quadrant: "do",
      plannedDate: null,
      status: "todo",
    });
    expect(first.spaceId).toBe(personal?.id);
    await db
      .update(users)
      .set({ defaultSpaceId: (work as { id: string }).id })
      .where(eq(users.id, user.id));
    const second = await taskStore.create(user.id, {
      id: randomUUID(),
      title: "t2",
      notes: "",
      quadrant: "do",
      plannedDate: null,
      status: "todo",
    });
    expect(second.spaceId).toBe(work?.id);
    expect((await taskStore.list(user.id)).map((t) => t.spaceId)).toEqual([personal?.id, work?.id]);
  });

  const addTask = (userId: string, spaceId?: string) =>
    taskStore.create(userId, {
      id: randomUUID(),
      title: "t",
      notes: "",
      quadrant: "do",
      plannedDate: null,
      status: "todo",
      spaceId,
    });

  it("creates a task in the chosen space and moves it", async () => {
    const user = await newUser(db);
    const [personal, work] = await store.list(user.id);
    const task = await addTask(user.id, work?.id);
    expect(task.spaceId).toBe(work?.id);
    const moved = await taskStore.setSpace(user.id, task.id, (personal as { id: string }).id);
    expect(moved?.spaceId).toBe(personal?.id);
    expect(
      await taskStore.setSpace(user.id, randomUUID(), (personal as { id: string }).id),
    ).toBeNull();
  });

  it("refuses to move a task into another user's space (foreign key), changing nothing", async () => {
    const owner = await newUser(db);
    const stranger = await newUser(db);
    const [theirs] = await store.list(stranger.id);
    const task = await addTask(owner.id);
    await expect(
      taskStore.setSpace(owner.id, task.id, (theirs as { id: string }).id),
    ).rejects.toBeDefined();
    expect((await taskStore.list(owner.id))[0]?.spaceId).toBe(task.spaceId);
  });

  it("updates a live space, reports a taken name, and does not touch others' spaces", async () => {
    const a = await newUser(db);
    const b = await newUser(db);
    const [personal] = await store.list(a.id);
    const id = (personal as { id: string }).id;
    expect(await store.update(a.id, id, { name: "Home", emoji: "🏠", position: 5 })).toMatchObject({
      kind: "updated",
      space: { name: "Home", emoji: "🏠", position: 5 },
    });
    expect(await store.update(a.id, id, { name: "Work" })).toEqual({ kind: "name_taken" });
    expect(await store.update(b.id, id, { name: "Hacked" })).toEqual({ kind: "not_found" });
    expect((await store.findById(a.id, id))?.name).toBe("Home");
  });

  it("archives an empty space, refuses one with live tasks, and moves them with moveTo", async () => {
    const user = await newUser(db);
    const [personal, work] = await store.list(user.id);
    const [p, w] = [(personal as { id: string }).id, (work as { id: string }).id];
    const task = await addTask(user.id, p);
    expect(await store.archive(user.id, p, null)).toEqual({ kind: "has_tasks", count: 1 });
    expect(await store.archive(user.id, p, randomUUID())).toEqual({ kind: "target_not_found" });
    expect(await store.archive(user.id, p, p)).toEqual({ kind: "target_not_found" });
    expect(await store.archive(user.id, p, w)).toMatchObject({
      kind: "archived",
      space: { id: p, archivedAt: expect.any(String) },
    });
    expect((await taskStore.list(user.id))[0]).toMatchObject({ id: task.id, spaceId: w });
    expect((await store.list(user.id)).map((s) => s.id)).toEqual([w]);
    expect(await store.archive(user.id, p, null)).toEqual({ kind: "not_found" });
    expect(await store.archive(user.id, w, null)).toEqual({ kind: "last_space" });
  });

  it("does not count archived tasks, and does not archive another user's space", async () => {
    const a = await newUser(db);
    const b = await newUser(db);
    const [personal] = await store.list(a.id);
    const p = (personal as { id: string }).id;
    const task = await addTask(a.id, p);
    await db.update(tasks).set({ archivedAt: new Date() }).where(eq(tasks.id, task.id));
    expect(await store.archive(b.id, p, null)).toEqual({ kind: "not_found" });
    expect(await store.archive(a.id, p, null)).toMatchObject({ kind: "archived" });
  });

  it("resolves and changes the default space, and drops it when archived", async () => {
    const user = await newUser(db);
    const stranger = await newUser(db);
    const [personal, work] = await store.list(user.id);
    const [p, w] = [(personal as { id: string }).id, (work as { id: string }).id];
    expect(await store.defaultSpaceId(user.id)).toBe(p);
    expect(await store.setDefault(user.id, w)).toBe(true);
    expect(await store.defaultSpaceId(user.id)).toBe(w);
    expect(await store.setDefault(user.id, randomUUID())).toBe(false);
    expect(await store.setDefault(stranger.id, w)).toBe(false);
    expect(await store.defaultSpaceId(user.id)).toBe(w);
    expect(await store.archive(user.id, w, null)).toMatchObject({ kind: "archived" });
    expect(await store.defaultSpaceId(user.id)).toBe(p);
    expect(await store.setDefault(user.id, w)).toBe(false);
    const [row] = await db.select().from(users).where(eq(users.id, user.id));
    expect(row?.defaultSpaceId).toBeNull();
  });

  it("two archives with moveTo never lose or duplicate a task", async () => {
    const user = await newUser(db);
    const [personal, work] = await store.list(user.id);
    const [p, w] = [(personal as { id: string }).id, (work as { id: string }).id];
    await addTask(user.id, p);
    const results = await Promise.all([store.archive(user.id, p, w), store.archive(user.id, p, w)]);
    expect(results.map((r) => r.kind).sort()).toEqual(["archived", "not_found"]);
    expect(await taskStore.list(user.id)).toHaveLength(1);
  });
});
