import type { Metrics, Space, Task } from "@week/shared";
import { beforeEach, describe, expect, it } from "vitest";
import { PUBLIC_PATHS } from "./handlers/require-auth";
import { connectClient } from "./oauth-test-helpers";
import { createTaskService, DEFAULT_USER_ID } from "./services/tasks";
import { MemoryTaskStore } from "./store/task-store.memory";
import {
  ALLOWED_EMAIL,
  createMemoryBackend,
  createTwoUserApp,
  OTHER_EMAIL,
  OTHER_USER_ID,
} from "./test-helpers";

// Every route that touches tasks or tokens must be scoped by the signed-in user (MIQ-63).
// `request` is user A, `other.request` is user B. To add a route: add it to ROUTES, then a test
// below that shows B cannot reach what A created. The first test fails for a route not listed.

/** Every authenticated route, and the test in this file that covers it. */
const ROUTES = [
  "GET /auth/me",
  "GET /me",
  "PATCH /me",
  "POST /tokens",
  "GET /tokens",
  "DELETE /tokens/{id}",
  "GET /oauth/grants",
  "DELETE /oauth/grants/{id}",
  "POST /tasks",
  "GET /tasks",
  "PATCH /tasks/{id}",
  "PATCH /tasks/{id}/status",
  "DELETE /tasks/{id}",
  "PUT /tasks/{id}/planned-date",
  "PUT /tasks/{id}/quadrant",
  "PUT /tasks/{id}/position",
  "GET /tasks/archived",
  "POST /tasks/{id}/archive",
  "POST /tasks/{id}/restore",
  "GET /rollover/notice",
  "DELETE /rollover/notice",
  "GET /openapi.json",
  "GET /spaces",
  "POST /spaces",
  "PATCH /spaces/{id}",
  "DELETE /spaces/{id}",
  "PUT /tasks/{id}/space",
  "GET /metrics",
];

const json = (method: string, body: unknown) => ({
  method,
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});
const MISSING_ID = "01900000-0000-7000-8000-00000000dead";

let store: MemoryTaskStore;
let t: Awaited<ReturnType<typeof createTwoUserApp>>;
let taskA: Task;

beforeEach(async () => {
  const backend = createMemoryBackend();
  store = backend.tasks;
  t = await createTwoUserApp(backend.service, undefined, undefined, backend.spaceStore);
  taskA = (await (await t.request("/tasks", json("POST", { title: "A's task" }))).json()) as Task;
});

const unchanged = async () => {
  expect(await store.list(DEFAULT_USER_ID)).toMatchObject([
    { id: taskA.id, title: "A's task", status: "todo", quadrant: "do", plannedDate: null },
  ]);
  expect((await store.list(DEFAULT_USER_ID))[0]?.position).toBe(taskA.position);
};

describe("route coverage", () => {
  it("lists every authenticated route of the app", () => {
    const real = [
      ...new Set(
        t.app.routes
          .filter((r) => r.method !== "ALL")
          .map((r) => `${r.method} ${r.path.replace(/:(\w+)/g, "{$1}")}`)
          .filter((r) => !PUBLIC_PATHS.includes(r.split(" ")[1] as string)),
      ),
    ].sort();
    expect(real).toEqual([...ROUTES].sort());
  });
});

describe("capture tokens", () => {
  it("POST /tasks with B's capture token creates for B only", async () => {
    const { token } = await t.auth.createToken(OTHER_USER_ID, "phone", "capture");
    const res = await t.app.request("/tasks", {
      ...json("POST", { title: "from B's phone" }),
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    });
    expect(res.status).toBe(201);
    expect((await store.list(OTHER_USER_ID)).map((x) => x.title)).toEqual(["from B's phone"]);
    await unchanged();
  });
});

