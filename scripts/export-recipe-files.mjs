// Runs after `next build`: opens recipes on the freshly built server and saves them in public/,
// which OpenNext copies to the Worker's static assets. /przepis/{slug} then finds
// przepis/{slug}.html and never starts the Worker. One recipe that fails stays on the Worker.
// /sitemap.xml is saved the same way, so it lists the recipes this build read, and so are the
// category lists and the public profiles /u/{username}.
// Each saved page also gets its RSC payload under public/_rsc/, which an in-app link reads in
// place of the page's own address (#740, src/lib/rsc-files.ts).
// recipe-files.json is a list of slugs, or "all" for every public recipe; [] serves every
// recipe and /szukaj from the Worker again.
//
// When the export as a whole fails (the recipe list cannot be read, or most recipes do not
// export), the build fails, so the last good version stays live. 2026-11-11: a build during a
// Supabase outage (402, quota) skipped the export and shipped a version without recipe files;
// the Worker could not render them either, so every recipe answered 404.
//
// Not generateStaticParams: on a static route a slug outside the list that reads the session
// answers 500. A saved page is the same stream a live one is: the skeleton from loading.tsx,
// then the content and the inline script that swaps it in, so it needs JavaScript like today.
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'

const PORT = 3977
// 925 recipes took 34 s at 8 in parallel on a laptop; one at a time is about 4 minutes.
const PARALLEL = 8
// A build may run 20 minutes. Recipes left when this runs out stay on the Worker.
const TIME_LIMIT_MS = 10 * 60_000
const PAGE_SIZE = 1000
// One recipe that never exports must not cost 12 builds a day; an outage or the time limit must.
const COMPLETE_SHARE = 0.99
// Below this share the build fails instead of shipping most recipes without a file.
const MIN_SHARE = 0.9

// The status is sent before the page is rendered, so a page that failed half way is still a 200.
// The recipe's structured data is written only once the recipe has been read.
const isRecipePage = (html) => html.includes('"@type":"Recipe"') && html.includes('</html>')

/**
 * `afterSave(slug)` runs once a recipe's file is written, before the next recipe is read: the
 * payload is saved there, seconds after the page, so both hold the same reading of the recipe.
 *
 * @param {string[]} slugs
 * @param {(slug: string) => Promise<{ status: number, html: string } | null | undefined>} fetchPage
 * @param {{ root?: string, deadline?: number, afterSave?: (slug: string) => unknown }} [options]
 */
export async function exportRecipeFiles(slugs, fetchPage, { root = process.cwd(), deadline = Infinity, afterSave } = {}) {
  const to = join(root, 'public/przepis')
  rmSync(to, { recursive: true, force: true })
  const exported = []
  const queue = [...slugs]
  async function work() {
    while (queue.length > 0 && Date.now() < deadline) {
      const slug = queue.shift()
      const page = await fetchPage(slug).catch(() => null)
      if (page?.status !== 200 || !isRecipePage(page.html)) continue
      mkdirSync(to, { recursive: true })
      writeFileSync(join(to, `${slug}.html`), page.html)
      exported.push(slug)
      await afterSave?.(slug)
    }
  }
  await Promise.all(Array.from({ length: PARALLEL }, work))
  return exported
}

/**
 * /szukaj reads the query in the browser, so one file serves every search. A page that failed
 * leaves no file, and the Worker answers as before.
 */
export async function exportSearchPage(fetchPage, root = process.cwd()) {
  const file = join(root, 'public/szukaj.html')
  rmSync(file, { force: true })
  const page = await fetchPage().catch(() => null)
  if (page?.status !== 200 || !page.html.includes('Szukaj przepisu') || !page.html.includes('</html>')) return false
  writeFileSync(file, page.html)
  return true
}

/**
 * The home page reads neither the session nor the URL, so one file serves everyone. A page that
 * failed leaves no file, and the Worker answers as before. „Przepis dnia” is frozen in the file,
 * so the file records its day (see writeContentVersion) and the cron asks for a build after
 * Polish midnight.
 */
