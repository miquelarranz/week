# Week

Personal Eisenhower planner: React PWA + Hono API + MCP server. TypeScript monorepo. See `README.md` for the overview.

## Layout

- `apps/web`, `apps/api`, `apps/desktop` (Electron tray capture app, see its `CLAUDE.md`): the applications
- `packages/core` (pure domain logic), `packages/shared` (Zod schemas, API types), `packages/mcp` (MCP server), `packages/notion-import` (one-off Notion import script)
- `docs/`: architecture, decision records, local development
- How to run the app to prove a change works (services, env, test token, what cannot be checked): [`docs/verify.md`](docs/verify.md)

## Commands (run from the repo root)

```sh
pnpm install      # install, sets up the pre-commit hook
pnpm lint         # Biome check
pnpm format       # Biome format --write
pnpm typecheck    # tsc in every workspace
pnpm test         # Vitest in every workspace
pnpm dev          # dev servers (later tickets add them)
```

Needs Node 26 (`.nvmrc`) and pnpm 9. Run one workspace: `pnpm --filter @week/core test`.

## Layering (apps/api)

`handlers -> services -> store`. Handlers do HTTP only, services hold business rules with no HTTP or SQL, the store is the only code touching the database. Services depend on a store interface. Pure rules (move task, rollover, ordering) live in `packages/core`.

## Conventions

- Zod schemas live in `packages/shared`; types are inferred from them.
- The planned day is a real date (`YYYY-MM-DD`), not a weekday name. Empty means backlog.
- Timezone is `Europe/Madrid`.
- TypeScript strict with `noUncheckedIndexedAccess`.
- Biome is the only linter and formatter.
- All file names are kebab-case (`task-row.tsx`); component identifiers stay PascalCase. Biome enforces it (`useFilenamingConvention`).
- Tests are required and written test-first (Vitest; integration tests on real Postgres).
- A store method that plans, unplans, rolls over, completes, reopens or deletes a task writes `task_history` in the same transaction (ADR 0017), in both the pg and memory stores.
- Every query is scoped by the signed-in user (`user_id`). A new route must be scoped by user and come with an isolation test (user B gets 404 or an empty list for user A's data), added to `apps/api/src/isolation.test.ts`; its first test fails for a route that is not listed there.
- Conventional commits: `feat(MIQ-nn): lowercase description`.

## Definition of done

Acceptance criteria met, lint, typecheck and tests green, tests added including failure paths, docs updated (README and the relevant `CLAUDE.md`).

## Secrets

Never commit secrets or private keys (`*.key` is gitignored). CI runs gitleaks (`.github/workflows/secret-scan.yml`, config `.gitleaks.toml`, baseline `.gitleaksignore`). If a secret leaks: rotate it first, then remove it, and only baseline the commit fingerprint of an already rotated one. Never write the value anywhere.

## Do not

- Put Fly-specific code anywhere except `fly.toml`.
- Commit secrets. Configuration goes through environment variables (`.env.example` lists them).
- Use vendor-specific Postgres features.
- Skip or disable checks to get green.
