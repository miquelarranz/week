# @week/shared

Zod schemas and the API types inferred from them. Used by the API, web and MCP packages.

## Contents

`src/task.ts`: task, quadrant, status, create-input, set-planned-date, set-quadrant and reorder (`previousId`, `nextId`) inputs, list, rollover notice, error and health schemas plus the length limits (`TITLE_MAX_LENGTH`, `NOTES_MAX_LENGTH`).

`src/settings.ts`: `timezoneSchema` (IANA zones the runtime knows, plus UTC), `supportedTimezones()`, the settings and update-settings schemas for `/me`.

`src/space.ts`, `src/accent.ts`: space schemas (create, update, archive query, move-task input), `MAX_LIVE_SPACES`, and `accentProblem` / `contrastRatio` (accent must be `#rrggbb` with 3:1 contrast on both default backgrounds; `MIN_ACCENT_CONTRAST`).

`src/auth.ts`: personal access token schemas (record, create input, creation response with the one-time secret, list) the session info schema (`id`, `email`, `name`) and the connector grant schemas (`oauthGrantSchema`, `oauthGrantListSchema`).

`src/return-path.ts`: `safeReturnPath` (the one check for a same-origin relative return path, used by the web app and the API) and `SERVER_PATH_SEGMENTS` (first path segments owned by the server).

## Rules

- Schema first: define it in Zod, export the inferred type, never hand-write a duplicate type.
- No runtime dependencies besides `zod`. No I/O.

## Test

`pnpm --filter @week/shared test` (Vitest). Test that valid input parses and invalid input is rejected.
