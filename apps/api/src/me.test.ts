import type { Task } from "@week/shared";
import { describe, expect, it } from "vitest";
import { createTaskService, DEFAULT_USER_ID } from "./services/tasks";
import { MemoryTaskStore } from "./store/task-store.memory";
import { createTestApp, createTwoUserApp } from "./test-helpers";

const json = (method: string, body: unknown) => ({
  method,
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

async function setup(now: Date) {
  let clock = now;
  const store = new MemoryTaskStore();
  const t = await createTwoUserApp(createTaskService(store, () => clock));
  const setZone = (r: typeof t.request, timezone: string) => r("/me", json("PATCH", { timezone }));
  const plan = async (r: typeof t.request, day: string) => {
    const task = (await (await r("/tasks", json("POST", { title: "x" }))).json()) as Task;
    return r(`/tasks/${task.id}/planned-date`, json("PUT", { plannedDate: day }));
  };
  return {
    ...t,
    store,
    setZone,
    plan,
    setNow: (d: Date) => {
      clock = d;
    },
  };
}

describe("GET /me and PATCH /me", () => {
  it("defaults to Europe/Madrid and returns the user", async () => {
    const { request } = await createTestApp(createTaskService(new MemoryTaskStore()));
    const res = await request("/me");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      id: DEFAULT_USER_ID,
      email: "me@example.com",
      name: "me",
      timezone: "Europe/Madrid",
      theme: "original",
      defaultSpaceId: expect.any(String),
    });
  });

  it("saves a valid zone and returns it on the next read", async () => {
    const { request } = await createTestApp(createTaskService(new MemoryTaskStore()));
    const res = await request("/me", json("PATCH", { timezone: "America/New_York" }));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ timezone: "America/New_York" });
    expect(await (await request("/me")).json()).toMatchObject({ timezone: "America/New_York" });
  });

  it.each([
    ["empty", { timezone: "" }],
    ["unknown", { timezone: "Mars/Olympus" }],
    ["an offset", { timezone: "+02:00" }],
    ["not a string", { timezone: 3 }],
    ["missing", {}],
  ])("answers 400 for a zone that is %s and keeps the old one", async (_name, body) => {
    const { request } = await createTestApp(createTaskService(new MemoryTaskStore()));
    const res = await request("/me", json("PATCH", body));
    expect(res.status).toBe(400);
    expect(await (await request("/me")).json()).toMatchObject({ timezone: "Europe/Madrid" });
  });

  it("saves a theme alone, keeping the timezone", async () => {
    const { request } = await createTestApp(createTaskService(new MemoryTaskStore()));
    const res = await request("/me", json("PATCH", { theme: "fjord" }));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ theme: "fjord", timezone: "Europe/Madrid" });
    expect(await (await request("/me")).json()).toMatchObject({ theme: "fjord" });
  });

  it("saves timezone and theme together", async () => {
    const { request } = await createTestApp(createTaskService(new MemoryTaskStore()));
    const res = await request("/me", json("PATCH", { timezone: "Asia/Tokyo", theme: "bloom" }));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ timezone: "Asia/Tokyo", theme: "bloom" });
  });

  it("keeps the theme when only the timezone changes", async () => {
    const { request } = await createTestApp(createTaskService(new MemoryTaskStore()));
    await request("/me", json("PATCH", { theme: "slate" }));
    await request("/me", json("PATCH", { timezone: "UTC" }));
    expect(await (await request("/me")).json()).toMatchObject({ theme: "slate", timezone: "UTC" });
  });

  it.each([
    ["unknown", { theme: "neon" }],
    ["not a string", { theme: 3 }],
    ["empty", { theme: "" }],
    ["alongside a valid timezone", { theme: "neon", timezone: "UTC" }],
  ])("answers 400 for a theme that is %s and changes nothing", async (_name, body) => {
    const { request } = await createTestApp(createTaskService(new MemoryTaskStore()));
    expect((await request("/me", json("PATCH", body))).status).toBe(400);
    expect(await (await request("/me")).json()).toMatchObject({
      theme: "original",
      timezone: "Europe/Madrid",
    });
  });

  it("answers 401 without credentials", async () => {
    const { app } = await createTestApp(createTaskService(new MemoryTaskStore()));
    expect((await app.request("/me")).status).toBe(401);
    expect((await app.request("/me", json("PATCH", { timezone: "UTC" }))).status).toBe(401);
    expect((await app.request("/me", json("PATCH", { theme: "fjord" }))).status).toBe(401);
  });
});

