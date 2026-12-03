# @week/core

Pure domain logic (move task, rollover, ordering). Functional core: no I/O, no database, no HTTP, no clock reads (pass the date in).

## Rules

- Planned days are real dates (`YYYY-MM-DD`), timezone `Europe/Madrid`.
- `src/week.ts`: `todayIn(now, tz)`, `addDays`, `weekOf` (Monday to Sunday), `weekStartOf` (the Monday, used by the weekly rollover) and `isPastDate`. Calendar maths is done on date strings in UTC, so DST changes cannot shift a week.
- Every function gets unit tests, failure paths included.

## Test

`pnpm --filter @week/core test` (Vitest).
