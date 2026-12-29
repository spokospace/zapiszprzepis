import { describe, it, expect, vi, beforeEach } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { NextRequest, NextResponse } from 'next/server'

// updateSession normally refreshes the Supabase cookie; here it just returns a
// passthrough response and no user, so the 301 branch is exercised on its own.
vi.mock('@/lib/supabase/proxy', () => ({
  updateSession: vi.fn(async () => ({ response: NextResponse.next(), user: null })),
}))

import { middleware, config } from './middleware'
import { updateSession } from '@/lib/supabase/proxy'
import { isPublicRoute, PRIVATE_ROUTE_PREFIXES } from '@/lib/routes'

function get(path: string) {
  return new NextRequest(`http://localhost${path}`)
}

describe('middleware config.matcher — crawler endpoints bypass the gate', () => {
  const re = new RegExp(`^${config.matcher[0]}$`)
  it('does NOT match /robots.txt, /sitemap.xml or /llms.txt (served without the auth gate)', () => {
    expect(re.test('/robots.txt')).toBe(false)
    expect(re.test('/sitemap.xml')).toBe(false)
    expect(re.test('/llms.txt')).toBe(false)
  })
  it('does NOT match the /.well-known/ ARD catalog (#546), so a guest gets JSON, not /login', () => {
    expect(re.test('/.well-known/ai-catalog.json')).toBe(false)
    expect(re.test('/.well-known/ard.json')).toBe(false)
  })
  it('does NOT match /api/e, the anonymous usage counter (no session check per event)', () => {
    expect(re.test('/api/e')).toBe(false)
    expect(re.test('/api/events')).toBe(true)
  })
  it('does NOT match /api/health, the uptime probe (#374): no session check, no /login', () => {
    expect(re.test('/api/health')).toBe(false)
    expect(re.test('/api/healthz')).toBe(true)
  })
  it('still matches app pages that must pass through the gate', () => {
    expect(re.test('/przepisy/obiady')).toBe(true)
    expect(re.test('/ulubione')).toBe(true)
  })
})

describe('middleware — #363 Phase 2 .md alternates rewrite', () => {
  beforeEach(() => vi.clearAllMocks())

  it('rewrites /przepis/{slug}.md to its route handler (not a redirect, not /login)', async () => {
    const res = await middleware(get('/przepis/sernik.md'))
    expect(res.status).not.toBe(307) // not a redirect to /login
    expect(res.headers.get('location')).toBeNull()
    expect(res.headers.get('x-middleware-rewrite')).toContain('/przepis/sernik/md')
  })

  it('rewrites /przepisy/{kategoria}.md to its route handler', async () => {
    const res = await middleware(get('/przepisy/ciasta.md'))
    expect(res.headers.get('x-middleware-rewrite')).toContain('/przepisy/ciasta/md')
  })

  it('does not rewrite a normal recipe page', async () => {
    const res = await middleware(get('/przepis/sernik'))
    expect(res.headers.get('x-middleware-rewrite')).toBeNull()
  })

  it('301s a legacy /recipes/{slug}.md to the canonical .md first', async () => {
    const res = await middleware(get('/recipes/sernik.md'))
    expect(res.status).toBe(301)
    expect(res.headers.get('location')).toBe('http://localhost/przepis/sernik.md')
  })
})

describe('middleware — E01-S03b legacy /recipes/{slug} → /przepis/{slug} 301', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('permanently (301) redirects a single-segment legacy recipe URL', async () => {
    const res = await middleware(get('/recipes/tiramisu'))
    expect(res.status).toBe(301)
    expect(res.headers.get('location')).toBe('http://localhost/przepis/tiramisu')
  })

  it('preserves the query string across the redirect', async () => {
    const res = await middleware(get('/recipes/tiramisu?fav=1&in_favorites=1'))
    expect(res.status).toBe(301)
    expect(res.headers.get('location')).toBe('http://localhost/przepis/tiramisu?fav=1&in_favorites=1')
  })

  it('keeps the slug segment intact (no double-encoding)', async () => {
    const res = await middleware(get('/recipes/a%20b'))
    expect(res.status).toBe(301)
    expect(res.headers.get('location')).toBe('http://localhost/przepis/a%20b')
  })

  it('leaves the owner list /recipes untouched — not a 301 to /przepis', async () => {
    const res = await middleware(get('/recipes'))
    expect(res.status).not.toBe(301)
    expect(res.headers.get('location')).not.toContain('/przepis')
  })

  it('does not redirect a deeper /recipes/{slug}/... path to /przepis', async () => {
    const res = await middleware(get('/recipes/tiramisu/edit'))
    expect(res.status).not.toBe(301)
    expect(res.headers.get('location')).not.toContain('/przepis')
  })
})

