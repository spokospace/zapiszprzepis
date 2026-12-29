import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { backupToR2, failoverStalePendingShares, keepDatabaseAwake, type CronEnv, type R2Bucket } from '@/lib/worker-cron'

const SUPABASE_URL = 'https://project.supabase.co'

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

function bucketSpy(): { bucket: R2Bucket; put: ReturnType<typeof vi.fn> } {
  const put = vi.fn().mockResolvedValue(undefined)
  return { bucket: { put } as unknown as R2Bucket, put }
}

function env(overrides: Partial<CronEnv> = {}): CronEnv {
  return {
    NEXT_PUBLIC_SUPABASE_URL: SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: 'anon-key',
    ...overrides,
  }
}

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('keepDatabaseAwake', () => {
  it('queries a table rather than the auth health endpoint', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse([]))
    vi.stubGlobal('fetch', fetchMock)

    await keepDatabaseAwake(env())

    // /auth/v1/health answers without touching Postgres, so it would not count
    // as activity and the project would pause anyway. That is the whole point.
    const url = String(fetchMock.mock.calls[0][0])
    expect(url).toContain('/rest/v1/recipes')
    expect(url).not.toContain('/auth/v1/health')
  })

  it('does not throw when Supabase is unreachable', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('', { status: 503 })))
    await expect(keepDatabaseAwake(env())).resolves.toBeUndefined()
  })
})

describe('cron heartbeats (#374)', () => {
  const PING = 'https://hc-ping.com/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'

  /** Routes Supabase calls to `supabase`, everything else (the monitor) to `monitor`. */
  function route(supabase: () => Response | Promise<Response>) {
    const monitor = vi.fn().mockResolvedValue(new Response('OK'))
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((url: string, init?: RequestInit) =>
        url.startsWith(SUPABASE_URL) ? supabase() : monitor(url, init),
      ),
    )
    return monitor
  }

  it('keep-alive pings the monitor on success and /fail when the database does not answer', async () => {
    const good = route(() => jsonResponse([]))
    await keepDatabaseAwake(env({ HEARTBEAT_URL_KEEP_ALIVE: PING }))
    expect(good.mock.calls.map((c) => c[0])).toEqual([PING])

    const bad = route(() => new Response('', { status: 503 }))
    await keepDatabaseAwake(env({ HEARTBEAT_URL_KEEP_ALIVE: PING }))
    expect(bad.mock.calls.map((c) => c[0])).toEqual([`${PING}/fail`])

    const down = route(() => Promise.reject(new TypeError('network')))
    await expect(keepDatabaseAwake(env({ HEARTBEAT_URL_KEEP_ALIVE: PING }))).resolves.toBeUndefined()
    expect(down.mock.calls.map((c) => c[0])).toEqual([`${PING}/fail`])
  })

  it('backup pings ok after the object is written, /fail when it fails or is skipped', async () => {
    const { bucket, put } = bucketSpy()
    const good = route(() => jsonResponse([]))
    await backupToR2(env({ SUPABASE_SERVICE_ROLE_KEY: 'service-key', BACKUPS: bucket, HEARTBEAT_URL_BACKUP: PING }))
    expect(put).toHaveBeenCalledTimes(1)
    expect(good.mock.calls.map((c) => c[0])).toEqual([PING])

    const bad = route(() => new Response('', { status: 500 }))
    await backupToR2(env({ SUPABASE_SERVICE_ROLE_KEY: 'service-key', BACKUPS: bucket, HEARTBEAT_URL_BACKUP: PING }))
    expect(bad.mock.calls.map((c) => c[0])).toEqual([`${PING}/fail`])

    const skipped = route(() => jsonResponse([]))
    await backupToR2(env({ BACKUPS: bucket, HEARTBEAT_URL_BACKUP: PING }))
    expect(skipped.mock.calls.map((c) => c[0])).toEqual([`${PING}/fail`])
  })

  it('does not ping when no URL is configured', async () => {
    const monitor = route(() => jsonResponse([]))
    await keepDatabaseAwake(env())
    expect(monitor).not.toHaveBeenCalled()
  })
})

