# @week/core

Pure domain logic (move task, rollover, ordering). Functional core: no I/O, no database, no HTTP, no clock reads (pass the date in).

## Rules

- Planned days are real dates (`YYYY-MM-DD`), default timezone `Europe/Madrid` (`DEFAULT_TIMEZONE`); each user can set their own.
- `src/week.ts`: `todayIn(now, tz)`, `addDays`, `weekOf` (Monday to Sunday), `weekStartOf` (the Monday, used by the weekly rollover) and `isPastDate`. Calendar maths is done on date strings in UTC, so DST changes cannot shift a week.
- `src/order.ts`: fractional indexing. `positionBetween(previous, next)` gives a position between two neighbours (null when the gap fell under `MIN_GAP`, meaning rebalance), `rebalancedPositions(ids)` renumbers 1..n, `placeAt(ids, id, index)` finds the neighbours after a move.
- Every function gets unit tests, failure paths included.

## Test

`pnpm --filter @week/core test` (Vitest).
