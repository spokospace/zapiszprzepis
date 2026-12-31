import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { SearchParamsContext } from 'next/dist/shared/lib/hooks-client-context.shared-runtime'
import { locationSearch, useLocationSearch } from './use-location-search'

describe('locationSearch', () => {
  it('is empty until the page has hydrated, whatever the address says', () => {
    expect(locationSearch(false, 'tag=szybkie')).toBe('')
  })

  it('is the query of the address the router renders, once hydrated', () => {
    expect(locationSearch(true, 'tag=szybkie&strona=2')).toBe('?tag=szybkie&strona=2')
    expect(locationSearch(true, '')).toBe('')
    expect(locationSearch(true, undefined)).toBe('')
  })
})

describe('useLocationSearch', () => {
  function Probe() {
    return createElement('p', null, `[${useLocationSearch()}]`)
  }

  it('renders the bare page on the server, so a saved file fits every query', () => {
    const params = new URLSearchParams('tag=szybkie')
    const html = renderToStaticMarkup(createElement(SearchParamsContext.Provider, { value: params }, createElement(Probe)))
    expect(html).toBe('<p>[]</p>')
  })

  // #740: a link to the same page with another query (the category bar on
  // /przepisy/ciasta?tag=…) fires no popstate, and the router changes window.location only
  // when it commits. The query has to come from the router; e2e/saved-page-links.spec.ts
  // checks the click itself.
  it('reads the query from the router, never from window.location', () => {
    const source = readFileSync('src/app/components/use-location-search.ts', 'utf8')
    expect(source).toContain('useSearchParams()')
    expect(source).not.toMatch(/location\.search/)
    expect(source).not.toMatch(/addEventListener/)
  })
})
