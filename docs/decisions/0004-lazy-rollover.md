# 0004: Lazy, idempotent weekly rollover

Status: accepted (2026-12-01)

On the first request of a new week, tasks not completed from the previous week move to the backlog (planned day cleared). There is no scheduler: the Fly Machine may auto-stop on the Free plan, so a cron cannot be relied on. Running the rollover twice must have no extra effect.