export async function exportHomePage(fetchPage, root = process.cwd()) {
  const file = join(root, 'public/index.html')
  rmSync(file, { force: true })
  const page = await fetchPage().catch(() => null)
  if (page?.status !== 200 || !page.html.includes('"@type":"WebSite"') || !page.html.includes('</html>')) return false
  writeFileSync(file, page.html)
  return true
}

/**
 * The category values, read from RECIPE_CATEGORIES in src/lib/recipe-categories.ts (this
 * script cannot import TypeScript); recipe-files.test.ts checks the two lists agree.
 */
export function recipeCategories(source = readFileSync('src/lib/recipe-categories.ts', 'utf8')) {
  const start = source.indexOf('export const RECIPE_CATEGORIES')
  // The list ends at the first line that is just `]` (the type has a `[]` of its own).
  const block = source.slice(start, source.indexOf('\n]', start))
  return [...block.matchAll(/value: '([a-z0-9-]+)'/g)].map((match) => match[1])
}

/**
 * Category lists hold every card of the category and filter `?tag=` / `?strona=` in the
 * browser, so one file serves every variant of the address (#739). The page marks itself
 * with `data-category-page="{category}"`, so a wrong or error page is never saved. A
 * category that failed leaves no file, and the Worker answers as before.
 */
export function exportCategoryPages(categories, fetchPage, root = process.cwd()) {
  return exportMarkedPages(join(root, 'public/przepisy'), 'data-category-page', categories, fetchPage)
}

/**
 * Saves `{name}.html` in `to` for each page that finished and carries `{marker}="{name}"`, after
 * removing the files of an earlier build. Returns the names saved.
 */
async function exportMarkedPages(to, marker, names, fetchPage) {
  rmSync(to, { recursive: true, force: true })
  const saved = []
  for (const name of names) {
    const page = await fetchPage(name).catch(() => null)
    if (page?.status !== 200 || !page.html.includes(`${marker}="${name}"`) || !page.html.includes('</html>')) continue
    mkdirSync(to, { recursive: true })
    writeFileSync(join(to, `${name}.html`), page.html)
    saved.push(name)
  }
  return saved
}

// The shape of a generated username (isUsernameShape in src/lib/public-profile.ts): safe in a file name.
const USERNAME_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

// The pages that get a payload: the same list as FILE_BACKED in src/lib/rsc-files.ts.
const PAYLOAD_PAGE_RE = /^\/(?:szukaj|(?:przepis|przepisy|u)\/[a-z0-9]+(?:-[a-z0-9]+)*)?$/

/**
 * Where a page's RSC payload is saved under public/, or null for a page that gets none. The
 * browser asks for the same path (rscFilePath in src/lib/rsc-files.ts; rsc-files.test.ts keeps
 * the two equal). `.txt` because static assets then send text/plain, which Cloudflare compresses.
 */
export const rscFile = (path) => (PAYLOAD_PAGE_RE.test(path) ? `_rsc${path === '/' ? '/index' : path}.txt` : null)

/** Removes the payloads of an earlier build. */
export function clearPayloads(root = process.cwd()) {
  rmSync(join(root, 'public/_rsc'), { recursive: true, force: true })
}

/**
 * True when the answer holds an error row (`3:E{"digest":…}`), which a render that threw half
 * way leaves. Rows are `{id}:{tag}…` and end with a line break, except a text row
 * (`{id}:T{bytes in hex},` and that many bytes), which the next row follows on the same line.
 */
export function hasErrorRow(body) {
  const bytes = Buffer.from(body)
  let at = 0
  while (at < bytes.length) {
    const colon = bytes.indexOf(':', at)
    if (colon < 0) return false
    const tag = String.fromCharCode(bytes[colon + 1])
    if (tag === 'E') return true
    const comma = tag === 'T' ? bytes.indexOf(',', colon) : -1
    const length = comma < 0 ? NaN : parseInt(bytes.toString('latin1', colon + 2, comma), 16)
    const end = Number.isNaN(length) ? bytes.indexOf('\n', colon) : comma + length
    if (end < 0) return false
    at = end + 1
  }
  return false
}

