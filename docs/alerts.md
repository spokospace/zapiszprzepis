# Alerts for the scheduled jobs (#374)

The Worker's cron jobs report every run to a heartbeat monitor (Healthchecks.io has a free
plan that is enough; any service with the same `<url>` / `<url>/fail` convention works).
The monitor emails the owner when a run reports a failure and when a run does not report at
all, which covers a job or a Worker that never started. Code: `src/lib/heartbeat.ts`,
called from `src/lib/worker-cron.ts`.

Without the secrets below nothing is sent and the jobs behave as before.

| Job | Cron (UTC) | Secret | Reports a failure when |
|---|---|---|---|
| keep-alive | `0 4 * * *` | `HEARTBEAT_URL_KEEP_ALIVE` | Supabase answers with an error or does not answer |
| backup to R2 | `30 3 * * *` | `HEARTBEAT_URL_BACKUP` | a table read fails, the R2 write fails, or the run was skipped (missing service key or `BACKUPS` binding) |

## Setup (owner)

1. In the monitor, create one check per job. Period 1 day, grace 1–2 hours.
2. Copy each check's ping URL and set it as a Worker secret:

   ```bash
   pnpm exec wrangler secret put HEARTBEAT_URL_KEEP_ALIVE
   pnpm exec wrangler secret put HEARTBEAT_URL_BACKUP
   ```

   Do this only while no build is running. Each `secret put` deploys a new Worker version
   (2026-10-22: a secret write did this and production served HTML pointing at missing
   `/_next/static` files, with no CSS and a `ChunkLoadError`), so after the last `secret put`:

3. In Cloudflare → Workers & Pages → zapiszprzepis-app → **Builds**, **Retry** the last
   `master` build (it uploads code and static files together; secrets stay), then run
   `pnpm smoke:prod`. Exit 1 means production is broken: Retry again and re-run it. See
   `CLAUDE.md`, "Po każdym deployu i każdej zmianie sekretu".
4. Check the next 03:30 and 04:00 UTC runs show up in the monitor.

## What a ping contains

A POST with no body to the check URL. No error text, no row counts, no personal data. The
URL is the credential: it is never logged (the log line names the job, not the URL), and a
URL that is not `https` is refused. A monitor that is down is logged and ignored; it never
fails the job it reports.

## The database backup (GitHub Action, #372)

The daily `pg_dump` backup runs in GitHub Actions (`.github/workflows/backup.yml`, template
`scripts/backup/backup.workflow.yml`, 02:17 UTC), not in the Worker. It has two alarms:

1. **Heartbeat.** The last step, `scripts/backup/heartbeat.sh`, pings the monitor after every
   run, success or failure (`<url>/fail`). Create a third check with period 1 day and grace
   2 hours: a missing ping then raises the alert 26 hours after the last good run, which also
   covers a workflow that never started. Set the check URL as the GitHub repository secret
   `BACKUP_HEARTBEAT_URL` (not the Worker secrets above; this is a separate check from
   `HEARTBEAT_URL_BACKUP`). Without it the run shows a warning annotation and nobody is alerted.
2. **Freshness.** At 09:17 UTC the `freshness` job (`scripts/backup/check-fresh.sh`) reads
   `db/latest.json` in the backup bucket and fails when the newest verified backup is more than
   26 hours old or unreadable. GitHub mails the owner about the failed run. It also proves the
   bucket really holds a backup, which the heartbeat cannot.

A missing backup secret fails the run (and so reports `/fail`), it never looks like success.
Pings carry no body; the check URL is a secret and is never printed.

## Not covered yet

The five-minute watchdog cron, server and browser error reports, and the privacy-policy
entry for an error reporter come in later slices of #374.
