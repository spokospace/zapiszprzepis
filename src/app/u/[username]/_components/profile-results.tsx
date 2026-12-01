'use client'

import { useEffect, useRef, useState } from 'react'
import type { MouseEvent } from 'react'
import { categoryLabel } from '@/lib/recipe-categories'
import {
  PROFILE_MORE_ANCHOR,
  PROFILE_PAGE_SIZE,
  cardsInCategory,
  categoryCounts,
  parseProfileCategory,
  parseProfilePage,
  profileCategoryHref,
  profileListHref,
  profileMoreHref,
  type ProfileCard,
} from '@/lib/public-profile'
import { recipePath } from '@/lib/routes'
import { LIST_CARDS_CLASS, RecipeCard } from '@/app/components/recipe-card'
import { recipesNoun } from '@/app/components/app-menu-model'
import { buttonClasses } from '@/app/components/ui/button'
import { chipClasses } from '@/app/components/ui/chip'
import { isModifiedClick } from '@/app/components/modified-click'
import { pushLocation, useHydrated, useLocationSearch } from '@/app/components/use-location-search'

const LINK = 'font-semibold text-action-text underline underline-offset-4 hover:text-action-hover'

/**
 * The category chips and the cards of a public profile (E01-S14, screen 7). The page holds
 * every card of the person, so `?kategoria=` and `?strona=` are applied here, in the browser:
 * one saved file answers every variant of the address, and nothing asks the server (#783,
 * like CategoryResults). Before hydration (and for crawlers without JS) it renders the bare
 * list: all categories, the first 12 cards.
 */
export function ProfileResults({ username, cards }: { username: string; cards: ProfileCard[] }) {
  const search = useLocationSearch()
  const hydrated = useHydrated()
  // Set by the first chip or "Pokaż kolejne": the count is then announced, as a page load was before.
  const [navigated, setNavigated] = useState(false)
  const params = new URLSearchParams(search)
  const categories = categoryCounts(cards)
  const category = parseProfileCategory(params.get('kategoria'), categories)
  // A profile holds a few hundred cards: filtering them on each render is cheap.
  const matching = cardsInCategory(cards, category)
  const page = parseProfilePage(params.get('strona'), matching.length)
  const list = matching.slice(0, page * PROFILE_PAGE_SIZE)
  const remaining = matching.length - list.length
  // The first card of the newest page, where "Pokaż kolejne" lands.
  const firstNewIndex = page > 1 ? (page - 1) * PROFILE_PAGE_SIZE : -1
  const heading = `${category ? categoryLabel(category) : 'Ostatnio dodane'}: ${matching.length} ${recipesNoun(matching.length)}`

  const scrollToNew = useRef(false)
  useEffect(() => {
    // The link opened in a new tab carries the anchor, but its card exists only once the list has grown here.
    const openedAtAnchor = window.location.hash === `#${PROFILE_MORE_ANCHOR}`
    if (!scrollToNew.current && !openedAtAnchor) return
    scrollToNew.current = false
    document.getElementById(PROFILE_MORE_ANCHOR)?.scrollIntoView()
  }, [list.length])

  function go(event: MouseEvent<HTMLAnchorElement>, href: string, toNewCards = false) {
    if (isModifiedClick(event)) return
    event.preventDefault()
    scrollToNew.current = toNewCards
    setNavigated(true)
    pushLocation(href)
  }

  return (
    <>
      {categories.length > 1 && (
        <nav aria-labelledby="profile-categories-h" className="mb-6">
          <h2 id="profile-categories-h" className="mb-2 text-[19px] font-bold text-ink">
            Przepisy według kategorii
          </h2>
          <ul className="flex flex-wrap gap-2">
            {[{ value: null, label: 'Wszystkie', count: cards.length }, ...categories].map((c) => {
              const active = c.value === category
              const href = profileCategoryHref(username, c.value)
              return (
                <li key={c.value ?? 'all'}>
                  <a
                    href={href}
                    onClick={(event) => go(event, href)}
                    aria-current={active ? 'page' : undefined}
                    className={chipClasses(active)}
                  >
                    <span>
                      {active ? '✓ ' : ''}
                      {c.label}
                    </span>
                    <span className="shrink-0 text-[16px] font-normal opacity-80">{c.count}</span>
                  </a>
                </li>
              )
            })}
          </ul>
        </nav>
      )}

      {/* Screen 7: "Ostatnio dodane: N przepisów" over the list; a picked category names itself with its count. */}
      <h2 className="mb-3 text-[19px] font-bold text-ink">{heading}</h2>
      <p role="status" className="sr-only">
        {navigated ? heading : ''}
      </p>
      <ol className={LIST_CARDS_CLASS}>
        {list.map((r, i) => (
          <li key={r.id} id={i === firstNewIndex ? PROFILE_MORE_ANCHOR : undefined} className="scroll-mt-24">
            <RecipeCard
              slug={r.slug}
              title={r.title}
              imageUrl={r.image_url}
              category={r.category}
              sourceType={r.source_type}
              sourceUrl={r.source_url}
              sourceAuthor={r.source_author}
              favorite={{ recipeId: r.id }}
            />
          </li>
        ))}
      </ol>

      {/* Without JS the file always shows page 1, so ?strona= would loop: list the rest as plain links. */}
      {remaining > 0 && !hydrated && (
        <noscript>
          <h2 className="mt-6 mb-3 text-[19px] font-bold text-ink">Pozostałe przepisy</h2>
          <ul className="flex flex-col gap-2 text-[18px]">
            {matching.slice(list.length).map((r) => (
              <li key={r.id}>
                <a href={recipePath(r.slug)} className={LINK}>
                  {r.title}
                </a>
              </li>
            ))}
          </ul>
        </noscript>
      )}

      {remaining > 0 && hydrated && (
        <a
          href={profileMoreHref(username, category, page + 1)}
          onClick={(event) => go(event, profileListHref(username, category, page + 1), true)}
          className={`${buttonClasses('outline', 'lg')} mt-6 w-full`}
        >
          Pokaż kolejne
        </a>
      )}
    </>
  )
}
