/**
 * RSC payloads of the pages served as static files (#740).
 *
 * A page saved by scripts/export-recipe-files.mjs has an HTML file, which Cloudflare serves
 * without starting the Worker. An in-app link asks for the same address with the `RSC: 1`
 * header; the asset layer ignores headers and answers with the HTML, so Next.js gave up and
 * loaded the whole page again. The export now also saves each page's RSC payload under
 * `/_rsc/{page}.txt`, and the browser asks for that file instead (installRscFileFetch). The file
 * is a static asset too, so a navigation between saved pages starts no Worker.
 *
 * Same build, always: the payload, the HTML and /_next/static ship in one deploy. A tab opened
 * before a deploy gets the new payload, whose build id differs from its own, and Next.js then
 * loads the page in full (fetchServerResponse: `flightResponse.b`), as it does for any deploy.
 *
 * No file (a recipe added after the build, a slug that redirects, any other route): the
 * request goes to the Worker exactly as before.
 */

export const RSC_FILES_PREFIX = '/_rsc'

/** One path segment that is safe as a file name: slugs, category values and usernames. */
const NAME = '[a-z0-9]+(?:-[a-z0-9]+)*'

/** The pages the export saves: home, search, a recipe, a category list, a public profile. */
const FILE_BACKED = new RegExp(`^/(?:szukaj|(?:przepis|przepisy|u)/${NAME})?$`)

/**
 * Where the payload of a page is saved, as a URL path, or null for a page that is never a
 * file. scripts/export-recipe-files.mjs writes the same path under public/ (rscFile there;
 * rsc-files.test.ts keeps the two equal).
 */
export function rscFilePath(pathname: string): string | null {
  if (!FILE_BACKED.test(pathname)) return null
  return `${RSC_FILES_PREFIX}${pathname === '/' ? '/index' : pathname}.txt`
}

/**
 * A payload address: nothing else lives under the prefix. One that reaches the Worker has no
 * file, so it is answered 404 at once.
 */
export function isRscFilePath(pathname: string): boolean {
  return pathname.startsWith(`${RSC_FILES_PREFIX}/`)
}

type FetchInput = Parameters<typeof fetch>[0]
type FetchInit = Parameters<typeof fetch>[1]

function header(init: FetchInit, name: string): string | null {
  const headers = init?.headers
  if (!headers) return null
  if (headers instanceof Headers) return headers.get(name)
  const lower = name.toLowerCase()
  const entries = Array.isArray(headers) ? headers : Object.entries(headers)
  return entries.find(([key]) => key.toLowerCase() === lower)?.[1] ?? null
}

/**
 * The payload file to try for this request, or null to leave the request alone. Only a
 * navigation qualifies: a GET with `RSC: 1` to a saved page on this origin. A prefetch
 * (`Next-Router-Prefetch`, `Next-Router-Segment-Prefetch`) expects another answer format. A
 * full prefetch (`<Link prefetch>`) carries neither header: it is a navigation request sent
 * ahead of time and would get the file too, but it only follows a route-tree prefetch, which a
 * saved page answers with HTML, so for these pages it never starts (Next 16.5.3).
 * The query is kept: the service worker leaves alone any address with `_rsc` in it.
 */
export function rscFileRequest(input: FetchInput, init: FetchInit, origin: string): URL | null {
  if (typeof input !== 'string' && !(input instanceof URL)) return null
  if (init?.method && init.method.toUpperCase() !== 'GET') return null
  if (header(init, 'RSC') !== '1') return null
  if (header(init, 'Next-Router-Prefetch') !== null || header(init, 'Next-Router-Segment-Prefetch') !== null) return null
  let url: URL
  try {
    url = new URL(input, origin)
  } catch {
    return null
  }
  if (url.origin !== origin) return null
  const file = rscFilePath(url.pathname)
  return file ? new URL(file + url.search, origin) : null
}

/** A saved payload: static assets send `.txt` as text/plain, and a file is never a redirect. */
function isPayload(response: Response): boolean {
  return response.ok && !response.redirected && (response.headers.get('content-type') ?? '').startsWith('text/plain')
}

/**
 * The file's body as the answer Next.js expects from the page's own address: its router reads
 * the content type, and builds the canonical URL from `url`.
 */
function asRouteAnswer(file: Response, requestUrl: string): Response {
  const answer = new Response(file.body, { status: 200, headers: { 'content-type': 'text/x-component' } })
  Object.defineProperty(answer, 'url', { value: requestUrl })
  return answer
}

const INSTALLED = Symbol.for('zp.rscFileFetch')

/**
 * Wraps `fetch` so a navigation to a saved page reads its payload file. Next.js calls the
 * global `fetch` for every router request and has no setting for the address. Anything but a
 * good file (404, a redirect, another content type, a network error) falls back to the
 * unchanged request.
 */
export function installRscFileFetch(target: { fetch: typeof fetch; location: { origin: string } } = window): void {
  const original = target.fetch as typeof fetch & { [INSTALLED]?: true }
  if (original[INSTALLED]) return
  const wrapped = async (input: FetchInput, init?: FetchInit): Promise<Response> => {
    const file = rscFileRequest(input, init, target.location.origin)
    if (file) {
      try {
        const response = await original.call(target, file, { credentials: 'omit', signal: init?.signal })
        if (isPayload(response)) return asRouteAnswer(response, new URL(String(input), target.location.origin).href)
        response.body?.cancel().catch(() => {})
      } catch {
        // The request below reports a real failure (offline, aborted) to the router.
      }
    }
    return original.call(target, input, init)
  }
  target.fetch = Object.assign(wrapped, { [INSTALLED]: true as const })
}
