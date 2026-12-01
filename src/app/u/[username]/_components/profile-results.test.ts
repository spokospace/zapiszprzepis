import { describe, it, expect } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { ProfileCard } from '@/lib/public-profile'
import { ProfileResults } from './profile-results'

const card = (i: number, category: string, extra_categories: string[] | null = null): ProfileCard => ({
  id: i,
  slug: `przepis-${i}`,
  title: `Przepis ${i}`,
  image_url: null,
  category,
  extra_categories,
  source_type: 'web_blog',
  source_url: `https://example.com/${i}`,
  source_author: null,
})

// 20 cards, newest first: 15 ciasta (two of them also in desery) and 5 zupy.
const cards = Array.from({ length: 20 }, (_, i) => (i < 15 ? card(i + 1, 'ciasta', i < 2 ? ['desery'] : null) : card(i + 1, 'zupy')))

// The server (and so the saved file) renders the bare list: the query is read only in the browser.
const html = renderToStaticMarkup(createElement(ProfileResults, { username: 'tola', cards }))

describe('ProfileResults as saved in the file (no query)', () => {
  it('shows the first 12 cards of every category and the whole count', () => {
    expect(html).toContain('Ostatnio dodane: 20 przepisów')
    expect(html.match(/<article/g)).toHaveLength(12)
  })

  it('links every category as a plain address, with its count (extras included)', () => {
    expect(html).toContain('href="/u/tola"')
    expect(html).toContain('href="/u/tola?kategoria=ciasta"')
    expect(html).toContain('href="/u/tola?kategoria=zupy"')
    expect(html).toMatch(/Ciasta[^<]*<\/span><span[^>]*>15/)
    expect(html).toMatch(/Desery[^<]*<\/span><span[^>]*>2/)
    expect(html).toMatch(/Wszystkie[^<]*<\/span><span[^>]*>20/)
  })

  it('marks "Wszystkie" as the current list', () => {
    expect(html).toMatch(/<a href="\/u\/tola"[^>]*aria-current="page"/)
    expect(html.match(/aria-current="page"/g)).toHaveLength(1)
  })

  it('links every later recipe without JS (no ?strona= link, which the file would answer with page 1 again)', () => {
    expect(html).toContain('<noscript>')
    for (let i = 13; i <= 20; i++) expect(html).toContain(`href="/przepis/przepis-${i}"`)
    expect(html).not.toContain('strona=2')
    expect(html).not.toContain('Pokaż kolejne')
  })

  it('keeps the status line empty until the reader picks something', () => {
    expect(html).toMatch(/<p role="status" class="sr-only"><\/p>/)
  })
})

describe('ProfileResults with one category', () => {
  const oneCategory = renderToStaticMarkup(createElement(ProfileResults, { username: 'tola', cards: cards.slice(2, 5) }))

  it('shows no chips and no later-recipes list', () => {
    expect(oneCategory).not.toContain('Przepisy według kategorii')
    expect(oneCategory).not.toContain('<noscript>')
    expect(oneCategory).toContain('Ostatnio dodane: 3 przepisy')
  })
})
