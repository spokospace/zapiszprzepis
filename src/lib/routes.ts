/**
 * A single recipe page under the legacy prefix: /recipes/{slug} (one segment) —
 * not "/recipes", the owner's list. Kept so middleware can permanently 301 it to
 * the canonical /przepis/{slug} (E01-S03b).
 */
export const RECIPE_PAGE_RE = /^\/recipes\/[^/]+$/

/** The canonical public recipe page: /przepis/{slug} (one segment) — E01-S03b. */
export const PRZEPIS_PAGE_RE = /^\/przepis\/[^/]+$/

/** A public category listing: /przepisy/{kategoria} (one segment) — E01-S09, extended by E01-S16. */
const PRZEPISY_CATEGORY_RE = /^\/przepisy\/[^/]+$/

/** A public profile: /u/{username} (one segment) — E01-S14. */
export const PROFILE_PAGE_RE = /^\/u\/[^/]+$/

/**
 * A Markdown alternate request: /przepis/{slug}.md or /przepisy/{kategoria}.md
 * (one segment, `.md` suffix) — the AI-citability surface (#363, Phase 2).
 */
export const MD_PAGE_RE = /^\/(przepis|przepisy)\/[^/]+\.md$/

/**
 * The internal route a `.md` request rewrites to (`…/{seg}.md` → `…/{seg}/md`),
 * or null when `pathname` is not a `.md` alternate. The segment is kept verbatim
 * (already URL-encoded in the request path), matching legacyRecipePathToCanonical.
 * middleware.ts rewrites to this before the auth gate so crawlers aren't bounced.
 */
export function mdRewriteTarget(pathname: string): string | null {
  return MD_PAGE_RE.test(pathname) ? pathname.replace(/\.md$/, '/md') : null
}

/**
 * The public listing of one category (E01-S09), shared by the MENU drawer and
 * the home category tiles (E01-S04) so both link the same URL — the route
 * E01-S16 extends with tag chips (`?tag=a,b`, AND) and paging (`?strona=N`).
 * Public on purpose: /recipes?category= is owner-only and would bounce a guest
 * to /login.
 */
export function categoryPath(category: string, opts?: { tags?: readonly string[]; page?: number }): string {
  const path = `/przepisy/${encodeURIComponent(category)}`
  const query: string[] = []
  // Tag values are ASCII slugs, so the comma stays readable instead of %2C.
  if (opts?.tags?.length) query.push(`tag=${opts.tags.map(encodeURIComponent).join(',')}`)
  if (opts?.page && opts.page > 1) query.push(`strona=${opts.page}`)
  return query.length ? `${path}?${query.join('&')}` : path
}

/**
 * The canonical path to a recipe. Encodes the slug once; the single place every
 * link builder goes through, so the URL shape changes in one spot (E01-S03b).
 */
export function recipePath(slug: string, opts?: { from?: string | null }): string {
  const path = `/przepis/${encodeURIComponent(slug)}`
  // ?from names the list the visitor came from, for the list bar (E01-S07).
  return opts?.from ? `${path}?from=${encodeURIComponent(opts.from)}` : path
}

/** A user's public profile /u/{username} (E01-S14), or null without a username (e.g. a deleted account). */
export function profilePath(username: string | null | undefined): string | null {
  return username ? `/u/${encodeURIComponent(username)}` : null
}

/**
 * Rewrite a legacy /recipes/{slug} path to its canonical /przepis/{slug} form
 * for the permanent redirect (E01-S03b). The slug segment is kept verbatim — it
 * is already URL-encoded in the request path, so (unlike recipePath) it must not
 * be re-encoded. Callers gate on RECIPE_PAGE_RE first.
 */
export function legacyRecipePathToCanonical(pathname: string): string {
  return '/przepis/' + pathname.slice('/recipes/'.length)
}

/**
 * Routes a guest may open without a session (E01-S02). Data visibility is RLS's
 * job. Both the canonical /przepis/{slug} and the legacy /recipes/{slug} are
 * public: the legacy path must be reachable so middleware can issue its 301
 * instead of bouncing the visitor to /login first (E01-S03b). The category
 * listings are linked from the guest's MENU drawer (E01-S09), the profiles
 * from every recipe's author line (E01-S14).
 */
export function isPublicRoute(pathname: string): boolean {
  return (
    pathname === '/' ||
    PRZEPIS_PAGE_RE.test(pathname) ||
    RECIPE_PAGE_RE.test(pathname) ||
    MD_PAGE_RE.test(pathname) ||
    PRZEPISY_CATEGORY_RE.test(pathname) ||
    PROFILE_PAGE_RE.test(pathname) ||
    pathname === SEARCH_PATH ||
    pathname === DISPLAY_PREFS_PATH ||
    LEGAL_PATHS.includes(pathname)
  )
}

/**
 * Top-level folders under src/app whose screens need a session (#795). The
 * middleware sends a guest to /login only on these (and their subpaths); any
 * other non-public path passes through so Next.js answers it — the 404 page for
 * an address that does not exist, instead of a detour through /login.
 * `src/middleware.test.ts` walks src/app and fails when a route a guest could
 * reach is neither here, nor public, nor on its explicit guest-open list.
 */