// A whole answer of this build for this very page: the last row ends with a line break, the
// first row names the build, no row is an error, and no redirect led to another page (a recipe
// merged between the two requests would save the other recipe's payload under this address).
const isPayload = (page, path, buildId) =>
  page?.status === 200 &&
  page.path === path &&
  page.type.startsWith('text/x-component') &&
  page.body.endsWith('\n') &&
  page.body.includes(`"b":"${buildId}"`) &&
  !hasErrorRow(page.body)

/**
 * What to shout when clearly fewer payloads than pages were saved, or null. The build goes on:
 * every link still works, but each click on a page without a payload costs one more Worker
 * request (the 404), and after a Next.js update that changes the answer it would be every click.
 */
export function payloadShortfall(payloads, pages) {
  if (payloads >= pages * MIN_SHARE) return null
  return `only ${payloads} RSC payloads for ${pages} saved pages: links to the others ask the Worker (isPayload in scripts/export-recipe-files.mjs no longer matches the answer?)`
}

/**
 * Saves the RSC payload of a page that was just saved as HTML. A payload that failed leaves no
 * file: the link then asks the Worker, as it does for a recipe added after the build.
 */
export async function savePayload(path, fetchPayload, buildId, root = process.cwd()) {
  const name = rscFile(path)
  if (!name) return false
  const page = await fetchPayload(path).catch(() => null)
  if (!isPayload(page, path, buildId)) return false
  const file = join(root, 'public', name)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, page.body)
  return true
}

/** The people with a public recipe, each once: the profiles the sitemap lists. */
export function profileNames(rows) {
  return [...new Set(rows.map((row) => row.author_username))].filter((name) => typeof name === 'string' && USERNAME_RE.test(name))
}

/**
 * Public profiles hold every card of the person and filter `?kategoria=` / `?strona=` in the
 * browser, and read the session there too, so one file serves every variant of the address and
 * every reader (#783). Before that the page read the database on each visit: with Supabase
 * restricted (402, from 2026-11-11) every profile answered 500. The page marks itself with
 * `data-profile-page="{username}"`, so a wrong or error page is never saved. A profile that
 * failed leaves no file, and the Worker answers as before.
 */
export function exportProfilePages(usernames, fetchPage, root = process.cwd()) {
  return exportMarkedPages(join(root, 'public/u'), 'data-profile-page', usernames, fetchPage)
}

/** How many different recipe pages a sitemap lists. */
export const sitemapRecipeCount = (xml) => new Set(xml.match(/<loc>[^<]*\/przepis\/[^<]+<\/loc>/g)).size

const sitemapFile = (root) => join(root, 'public/sitemap.xml')

/**
 * Before the server starts: `next start` lists public/ once, and a sitemap.xml left there by an
 * earlier build would be served in place of the route, then saved again as if it were new.
 */
export function clearSitemap(root = process.cwd()) {
  rmSync(sitemapFile(root), { force: true })
}

/**
 * /sitemap.xml as a file, so it holds the recipes this build read and no longer depends on the
 * database answering when a crawler asks. The route reads the database on each request and
 * falls back to the pages it knows without it: from 2026-11-11, with Supabase restricted (402),
 * production listed 17 URLs and no recipe. Returns the number of recipes listed; a sitemap
 * without any leaves no file (see sitemapShortfall).
 */
export async function exportSitemap(fetchPage, root = process.cwd()) {
  const page = await fetchPage().catch(() => null)
  const recipes = page?.status === 200 && page.html.includes('</urlset>') ? sitemapRecipeCount(page.html) : 0
  if (recipes > 0) writeFileSync(sitemapFile(root), page.html)
  return recipes
}

/** The Europe/Warsaw civil day as YYYY-MM-DD; the same key as warsawDayKey in src/lib/recipe-of-the-day.ts. */
export const warsawDay = (date = new Date()) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Warsaw', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date)

/** Every read the export makes lands here, and OpenNext uploads all of it to R2 on each deploy. */
export function clearDataCache(root = process.cwd()) {
  rmSync(join(root, '.next/cache/fetch-cache'), { recursive: true, force: true })
}

