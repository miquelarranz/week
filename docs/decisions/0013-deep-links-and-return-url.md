# 0013: Deep links and the sign-in return URL

Status: accepted (2026-12-05), implemented in MIQ-76

Every view has a URL (MIQ-75). A pasted link, a link opened from outside the app, or a link opened while signed out must land on that view.

## Decisions

- **Server fallback.** `withWeb` answers a GET/HEAD that accepts HTML with `index.html`, for any path except the server's own areas (`SERVER_PATH_SEGMENTS` in `@week/shared`: `api`, `auth`, `mcp`, `.well-known`, `health`, `status`, `register`, `authorize`, `token`) and paths that name a file (last segment has an extension). A missing file is a JSON 404, never HTML. `/tasks` is both a view and an API area, so the `Accept` header decides: API clients never ask for `text/html`. The old rule (a fixed list built from the route table) answered `/tasks/<id>` with a 401 JSON, which is why it was replaced.
- **Netlify previews** get `public/_redirects` (`/* /index.html 200`); real files win over the rule.
- **Return target.** The sign-in link carries `?return=<path>` when the user is not on the default view. `/auth/login` stores it in a signed, expiring (10 min), http-only cookie (`week_return`, the same `signBlob` as the connector sign-in); `/auth/callback` reads it once, checks it again and redirects to it. Anything invalid, forged or expired is ignored and the user lands on `AFTER_LOGIN_URL`. A refused account still lands on `AFTER_LOGIN_URL?signin=not_allowed`. The connector resume (`week_oauth_return`, `/authorize?...`) wins when both exist.
- **What is accepted** (`safeReturnPath`, one function in `@week/shared`, used by the web app before it sends the value and by the server twice, on login and on callback): a string up to 2048 characters starting with exactly one `/`, with no backslash, no control character (raw or percent-encoded) and a first segment that is not a server area. It is parsed against a dummy origin and must stay on it. Result is path plus query; the hash never reaches the server. Everything else (`https://host`, `//host`, `/\host`, `javascript:`, relative `week`) is dropped.
- **No origin from the user.** The redirect takes its origin from `AFTER_LOGIN_URL` (configuration), so in dev (`http://localhost:5173/`) the return stays on that origin. The Fly production value is a relative `/`.
- **Installed app.** The manifest has `id`, `scope` and `start_url` all `/`, so the browser can open in-scope links in the installed PWA where the platform supports it (Android Chrome with a WebAPK does; iOS and desktop decide themselves). The `/capture` shortcut stays.
- **Service worker.** The generated worker serves the cached app shell for every in-scope navigation, offline too. Its denylist is the server areas (so `/auth/callback` still reaches the server and sets the session) and file-like paths. The list is repeated in `apps/web/src/sw-navigation.ts` because `vite.config.ts` loads it before workspace packages can; a test keeps it equal to `SERVER_PATH_SEGMENTS`.

## Consequences

- A new server area at the root (a new first path segment) must be added to `SERVER_PATH_SEGMENTS`, or a browser navigation to it gets the app.
- A view cannot be named like a server area (`/status`, `/health`, `/token`, ...).
- An expired session during the redirect costs nothing: the cookie expires, the user lands on the default view and signs in again.
