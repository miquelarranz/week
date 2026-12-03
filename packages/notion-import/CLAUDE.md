# @week/notion-import

One-off import of the Notion "Week" database into Week, through the Week REST API (never the database directly).

## Run

```sh
NOTION_TOKEN=secret_... NOTION_DATABASE_ID=... \
WEEK_API_URL=http://localhost:3000 WEEK_API_TOKEN=wk_... \
pnpm --filter @week/notion-import start --dry-run   # list what would be imported, change nothing
pnpm --filter @week/notion-import start             # import
```

`NOTION_TOKEN` is a Notion integration (personal access) token with the database shared to it. `WEEK_API_TOKEN` comes from `pnpm --filter @week/api token:create import`. Exit code is 1 when any page fails or a token is rejected.

## Mapping

- `Task` (title) becomes the title. An empty or over-long title is a failure for that page.
- `Quadrant`: Do, Schedule, Delegate, Eliminate become `do`, `schedule`, `delegate`, `eliminate`. Empty keeps the API default. Any other value fails that page.
- `Status`: To do, In progress, Done become `todo`, `in_progress`, `done`. Empty is `todo`. Any other value fails that page.
- `Planned day`: a weekday name becomes that date in the current week (Monday to Sunday, Europe/Madrid). Empty is the backlog. The API refuses past days, so a weekday earlier than today stays in the backlog and the report warns about it.

## Re-runs

Each imported task gets a note `Imported from Notion (page <id>)`. A run lists existing tasks and skips any page whose id is already in a note, so a second run adds nothing. Do not edit that line if you want re-runs to stay safe.

## Layout

- `src/mapping.ts`: pure Notion page to `ImportItem` mapping.
- `src/notion.ts`: paginated database query, clear errors for an invalid token or API failure.
- `src/week-client.ts`: the Week API calls used.
- `src/import.ts`: `runImport` and `formatReport`.
- `src/main.ts`: CLI, reads the env vars.

## Test

`pnpm --filter @week/notion-import test` (Vitest, fake `fetch` for both APIs).
