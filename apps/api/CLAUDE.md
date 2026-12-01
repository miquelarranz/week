# @week/api

Hono REST API (Zod-validated, OpenAPI generated from the schemas) on Postgres with Drizzle. Currently a placeholder; later tickets add the server.

## Rules

- Layering: `handlers -> services -> store`. No SQL outside the store, no HTTP types in services.
- Business rules go in `@week/core`; request and response schemas in `@week/shared`.
- Config only through environment variables. Standard Postgres only.

## Test

`pnpm --filter @week/api test` (Vitest). Integration tests run against real Postgres (`docker compose up -d postgres`).
