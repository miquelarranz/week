# Verifying changes

How to run Week for real, so a change can be proved to work (by a person or an agent). Needs Docker, Node and pnpm; nothing else. Every command below was tried on a clean machine. Details: [`local-development.md`](local-development.md).

## Services

Use your own Postgres on a free port and a unique container name, so several runs never collide:

```sh
docker run -d --rm --name week-verify-<KEY> -e POSTGRES_USER=week -e POSTGRES_PASSWORD=week -e POSTGRES_DB=week -p <PORT>:5432 postgres:16
```

Wait a few seconds for it to accept connections.

## Environment

Export these in the shell. Do not create or commit a `.env` for a verification run.

```sh
export DATABASE_URL=postgres://week:week@localhost:<PORT>/week TZ=Europe/Madrid
export PORT=<APIPORT> BASE_URL=http://localhost:<APIPORT>
export GOOGLE_CLIENT_ID=dummy GOOGLE_CLIENT_SECRET=dummy ALLOWED_EMAIL=test@example.com
export SESSION_SECRET=$(openssl rand -base64 48)
```

The Google values can be dummies for API checks: the API only needs them to be non-empty to start.

## Run

1. `pnpm install` (if `node_modules` is missing).
2. `pnpm --filter @week/api db:migrate`: apply the migrations on the empty database. For a migration change, run this before and after the branch's migration. There is no down migration; check by recreating the container.
3. `pnpm --filter @week/api dev` in the background.
4. `curl -s localhost:$PORT/health` returns `{"status":"ok","database":true}`. `GET /openapi.json` lists the routes.

## Authenticate in a test

No Google sign-in is needed. Create a personal access token and send it as a bearer token:

```sh
TOK=$(pnpm --filter @week/api token:create verify | grep -o 'wk_[A-Za-z0-9_-]*' | head -1)
curl -s localhost:$PORT/tasks -H "authorization: Bearer $TOK"
```

A request with no token is `401`. A second user cannot sign in here (no Google), so for "another account's data" checks rely on `apps/api/src/isolation.test.ts` (user B gets 404 or an empty list) and say so in the report. A `capture`-scope token (`token:create <name> --scope capture`) can only `POST /tasks`.

## Run the UI

`pnpm --filter @week/web dev` serves Vite on `:5173` and proxies `/api/*` to the API on `:3000`, so for UI checks run the API on port 3000 (or point the proxy at your port). For a "before" state, check out the base branch in a second worktree and run it on other ports.

Playwright smoke tests: `pnpm --filter @week/web e2e` (builds the app and serves it on `:4173`; first run: `pnpm --filter @week/web exec playwright install chromium`).

## Cannot be verified here

Browser sign-in needs a real Google OAuth client. UI flows behind the login are "not verified: needs Google sign-in" (or ask the user once). Public pages and anything reachable without a session can be checked.

## Stop and clean up

Stop only what you started, by pid or name: find the API pid with `ss -ltnp | grep :$PORT` and `kill` it, then `docker stop week-verify-<KEY>`. Do not use `pkill`.