describe("tasks", () => {
  it("GET /tasks shows each user only their own", async () => {
    await t.other.request("/tasks", json("POST", { title: "B's task" }));
    const titles = async (r: typeof t.request) =>
      ((await (await r("/tasks")).json()) as { tasks: Task[] }).tasks.map((x) => x.title);
    expect(await titles(t.request)).toEqual(["A's task"]);
    expect(await titles(t.other.request)).toEqual(["B's task"]);
  });

  it("POST /tasks creates for the caller, with positions counted per user", async () => {
    const b = (await (
      await t.other.request("/tasks", json("POST", { title: "B" }))
    ).json()) as Task;
    expect(b.position).toBe(1);
    expect(await store.list(OTHER_USER_ID)).toHaveLength(1);
    expect(await store.list(DEFAULT_USER_ID)).toHaveLength(1);
  });

  it("POST /tasks: the same Idempotency-Key from another user is not a clash", async () => {
    const key = "0190a000-0000-7000-8000-000000000009";
    const send = (r: typeof t.request, title: string) =>
      r("/tasks", {
        ...json("POST", { title }),
        headers: { "content-type": "application/json", "idempotency-key": key },
      });
    const a = await send(t.request, "A with key");
    const b = await send(t.other.request, "B with key");
    expect(a.status).toBe(201);
    expect(b.status).toBe(201);
    expect(((await a.json()) as Task).id).not.toBe(((await b.json()) as Task).id);
    // B repeating its own key gets B's task, never A's.
    const again = await send(t.other.request, "B with key");
    expect(((await again.json()) as Task).title).toBe("B with key");
    expect((await store.list(OTHER_USER_ID)).map((x) => x.title)).toEqual(["B with key"]);
  });

  it("PATCH /tasks/{id} is a 404 for another user's id", async () => {
    const res = await t.other.request(`/tasks/${taskA.id}`, json("PATCH", { title: "hacked" }));
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ error: expect.stringMatching(/not_found$/) });
    await unchanged();
  });

  it("PATCH /tasks/{id}/status is a 404, with or without expectedStatus", async () => {
    for (const body of [{ status: "done" }, { status: "done", expectedStatus: "todo" }]) {
      const res = await t.other.request(`/tasks/${taskA.id}/status`, json("PATCH", body));
      expect(res.status).toBe(404);
      expect(await res.json()).toMatchObject({ error: expect.stringMatching(/not_found$/) });
    }
    await unchanged();
  });

  it("DELETE /tasks/{id} is a 404 and the task survives", async () => {
    const res = await t.other.request(`/tasks/${taskA.id}`, { method: "DELETE" });
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ error: expect.stringMatching(/not_found$/) });
    await unchanged();
  });

  it("PUT /tasks/{id}/planned-date is a 404", async () => {
    const res = await t.other.request(
      `/tasks/${taskA.id}/planned-date`,
      json("PUT", { plannedDate: "2099-01-01" }),
    );
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ error: expect.stringMatching(/not_found$/) });
    await unchanged();
  });

  it("PUT /tasks/{id}/quadrant is a 404", async () => {
    const res = await t.other.request(
      `/tasks/${taskA.id}/quadrant`,
      json("PUT", { quadrant: "eliminate" }),
    );
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ error: expect.stringMatching(/not_found$/) });
    await unchanged();
  });

  it("PUT /tasks/{id}/position is a 404 for another user's task", async () => {
    const res = await t.other.request(
      `/tasks/${taskA.id}/position`,
      json("PUT", { previousId: null, nextId: null }),
    );
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ error: expect.stringMatching(/not_found$/) });
    await unchanged();
  });

  it("PUT /tasks/{id}/position treats another user's neighbour like a missing one", async () => {
    const b = (await (
      await t.other.request("/tasks", json("POST", { title: "B" }))
    ).json()) as Task;
    const place = (neighbours: object) =>
      t.other.request(`/tasks/${b.id}/position`, json("PUT", neighbours));
    for (const key of ["previousId", "nextId"]) {
      const foreign = await place({ previousId: null, nextId: null, [key]: taskA.id });
      const missing = await place({ previousId: null, nextId: null, [key]: MISSING_ID });
      expect(foreign.status).toBe(missing.status);
      expect(await foreign.json()).toEqual(await missing.json());
      expect(foreign.status).not.toBe(200);
    }
    await unchanged();
    expect((await store.list(OTHER_USER_ID))[0]?.position).toBe(b.position);
  });

  it("an id nobody owns looks exactly like another user's id", async () => {
    const foreign = await t.other.request(`/tasks/${taskA.id}`, { method: "DELETE" });
    const missing = await t.other.request(`/tasks/${MISSING_ID}`, { method: "DELETE" });
    expect(foreign.status).toBe(missing.status);
    expect(await foreign.json()).toEqual(await missing.json());
  });

  it("A's token cannot read or change B's tasks either", async () => {
    const b = (await (
      await t.other.request("/tasks", json("POST", { title: "B" }))
    ).json()) as Task;
    expect((await t.request(`/tasks/${b.id}`, { method: "DELETE" })).status).toBe(404);
    expect(
      (await t.request(`/tasks/${b.id}/status`, json("PATCH", { status: "done" }))).status,
    ).toBe(404);
    expect(await store.list(OTHER_USER_ID)).toMatchObject([{ id: b.id, status: "todo" }]);
  });
});

