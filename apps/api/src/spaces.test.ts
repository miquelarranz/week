import { MAX_LIVE_SPACES, type Space, type Task } from "@week/shared";
import { beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_USER_ID } from "./services/tasks";
import { createMemoryBackend, createTestApp } from "./test-helpers";

const json = (method: string, body: unknown, headers: Record<string, string> = {}) => ({
  method,
  headers: { "content-type": "application/json", ...headers },
  body: JSON.stringify(body),
});
const MISSING = "01900000-0000-7000-8000-00000000dead";

let t: Awaited<ReturnType<typeof createTestApp>>;
let backend: ReturnType<typeof createMemoryBackend>;

beforeEach(async () => {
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

const list = async () =>
  ((await (await t.request("/spaces")).json()) as { spaces: Space[] }).spaces;
const createSpace = async (body: unknown) => t.request("/spaces", json("POST", body));
const createTask = async (body: Record<string, unknown>, headers?: Record<string, string>) =>
  t.request("/tasks", json("POST", { title: "task", ...body }, headers));
const me = async () => (await (await t.request("/me")).json()) as { defaultSpaceId: string | null };

describe("GET and POST /spaces", () => {
  it("lists Personal then Work for a new user", async () => {
    expect((await list()).map((s) => s.name)).toEqual(["Personal", "Work"]);
  });

  it("creates a space last, with emoji and accent", async () => {
    const res = await createSpace({ name: " Gym ", emoji: "💪", accent: "#3b82f6" });
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({
      name: "Gym",
      emoji: "💪",
      accent: "#3b82f6",
      position: 3,
      archivedAt: null,
    });
    expect((await list()).map((s) => s.name)).toEqual(["Personal", "Work", "Gym"]);
  });

  it("answers 409 name_taken for a used name, even an archived one", async () => {
    const res = await createSpace({ name: "Work" });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: "name_taken" });
    const [personal, work] = await list();
    await t.request(`/spaces/${work?.id}`, { method: "DELETE" });
    expect(personal).toBeDefined();
    expect((await createSpace({ name: "Work" })).status).toBe(409);
  });

  it("answers 409 space_limit past the cap", async () => {
    for (let i = (await list()).length; i < MAX_LIVE_SPACES; i++) {
      expect((await createSpace({ name: `S${i}` })).status).toBe(201);
    }
    const res = await createSpace({ name: "one too many" });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: "space_limit" });
  });

  it.each([
    ["an empty name", { name: "  " }],
    ["a long name", { name: "x".repeat(41) }],
    ["a missing name", {}],
    ["an accent that is not a colour", { name: "A", accent: "blue" }],
    ["a short hex accent", { name: "A", accent: "#fff" }],
    ["a pale accent", { name: "A", accent: "#fde68a" }],
    ["a very dark accent", { name: "A", accent: "#1e1b4b" }],
  ])("rejects %s with 400", async (_label, body) => {
    expect((await createSpace(body)).status).toBe(400);
    expect(await list()).toHaveLength(2);
  });

  it("names the contrast problem for a low-contrast accent", async () => {
    const res = await createSpace({ name: "A", accent: "#fde68a" });
    expect(JSON.stringify(await res.json())).toMatch(/contrast/);
  });
});

describe("PATCH /spaces/{id}", () => {
  it("edits name, emoji, accent and position, and clears with null", async () => {
    const [space] = await list();
    const res = await t.request(
      `/spaces/${space?.id}`,
      json("PATCH", { name: "Home", emoji: "🏠", accent: "#3b82f6", position: 9 }),
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      name: "Home",
      emoji: "🏠",
      accent: "#3b82f6",
      position: 9,
    });
    const cleared = await t.request(
      `/spaces/${space?.id}`,
      json("PATCH", { emoji: null, accent: null }),
    );
    expect(await cleared.json()).toMatchObject({ name: "Home", emoji: null, accent: null });
    expect((await list()).map((s) => s.name)).toEqual(["Work", "Home"]);
  });

  it("answers 409 for a name another space has, and 400 for an empty or bad edit", async () => {
    const [personal] = await list();
    const path = `/spaces/${personal?.id}`;
    expect((await t.request(path, json("PATCH", { name: "Work" }))).status).toBe(409);
    expect((await t.request(path, json("PATCH", {}))).status).toBe(400);
    expect((await t.request(path, json("PATCH", { accent: "#fde68a" }))).status).toBe(400);
    expect((await t.request(path, json("PATCH", { position: -1 }))).status).toBe(400);
    expect((await t.request("/spaces/not-a-uuid", json("PATCH", { name: "x" }))).status).toBe(400);
  });

  it("keeps the same name as a no-op and is 404 for an unknown or archived space", async () => {
    const [personal, work] = await list();
    expect(
      (await t.request(`/spaces/${personal?.id}`, json("PATCH", { name: "Personal" }))).status,
    ).toBe(200);
    expect((await t.request(`/spaces/${MISSING}`, json("PATCH", { name: "x" }))).status).toBe(404);
    await t.request(`/spaces/${work?.id}`, { method: "DELETE" });
    expect((await t.request(`/spaces/${work?.id}`, json("PATCH", { name: "x" }))).status).toBe(404);
  });
});

