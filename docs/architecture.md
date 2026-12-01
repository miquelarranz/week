# Architecture

Week is a modular monolith in a pnpm + Turborepo monorepo. No CQRS, no event sourcing, no microservices.

```
apps/web  ---HTTP--->  apps/api  --->  Postgres
packages/mcp ---HTTP-->  apps/api
packages/core   pure rules, used by api
packages/shared Zod schemas and types, used by all
```

## API layering

`handlers -> services -> store`, one-way dependencies.

- Handlers: parse and validate input, call a service, shape the response.
- Services: use cases and business rules. No HTTP, no SQL. Depend on a store interface.
- Store: persistence, the only layer that touches the database (Drizzle).

## Functional core, imperative shell

Domain rules are pure functions in `packages/core`. The API and MCP are thin adapters over them.

## Data

UUIDv7 ids, UTC timestamps, fractional indexing for ordering within a column, planned day as a real date in `Europe/Madrid`.

## Portability

A plain `Dockerfile` per app, configuration only through environment variables, standard Postgres. `fly.toml` is the only Fly-specific file.