describe('middleware — E01-S09 public category listing /przepisy/{kategoria}', () => {
  it('lets a guest open a category listing without a redirect', async () => {
    const res = await middleware(get('/przepisy/zupy'))
    expect(res.headers.get('location')).toBeNull()
  })

  it('lets a guest on the bare /przepisy (no such page) through to the 404, not /login (#795)', async () => {
    const res = await middleware(get('/przepisy'))
    expect(res.headers.get('location')).toBeNull()
  })
})

describe('middleware — dev-only QA sign-in /api/dev/login', () => {
  it('lets a guest reach the route (it opens the session itself; the route gates itself)', async () => {
    const res = await middleware(get('/api/dev/login?as=free'))
    expect(res.headers.get('location')).toBeNull()
  })
})

describe('middleware — staff MCP endpoint /api/mcp', () => {
  it('lets a client with no session cookie reach it (it authenticates by bearer token)', async () => {
    const res = await middleware(new NextRequest('http://localhost/api/mcp', { method: 'POST' }))
    expect(res.headers.get('location')).toBeNull()
    expect(res.status).toBe(200)
  })

  it('does not open any other /api path to guests', async () => {
    const res = await middleware(get('/api/mcp-other'))
    expect(res.headers.get('location')).toContain('/login')
  })
})

// #376: gender is optional — no signed-in user is detoured to /witaj, and the
// cookie that remembered the old check is expired.
describe('middleware — no gender detour', () => {
  function signedIn() {
    const supabase = { from: vi.fn() }
    vi.mocked(updateSession).mockResolvedValueOnce({
      response: NextResponse.next(),
      user: { id: 'u1' },
      supabase,
    } as never)
    return supabase
  }

  it('lets a signed-in user without a gender through, without reading profiles_private', async () => {
    const supabase = signedIn()
    const res = await middleware(get('/przepis/sernik?from=szukaj'))
    expect(res.headers.get('location')).toBeNull()
    expect(supabase.from).not.toHaveBeenCalled()
  })

  it('expires a lingering zp-gender cookie', async () => {
    signedIn()
    const req = get('/')
    req.cookies.set('zp-gender', 'u1')
    const res = await middleware(req)
    expect(res.cookies.get('zp-gender')).toMatchObject({ value: '', maxAge: 0 })
  })

  it('sets no zp-gender cookie when there is none', async () => {
    signedIn()
    const res = await middleware(get('/'))
    expect(res.cookies.get('zp-gender')).toBeUndefined()
  })
})

describe('middleware — E02-S10 security headers on every response', () => {
  beforeEach(() => vi.clearAllMocks())

  const REQUIRED = {
    'content-security-policy': "frame-ancestors 'none'",
    'x-frame-options': 'DENY',
    'referrer-policy': 'strict-origin-when-cross-origin',
    'x-content-type-options': 'nosniff',
    'strict-transport-security': 'max-age=63072000; includeSubDomains',
  } as const

  it('carries all five headers on a public route (guest)', async () => {
    const res = await middleware(get('/'))
    for (const [header, expected] of Object.entries(REQUIRED)) {
      expect(res.headers.get(header), header).toContain(expected)
    }
  })

  it('carries all five headers on a signed-in route', async () => {
    vi.mocked(updateSession).mockResolvedValueOnce({
      response: NextResponse.next(),
      user: { id: 'u1' },
      supabase: { from: vi.fn(() => ({ select: () => ({ eq: () => ({ maybeSingle: vi.fn(async () => ({ data: { gender: 'female' }, error: null })) }) }) })) },
    } as never)
    const res = await middleware(get('/powiadomienia'))
    for (const [header, expected] of Object.entries(REQUIRED)) {
      expect(res.headers.get(header), header).toContain(expected)
    }
  })

  it('also sets the headers on a redirect response', async () => {
    const res = await middleware(get('/recipes/tiramisu'))
    expect(res.status).toBe(301)
    expect(res.headers.get('x-frame-options')).toBe('DENY')
  })
})

