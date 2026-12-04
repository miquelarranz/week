# @week/api

Hono REST API (Zod-validated, OpenAPI generated from the schemas) on Postgres with Drizzle.

## Layout

One file per feature in each layer, so features do not collide: `src/handlers/<feature>.ts`, `src/services/<feature>.ts`, `src/store/<feature>-store.ts` (interface) with `.pg.ts` and `.memory.ts` implementations. `src/app.ts` builds the Hono app from a service (`createApp(service)`); `src/server.ts` wires Postgres and starts it. Schema in `src/db/schema.ts`, migrations in `drizzle/` (`pnpm --filter @week/api db:generate`, commit the output).

## Conventions

- `DELETE /tasks/{id}` removes the task for good (204; 404 when unknown or already deleted). Undo is the web app's job: it delays this call, so the API keeps no soft-delete state.
- `PATCH /tasks/{id}` edits title and/or notes (at least one; 404 unknown id). Notes are stored verbatim; escaping is the renderer's job (the web app never parses raw HTML).
- Routes use `createRoute` with schemas from `@week/shared` and are declared with `app.openapi`, so they land in the OpenAPI document. A test checks the document matches the real routes.
- Status changes (`PATCH /tasks/{id}/status`): the store does a compare-and-set when `expectedStatus` is given (one `UPDATE ... WHERE status = ...`); the service turns the result into `TaskNotFoundError` (404) or `TaskConflictError` (409). Clients send the status they last saw so a concurrent edit is refused, not overwritten.
- Stores throw `StoreUnavailableError` on database failure; `app.onError` maps it to 503. Errors are `{ error, message }`.
- Unit-test handlers and services with the in-memory store; test the Pg store against real Postgres.
- Auth: `requireAuth` (in `handlers/require-auth.ts`) guards every route except `PUBLIC_PATHS` (`/status`, health and the sign-in routes). A new public route must be added there on purpose. Valid credentials are a signed session cookie (HMAC, expiring, stateless) or a `Authorization: Bearer wk_...` personal access token (SHA-256 hash in `access_tokens`, revocable). A bad bearer token is 401 even with a valid cookie.
- Google is behind the `GoogleOAuth` interface (`src/google.ts`); tests use `FakeGoogle` and `createTestApp` from `src/test-helpers.ts`, whose `request` sends a valid token. `createApp(service, { auth, google, cookies })`.
- Token scopes (ADR 0007): `access_tokens.scope` is `full` (default) or `capture`. `requireAuth` lets a capture token through only for `POST /tasks` and answers every other route 403 `forbidden`, so new routes are refused to it by default. `c.get("scope")` is set (sessions are `full`). `verifyToken` returns `{ user, scope }`; `TokenStore.findActive` replaces `findActiveOwner`.
- `pnpm --filter @week/api token:create <name> [--email <address>] [--scope full|capture]` mints a token directly in the database (bootstrap); the owner is the user with that email (must have signed in once), default the owner user.
- Sign-in: `ALLOWED_EMAILS` (else `ALLOWED_EMAIL`) is parsed once by `resolveAllowedEmails` (`owner.ts`; `loadConfig` throws when empty or invalid). `createAuthService(tokens, users, { allowedEmails, ... })`: `signIn` finds or creates the user (no row for a non-allowed email), the session cookie holds `{ uid, email, exp }`, and `verifySession`/`verifyToken` look the user up and check the email is still allowed on every request, so removing an email locks out its sessions and tokens. `requireAuth` sets `c.get("user")` (type `AuthEnv`); `/auth/me`, `/tokens` use it.
- Ownership (ADR 0006): tasks and tokens have a `user_id`. Every `TaskStore`/`TokenStore` method (except `ping` and `findActive`) takes the user id first and filters on it; other users' ids are not found (404, never 403). The task service is shared (`createTaskService(store, clock)`); every method takes the user id first and handlers pass `c.get("user").id`. **Every route must be scoped by user and have an isolation test**: `src/isolation.test.ts` uses `createTwoUserApp` (`request` is user A, `other.request` is user B) and lists every authenticated route; its first test fails when a route is not listed. Reorder neighbours (`previousId`, `nextId`) of another user behave like missing ones (409 `reorder_conflict`, same as an unknown id). The MCP server and the Notion import call the API with a token, so they act as the token's owner; nothing else to scope. `DEFAULT_USER_ID` is the test user A.
- Release command: `src/migrate.ts` (`runRelease`) resolves the owner email (`ALLOWED_EMAILS` first entry, else `ALLOWED_EMAIL`), runs the migrations, then `backfillOwner` (one transaction, idempotent). Never ship the NOT NULL migration for `user_id` in the same release as the one that adds the columns. `server.ts` and `token:create` need the owner user to exist.
- A refused Google account (not allowed, or unverified email) is redirected to `AFTER_LOGIN_URL?signin=not_allowed` with no user and no cookie, so the web app can explain it; a cancelled or state-less callback stays 400/403 JSON.
- Env vars: `ALLOWED_EMAILS` (optional list, wins over `ALLOWED_EMAIL`), `DATABASE_URL`, `PORT`, `BASE_URL`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `ALLOWED_EMAIL`, `SESSION_SECRET`, `SESSION_TTL_SECONDS`, `AFTER_LOGIN_URL`.
- Optional `WEB_DIST`: directory of the built web app. When set, `src/web.ts` (`withWeb`) wraps the API: `/api/*` is the same API with the prefix stripped, root routes keep working (`/auth/callback`, MCP, scripts), static files are served, and a browser navigation (GET/HEAD accepting HTML) to a path that is not an API route gets `index.html` (SPA fallback). `/health` is an API route so it is never swallowed. The Docker image sets it to the built `apps/web`.

