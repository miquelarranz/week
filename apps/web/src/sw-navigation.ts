/**
 * Navigations the service worker must never answer with the cached `index.html`: the server's
 * own areas, and anything that names a file (a missing asset is a 404, not the app).
 * - `/api`, and `/auth/*` at the root, where Google redirects after sign-in
 *   (`${BASE_URL}/auth/callback`). If the worker served the app shell there, the callback would
 *   never run and no session cookie would be set, leaving the user stuck on the sign-in screen.
 * - `/mcp`, `/.well-known`, `/health`, `/status` and the OAuth endpoints.
 * Everything else in scope (every view, `/tasks/<id>`, unknown routes) gets the app shell, offline
 * too, so a deep link opens in the installed app without a connection.
 *
 * Keep the segments equal to `SERVER_PATH_SEGMENTS` in `@week/shared` (a test checks it). They are
 * repeated here because `vite.config.ts` imports this file before workspace packages can load.
 */
export const SERVER_SEGMENTS = [
  "api",
  "auth",
  "mcp",
  ".well-known",
  "health",
  "status",
  "register",
  "authorize",
  "token",
];

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export const SW_NAVIGATION_DENYLIST: RegExp[] = [
  new RegExp(`^/(${SERVER_SEGMENTS.map(escapeRegExp).join("|")})(/|\\?|$)`),
  // A path whose last segment has an extension, e.g. /assets/app.js.
  /\/[^/?]+\.[a-z0-9]+(\?|$)/i,
];

/** Whether the service worker answers a navigation to `url` (path + query) with the app shell. */
export function servedByServiceWorker(url: string): boolean {
  return !SW_NAVIGATION_DENYLIST.some((pattern) => pattern.test(url));
}