describe('middleware — a session check that could not decide is not a guest', () => {
  beforeEach(() => vi.clearAllMocks())

  it('lets a screen behind login through, for its own check to retry', async () => {
    vi.mocked(updateSession).mockResolvedValueOnce({
      response: NextResponse.next(),
      user: null,
      authTransient: true,
    } as never)
    const res = await middleware(get('/powiadomienia'))
    expect(res.headers.get('location')).toBeNull()
  })

  // The admin panel is session-gated by default; its role check lives in the layout
  // and the pages. A new public-route entry that swallowed /admin would expose it.
  it.each(['/admin', '/admin/uzytkownicy', '/admin/dziennik'])('sends a guest from %s to /login', async (path) => {
    vi.mocked(updateSession).mockResolvedValueOnce({
      response: NextResponse.next(),
      user: null,
      authTransient: false,
    } as never)
    const res = await middleware(get(path))
    expect(res.headers.get('location')).toBe(`http://localhost/login?next=${encodeURIComponent(path)}`)
  })

  it('still sends a real guest to /login', async () => {
    vi.mocked(updateSession).mockResolvedValueOnce({
      response: NextResponse.next(),
      user: null,
      authTransient: false,
    } as never)
    const res = await middleware(get('/powiadomienia'))
    expect(res.headers.get('location')).toBe('http://localhost/login?next=%2Fpowiadomienia')
  })
})

// #795: a guest is sent to /login only from a signed-in-only screen. Anything else
// passes through, so an address that does not exist gets the 404 page.
describe('middleware — guest on an unknown address gets the 404, not /login', () => {
  beforeEach(() => vi.clearAllMocks())

  it.each(['/zupelnie/nieznany', '/nie-ma-takiej-strony', '/adminx', '/recipesy', '/ulubionee', '/przepis/a/b/c', '/u'])(
    'lets a guest through on %s (no route: Next.js answers 404)',
    async (path) => {
      const res = await middleware(get(path))
      expect(res.headers.get('location')).toBeNull()
      expect(res.status).toBe(200)
    },
  )

  // /recipes/{slug} (one segment) is the legacy recipe URL, 301'd to /przepis/{slug} above.
  it.each(PRIVATE_ROUTE_PREFIXES.flatMap((prefix) => [prefix, `${prefix}/`, `${prefix}/a/b`, ...(prefix === '/recipes' ? [] : [`${prefix}/cokolwiek`])]))(
    'sends a guest from %s to /login?next=…',
    async (path) => {
      const res = await middleware(get(path))
      expect(res.headers.get('location')).toBe(`http://localhost/login?next=${encodeURIComponent(path)}`)
    },
  )

  it('keeps the query string in next=', async () => {
    const res = await middleware(get('/recipes?category=zupy'))
    expect(res.headers.get('location')).toBe(`http://localhost/login?next=${encodeURIComponent('/recipes?category=zupy')}`)
  })

  // Spellings a router might resolve to a private screen: the gate normalizes
  // before matching, and only ever toward "private".
  it.each(['/ADMIN', '/Admin/role', '/%61dmin', '/%61dmin/uzytkownicy', '/admin%2Frole', '//admin', '/ulubione//', '/%E0%A4%A'])(
    'treats the spelling trick %s as private (guest → /login)',
    async (path) => {
      const res = await middleware(get(path))
      expect(res.headers.get('location')).toMatch(/^http:\/\/localhost\/login\?next=/)
    },
  )

  it('leaves a signed-in user on an unknown address alone', async () => {
    vi.mocked(updateSession).mockResolvedValueOnce({ response: NextResponse.next(), user: { id: 'u1' } } as never)
    const res = await middleware(get('/zupelnie/nieznany'))
    expect(res.headers.get('location')).toBeNull()
  })

  it.each(['/', '/szukaj', '/przepis/sernik', '/przepisy/zupy', '/u/kasia', '/wyswietlanie', '/regulamin', '/login'])(
    'still lets a guest open the public %s',
    async (path) => {
      const res = await middleware(get(path))
      expect(res.headers.get('location')).toBeNull()
    },
  )
})

