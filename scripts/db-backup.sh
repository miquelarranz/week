#!/usr/bin/env bash
# Encrypted off-Fly database dump. Run by .github/workflows/db-backup.yml (see docs/database-backups.md).
# pg_dump through `flyctl mpg proxy` -> age (public key only) -> private S3-compatible bucket -> keep the last N.
# Only the encrypted file is ever uploaded. Secrets come from the environment and are never printed.
set -euo pipefail

RECIPIENTS_FILE="${BACKUP_AGE_RECIPIENTS_FILE:-$(dirname "$0")/backup-age-recipients.txt}"
KEEP="${BACKUP_KEEP:-14}"
PREFIX="${BACKUP_PREFIX:-week/}"

# Secrets pasted into GitHub often carry a stray space or newline: trim the database credentials.
trim() { local v="${!1:-}"; v="${v#"${v%%[![:space:]]*}"}"; printf -v "$1" '%s' "${v%"${v##*[![:space:]]}"}"; }
for name in BACKUP_DB_USER BACKUP_DB_PASSWORD BACKUP_DB_NAME; do trim "$name"; done

required=(FLY_API_TOKEN FLY_MPG_CLUSTER_ID BACKUP_DB_USER BACKUP_DB_PASSWORD BACKUP_DB_NAME
  BACKUP_S3_ENDPOINT BACKUP_S3_BUCKET AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY)

# Missing configuration is not a failure: skip cleanly and say what is missing (names only).
missing=()
for name in "${required[@]}"; do
  [ -n "${!name:-}" ] || missing+=("$name")
done
if ! grep -qE '^age1[a-z0-9]+' "$RECIPIENTS_FILE" 2>/dev/null; then
  missing+=("age public key in $(basename "$RECIPIENTS_FILE")")
fi
if [ "${#missing[@]}" -gt 0 ]; then
  echo "::notice::Database backup skipped, not configured: ${missing[*]}"
  exit 0
fi

case "$KEEP" in '' | *[!0-9]* | 0) echo "BACKUP_KEEP must be a whole number of 1 or more" >&2; exit 1 ;; esac

work="$(mktemp -d)"
chmod 700 "$work"
proxy_pid=""
cleanup() {
  [ -z "$proxy_pid" ] || kill "$proxy_pid" 2>/dev/null || true
  rm -rf "$work"
}
trap cleanup EXIT

# 1. Tunnel to the cluster; read the local port it prints.
flyctl mpg proxy "$FLY_MPG_CLUSTER_ID" >"$work/proxy.log" 2>&1 &
proxy_pid=$!
port=""
for _ in $(seq 1 60); do
  port="$(grep -oE '(127\.0\.0\.1|localhost|\[::1\]):[0-9]{4,5}' "$work/proxy.log" | head -n1 | grep -oE '[0-9]+$' || true)"
  [ -z "$port" ] || break
  kill -0 "$proxy_pid" 2>/dev/null || { echo "Fly proxy exited before it was ready. Its output:" >&2; cat "$work/proxy.log" >&2; exit 1; }
  sleep 0.5
done
[ -n "$port" ] || { echo "Fly proxy did not report a local port in time. Its output:" >&2; cat "$work/proxy.log" >&2; exit 1; }

# 2. Dump. Any failure stops the script here (set -e), so a partial dump is never kept.
PGPASSWORD="$BACKUP_DB_PASSWORD" pg_dump --no-owner --no-acl -Fc \
  -h 127.0.0.1 -p "$port" -U "$BACKUP_DB_USER" -d "$BACKUP_DB_NAME" -f "$work/dump"
[ -s "$work/dump" ] || { echo "pg_dump produced an empty file" >&2; exit 1; }

# 3. Encrypt with the public key, drop the plaintext, and check the result really is age output.
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
name="week-$stamp.dump.age"
age -R "$RECIPIENTS_FILE" -o "$work/$name" "$work/dump"
rm -f "$work/dump"
[ "$(head -c 21 "$work/$name")" = "age-encryption.org/v1" ] || { echo "Encrypted file is not age output, not uploading" >&2; exit 1; }

# 4. Upload only the encrypted file.
export AWS_DEFAULT_REGION="${AWS_DEFAULT_REGION:-auto}"
aws s3 cp "$work/$name" "s3://$BACKUP_S3_BUCKET/$PREFIX$name" --endpoint-url "$BACKUP_S3_ENDPOINT" --only-show-errors
echo "Uploaded $name"

# 5. Keep the last N (names sort by time). Runs only after a successful upload.
aws s3api list-objects-v2 --bucket "$BACKUP_S3_BUCKET" --prefix "${PREFIX}week-" \
  --endpoint-url "$BACKUP_S3_ENDPOINT" --query 'Contents[].Key' --output text | tr '\t' '\n' \
  | grep -E '\.dump\.age$' | sort > "$work/keys" || true
total="$(wc -l < "$work/keys" | tr -d ' ')"
if [ "$total" -gt "$KEEP" ]; then
  head -n "$((total - KEEP))" "$work/keys" | while read -r key; do
    aws s3 rm "s3://$BACKUP_S3_BUCKET/$key" --endpoint-url "$BACKUP_S3_ENDPOINT" --only-show-errors
    echo "Deleted old backup $key"
  done
fi
