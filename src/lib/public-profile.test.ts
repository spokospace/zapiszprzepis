import { describe, it, expect } from 'vitest'
import {
  PROFILE_EMPTY_TEXT,
  PROFILE_PAGE_SIZE,
  cardsInCategory,
  categoryCounts,
  isProfileOwner,
  isUsernameShape,
  memberSinceLabel,
  oldestCreatedAt,
  parseProfileCategory,
  parseProfilePage,
  profileCategoryHref,
  profileCountLine,
  profileListHref,
  profileMoreHref,
  profileRobots,
} from './public-profile'

describe('isUsernameShape', () => {
  it('accepts generated usernames', () => {
    expect(isUsernameShape('tola')).toBe(true)
    expect(isUsernameShape('uzytkownik-4')).toBe(true)
    expect(isUsernameShape('anna-maria-2')).toBe(true)
  })

  it('rejects anything the generator cannot produce', () => {
    for (const bad of ['', 'Tola', 'a b', 'a/b', 'a\u0000', '-tola', 'tola-', 'a--b', 'łucja', 'x'.repeat(65)]) {
      expect(isUsernameShape(bad)).toBe(false)
    }
  })
})

describe('parseProfilePage', () => {
  it('parses a positive integer', () => {
    expect(parseProfilePage('3', 100)).toBe(3)
  })

  it('falls back to 1 for missing or garbage values', () => {
    for (const raw of [undefined, null, '', '0', '-2', '2.5', 'abc', ['2']]) {
      expect(parseProfilePage(raw, 100)).toBe(1)
    }
  })

  it('stops at the last page of the list, however long the list is', () => {
    expect(parseProfilePage('9999', 25)).toBe(3)
    expect(parseProfilePage('3', 24)).toBe(2)
    expect(parseProfilePage('9'.repeat(400), 25)).toBe(3)
    // The whole list is in the page, so the old 1000-row limit of one request is gone.
    expect(parseProfilePage('100', 100 * PROFILE_PAGE_SIZE)).toBe(100)
  })

  it('is page 1 for an empty list', () => {
    expect(parseProfilePage('2', 0)).toBe(1)
  })
})

describe('cardsInCategory', () => {
  const cards = [
    { id: 1, category: 'zupy', extra_categories: null },
    { id: 2, category: 'obiady', extra_categories: ['zupy'] },
    { id: 3, category: 'ciasta' },
  ]

  it('keeps the order and returns every card without a category', () => {
    expect(cardsInCategory(cards, null).map((c) => c.id)).toEqual([1, 2, 3])
  })

  it('lists a recipe in its primary and in each extra category (#689)', () => {
    expect(cardsInCategory(cards, 'zupy').map((c) => c.id)).toEqual([1, 2])
    expect(cardsInCategory(cards, 'ciasta').map((c) => c.id)).toEqual([3])
    expect(cardsInCategory(cards, 'napoje')).toEqual([])
  })
})

describe('categoryCounts', () => {
  it('counts per category in RECIPE_CATEGORIES order, dropping unknown and null', () => {
    const rows = [{ category: 'ciasta' }, { category: 'obiady' }, { category: 'ciasta' }, { category: 'kolacje' }, { category: null }]
    expect(categoryCounts(rows)).toEqual([
      { value: 'obiady', label: 'Obiady', count: 1 },
      { value: 'ciasta', label: 'Ciasta', count: 2 },
    ])
  })

  it('counts a recipe once in its primary and once in each extra category (#689)', () => {
    const rows = [
      { category: 'przekaski', extra_categories: ['sniadania', 'salatki'] },
      { category: 'sniadania', extra_categories: [] },
      { category: 'przekaski' },
    ]
    expect(categoryCounts(rows)).toEqual([
      { value: 'sniadania', label: 'Śniadania', count: 2 },
      { value: 'przekaski', label: 'Przekąski', count: 2 },
      { value: 'salatki', label: 'Sałatki', count: 1 },
    ])
  })

  it('is empty without rows', () => {
    expect(categoryCounts([])).toEqual([])
  })
})

