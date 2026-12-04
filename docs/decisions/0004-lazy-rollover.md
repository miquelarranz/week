# 0004: Lazy, idempotent weekly rollover

Status: accepted (2026-12-01), implemented in MIQ-34

On the first request of a new week, tasks planned in earlier weeks that are not done move to the backlog (planned day cleared). There is no scheduler: the Fly Machine may auto-stop on the Free plan, so a cron cannot be relied on. Running the rollover twice must have no extra effect.

## How it works

- The week is the Monday-to-Sunday week in the user's timezone (default `Europe/Madrid`). `weekStartOf(todayIn(now))` (`@week/core`) gives its Monday. Both work on calendar dates, so a daylight saving change cannot shift a week boundary.
- Since MIQ-63 the state is per user: one row per user in `user_rollover_state` (`user_id`) holds `week_start`, the latest week whose rollover ran, and `pending_moved`, the tasks moved that the user has not dismissed.
- `TaskStore.rollover(userId, weekStart)` runs in one transaction: it claims the week with `INSERT ... ON CONFLICT DO UPDATE ... WHERE week_start < :weekStart`, then clears `planned_date` of tasks with `planned_date < weekStart` and `status <> 'done'`, then adds their count to `pending_moved`. It returns the count, or `null` when the week was already claimed.
- Two simultaneous first requests: the second blocks on the row lock until the first commits, then finds the week claimed and does nothing. Tasks are moved and counted once.
- A failure midway rolls the whole transaction back, claim included, so the next request retries. The service only remembers a week in memory after the store confirmed it.
- The service runs it from a middleware on `/tasks`, `/tasks/*` and `/rollover/*`, so the first task or notice request of the week triggers it, whether it comes from the web app or the MCP server.
- Done tasks keep their day: they are history, not unfinished work.

## The notice

`GET /rollover/notice` returns `{ "moved": N }` (0 when there is nothing to show); `DELETE /rollover/notice` dismisses it. The web app shows "N tasks moved to backlog" with a Dismiss button after the task list loads, and never again once dismissed. The count is stored on the server so it survives a reload, and a rollover triggered by the MCP server is still reported the next time the web app opens.

## Deferred

A Monday push notification would need an always-on Machine or an external cron.