describe("tokens", () => {
  it("POST /tokens makes a token for the caller; GET /tokens lists only their own", async () => {
    await t.other.request("/tokens", json("POST", { name: "b-cli" }));
    const names = async (r: typeof t.request) =>
      ((await (await r("/tokens")).json()) as { tokens: { name: string }[] }).tokens.map(
        (x) => x.name,
      );
    expect(await names(t.request)).toEqual(["test"]);
    expect((await names(t.other.request)).sort()).toEqual(["b-cli", "test"]);
  });

  it("DELETE /tokens/{id} is a 404 for another user's token, which keeps working", async () => {
    const created = (await (
      await t.request("/tokens", json("POST", { name: "a-cli" }))
    ).json()) as { id: string; token: string };
    const res = await t.other.request(`/tokens/${created.id}`, { method: "DELETE" });
    expect(res.status).toBe(404);
    const stillWorks = await t.app.request("/tasks", {
      headers: { authorization: `Bearer ${created.token}` },
    });
    expect(stillWorks.status).toBe(200);
    expect((await t.request(`/tokens/${created.id}`, { method: "DELETE" })).status).toBe(204);
  });

  it("a token acts as its owner: A's token sees A's tasks, not B's", async () => {
    await t.other.request("/tasks", json("POST", { title: "B" }));
    const res = await t.request("/tasks");
    expect(((await res.json()) as { tasks: Task[] }).tasks.map((x) => x.title)).toEqual([
      "A's task",
    ]);
  });
});

describe("connector grants (OAuth)", () => {
  const connectAs = async (who: "A" | "B") =>
    (await connectClient(t.front, t.auth, who === "A" ? ALLOWED_EMAIL : OTHER_EMAIL)).accessToken;
  const as = (token: string) => ({ headers: { authorization: `Bearer ${token}` } });

  it("a connector token acts as its user: A's connector sees A's tasks, B's sees none", async () => {
    const a = await connectAs("A");
    const b = await connectAs("B");
    const list = async (token: string) =>
      ((await (await t.app.request("/tasks", as(token))).json()) as { tasks: Task[] }).tasks;
    expect((await list(a)).map((x) => x.id)).toEqual([taskA.id]);
    expect(await list(b)).toEqual([]);
    // B's connector cannot change A's task.
    const res = await t.app.request(`/tasks/${taskA.id}/status`, {
      ...json("PATCH", { status: "done" }),
      headers: { authorization: `Bearer ${b}`, "content-type": "application/json" },
    });
    expect(res.status).toBe(404);
    await unchanged();
  });

  it("GET /oauth/grants lists only the caller's grants", async () => {
    await connectAs("A");
    const grants = async (r: typeof t.request) =>
      ((await (await r("/oauth/grants")).json()) as { grants: unknown[] }).grants;
    expect(await grants(t.request)).toHaveLength(1);
    expect(await grants(t.other.request)).toEqual([]);
  });

  it("DELETE /oauth/grants/{id} is a 404 for another user's grant, which keeps working", async () => {
    const a = await connectAs("A");
    const { grants } = (await (await t.request("/oauth/grants")).json()) as {
      grants: { id: string }[];
    };
    const id = grants[0]?.id;
    expect((await t.other.request(`/oauth/grants/${id}`, { method: "DELETE" })).status).toBe(404);
    expect((await t.app.request("/me", as(a))).status).toBe(200);
    const missing = await t.other.request(`/oauth/grants/${MISSING_ID}`, { method: "DELETE" });
    expect(missing.status).toBe(404);
  });
});

describe("account and docs", () => {
  it("GET /auth/me is the caller", async () => {
    const me = (await (await t.other.request("/auth/me")).json()) as { id: string };
    expect(me.id).toBe(OTHER_USER_ID);
  });

  it("GET /openapi.json holds no user data and needs a sign-in", async () => {
    expect((await t.app.request("/openapi.json")).status).toBe(401);
    expect((await t.request("/openapi.json")).status).toBe(200);
  });
});

