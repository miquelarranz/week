# Local development

## Setup

```sh
pnpm install
cp .env.example .env
docker compose up -d postgres
```

Node 22 (see `.nvmrc`) and pnpm 9 are required. `pnpm install` also installs the pre-commit hook, which runs lint and typecheck.

## API

```sh
pnpm --filter @week/api db:migrate   # apply migrations to DATABASE_URL
pnpm --filter @week/api dev          # start the API on PORT (default 3000)
pnpm --filter @week/api db:generate  # after editing src/db/schema.ts, generate a migration
```

```sh
curl -s -X POST localhost:3000/tasks -H 'content-type: application/json' -d '{"title":"Buy milk"}'
curl -s localhost:3000/tasks
curl -s localhost:3000/health
curl -s localhost:3000/openapi.json
```

## Checks

```sh
pnpm lint
pnpm typecheck
pnpm test
```

The Postgres integration tests (`apps/api/src/store/task-store.pg.test.ts`) run when `DATABASE_URL` is set (they fail in CI if it is missing) and are skipped otherwise. They apply the migrations and empty the `tasks` table, so use a dev database.

## Environment variables

See `.env.example`. Never commit `.env`.

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | Postgres connection string (matches `docker-compose.yml`) |
| `TZ` | Timezone, `Europe/Madrid` |
| `PORT` | API port, default `3000` |

Later tickets add Google OAuth settings (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `ALLOWED_EMAIL`, `SESSION_SECRET`) and MCP settings (`WEEK_API_URL`, `WEEK_API_TOKEN`).