describe('parseProfileCategory', () => {
  const available = categoryCounts([{ category: 'ciasta' }])

  it('keeps a category the person has recipes in', () => {
    expect(parseProfileCategory('ciasta', available)).toBe('ciasta')
  })

  it('ignores unknown, empty-for-this-person and non-string values', () => {
    expect(parseProfileCategory('zupy', available)).toBeNull()
    expect(parseProfileCategory('kolacje', available)).toBeNull()
    expect(parseProfileCategory(['ciasta'], available)).toBeNull()
    expect(parseProfileCategory(undefined, available)).toBeNull()
  })
})

describe('memberSinceLabel', () => {
  it('uses the genitive month for every month', () => {
    const expected = ['stycznia', 'lutego', 'marca', 'kwietnia', 'maja', 'czerwca', 'lipca', 'sierpnia', 'września', 'października', 'listopada', 'grudnia']
    expected.forEach((month, i) => {
      const iso = `2026-${String(i + 1).padStart(2, '0')}-15T12:00:00Z`
      expect(memberSinceLabel(iso)).toBe(`${month} 2026`)
    })
  })

  it('takes the earlier of the profile and the oldest recipe', () => {
    expect(memberSinceLabel('2026-10-16T13:46:41Z', '2026-06-12T16:39:42Z')).toBe('czerwca 2026')
    expect(memberSinceLabel('2026-10-16T13:46:41Z', '2026-11-01T10:00:00Z')).toBe('października 2026')
    expect(memberSinceLabel('2026-10-16T13:46:41Z', null)).toBe('października 2026')
  })

  it('reads the month in Polish time, not UTC', () => {
    // 23:30 UTC on 31 October is already 1 November in Warsaw (UTC+1 in winter).
    expect(memberSinceLabel('2026-10-31T23:30:00Z')).toBe('listopada 2026')
  })
})

describe('oldestCreatedAt', () => {
  it('returns the minimum timestamp or null', () => {
    expect(oldestCreatedAt([])).toBeNull()
    expect(oldestCreatedAt([{ created_at: '2026-10-16T21:40:36Z' }, { created_at: '2026-06-12T16:39:42Z' }])).toBe(
      '2026-06-12T16:39:42Z',
    )
  })
})

describe('profile links', () => {
  it('builds the category chip links', () => {
    expect(profileCategoryHref('tola', null)).toBe('/u/tola')
    expect(profileCategoryHref('tola', 'ciasta')).toBe('/u/tola?kategoria=ciasta')
  })

  it('builds the address of a longer list, and the bare chip link for page 1', () => {
    expect(profileListHref('tola', null, 1)).toBe('/u/tola')
    expect(profileListHref('tola', 'obiady', 1)).toBe('/u/tola?kategoria=obiady')
    expect(profileListHref('tola', null, 2)).toBe('/u/tola?strona=2')
    expect(profileListHref('tola', 'obiady', 3)).toBe('/u/tola?kategoria=obiady&strona=3')
  })

  it('builds "Pokaż kolejne" keeping the category and jumping to the new cards', () => {
    expect(profileMoreHref('tola', null, 2)).toBe('/u/tola?strona=2#wiecej')
    expect(profileMoreHref('tola', 'obiady', 3)).toBe('/u/tola?kategoria=obiady&strona=3#wiecej')
  })
})

describe('isProfileOwner', () => {
  it('is true only for the signed-in owner', () => {
    expect(isProfileOwner('u1', 'u1')).toBe(true)
    expect(isProfileOwner('u2', 'u1')).toBe(false)
    expect(isProfileOwner(null, 'u1')).toBe(false)
    expect(isProfileOwner(undefined, 'u1')).toBe(false)
  })
})

describe('profileRobots', () => {
  it('is noindex only for an empty profile', () => {
    expect(profileRobots(0)).toEqual({ index: false })
    expect(profileRobots(1)).toBeUndefined()
  })
})

// #376: the profile says nothing about the person's gender.
describe('profile wording', () => {
  it('is neutral', () => {
    expect(profileCountLine(5)).toBe('Dodane przepisy: 5')
    expect(PROFILE_EMPTY_TEXT).toBe('Na tym profilu nie ma jeszcze przepisów.')
    expect(`${profileCountLine(1)} ${PROFILE_EMPTY_TEXT}`).not.toMatch(/Dodała|Dodał\b|dodała|dodał\b/)
  })
})