/** A short export saves no version, so the cron asks for another build, within its daily limit. */
export function versionToSave(version, exported, total) {
  return exported >= total * COMPLETE_SHARE ? version : null
}

/**
 * Why this export must fail the build, or null when it may ship. Only for "all": a short list
 * of slugs (a pilot, or [] to go back to the Worker) may export nothing.
 */
export function exportShortfall(listed, exported, total) {
  if (listed !== 'all') return null
  if (total === 0) return 'the database lists no public recipes'
  return exported >= total * MIN_SHARE ? null : `only ${exported} of ${total} recipes exported`
}

/**
 * Why this sitemap must fail the build, or null when it may ship. `total` counts different
 * slugs, as the sitemap lists each once. Only for "all", like exportShortfall.
 */
export function sitemapShortfall(listed, recipes, total) {
  if (listed !== 'all') return null
  return recipes >= total * MIN_SHARE ? null : `the sitemap lists only ${recipes} of ${total} recipes`
}

/**
 * Which content the saved pages hold. The Worker's cron compares it with the database. `day` is
 * the Warsaw day of the saved home page, or null when there is none: the cron then has no daily
 * rebuild to ask for.
 */
export function writeContentVersion(version, day = null, root = process.cwd()) {
  writeFileSync(join(root, 'public/recipe-files-version.json'), JSON.stringify({ version, day }))
}

function supabase() {
  // `next build` reads .env.production for itself only; this script runs afterwards in a clean shell.
  for (const file of ['.env.local', '.env.production']) {
    if (!process.env.NEXT_PUBLIC_SUPABASE_URL && existsSync(file)) process.loadEnvFile(file)
  }
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  return { url: process.env.NEXT_PUBLIC_SUPABASE_URL, headers: { apikey: key, Authorization: `Bearer ${key}` } }
}

/** Every public recipe: its slug and the username of the person who added it. */
async function publicRecipes() {
  const { url, headers } = supabase()
  const recipes = []
  for (;;) {
    const query = `select=slug,author_username&order=id.asc&limit=${PAGE_SIZE}&offset=${recipes.length}`
    const response = await fetch(`${url}/rest/v1/public_recipes?${query}`, { headers })
    if (!response.ok) throw new Error(`recipe list: ${response.status}`)
    const rows = await response.json()
    recipes.push(...rows)
    if (rows.length < PAGE_SIZE) return recipes
  }
}

/** Read before the pages, so a change made during the export asks for one more build. */
async function contentVersion() {
  const { url, headers } = supabase()
  const response = await fetch(`${url}/rest/v1/rpc/recipe_content_version`, { method: 'POST', headers })
  return response.ok ? response.json() : null
}

async function waitForServer() {
  for (let i = 0; i < 60; i++) {
    const up = await fetch(`http://localhost:${PORT}/robots.txt`).catch(() => null)
    if (up) return
    await new Promise((resolve) => setTimeout(resolve, 500))
  }
  throw new Error('the server did not start')
}

async function main() {
  const listed = JSON.parse(readFileSync('scripts/recipe-files.json', 'utf8'))
  const version = await contentVersion().catch(() => null)
  // A short list of slugs (a pilot) reads no recipes, so it saves no profiles either.
  const recipes = listed === 'all' ? await publicRecipes() : []
  const slugs = listed === 'all' ? recipes.map((recipe) => recipe.slug) : listed
  const day = warsawDay()
  if (listed === 'all' && slugs.length === 0) throw new Error(exportShortfall(listed, 0, 0))
  const { exported, home, sitemap } = slugs.length === 0 ? await clearFiles() : await exportFromServer(slugs, profileNames(recipes))
  const shortfall =
    exportShortfall(listed, exported.length, slugs.length) ?? sitemapShortfall(listed, sitemap, new Set(slugs).size)
  if (shortfall) throw new Error(shortfall)
  writeContentVersion(versionToSave(version, exported.length, slugs.length), home ? day : null)
  return exported
}

async function clearFiles() {
  await exportSearchPage(async () => null)
  await exportHomePage(async () => null)
  await exportCategoryPages([], async () => null)
  await exportProfilePages([], async () => null)
  clearSitemap()
  clearPayloads()
  return { exported: await exportRecipeFiles([]), home: false, sitemap: 0 }
}

