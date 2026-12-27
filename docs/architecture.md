# Architecture

Week is a modular monolith in a pnpm + Turborepo monorepo. No CQRS, no event sourcing, no microservices.

```
apps/web  ---HTTP--->  apps/api  --->  Postgres
packages/mcp ---HTTP-->  apps/api
apps/desktop ---HTTP--->  apps/api   (tray capture app, Electron, MIQ-53)
packages/core   pure rules, used by api
packages/shared Zod schemas and types, used by all
```

## API layering

`handlers -> services -> store`, one-way dependencies.

- Handlers: parse and validate input, call a service, shape the response.
- Services: use cases and business rules. No HTTP, no SQL. Depend on a store interface.
- Store: persistence, the only layer that touches the database (Drizzle).

### Tasks slice (MIQ-22)

One file per feature in each layer: `handlers/tasks.ts`, `services/tasks.ts`, `store/task-store.ts` (interface), `store/task-store.pg.ts` (Drizzle) and `store/task-store.memory.ts` (tests). `app.ts` wires them; `server.ts` is the Node entry point.

- Routes (`GET /health`, `GET /tasks`, `POST /tasks`, `PATCH /tasks/{id}/status`, `PUT /tasks/{id}/planned-date`, `PUT /tasks/{id}/quadrant`, `PUT /tasks/{id}/position`, `GET`/`DELETE /rollover/notice`, `GET /metrics`) are declared with `@hono/zod-openapi` from the Zod schemas in `@week/shared`; the OpenAPI document is served at `GET /openapi.json`.
- Errors share one shape, `{ "error": code, "message": text }`: `invalid_request` (400), `payload_too_large` (413, body over 64 KiB), `database_unavailable` (503).
- Schema: table `tasks` with UUIDv7 `id`, `title` (max 200), Markdown `notes` (max 10 000), `quadrant`, nullable `planned_date` (date), `status` (`todo`, `in_progress`, `done`), `position`, `created_at` and `updated_at` (timestamptz, UTC). New tasks default to quadrant `do`, no planned date, status `todo`, and are appended at the end (`position` = max + 1). `position` is a fractional index (double): a reorder sets it to the midpoint of the two neighbours the client names (`@week/core` `positionBetween`). When the gap drops under `MIN_GAP` the service renumbers every task 1..n in one transaction and retries. One global position orders every column, since a day or quadrant is just a filtered view; stale neighbours answer 409 and the web client rolls back.
- History (ADR 0017): every plan, unplan, rollover, completion, reopening and deletion also inserts a `task_history` row, in the same transaction, inside the store.
- Ownership (ADR 0006): table `users` (`id`, unique lower-cased `email`, `name`, `created_at`); `tasks` and `access_tokens` have an indexed `user_id` foreign key. Every store method takes the user id and filters on it, and every route passes the signed-in user's id (MIQ-63); another user's id is a 404. The weekly rollover state is per user (`user_rollover_state`). The `user_id` columns are nullable until a later migration enforces NOT NULL, after the backfill has run.
- Spaces (ADR 0014): table `spaces` (`user_id`, `name` unique per user, `emoji`, `accent`, `position`, `archived_at`); `tasks.space_id` is NOT NULL and a composite foreign key with `user_id` keeps a task in its owner's spaces. Each user has Personal and Work (migration for existing users, first sign-in for new ones); at most 8 live spaces, enforced in `services/spaces.ts`. `Task` responses carry `spaceId`; new tasks go to `users.default_space_id`, else the first live space.
- Migrations live in `apps/api/drizzle` (drizzle-kit, plain SQL). The Fly release command (`src/migrate.ts`) runs them, then the idempotent owner backfill (`src/backfill.ts`), in one go; a missing owner email fails it before anything changes.

## Desktop app

`apps/desktop` is a tray icon, a global shortcut and a small capture window, built with Electron (ADR 0012). It is a client of `apps/api` like the web app and reuses `@week/shared`. It posts to `POST /tasks` with a capture-scoped token (ADR 0007) and an `Idempotency-Key` (ADR 0011); details in `apps/desktop/CLAUDE.md`. Remaining follow-up work is listed in the ADR.

## Functional core, imperative shell

Domain rules are pure functions in `packages/core`. The API and MCP are thin adapters over them.

## Data

UUIDv7 ids, UTC timestamps, fractional indexing for ordering within a column, planned day as a real date in `Europe/Madrid`.

## Portability

A plain `Dockerfile` per app, configuration only through environment variables, standard Postgres. `fly.toml` is the only Fly-specific file.