describe("DELETE /spaces/{id}", () => {
  it("archives an empty space and hides it from the list", async () => {
    const [, work] = await list();
    const res = await t.request(`/spaces/${work?.id}`, { method: "DELETE" });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ id: work?.id, archivedAt: expect.any(String) });
    expect((await list()).map((s) => s.name)).toEqual(["Personal"]);
    expect((await t.request(`/spaces/${work?.id}`, { method: "DELETE" })).status).toBe(404);
  });

  it("answers 409 while the space has live tasks, and keeps everything", async () => {
    const [personal] = await list();
    await createTask({ spaceId: personal?.id });
    const res = await t.request(`/spaces/${personal?.id}`, { method: "DELETE" });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: "space_not_empty" });
    expect(await list()).toHaveLength(2);
  });

  it("moves the live tasks to moveTo and archives", async () => {
    const [personal, work] = await list();
    const task = (await (await createTask({ spaceId: personal?.id })).json()) as Task;
    const res = await t.request(`/spaces/${personal?.id}?moveTo=${work?.id}`, { method: "DELETE" });
    expect(res.status).toBe(200);
    const tasks = ((await (await t.request("/tasks")).json()) as { tasks: Task[] }).tasks;
    expect(tasks.find((x) => x.id === task.id)?.spaceId).toBe(work?.id);
  });

  it("answers 404 for a moveTo that is unknown, archived or the space itself, and moves nothing", async () => {
    const [personal, work] = await list();
    await createSpace({ name: "Gym" });
    const gym = (await list())[2];
    await createTask({ spaceId: personal?.id });
    await t.request(`/spaces/${gym?.id}`, { method: "DELETE" });
    for (const target of [MISSING, gym?.id, personal?.id]) {
      const res = await t.request(`/spaces/${personal?.id}?moveTo=${target}`, { method: "DELETE" });
      expect(res.status).toBe(404);
    }
    expect(
      (await t.request(`/spaces/${personal?.id}?moveTo=nope`, { method: "DELETE" })).status,
    ).toBe(400);
    expect(work).toBeDefined();
    expect(await list()).toHaveLength(2);
  });

  it("refuses to archive the last live space", async () => {
    const [personal, work] = await list();
    await t.request(`/spaces/${work?.id}`, { method: "DELETE" });
    const res = await t.request(`/spaces/${personal?.id}`, { method: "DELETE" });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: "last_space" });
  });
});

describe("tasks and spaces", () => {
  it("creates in the default space without spaceId (the first one by default)", async () => {
    const [personal] = await list();
    const task = (await (await createTask({})).json()) as Task;
    expect(task.spaceId).toBe(personal?.id);
  });

  it("creates in the chosen space", async () => {
    const [, work] = await list();
    const res = await createTask({ spaceId: work?.id });
    expect(res.status).toBe(201);
    expect(((await res.json()) as Task).spaceId).toBe(work?.id);
  });

  it("answers 404 for an unknown or archived space and 400 for a malformed id", async () => {
    const [personal, work] = await list();
    await t.request(`/spaces/${work?.id}`, { method: "DELETE" });
    expect((await createTask({ spaceId: MISSING })).status).toBe(404);
    expect((await createTask({ spaceId: work?.id })).status).toBe(404);
    expect((await createTask({ spaceId: "nope" })).status).toBe(400);
    expect(((await (await t.request("/tasks")).json()) as { tasks: Task[] }).tasks).toEqual([]);
    expect(personal).toBeDefined();
  });

  it("moves a task with PUT /tasks/{id}/space and filters with ?space=", async () => {
    const [personal, work] = await list();
    const a = (await (await createTask({ title: "a" })).json()) as Task;
    await createTask({ title: "b" });
    const res = await t.request(`/tasks/${a.id}/space`, json("PUT", { spaceId: work?.id }));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ id: a.id, spaceId: work?.id });
    const titles = async (space: string | undefined) =>
      ((await (await t.request(`/tasks?space=${space}`)).json()) as { tasks: Task[] }).tasks.map(
        (x) => x.title,
      );
    expect(await titles(work?.id)).toEqual(["a"]);
    expect(await titles(personal?.id)).toEqual(["b"]);
    expect(((await (await t.request("/tasks")).json()) as { tasks: Task[] }).tasks).toHaveLength(2);
    expect((await t.request("/tasks?space=nope")).status).toBe(400);
  });

  it("move answers 404 for an unknown task or space, 400 for a bad body", async () => {
    const [, work] = await list();
    const task = (await (await createTask({})).json()) as Task;
    expect(
      (await t.request(`/tasks/${MISSING}/space`, json("PUT", { spaceId: work?.id }))).status,
    ).toBe(404);
    expect(
      (await t.request(`/tasks/${task.id}/space`, json("PUT", { spaceId: MISSING }))).status,
    ).toBe(404);
    expect((await t.request(`/tasks/${task.id}/space`, json("PUT", {}))).status).toBe(400);
    await t.request(`/spaces/${work?.id}`, { method: "DELETE" });
    expect(
      (await t.request(`/tasks/${task.id}/space`, json("PUT", { spaceId: work?.id }))).status,
    ).toBe(404);
  });
});