describe("the user's timezone decides today", () => {
  // 2026-12-02 23:30 UTC: Wednesday in Los Angeles, already Thursday 3 Dec (00:30) in Madrid.
  const LATE = new Date("2026-12-02T23:30:00Z");

  it("accepts or refuses the same day depending on the zone, per user", async () => {
    const t = await setup(LATE);
    await t.setZone(t.other.request, "America/Los_Angeles");
    expect((await t.plan(t.request, "2026-12-02")).status).toBe(422);
    expect((await t.plan(t.other.request, "2026-12-02")).status).toBe(200);
  });

  it("a change right at the day boundary applies from the next request", async () => {
    const t = await setup(LATE);
    expect((await t.plan(t.request, "2026-12-02")).status).toBe(422);
    await t.setZone(t.request, "America/Los_Angeles");
    expect((await t.plan(t.request, "2026-12-02")).status).toBe(200);
    await t.setZone(t.request, "Pacific/Auckland"); // already Thursday afternoon there
    expect((await t.plan(t.request, "2026-12-03")).status).toBe(200);
    expect((await t.plan(t.request, "2026-12-02")).status).toBe(422);
  });

  it("a zone far from the server's gets its own day", async () => {
    const t = await setup(new Date("2026-12-02T16:00:00Z"));
    await t.setZone(t.request, "Pacific/Kiritimati"); // UTC+14: already 3 Dec
    expect((await t.plan(t.request, "2026-12-02")).status).toBe(422);
    expect((await t.plan(t.other.request, "2026-12-02")).status).toBe(200);
  });
});

describe("the user's timezone decides the week for the rollover", () => {
  // Sun 6 Dec 2026 23:30 UTC: Madrid is on Monday 7 Dec (new week), Los Angeles on Sunday.
  const SUNDAY_NIGHT = new Date("2026-12-06T23:30:00Z");
  const notice = async (r: (p: string) => Response | Promise<Response>) =>
    ((await (await r("/rollover/notice")).json()) as { moved: number }).moved;

  it("rolls over for the user already in the new week, not for the other", async () => {
    const t = await setup(new Date("2026-12-02T10:00:00Z"));
    await t.setZone(t.other.request, "America/Los_Angeles");
    await t.plan(t.request, "2026-12-03");
    await t.plan(t.other.request, "2026-12-03");
    t.setNow(SUNDAY_NIGHT);
    expect(await notice(t.request)).toBe(1);
    expect(await notice(t.other.request)).toBe(0);
    const planned = async (id: string) => (await t.store.list(id))[0]?.plannedDate;
    expect(await planned(DEFAULT_USER_ID)).toBeNull();
    expect(await planned(t.other.id)).toBe("2026-12-03");
  });

  it("Madrid's spring-forward Sunday is still one week", async () => {
    // Clocks go forward Sun 29 Mar 2026 at 01:00 UTC; Madrid's Monday starts 22:00 UTC.
    const t = await setup(new Date("2026-03-29T12:00:00Z"));
    await t.plan(t.request, "2026-03-29");
    t.setNow(new Date("2026-03-29T21:59:00Z")); // Sunday 23:59 in Madrid
    expect(await notice(t.request)).toBe(0);
    t.setNow(new Date("2026-03-29T22:00:00Z")); // Monday 00:00 in Madrid
    expect(await notice(t.request)).toBe(1);
  });

  it("Auckland's clocks-back Sunday is still one week", async () => {
    // Auckland leaves DST Sun 5 Apr 2026; Monday 6 Apr 00:00 NZST is Sun 12:00 UTC.
    const t = await setup(new Date("2026-04-04T00:00:00Z"));
    await t.setZone(t.request, "Pacific/Auckland");
    await t.plan(t.request, "2026-04-05");
    t.setNow(new Date("2026-04-05T11:59:00Z"));
    expect(await notice(t.request)).toBe(0);
    t.setNow(new Date("2026-04-05T12:00:00Z"));
    expect(await notice(t.request)).toBe(1);
  });
});
