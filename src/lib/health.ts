// GET /api/health (#374): one cheap PostgREST read with the anon key, so an uptime
// monitor learns whether the app can reach its database. No `server-only` import and
// nothing Next-specific, so it is unit-testable like the cron jobs it shares helpers with.

import { restBase, restHeaders, type CronEnv } from './worker-cron'

/** A hung database must answer 503 well before a monitor's own timeout. */
export const HEALTH_DB_TIMEOUT_MS = 3000

export type HealthBody = {
  status: 'ok' | 'unavailable'
  db: 'ok' | 'unreachable'
  release: string | null
}

type HealthEnv = Pick<CronEnv, 'NEXT_PUBLIC_SUPABASE_URL' | 'NEXT_PUBLIC_SUPABASE_ANON_KEY'>
type Fetch = (input: string, init?: RequestInit) => Promise<Response>

/**
 * The same read as the keep-alive cron (keepDatabaseAwake): RLS gives the anon role an
 * empty array, so the 2xx is the signal, not the payload. A non-2xx answer, a network
 * error or the timeout all mean the database is unreachable. The body never carries the
 * error, the status Supabase gave, or any key; the log line keeps the detail.
 */
export async function checkHealth(
  env: HealthEnv,
  options: { fetchFn?: Fetch; timeoutMs?: number; release?: string | null; method?: string } = {},
): Promise<Response> {
  const { fetchFn = fetch, timeoutMs = HEALTH_DB_TIMEOUT_MS, release = null, method = 'GET' } = options

  let dbOk = false
  try {
    const res = await fetchFn(`${restBase(env)}/rest/v1/recipes?select=id&limit=1`, {
      headers: restHeaders(env.NEXT_PUBLIC_SUPABASE_ANON_KEY),
      signal: AbortSignal.timeout(timeoutMs),
    })
    dbOk = res.ok
    if (!dbOk) console.error(`health: Supabase responded ${res.status}`)
  } catch (e) {
    const name = e instanceof Error ? e.name : 'Error'
    console.error(`health: Supabase unreachable (${name === 'TimeoutError' ? `timeout after ${timeoutMs} ms` : name})`, e)
  }

  const body: HealthBody = {
    status: dbOk ? 'ok' : 'unavailable',
    db: dbOk ? 'ok' : 'unreachable',
    release,
  }
  return new Response(method === 'HEAD' ? null : JSON.stringify(body), {
    status: dbOk ? 200 : 503,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  })
}
