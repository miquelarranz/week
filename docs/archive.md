# Archive

A task that has been done for more than `ARCHIVE_AFTER_DAYS` days (default 14) is archived: it disappears from every list but is kept. It happens lazily on the first request of a day (no scheduler), in one statement, and running it again changes nothing. `GET /tasks/archived` lists them, `POST /tasks/{id}/restore` brings one back as done (it keeps its original completion date; the archive timer starts again), and `POST /tasks/{id}/archive` archives a done task by hand. See [`docs/decisions/0010-archive-done-tasks.md`](decisions/0010-archive-done-tasks.md).
