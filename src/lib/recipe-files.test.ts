import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  clearDataCache,
  clearPayloads,
  clearSitemap,
  exportCategoryPages,
  exportHomePage,
  exportProfilePages,
  exportRecipeFiles,
  exportSearchPage,
  exportShortfall,
  exportSitemap,
  profileNames,
  recipeCategories,
  savePayload,
  hasErrorRow,
  payloadShortfall,
  sitemapRecipeCount,
  sitemapShortfall,
  versionToSave,
  warsawDay,
} from '../../scripts/export-recipe-files.mjs'
import { isUsernameShape } from './public-profile'
import { RECIPE_CATEGORIES } from './recipe-categories'

const PAGE = '<html><script type="application/ld+json">{"@type":"Recipe"}</script></html>'

describe('exportSearchPage', () => {
  const root = () => {
    const dir = mkdtempSync(join(tmpdir(), 'search-file-'))
    mkdirSync(join(dir, 'public'))
    return dir
  }

  it('saves a finished page', async () => {
    const dir = root()
    const html = '<html><h1>Szukaj przepisu</h1></html>'
    expect(await exportSearchPage(async () => ({ status: 200, html }), dir)).toBe(true)
    expect(readFileSync(join(dir, 'public/szukaj.html'), 'utf8')).toBe(html)
    rmSync(dir, { recursive: true })
  })

  it.each([
    ['an error page', async () => ({ status: 500, html: '<html>Szukaj przepisu</html>' })],
    ['a page without the search', async () => ({ status: 200, html: '<html>inna</html>' })],
    ['no answer', async () => Promise.reject(new Error('down'))],
  ])('leaves no file after %s, so the Worker answers', async (_name, fetchPage) => {
    const dir = root()
    writeFileSync(join(dir, 'public/szukaj.html'), 'old')
    expect(await exportSearchPage(fetchPage, dir)).toBe(false)
    expect(existsSync(join(dir, 'public/szukaj.html'))).toBe(false)
    rmSync(dir, { recursive: true })
  })
})

describe('exportHomePage', () => {
  const root = () => {
    const dir = mkdtempSync(join(tmpdir(), 'home-file-'))
    mkdirSync(join(dir, 'public'))
    return dir
  }

  it('saves a finished page', async () => {
    const dir = root()
    const html = '<html><script type="application/ld+json">{"@type":"WebSite"}</script></html>'
    expect(await exportHomePage(async () => ({ status: 200, html }), dir)).toBe(true)
    expect(readFileSync(join(dir, 'public/index.html'), 'utf8')).toBe(html)
    rmSync(dir, { recursive: true })
  })

  it.each([
    ['an error page', async () => ({ status: 500, html: '<html>"@type":"WebSite"</html>' })],
    ['a page without the site data', async () => ({ status: 200, html: '<html>inna</html>' })],
    ['no answer', async () => Promise.reject(new Error('down'))],
  ])('leaves no file after %s, so the Worker answers', async (_name, fetchPage) => {
    const dir = root()
    writeFileSync(join(dir, 'public/index.html'), 'old')
    expect(await exportHomePage(fetchPage, dir)).toBe(false)
    expect(existsSync(join(dir, 'public/index.html'))).toBe(false)
    rmSync(dir, { recursive: true })
  })
})

describe('recipeCategories', () => {
  it('lists the same categories as RECIPE_CATEGORIES, in order', () => {
    expect(recipeCategories()).toEqual(RECIPE_CATEGORIES.map((c) => c.value))
  })
})

