# Database backups and recovery

Runbook for the production database (Fly Managed Postgres, plan `dev-256`, the Developer plan). Replace `<cluster-id>` with the id from `fly mpg list`. Never paste connection strings, passwords or tokens in this file, a commit or a ticket.

Researched from the Fly documentation on 2026-12-04. Fly's docs are thin on backups, so each fact below is marked **documented** (a Fly page says it) or **unverified** (Fly does not say; check it with the commands in [Verify on the real cluster](#verify-on-the-real-cluster)).

## What Fly backs up

| Item | Status | Source |
| --- | --- | --- |
| Automatic backups on every plan, Developer included | documented ("All plans include high availability and backups") | [MPG overview](https://docs.fly.io/mpg) |
| Point-in-time restore (PITR) through `fly mpg restore --pitr-time`, v2 clusters only, flyctl v0.4.80 or later | documented | [Changelog 2026-08-10](https://fly.io/changelog/managed-postgres-point-in-time-restore/) |
| Restore from a named backup (`--backup-id`) | documented | [`fly mpg restore`](https://docs.fly.io/flyctl/mpg-restore) |
| Retention on the Basic plan: 10 days | documented (pricing page: Basic is for "backups kept for 10 days") | [Pricing](https://docs.fly.io/about/pricing) |
| Retention and PITR window on the Developer plan | **unverified**. A community post says the window is 10 days, which is not an official statement | [Community thread](https://community.fly.io/t/managed-postgres-backup-recovery-window/25903) |
| Where backups are stored (same region or not) | **unverified** | none |
| Whether backups survive deleting the cluster | **unverified** | none |
| Storage replicated across the cluster's nodes (high availability) | documented | [MPG overview](https://docs.fly.io/mpg) |

Not covered by Fly at all: copies outside Fly, restores into the existing cluster (a restore always makes a new cluster), and protection from a bad write that you only notice after the window has passed.

## Restore steps

A restore never touches the running cluster. It creates a **new** cluster in the same organisation, billed separately.

1. Find the cluster: `fly mpg list`.
2. Pick the target.
   - A named backup: `fly mpg backup list <cluster-id> --all` (without `--all` only the last 24 hours show), then note the backup id.
   - A point in time: choose an RFC3339 UTC timestamp just before the damage, for example `2026-12-04T09:30:00Z`. It must fall inside the PITR window.
3. Restore:

   ```sh
   fly mpg restore <cluster-id> --pitr-time 2026-12-04T09:30:00Z --name week-db-restore
   # or: fly mpg restore <cluster-id> --backup-id <backup-id> --name week-db-restore
   ```

   Pass exactly one of `--backup-id` and `--pitr-time`. Provisioning is asynchronous: watch `fly mpg status` for the new cluster.
4. Check the data before switching. Open a session with `fly mpg connect <new-cluster-id>` and look at the rows you care about (`select count(*) from tasks;`, the newest `updated_at`).
5. Switch the app to the new cluster: `fly mpg attach <new-cluster-id> -a <app>` sets `DATABASE_URL` (or set it by hand with `fly secrets set`, as in the deploy runbook in the README). The Machine restarts and the release command runs the migrations again; they are idempotent.
6. Check `fly logs -a <app>` and `GET /health`, then sign in and look at a task.
7. After a few days, once you are sure, delete the old cluster. Keep it until then.

Expect data written after the chosen time to be lost. Tell testers if that applies to them.

## Failure paths

- **A bad write or a dropped table.** Restore to a point just before it (above). Nothing is lost except what was written after that time. Needs to be noticed inside the window.
- **The cluster is deleted** (by mistake, or by deleting the Fly organisation). Fly does not document whether its backups outlive the cluster. Assume they do not. Without an off-Fly copy the data is gone. This is the main gap.
- **The region is down** (`ams`). Fly documents replication across the cluster's nodes, not copies in another region, and does not say where backups live. Assume the app and database are unavailable until the region returns. If the outage is permanent, only an off-Fly dump can be restored in another region (create a cluster there with `fly mpg create`, then load the dump with `fly mpg connect <new-cluster-id> -f dump.sql -- -q --single-transaction`).
- **The restore window has passed** or the Developer plan keeps less than expected. Same as the deleted cluster: only an off-Fly dump helps.
- **A major Postgres upgrade** is not done in place: it means a new cluster and a copy of the data, so take a dump first.

## Verify on the real cluster

These read-only commands settle the **unverified** rows. Run them with your own login and keep the output out of tickets if it shows connection details.

```sh
fly mpg list
fly mpg status <cluster-id>
fly mpg backup list <cluster-id> --all   # oldest entry shows the real retention
```

Also check the Fly dashboard (the cluster's Backups tab, if present) and ask Fly support, or the [community forum](https://community.fly.io), whether backups survive cluster deletion and which region stores them. Update the table above with the answers.

## Manual dump (off-Fly copy)

`fly mpg connect` opens the private tunnel. For a one-off dump with a local `pg_dump`, run a proxy and dump through it (needs flyctl v0.5.9 or later and a local `pg_dump`):

```sh
fly mpg proxy <cluster-id>        # prints a local port; leave it running
pg_dump --no-owner --no-acl -f week-$(date +%F).dump "<connection string for the printed local port>"
```

Take the connection string from the Fly dashboard or the `proxy` output and keep it in your shell only. Confirm `pg_dump` exits without error, then store the file somewhere that is not Fly and not this repo (an encrypted disk or a private bucket). A dump holds every tester's data: treat it as personal data and delete old ones.

## Scheduled encrypted dump

`.github/workflows/db-backup.yml` runs daily (03:17 UTC) and on demand (Actions, "Database backup", Run workflow). `scripts/db-backup.sh` does: `fly mpg proxy` -> `pg_dump -Fc --no-owner --no-acl` -> `age` encryption to the public key in `scripts/backup-age-recipients.txt` -> upload of `week/week-<UTC timestamp>.dump.age` to the bucket -> delete all but the newest `BACKUP_KEEP` (default 14). The repository is public, so a dump is never a GitHub artifact and never committed; only the encrypted file leaves the runner.

### One-time setup (by the owner)

1. Create the key pair on your own machine: `age-keygen -o week-backup.key`. Keep that file offline (and a second copy apart from the bucket). Put the printed `age1...` public key on its own line in `scripts/backup-age-recipients.txt` and commit it. Without the private key a dump cannot be read.
2. Create a **private** bucket (Cloudflare R2 or Backblaze B2, S3-compatible) and an access key limited to that bucket (read, write, delete).
3. Create a Postgres user for dumps if you do not want to use the app's one, and take its connection details from the Fly dashboard (`fly mpg list` gives the cluster id).
4. Add the GitHub secrets (Settings, Secrets and variables, Actions):

| Secret | Value |
| --- | --- |
| `BACKUP_FLY_MPG_CLUSTER_ID` | cluster id from `fly mpg list` |
| `BACKUP_FLY_API_TOKEN` | optional Fly token with access to the cluster; falls back to `FLY_API_TOKEN` |
| `BACKUP_DB_USER`, `BACKUP_DB_PASSWORD`, `BACKUP_DB_NAME` | database credentials (host and port come from the proxy) |
| `BACKUP_S3_ENDPOINT` | S3 endpoint URL of the bucket (R2: `https://<account>.r2.cloudflarestorage.com`) |
| `BACKUP_S3_BUCKET` | bucket name |
| `BACKUP_S3_ACCESS_KEY_ID`, `BACKUP_S3_SECRET_ACCESS_KEY` | bucket access key |

Optional repository variables: `BACKUP_KEEP` (how many dumps to keep, default 14) and `BACKUP_PG_MAJOR` (client version, default 17; it must be at least the server's).

### Behaviour and failure paths

| Case | Result |
| --- | --- |
| A secret or the age public key is missing | Skips with a notice naming the missing settings (never values); the run is green |
| Fly unreachable, proxy never reports a port | Fails; nothing is dumped or uploaded |
| `pg_dump` fails or writes an empty file | Fails; nothing is uploaded |
| Encrypted file is not age output | Fails; nothing is uploaded (the plaintext is deleted first and never uploaded) |
| Upload fails (bucket error) | Fails; old dumps are not deleted |
| Pruning | Only after a successful upload, only keys under `week/` ending `.dump.age` |

A failed run shows as a failed workflow, so GitHub emails you. Before relying on it, run it once by hand, check the object is in the bucket, then restore it (decrypt with `age -d -i week-backup.key`, then the restore drill below). The workflow was checked with stubbed tools only; the `fly mpg proxy` output format (the script reads the local port from it) and the first real run are unverified.

## Recommendation

**An extra backup is needed.** Fly's automatic backups and PITR cover the common case (a bad write found within days), and nothing has to be built for that. They do not cover the two cases that lose everything: deleting the cluster or its organisation, and a regional or account-level failure. Fly does not document the Developer plan's retention, backup location or survival after deletion, and the database now holds other people's tasks, so relying on guesses is not enough.

The extra backup can be small: a scheduled `pg_dump` (for example a weekly GitHub Actions job, or a cron on a machine you own) written to storage outside Fly, encrypted, keeping the last few copies, with a documented restore test. Open a follow-up ticket for it. Until it exists, take a manual dump (above) before any risky change such as a migration that drops data.

Revisit this once the "Verify" commands have been run: if Fly confirms backups outlive the cluster and are stored outside `ams`, the scheduled dump can drop to a lower priority, but a copy outside the provider is still the only protection against an account problem.

## Restore drill

Proves that a dump can be restored. Done on 2026-12-04 with **synthetic data** (3 testers, 500 tasks, 4 tokens, all fake) on a throwaway `postgres:16` in Docker, never against production. Use the same steps to drill again with a real dump: restore it only on your own machine and delete the files afterwards.

The dump is `pg_dump -Fc` (custom format) encrypted with `openssl enc -aes-256-cbc -pbkdf2`. The scheduled job (above) uses `age` instead of `openssl`; the drill below uses `openssl` only to keep it self-contained, and the dump format (`-Fc`) is the same. The key lives in a file with mode 600 and is passed with `-pass file:`, never on the command line, never printed.

### Commands

```sh
# 1. Throwaway source and target (ports chosen not to clash with `docker compose up postgres` on 5432).
docker run -d --rm --name week-drill-src     -e POSTGRES_USER=week -e POSTGRES_PASSWORD=week -e POSTGRES_DB=week -p 55432:5432 postgres:16
docker run -d --rm --name week-drill-restore -e POSTGRES_USER=week -e POSTGRES_PASSWORD=week -e POSTGRES_DB=week -p 55433:5432 postgres:16

# 2. Source: migrate, then load fake rows (skip this step when you have a real dump).
DATABASE_URL=postgres://week:week@localhost:55432/week ALLOWED_EMAIL=drill@example.com pnpm --filter @week/api db:migrate

# 3. Dump and encrypt, in a directory only you can read.
mkdir -m 700 drill && openssl rand -base64 32 > drill/key && chmod 600 drill/key
docker exec week-drill-src pg_dump -U week --no-owner --no-acl -Fc week \
  | openssl enc -aes-256-cbc -pbkdf2 -salt -pass file:drill/key -out drill/week.dump.enc

# 4. Decrypt to a file first, so a wrong key or a damaged file stops here and nothing is half-loaded.
openssl enc -d -aes-256-cbc -pbkdf2 -pass file:drill/key -in drill/week.dump.enc -out drill/week.dump

# 5. Restore into the empty target. --single-transaction and --exit-on-error make it all or nothing.
docker exec -i week-drill-restore pg_restore -U week -d week --no-owner --no-acl --exit-on-error --single-transaction < drill/week.dump

# 6. Check the data (read-only, prints counts not rows), then the migrations check.
docker exec -i week-drill-restore psql -U week -d week -v ON_ERROR_STOP=1 -f - < scripts/verify-restore.sql
DATABASE_URL=postgres://week:week@localhost:55433/week ALLOWED_EMAIL=drill@example.com pnpm --filter @week/api db:migrate

# 7. Clean up. A real dump holds personal data.
docker rm -f week-drill-src week-drill-restore
rm -r drill
```

`scripts/verify-restore.sql` prints row counts per table, the newest task `updated_at` and `planned_date`, owner checks (all must be 0) and the number of applied migrations. With a real dump, compare the counts with the live cluster (`fly mpg connect`); they differ only by what was written after the dump. With a plain local Postgres instead of Docker, use `psql "<url>" -f scripts/verify-restore.sql` and `pg_restore -d "<url>"`.

### Result (2026-12-04)

| Step | Time |
| --- | --- |
| Dump and encrypt (500 tasks, 29 KB file) | 0.12 s |
| Decrypt and restore | 0.11 s |
| `db:migrate` on the restored database (nothing to apply) | 1.1 s |
| Starting the two containers (image already pulled) | about 6 s |

The restored database matched the source: same row counts (4 users, 500 tasks, 4 tokens), same newest `updated_at` and `planned_date`, no task or token without an owner, 6 migrations recorded, and `db:migrate` finished without changes. This is a tiny database, so the times only show the shape; time a drill with a real dump before relying on them.

### Failure paths (each one tried)

| Case | What happens | What to do |
| --- | --- | --- |
| **Wrong decryption key** | `openssl` prints `bad decrypt` and exits 1. About 1 wrong key in 256 passes the padding check and writes garbage instead; `pg_restore` then says `input file does not appear to be a valid archive`. | Treat either message as a wrong key. Find the right one; a dump cannot be recovered without it, so store the key apart from the dump. |
| **Partial or truncated dump** | A cut encrypted file fails at decryption (`wrong final block length`). A cut decrypted file fails in `pg_restore` with `could not read from input file: end of file`. With `--single-transaction` the target stays empty. Without it, tables exist but rows are missing (`tasks` had 0 rows). `pg_restore --list` still succeeds on a cut file, so it does not prove a dump is complete. | Always restore with `--single-transaction --exit-on-error`. On failure, drop and recreate the target database and use another dump. A dump job must check that `pg_dump` exited 0 before keeping the file. |
| **Dump older than the code** (a migration is missing from the dump) | Simulated by dropping `users.timezone` and its migration row. `db:migrate` applied the migration and the column came back with its default. | Nothing: run `db:migrate` (the release command does it on deploy). |
| **Dump newer than the code** (the dump has a migration the checked-out code does not know) | Simulated with a later migration row and an extra column. `db:migrate` exited 0 and did **nothing**, with no warning. | Compare `migrations_applied` from `verify-restore.sql` with `ls apps/api/drizzle/*.sql \| wc -l`. If the dump has more, use the code version that matches the dump (or newer) before starting the API. |

### Gotchas

- `pg_dump` must be at least as new as the server (Fly decides the version); an older client refuses. Running it inside the `postgres:16` container avoids installing a local client.
- Use `--no-owner --no-acl`: Fly's role names do not exist locally and would make the restore fail.
- The dump includes the `drizzle` schema (migration history), so restore into an empty database. Restoring over a migrated one fails with "already exists".
- A restored real dump has user emails and access-token hashes. Do not point a running API with production `SESSION_SECRET` or Google credentials at it.
- Never print the key: no `cat`, no `echo`, no `-pass pass:...`.
