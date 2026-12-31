import { expect, test, type Page } from '@playwright/test'

/**
 * Links between pages saved as files (#740). On production the HTML of a category and its RSC
 * payload are files rendered without a query, so a link to the same category with another
 * query changes nothing the router can see: the list has to follow the address on its own.
 *
 * `next start` has no files, so this stands in for Cloudflare's asset layer: the page's address
 * answers with its HTML whatever the query and the headers say, and `/_rsc/{page}.txt` answers
 * with the payload rendered without a query. Guest-only and read-only.
 *
 * Needs a production server (the fetch wrapper is off in `next dev`):
 *   pnpm build && E2E_PORT=7733 pnpm exec next start -p 7733
 *   E2E_PORT=7733 pnpm test:saved-pages
 */

const SAVED = /^\/przepisy\/[a-z0-9-]+$/

async function serveAsFiles(page: Page) {
  const html = new Map<string, string>()
  await page.route(
    (url) => SAVED.test(url.pathname) || url.pathname.startsWith('/_rsc/'),
    async (route) => {
      const { pathname } = new URL(route.request().url())
      const payload = pathname.match(/^\/_rsc(\/.+)\.txt$/)
      if (payload) {
        if (!SAVED.test(payload[1])) return route.fulfill({ status: 404, contentType: 'text/plain', body: 'Not found' })
        const answer = await page.request.get(payload[1], { headers: { RSC: '1' } })
        return route.fulfill({ status: 200, contentType: 'text/plain; charset=utf-8', body: await answer.text() })
      }
      if (!html.has(pathname)) html.set(pathname, await (await page.request.get(pathname)).text())
      return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: html.get(pathname) })
    },
  )
}

const cards = (page: Page) => page.locator('main ol > li[id^="wynik-"]')
const summary = (page: Page) => page.locator('main p[role="status"]')

/** The address of the first tag chip of the category, and the summary of the bare list. */
async function firstTag(page: Page, category: string) {
  await page.goto(`/przepisy/${category}`)
  await expect(summary(page)).toContainText('Wszystkie:')
  const href = await page.locator(`main a[href^="/przepisy/${category}?tag="]`).first().getAttribute('href')
  if (!href) throw new Error(`no tag chip on /przepisy/${category}`)
  return { href, all: await summary(page).innerText(), count: await cards(page).count() }
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await serveAsFiles(page)
})

test('the category link in the bar clears a tag filter without a reload', async ({ page }) => {
  const bare = await firstTag(page, 'ciasta')
  await page.goto(bare.href)
  await expect(summary(page)).not.toContainText('Wszystkie:')
  await page.evaluate(() => Object.assign(window, { __kept: true }))

  await page.locator('a[href="/przepisy/ciasta"]:visible').first().click()

  await expect(page).toHaveURL(/\/przepisy\/ciasta$/)
  await expect(summary(page)).toHaveText(bare.all)
  await expect(cards(page)).toHaveCount(bare.count)
  expect(await page.evaluate(() => '__kept' in window), 'a client navigation, not a reload').toBe(true)
})

test('another category opened from a filtered one shows its own bare list', async ({ page }) => {
  const bare = await firstTag(page, 'ciasta')
  await page.goto(`${bare.href}&strona=3`)
  await page.evaluate(() => Object.assign(window, { __kept: true }))

  await page.locator('a[href="/przepisy/zupy"]:visible').first().click()

  await expect(page).toHaveURL(/\/przepisy\/zupy$/)
  await expect(summary(page)).toContainText('Wszystkie:')
  await expect(page.locator('main a[href^="/przepisy/zupy?tag="]').first()).toBeVisible()
  expect(await page.evaluate(() => '__kept' in window), 'a client navigation, not a reload').toBe(true)
})

test('a tag chip, then Back, then Forward follow the address', async ({ page }) => {
  const bare = await firstTag(page, 'ciasta')
  await page.locator(`main a[href="${bare.href}"]`).first().click()
  await expect(page).toHaveURL(new RegExp(`${bare.href.replace('?', '\\?')}$`))
  await expect(summary(page)).not.toContainText('Wszystkie:')

  await page.goBack()
  await expect(summary(page)).toHaveText(bare.all)

  await page.goForward()
  await expect(summary(page)).not.toContainText('Wszystkie:')
})