describe("capture tokens", () => {
  const capture = async (body: Record<string, unknown>) => {
    const { token } = await t.auth.createToken(DEFAULT_USER_ID, "phone", "capture");
    return t.app.request("/tasks", {
      ...json("POST", { title: "from phone", ...body }),
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    });
  };

  it("creates into the default space", async () => {
    const [, work] = await list();
    await t.request("/me", json("PATCH", { defaultSpaceId: work?.id }));
    const res = await capture({});
    expect(res.status).toBe(201);
    expect(((await res.json()) as Task).spaceId).toBe(work?.id);
  });

  it("cannot choose a space (403) and cannot call any space route", async () => {
    const [personal] = await list();
    expect((await capture({ spaceId: personal?.id })).status).toBe(403);
    const { token } = await t.auth.createToken(DEFAULT_USER_ID, "phone2", "capture");
    const headers = { authorization: `Bearer ${token}` };
    expect((await t.app.request("/spaces", { headers })).status).toBe(403);
    expect(
      (
        await t.app.request(`/tasks/${MISSING}/space`, {
          ...json("PUT", { spaceId: personal?.id }),
          headers,
        })
      ).status,
    ).toBe(403);
  });
});

describe("idempotent create with a space", () => {
  const key = "0190a000-0000-7000-8000-000000000001";
  const send = (body: Record<string, unknown>) => createTask(body, { "idempotency-key": key });

  it("replays the same space and refuses a retry with a different one", async () => {
    const [personal, work] = await list();
    const first = await send({ spaceId: personal?.id });
    expect(first.status).toBe(201);
    const again = await send({ spaceId: personal?.id });
    expect(again.status).toBe(200);
    expect(((await again.json()) as Task).id).toBe(((await first.json()) as Task).id);
    const other = await send({ spaceId: work?.id });
    expect(other.status).toBe(422);
    expect(await other.json()).toMatchObject({ error: "idempotency_key_reused" });
  });

  it("counts a missing spaceId and an explicit one as different bodies", async () => {
    const [personal] = await list();
    expect((await send({})).status).toBe(201);
    expect((await send({ spaceId: personal?.id })).status).toBe(422);
  });
});

describe("default space", () => {
  it("GET /me returns it, PATCH /me changes it and new tasks follow", async () => {
    const [personal, work] = await list();
    expect((await me()).defaultSpaceId).toBe(personal?.id);
    const res = await t.request("/me", json("PATCH", { defaultSpaceId: work?.id }));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ defaultSpaceId: work?.id });
    expect(((await (await createTask({})).json()) as Task).spaceId).toBe(work?.id);
  });

  it("changes the zone and the default in one request, and the zone alone keeps the default", async () => {
    const [, work] = await list();
    await t.request("/me", json("PATCH", { defaultSpaceId: work?.id, timezone: "Asia/Tokyo" }));
    await t.request("/me", json("PATCH", { timezone: "UTC" }));
    expect(await me()).toMatchObject({ defaultSpaceId: work?.id, timezone: "UTC" });
  });

  it("refuses an unknown, archived or malformed default, and an empty body", async () => {
    const [personal, work] = await list();
    await t.request(`/spaces/${work?.id}`, { method: "DELETE" });
    expect((await t.request("/me", json("PATCH", { defaultSpaceId: MISSING }))).status).toBe(404);
    expect((await t.request("/me", json("PATCH", { defaultSpaceId: work?.id }))).status).toBe(404);
    expect((await t.request("/me", json("PATCH", { defaultSpaceId: "nope" }))).status).toBe(400);
    expect((await t.request("/me", json("PATCH", {}))).status).toBe(400);
    expect((await me()).defaultSpaceId).toBe(personal?.id);
  });

  it("falls back to the first live space when the default is archived", async () => {
    const [personal, work] = await list();
    await t.request("/me", json("PATCH", { defaultSpaceId: work?.id }));
    const res = await t.request(`/spaces/${work?.id}`, { method: "DELETE" });
    expect(res.status).toBe(200);
    expect((await me()).defaultSpaceId).toBe(personal?.id);
    expect(((await (await createTask({})).json()) as Task).spaceId).toBe(personal?.id);
  });

  it("moves the default's tasks with moveTo and still falls back", async () => {
    const [personal, work] = await list();
    await t.request("/me", json("PATCH", { defaultSpaceId: personal?.id }));
    await createTask({});
    const res = await t.request(`/spaces/${personal?.id}?moveTo=${work?.id}`, { method: "DELETE" });
    expect(res.status).toBe(200);
    expect((await me()).defaultSpaceId).toBe(work?.id);
  });
});