describe('exportCategoryPages', () => {
  const root = () => {
    const dir = mkdtempSync(join(tmpdir(), 'category-files-'))
    mkdirSync(join(dir, 'public'))
    return dir
  }
  const page = (category: string) => `<html><main data-category-page="${category}"></main></html>`

  it('saves each finished category page under its value', async () => {
    const dir = root()
    const saved = await exportCategoryPages(['zupy', 'ciasta'], async (c: string) => ({ status: 200, html: page(c) }), dir)
    expect(saved).toEqual(['zupy', 'ciasta'])
    expect(readFileSync(join(dir, 'public/przepisy/zupy.html'), 'utf8')).toBe(page('zupy'))
    rmSync(dir, { recursive: true })
  })

  it('leaves on the Worker an error page, another page, a cut-off page and a failed request', async () => {
    const dir = root()
    const pages: Record<string, { status: number; html: string }> = {
      zupy: { status: 500, html: page('zupy') },
      ciasta: { status: 200, html: page('obiady') },
      salatki: { status: 200, html: page('salatki').replace('</html>', '') },
      obiady: { status: 200, html: page('obiady') },
    }
    const fetchPage = async (c: string) => {
      if (c === 'napoje') throw new Error('refused')
      return pages[c]
    }
    expect(await exportCategoryPages(['zupy', 'ciasta', 'salatki', 'napoje', 'obiady'], fetchPage, dir)).toEqual(['obiady'])
    expect(readdirSync(join(dir, 'public/przepisy'))).toEqual(['obiady.html'])
    rmSync(dir, { recursive: true })
  })

  it('removes the files of an earlier build', async () => {
    const dir = root()
    mkdirSync(join(dir, 'public/przepisy'))
    writeFileSync(join(dir, 'public/przepisy/stara.html'), 'old')
    expect(await exportCategoryPages([], async () => null, dir)).toEqual([])
    expect(existsSync(join(dir, 'public/przepisy'))).toBe(false)
    rmSync(dir, { recursive: true })
  })
})

describe('exportProfilePages', () => {
  const root = () => {
    const dir = mkdtempSync(join(tmpdir(), 'profile-files-'))
    mkdirSync(join(dir, 'public'))
    return dir
  }
  const page = (username: string) => `<html><main data-profile-page="${username}"></main></html>`

  it('saves each finished profile under its username', async () => {
    const dir = root()
    const saved = await exportProfilePages(['tola', 'uzytkownik-4'], async (u: string) => ({ status: 200, html: page(u) }), dir)
    expect(saved).toEqual(['tola', 'uzytkownik-4'])
    expect(readFileSync(join(dir, 'public/u/uzytkownik-4.html'), 'utf8')).toBe(page('uzytkownik-4'))
    rmSync(dir, { recursive: true })
  })

  it('leaves on the Worker an error page, another profile, a cut-off page and a failed request', async () => {
    const dir = root()
    const pages: Record<string, { status: number; html: string }> = {
      // The page of the outage that started #783: a 500 for every profile.
      tola: { status: 500, html: page('tola') },
      ala: { status: 200, html: page('ola') },
      ela: { status: 200, html: page('ela').replace('</html>', '') },
      ola: { status: 200, html: page('ola') },
    }
    const fetchPage = async (u: string) => {
      if (u === 'ula') throw new Error('refused')
      return pages[u]
    }
    expect(await exportProfilePages(['tola', 'ala', 'ela', 'ula', 'ola'], fetchPage, dir)).toEqual(['ola'])
    expect(readdirSync(join(dir, 'public/u'))).toEqual(['ola.html'])
    rmSync(dir, { recursive: true })
  })

  it('removes the files of an earlier build', async () => {
    const dir = root()
    mkdirSync(join(dir, 'public/u'))
    writeFileSync(join(dir, 'public/u/dawna.html'), 'old')
    expect(await exportProfilePages([], async () => null, dir)).toEqual([])
    expect(existsSync(join(dir, 'public/u'))).toBe(false)
    rmSync(dir, { recursive: true })
  })
})

describe('profileNames', () => {
  it('lists each person with a public recipe once, skipping deleted accounts', () => {
    const rows = [{ author_username: 'tola' }, { author_username: null }, { author_username: 'uzytkownik-4' }, { author_username: 'tola' }]
    expect(profileNames(rows)).toEqual(['tola', 'uzytkownik-4'])
  })

  it('drops a name that is not a generated username, so it never becomes a path', () => {
    expect(profileNames([{ author_username: '../sitemap' }, { author_username: 'Ala' }, { author_username: 'a b' }, {}])).toEqual([])
  })

  it('agrees with isUsernameShape, which the page checks before it reads a profile', () => {
    for (const name of ['tola', 'uzytkownik-4', 'a-b-c', 'a--b', '-a', 'a-', 'ąę', 'A', '']) {
      expect(profileNames([{ author_username: name }]).length === 1, name).toBe(isUsernameShape(name))
    }
  })
})

