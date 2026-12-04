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

  it("is a list of regular expressions workbox can use", () => {
    expect(SW_NAVIGATION_DENYLIST.every((r) => r instanceof RegExp)).toBe(true);
  });
});