describe("weekly rollover per user", () => {
  // Wed 2 Dec 2026 11:00 in Madrid, then Mon 7 Dec 2026 09:00: the first request of a new week.
  const WEDNESDAY = new Date("2026-12-02T10:00:00Z");
  const NEXT_MONDAY = new Date("2026-12-07T08:00:00Z");
  let now = WEDNESDAY;
  let tb: Task;

  beforeEach(async () => {
    now = WEDNESDAY;
    store = new MemoryTaskStore();
    t = await createTwoUserApp(createTaskService(store, () => now));
    taskA = (await (await t.request("/tasks", json("POST", { title: "A" }))).json()) as Task;
    tb = (await (await t.other.request("/tasks", json("POST", { title: "B" }))).json()) as Task;
    await store.setPlannedDate(DEFAULT_USER_ID, taskA.id, "2026-12-01");
    await store.setPlannedDate(OTHER_USER_ID, tb.id, "2026-12-01");
    now = NEXT_MONDAY;
  });

  const planned = async (userId: string) => (await store.list(userId))[0]?.plannedDate;
  const notice = async (r: typeof t.request) =>
    ((await (await r("/rollover/notice")).json()) as { moved: number }).moved;

  it("one user's first request rolls only their own tasks", async () => {
    expect(await notice(t.request)).toBe(1);
    expect(await planned(DEFAULT_USER_ID)).toBeNull();
    expect(await planned(OTHER_USER_ID)).toBe("2026-12-01");
  });

  it("each user gets their own rollover and their own notice", async () => {
    await t.request("/tasks");
    expect(await notice(t.other.request)).toBe(1);
    expect(await planned(OTHER_USER_ID)).toBeNull();
    expect(await notice(t.request)).toBe(1);
  });

  it("dismissing the notice only clears the caller's", async () => {
    await t.request("/tasks");
    await t.other.request("/tasks");
    expect((await t.request("/rollover/notice", { method: "DELETE" })).status).toBe(204);
    expect(await notice(t.request)).toBe(0);
    expect(await notice(t.other.request)).toBe(1);
  });
});

describe("archive", () => {
  const post = (r: typeof t.request, path: string) => r(path, { method: "POST" });
  const archivedIds = async (r: typeof t.request) =>
    ((await (await r("/tasks/archived")).json()) as { tasks: Task[] }).tasks.map((x) => x.id);

  beforeEach(async () => {
    await t.request(`/tasks/${taskA.id}/status`, json("PATCH", { status: "done" }));
  });

  it("GET /tasks/archived lists only the caller's archived tasks", async () => {
    await post(t.request, `/tasks/${taskA.id}/archive`);
    expect(await archivedIds(t.request)).toEqual([taskA.id]);
    expect(await archivedIds(t.other.request)).toEqual([]);
  });

  it("POST /tasks/{id}/archive on another user's task is 404 and changes nothing", async () => {
    expect((await post(t.other.request, `/tasks/${taskA.id}/archive`)).status).toBe(404);
    expect(await archivedIds(t.request)).toEqual([]);
    expect((await store.list(DEFAULT_USER_ID))[0]?.archivedAt).toBeNull();
  });

  it("POST /tasks/{id}/restore on another user's archived task is 404 and changes nothing", async () => {
    await post(t.request, `/tasks/${taskA.id}/archive`);
    expect((await post(t.other.request, `/tasks/${taskA.id}/restore`)).status).toBe(404);
    expect(await archivedIds(t.request)).toEqual([taskA.id]);
  });

  it("the automatic archive of one user leaves the other's done tasks alone", async () => {
    const taskB = (await (
      await t.other.request("/tasks", json("POST", { title: "B's" }))
    ).json()) as Task;
    await t.other.request(`/tasks/${taskB.id}/status`, json("PATCH", { status: "done" }));
    store.setCompletedAt(taskA.id, new Date("2020-01-01T00:00:00Z"));
    store.setCompletedAt(taskB.id, new Date("2020-01-01T00:00:00Z"));
    expect(await store.archiveDoneBefore(DEFAULT_USER_ID, new Date())).toBe(1);
    expect(await archivedIds(t.request)).toEqual([taskA.id]);
    expect(await archivedIds(t.other.request)).toEqual([]);
  });
});

describe("me", () => {
  const zone = async (r: typeof t.request) =>
    ((await (await r("/me")).json()) as { timezone: string }).timezone;

  it("PATCH /me changes only the caller's timezone", async () => {
    const res = await t.request("/me", json("PATCH", { timezone: "Asia/Tokyo" }));
    expect(res.status).toBe(200);
    expect(await zone(t.request)).toBe("Asia/Tokyo");
    expect(await zone(t.other.request)).toBe("Europe/Madrid");
  });

  it("PATCH /me changes only the caller's theme", async () => {
    const res = await t.request("/me", json("PATCH", { theme: "dune" }));
    expect(res.status).toBe(200);
    const theme = async (r: typeof t.request) =>
      ((await (await r("/me")).json()) as { theme: string }).theme;
    expect(await theme(t.request)).toBe("dune");
    expect(await theme(t.other.request)).toBe("original");
  });

  it("GET /me returns the caller, never another user", async () => {
    const me = (await (await t.other.request("/me")).json()) as { id: string };
    expect(me.id).toBe(OTHER_USER_ID);
  });
});

