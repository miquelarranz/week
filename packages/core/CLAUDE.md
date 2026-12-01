# @week/core

Pure domain logic (move task, rollover, ordering). Functional core: no I/O, no database, no HTTP, no clock reads (pass the date in).

## Rules

- Planned days are real dates (`YYYY-MM-DD`), timezone `Europe/Madrid`.
- Every function gets unit tests, failure paths included.

## Test

`pnpm --filter @week/core test` (Vitest).
