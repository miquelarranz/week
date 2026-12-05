# Local development

## Setup

```sh
pnpm install
cp .env.example .env
docker compose up -d postgres
```

Node 26 (see `.nvmrc`) and pnpm 9 are required. `pnpm install` also installs the pre-commit hook, which runs lint and typecheck.

## API

```sh
pnpm --filter @week/api db:migrate   # apply migrations to DATABASE_URL
pnpm --filter @week/api dev          # start the API on PORT (default 3000)
pnpm --filter @week/api db:generate  # after editing src/db/schema.ts, generate a migration
```

```sh
curl -s -X POST localhost:3000/tasks -H 'content-type: application/json' -d '{"title":"Buy milk"}'
curl -s localhost:3000/tasks
# Retry-safe create: the same Idempotency-Key (a UUID) returns the same task (200 on the repeat), another body is 422
curl -s -X POST localhost:3000/tasks -H 'content-type: application/json' -H "Idempotency-Key: $(uuidgen)" -d '{"title":"Buy milk"}'
# complete, then reopen (expectedStatus makes a stale edit a 409 instead of an overwrite)
curl -s -X DELETE localhost:3000/tasks/<id> -i   # 204, then 404 on a second call
curl -s -X PATCH localhost:3000/tasks/<id> -H 'content-type: application/json' -d '{"title":"Buy oat milk","notes":"**2 cartons**"}'
curl -s -X PATCH localhost:3000/tasks/<id>/status -H 'content-type: application/json' -d '{"status":"done","expectedStatus":"todo"}'
curl -s -X PATCH localhost:3000/tasks/<id>/status -H 'content-type: application/json' -d '{"status":"todo"}'
curl -s localhost:3000/health
curl -s localhost:3000/openapi.json
```

## Web

```sh
pnpm --filter @week/web dev           # Vite on :5173, proxies /api/* to the API on :3000 (prefix stripped)
pnpm --filter @week/web generate:api  # after changing API routes: refresh the typed client
```

Run the API too. To sign in through the dev server (so the session cookie is same-origin), set `BASE_URL=http://localhost:5173/api` and `AFTER_LOGIN_URL=http://localhost:5173/` in `.env`, and add `http://localhost:5173/api/auth/callback` as an authorized redirect URI of the Google OAuth client.

## Authentication

Every route except `GET /status`, `GET /health` and the sign-in routes needs a session cookie or a personal access token.

### Google sign-in

1. In the Google Cloud console create an OAuth client of type "Web application".
2. Add `http://localhost:3000/auth/callback` as an authorized redirect URI (add the production `https://<host>/auth/callback` too, see the [deploy runbook](deploy.md)).
3. Put `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, your `ALLOWED_EMAIL` and a `SESSION_SECRET` (`openssl rand -base64 48`) in `.env`.
4. Open `http://localhost:3000/auth/login` in the browser. The allowed account gets a session cookie and is redirected to `AFTER_LOGIN_URL`; any other account gets `403`.

`GET /auth/me` shows the signed-in account, `POST /auth/logout` clears the cookie. Sessions last `SESSION_TTL_SECONDS` (30 days). A callback whose `state` does not match the cookie set by `/auth/login` is refused with `400`.

### Personal access tokens

```sh
# The first token, created straight in the database (prints the secret once):
pnpm --filter @week/api token:create my-laptop            # for the owner
pnpm --filter @week/api token:create my-laptop --email b@example.com   # for another user who has signed in

# Then, with any valid token or session:
curl -s -X POST localhost:3000/tokens -H "authorization: Bearer $WEEK_API_TOKEN" \
  -H 'content-type: application/json' -d '{"name":"mcp"}'     # returns the secret once
curl -s localhost:3000/tokens -H "authorization: Bearer $WEEK_API_TOKEN"
curl -s -X DELETE localhost:3000/tokens/<id> -H "authorization: Bearer $WEEK_API_TOKEN"
curl -s localhost:3000/tasks -H "authorization: Bearer $WEEK_API_TOKEN"
curl -s -X PUT localhost:3000/tasks/<id>/planned-date -H "authorization: Bearer $WEEK_API_TOKEN" -H "content-type: application/json" -d '{"plannedDate": "2026-12-05"}'
curl -s -X PUT localhost:3000/tasks/<id>/quadrant -H "authorization: Bearer $WEEK_API_TOKEN" -H "content-type: application/json" -d '{"quadrant": "schedule"}'
```

A capture-only token (add tasks, nothing else; every other route is `403`):

```sh
pnpm --filter @week/api token:create phone --scope capture
curl -s -X POST localhost:3000/tasks -H "authorization: Bearer $CAPTURE_TOKEN" -H "content-type: application/json" -d '{"title": "buy milk"}'   # 201
curl -s localhost:3000/tasks -H "authorization: Bearer $CAPTURE_TOKEN"                                                                          # 403
```

Tokens start with `wk_`; only a SHA-256 hash is stored. A revoked token gets `401` straight away.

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
| `BASE_URL` | Public URL of the API, default `http://localhost:3000`; `https` makes cookies Secure |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google OAuth client |
| `ALLOWED_EMAIL` | One Google account allowed to sign in (used when `ALLOWED_EMAILS` is not set), and the owner of existing data |
| `ALLOWED_EMAILS` | Optional comma-separated list of allowed accounts, case-insensitive; wins over `ALLOWED_EMAIL`, and its first entry is the owner |
| `SESSION_SECRET` | Signs the session cookie, at least 32 characters |
| `SESSION_TTL_SECONDS` | Session length, default 30 days |
| `ARCHIVE_AFTER_DAYS` | Done tasks older than this many days are archived, default `14` |
| `AFTER_LOGIN_URL` | Where the browser goes after sign-in, default `/` |

The API refuses to start if the Google or `SESSION_SECRET` settings are missing, or if neither `ALLOWED_EMAILS` nor `ALLOWED_EMAIL` gives at least one valid address. A later ticket adds MCP settings (`WEEK_API_URL`, `WEEK_API_TOKEN`).

## Commands

| Command | What it does |
|---|---|
| `pnpm install` | Install all workspaces and set up the pre-commit hook |
| `pnpm lint` | Biome lint and format check |
| `pnpm format` | Apply Biome formatting |
| `pnpm typecheck` | `tsc` in every workspace (via Turborepo) |
| `pnpm test` | Vitest in every workspace |
| `pnpm build` | Build every workspace |
| `pnpm --filter @week/web dev` | Web dev server (proxies `/api` to `localhost:3000`) |
| `pnpm --filter @week/desktop start` | Build and run the desktop capture app (see [`apps/desktop/CLAUDE.md`](../apps/desktop/CLAUDE.md); on Ubuntu 24.04 add `--no-sandbox` for local runs only) |
| `pnpm --filter @week/web e2e` | Playwright smoke tests; builds the app and serves it with `vite preview` on port 4173 (`E2E_PORT` changes it), not the dev server (first run: `pnpm --filter @week/web exec playwright install chromium`) |
