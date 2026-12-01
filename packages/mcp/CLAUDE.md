# @week/mcp

MCP server (official TypeScript SDK, stdio) that calls the Week REST API with a personal access token. Currently a placeholder; MIQ-27 and MIQ-37 add the tools.

## Rules

- Thin adapter: no business logic and no database access, only calls to the REST API.
- Base URL and token come from environment variables (`WEEK_API_URL`, `WEEK_API_TOKEN`).

## Test

`pnpm --filter @week/mcp test` (Vitest).
