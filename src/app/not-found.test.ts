import { describe, it, expect, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import NotFound, { metadata } from '@/app/not-found'
import { AppShell } from '@/app/components/app-shell'

// The real header reads the browser session and Supabase env; a stub keeps the test on this page.
vi.mock('@/app/components/app-shell', () => ({ AppShell: () => null }))

// Only what sits inside AppShell, i.e. the page itself.
const page = NotFound()
const html = renderToStaticMarkup(page.props.children)

describe('root not-found page (#668)', () => {
  it('keeps the app header around the page', () => {
    expect(page.type).toBe(AppShell)
  })

  it('says in Polish that the page does not exist', () => {
    expect(html).toContain('<h1')
    expect(html).toContain('Nie znaleziono strony')
    expect(html).not.toMatch(/could not be found/i)
    expect(metadata.title).toBe('Nie znaleziono strony · Zapisz Przepis')
  })

  it('links to search and to the start page with full-size targets', () => {
    expect(html).toContain('href="/szukaj"')
    expect(html).toContain('href="/"')
    expect(html).toContain('Szukaj przepisu')
    expect(html).toContain('Strona główna')
    // 56 px primary-size buttons (WCAG 2.5.8, CLAUDE.md readability rules).
    expect(html.match(/min-h-\[56px\]/g)).toHaveLength(2)
  })
})
