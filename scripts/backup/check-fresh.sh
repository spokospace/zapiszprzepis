#!/usr/bin/env bash
# Freshness check for the backup (#372): reads `db/latest.json` from the backup bucket and fails
# when the newest verified backup is older than 26 hours (a daily job plus two hours of slack), or
# when it cannot be read at all. This is the second alarm next to the heartbeat monitor: it fails
# the workflow run, so GitHub mails the owner, and it proves the bucket really holds a backup.
#
# Needs: aws CLI, jq. Same R2 secrets as pg-backup.sh.
#   R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY
#   R2_BACKUP_BUCKET        optional, default zapiszprzepis-backups
#   BACKUP_MAX_AGE_HOURS    optional, default 26
set -euo pipefail

missing=()
for name in R2_ACCOUNT_ID R2_ACCESS_KEY_ID R2_SECRET_ACCESS_KEY; do
  [ -n "${!name:-}" ] || missing+=("$name")
done
if [ "${#missing[@]}" -gt 0 ]; then
  echo "backup freshness: FAILED - missing secret(s): ${missing[*]}" >&2
  exit 1
fi

bucket="${R2_BACKUP_BUCKET:-zapiszprzepis-backups}"
max_hours="${BACKUP_MAX_AGE_HOURS:-26}"

export AWS_ACCESS_KEY_ID="$R2_ACCESS_KEY_ID"
export AWS_SECRET_ACCESS_KEY="$R2_SECRET_ACCESS_KEY"
export AWS_DEFAULT_REGION=auto
export AWS_REQUEST_CHECKSUM_CALCULATION=when_required
export AWS_RESPONSE_CHECKSUM_VALIDATION=when_required
export AWS_ENDPOINT_URL="https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com"

if ! manifest="$(aws s3 cp "s3://${bucket}/db/latest.json" - 2>/dev/null)"; then
  echo "backup freshness: FAILED - cannot read db/latest.json from ${bucket}" >&2
  exit 1
fi

taken_at="$(printf '%s' "$manifest" | jq -r '.takenAt // empty' 2>/dev/null || true)"
if [ -z "$taken_at" ] || ! taken_epoch="$(date -u -d "$taken_at" +%s 2>/dev/null)"; then
  echo "backup freshness: FAILED - db/latest.json has no readable takenAt" >&2
  exit 1
fi

age=$(( $(date -u +%s) - taken_epoch ))
limit=$(( max_hours * 3600 ))
# Whole hours only: the manifest holds row counts, so nothing else from it is printed.
if [ "$age" -gt "$limit" ]; then
  echo "backup freshness: FAILED - newest backup (${taken_at}) is $(( age / 3600 )) h old, limit ${max_hours} h" >&2
  exit 1
fi
echo "backup freshness: OK, newest backup ${taken_at} is $(( age / 3600 )) h old (limit ${max_hours} h)"
