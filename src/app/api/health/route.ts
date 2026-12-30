import { SUPABASE_ANON_KEY, SUPABASE_URL } from '@/lib/env'
import { checkHealth } from '@/lib/health'

// Uptime probe (#374): 200 when the database answers, 503 when it does not.
// src/middleware.ts excludes this path, so no session check runs; the edge HTML
// cache (src/lib/html-cache.ts) only caches page paths, so it never serves this.
export const dynamic = 'force-dynamic'

function probe(method: string): Promise<Response> {
  return checkHealth(
    { NEXT_PUBLIC_SUPABASE_URL: SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY: SUPABASE_ANON_KEY },
    { release: process.env.NEXT_PUBLIC_SW_VERSION || null, method },
  )
}

export function GET(): Promise<Response> {
  return probe('GET')
}

export function HEAD(): Promise<Response> {
  return probe('HEAD')
}
