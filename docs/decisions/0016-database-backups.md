# 0016: Database backups

Status: accepted

week keeps encrypted off-Fly backups in addition to Fly's own. A daily GitHub Actions workflow (`.github/workflows/db-backup.yml`) dumps the database with `pg_dump`, encrypts it with age (the public key is in `scripts/backup-age-recipients.txt`, the private key is held offline by the owner) and uploads it to a private Cloudflare R2 bucket, deleting copies older than 30 days.

Considered: relying on Fly's backups alone (a single provider and account holds both the data and its backups).

Consequence: a lost age private key makes backups unreadable. See [backups](../database-backups.md).