describe('exportSitemap', () => {
  const root = () => {
    const dir = mkdtempSync(join(tmpdir(), 'sitemap-file-'))
    mkdirSync(join(dir, 'public'))
    return dir
  }
  const loc = (path: string) => `<url><loc>https://zapiszprzepis.pl${path}</loc><lastmod>2026-11-09T10:00:00.000Z</lastmod></url>`
  const xml = (...paths: string[]) => `<?xml version="1.0" encoding="UTF-8"?><urlset>${paths.map(loc).join('')}</urlset>`

  it('saves the sitemap as the route wrote it and counts its recipes', async () => {
    const dir = root()
    const sitemap = xml('/', '/przepisy/zupy', '/przepis/sernik', '/przepis/piernik', '/u/ania')
    expect(await exportSitemap(async () => ({ status: 200, html: sitemap }), dir)).toBe(2)
    expect(readFileSync(join(dir, 'public/sitemap.xml'), 'utf8')).toBe(sitemap)
    rmSync(dir, { recursive: true })
  })

  it.each([
    // What the route answers when the database read fails: the pages it knows without it.
    ['a sitemap without recipes', async () => ({ status: 200, html: xml('/', '/przepisy/zupy', '/regulamin') })],
    ['an error', async () => ({ status: 500, html: xml('/przepis/sernik') })],
    ['a cut-off sitemap', async () => ({ status: 200, html: '<urlset><url><loc>https://zapiszprzepis.pl/przepis/sernik</loc>' })],
    ['no answer', async () => Promise.reject(new Error('down'))],
  ])('saves no file after %s', async (_name, fetchPage) => {
    const dir = root()
    expect(await exportSitemap(fetchPage, dir)).toBe(0)
    expect(existsSync(join(dir, 'public/sitemap.xml'))).toBe(false)
    rmSync(dir, { recursive: true })
  })

  it('counts a recipe listed twice once', () => {
    expect(sitemapRecipeCount(xml('/przepis/sernik', '/przepis/sernik', '/przepisy/ciasta'))).toBe(1)
  })

  it('clearSitemap removes the file an earlier build left, and is quiet without one', () => {
    const dir = root()
    writeFileSync(join(dir, 'public/sitemap.xml'), 'old')
    clearSitemap(dir)
    clearSitemap(dir)
    expect(existsSync(join(dir, 'public/sitemap.xml'))).toBe(false)
    rmSync(dir, { recursive: true })
  })
})

describe('sitemapShortfall', () => {
  it('fails the build when the sitemap lists no recipes (from 2026-11-11 production listed 17 URLs, none a recipe)', () => {
    expect(sitemapShortfall('all', 0, 932)).toMatch(/only 0 of 932/)
  })

  it('fails the build when the sitemap lists under nine recipes in ten', () => {
    expect(sitemapShortfall('all', 89, 100)).toMatch(/89 of 100/)
  })

  it('ships a sitemap that lists nine in ten or more', () => {
    expect(sitemapShortfall('all', 90, 100)).toBeNull()
    expect(sitemapShortfall('all', 932, 932)).toBeNull()
  })

  it('never fails a build that lists slugs itself, [] included', () => {
    expect(sitemapShortfall([], 0, 0)).toBeNull()
    expect(sitemapShortfall(['a', 'b'], 0, 2)).toBeNull()
  })
})

describe('warsawDay', () => {
  it('rolls over at Polish midnight, not UTC', () => {
    expect(warsawDay(new Date('2026-11-06T22:59:00Z'))).toBe('2026-11-06')
    expect(warsawDay(new Date('2026-11-06T23:00:00Z'))).toBe('2026-11-07')
  })
})

describe('scripts/recipe-files.json', () => {
  it('lists each recipe once, as a slug that is safe in a file name', () => {
    const listed: string[] | 'all' = JSON.parse(readFileSync('scripts/recipe-files.json', 'utf8'))
    const slugs = listed === 'all' ? [] : listed
    expect(new Set(slugs).size).toBe(slugs.length)
    for (const slug of slugs) expect(slug).toMatch(/^[a-z0-9-]+$/)
  })
})

describe('versionToSave', () => {
  it('keeps the version when one recipe in a hundred is missing, or none are', () => {
    expect(versionToSave(7, 99, 100)).toBe(7)
    expect(versionToSave(7, 0, 0)).toBe(7)
  })

  it('saves no version after a short export, so the cron asks again', () => {
    expect(versionToSave(7, 98, 100)).toBeNull()
  })
})

