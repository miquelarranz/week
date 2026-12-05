import { SERVER_PATH_SEGMENTS } from "@week/shared";
import { describe, expect, it } from "vitest";
import { SW_NAVIGATION_DENYLIST, servedByServiceWorker } from "./sw-navigation";

describe("service worker navigation fallback", () => {
  it("lets the Google OAuth callback reach the server", () => {
    expect(servedByServiceWorker("/auth/callback?state=abc&code=xyz")).toBe(false);
    expect(servedByServiceWorker("/auth/login")).toBe(false);
  });

  it("lets every /api navigation reach the server", () => {
    expect(servedByServiceWorker("/api/auth/login")).toBe(false);
    expect(servedByServiceWorker("/api/auth/callback?code=1")).toBe(false);
    expect(servedByServiceWorker("/api")).toBe(false);
  });

  it("serves client-side routes from the cached app shell", () => {
    expect(servedByServiceWorker("/")).toBe(true);
    expect(servedByServiceWorker("/capture")).toBe(true);
    expect(servedByServiceWorker("/authors")).toBe(true);
    expect(servedByServiceWorker("/apis")).toBe(true);
  });

  it("serves every view and deep link from the app shell, offline included", () => {
    for (const url of [
      "/week",
      "/today",
      "/matrix?move=t1",
      "/tasks/0190abcd-0000-7000-8000-000000000001",
      "/account",
      "/capture",
      "/does/not/exist",
    ]) {
      expect(servedByServiceWorker(url), url).toBe(true);
    }
  });

  it("lets every server area reach the server (kept in step with the server's list)", () => {
    for (const segment of SERVER_PATH_SEGMENTS) {
      expect(servedByServiceWorker(`/${segment}`), segment).toBe(false);
      expect(servedByServiceWorker(`/${segment}/x?y=1`), segment).toBe(false);
    }
  });

  it("does not answer a file request with the app shell", () => {
    expect(servedByServiceWorker("/assets/missing.js")).toBe(false);
    expect(servedByServiceWorker("/favicon.ico")).toBe(false);
    expect(servedByServiceWorker("/tasks/a.b")).toBe(false);
  });

  it("is a list of regular expressions workbox can use", () => {
    expect(SW_NAVIGATION_DENYLIST.every((r) => r instanceof RegExp)).toBe(true);
  });
});
