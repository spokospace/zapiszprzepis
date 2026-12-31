'use client'

import { useSyncExternalStore } from 'react'
import { useSearchParams } from 'next/navigation'

/**
 * The address's query string ('' or '?…'). The server and the first client render see ''
 * (the bare page), so a page saved as a file hydrates without a mismatch whatever query it
 * was opened with, and then renders for the real one.
 *
 * After that the query comes from the router, not from `window.location`: the router changes
 * the address only when it commits, so a render that reads the window sees the page it is
 * leaving. And a link to the same page with another query (the category bar on
 * `/przepisy/ciasta?tag=…`) fires no `popstate`: with the page's payload read from a file the
 * router keeps this component mounted, so nothing told it to read the address again (#740).
 * `pushLocation` and Back reach the router too, which follows native history calls.
 *
 * No Suspense boundary as on /szukaj: there the saved file holds the skeleton, which is fine
 * for a search page; a category list must hold its cards for readers before hydration and
 * for crawlers. These routes are rendered per request, where the hook needs no boundary.
 */
export function useLocationSearch(): string {
  const params = useSearchParams()
  const hydrated = useHydrated()
  return locationSearch(hydrated, params?.toString())
}

/** The query a saved page renders for: none until it has hydrated, then the router's. */
export function locationSearch(hydrated: boolean, query: string | undefined): string {
  return hydrated && query ? `?${query}` : ''
}

const noSubscription = () => () => {}

/** False on the server and in the first client render, true once the page has hydrated. */
export function useHydrated(): boolean {
  return useSyncExternalStore(
    noSubscription,
    () => true,
    () => false,
  )
}

/**
 * Change the address without asking the server for anything: native pushState, which
 * the Next.js router follows (useLocationSearch). The list re-renders from data it already has.
 */
export function pushLocation(href: string): void {
  window.history.pushState(null, '', href)
}
