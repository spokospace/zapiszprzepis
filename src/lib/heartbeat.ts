// Cron heartbeats (#374): a Worker cron reports each run to a heartbeat monitor
// (Healthchecks.io style). The monitor mails the owner when a run reports a failure
// (`<url>/fail`) and when no run reports at all (a dead-man's switch), which is the case
// a log line can never cover: the job did not start, or the Worker did not start.
//
// The ping URL is the credential, so it lives in a Worker secret and is never logged.
// No ping carries a body: no error text, no row counts, nothing that could hold personal data.
// No `server-only` import and nothing Next-specific, like the cron jobs that call it.

/** A hung monitor must not keep a cron invocation open. */
export const HEARTBEAT_TIMEOUT_MS = 5000

type Fetch = (input: string, init?: RequestInit) => Promise<Response>

/**
 * Reports one run: `ok` pings the URL, `fail` pings `<url>/fail`. Does nothing when the
 * URL is absent (the secret is not set yet) or is not an https URL. Never throws: an
 * unreachable monitor must not turn a good backup into a failed one. The log line names
 * the job and the outcome, never the URL.
 */
export async function pingHeartbeat(
  job: string,
  url: string | undefined,
  outcome: 'ok' | 'fail',
  fetchFn: Fetch = fetch,
): Promise<void> {
  if (!url) return
  let target: URL
  try {
    target = new URL(url)
  } catch {
    console.error(`heartbeat: ${job} URL is not a valid URL`)
    return
  }
  if (target.protocol !== 'https:') {
    console.error(`heartbeat: ${job} URL is not https`)
    return
  }
  if (outcome === 'fail') target.pathname = `${target.pathname.replace(/\/$/, '')}/fail`

  try {
    const res = await fetchFn(target.toString(), { method: 'POST', signal: AbortSignal.timeout(HEARTBEAT_TIMEOUT_MS) })
    if (!res.ok) console.error(`heartbeat: ${job} ping responded ${res.status}`)
  } catch (e) {
    console.error(`heartbeat: ${job} ping failed (${e instanceof Error ? e.name : 'Error'})`)
  }
}
