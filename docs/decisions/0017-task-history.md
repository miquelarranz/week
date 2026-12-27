# 0017: Record task history

Status: accepted (2026-12-27), implemented in MIQ-297

Weekly metrics need facts the `tasks` row overwrites: a replan, a rollover or a delete loses the earlier day, and reopening or restoring loses the completion. This is not event sourcing: `tasks` stays the source of truth and `task_history` is an append-only log beside it.

## Decisions

- **One table, `task_history`**: `user_id`, `task_id`, `event`, `occurred_at`, `planned_date`. No foreign key to `tasks`, so entries outlive a deleted task.
- **Six events.** `planned` (a day set or changed, including at creation; holds the new day), `unplanned` and `rolled_over` (hold the day the task had), `completed`, `reopened`, `deleted` (hold the day it had then, if any). A request that changes neither the day nor done-ness writes nothing. Restoring and archiving write nothing.
- **Written by the store, in the same transaction as the change.** If the entry cannot be written, the change does not happen. The row is locked first (`SELECT ... FOR UPDATE`), so simultaneous identical requests leave one entry. Database triggers were rejected: they are invisible from the code and cannot tell a rollover from an unplan.
- **The archive timer is separate from the completion date.** `tasks.completed_at` keeps the original date through archive and restore; `tasks.restored_at` restarts the timer, and archiving compares `coalesce(restored_at, completed_at)`. Reopening clears both.
- **Starting entries**: the migration writes one `planned` entry, dated at the migration, for every live (not archived) task that has a planned day, done or not.

## Limits

- `GET /metrics` (MIQ-298) reads only the `rolled_over` entries. Closed counts come from `tasks.completed_at`, so deleted and reopened tasks are not counted.
- Tasks completed before the migration have no `completed` entry (`completed_at` still holds the date). A task restored before the migration had its date reset then, and it cannot be recovered.
