import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { pingHeartbeat } from '@/lib/heartbeat'

const URL_OK = 'https://hc-ping.com/11111111-2222-3333-4444-555555555555'

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('pingHeartbeat', () => {
  it('pings the URL on success and <url>/fail on failure, with no body', async () => {
    const fetchFn = vi.fn().mockResolvedValue(new Response('OK'))

    await pingHeartbeat('backup', URL_OK, 'ok', fetchFn)
    await pingHeartbeat('backup', `${URL_OK}/`, 'fail', fetchFn)

    expect(fetchFn.mock.calls[0][0]).toBe(URL_OK)
    expect(fetchFn.mock.calls[1][0]).toBe(`${URL_OK}/fail`)
    for (const [, init] of fetchFn.mock.calls) expect(init.body).toBeUndefined()
  })

  it('does nothing when the secret is not set', async () => {
    const fetchFn = vi.fn()
    await pingHeartbeat('backup', undefined, 'fail', fetchFn)
    await pingHeartbeat('backup', '', 'ok', fetchFn)
    expect(fetchFn).not.toHaveBeenCalled()
  })

  it('refuses a URL that is not https or not a URL, without logging it', async () => {
    const fetchFn = vi.fn()
    await pingHeartbeat('backup', 'http://hc-ping.com/secret-uuid', 'ok', fetchFn)
    await pingHeartbeat('backup', 'not a url secret-uuid', 'ok', fetchFn)

    expect(fetchFn).not.toHaveBeenCalled()
    expect(JSON.stringify((console.error as ReturnType<typeof vi.fn>).mock.calls)).not.toContain('secret-uuid')
  })

  it('never throws and never logs the URL when the monitor is down', async () => {
    await expect(pingHeartbeat('backup', URL_OK, 'ok', vi.fn().mockRejectedValue(new Error(`boom ${URL_OK}`)))).resolves.toBeUndefined()
    await expect(pingHeartbeat('backup', URL_OK, 'ok', vi.fn().mockResolvedValue(new Response('', { status: 500 })))).resolves.toBeUndefined()

    expect(JSON.stringify((console.error as ReturnType<typeof vi.fn>).mock.calls)).not.toContain('11111111')
  })
})
