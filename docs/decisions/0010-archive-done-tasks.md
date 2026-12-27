# 0010: Archive done tasks lazily after a threshold

Status: accepted (2026-12-04), implemented in MIQ-46

Done tasks pile up and clutter every view. A task that has been done for more than N days (default 14, `ARCHIVE_AFTER_DAYS`) is archived: it keeps its data but leaves every list. Like the weekly rollover ([0004](0004-lazy-rollover.md)) there is no scheduler: the first request of a day archives what crossed the threshold.

## Decisions

- **The threshold is configurable by environment variable**, `ARCHIVE_AFTER_DAYS` (integer from 1 to 3650, default 14). It is read once at startup (`loadConfig`) and passed to `createTaskService`. It is the same for every user; a per-user setting can come later if it is ever needed.
- **The clock starts when the task becomes done**, not at its last edit, so editing a done task does not postpone its archive. `tasks.completed_at` is stamped by the transition to done (kept if the task is set to done again, cleared when it is reopened). The migration backfills it with `updated_at` for tasks that are already done: the best information that exists.
- **Archiving is one `UPDATE`**: `archived_at = now()` for the user's tasks with `status = 'done'`, `archived_at IS NULL` and `completed_at < now - N days`. One statement is one transaction, so a failure leaves nothing archived, and the next request retries. A second or simultaneous run waits on the row locks, re-checks the predicate and finds nothing, so it is idempotent without a state table.
- **It runs at most once per day per user** (in the user's timezone) per process, from the same middleware as the rollover (`/tasks`, `/tasks/*`, `/rollover/*`). The day is only remembered after the store confirmed it. A task that crosses the threshold during the day is archived on the first request of the next day, which is precise enough for a 14-day rule and keeps the cost to one cheap statement a day.
- **Archived tasks are invisible and read-only.** `GET /tasks` and every edit, status, plan, quadrant and reorder call treat them as not found (404). `DELETE` still works, so an archived task can be removed for good.
- **Endpoints** (all scoped to the signed-in user; other users' ids are 404):
  - `GET /tasks/archived`: the archived tasks, most recently archived first.
  - `POST /tasks/{id}/archive`: archives a done task by hand. Already archived is a no-op (200); a task that is not done is 409 `task_not_done`.
  - `POST /tasks/{id}/restore`: brings an archived task back as done and not archived. Its archive timer restarts, so the next run does not archive it again; the original completion date is kept (since [0017](0017-task-history.md)). A task that is not archived is 409 `task_not_archived`.
- **Only `full` credentials can call them.** Capture and MCP tokens are refused by default (403), as for every new route.

## Not done

The web app has no archive view yet, and the MCP server has no archive tools; both are separate tickets.
