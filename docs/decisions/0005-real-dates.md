# 0005: Planned day is a real date

Status: accepted (2026-12-01)

A task's planned day is stored as a date (`YYYY-MM-DD`), not a weekday name. The week view is derived from it. Null means backlog. The timezone is a user setting (`users.timezone`, default `Europe/Madrid`).
