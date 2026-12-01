# Local development

## Setup

```sh
pnpm install
cp .env.example .env
docker compose up -d postgres
```

Node 22 (see `.nvmrc`) and pnpm 9 are required. `pnpm install` also installs the pre-commit hook, which runs lint and typecheck.

## Checks

```sh
pnpm lint
pnpm typecheck
pnpm test
```

## Environment variables

See `.env.example`. Never commit `.env`.

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | Postgres connection string (matches `docker-compose.yml`) |
| `TZ` | Timezone, `Europe/Madrid` |

Later tickets add Google OAuth settings (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `ALLOWED_EMAIL`, `SESSION_SECRET`) and MCP settings (`WEEK_API_URL`, `WEEK_API_TOKEN`).
