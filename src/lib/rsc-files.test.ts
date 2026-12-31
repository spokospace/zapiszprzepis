import { describe, expect, it } from 'vitest'
import { rscFile } from '../../scripts/export-recipe-files.mjs'
import { installRscFileFetch, isRscFilePath, rscFilePath, rscFileRequest } from './rsc-files'

const ORIGIN = 'https://zapiszprzepis.pl'

// What Next's router sends for a navigation (fetchServerResponse → createFetch): a URL object
// with the `_rsc` value and a plain object of headers.
const navigation = (path: string, headers: Record<string, string> = {}) =>
  [new URL(path, ORIGIN), { credentials: 'same-origin', headers: { RSC: '1', 'Next-Router-State-Tree': '%5B%22%22%5D', ...headers } }] as const

describe('rscFilePath', () => {
  it('names the payload of every kind of page the export saves', () => {
    expect(rscFilePath('/')).toBe('/_rsc/index.txt')
    expect(rscFilePath('/szukaj')).toBe('/_rsc/szukaj.txt')
    expect(rscFilePath('/przepis/sernik-na-zimno')).toBe('/_rsc/przepis/sernik-na-zimno.txt')
    expect(rscFilePath('/przepisy/ciasta')).toBe('/_rsc/przepisy/ciasta.txt')
    expect(rscFilePath('/u/ania-2')).toBe('/_rsc/u/ania-2.txt')
  })

  it('has no file for private pages, deeper paths, other formats and unsafe names', () => {
    for (const path of [
      '/ulubione',
      '/recipes',
      '/login',
      '/przepis',
      '/przepis/',
      '/przepis/sernik/md',
      '/przepis/sernik.md',
      '/przepis/Sernik',
      '/przepis/..',
      '/przepis/a--b',
      '/przepis/%2e%2e',
      '/szukaj/',
      '/index',
      '/_rsc/index.txt',
      '/api/health',
    ]) {
      expect(rscFilePath(path), path).toBeNull()
    }
  })

  it('is the path the export writes under public/', () => {
    for (const path of ['/', '/szukaj', '/przepis/sernik', '/przepisy/ciasta', '/u/ania', '/ulubione', '/przepis/a--b', '/przepis/x/y']) {
      const file = rscFilePath(path)
      expect(rscFile(path), path).toBe(file === null ? null : file.slice(1))
    }
  })
})

describe('isRscFilePath', () => {
  it('knows every address under the payload prefix, and nothing else', () => {
    for (const path of ['/', '/szukaj', '/przepis/sernik', '/przepisy/ciasta', '/u/ania']) {
      expect(isRscFilePath(rscFilePath(path)!), path).toBe(true)
    }
    expect(isRscFilePath('/_rsc/przepis/nie-ma-takiego.txt')).toBe(true)
    for (const path of ['/', '/_rsc', '/_rscx/index.txt', '/przepis/_rsc/sernik.txt', '/przepis/sernik.txt', '/robots.txt', '/llms.txt']) {
      expect(isRscFilePath(path), path).toBe(false)
    }
  })
})

describe('rscFileRequest', () => {
  it('sends a navigation to a saved page to its file, keeping the query for the service worker', () => {
    const file = rscFileRequest(...navigation('/przepis/sernik?from=kategoria&_rsc=1a2b3'), ORIGIN)
    expect(file?.href).toBe(`${ORIGIN}/_rsc/przepis/sernik.txt?from=kategoria&_rsc=1a2b3`)
  })

  it('reads the headers in any form fetch accepts', () => {
    const url = `${ORIGIN}/szukaj?_rsc=1`
    expect(rscFileRequest(url, { headers: new Headers({ rsc: '1' }) }, ORIGIN)?.pathname).toBe('/_rsc/szukaj.txt')
    expect(rscFileRequest(url, { headers: [['rsc', '1']] }, ORIGIN)?.pathname).toBe('/_rsc/szukaj.txt')
    expect(rscFileRequest('/szukaj?_rsc=1', { headers: { rsc: '1' } }, ORIGIN)?.pathname).toBe('/_rsc/szukaj.txt')
  })

  it('leaves a prefetch alone: it expects another answer format', () => {
    expect(rscFileRequest(...navigation('/przepis/sernik?_rsc=1', { 'Next-Router-Prefetch': '1' }), ORIGIN)).toBeNull()
    expect(rscFileRequest(...navigation('/przepis/sernik?_rsc=1', { 'Next-Router-Segment-Prefetch': '/_tree' }), ORIGIN)).toBeNull()
  })

  // `<Link prefetch>` (the neighbours in recipe-list-bar.tsx): Next 16.5.3 first asks for the
  // route tree with the prefetch headers, which a saved page answers with its HTML, so the full
  // prefetch that would follow never starts. If it did, it is a navigation request sent ahead
  // of time (no prefetch header, by Next's own comment), and gets the same file a click gets.
  it('cannot tell a full prefetch from a navigation, and answers both with the file', () => {
    const request = navigation('/przepis/sernik?_rsc=1', { 'Next-Router-State-Tree': '%5B%22%22%5D' })
    expect(rscFileRequest(...request, ORIGIN)?.pathname).toBe('/_rsc/przepis/sernik.txt')
  })

  it('leaves alone everything that is not a navigation to a saved page', () => {
    const [url, init] = navigation('/przepis/sernik?_rsc=1')
    expect(rscFileRequest(url, { ...init, headers: {} }, ORIGIN), 'a plain request').toBeNull()
    expect(rscFileRequest(url, undefined, ORIGIN), 'no init').toBeNull()
    expect(rscFileRequest(url, { ...init, method: 'POST' }, ORIGIN), 'a Server Action').toBeNull()
    expect(rscFileRequest(new Request(url, init), init, ORIGIN), 'a Request object').toBeNull()
    expect(rscFileRequest(...navigation('/ulubione?_rsc=1'), ORIGIN), 'a private page').toBeNull()
    expect(rscFileRequest(new URL('https://example.com/przepis/sernik?_rsc=1'), init, ORIGIN), 'another origin').toBeNull()
    expect(rscFileRequest('http://[', init, ORIGIN), 'a bad address').toBeNull()
  })
})

