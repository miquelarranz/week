# @week/mcp

MCP server (official TypeScript SDK, stdio and streamable HTTP) that calls the Week REST API with a personal access token.

## Layout

- `src/client.ts`: `WeekClient`, the only code that talks HTTP. Turns every failure into a `WeekApiError` with a clear message (missing token or URL, 401 revoked/invalid token, unreachable API, other API errors).
- `src/server.ts`: `createServer(client)` registers the tools. Tool failures are returned as `isError` results, never thrown.
- `src/http.ts`: `createHttpHandler({ baseUrl })`, a stateless fetch-style handler for the streamable HTTP transport. Every request must carry `Authorization: Bearer wk_...`; the token is validated with `GET /me` (missing or invalid/revoked: 401, API unreachable: 502) and then used by a per-request `WeekClient`, so the MCP server acts as that token's user. No sessions, nothing kept between requests. Never logs headers or tokens.
- `src/main-http.ts`: HTTP entry point (`pnpm --filter @week/mcp start:http`), reads `WEEK_API_URL` and `PORT` (default 3001), serves `POST /mcp`. For local use; in production the API process mounts the same handler at `/mcp` (`apps/api/src/mcp-endpoint.ts`).
- `src/main.ts`: stdio entry point, reads the env vars. Logs only to stderr (stdout is the protocol).

## Tools

- `add_task` (`title`, optional `notes`, optional `space`): creates a task in the backlog (`POST /tasks`). `space` is a name (case-insensitive) or id, resolved through `GET /spaces`; omitted means the default space, and the confirmation names the space (omitted when the token cannot read spaces, e.g. capture).
- `list_backlog`: lists tasks with no planned day that are not done (`GET /tasks`, filtered).
- `plan_task` (`id`, `date` as `YYYY-MM-DD`): plans a task onto a day (`PUT /tasks/{id}/planned-date`). Past dates and unknown ids come back as tool errors.
- `list_today`: lists open tasks planned for today in the token owner's timezone (`GET /me` for the zone, `GET /tasks` filtered, `todayIn` from `@week/core`).
- `complete_task` (`id`): sets the status to done (`PATCH /tasks/{id}/status`).
- `list_archived`: lists the archived tasks, most recently archived first (`GET /tasks/archived`).
- `restore_task` (`id`): restores an archived task (`POST /tasks/{id}/restore`). Unknown ids (404) and tasks that are not archived (409) come back as tool errors.
- `change_quadrant` (`id`, `quadrant`: `do`, `schedule`, `delegate`, `eliminate`): `PUT /tasks/{id}/quadrant`. Example: "move the dentist task to schedule".
- `edit_task` (`id`, optional `title`, optional `notes`; at least one): `PATCH /tasks/{id}`. Checked before calling the API.
- `set_status` (`id`, `status`: `todo` (also reopens), `in_progress`, `done`; optional `expectedStatus`): `PATCH /tasks/{id}/status`. A stale `expectedStatus` is a 409 tool error.
- `delete_task` (`id`): **destructive**, permanent (`DELETE /tasks/{id}`, the API keeps no soft delete); the description and the `destructiveHint` annotation say so. Prefer `set_status` done.
- `reorder_task` (`id`, `previousId`, `nextId`; UUID or null): places the task between two neighbours of its column (`PUT /tasks/{id}/position`). 409 when the neighbours changed, 422 next to itself.
- `list_spaces`: the live spaces by position with emoji and id, the default marked `[default]` (`GET /spaces`, `GET /me`).
- `move_to_space` (`id`, `space`): `PUT /tasks/{id}/space`.
- `list_week`: open tasks of the current Monday to Sunday week in the user's timezone, one block per day (`-` for an empty day).
- `list_matrix`: open tasks grouped by quadrant, in position order.

Every list tool (`list_backlog`, `list_today`, `list_archived`, `list_week`, `list_matrix`) takes an optional `space` (name or id; omitted means all spaces; `GET /tasks?space=`, archive filtered client-side) and ends each line with `(space <name>)`. An unknown or archived space is a tool error listing the live ones.

List output is one short line per task: `- <id> <title> [<status>, <quadrant>, <day>]` (day omitted for the backlog); notes are left out to save tokens.

Failures: a capture-only token gets `403` from every tool except `add_task`, shown as "this token cannot do it. A capture token can only add tasks; create a full token". Revoked or invalid tokens give the 401 message; unknown ids 404; invalid input is refused before any request.

## OAuth (claude.ai and the Claude app)

`createHttpHandler({ resourceMetadataUrl })`: every `401` carries `WWW-Authenticate: Bearer realm="week", resource_metadata="<url>"` (plus `error="invalid_token"` when a token was sent and refused), which is what makes Claude start its sign-in. The authorization server itself is in `apps/api` (ADR 0008); this package only accepts the bearer token, so OAuth access tokens (`wk_oa_...`) pass the `wk_` check like personal ones and `GET /me` validates them. A connector token may only call the REST routes the tools use; a new tool that needs another route must also be allowed in `MCP_ROUTES` (`apps/api/src/handlers/require-auth.ts`). Add the connector in claude.ai with `https://week.miquelarranz.com/mcp`.

## Install in Claude Code

Create a token (`pnpm --filter @week/api token:create claude-code`), then from the repo root:

```sh
claude mcp add week --scope user \
  --env WEEK_API_URL=http://localhost:3000 --env WEEK_API_TOKEN="$WEEK_API_TOKEN" \
  -- pnpm --silent --dir /absolute/path/to/week --filter @week/mcp start
```

## Install over HTTP

Run `WEEK_API_URL=... pnpm --filter @week/mcp start:http`, then:

```sh
claude mcp add --transport http week http://localhost:3001/mcp \
  --header "Authorization: Bearer $WEEK_API_TOKEN"
```

## Connect to production

Step by step guide: `docs/connect-claude-remote-mcp.md` (keep it in sync with this file). Short version, with the token exported in the shell and never written in a file:

```sh
claude mcp add --transport http week https://week.miquelarranz.com/mcp \
  --scope user --header "Authorization: Bearer $WEEK_API_TOKEN"
```

Create a `full` token with `POST /api/tokens` while signed in, and revoke it with `DELETE /api/tokens/{id}` (ids from `GET /api/tokens`). A leaked token acts as its owner until revoked, so revoke first, then create another. Docs must never contain a real token.

## Rules

- Thin adapter: no business logic and no database access, only calls to the REST API.
- Base URL and token come from environment variables (`WEEK_API_URL`, `WEEK_API_TOKEN`). For production use `WEEK_API_URL=https://week.miquelarranz.com`; the token is never written in any file.
- Reuse schemas from `@week/shared`; add new tools in `server.ts` with a test for the failure paths.

## Test

`pnpm --filter @week/mcp test` (Vitest, in-memory MCP transport and a fake `fetch`).
