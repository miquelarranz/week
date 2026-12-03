import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTaskService } from "./services/tasks";
import { MemoryTaskStore } from "./store/task-store.memory";
import { createTestApp } from "./test-helpers";
import { withWeb } from "./web";

let dir: string;
let app: ReturnType<typeof withWeb>;
let bearer: { authorization: string };

const html = { accept: "text/html,application/xhtml+xml" };

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "week-web-"));
  mkdirSync(join(dir, "assets"));
  writeFileSync(join(dir, "index.html"), "<html>SPA</html>");
  writeFileSync(join(dir, "assets", "app.js"), "console.log(1)");
  const test = await createTestApp(createTaskService(new MemoryTaskStore()));
  bearer = { authorization: `Bearer ${test.token}` };
  app = withWeb(test.app, dir);
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("withWeb", () => {
  it("serves index.html at / and static assets without a session", async () => {
    const root = await app.request("/", { headers: html });
    expect(root.status).toBe(200);
    expect(await root.text()).toContain("SPA");
    const asset = await app.request("/assets/app.js");
    expect(asset.status).toBe(200);
    expect(await asset.text()).toBe("console.log(1)");
  });

  it("falls back to index.html for client-side routes on navigation", async () => {
    const res = await app.request("/capture", { headers: html });
    expect(res.status).toBe(200);
    expect(await res.text()).toContain("SPA");
  });

  it("does not fall back for non-navigation requests", async () => {
    const json = await app.request("/capture", { headers: { accept: "application/json" } });
    expect(json.status).toBe(401);
    const post = await app.request("/capture", { method: "POST", headers: html });
    expect(post.status).toBe(401);
    const missing = await app.request("/assets/nope.js");
    expect(missing.status).toBe(401);
  });

  it("keeps /health and the root API routes outside the fallback", async () => {
    const health = await app.request("/health", { headers: html });
    expect(health.status).toBe(200);
    expect(await health.json()).toMatchObject({ status: "ok" });
    const login = await app.request("/auth/login", { headers: html });
    expect(login.status).toBe(302);
    const tasks = await app.request("/tasks", { headers: { ...html, ...bearer } });
    expect(tasks.status).toBe(200);
    expect(await tasks.json()).toHaveProperty("tasks");
  });

  it("accepts the /api prefix and keeps auth", async () => {
    expect((await app.request("/api/health")).status).toBe(200);
    expect((await app.request("/api/tasks")).status).toBe(401);
    expect((await app.request("/api/tasks", { headers: bearer })).status).toBe(200);
    expect((await app.request("/api/auth/login")).status).toBe(302);
  });

  it("answers 404 JSON for unknown paths under /api", async () => {
    const res = await app.request("/api/nope", { headers: { ...html, ...bearer } });
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ error: "not_found" });
  });
});
