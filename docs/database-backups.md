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

## Recommendation

**An extra backup is needed.** Fly's automatic backups and PITR cover the common case (a bad write found within days), and nothing has to be built for that. They do not cover the two cases that lose everything: deleting the cluster or its organisation, and a regional or account-level failure. Fly does not document the Developer plan's retention, backup location or survival after deletion, and the database now holds other people's tasks, so relying on guesses is not enough.

The extra backup can be small: a scheduled `pg_dump` (for example a weekly GitHub Actions job, or a cron on a machine you own) written to storage outside Fly, encrypted, keeping the last few copies, with a documented restore test. Open a follow-up ticket for it. Until it exists, take a manual dump (above) before any risky change such as a migration that drops data.

Revisit this once the "Verify" commands have been run: if Fly confirms backups outlive the cluster and are stored outside `ams`, the scheduled dump can drop to a lower priority, but a copy outside the provider is still the only protection against an account problem.
