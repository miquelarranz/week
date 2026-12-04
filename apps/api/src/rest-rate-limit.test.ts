import { describe, expect, it } from "vitest";
import { DEFAULT_REST_LIMITS, type RestRateLimits } from "./rate-limit";
import { createTaskService, DEFAULT_USER_ID } from "./services/tasks";
import { MemoryTaskStore } from "./store/task-store.memory";
import { ALLOWED_EMAIL, createTestApp, OTHER_EMAIL } from "./test-helpers";

const limits = (over: Partial<RestRateLimits>): RestRateLimits => ({
  ...DEFAULT_REST_LIMITS,
  ...over,
});
const service = () => createTaskService(new MemoryTaskStore());
const post = (body: unknown, headers: Record<string, string> = {}) => ({
  method: "POST",
  headers: { "content-type": "application/json", ...headers },
  body: JSON.stringify(body),
});

describe("REST rate limits", () => {
  it("answers 429 with Retry-After over the user limit, and works again after the window", async () => {
    let t = 1_000_000;
    const { request } = await createTestApp(
      service(),
      () => t,
      undefined,
      undefined,
      false,
      limits({ userPerMinute: 3 }),
    );
    for (let i = 0; i < 3; i++) expect((await request("/tasks")).status).toBe(200);
    const res = await request("/tasks");
    expect(res.status).toBe(429);
    expect(Number(res.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(await res.json()).toMatchObject({ error: "rate_limited" });
    t += 59_999; // last millisecond of the window: still limited
    expect((await request("/tasks")).status).toBe(429);
    t += 1;
    expect((await request("/tasks")).status).toBe(200);
  });

  it("never limits one user because of another's traffic", async () => {
    const two = await createTestApp(
      service(),
      undefined,
      [ALLOWED_EMAIL, OTHER_EMAIL],
      undefined,
      true,
      limits({ userPerMinute: 2 }),
    );
    for (let i = 0; i < 5; i++) await two.request("/tasks");
    expect((await two.request("/tasks")).status).toBe(429);
    expect((await two.other.request("/tasks")).status).toBe(200);
  });

  it("limits requests without credentials per IP, and ignores X-Forwarded-For", async () => {
    const { app } = await createTestApp(
      service(),
      undefined,
      undefined,
      undefined,
      false,
      limits({ ipPerMinute: 2 }),
    );
    const ask = (h: Record<string, string>) => app.request("/tasks", { headers: h });
    expect((await ask({ "fly-client-ip": "1.1.1.1" })).status).toBe(401);
    expect((await ask({ "fly-client-ip": "1.1.1.1", "x-forwarded-for": "9.9.9.1" })).status).toBe(
      401,
    );
    // spoofing a new forwarded address does not give a fresh bucket
    const spoofed = await ask({ "fly-client-ip": "1.1.1.1", "x-forwarded-for": "9.9.9.2" });
    expect(spoofed.status).toBe(429);
    expect(spoofed.headers.get("retry-after")).not.toBeNull();
    // another Fly-reported address is separate
    expect((await ask({ "fly-client-ip": "2.2.2.2" })).status).toBe(401);
  });

  it("blocks token guessing per IP once bad tokens pile up", async () => {
    const { app, request } = await createTestApp(
      service(),
      undefined,
      undefined,
      undefined,
      false,
      limits({ ipPerMinute: 2 }),
    );
    const guess = () =>
      app.request("/tasks", {
        headers: { authorization: "Bearer wk_nope", "fly-client-ip": "3.3.3.3" },
      });
    expect((await guess()).status).toBe(401);
    expect((await guess()).status).toBe(401);
    expect((await guess()).status).toBe(429);
    // a valid token from another address is unaffected
    expect((await request("/tasks", { headers: { "fly-client-ip": "4.4.4.4" } })).status).toBe(200);
  });

  it("is stricter on /auth/*", async () => {
    const { app } = await createTestApp(
      service(),
      undefined,
      undefined,
      undefined,
      false,
      limits({ authPerMinute: 2 }),
    );
    const login = () => app.request("/auth/login", { headers: { "fly-client-ip": "5.5.5.5" } });
    expect((await login()).status).not.toBe(429);
    expect((await login()).status).not.toBe(429);
    expect((await login()).status).toBe(429);
  });

  it("limits token creation per user", async () => {
    const { request } = await createTestApp(
      service(),
      undefined,
      undefined,
      undefined,
      false,
      limits({ tokenCreatePerHour: 1 }),
    );
    expect((await request("/tokens", post({ name: "a" }))).status).toBe(201);
    const res = await request("/tokens", post({ name: "b" }));
    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).not.toBeNull();
  });

  it("limits a capture token more tightly", async () => {
    const { request, auth } = await createTestApp(
      service(),
      undefined,
      undefined,
      undefined,
      false,
      limits({ capturePerMinute: 1 }),
    );
    const cap = await auth.createToken(DEFAULT_USER_ID, "cap", "capture");
    const add = () =>
      request("/tasks", post({ title: "x" }, { authorization: `Bearer ${cap.token}` }));
    expect((await add()).status).toBe(201);
    expect((await add()).status).toBe(429);
  });

  it("does nothing when limits are 0 (disabled)", async () => {
    const { request, app } = await createTestApp(
      service(),
      undefined,
      undefined,
      undefined,
      false,
      limits({ userPerMinute: 0, ipPerMinute: 0, authPerMinute: 0, tokenCreatePerHour: 0 }),
    );
    for (let i = 0; i < 50; i++) expect((await request("/tasks")).status).toBe(200);
    for (let i = 0; i < 50; i++) expect((await app.request("/tasks")).status).toBe(401);
  });

  it("never limits health checks", async () => {
    const { app } = await createTestApp(
      service(),
      undefined,
      undefined,
      undefined,
      false,
      limits({ ipPerMinute: 1 }),
    );
    for (let i = 0; i < 5; i++) expect((await app.request("/health")).status).not.toBe(429);
  });
});