describe('exportShortfall', () => {
  it('fails the build when the database lists no recipes (2026-11-11: a Supabase outage shipped none)', () => {
    expect(exportShortfall('all', 0, 0)).toMatch(/no public recipes/)
  })

  it('fails the build when most recipes did not export', () => {
    expect(exportShortfall('all', 89, 100)).toMatch(/89 of 100/)
  })

  it('ships when nine in ten or more exported', () => {
    expect(exportShortfall('all', 90, 100)).toBeNull()
    expect(exportShortfall('all', 932, 932)).toBeNull()
  })

  it('never fails a build that lists slugs itself, [] included', () => {
    expect(exportShortfall([], 0, 0)).toBeNull()
    expect(exportShortfall(['a', 'b'], 0, 2)).toBeNull()
  })
})

describe('exportRecipeFiles', () => {
  const roots: string[] = []
  afterEach(() => roots.splice(0).forEach((root) => rmSync(root, { recursive: true, force: true })))

  function project() {
    const root = mkdtempSync(join(tmpdir(), 'recipe-files-'))
    roots.push(root)
    return root
  }

  it('saves a finished page under its slug', async () => {
    const root = project()
    expect(await exportRecipeFiles(['sernik'], async () => ({ status: 200, html: PAGE }), { root })).toEqual(['sernik'])
    expect(readFileSync(join(root, 'public/przepis/sernik.html'), 'utf8')).toBe(PAGE)
  })

  it('leaves on the Worker a missing recipe, a redirect, a cut-off page and a failed request', async () => {
    const root = project()
    const pages: Record<string, { status: number; html: string }> = {
      brak: { status: 404, html: PAGE },
      scalony: { status: 308, html: '' },
      uciety: { status: 200, html: PAGE.replace('</html>', '') },
      nieudany: { status: 200, html: '<html><body>Coś poszło nie tak</body></html>' },
      sernik: { status: 200, html: PAGE },
    }
    const fetchPage = async (slug: string) => {
      if (slug === 'blad') throw new Error('refused')
      return pages[slug]
    }
    expect(await exportRecipeFiles(['brak', 'scalony', 'uciety', 'nieudany', 'blad', 'sernik'], fetchPage, { root })).toEqual(['sernik'])
    expect(readdirSync(join(root, 'public/przepis'))).toEqual(['sernik.html'])
  })

  it('stops at the deadline and leaves the rest on the Worker', async () => {
    const root = project()
    const slugs = Array.from({ length: 50 }, (_, i) => `przepis-${i}`)
    expect(await exportRecipeFiles(slugs, async () => ({ status: 200, html: PAGE }), { root, deadline: Date.now() - 1 })).toEqual([])
  })

  it('saves every recipe when more arrive than run at once', async () => {
    const root = project()
    const slugs = Array.from({ length: 50 }, (_, i) => `przepis-${i}`)
    const exported = await exportRecipeFiles(slugs, async () => ({ status: 200, html: PAGE }), { root })
    expect(exported.sort()).toEqual([...slugs].sort())
  })

  it('leaves no data cache behind, or OpenNext would upload it to R2', () => {
    const root = project()
    mkdirSync(join(root, '.next/cache/fetch-cache'), { recursive: true })
    clearDataCache(root)
    expect(existsSync(join(root, '.next/cache/fetch-cache'))).toBe(false)
  })

  it('removes the files of an earlier build', async () => {
    const root = project()
    mkdirSync(join(root, 'public/przepis'), { recursive: true })
    writeFileSync(join(root, 'public/przepis/stary.html'), 'stary')
    expect(await exportRecipeFiles([], async () => null, { root })).toEqual([])
    expect(existsSync(join(root, 'public/przepis'))).toBe(false)
  })

  it('runs afterSave for each saved recipe, and for no other', async () => {
    const root = project()
    const saved: string[] = []
    const fetchPage = async (slug: string) => ({ status: slug === 'brak' ? 404 : 200, html: PAGE })
    await exportRecipeFiles(['sernik', 'brak'], fetchPage, {
      root,
      afterSave: async (slug: string) => {
        // The page is on disk before its payload is asked for.
        expect(existsSync(join(root, `public/przepis/${slug}.html`))).toBe(true)
        saved.push(slug)
      },
    })
    expect(saved).toEqual(['sernik'])
  })
})

