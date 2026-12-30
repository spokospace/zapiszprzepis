import { test, expect } from '@playwright/test'

/**
 * Guest requests to the uptime probe through the running app's routing (#374).
 *
 * `src/middleware.test.ts` checks the matcher regex; this checks that Next actually
 * lets a request with no session reach the route instead of redirecting it to /login.
 * The status depends on whether the server reaches its database, so both 200 and 503
 * pass; a redirect, a 404 or any other status fails. Writes nothing.
 *
 * Run: `pnpm exec playwright test --project=health` (needs a running server, see
 * playwright.config.ts).
 */

for (const method of ['GET', 'HEAD'] as const) {
  test(`${method} /api/health answers a guest without a redirect`, async ({ request }) => {
    const res = await request.fetch('/api/health', { method, maxRedirects: 0 })

    expect(res.headers()['location'], 'must not redirect (e.g. to /login)').toBeUndefined()
    expect([200, 503]).toContain(res.status())
    expect(res.headers()['cache-control']).toBe('no-store')
    if (method === 'GET') {
      const body = await res.json()
      expect(body.status).toBe(res.status() === 200 ? 'ok' : 'unavailable')
    }
  })
}
