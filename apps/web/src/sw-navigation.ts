/**
 * Navigations the service worker must never answer with the cached `index.html`.
 * They are handled by the server: the API under `/api`, and `/auth/*` at the root,
 * where Google redirects after sign-in (`${BASE_URL}/auth/callback`). If the worker
 * served the app shell there, the callback would never run and no session cookie
 * would be set, leaving the user stuck on the sign-in screen until a hard refresh.
 */
export const SW_NAVIGATION_DENYLIST: RegExp[] = [/^\/api(\/|$)/, /^\/auth\//];

/** Whether the service worker answers a navigation to `url` (path + query) with the app shell. */
export function servedByServiceWorker(url: string): boolean {
  return !SW_NAVIGATION_DENYLIST.some((pattern) => pattern.test(url));
}