describe('backupToR2', () => {
  it('writes both tables under a dated key', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((url: string) =>
        Promise.resolve(
          jsonResponse(url.includes('recipe_shares') ? [{ id: 9 }] : [{ id: 1 }, { id: 2 }]),
        ),
      ),
    )
    const { bucket, put } = bucketSpy()
    // A date deliberately unlike today's, so the assertion cannot pass by
    // coincidence on the day it happens to be run.
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2031-02-07T03:30:00Z'))

    await backupToR2(env({ SUPABASE_SERVICE_ROLE_KEY: 'service-key', BACKUPS: bucket }))

    const [key, body] = put.mock.calls[0]
    expect(key).toBe('recipes/2031-02-07.json')
    const parsed = JSON.parse(body as string)
    expect(parsed.tables.recipes).toHaveLength(2)
    expect(parsed.tables.recipe_shares).toHaveLength(1)
  })

  it('reads with the service role, not the anon key', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse([]))
    vi.stubGlobal('fetch', fetchMock)
    const { bucket } = bucketSpy()

    await backupToR2(env({ SUPABASE_SERVICE_ROLE_KEY: 'service-key', BACKUPS: bucket }))

    // With the anon key RLS returns an empty array — a backup that looks like it
    // worked and restores nothing.
    const headers = fetchMock.mock.calls[0][1].headers as Record<string, string>
    expect(headers.apikey).toBe('service-key')
  })

  it('pages until a short page, so a full first page is not the whole backup', async () => {
    const firstPage = Array.from({ length: 1000 }, (_, i) => ({ id: i }))
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(firstPage))
      .mockResolvedValueOnce(jsonResponse([{ id: 1000 }]))
      .mockResolvedValue(jsonResponse([]))
    vi.stubGlobal('fetch', fetchMock)
    const { bucket, put } = bucketSpy()

    await backupToR2(env({ SUPABASE_SERVICE_ROLE_KEY: 'service-key', BACKUPS: bucket }))

    expect(String(fetchMock.mock.calls[1][0])).toContain('offset=1000')
    expect(JSON.parse(put.mock.calls[0][1] as string).tables.recipes).toHaveLength(1001)
  })

  it('skips without writing when the secret or the binding is missing', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const { bucket, put } = bucketSpy()

    await backupToR2(env({ BACKUPS: bucket }))
    await backupToR2(env({ SUPABASE_SERVICE_ROLE_KEY: 'service-key' }))

    expect(fetchMock).not.toHaveBeenCalled()
    expect(put).not.toHaveBeenCalled()
  })

  it('swallows a Supabase failure instead of writing a truncated backup', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('', { status: 500 })))
    const { bucket, put } = bucketSpy()

    await expect(
      backupToR2(env({ SUPABASE_SERVICE_ROLE_KEY: 'service-key', BACKUPS: bucket })),
    ).resolves.toBeUndefined()
    expect(put).not.toHaveBeenCalled()
  })
})

