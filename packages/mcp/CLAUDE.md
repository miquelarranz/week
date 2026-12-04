# @week/mcp

MCP server (official TypeScript SDK, stdio) that calls the Week REST API with a personal access token.

## Layout

- `src/client.ts`: `WeekClient`, the only code that talks HTTP. Turns every failure into a `WeekApiError` with a clear message (missing token or URL, 401 revoked/invalid token, unreachable API, other API errors).
- `src/server.ts`: `createServer(client)` registers the tools. Tool failures are returned as `isError` results, never thrown.
- `src/main.ts`: stdio entry point, reads the env vars. Logs only to stderr (stdout is the protocol).

## Tools

- `add_task` (`title`, optional `notes`): creates a task in the backlog (`POST /tasks`).
- `list_backlog`: lists tasks with no planned day that are not done (`GET /tasks`, filtered).
- `plan_task` (`id`, `date` as `YYYY-MM-DD`): plans a task onto a day (`PUT /tasks/{id}/planned-date`). Past dates and unknown ids come back as tool errors.
- `list_today`: lists open tasks planned for today in the token owner's timezone (`GET /me` for the zone, `GET /tasks` filtered, `todayIn` from `@week/core`).
- `complete_task` (`id`): sets the status to done (`PUT /tasks/{id}/status`).

## Install in Claude Code

Create a token (`pnpm --filter @week/api token:create claude-code`), then from the repo root:

```sh
claude mcp add week --scope user \
  --env WEEK_API_URL=http://localhost:3000 --env WEEK_API_TOKEN="$WEEK_API_TOKEN" \
  -- pnpm --silent --dir /absolute/path/to/week --filter @week/mcp start
```

## Rules

- Thin adapter: no business logic and no database access, only calls to the REST API.
- Base URL and token come from environment variables (`WEEK_API_URL`, `WEEK_API_TOKEN`). For production use `WEEK_API_URL=https://week.miquelarranz.com`; the token is never written in any file.
- Reuse schemas from `@week/shared`; add new tools in `server.ts` with a test for the failure paths.

## Test

`pnpm --filter @week/mcp test` (Vitest, in-memory MCP transport and a fake `fetch`).
