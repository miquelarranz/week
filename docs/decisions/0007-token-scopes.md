# 0007: Token scopes

Status: accepted (2026-12-04), implemented in MIQ-50

A personal access token used in a phone shortcut should be able to add a task and nothing else: if the phone is lost or the shortcut leaks, no one can read, edit or delete tasks.

## Decision

- `access_tokens.scope` is `full` or `capture` (text with a check constraint, not a Postgres enum, so adding a scope later is a plain migration). Migration `0006_token_scope` adds it with default `full`, so existing tokens keep working unchanged.
- A `capture` token may call `POST /tasks` and no other route. Everything else, including `GET /tasks`, `/tokens`, `/me` and `/openapi.json`, answers `403 forbidden`. The check is an allowlist in `requireAuth` (`handlers/require-auth.ts`), before any handler runs, so a new route is refused to capture tokens by default.
- `POST /tasks` only creates backlog tasks: its input has no planned date, so nothing else needs checking.
- The token belongs to a user (ADR 0006) and creates tasks for that user only.
- Created with `pnpm --filter @week/api token:create <name> --scope capture` or `POST /tokens` with `{"name": "...", "scope": "capture"}` (400 for an unknown scope; default `full`). Revoking works as before (revoked token: 401).
- A capture token creates into the user's default space and cannot choose one: a `spaceId` in its body is 403 ([0014](0014-spaces.md)).
- Sessions (cookie) always have full access.

## Consequences

- A refused request is 403 (the token is valid but not allowed), unlike another user's data, which is 404.
- `TokenStore.findActiveOwner` became `findActive`, returning the owner id and the scope.
- Finer scopes (for example read-only) would extend the allowlist; not needed now.
