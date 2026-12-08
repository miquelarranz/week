# 0014: Spaces

Status: accepted (2026-12-08), data model implemented in MIQ-114

A user wants to keep areas of life apart (Personal, Work, a side project) inside one planner. A **space** is a named bucket every task belongs to. This record covers the data model only; routes and screens come in later tickets, and nothing existing changes behaviour.

## Decisions

- **Table `spaces`** (`id`, `user_id`, `name`, `emoji`, `accent`, `position`, `archived_at`, `created_at`, migration `0012_spaces`). `name` is unique per user (`spaces_user_name_idx`), archived spaces included, so an archived name cannot be silently reused. `position` is a plain increasing number (new space goes last).
- **Every task has exactly one space.** `tasks.space_id` was added nullable, backfilled, then made NOT NULL, the same three steps as ownership ([0006](0006-user-model-and-ownership.md)).
- **A task can only point at its owner's space, enforced by the database.** `spaces` has a unique `(id, user_id)` and `tasks` a composite foreign key `(space_id, user_id) -> spaces(id, user_id)` (`tasks_space_owner_fk`). A bug in a service cannot file a task in someone else's space.
- **Seed:** every user gets `Personal` (position 1) and `Work` (position 2). The migration does it in SQL for existing users and puts all their tasks in Personal; a new user gets them on first sign-in (`PgUserStore.findOrCreate`, `seedDefaultSpaces`). Seeding does nothing when the user already has any space (live or archived), so it is idempotent, race-safe (the unique name decides) and never brings back a renamed or archived default.
- **Cap of 8 live spaces per user** (`MAX_LIVE_SPACES`, `@week/shared`), enforced in the space service, not the database. Archived spaces do not count. Two simultaneous creates at 7 could both pass; that is accepted for a personal planner.
- **`users.default_space_id`** (nullable, no foreign key because `users` and `spaces` reference each other; spaces are archived, never deleted). Null means the first live space by position.
- **New tasks** go to the user's default space. The task store resolves it inside the `INSERT` (`coalesce(default_space_id, first live space)`), so `TaskStore.create` keeps its signature. Choosing a space per task comes with the routes.
- **Layers as for tasks:** `SpaceStore` (`space-store.ts`, `.pg.ts`, `.memory.ts`), every method takes the user id first and another user's space is simply not found; `createSpaceService` holds the cap and name rules. `Task` gains `spaceId` in `@week/shared`.

## Release

`runRelease` runs the migrations, then `backfillOwner`. `0013_tasks_space_not_null` sets NOT NULL only when no task lacks a space. A database from before ownership still has tasks without an owner at that point, so `backfillOwner` gives the owner their spaces and those tasks a space and sets NOT NULL itself (a no-op when already set). On the production database the migration alone is enough.

The NOT NULL runs in the same release that adds the column. An old API instance still running during the deploy would fail to create a task for a moment, until the new one is up.

## Not done

Per-space views in the web app. (The routes came with MIQ-116, below.)

## Routes (MIQ-116)

See the Spaces section of [`docs/api.md`](../api.md). Decisions: archiving is `DELETE /spaces/{id}`, refused (409) while live tasks remain unless `moveTo` is given, and always refused for the last live space; the move and the archive run in one transaction that locks the space row, so a task cannot slip in. Archiving the default clears `users.default_space_id`. `defaultSpaceId` on `/me` is the effective default (chosen, else first live). A capture token creates in the default space only (ADR 0007). Accent contrast uses 3:1 on both default backgrounds, because 4.5:1 on both is impossible.