describe('installRscFileFetch', () => {
  const PAYLOAD = '0:{"b":"build-1"}\n'

  function page(answer: (url: URL, init?: RequestInit) => Response | Promise<Response>) {
    const calls: { url: URL; init?: RequestInit }[] = []
    const target = {
      location: { origin: ORIGIN },
      fetch: (async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = new URL(String(input), ORIGIN)
        calls.push({ url, init })
        return answer(url, init)
      }) as typeof fetch,
    }
    installRscFileFetch(target)
    return { target, calls }
  }

  const file = () => new Response(PAYLOAD, { headers: { 'content-type': 'text/plain; charset=utf-8' } })
  const route = () => new Response('route payload', { headers: { 'content-type': 'text/x-component' } })

  it('answers a navigation with the file, as the page address would', async () => {
    const { target, calls } = page(file)
    const response = await target.fetch(...navigation('/przepis/sernik?from=kategoria&_rsc=1a2b3'))
    expect(calls.map((call) => call.url.pathname)).toEqual(['/_rsc/przepis/sernik.txt'])
    // The router needs these three: a Flight content type, the page's URL and the body.
    expect(response.headers.get('content-type')).toBe('text/x-component')
    expect(response.url).toBe(`${ORIGIN}/przepis/sernik?from=kategoria&_rsc=1a2b3`)
    expect(response.ok).toBe(true)
    expect(response.redirected).toBe(false)
    expect(await response.text()).toBe(PAYLOAD)
  })

  it('asks for the file without the router headers or cookies, and passes the abort signal on', async () => {
    const { target, calls } = page(file)
    const { signal } = new AbortController()
    const [url, init] = navigation('/szukaj?_rsc=1')
    await target.fetch(url, { ...init, signal })
    expect(calls[0].init).toEqual({ credentials: 'omit', signal })
  })

  it.each([
    ['no file (404 from the Worker)', () => new Response('Not found', { status: 404, headers: { 'content-type': 'text/plain' } })],
    ['a page in place of the file', () => new Response('<html>', { headers: { 'content-type': 'text/html' } })],
    [
      'a redirect (to /login on a server without the Worker guard)',
      () => Object.defineProperty(file(), 'redirected', { value: true }),
    ],
    [
      'a network error',
      () => {
        throw new TypeError('Failed to fetch')
      },
    ],
  ])('falls back to the unchanged request on %s', async (_name, fileAnswer) => {
    const { target, calls } = page((url) => (url.pathname.startsWith('/_rsc/') ? fileAnswer() : route()))
    const [url, init] = navigation('/przepis/nowy?_rsc=1')
    const response = await target.fetch(url, init)
    expect(calls.map((call) => call.url.pathname)).toEqual(['/_rsc/przepis/nowy.txt', '/przepis/nowy'])
    expect(calls[1].init).toBe(init)
    expect(await response.text()).toBe('route payload')
  })

  it('passes every other request through untouched, with one request', async () => {
    const { target, calls } = page(route)
    await target.fetch(...navigation('/ulubione?_rsc=1'))
    await target.fetch(...navigation('/przepis/sernik?_rsc=1', { 'Next-Router-Prefetch': '1' }))
    await target.fetch(`${ORIGIN}/api/health`)
    expect(calls.map((call) => call.url.pathname)).toEqual(['/ulubione', '/przepis/sernik', '/api/health'])
  })

  it('wraps fetch once, however often it is installed', async () => {
    const { target, calls } = page(file)
    const wrapped = target.fetch
    installRscFileFetch(target)
    expect(target.fetch).toBe(wrapped)
    await target.fetch(...navigation('/szukaj?_rsc=1'))
    expect(calls).toHaveLength(1)
  })
})
