#!/usr/bin/env bash
# Reports the outcome of the backup run to the heartbeat monitor (#372, #374), so the owner is
# mailed when a run fails AND when no run reports at all (a dead-man's switch: set the check to
# a 1 day period and 2 hours grace, which makes a missing run an alert after 26 h).
#
# Usage: heartbeat.sh <success|failure|cancelled>   (the workflow passes ${{ job.status }})
#   BACKUP_HEARTBEAT_URL   check URL of the monitor (Healthchecks.io style: POST <url> = ok,
#                          POST <url>/fail = failed). The URL is the credential: never printed.
#
# Never fails the job: the backup itself is what matters, and a monitor that is down raises its
# own alert when the next ping is missing. A missing URL is a visible warning, not silence.
set -uo pipefail

status="${1:-failure}"
url="${BACKUP_HEARTBEAT_URL:-}"

if [ -z "$url" ]; then
  echo "::warning::heartbeat: BACKUP_HEARTBEAT_URL is not set, so nobody is alerted when this backup fails or stops running"
  exit 0
fi
case "$url" in
  https://*) ;;
  *) echo "::warning::heartbeat: BACKUP_HEARTBEAT_URL is not an https URL, nothing sent"; exit 0 ;;
esac

if [ "$status" != "success" ]; then
  url="${url%/}/fail"
fi

# No body, no error text: nothing in a ping can hold personal data. -sS keeps curl quiet but still
# prints a failure reason; curl's messages name the host at most, and the runner masks the secret.
if curl --silent --show-error --fail --max-time 20 --retry 3 --retry-delay 2 -X POST "$url" > /dev/null; then
  echo "heartbeat: reported '${status}'"
else
  echo "::warning::heartbeat: the monitor did not accept the '${status}' ping"
fi
exit 0