async function exportFromServer(slugs, usernames) {
  // A build cache could bring back the last build's entries, with the old recipes in them.
  clearDataCache()
  clearSitemap()
  clearPayloads()
  const buildId = readFileSync('.next/BUILD_ID', 'utf8').trim()
  const server = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-p', String(PORT)], { stdio: 'inherit' })
  try {
    await waitForServer()
    const open = async (path) => {
      const response = await fetch(`http://localhost:${PORT}${path}`, { redirect: 'manual' })
      return { status: response.status, html: await response.text() }
    }
    // Without the router's state tree the answer holds the whole page, which fits any page the
    // reader comes from. Next first redirects to the address with the `_rsc` value it expects.
    const openPayload = async (path) => {
      const response = await fetch(`http://localhost:${PORT}${path}`, { headers: { RSC: '1' } })
      return {
        status: response.status,
        path: new URL(response.url).pathname,
        type: response.headers.get('content-type') ?? '',
        body: await response.text(),
      }
    }
    let payloads = 0
    const payload = async (path) => {
      if (await savePayload(path, openPayload, buildId)) payloads++
    }
    if (await exportSearchPage(() => open('/szukaj'))) await payload('/szukaj')
    else console.error('[recipe-files] /szukaj stays on the Worker')
    const home = await exportHomePage(() => open('/'))
    if (home) await payload('/')
    else console.error('[recipe-files] / stays on the Worker')
    const categories = recipeCategories()
    const savedCategories = await exportCategoryPages(categories, (category) => open(`/przepisy/${category}`))
    for (const category of savedCategories) await payload(`/przepisy/${category}`)
    const missed = categories.filter((category) => !savedCategories.includes(category))
    if (missed.length > 0) console.error(`[recipe-files] categories stay on the Worker: ${missed.join(', ')}`)
    const savedProfiles = await exportProfilePages(usernames, (username) => open(`/u/${username}`))
    for (const username of savedProfiles) await payload(`/u/${username}`)
    const missedProfiles = usernames.filter((username) => !savedProfiles.includes(username))
    if (missedProfiles.length > 0) console.error(`[recipe-files] profiles stay on the Worker: ${missedProfiles.join(', ')}`)
    else console.log(`[recipe-files] ${savedProfiles.length} profiles saved`)
    const exported = await exportRecipeFiles(slugs, (slug) => open(`/przepis/${slug}`), {
      deadline: Date.now() + TIME_LIMIT_MS,
      afterSave: (slug) => payload(`/przepis/${slug}`),
    })
    const pages = 1 + (home ? 1 : 0) + savedCategories.length + savedProfiles.length + exported.length
    console.log(`[recipe-files] ${payloads} RSC payloads saved for ${pages} pages`)
    const shortfall = payloadShortfall(payloads, pages)
    if (shortfall) console.error(`[recipe-files] WARNING: ${shortfall}`)
    // Last: the route's answer is the list as it is now, after every page above was read.
    const sitemap = await exportSitemap(() => open('/sitemap.xml'))
    if (sitemap === 0) console.error('[recipe-files] /sitemap.xml lists no recipes, so it stays on the Worker')
    else console.log(`[recipe-files] sitemap.xml saved with ${sitemap} recipes`)
    return { exported, home, sitemap }
  } finally {
    server.kill()
    clearDataCache()
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  if (process.env.RECIPE_FILES_EXPORT === 'skip') {
    // Only for builds that are measured, never deployed (CI): no files, recipes stay on the Worker.
    console.log('[recipe-files] RECIPE_FILES_EXPORT=skip: no recipe files in this build')
    process.exit()
  }
  main()
    .then((exported) => console.log(`[recipe-files] ${exported.length} recipes exported as static files`))
    .catch((error) => {
      // Fails the build: Workers Builds then deploys nothing, and the last good version stays live.
      console.error('[recipe-files] export failed, stopping the build:', error.message)
      process.exitCode = 1
    })
    .finally(() => process.exit())
}