// The guard against a forgotten private folder (#795): every page and route
// handler under src/app is opened as a guest. If the guest is not sent to /login,
// the route must be public (isPublicRoute) or listed below as deliberately open.
// A new signed-in-only folder that is missing from PRIVATE_ROUTE_PREFIXES fails here.
describe('middleware — every route under src/app is gated, public, or deliberately open', () => {
  const APP_DIR = path.resolve(__dirname, 'app')
  const matcher = new RegExp(`^${config.matcher[0]}$`)

  /** Routes a guest reaches on purpose although they are not in isPublicRoute. */
  const GUEST_OPEN = new Set([
    // Auth screens and links (the middleware's own pass-throughs).
    '/login', '/rejestracja', '/forgot-password', '/auth/confirm', '/auth/callback',
    // Authenticated by their own means (signature, bearer token, dev gate) or anonymous by design.
    '/api/inngest', '/api/inngest-2', '/api/mcp', '/api/dev/login', '/api/e',
    // Uptime probe (#374), excluded by the matcher like /api/e.
    '/api/health',
    // Crawler endpoints, excluded by the matcher.
    '/llms.txt', '/.well-known/ai-catalog.json', '/.well-known/ard.json',
    // Targets of the public .md rewrite; they serve the same public data as the page.
    '/przepis/x/md', '/przepisy/x/md',
  ])

  /** URL of every page.tsx / route.ts, with dynamic segments filled in. */
  function routeUrls(dir: string, segments: string[] = []): string[] {
    const urls: string[] = []
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        const name = entry.name
        if (name.startsWith('_') || name.startsWith('@')) continue // private folders, parallel slots
        const segment = /^\(.*\)$/.test(name) ? null // route group: no URL segment
          : /^\[\[?\.\.\./.test(name) ? 'x/y' // catch-all
            : /^\[.*\]$/.test(name) ? 'x' // dynamic
              : name
        urls.push(...routeUrls(path.join(dir, name), segment === null ? segments : [...segments, segment]))
      } else if (/^(page|route)\.(tsx?|jsx?)$/.test(entry.name)) {
        urls.push('/' + segments.join('/'))
      }
    }
    return urls
  }

  const urls = [...new Set(routeUrls(APP_DIR))].sort()

  it('finds the app routes (sanity check of the walker)', () => {
    expect(urls).toEqual(expect.arrayContaining(['/', '/ulubione', '/recipes', '/admin', '/admin/uzytkownicy/x', '/dodaj', '/przepis/x']))
  })

  it.each(urls)('%s', async (url) => {
    let reachesGuest = true
    if (matcher.test(url)) {
      const res = await middleware(get(url))
      reachesGuest = !res.headers.get('location')?.startsWith('http://localhost/login')
    }
    if (reachesGuest) {
      expect(
        isPublicRoute(url) || GUEST_OPEN.has(url),
        `${url} lets a guest through but is neither public nor in GUEST_OPEN — add its folder to PRIVATE_ROUTE_PREFIXES in src/lib/routes.ts`,
      ).toBe(true)
    }
  })

  it('lists no stale entries in GUEST_OPEN', () => {
    for (const url of GUEST_OPEN) expect(urls, url).toContain(url)
  })
})

// The walker above only sees folders under src/app. A rewrite maps a second
// address onto a route: the gate checks the address the guest typed, so a rewrite
// from an ungated address to a signed-in-only screen would open that screen (#795).
describe('middleware — no rewrite can reach a route past the guest gate', () => {
  it('next.config.ts declares no rewrites', () => {
    const source = readFileSync(path.resolve(__dirname, '..', 'next.config.ts'), 'utf8')
    expect(
      source,
      'next.config.ts gained rewrites: gate every source that leads to a signed-in-only route, then cover it here',
    ).not.toMatch(/\brewrites\b/)
  })

  it('the middleware rewrites only the public .md alternates', () => {
    const source = readFileSync(path.resolve(__dirname, 'middleware.ts'), 'utf8')
    expect(source.match(/NextResponse\.rewrite\(/g)).toHaveLength(1)
    expect(source).toContain('NextResponse.rewrite(new URL(mdTarget + search, request.url))')
  })
})
