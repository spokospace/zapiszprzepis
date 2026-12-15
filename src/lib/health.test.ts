import { describe, expect, it, vi } from 'vitest'
import { checkHealth } from './health'
import { isPublicPath } from './html-cache'

const env = { NEXT_PUBLIC_SUPABASE_URL: 'https://db.example.co/', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'anon-secret' }

describe('checkHealth (#374)', () => {
  it('answers 200 with ok when PostgREST answers 2xx, reading with the anon key', async () => {
    const fetchFn = vi.fn(async () => new Response('[]', { status: 200 }))
    const res = await checkHealth(env, { fetchFn, release: 'abc123' })

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ status: 'ok', db: 'ok', release: 'abc123' })
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('https://db.example.co/rest/v1/recipes?select=id&limit=1')
    expect(init.headers).toMatchObject({ apikey: 'anon-secret' })
    expect(init.signal).toBeInstanceOf(AbortSignal)
  })

  it('answers 503 when PostgREST answers an error status, without leaking it', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const res = await checkHealth(env, { fetchFn: async () => new Response('boom', { status: 500 }) })

    expect(res.status).toBe(503)
    const text = await res.text()
    expect(JSON.parse(text)).toEqual({ status: 'unavailable', db: 'unreachable', release: null })
    expect(text).not.toContain('anon-secret')
    expect(text).not.toContain('500')
  })

  it('answers 503 on a network error', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const res = await checkHealth(env, { fetchFn: async () => { throw new TypeError('fetch failed') } })
    expect(res.status).toBe(503)
  })

  it('answers 503 when the database hangs past the timeout', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const hang = (_: string, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(init.signal?.reason))
      })
    const started = Date.now()
    const res = await checkHealth(env, { fetchFn: hang, timeoutMs: 20 })

    expect(res.status).toBe(503)
    expect(Date.now() - started).toBeLessThan(1000)
  })

  it('is never cached: Cache-Control no-store on both outcomes', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const ok = await checkHealth(env, { fetchFn: async () => new Response('[]') })
    const down = await checkHealth(env, { fetchFn: async () => new Response('', { status: 503 }) })
    expect(ok.headers.get('cache-control')).toBe('no-store')
    expect(down.headers.get('cache-control')).toBe('no-store')
  })

  it('answers HEAD with the status and no body', async () => {
    const res = await checkHealth(env, { fetchFn: async () => new Response('[]'), method: 'HEAD' })
    expect(res.status).toBe(200)
    expect(res.body).toBeNull()
  })

  it('is not a path the edge HTML cache serves', () => {
    expect(isPublicPath('/api/health')).toBe(false)
  })
})
