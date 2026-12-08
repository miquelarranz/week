# 0011: Idempotent task creation with an `Idempotency-Key`

Status: accepted (2026-12-04), implemented in MIQ-71

The offline queue (and any flaky client, such as a phone shortcut) retries `POST /tasks` when it does not hear back. Without protection a retry that did reach the server creates a second task.

## Decisions

- **`POST /tasks` accepts an optional `Idempotency-Key` header**, a UUID the client generates once per task. Without the header nothing changes. A malformed key is 400.
- **Same key, same body:** the first call is 201; a repeat is 200 with the same task. **Same key, different body:** 422 `idempotency_key_reused`, nothing created. The body is compared by a SHA-256 of the validated `{ title, notes, spaceId }` (so a missing `notes` and `""` are the same request; a missing `spaceId` hashes as null, so adding or changing the space is a different request).
- **Per user.** The key lives on the task row (`idempotency_key`, `idempotency_hash`, `idempotency_at`, migration `0010_idempotency_keys`) with a unique index on `(user_id, idempotency_key)`. Another user using the same key is not a clash. NULL keys do not collide, so existing rows and keyless requests are unaffected.
- **Race-safe without a lock:** `INSERT ... ON CONFLICT (user_id, idempotency_key) DO NOTHING RETURNING`. Exactly one simultaneous request inserts; the others get no row, read the winner and answer as a repeat.
- **Keys expire after 7 days** (`IDEMPOTENCY_RETENTION_DAYS`). Cleanup is lazy and idempotent, like the rollover ([0004](0004-lazy-rollover.md)) and the archive ([0010](0010-archive-done-tasks.md)): the create call first runs one `UPDATE` that nulls the user's expired key columns. The task itself stays. No scheduler. After expiry the same key creates a new task.
- **A deleted task frees its key**, because the key is a column of the task. A retry after the task was deleted creates it again; this is acceptable for a retry window measured in minutes.
- **Capture tokens can use it** (it is the same route). MCP tokens are unchanged.
- **Web mock API** (`createTask(input, { idempotencyKey })`) behaves the same way, so offline-queue work can be tested without the server.

## Not done

The web app does not send keys yet; the offline queue ticket will.