describe('failoverStalePendingShares (#580 phase 3)', () => {
  function failoverEnv(overrides: Partial<CronEnv> = {}): CronEnv {
    return env({ SUPABASE_SERVICE_ROLE_KEY: 'service-key', INNGEST_EVENT_KEY_2: 'evt-key-2', ...overrides })
  }

  it('skips when the secondary event key or the service role is missing', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    await expect(failoverStalePendingShares(env({ SUPABASE_SERVICE_ROLE_KEY: 'service-key' }))).resolves.toBeUndefined()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('re-sends a stale pending share to the secondary account and marks it secondary', async () => {
    const calls: { url: string; init?: RequestInit }[] = []
    const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      calls.push({ url: String(url), init })
      if (String(url).includes('inn.gs')) return Promise.resolve(jsonResponse({ status: 200, ids: ['e1'] }))
      if (init?.method === 'PATCH') return Promise.resolve(jsonResponse(null))
      // No share of this user changed within the window: the account is not working.
      if (String(url).includes('updated_at=gte.')) return Promise.resolve(jsonResponse([]))
      // The candidate query (a GET, so no init.method).
      return Promise.resolve(
        jsonResponse([
          { id: 7, shared_url: 'https://example.com/x', share_intent: { title: 'X', sourceType: 'youtube' }, user_id: 'u1' },
        ]),
      )
    })
    vi.stubGlobal('fetch', fetchMock)

    await failoverStalePendingShares(failoverEnv())

    const query = calls.find((c) => c.url.includes('status=eq.pending'))
    expect(query?.url).toContain('status=eq.pending')
    expect(query?.url).toContain('inngest_account=eq.primary')

    const send = calls.find((c) => c.url.includes('inn.gs'))
    expect(send?.url).toContain('/e/evt-key-2')
    expect(JSON.parse(String(send?.init?.body))[0]).toMatchObject({
      name: 'recipe/extract',
      // Its own idempotency key (#380): the primary's run keyed on the bare share id.
      data: { shareId: 7, sourceType: 'youtube', userId: 'u1', dispatchKey: '7:failover' },
    })

    const patch = calls.find((c) => c.init?.method === 'PATCH')
    expect(patch?.url).toContain('id=eq.7')
    expect(JSON.parse(String(patch?.init?.body))).toEqual({ inngest_account: 'secondary' })
  })

  // #380: the function runs 2 extractions of one user at once, so a batch of links
  // waits pending on a working account; re-sending those would pay for second runs.
  describe('shares queued behind the per-user limit', () => {
    const NOW = new Date('2031-02-07T12:00:00Z')
    const candidates = [
      { id: 11, shared_url: 'https://example.com/a', share_intent: null, user_id: 'busy' },
      { id: 12, shared_url: 'https://example.com/b', share_intent: null, user_id: 'busy' },
      { id: 13, shared_url: 'https://example.com/c', share_intent: null, user_id: 'stuck' },
    ]

    function stubFetch(activity: () => Response) {
      const calls: { url: string; init?: RequestInit }[] = []
      vi.stubGlobal(
        'fetch',
        vi.fn().mockImplementation((url: string, init?: RequestInit) => {
          calls.push({ url: String(url), init })
          if (String(url).includes('inn.gs')) return Promise.resolve(jsonResponse({ status: 200, ids: ['e1'] }))
          if (init?.method === 'PATCH') return Promise.resolve(jsonResponse(null))
          if (String(url).includes('updated_at=gte.')) return Promise.resolve(activity())
          return Promise.resolve(jsonResponse(candidates))
        }),
      )
      const sentShareIds = () =>
        calls.filter((c) => c.url.includes('inn.gs')).map((c) => JSON.parse(String(c.init?.body))[0].data.shareId)
      return { calls, sentShareIds }
    }

    it('leaves a user whose shares still change and fails over the user whose shares do not', async () => {
      // "busy" had a share complete two minutes ago; nothing of "stuck" moved.
      const { calls, sentShareIds } = stubFetch(() => jsonResponse([{ user_id: 'busy' }]))

      await failoverStalePendingShares(failoverEnv(), NOW)

      const activity = calls.find((c) => c.url.includes('updated_at=gte.'))
      expect(activity?.url).toContain('user_id=in.(busy,stuck)')
      // Same window as the candidates: 10 minutes before 12:00.
      expect(activity?.url).toContain(`updated_at=gte.${encodeURIComponent('2031-02-07T11:50:00.000Z')}`)
      // Every status counts as movement, so the query must not filter on it.
      expect(activity?.url).not.toContain('status=')

      expect(sentShareIds()).toEqual([13])
      expect(calls.filter((c) => c.init?.method === 'PATCH').map((c) => c.url)).toEqual([
        expect.stringContaining('id=eq.13'),
      ])
    })

    it('re-sends nothing when every old pending share belongs to a user whose queue moves', async () => {
      const { calls, sentShareIds } = stubFetch(() => jsonResponse([{ user_id: 'busy' }, { user_id: 'stuck' }]))

      await failoverStalePendingShares(failoverEnv(), NOW)

      expect(sentShareIds()).toEqual([])
      expect(calls.some((c) => c.init?.method === 'PATCH')).toBe(false)
    })

    it('fails over every old pending share once nothing of the user changed within the window', async () => {
      const { sentShareIds } = stubFetch(() => jsonResponse([]))

      await failoverStalePendingShares(failoverEnv(), NOW)

      expect(sentShareIds()).toEqual([11, 12, 13])
    })

    it('re-sends nothing when it cannot tell which queues move', async () => {
      const { calls, sentShareIds } = stubFetch(() => new Response('', { status: 500 }))

      await expect(failoverStalePendingShares(failoverEnv(), NOW)).resolves.toBeUndefined()

      expect(sentShareIds()).toEqual([])
      expect(calls.some((c) => c.init?.method === 'PATCH')).toBe(false)
    })
  })

  it('does not throw when the candidate query fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('', { status: 500 })))
    await expect(failoverStalePendingShares(failoverEnv())).resolves.toBeUndefined()
  })

  it('uses the configured window to pick the cutoff', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2031-02-07T12:00:00Z'))
    const urls: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((url: string) => {
        urls.push(String(url))
        return Promise.resolve(jsonResponse([]))
      }),
    )
    await failoverStalePendingShares(failoverEnv({ INNGEST_FAILOVER_WINDOW_MINUTES: '30' }))
    // 30 minutes before 12:00 is 11:30.
    expect(urls[0]).toContain(encodeURIComponent('2031-02-07T11:30:00.000Z'))
  })
})
