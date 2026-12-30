#!/usr/bin/env bash
# Daily database backup (#372): dumps the `public` and `auth` schemas with pg_dump, counts
# the rows of every table, and uploads dump + manifest to the private R2 bucket
# `zapiszprzepis-backups`. Run by .github/workflows/backup.yml (template: scripts/backup/backup.workflow.yml); restore steps: docs/restore.md.
#
# Fails (exit 1) on the first problem, naming the missing secret but never printing a value.
# The dump holds personal data and password hashes: it only goes to R2, never to a workflow
# artifact, the log, or the repository.
#
# Needs: pg_dump and psql (version >= the server's), aws CLI.
#   BACKUP_DATABASE_URL   Supabase *session pooler* connection string (the direct host is
#                         IPv6-only and GitHub runners have no IPv6)
#   R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY   R2 API token, write access to the bucket
#   R2_BACKUP_BUCKET      optional, default zapiszprzepis-backups
set -euo pipefail

missing=()
for name in BACKUP_DATABASE_URL R2_ACCOUNT_ID R2_ACCESS_KEY_ID R2_SECRET_ACCESS_KEY; do
  [ -n "${!name:-}" ] || missing+=("$name")
done
if [ "${#missing[@]}" -gt 0 ]; then
  echo "backup: FAILED - missing secret(s): ${missing[*]}" >&2
  exit 1
fi

bucket="${R2_BACKUP_BUCKET:-zapiszprzepis-backups}"
taken_at="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
day="${taken_at%%T*}"
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
prefix="db/${day}"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

export AWS_ACCESS_KEY_ID="$R2_ACCESS_KEY_ID"
export AWS_SECRET_ACCESS_KEY="$R2_SECRET_ACCESS_KEY"
export AWS_DEFAULT_REGION=auto
# Newer AWS CLI versions add checksums R2 has rejected; only send them when the API requires one.
export AWS_REQUEST_CHECKSUM_CALCULATION=when_required
export AWS_RESPONSE_CHECKSUM_VALIDATION=when_required
export AWS_ENDPOINT_URL="https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com"

dump="$work/zapiszprzepis-${stamp}.dump"
echo "backup: dumping schemas public and auth with $(pg_dump --version)"
pg_dump "$BACKUP_DATABASE_URL" --format=custom --schema=public --schema=auth \
  --no-owner --no-privileges --file="$dump"

# Exact counts, taken right after the dump (a count is not part of the dump's snapshot). The
# repository is public, so per-table row counts (accounts, sessions...) go only to the manifest in
# R2, never to the log.
tables="$(psql "$BACKUP_DATABASE_URL" --no-psqlrc --tuples-only --no-align --command \
  "select schemaname || '.' || tablename from pg_tables where schemaname in ('public','auth') order by 1")"
[ -n "$tables" ] || { echo "backup: FAILED - no tables found in public or auth" >&2; exit 1; }

counts="$work/counts.tsv"
: > "$counts"
while IFS= read -r table; do
  schema="${table%%.*}"; name="${table#*.}"
  n="$(psql "$BACKUP_DATABASE_URL" --no-psqlrc --tuples-only --no-align --command \
    "select count(*) from \"${schema}\".\"${name}\"")"
  printf '%s\t%s\n' "$table" "$n" >> "$counts"
done <<< "$tables"
echo "backup: counted $(wc -l < "$counts" | tr -d ' ') tables"

# An empty recipes table is far likelier a wrong database than an empty app.
recipes="$(awk -F'\t' '$1 == "public.recipes" {print $2}' "$counts")"
if [ -z "$recipes" ] || [ "$recipes" -lt 1 ]; then
  echo "backup: FAILED - public.recipes has no rows, refusing to publish this backup" >&2
  exit 1
fi

size="$(wc -c < "$dump" | tr -d ' ')"
sha="$(sha256sum "$dump" | cut -d' ' -f1)"
dump_key="${prefix}/$(basename "$dump")"
manifest="$work/manifest.json"
awk -F'\t' -v taken="$taken_at" -v key="$dump_key" -v size="$size" -v sha="$sha" '
  BEGIN { printf "{\"takenAt\":\"%s\",\"dump\":\"%s\",\"bytes\":%s,\"sha256\":\"%s\",\"rows\":{", taken, key, size, sha }
  { printf "%s\"%s\":%s", (NR > 1 ? "," : ""), $1, $2 }
  END { print "}}" }' "$counts" > "$manifest"

aws s3 cp "$dump" "s3://${bucket}/${dump_key}" --no-progress
remote="$(aws s3api head-object --bucket "$bucket" --key "$dump_key" --query ContentLength --output text)"
if [ "$remote" != "$size" ]; then
  echo "backup: FAILED - uploaded ${remote} bytes, expected ${size}" >&2
  exit 1
fi
# The manifest goes up last: `db/latest.json` only ever points at a complete, verified dump.
aws s3 cp "$manifest" "s3://${bucket}/${prefix}/manifest-${stamp}.json" --no-progress
aws s3 cp "$manifest" "s3://${bucket}/db/latest.json" --no-progress

echo "backup: OK ${dump_key} (${size} bytes, sha256 ${sha})"
