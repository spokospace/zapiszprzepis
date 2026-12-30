/**
 * Edge cache and fallback around OpenNext's `/_next/image` handler (#357).
 *
 * The handler resizes through the Worker's IMAGES binding but caches nothing:
 * Supabase Storage serves the archived photos with `Cache-Control: no-cache`, so
 * the optimized response carried no cache header, every list view re-downloaded
 * every photo, and every request re-fetched and re-transformed its source. Here a
 * resized image is kept in the Workers Cache API and in the browser for a day,
 * one entry per source URL, width, quality and output format — nothing else from
 * the query string, so junk parameters (`&x=1`) cannot fill the cache with
 * copies of the same photo (#668).
 *
 * When a transform fails (e.g. the Images quota is used up), the visitor is sent
 * to the original photo instead of a broken image — only for the Supabase Storage
 * host, so the fallback can never be used as an open redirect.
 *
 * HEAD goes the same way as GET and gets the same headers without the body (#828).
 * It used to skip this file: a crawler sent about 1,200 HEAD requests in three minutes,
 * the Images binding answered 429 to 483 of them, OpenNext's handler threw, and nothing
 * caught it (480 `scriptThrewException` invocations). Any other method is refused.
 */

import { IMAGE_BASE_URL } from './image-host'

/** A day: re-archiving a recipe overwrites its photo at the same URL. */
export const IMAGE_CACHE_CONTROL = 'public, max-age=86400'

/**
 * The output formats `/_next/image` may produce, most preferred first. next.config
 * passes this to `images.formats`, and OpenNext bakes it into its image handler, so
 * the cache key below always matches the format the handler really returns.
 * Next's default (WebP only); add `image/avif` here, not in next.config.
 */
export const IMAGE_FORMATS: ('image/avif' | 'image/webp')[] = ['image/webp']

/**
 * The output format OpenNext picks: the first configured format the Accept header
 * names, else the source format. The Cache API ignores `Vary`, so it goes in the key.
 */
export function acceptedFormat(accept: string | null, formats: readonly string[] = IMAGE_FORMATS): string {
  return formats.find((format) => accept?.includes(format)) ?? 'orig'
}

/** The query parameters OpenNext's image handler reads; the key ignores all others. */
const KEY_PARAMS = ['url', 'w', 'q'] as const

/** One cache entry per source URL, width, quality and output format. */
export function imageCacheKey(
  requestUrl: string,
  accept: string | null,
  formats: readonly string[] = IMAGE_FORMATS,
): string {
  const url = new URL(requestUrl)
  const key = new URL(url.pathname, url.origin)
  // getAll keeps a repeated parameter (which the handler rejects) from sharing a valid entry.
  for (const name of KEY_PARAMS) for (const value of url.searchParams.getAll(name)) key.searchParams.append(name, value)
  key.searchParams.set('__fmt', acceptedFormat(accept, formats))
  return key.toString()
}

/** The original photo behind `/_next/image?url=…`, only when it is on our Supabase Storage. */
export function imageFallbackUrl(requestUrl: string, supabaseUrl: string | undefined): string | null {
  if (!supabaseUrl) return null
  const raw = new URL(requestUrl).searchParams.get('url')
  if (!raw) return null
  try {
    const target = new URL(raw)
    const storage = new URL(supabaseUrl)
    const onSupabase = target.host === storage.host && target.pathname.startsWith('/storage/v1/object/public/')
    const onBucket = target.host === new URL(IMAGE_BASE_URL).host
    return target.protocol === 'https:' && (onSupabase || onBucket) ? target.toString() : null
  } catch {
    return null
  }
}

/**
 * A redirect to the original photo. It names a content type because Cloudflare's asset
 * router replaces a `/_next/image` answer for a remote `url` with 403 "Blocked" when the
 * client is not a browser loading an image (no `Sec-Fetch-Dest: image`: crawlers, curl,
 * every HEAD) and the type is neither `image/*` nor `text/plain`. `Response.redirect`
 * sets none, so those clients never saw the fallback (#828).
 */
function redirectToOriginal(url: string): Response {
  return new Response(null, { status: 302, headers: { Location: url, 'Content-Type': 'text/plain' } })
}

interface CacheLike {
  match(request: Request): Promise<Response | undefined>
  put(request: Request, response: Response): Promise<void>
}

interface WaitUntil {
  waitUntil(promise: Promise<unknown>): void
}

/** Serve `/_next/image` from the edge cache, else via `handle`, caching a success. */
export async function serveImage(
  request: Request,
  handle: (request: Request) => Promise<Response>,
  cache: CacheLike,
  ctx: WaitUntil,
  supabaseUrl: string | undefined,
): Promise<Response> {
  const head = request.method === 'HEAD'
  if (!head && request.method !== 'GET') {
    return new Response('Method Not Allowed', { status: 405, headers: { Allow: 'GET, HEAD' } })
  }
  const key = new Request(imageCacheKey(request.url, request.headers.get('Accept')))
  const cached = await cache.match(key)
  if (cached) return head ? new Response(null, cached) : cached

  let response: Response | null = null
  try {
    response = await handle(request)
  } catch (error) {
    console.error('[image] optimization failed', error)
  }

  if (!response || response.status >= 500) {
    const fallback = imageFallbackUrl(request.url, supabaseUrl)
    if (fallback) return redirectToOriginal(fallback)
    return response ?? new Response('Image unavailable', { status: 502 })
  }
  if (!response.ok) return response

  const cacheable = new Response(response.body, response)
  cacheable.headers.set('Cache-Control', IMAGE_CACHE_CONTROL)
  // HEAD needs no body, so the whole image goes to the cache and the GET that follows is a hit.
  const answer = head ? new Response(null, cacheable) : cacheable
  const stored = head ? cacheable : cacheable.clone()
  // Caught, so a refused entry is a log line and not a rejected waitUntil promise.
  ctx.waitUntil(cache.put(key, stored).catch((error) => console.error('[image] cache store failed', error)))
  return answer
}
