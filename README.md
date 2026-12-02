# Week

Week is a personal planner that replaces a Notion "Week" Eisenhower board. It is single-user and capture-first: add a task by voice or text, it lands in the backlog, then plan it onto a day and a quadrant (Do / Schedule / Delegate / Eliminate). The same API is also exposed to Claude Code through an MCP server.

- Linear project: https://linear.app/miquelarranz/project/week-c9e23333d75e
- Design note: `~/Desktop/notes/Planner/2026-12-01 Personal Planner App.md` (maintainer's private vault)

## Architecture

A TypeScript pnpm + Turborepo monorepo.

| Path | Purpose |
|---|---|
| `apps/web` | React + Vite PWA |
| `apps/api` | Hono REST API on Postgres (Drizzle) |
| `packages/core` | Pure domain logic (no I/O) |
| `packages/shared` | Zod schemas and API types |
| `packages/mcp` | MCP server calling the REST API |

The API is layered, and dependencies point one way only:

```
handlers  ->  services  ->  store
(HTTP)        (use cases)   (database)
```

- **handlers** parse and validate requests, call a service, shape the response.
- **services** hold business rules. They know nothing about HTTP or SQL and depend on a store interface.
- **store** is the only layer that touches the database.

More detail in [`docs/architecture.md`](docs/architecture.md) and [`docs/decisions/`](docs/decisions).

## Run locally

Requires Node 22 and pnpm 9 (`corepack enable`), and Docker for Postgres.

```sh
pnpm install
cp .env.example .env
docker compose up -d postgres
```

See [`docs/local-development.md`](docs/local-development.md) for environment variables.

## Commands

| Command | What it does |
|---|---|
| `pnpm install` | Install all workspaces and set up the pre-commit hook |
| `pnpm lint` | Biome lint and format check |
| `pnpm format` | Apply Biome formatting |
| `pnpm typecheck` | `tsc` in every workspace (via Turborepo) |
| `pnpm test` | Vitest in every workspace |
| `pnpm build` | Build every workspace |
| `pnpm --filter @week/web dev` | Web dev server (proxies `/api` to `localhost:3000`) |
| `pnpm --filter @week/web e2e` | Playwright smoke tests; builds the app and serves it with `vite preview` on port 4173, not the dev server (first run: `pnpm --filter @week/web exec playwright install chromium`) |

The web app is an installable PWA named **Week**. To install it on a phone, serve the production build over HTTPS (service workers need it) and use "Install app".

CI runs lint, typecheck and test on every pull request.

## API

`pnpm --filter @week/api db:migrate` then `pnpm --filter @week/api dev` starts the API on `:3000`. Endpoints: `GET /health`, `GET /tasks`, `POST /tasks` (`{"title": "...", "notes": "..."}`), OpenAPI at `GET /openapi.json`. Details and curl examples in [`docs/local-development.md`](docs/local-development.md).

## Deploy

Hosting is Fly.io (see [ADR 0001](docs/decisions/0001-fly-io.md)). Deploy config arrives with the deploy ticket (MIQ-26): a `Dockerfile` per app and `fly.toml`, the only Fly-specific file. Until then there is nothing to deploy.
