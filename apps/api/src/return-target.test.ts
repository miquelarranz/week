import { beforeEach, describe, expect, it } from "vitest";
import { createTaskService } from "./services/tasks";
import { MemoryTaskStore } from "./store/task-store.memory";
import { createTestApp } from "./test-helpers";

let t: Awaited<ReturnType<typeof createTestApp>>;
let clock: number;

beforeEach(async () => {
  clock = Date.parse("2026-12-02T10:00:00Z");
  t = await createTestApp(createTaskService(new MemoryTaskStore()), () => clock);
});

const cookieValue = (res: Response, name: string) => {
  for (const line of res.headers.getSetCookie()) {
    const [pair] = line.split(";");
    if (pair?.startsWith(`${name}=`)) return pair.slice(name.length + 1) || undefined;
  }
  return undefined;
};

const login = (ret?: string) =>
  t.app.request(
    ret === undefined ? "/auth/login" : `/auth/login?return=${encodeURIComponent(ret)}`,
  );

/** Google redirects back: the browser sends the state and return cookies it was given. */
async function finish(start: Response) {
  const state = cookieValue(start, "week_oauth_state") as string;
  const ret = cookieValue(start, "week_return");
  const cookies = [`week_oauth_state=${state}`, ...(ret ? [`week_return=${ret}`] : [])];
  return t.app.request(`/auth/callback?code=abc&state=${state}`, {
    headers: { cookie: cookies.join("; ") },
  });
}

describe("sign-in return target", () => {
  it.each(["/week", "/tasks/abc", "/capture", "/matrix?move=t1"])(
    "returns to %s after signing in",
    async (path) => {
      const res = await finish(await login(path));
      expect(res.status).toBe(302);
      expect(res.headers.get("location")).toBe(path);
      expect(cookieValue(res, "week_session")).toBeDefined();
    },
  );

  it.each([
    "https://evil.example/week",
    "//evil.example",
    "/\\evil.example",
    "javascript:alert(1)",
    "week",
    "/api/tasks",
    "/auth/login",
    "/mcp",
  ])("ignores the unsafe target %j and lands on the default view", async (path) => {
    const start = await login(path);
    expect(start.status).toBe(302);
    expect(cookieValue(start, "week_return")).toBeUndefined();
    expect((await finish(start)).headers.get("location")).toBe("/");
  });

  it("lands on the default view without a target", async () => {
    expect((await finish(await login())).headers.get("location")).toBe("/");
  });

  it("ignores a forged or tampered return cookie", async () => {
    const start = await login("/week");
    const state = cookieValue(start, "week_oauth_state") as string;
    const valid = cookieValue(start, "week_return");
    for (const forged of ["//evil.example", "/week", "x.y", `${valid}x`]) {
      const res = await t.app.request(`/auth/callback?code=abc&state=${state}`, {
        headers: { cookie: `week_oauth_state=${state}; week_return=${forged}` },
      });
      expect(res.headers.get("location")).toBe("/");
    }
  });

  it("lands on the default view when the return cookie expired during the sign-in", async () => {
    const start = await login("/week");
    clock += 11 * 60 * 1000;
    expect((await finish(start)).headers.get("location")).toBe("/");
  });

  it("uses the return cookie once", async () => {
    const res = await finish(await login("/week"));
    const cleared = res.headers.getSetCookie().find((l) => l.startsWith("week_return="));
    expect(cleared).toMatch(/Max-Age=0|Expires=/);
  });

  it("keeps a refused account on the default view", async () => {
    t.google.profile = { email: "stranger@example.com", emailVerified: true };
    const res = await finish(await login("/week"));
    expect(res.headers.get("location")).toBe("/?signin=not_allowed");
  });
});