export const PRIVATE_ROUTE_PREFIXES: readonly string[] = [
  '/admin',
  '/api',
  '/dodaj',
  '/powiadomienia',
  '/recipes',
  '/reset-password',
  '/settings',
  '/share',
  '/ulubione',
  '/witaj',
]

/**
 * The path as Next.js could route it, for the private-prefix check only:
 * percent-decoded, lower-cased, repeated slashes collapsed, trailing slashes
 * dropped. Every step can only make a path match a prefix more often, never
 * less, so a spelling trick (`/%61dmin`, `/ADMIN`, `//admin/`) still lands on
 * /login. A malformed escape returns null, which callers treat as private.
 */
function normalizeForGate(pathname: string): string | null {
  let path: string
  try {
    path = decodeURIComponent(pathname)
  } catch {
    return null
  }
  path = path.toLowerCase().replace(/\/+/g, '/')
  return path.length > 1 ? path.replace(/\/+$/, '') : path
}

/**
 * True when `pathname` is a signed-in-only screen (#795): one of
 * PRIVATE_ROUTE_PREFIXES or anything under it, matched on a segment boundary
 * (`/admin`, `/admin/role` — not `/adminx`, which matches no route and gets the
 * 404). A path that cannot be decoded counts as private.
 */
export function isPrivateRoute(pathname: string): boolean {
  const path = normalizeForGate(pathname)
  if (path === null) return true
  return PRIVATE_ROUTE_PREFIXES.some((prefix) => path === prefix || path.startsWith(prefix + '/'))
}

/**
 * Display preferences (text size) — public on purpose: it's an accessibility
 * affordance (the A / A+ / A++ control) a guest, above all a first-time older
 * visitor, must be able to reach without getting through the sign-in screen first.
 * Linked from the MENU drawer in every access state; without this entry middleware
 * would bounce a guest to /login. Per-device only (localStorage `zp-text-scale`).
 */
export const DISPLAY_PREFS_PATH = '/wyswietlanie'

/** Terms of service — public; linked from the login screen (3a, footer redesign in E01-S12b). */
export const TERMS_PATH = '/regulamin'

/** Privacy policy — public; Meta's Facebook Login requires a public URL for it. */
export const PRIVACY_POLICY_PATH = '/polityka-prywatnosci'

/** Data deletion instructions — public; the "Data Deletion Instructions URL" for Facebook Login. */
export const DATA_DELETION_PATH = '/usuwanie-danych'

/** The legal pages a guest must reach without a session (and that crawlers may index). */
export const LEGAL_PATHS: readonly string[] = [TERMS_PATH, PRIVACY_POLICY_PATH, DATA_DELETION_PATH]

/** The public search results page (E01-S05); the home form submits a GET here with `q`. */
export const SEARCH_PATH = '/szukaj'

/** "Szukaj w:" — whose recipes a search covers. `moje` and `ulubione` need a session. */
export const SEARCH_SCOPES = ['wszystkie', 'moje', 'ulubione'] as const
export type SearchScope = (typeof SEARCH_SCOPES)[number]

/**
 * A search for `query` (trimmed) in `scope`, showing `page` pages of results,
 * optionally narrowed to one `category` (E01-S22). Defaults are left out so
 * links stay short and canonical; a blank query is the bare search page (still
 * keeping the scope).
 */
export function searchPath(
  query: string,
  scope: SearchScope = 'wszystkie',
  page = 1,
  category: string | null = null,
): string {
  const params = new URLSearchParams()
  const q = query.trim()
  if (q) params.set('q', q)
  if (scope !== 'wszystkie') params.set('zakres', scope)
  if (category) params.set('kategoria', category)
  if (page > 1) params.set('strona', String(page))
  const qs = params.toString()
  return qs ? `${SEARCH_PATH}?${qs}` : SEARCH_PATH
}

/** The full-screen notifications page (E01-S15). */
export const NOTIFICATIONS_PATH = '/powiadomienia'

/**
 * Adding a recipe (E01-S10): the link form for users with full access, the
 * access-code gate (3c) for everyone else. Behind login — not in isPublicRoute.
 */
export const ADD_RECIPE_PATH = '/dodaj'

/** Why an add failed; /dodaj shows the matching message next to the form. */
export const ADD_RECIPE_ERRORS = ['empty', 'invalid_url', 'server', 'no_access', 'rate_limited'] as const
export type AddRecipeError = (typeof ADD_RECIPE_ERRORS)[number]

/** The ?add_error value /dodaj received: null when absent, the generic `server` for anything unknown. */
export function parseAddRecipeError(raw: string | string[] | undefined): AddRecipeError | null {
  const value = Array.isArray(raw) ? raw[0] : raw
  if (!value) return null
  return (ADD_RECIPE_ERRORS as readonly string[]).includes(value) ? (value as AddRecipeError) : 'server'
}

/** Where a failed add lands — the add page, whichever entry point (form or Web Share Target) failed. */
export function addRecipeErrorPath(error: AddRecipeError): string {
  return `${ADD_RECIPE_PATH}?add_error=${error}`
}
