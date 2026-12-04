# 0006: Users, ownership and a three-step migration

Status: accepted (2026-12-04), implemented in MIQ-61 (first ticket of the multi-user project)

The app was single-user. Tasks and tokens now belong to a user, so later tickets can add more people. Existing data must keep working and belong to the current owner.

## Model

- `users`: `id` (UUIDv7), `email` (unique, always lower-cased, enforced by a check constraint), `name`, `created_at`.
- `tasks.user_id` and `access_tokens.user_id`: foreign key to `users`, indexed.
- Store interfaces take the user id as the first argument and filter on it in SQL (`WHERE id = ? AND user_id = ?`), so another user's id is a 404, never a leak. The in-memory stores behave the same.
- MIQ-63: the task service is shared and every method takes the user id from the request (`c.get("user").id`). Another user's task id is a 404 and a reorder neighbour of another user counts as missing. The weekly rollover state is per user (`user_rollover_state`, added by `0004_user_rollover_state`; the release backfill copies the old single `rollover_state` row to the owner, once). The old table stays until a later migration drops it, so the previous release keeps working during the deploy. The MCP server and import script act as the token's owner.
- Sign-in (MIQ-62): `ALLOWED_EMAILS` is the allowlist, checked on every request, so removing an address locks the user out. The session cookie carries the user id; a token resolves to its owner (`findActiveOwner`). `requireAuth` puts the user on the request context (`c.get("user")`). 

## Migration in three steps

Production runs the migration in the Fly release command, so each step must be safe on a populated database and safe to re-run.

1. **Add** (`0003_add_users_and_ownership`): create `users`, add nullable `user_id` columns, foreign keys and indexes. Old code keeps working because the columns are nullable.
2. **Backfill** (`src/backfill.ts`, run by `src/migrate.ts` right after the migrations): one transaction that creates the owner user if missing (`ON CONFLICT DO NOTHING` on the email) and sets `user_id` on every task and token where it is null. Re-running touches nothing; rows that already have an owner are never reassigned. A failure rolls the transaction back (no user, no half-assigned rows).
3. **Enforce** (a later migration, not in this change): make `user_id` NOT NULL once the backfill has run in production. It must not ship in the same release as step 1, because the migrator would apply it before the backfill ran and fail on existing rows.

The owner is the first entry of `ALLOWED_EMAILS` (comma separated), else `ALLOWED_EMAIL`, lower-cased. `runRelease` resolves it before running anything, so a missing owner aborts the release with a clear error and nothing is applied. A failed release command aborts the deploy and the old version keeps running.