describe("spaces", () => {
  const spacesOf = async (r: typeof t.request) =>
    ((await (await r("/spaces")).json()) as { spaces: Space[] }).spaces;

  it("GET /spaces lists only the caller's own spaces", async () => {
    const [a, b] = [await spacesOf(t.request), await spacesOf(t.other.request)];
    expect(a).toHaveLength(2);
    expect(b).toHaveLength(2);
    expect(a.map((s) => s.id).filter((id) => b.some((x) => x.id === id))).toEqual([]);
  });

  it("POST /spaces creates for the caller only, and the same name is free for B", async () => {
    expect((await t.request("/spaces", json("POST", { name: "Gym" }))).status).toBe(201);
    expect((await t.other.request("/spaces", json("POST", { name: "Gym" }))).status).toBe(201);
    expect(await spacesOf(t.request)).toHaveLength(3);
  });

  it("PATCH /spaces/{id} is a 404 for another user's space and changes nothing", async () => {
    const [space] = await spacesOf(t.request);
    const res = await t.other.request(`/spaces/${space?.id}`, json("PATCH", { name: "hacked" }));
    expect(res.status).toBe(404);
    expect((await spacesOf(t.request))[0]?.name).toBe(space?.name);
  });

  it("DELETE /spaces/{id} is a 404 for another user's space, with or without moveTo", async () => {
    const [a1, a2] = await spacesOf(t.request);
    const [b1] = await spacesOf(t.other.request);
    expect((await t.other.request(`/spaces/${a1?.id}`, { method: "DELETE" })).status).toBe(404);
    expect(
      (await t.other.request(`/spaces/${b1?.id}?moveTo=${a2?.id}`, { method: "DELETE" })).status,
    ).toBe(404);
    expect(await spacesOf(t.request)).toHaveLength(2);
    expect(await spacesOf(t.other.request)).toHaveLength(2);
  });

  it("PUT /tasks/{id}/space cannot move a task into another user's space", async () => {
    const [b1] = await spacesOf(t.other.request);
    const res = await t.request(`/tasks/${taskA.id}/space`, json("PUT", { spaceId: b1?.id }));
    expect(res.status).toBe(404);
    expect((await store.list(DEFAULT_USER_ID))[0]?.spaceId).toBe(taskA.spaceId);
  });

  it("PUT /tasks/{id}/space is a 404 for another user's task", async () => {
    const [b1] = await spacesOf(t.other.request);
    const res = await t.other.request(`/tasks/${taskA.id}/space`, json("PUT", { spaceId: b1?.id }));
    expect(res.status).toBe(404);
    await unchanged();
  });

  it("POST /tasks cannot create into another user's space", async () => {
    const [b1] = await spacesOf(t.other.request);
    const res = await t.request("/tasks", json("POST", { title: "x", spaceId: b1?.id }));
    expect(res.status).toBe(404);
    expect(await store.list(DEFAULT_USER_ID)).toHaveLength(1);
  });

  it("GET /tasks?space= with another user's space is an empty list", async () => {
    const [b1] = await spacesOf(t.other.request);
    await t.other.request("/tasks", json("POST", { title: "B's", spaceId: b1?.id }));
    const res = await t.request(`/tasks?space=${b1?.id}`);
    expect(((await res.json()) as { tasks: Task[] }).tasks).toEqual([]);
  });

  it("PATCH /me cannot make another user's space the default", async () => {
    const [b1] = await spacesOf(t.other.request);
    const res = await t.request("/me", json("PATCH", { defaultSpaceId: b1?.id }));
    expect(res.status).toBe(404);
    const me = (await (await t.request("/me")).json()) as { defaultSpaceId: string };
    expect(me.defaultSpaceId).not.toBe(b1?.id);
  });
});

describe("metrics", () => {
  const metrics = async (r: typeof t.request, query = "") => {
    const res = await r(`/metrics${query}`);
    expect(res.status).toBe(200);
    return (await res.json()) as Metrics;
  };
  const added = (m: Metrics) => m.weeks.reduce((sum, w) => sum + w.added, 0);

  it("GET /metrics never counts another user's tasks, even when B asks for A's space", async () => {
    await t.request(`/tasks/${taskA.id}/status`, json("PATCH", { status: "done" }));
    expect(added(await metrics(t.request))).toBe(1);
    for (const query of ["", `?space=${taskA.spaceId}`]) {
      const body = await metrics(t.other.request, query);
      expect(added(body)).toBe(0);
      expect(body.closedByQuadrant.do).toBe(0);
      expect(body.backlog.total).toBe(0);
      expect(body.thisWeek).toMatchObject({ planned: 0, done: 0 });
    }
  });
});
