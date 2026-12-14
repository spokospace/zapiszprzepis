import { describe, it, expect, vi } from 'vitest'
import { acceptedFormat, IMAGE_CACHE_CONTROL, IMAGE_FORMATS, imageCacheKey, imageFallbackUrl, serveImage } from './image-cache'

const SUPABASE = 'https://abc.supabase.co'
const PHOTO = `${SUPABASE}/storage/v1/object/public/recipe-images/x/706.png`
const IMAGE_URL = `https://zapiszprzepis.pl/_next/image?url=${encodeURIComponent(PHOTO)}&w=48&q=75`

class MemoryCache {
  store = new Map<string, Response>()
  async match(req: Request) {
    return this.store.get(req.url)?.clone()
  }
  async put(req: Request, res: Response) {
    this.store.set(req.url, res)
  }
}

function setup(handle: (req: Request) => Promise<Response>) {
  const cache = new MemoryCache()
  const waits: Promise<unknown>[] = []
  const ctx = { waitUntil: (p: Promise<unknown>) => void waits.push(p) }
  const handler = vi.fn(handle)
  const serve = async (accept = 'image/avif,image/webp,*/*', url = IMAGE_URL) => {
    const res = await serveImage(new Request(url, { headers: { Accept: accept } }), handler, cache, ctx, SUPABASE)
    await Promise.all(waits)
    return res
  }
  return { cache, handler, serve }
}

describe('image cache keys (#357, #668)', () => {
  it('picks the output format the handler would produce from the configured formats', () => {
    expect(IMAGE_FORMATS).toEqual(['image/webp'])
    // WebP only: a browser that also accepts AVIF gets the same WebP, so the same entry.
    expect(acceptedFormat('image/avif,image/webp,*/*')).toBe('image/webp')
    expect(acceptedFormat('image/webp,*/*')).toBe('image/webp')
    expect(acceptedFormat('image/png,*/*')).toBe('orig')
    expect(acceptedFormat(null)).toBe('orig')
    // With AVIF configured first, an AVIF-capable browser gets its own entry.
    expect(acceptedFormat('image/avif,image/webp', ['image/avif', 'image/webp'])).toBe('image/avif')
  })

  it('shares one entry between AVIF- and WebP-only browsers, and keeps the original apart', () => {
    expect(imageCacheKey(IMAGE_URL, 'image/avif,image/webp,*/*')).toBe(imageCacheKey(IMAGE_URL, 'image/webp'))
    expect(imageCacheKey(IMAGE_URL, 'image/webp')).not.toBe(imageCacheKey(IMAGE_URL, null))
    expect(imageCacheKey(IMAGE_URL, 'image/webp', ['image/avif', 'image/webp'])).not.toBe(
      imageCacheKey(IMAGE_URL, 'image/avif,image/webp', ['image/avif', 'image/webp']),
    )
  })

  it('keys only on url, w and q: junk parameters and their order hit the same entry', () => {
    const key = imageCacheKey(IMAGE_URL, 'image/webp')
    expect(new URL(key).searchParams.get('url')).toBe(PHOTO)
    expect(imageCacheKey(`${IMAGE_URL}&x=1`, 'image/webp')).toBe(key)
    expect(imageCacheKey(`${IMAGE_URL}&x=2&utm_source=a`, 'image/webp')).toBe(key)
    const reordered = `https://zapiszprzepis.pl/_next/image?q=75&w=48&url=${encodeURIComponent(PHOTO)}`
    expect(imageCacheKey(reordered, 'image/webp')).toBe(key)
    // A caller cannot pick the format through the query string.
    expect(imageCacheKey(`${IMAGE_URL}&__fmt=orig`, 'image/webp')).toBe(key)
  })

  it('still separates different photos, widths and qualities', () => {
    const key = imageCacheKey(IMAGE_URL, 'image/webp')
    expect(imageCacheKey(IMAGE_URL.replace('w=48', 'w=96'), 'image/webp')).not.toBe(key)
    expect(imageCacheKey(IMAGE_URL.replace('q=75', 'q=50'), 'image/webp')).not.toBe(key)
    expect(imageCacheKey(IMAGE_URL.replace('706.png', '707.png'), 'image/webp')).not.toBe(key)
    expect(imageCacheKey(`${IMAGE_URL}&w=96`, 'image/webp')).not.toBe(key)
  })
})

describe('imageFallbackUrl', () => {
  it('returns the original photo on our Supabase Storage', () => {
    expect(imageFallbackUrl(IMAGE_URL, SUPABASE)).toBe(PHOTO)
  })

  it('never redirects elsewhere — another host, http, a non-public path, or no url', () => {
    const at = (u: string) => `https://zapiszprzepis.pl/_next/image?url=${encodeURIComponent(u)}&w=48&q=75`
    expect(imageFallbackUrl(at('https://evil.example/storage/v1/object/public/a.png'), SUPABASE)).toBeNull()
    expect(imageFallbackUrl(at('http://abc.supabase.co/storage/v1/object/public/a.png'), SUPABASE)).toBeNull()
    expect(imageFallbackUrl(at('https://abc.supabase.co/auth/v1/user'), SUPABASE)).toBeNull()
    expect(imageFallbackUrl('https://zapiszprzepis.pl/_next/image?w=48', SUPABASE)).toBeNull()
    expect(imageFallbackUrl(IMAGE_URL, undefined)).toBeNull()
  })
})

describe('serveImage', () => {
  it('caches a resized image for a day and serves repeats from the cache', async () => {
    const { handler, serve } = setup(async () => new Response('small', { headers: { 'Content-Type': 'image/webp' } }))
    const first = await serve()
    expect(first.headers.get('Cache-Control')).toBe(IMAGE_CACHE_CONTROL)
    expect(await first.text()).toBe('small')
    const second = await serve()
    expect(await second.text()).toBe('small')
    expect(handler).toHaveBeenCalledTimes(1)
  })

  it('keeps one entry per output format', async () => {
    const { handler, serve } = setup(async () => new Response('img'))
    await serve('image/webp')
    await serve('image/png')
    expect(handler).toHaveBeenCalledTimes(2)
  })

  it('serves a request with junk parameters from the entry of the clean URL', async () => {
    const { handler, serve } = setup(async () => new Response('img'))
    await serve('image/avif,image/webp,*/*')
    await serve('image/webp', `${IMAGE_URL}&x=1`)
    expect(handler).toHaveBeenCalledTimes(1)
  })

  it('sends the visitor to the original photo when the transform fails, instead of a broken image', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const thrown = await setup(async () => {
      throw new Error('quota exceeded')
    }).serve()
    expect(thrown.status).toBe(302)
    expect(thrown.headers.get('Location')).toBe(PHOTO)

    const failed = await setup(async () => new Response('boom', { status: 500 })).serve()
    expect(failed.status).toBe(302)
  })

  it('passes a client error through uncached', async () => {
    const { cache, serve } = setup(async () => new Response('bad', { status: 400 }))
    expect((await serve()).status).toBe(400)
    expect(cache.store.size).toBe(0)
  })
})
