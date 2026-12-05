# Week

Week is a personal planner that replaces a Notion "Week" Eisenhower board. It is single-user and capture-first: add a task by voice or text, it lands in the backlog, then plan it onto a day and a quadrant (Do / Schedule / Delegate / Eliminate). The same API is also exposed to Claude Code through an MCP server.

- Linear project: https://linear.app/miquelarranz/project/week-c9e23333d75e
- Design note: `~/Desktop/notes/Planner/2026-12-01 Personal Planner App.md` (maintainer's private vault)

## Architecture

A TypeScript pnpm + Turborepo monorepo.

| Path | Purpose |
|---|---|
| `apps/web` | React + Vite PWA |
| `apps/api` | Hono REST API on Postgres (Drizzle) |
| `apps/desktop` | Electron tray app: global shortcut and a small window that adds a task to the backlog |
| `packages/core` | Pure domain logic (no I/O) |
| `packages/shared` | Zod schemas and API types |
| `packages/mcp` | MCP server calling the REST API |
| `packages/notion-import` | One-off Notion import script |

The API is layered, and dependencies point one way only:

```
handlers  ->  services  ->  store
(HTTP)        (use cases)   (database)
```

- **handlers** parse and validate requests, call a service, shape the response.
- **services** hold business rules. They know nothing about HTTP or SQL and depend on a store interface.
- **store** is the only layer that touches the database.

More detail in [`docs/architecture.md`](docs/architecture.md) and [`docs/decisions/`](docs/decisions).

## Run locally

Requires Node 26 and pnpm 9 (`npm install -g pnpm@9`), and Docker for Postgres.

```sh
pnpm install
cp .env.example .env
docker compose up -d postgres
```

See [`docs/local-development.md`](docs/local-development.md) for environment variables.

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
| `pnpm --filter @week/desktop start` | Build and run the desktop capture app (see [`apps/desktop/CLAUDE.md`](apps/desktop/CLAUDE.md); on Ubuntu 24.04 add `--no-sandbox` for local runs only) |
| `pnpm --filter @week/web e2e` | Playwright smoke tests; builds the app and serves it with `vite preview` on port 4173 (`E2E_PORT` changes it), not the dev server (first run: `pnpm --filter @week/web exec playwright install chromium`) |

**Timezone.** Each user has an IANA timezone (`users.timezone`, default `Europe/Madrid`): today, the week, the past-day check and the weekly rollover all use it. `GET /me` returns the settings and `PATCH /me` changes the zone (`{"timezone": "America/New_York"}`, 400 for an invalid one); the web app has a Settings view with a selector.

**Weekly rollover.** Per user: on the user's first request of a new week (in their timezone), tasks planned in earlier weeks that are not done go back to the backlog, and the web app shows "N tasks moved to backlog" until you dismiss it. It runs lazily inside the API (no scheduler), once per week, in one transaction. See [`docs/decisions/0004-lazy-rollover.md`](docs/decisions/0004-lazy-rollover.md).

**Archive.** A task that has been done for more than `ARCHIVE_AFTER_DAYS` days (default 14) is archived: it disappears from every list but is kept. It happens lazily on the first request of a day (no scheduler), in one statement, and running it again changes nothing. `GET /tasks/archived` lists them, `POST /tasks/{id}/restore` brings one back as done, and `POST /tasks/{id}/archive` archives a done task by hand. See [`docs/decisions/0010-archive-done-tasks.md`](docs/decisions/0009-archive-done-tasks.md).

In production the API process also serves the built web app at `/` (the API is at `/api`, and still at the root for the Google callback and scripts), so https://week.miquelarranz.com is both. The web app is an installable PWA named **Week**. To install it on a phone, serve the production build over HTTPS (service workers need it) and use "Install app".

### Desktop app: install and update (Linux)

Pushing a version tag builds the capture app and attaches the packages to a GitHub release (`.github/workflows/desktop-release.yml`). Pull requests never build or publish a release. The version in the package is the tag without the `v`.

Release (maintainer):

```sh
git tag v0.1.0 && git push origin v0.1.0
```

Install from the release page (Releases, newest tag):

- **deb** (Ubuntu, Debian; recommended, sets up the sandbox and an AppArmor profile for Ubuntu 24.04): `sudo apt install ./week-capture-<version>-amd64.deb`, then run `week-capture`.
- **AppImage**: `chmod +x week-capture-<version>-x86_64.AppImage && ./week-capture-<version>-x86_64.AppImage`. On Ubuntu 24.04 the sandbox can be blocked by AppArmor; use the deb there.

First run shows a setup form (API URL, capture token, shortcut); see [`apps/desktop/CLAUDE.md`](apps/desktop/CLAUDE.md).

Update: there is no auto-update. Download the newer release and install it again (`sudo apt install ./<new>.deb` upgrades in place, or replace the AppImage). Settings stay. Remove with `sudo apt remove week-capture`.

Build locally: `pnpm --filter @week/desktop package` writes the packages to `apps/desktop/release/`. The packages are unsigned.

### Capture shortcut on the Pixel

`/capture` is a page with a large mic button (browser speech recognition) and a text field as fallback. Each task is created with the defaults: quadrant Do, no date, so it lands in the backlog.

1. In Chrome on the Pixel, open the production URL over HTTPS and sign in.
2. Menu, "Install app" (or "Add to Home screen").
3. Long-press the installed Week icon and drag the "Capture" shortcut to the home screen. It opens `/capture` directly.
4. Tap the shortcut, tap the mic, speak. The task is saved when you stop talking.

If the microphone is denied, allow it under Chrome's site settings. Without speech support or a connection for it, type in the field. If the API is unreachable the text stays in the field so you can retry.

### Offline capture

If a task cannot be sent (no connection, server unreachable, a 5xx), the add-task box and `/capture` keep it on the device and list it as "waiting to sync". It is sent when the browser comes back online, when you open or focus the app, with Background Sync where the browser supports it (Chrome on Android), and on a timer with growing waits. Each task carries a client-generated `Idempotency-Key`, so a retry never creates a duplicate. A small line shows "N waiting to sync" and a short "Synced"; a task the server rejects (for example a 422, or a 401 after you were signed out) stays with its error and a Retry button. The queue is in IndexedDB, per signed-in account, so it survives a reload or a browser restart. Signing out with tasks still waiting asks first, and discards them if you confirm. Only capture is queued: other changes need a connection and say "you're offline". Previews (`VITE_MOCK_API=true`) follow the browser's offline switch, so you can try it in DevTools.

For a home-screen widget that records speech and posts it to the API with a capture-only token (HTTP Shortcuts or Tasker), follow [`docs/android-widget-voice-capture.md`](docs/android-widget-voice-capture.md).

### Voice input on the add-task box

The backlog's "New task" box (and the first-run box) has a mic button next to it. Tap it, speak, and the text appears in the box; check it, then tap Add. Nothing is saved until you tap Add. The button is hidden in browsers without speech recognition. If the mic is denied or nothing is heard, a message says so and no task is created. The dictation language (English or Español) is under Settings; it is stored on the device and defaults to the browser language. `/capture` uses the same setting.

CI runs lint, typecheck and test on every pull request.

## Web

`pnpm --filter @week/web dev` starts the web app on `:5173` (the API on `:3000` is reachable at `/api`): sign in with Google, add a task, see the backlog, run the Monday **Triage** view (card by card: pick a quadrant, tap a day, or skip), tick a task done (it moves under "Done"; untick to reopen) or mark it in progress, open **Archive** to see archived tasks (newest first) and **Restore** one back to Done (the Done list links to it). For Google sign-in to go through the dev server set `BASE_URL=http://localhost:5173/api` and `AFTER_LOGIN_URL=http://localhost:5173/` in `.env`, and add `http://localhost:5173/api/auth/callback` as an authorized redirect URI. Every view has its own URL (`/`, `/triage`, `/today`, `/week`, `/matrix`, `/archive`, `/account`, `/capture`, `/tasks/:id`), so Back, Forward, refresh and pasted links work (the server answers any HTML navigation with the app, except its own `/api`, `/auth`, `/mcp`, `/.well-known`, `/health` and `/status`; a signed-out deep link comes back to the same URL after Google sign-in, [ADR 0013](docs/decisions/0013-deep-links-and-return-url.md)); the route table is in `apps/web/CLAUDE.md`. On a phone (below 768px) navigation is a bottom tab bar (Today, Week, Matrix, Backlog, More with Triage, Archive, Settings, theme and Sign out) and a "+" button opens a capture sheet from any view; desktop keeps the top nav. After changing API routes, regenerate the typed client with `pnpm --filter @week/web generate:api`. Details in [`apps/web/CLAUDE.md`](apps/web/CLAUDE.md).

### Pull request previews

Each pull request gets a clickable UI preview on Netlify, posted as one comment (`.github/workflows/preview.yml`, alias `pr-<number>`). It is the web app built with `VITE_MOCK_API=true`: seeded sample tasks held in memory, simulated sign-in, no backend or database. Changes live in the browser tab only; a reload resets them. The workflow is separate from CI and not a required check.

One-time setup: create a Netlify site (no build settings needed, deploys come from CI), then add the GitHub secrets `NETLIFY_AUTH_TOKEN` (a personal access token) and `NETLIFY_SITE_ID`. Without them, and on Dependabot PRs, the workflow skips cleanly. Preview URLs are public, so the seed data is harmless samples.

Run the mock mode locally: `VITE_MOCK_API=true pnpm --filter @week/web dev`. Every new endpoint needs a mock handler (see [`apps/web/CLAUDE.md`](apps/web/CLAUDE.md)).

## API

`pnpm --filter @week/api db:migrate` then `pnpm --filter @week/api dev` starts the API on `:3000`. Endpoints: `GET /status` (status body with a link to `/health`), `GET /health`, `GET /tasks`, `POST /tasks` (`{"title": "...", "notes": "..."}`; optional `Idempotency-Key: <uuid>` header makes a retry safe: same key and body returns the same task (200), a different body is 422, a malformed key 400, keys last 7 days per user, [ADR 0011](docs/decisions/0011-idempotent-task-creation.md)), `PATCH /tasks/{id}` (edit `title` and/or `notes`; 404 unknown id, 400 invalid), `DELETE /tasks/{id}` (204; 404 unknown or already deleted), `PUT /tasks/{id}/planned-date` (`{"plannedDate": "2026-12-05"}`, or `null` for the backlog; today or later, 404 unknown task, 422 past day), `PUT /tasks/{id}/quadrant` (`{"quadrant": "schedule"}`; `do`, `schedule`, `delegate` or `eliminate`; 400 invalid, 404 unknown task), `PATCH /tasks/{id}/status` (`{"status": "todo|in_progress|done", "expectedStatus": "..."}`; 404 unknown id, 400 invalid, 409 when `expectedStatus` is stale), `GET`/`DELETE /rollover/notice` (the count of tasks the weekly rollover moved to the backlog, and dismissing it), `PUT /tasks/{id}/position` (`{"previousId": "<uuid or null>", "nextId": "<uuid or null>"}`: place the task between those two neighbours of its day or quadrant; 404 unknown task, 409 neighbours gone or out of order, 422 next to itself), `GET /tasks/archived`, `POST /tasks/{id}/archive` (done tasks only, 409 otherwise) and `POST /tasks/{id}/restore` (404 unknown, 409 when not archived), token management under `/tokens`, OpenAPI at `GET /openapi.json`. Details and curl examples in [`docs/local-development.md`](docs/local-development.md).

### Authentication

Several people can use the API, but only the Google accounts on the allowlist (`ALLOWED_EMAILS`, or `ALLOWED_EMAIL` for one). Every route except `GET /status`, `GET /health` and the sign-in routes (`/auth/login`, `/auth/callback`, `/auth/logout`) returns `401` without credentials:

- **Web app:** Google sign-in at `/auth/login`, limited to the accounts in `ALLOWED_EMAILS` (else `ALLOWED_EMAIL`), compared case-insensitively. The first sign-in of an allowed email creates its user; any other email is redirected to the app with `?signin=not_allowed` (the web app explains it) and gets no user and no cookie. It sets a signed, HttpOnly session cookie carrying the user id. `GET /auth/me` returns the signed-in user (`id`, `email`, `name`, `timezone`). Removing an email from the list locks that user out, sessions and tokens included, on the next request.
- **MCP server, import script, automations:** a personal access token sent as `Authorization: Bearer wk_...`. Create the first one with `pnpm --filter @week/api token:create <name> [--email <address>]` (default: the owner); later ones in the web app (**Settings**, **Account**: create with a name and scope, copy the secret once, see created and last used dates, revoke with a confirmation) or with `POST /tokens` (for the signed-in user) (`{"name": "...", "scope": "full|capture"}`), `GET /tokens` (includes `lastUsedAt`, updated at most once a minute) and `DELETE /tokens/{id}`. A `capture` token (`token:create <name> --scope capture`) can only `POST /tasks` (backlog) and gets `403` on every other route, so it is safe in a phone shortcut; `scope` defaults to `full` ([ADR 0007](docs/decisions/0007-token-scopes.md)). The secret is shown once and only its hash is stored.

Every endpoint is scoped to the signed-in user: you only see and change your own tasks and tokens, and another user's id is a `404`. The MCP server and the import script act as the owner of their token.

Setup (Google client, env vars, tokens) is in [`docs/local-development.md`](docs/local-development.md#authentication). To add or remove a tester, or delete their data, follow [`docs/adding-a-tester.md`](docs/adding-a-tester.md).

### MCP server (Claude Code)

`packages/mcp` exposes `add_task`, `list_backlog`, `plan_task`, `list_today`, `complete_task`, `list_archived`, `restore_task`, `change_quadrant`, `edit_task`, `set_status`, `delete_task` (destructive), `reorder_task`, `list_week` and `list_matrix` over stdio and HTTP (details in `packages/mcp/CLAUDE.md`). Create a token, then register it. Against production, use `https://week.miquelarranz.com` as the URL (for a local API, `http://localhost:3000`):

```sh
claude mcp add week --scope user \
  --env WEEK_API_URL=https://week.miquelarranz.com --env WEEK_API_TOKEN="$WEEK_API_TOKEN" \
  -- pnpm --silent --dir /absolute/path/to/week --filter @week/mcp start
```

`WEEK_API_TOKEN` is a personal access token (see above): create it with `pnpm --filter @week/api token:create <name>` against a local database, or with `POST /tokens` or the `fly ssh console` command in the deploy runbook against production. Export it in your shell before running the command above. Never write it in a file or commit it.

Over HTTP (no local process per client): run `WEEK_API_URL=https://week.miquelarranz.com pnpm --filter @week/mcp start:http` (port `PORT`, default 3001), then `claude mcp add --transport http week http://localhost:3001/mcp --header "Authorization: Bearer $WEEK_API_TOKEN"`. Each request carries its own token, which is validated against the API and used as that user; the server is stateless.

Full guide (create a token, register, check, revoke, what to do if it leaks): [`docs/connect-claude-remote-mcp.md`](docs/connect-claude-remote-mcp.md).

Production already serves it: the API process mounts the same handler at `https://week.miquelarranz.com/mcp` (no separate service, nothing to deploy beyond the normal image). Register it with `claude mcp add --transport http week https://week.miquelarranz.com/mcp --header "Authorization: Bearer $WEEK_API_TOKEN"`. Without a valid token (or with `GET /mcp` and no credentials) it answers `401`; more than 120 requests a minute from one client get `429` with `Retry-After`; bodies over 32 KiB get `413`.

#### Connect from claude.ai and the Claude app (OAuth)

In claude.ai go to Settings, Connectors, Add custom connector, and enter `https://week.miquelarranz.com/mcp` (leave the client id and secret empty: Claude registers itself). Google asks you to sign in, Week shows a page naming the client, and you approve. The tools then work as your user. Only an email on `ALLOWED_EMAILS` can approve.

The API is its own OAuth authorization server ([ADR 0008](docs/decisions/0008-mcp-oauth.md)): `/.well-known/oauth-protected-resource`, `/.well-known/oauth-authorization-server`, `POST /register` (dynamic client registration), `/authorize` (PKCE `S256` only, through the Google sign-in) and `POST /token`. Access tokens last an hour, refresh tokens 30 days and rotate; both are stored hashed and bound to your user. Connector tokens can only make the calls the MCP tools make (`403` elsewhere). List your connectors with `GET /oauth/grants` and disconnect one with `DELETE /oauth/grants/{id}`. The endpoints are rate limited (`/register` 20 per hour, `/authorize` 60 per 10 minutes, `/token` 60 per minute per client). Personal access tokens keep working unchanged.

The REST routes are rate limited too ([ADR 0009](docs/decisions/0009-rest-rate-limits.md)): per user 600 a minute, per IP 120 a minute for requests without credentials, `/auth/*` 30 a minute, token creation 30 an hour, capture tokens 60 a minute. Over the limit: `429` with `Retry-After`; the web app shows a short slow-down notice. Override with `RATE_LIMIT_USER_PER_MINUTE`, `RATE_LIMIT_IP_PER_MINUTE`, `RATE_LIMIT_AUTH_PER_MINUTE`, `RATE_LIMIT_TOKEN_CREATE_PER_HOUR`, `RATE_LIMIT_CAPTURE_PER_MINUTE` (`0` disables one). Counters are in memory, for a single Machine. No new environment variables: the issuer is `BASE_URL`, so it must be the public `https://` URL in production.

More in [`packages/mcp/CLAUDE.md`](packages/mcp/CLAUDE.md).

### Notion import

A one-off script moves the Notion "Week" database into Week through the API. Use `--dry-run` first; a re-run adds nothing.

```sh
NOTION_TOKEN=secret_... NOTION_DATABASE_ID=... WEEK_API_URL=http://localhost:3000 WEEK_API_TOKEN=wk_... \
  pnpm --filter @week/notion-import start --dry-run
```

Mapping and caveats in [`packages/notion-import/CLAUDE.md`](packages/notion-import/CLAUDE.md).

## Dependency updates

Dependabot (`.github/dependabot.yml`) checks npm (pnpm workspace, root), GitHub Actions and the API `Dockerfile` every Monday morning (Europe/Madrid). Minor and patch updates come as one grouped PR per ecosystem; each major update gets its own PR. At most 5 Dependabot PRs are open per ecosystem. Titles start with `chore(deps)` and carry the `dependencies` label. Dependabot PRs have no Linear ticket.

Routine:

- **Grouped minor/patch PR:** auto-merged once `check` is green (see Auto-merge below); merge it by hand if the workflow is paused. The Netlify preview is skipped on Dependabot PRs (they get no repository secrets); that is expected.
- **Major PR:** read the changelog and migration notes first, then merge when `check` is green.
- **`check` is red:** nothing merges. Fix it on the Dependabot branch (push a commit, or `@dependabot rebase` after fixing main), or close the PR with `@dependabot ignore this major version` (or `ignore this dependency`) if the update is not worth it. For a grouped PR, `@dependabot ignore <dependency>` drops the culprit and the rest is recreated.
- **Open-PR limit reached:** Dependabot waits until you merge or close one. Clear the backlog before expecting new PRs.
- **Workspace packages** (`@week/*`) are not on the registry. If Dependabot reports an unresolvable dependency, check that the package is referenced with `workspace:*`; the Dependabot tab shows the error.

### Auto-merge

`.github/workflows/dependabot-auto-merge.yml` enables squash auto-merge on Dependabot PRs when **every** updated dependency is a minor or patch bump (checked with the pinned `dependabot/fetch-metadata`). Majors, and any PR not authored by Dependabot, are never touched. Auto-merge only waits: GitHub merges once the required check `check` is green, so branch protection is unchanged and a red PR stays open. The workflow runs on `pull_request` (never `pull_request_target`), does not check out PR code, and has `contents: write` and `pull-requests: write` only.

- **Setting needed:** Settings → General → Pull Requests → *Allow auto-merge* (already on; check with `gh api repos/miquelarranz/week --jq .allow_auto_merge`). Keep *Allow squash merging* on and `check` required on `main`.
- **Merging deploys.** Every merge to `main` goes to production. GitHub does not start workflows from events created with `GITHUB_TOKEN`, so the push-triggered Deploy may not run after an auto-merge (unverified until the first one lands). Safe default: do nothing special. Check the Actions tab on Monday; if Deploy did not run, start it with `gh workflow run Deploy` (Deploy has `workflow_dispatch`). The next merge you make yourself deploys everything anyway.
- **Pause:** disable the workflow (`gh workflow disable "Dependabot auto-merge"`), or switch off *Allow auto-merge*. Cancel one PR with `gh pr merge --disable-auto <number>`.
- **Revert:** squash merges are one commit, so `git revert <sha>` on a branch, PR it, merge, and Deploy runs. Add `@dependabot ignore this dependency` if the bump keeps coming back.

Security alerts and Dependabot security updates are repository settings (Settings → Code security): keep them enabled; they are the owner's setting, not part of this config.

## Deploy

Hosting is Fly.io (see [ADR 0001](docs/decisions/0001-fly-io.md)). The API ships as the root `Dockerfile` (it also serves the remote MCP endpoint at `/mcp`, see above); `fly.toml` is the only Fly-specific file. Merging to `main` runs `.github/workflows/deploy.yml` (`flyctl deploy --remote-only`). The Machine auto-stops when idle and wakes on the next request, so there are no scheduled jobs.

### First deploy

Check the Free plan limits on [fly.io/pricing](https://fly.io/pricing) first.

1. `fly apps create <name>` and put the name in `fly.toml` (`app`, and `BASE_URL`). The region is `ams` (`primary_region`): Madrid (`mad`) is deprecated as a Fly region, so do not use it.
2. Create Fly Managed Postgres and attach it so `DATABASE_URL` is set as a secret (`fly mpg create`, then `fly mpg attach`), or set it by hand with `fly secrets set`.
3. Set the secrets (below).
4. `fly deploy`. The release command (`src/migrate.ts`) applies migrations, then assigns any task or token without an owner to the owner user (the first of `ALLOWED_EMAILS`, else `ALLOWED_EMAIL`; it fails the deploy if neither is set); then the new Machine must pass `GET /health`. The first deploy also allocates IP addresses for the app; check them with `fly ips list` and use them for the DNS record below if needed.
5. Create an API token for CI: `fly tokens create deploy -a <name>`, and save it as the GitHub secret `FLY_API_TOKEN`.
6. Mint the first personal access token: `fly ssh console -C "node_modules/.bin/tsx src/create-token.ts <name>"`.

### Secret scanning

`.github/workflows/secret-scan.yml` runs gitleaks (pinned version, checksum verified) on every pull request (all its commits, not only the last), on pushes to `main`, and weekly over the full history. Rules: gitleaks defaults plus Fly and Netlify tokens in `.gitleaks.toml`. Findings are redacted in the log (rule, file and commit, never the value). A failed download fails the job. The only baseline entry is the burned, rotated backup key from MIQ-59, recorded by commit fingerprint in `.gitleaksignore`.

If the scan fails: **rotate the secret first** (treat it as public the moment it was pushed), then remove it from the code. Only if the secret is already rotated or fake, add its fingerprint (from the log) to `.gitleaksignore` with a comment saying why; never the value. Optional local check before pushing: `gitleaks git --config .gitleaks.toml --redact .`. Add the `gitleaks` job as a required check in branch protection.

### Secrets

`fly secrets set DATABASE_URL=... GOOGLE_CLIENT_ID=... GOOGLE_CLIENT_SECRET=... ALLOWED_EMAIL=... SESSION_SECRET="$(openssl rand -base64 48)"`. `PORT`, `TZ` and `BASE_URL` are plain values in `fly.toml`. A missing or invalid variable makes the API exit at startup with `Invalid configuration: <NAME>: <problem>` (see `fly logs`), and the deploy fails its health check, so the previous version keeps running.

### DNS and Google OAuth

1. `fly certs add week.miquelarranz.com`, then add the `CNAME` (or `A`/`AAAA`) record that command prints for `week` at the DNS provider of `miquelarranz.com` (Netlify DNS if the domain uses it). Add only this one record; the main site on Netlify is untouched. This is done by hand.
2. Set `BASE_URL` in `fly.toml` to `https://week.miquelarranz.com`.
3. In the Google Cloud console add `https://week.miquelarranz.com/auth/callback` as an authorized redirect URI.
4. Check `https://week.miquelarranz.com/health` and sign in at `/auth/login`.

### Rollback

A failed migration or health check aborts the deploy and leaves the running version up. To go back after a bad release: `fly releases` to find the last good version, then `fly deploy --image <that image>` (`fly releases -a <name> --image` shows the images). Migrations are not rolled back automatically; write a new forward migration if the schema must change.

### Backups and recovery

What Fly backs up, how to restore, and whether an extra backup is needed, and a tested restore drill (checked with `scripts/verify-restore.sql`): [`docs/database-backups.md`](docs/database-backups.md).

A daily encrypted dump to a private bucket runs from `.github/workflows/db-backup.yml` (`scripts/db-backup.sh`). It skips cleanly, without failing, until these are set. GitHub secrets: `BACKUP_FLY_MPG_CLUSTER_ID`, `BACKUP_DB_USER`, `BACKUP_DB_PASSWORD`, `BACKUP_DB_NAME`, `BACKUP_S3_ENDPOINT`, `BACKUP_S3_BUCKET`, `BACKUP_S3_ACCESS_KEY_ID`, `BACKUP_S3_SECRET_ACCESS_KEY` (and optionally `BACKUP_FLY_API_TOKEN`, else `FLY_API_TOKEN` is used). Repository variables (optional): `BACKUP_KEEP` (default 14), `BACKUP_PG_MAJOR` (default 17). Also add your age public key to `scripts/backup-age-recipients.txt`. Details in the runbook.
