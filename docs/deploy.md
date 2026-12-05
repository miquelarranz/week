# Deploy

Hosting is Fly.io (see [ADR 0001](decisions/0001-fly-io.md)). The API ships as the root `Dockerfile` (it also serves the remote MCP endpoint at `/mcp`, see [MCP server](mcp-server.md)); `fly.toml` is the only Fly-specific file. Merging to `main` runs `.github/workflows/deploy.yml` (`flyctl deploy --remote-only`). The Machine auto-stops when idle and wakes on the next request, so there are no scheduled jobs.

## First deploy

Check the Free plan limits on [fly.io/pricing](https://fly.io/pricing) first.

1. `fly apps create <name>` and put the name in `fly.toml` (`app`, and `BASE_URL`). The region is `ams` (`primary_region`): Madrid (`mad`) is deprecated as a Fly region, so do not use it.
2. Create Fly Managed Postgres and attach it so `DATABASE_URL` is set as a secret (`fly mpg create`, then `fly mpg attach`), or set it by hand with `fly secrets set`.
3. Set the secrets (below).
4. `fly deploy`. The release command (`src/migrate.ts`) applies migrations, then assigns any task or token without an owner to the owner user (the first of `ALLOWED_EMAILS`, else `ALLOWED_EMAIL`; it fails the deploy if neither is set); then the new Machine must pass `GET /health`. The first deploy also allocates IP addresses for the app; check them with `fly ips list` and use them for the DNS record below if needed.
5. Create an API token for CI: `fly tokens create deploy -a <name>`, and save it as the GitHub secret `FLY_API_TOKEN`.
6. Mint the first personal access token: `fly ssh console -C "node_modules/.bin/tsx src/create-token.ts <name>"`.

## Secrets

`fly secrets set DATABASE_URL=... GOOGLE_CLIENT_ID=... GOOGLE_CLIENT_SECRET=... ALLOWED_EMAIL=... SESSION_SECRET="$(openssl rand -base64 48)"`. `PORT`, `TZ` and `BASE_URL` are plain values in `fly.toml`. A missing or invalid variable makes the API exit at startup with `Invalid configuration: <NAME>: <problem>` (see `fly logs`), and the deploy fails its health check, so the previous version keeps running.

## DNS and Google OAuth

1. `fly certs add week.miquelarranz.com`, then add the `CNAME` (or `A`/`AAAA`) record that command prints for `week` at the DNS provider of `miquelarranz.com` (Netlify DNS if the domain uses it). Add only this one record; the main site on Netlify is untouched. This is done by hand.
2. Set `BASE_URL` in `fly.toml` to `https://week.miquelarranz.com`.
3. In the Google Cloud console add `https://week.miquelarranz.com/auth/callback` as an authorized redirect URI.
4. Check `https://week.miquelarranz.com/health` and sign in at `/auth/login`.

## Rollback

A failed migration or health check aborts the deploy and leaves the running version up. To go back after a bad release: `fly releases` to find the last good version, then `fly deploy --image <that image>` (`fly releases -a <name> --image` shows the images). Migrations are not rolled back automatically; write a new forward migration if the schema must change.

## Backups and recovery

What Fly backs up, how to restore, and whether an extra backup is needed, and a tested restore drill (checked with `scripts/verify-restore.sql`): [`docs/database-backups.md`](database-backups.md).

A daily encrypted dump to a private bucket runs from `.github/workflows/db-backup.yml` (`scripts/db-backup.sh`). It skips cleanly, without failing, until these are set. GitHub secrets: `BACKUP_FLY_MPG_CLUSTER_ID`, `BACKUP_DB_USER`, `BACKUP_DB_PASSWORD`, `BACKUP_DB_NAME`, `BACKUP_S3_ENDPOINT`, `BACKUP_S3_BUCKET`, `BACKUP_S3_ACCESS_KEY_ID`, `BACKUP_S3_SECRET_ACCESS_KEY` (and optionally `BACKUP_FLY_API_TOKEN`, else `FLY_API_TOKEN` is used). Repository variables (optional): `BACKUP_KEEP` (default 14), `BACKUP_PG_MAJOR` (default 17). Also add your age public key to `scripts/backup-age-recipients.txt`. Details in the runbook.