- Remote MCP: `src/mcp-endpoint.ts` (`withMcp(api)`) serves `/mcp` in the API process, wrapped around the API in `server.ts` and inside `withWeb`, so the SPA fallback never sees it (`mcp` becomes an API segment). It adds a per-client rate limit (`fly-client-ip`, 120/min, in memory, 429 + `Retry-After`) and a 32 KiB body limit (413) before the handler from `@week/mcp`, which authenticates every request by calling the API in-process with the bearer token. `/mcp` is not an `app.openapi` route, so the route-coverage list does not include it; its isolation test is in `src/mcp-endpoint.test.ts`. Never log headers or tokens there.

## Rules

- Layering: `handlers -> services -> store`. No SQL outside the store, no HTTP types in services.
- Business rules go in `@week/core`; request and response schemas in `@week/shared`.
- `PUT /tasks/{id}/planned-date` (`handlers/plan.ts`): service rejects days before today in the user's timezone (`c.get("user").timezone`, passed to the service) with 422 `planned_in_past`; unknown id is 404 `task_not_found`. `createTaskService(store, clock)` takes the clock so tests control "today".
- `PUT /tasks/{id}/quadrant` (`handlers/quadrant.ts`): body `{ quadrant }` is one of `do`, `schedule`, `delegate`, `eliminate` (400 otherwise); unknown id is 404 `task_not_found`.
- Timezone: `users.timezone` (IANA, default `Europe/Madrid`, validated by `timezoneSchema` in `@week/shared`) is on `CurrentUser`. `GET /me` / `PATCH /me` (`handlers/me.ts`, `AuthService.setTimezone`; 400 for an invalid zone) read and change it; `/auth/me` also returns it. The zone is looked up on every request, so a change applies from the next one. The rollover and the past-day check take the zone as a parameter; `packages/core` keeps `Europe/Madrid` only as `DEFAULT_TIMEZONE`.
- Weekly rollover (ADR 0004): `createApp` runs `service.rolloverIfNeeded(userId, timezone)` in a middleware on `/tasks`, `/tasks/*` and `/rollover/*`. The rollover is per user: the store's `rollover(userId, weekStart)` is one transaction (claim the week in that user's row of `user_rollover_state`, clear the planned date of that user's past non-done tasks, add to `pending_moved`) and returns null when already run. The service caches the confirmed week per user in memory, so a failure is retried. `GET`/`DELETE /rollover/notice` read and dismiss the caller's count. `rollover_state` (one global row) is legacy: `backfillOwner` copies it to the owner's `user_rollover_state` row once; a later migration drops it. Tests: `src/rollover.test.ts` (memory store) and `src/store/rollover.pg.test.ts` (races, failure midway via a trigger).
- Pg test files share one database, so `vitest.config.ts` runs files one at a time.
- `PUT /tasks/{id}/position` (`handlers/reorder.ts`): body `{ previousId, nextId }` (UUID or null), the neighbours the task now sits between. The service uses `positionBetween` from `@week/core`; with no room left it calls `store.setPositions(rebalancedPositions(...))` (atomic) and retries. 404 `task_not_found`, 409 `reorder_conflict` (a neighbour is gone or they are out of order, i.e. a concurrent reorder), 422 `invalid_reorder` (next to itself).
- Config only through environment variables. Standard Postgres only.

## Test

`pnpm --filter @week/api test` (Vitest). `src/migrate.pg.test.ts` builds the pre-ownership schema with data in a throwaway database (needs permission to create databases) and runs the release on it. Integration tests run against real Postgres (`docker compose up -d postgres`).

Turborepo runs tests in strict env mode: only variables declared in `turbo.json` reach them. `DATABASE_URL` is declared on the `test` task (`env`) and `CI` is passed through. Any new env var a test reads must be added there too, or it silently disappears under `pnpm test`. Without `DATABASE_URL` the Pg tests skip locally but fail when `CI` is set.

## Deploy

Root `Dockerfile` builds the web app (no mock flag) and the API (runs TypeScript with tsx) into one image that serves both; `fly.toml` is the only Fly-specific file and runs `src/migrate.ts` as the release command. `.github/workflows/deploy.yml` deploys on merge to main. Missing env vars make `loadConfig` throw at startup, which fails the deploy health check. Runbook in the root README.