describe('savePayload', () => {
  const roots: string[] = []
  afterEach(() => roots.splice(0).forEach((root) => rmSync(root, { recursive: true, force: true })))

  function project() {
    const root = mkdtempSync(join(tmpdir(), 'rsc-files-'))
    roots.push(root)
    return root
  }

  const BUILD = 'build-1'
  const BODY = `0:{"b":"${BUILD}","q":""}\n1:"$Sreact.fragment"\n`
  const answer = (over: Partial<{ status: number; path: string; type: string; body: string }> = {}) => async (path: string) => ({
    status: 200,
    path,
    type: 'text/x-component',
    body: BODY,
    ...over,
  })

  it('saves the payload of each kind of page where the browser asks for it', async () => {
    const root = project()
    const files: Record<string, string> = {
      '/': 'index.txt',
      '/szukaj': 'szukaj.txt',
      '/przepis/sernik': 'przepis/sernik.txt',
      '/przepisy/ciasta': 'przepisy/ciasta.txt',
      '/u/ania': 'u/ania.txt',
    }
    for (const [path, file] of Object.entries(files)) {
      expect(await savePayload(path, answer(), BUILD, root), path).toBe(true)
      expect(readFileSync(join(root, 'public/_rsc', file), 'utf8'), path).toBe(BODY)
    }
  })

  it('asks for the page it was given', async () => {
    const root = project()
    const asked: string[] = []
    await savePayload('/przepis/sernik', async (path: string) => (asked.push(path), answer()(path)), BUILD, root)
    expect(asked).toEqual(['/przepis/sernik'])
  })

  it.each([
    ['a missing page', { status: 404 }],
    ['a page in place of the payload', { type: 'text/html; charset=utf-8', body: '<html></html>\n' }],
    ['a cut-off answer', { body: BODY.slice(0, -1) }],
    ['a render that threw half way', { body: `${BODY}7:E{"digest":"123"}\n` }],
    ['an error row right after a text row', { body: `${BODY}5:T8,zażół7:E{"digest":"123"}\n` }],
    ['a redirect to another page', { path: '/przepis/sernik-krolewski' }],
    ['the payload of another build', { body: BODY.replace(BUILD, 'build-0') }],
  ])('saves nothing for %s', async (_name, over) => {
    const root = project()
    expect(await savePayload('/przepis/sernik', answer(over), BUILD, root)).toBe(false)
    expect(existsSync(join(root, 'public/_rsc'))).toBe(false)
  })

  it('keeps a payload whose text only looks like an error row', async () => {
    const root = project()
    const text = 'a\n7:E{"x":1}\n'
    const body = `${BODY}5:T${Buffer.byteLength(text).toString(16)},${text}6:"ok"\n`
    expect(hasErrorRow(body)).toBe(false)
    expect(await savePayload('/przepis/sernik', answer({ body }), BUILD, root)).toBe(true)
  })

  it('reports clearly fewer payloads than pages, and nothing for a few misses', () => {
    expect(payloadShortfall(950, 951)).toBeNull()
    expect(payloadShortfall(900, 951)).toBeNull()
    expect(payloadShortfall(0, 951)).toContain('only 0 RSC payloads for 951 saved pages')
    expect(payloadShortfall(800, 951)).toContain('only 800')
  })

  it('saves nothing for a failed request, or for a path that is no saved page', async () => {
    const root = project()
    const refused = async () => {
      throw new Error('refused')
    }
    expect(await savePayload('/przepis/sernik', refused, BUILD, root)).toBe(false)
    expect(await savePayload('/przepis/../../.env', answer(), BUILD, root)).toBe(false)
    expect(await savePayload('/ulubione', answer(), BUILD, root)).toBe(false)
    expect(existsSync(join(root, 'public/_rsc'))).toBe(false)
  })

  it('clearPayloads removes the payloads of an earlier build, and is quiet without any', () => {
    const root = project()
    mkdirSync(join(root, 'public/_rsc/przepis'), { recursive: true })
    writeFileSync(join(root, 'public/_rsc/przepis/stary.txt'), 'stary')
    clearPayloads(root)
    expect(existsSync(join(root, 'public/_rsc'))).toBe(false)
    expect(() => clearPayloads(root)).not.toThrow()
  })
})
