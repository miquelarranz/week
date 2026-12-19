# Week

Week is a personal Eisenhower planner. It is single-user and capture-first: add a task by voice or text, it lands in the backlog, then plan it onto a day and a quadrant (Do / Schedule / Delegate / Eliminate). The same API is also exposed to Claude through an MCP server.

| Phone | Phone |
|---|---|
| ![Today on a phone](docs/screenshots/phone-today.png) | ![Matrix on a phone](docs/screenshots/phone-matrix.png) |

![Backlog on desktop](docs/screenshots/desktop-backlog.png)

![Matrix on desktop](docs/screenshots/desktop-matrix.png)

Screenshots come from the mock mode with sample tasks in two sample Spaces (Personal and Work), in the Forest green look (Linear-style layout: sidebar on desktop, tab bar on a phone).

## Features

- Week (the default), Backlog, Triage, Matrix and Archive views, each with its own URL.
- Quick capture: voice or text, offline queue, Pixel shortcut, Linux tray app.
- Weekly rollover of unfinished tasks and automatic archiving of old done tasks.
- Installable PWA with a phone layout and a dark theme.
- Keyboard first on desktop: a command palette (Cmd/Ctrl+K), G then a key to go to a view or space, C for a new task, ? for the list.
- REST API with Google sign-in and personal access tokens.
- MCP server for Claude Code and claude.ai (OAuth).

## Quick start

Needs Node 26, pnpm 9 and Docker (for Postgres).

```sh
pnpm install
cp .env.example .env
docker compose up -d postgres
pnpm --filter @week/api db:migrate
pnpm --filter @week/api dev     # API on :3000
pnpm --filter @week/web dev     # web app on :5173
```

No backend needed to look around: `VITE_MOCK_API=true pnpm --filter @week/web dev` runs the web app with sample data. Checks: `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`.

## Layout

`apps/web` (React PWA), `apps/api` (Hono on Postgres), `apps/desktop` (Electron tray app), `packages/core` (pure domain logic), `packages/shared` (Zod schemas), `packages/mcp` (MCP server), `packages/notion-import` (one-off import).

## Documentation

See the [docs index](docs/README.md): local development, API, authentication, MCP, deploy, backups and more.

## Decisions

Technical choices are recorded in [`docs/decisions`](docs/decisions): [Fly.io](docs/decisions/0001-fly-io.md), [Hono](docs/decisions/0002-hono.md), [Drizzle](docs/decisions/0003-drizzle.md), [real dates](docs/decisions/0005-real-dates.md), [token scopes](docs/decisions/0007-token-scopes.md), [MCP OAuth](docs/decisions/0008-mcp-oauth.md).

## Template

Kept up to date with [project-template](https://github.com/miquelarranz/project-template) (see [ADR 0015](docs/decisions/0015-start-from-project-template.md)). Update tooling files with `copier update`; `README.md`, `CLAUDE.md` and `docs/` are Week's own and never overwritten.
