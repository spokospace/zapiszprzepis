# One shared public page, then served without rendering

**Status: approved by the owner on 2026-11-05, Phase 0 in progress.** Replaces the direction of `2026-11-04-shared-recipe-page-client-personalization.md` (branch `exp/astro-pilot`). Evidence: `.ai/runs/2026-11-05-worker-usage-and-static-build.md`. Research: `context/foundation/static-architecture-research-2026-11.md`.

## 📝 TLDR

Readers of recipes, category lists and the home page hit a Next.js render on a Worker with a 10 ms CPU limit, so browsing fails with 503 (error 1102), although 925 recipes change only in rare batches. **Proposed (future behavior):** public pages stop depending on who is reading, personal state moves to the browser, and the shared page is then served without rendering. Phase 1 is needed by every option; how the page is served is settled in Phase 2 by a measured pilot.

## ✅ Decisions (owner, 2026-11-05)

- **Q1. Serving:** improve the existing version first. Phase 0 and Phase 1 run on Next.js; the pilot tries Next.js files first. Astro files are the fallback if Next.js files miss the Phase 2 targets. Workers Cache is out, because it needs Paid in practice.
- **Q5. Workers Paid:** not now. The work stays on the Free plan for as long as it can improve the site. Known limit: static pages do not remove 1102 from screens that stay on the Worker (`/login` 57 ms, `/dodaj`, `/settings`, admin, page misses, possibly `/_next/image`), so Paid stays the fallback for those.
- **Q2. Freshness:** automatic refresh within about 15 minutes. With a file-based option, a build already running can stretch this to about 20 minutes, and a failed build leaves pages stale until the next success, so a kill switch is required. Refresh is capped at 12 builds a day, reset at midnight UTC, which keeps 3,000 build minutes a month within reach at 6-7 minutes a build. Changes after the cap stay in the change table and go out in the first build after the reset, so a backfill day can exceed 15 minutes; a removal that cannot wait uses the kill switch.
- **Q3. Search:** `search_recipes` stays and is called from the browser.
- **Q4. Scope:** one spec with independently shippable phases.
- **Earlier, still valid:** step photos and the gallery stay signed-in perks loaded on the client; owner buttons appear after a client check; the interface must not get worse.

## 📝 Problem Statement

- Over 31 days 15,514 of 195,632 Worker requests (7.9%) ended in `exceededResources`. Median CPU of successful requests has been 10-57 ms since 2026-10-20, against a 10 ms limit. Crons are not the cause (4,275 ms of 656,356 ms in 24 h).
- `/przepis/*`, `/` and `/przepisy/*` used 74.7% of the CPU that could be attributed to a URL. A recipe request averages 86 ms, so tuning the render below 10 ms is not realistic.
- The catalogue is small: 2.42 MB of JSON, all cards 71 KB gzipped, 7 accounts, 16 favorites. On 14 of the last 21 days at most 7 recipes changed; backfills reached 493 in a day.
- Caching behind the Worker did not give a reliable result, and the state after a deploy is unexplained: the version deployed on 2026-11-05 failed 26% of requests in its first hour while `pnpm smoke:prod` passed, because that test never opens a recipe.

## 📝 Proposed Solution

### Options compared

| | Astro files | Next.js files | Workers Cache |
|---|---|---|---|
| How | Astro writes HTML into assets; React components as islands | Next prerenders; a post-build step copies HTML and `.rsc` into assets | Worker renders once; hits are answered before the Worker runs |
| Worker on a page view | None | None | None on a hit; a miss renders (86 ms) |
| Needs Paid | No | No | Yes in practice: misses would still hit 1102 |
| JS and TBT | Measured: 87-109 KB, TBT 60-138 ms | Unchanged from today: 195 KB, TBT 527-1397 ms | Unchanged from today |
| Navigation | Full loads; prefetch only in Chromium, View Transitions | Client navigation likely, relies on undocumented router details and a zone rewrite rule; falls back to full loads | Client navigation unchanged |
| Renderers | Two, unless page bodies are shared | One | One |
| Removal | Rebuild plus kill switch | Rebuild plus kill switch | Immediate, by tag purge |
| Content update | Astro-only build is possible | Full Next build and Worker deploy | No build |
| After a deploy | Files present | Files present | Empty: keyed by Worker version, no pre-warming |
| Evidence on our pages | Pilot: 925 pages in 3 min 16 s | None; one outside project (policai) | None; untested with OpenNext |

### Rejected

- **Cache Rules at the zone:** the request reaches the Worker before the cache, and cookie keys are Enterprise-only.
- **PPR and Cache Components:** the shell still comes from the Worker on OpenNext.
- **vinext:** page assets are read through the Worker, and it is beta.
- **`output: 'export'` as a second build:** two builds, with full loads between them.
- **React Router, TanStack Start:** a full rewrite (33 pages, 14 routes, 25 action files) that still hydrates whole pages. Cloudflare's docs list prerendering as unsupported with the React Router plugin; that page may be out of date.
- **All of the app on Astro:** the same rewrite; only worth revisiting if a dynamic Astro page measures under 10 ms.

### Prior art

Forem is the closest match: the same cached HTML for everyone, with user data from a separate call. Mealie and Tandoor are SPAs, and static recipe sites have no personal state, so no mature recipe project shows this exact pattern.

## 📝 Architecture

**Shared page (Phase 1, every option).** Everything a page reads per request moves out:

| Today | Moves to |
|---|---|
| Session, header, member or guest home | Browser session store, shared across islands if Astro wins |
| 7 recipe `searchParams`, toasts, `from`, category `tag`/`strona`, home `tab`/`fav_added` | `location.search`, client filtering |
| Hearts, owner buttons, gallery, step photos, locked teaser, version favorites | Client overlay with reserved space |
| Similar recipes | Build or cache time, no cookie client |
| Recipe of the day | Client pick from the static pool, or a daily rebuild |
| add/removeFavorite, getSuggestions, sign-out | Browser Supabase; RLS already allows these |
| `refreshRecipe` | New API route (needs `EXTRACTION_LIMIT`, Inngest, access check) |
| Merged slugs, hidden "unavailable", staff banner | Stay on the Worker; reached when no public page exists |

**Personal lists.** `/ulubione` and `/recipes` become a static shell; the cards are read in the browser from Supabase under RLS. The plan of 2026-11-05 (static cards filtered by ids, cards gaining `tags` and `extra_categories`, `/u/{username}` on the Worker) is replaced by Phase 4 below: no shared cards file was ever built, and profiles became files in #783.

**Files (only if Q1 picks files).**
- Output `przepis/{slug}.html`, so the URL stays `/przepis/{slug}`. A slug without a file falls through to the Next.js route, so new recipes work at once.
- Pointer file `data/tiles.json` with `Cache-Control` revalidation, so open tabs never request a removed hash.
- Files are read in one bulk query, with external CSS. At 0.21 s per page, 5,000 recipes would pass the 20-minute build timeout.
- `_headers` is generated from `securityHeaders()`. HTTP to HTTPS moves to the zone, because `custom-worker.ts` no longer runs on these URLs.
- A separate assets Worker on routes, with a service binding to the app for misses, would keep content builds away from the app. This fits Astro only and is untested, so the pilot checks it.
- Refresh: triggers fill a change table (`updated_at` cannot show hard deletes), the cron calls a Deploy Hook at most once per 10 minutes, up to the daily cap in Q2, a watermark advances only after a successful smoke test, and each build bumps the service worker version.
- Kill switch: a zone redirect rule for one URL, used for legal removal, described in `docs/recipe-files.md`. Tested live on 2026-11-06: the rule beats the static file.

**One source of truth.** If two renderers exist: a pure `buildRecipeView(recipe)`, shared `RecipePageBody`, `HomeBody` and `CategoryBody`, `headTags(metadata)`, `recipe-split.ts`, and a parity test comparing Next.js and static output.

## 📝 Data Model

- New `recipe_changes` table fed by triggers on insert, update and delete of `recipes`, and on update of `profiles.display_name`, which records that author's recipe ids, because recipe pages show the author's name. File-based options only.
- `step_images` is readable by anon through `public_recipes`; only `visibleStepImages` hides it in the UI. This exists today. A separate view or RPC under RLS keeps the URLs out of public data, but it is not enough alone: the `recipe-images` bucket is public, so a URL a guest already has keeps working. Enforcing the perk needs a private bucket or signed URLs for step photos, and a migration of the existing objects.

## 📝 Edge Cases & Failure Scenarios

| Case | What the reader sees |
|---|---|
| Supabase down | Guests keep pages; search and hearts show a retry. The header comes from the local session |
| Worker in bad state | Pages load; `/_next/image` photos may fail until image delivery is decided |
| Failed rebuild | Pages stay on the last good version; the watermark does not move and the failure is logged |
| Open Next tab after a file appears | POST to an asset path returns 405, so no public page may depend on a Server Action |
| Browser and middleware refresh the token at once | Must be tested with an expired token: `createSupabaseBrowserClient` has no callers today, and rotation has a 10 s reuse interval |
| Signed-in reader, full page load | Reserved slots, a CLS test, and an inline script applying `--text-scale` before paint |

## 📝 Risks & Impact Review

- **Image delivery is undecided.** Every photo goes through `/_next/image` on the Worker, and direct Supabase images risk the 5 GB egress limit. Phase 2 must decide; without it, "no Worker" holds for text only.
- **Search from the browser** has no app rate limit and sends guest IPs to Supabase, so the privacy policy needs a check.
- **Rollback:** Phases 1 and 2 keep the Next.js routes. Removing a file or disabling the cache brings the old path back.
- **`BACKWARD_COMPATIBILITY.md`:** the Worker configuration section applies to new bindings and cron work.

## 📋 Phasing

- **Phase 0, now:** cheap fixes to the existing version: `public/_headers` for `/_next/static`, `smoke:prod` opens recipes, `SimilarRecipes` reads through the cache, imports invalidate per recipe.
- **Phase 1, shared page:** session store, overlay, browser favorites and search. Ships on Next.js and already removes the session work. Skeleton changes go in the same PRs.
- **Phase 2, pilot:** 20 recipes as Next.js files on a preview. Astro files only if the targets are missed; then the owner picks.
- **Phase 3, roll out:** recipe pages, then categories and home.
- **Phase 4, personal lists:** `/ulubione`, `/recipes` as static shells that read their cards in the browser (#743). Proposed 2026-12-31, waits for the owner's answer to the open questions.

## 📋 Implementation Plan

### Phase 0
1. Add `public/_headers` with one year `immutable` for `/_next/static/*`; verify on a preview.
2. Extend `smoke:prod` with sampled recipe URLs and a failure threshold; unit test the threshold.
2a. Read `SimilarRecipes` through `recipe-cache.ts` with the anon client, so its queries stop running on every view; hearts keep the signed-in read.
2b. Look up the slugs of the recipes a run wrote from their ids (the extraction result carries ids only), pass them to `revalidateRecipeCaches`, and only then take `recipes:list` off the recipe read, in the same PR, so one import stops purging every recipe and no written page stays stale.

### Phase 1
3. Add the browser session store with a test for sign-out and user change; verify token refresh with an expired token.
4. Move the header, menu counters and notifications to the store.
5. Move favorites and suggestions to browser Supabase; check RLS with both QA accounts.
6. Add `/api/recipes/refresh`, replacing the Server Action.
7. Gate `step_images` under RLS, then load photos and gallery in the overlay. Moving step photos to a private bucket or signed URLs is a separate step, decided by the owner, since it changes image delivery and cost.
8. Move toasts, `from` and `searchParams` to the client, with `loading.tsx` updated in the same PR.
9. Remove `cookies()`, session and `searchParams` from the three public routes; `next build` shows them as static.

### Phase 2
10. Build the Next.js files candidate for 20 recipes, including the `.rsc` rewrite rule.
11. Measure it: Worker invocations per view, 100 different recipes in sequence with at most 1% failures, TBT and LCP at 4x throttle on the phone, navigation time, build time, photos.
12. If it misses the targets, finish the Astro candidate for the same recipes, with shared bodies, and measure it the same way.
13. The owner picks from the numbers.

**Result (2026-11-06):** the owner chose Next.js files. Phone at 4x CPU and slow 4G, same recipes: LCP 1660 ms against 2156 ms on the Worker, TBT 191 ms against 243 ms, CLS 0. HTML median 0.09 s against 0.96 s, with no Worker. Not proven: resilience to 503, since Worker recipes also passed every test run at night.

### Phase 3
14. Export at scale: 8 pages in parallel, a 10-minute limit, a page counts only with its `Recipe` structured data (the status is sent before the render), and `.next/cache/fetch-cache` is removed, because OpenNext would upload it to R2 on every deploy.
15. Refresh, simpler than the change table above: triggers move one `content_version` number, the build saves the number it read in `recipe-files-version.json`, and the five-minute cron calls the deploy hook when the deployed number is behind, at most once per 10 minutes and 12 times a day. A failed build needs no watermark: the deployed number stays behind.
16. Owner: apply the migration, create the deploy hook, save it as the `RECIPE_FILES_DEPLOY_HOOK` secret.
17. Set `scripts/recipe-files.json` to `"all"`.
18. Done on 2026-11-06/07: HTTP to HTTPS at the zone (Always Use HTTPS), a post-deploy check on the cron (#731), home as a file (#732). Image delivery: the owner kept `/_next/image` on the Worker (2026-11-07; numbers in `docs/test-results.md`). Still open: the `.rsc` rewrite rule and categories (they read `?tag` and `?strona` on the server, so they need client filtering first). Categories became files in #739. The `.rsc` step shipped in #740 without a zone rule: the build saves each page's payload under `/_rsc/` and the browser asks for that file (`src/lib/rsc-files.ts`, `docs/recipe-files.md`).
19. `/szukaj` as a file: a static page reads the address and searches in the browser, and `export-recipe-files.mjs` saves it as `public/szukaj.html`. One query per search; „Pokaż kolejne” and „Kategoria” narrow the same rows.

### Phase 4

**Status: proposed 2026-12-31 (#743), not agreed yet.** Design only; the open questions at the end need the owner's answer before the first PR.

#### Goal and non-goals

- **Goal:** opening `/ulubione` or `/recipes` (full load or in-app link) starts no Worker render and no Worker database read. The lists look and behave as today.
- **Not in Phase 4:** a new list design, a heart or filter change, `/powiadomienia`, `/settings`, `/dodaj` (they stay on the Worker), a shared cards file, any database change.

#### What the code does today (`origin/master` at `671d0a7`)

| | `/ulubione` | `/recipes` („Moje przepisy”) |
|---|---|---|
| Render | Server component in `(authenticated)`, on the Worker for every visit | Same |
| Session | `getSignedInUser()`, then `redirect(loginPath('/ulubione'))` | `getSignedInUser()`, then `redirect('/login')` |
| Reads | 1: `favorites` with `recipe:public_recipes(9 card columns)`, newest favorite first | 3: the page of `recipes` rows (`MY_OWN_RECIPE_COLUMNS`, `count: 'exact'`), `category, extra_categories` of every own row for the chip counts, favorite ids of the cards shown |
| Address | none | `category`, `tag`, `strona` (filter and paging on the server), `shared`, `duplicate` (toasts), `q` (redirect to `/szukaj?zakres=moje`) |
| Paging | none: every favorite, up to PostgREST's 1,000 rows | 24 per „Pokaż kolejne”, read again from the top, capped at 41 pages (984 rows) |
| Not public | a favorite whose recipe staff hid embeds as `null` → „Przepis jest niedostępny” with „Usuń z ulubionych” (a Server Action form) | own row with `hidden_at` → „Przepis jest niedostępny”, no title, no link |
| Empty | one sentence | „Brak przepisów…”, with a variant for active filters |
| Skeleton | `loading.tsx`: heading and 6 cards, 1/3 columns | `loading.tsx`: heading, count, search field, 8 chips, 6 cards, 1/2/3 columns |
| Free or full access | same list | same list; a free account normally owns no recipe (`recipes_owner_insert` needs full access), so it sees the empty state |

- **Guests** never reach the pages: the middleware answers 307 to `/login?next=…` for `PRIVATE_ROUTE_PREFIXES`, which holds both routes (checked on production 2026-12-31: `/ulubione` → `/login?next=%2Fulubione`). `robots.txt` disallows both.
- **There is no static cards file.** `data/tiles.json` from the Files section above was never built. Home, categories and profiles hold their cards inside their own HTML and RSC payload; `/szukaj` runs one `search_recipes` call per search in the browser. Nothing exists for a personal list to join ids against.
- **The browser already does these reads.** `browser-session.ts` loads every favorite id for the hearts and the two menu counters on each page; `member-home.ts` reads the newest 4 own recipes and 4 favorites with the same two queries the list pages use; `/szukaj` runs the „Moje” and „Ulubione” scopes under the reader's session.
- **RLS that gates them:** `favorites_owner_select` (`user_id = current_user_id()`, role `authenticated`; anon has no grant on the table), `recipes_owner_select` (same check) and `recipes_staff_select` (`has_permission('recipes.read')`). `public_recipes` is a definer view with `where hidden_at is null`, so a hidden recipe never embeds.
- **Own recipes that are not public are only the hidden ones.** A merged duplicate is removed from `recipes` (kept in the service-only `recipes_merged_duplicates`) and its favorites are repointed. Pending and failed imports are `recipe_shares` rows, shown by the bell and `/powiadomienia`, never as cards.
- **The issue text is out of date in three places:** it assumes static cards exist; `tags` and `extra_categories` are needed only as filters of `/recipes` and its chip counts, not on any card; `/u/{username}` has been a file since #783 (see below).

#### Cost today

- Not known per route: the project token cannot read Workers Logs, and nobody filtered the dashboard by these two paths. Each visit is one Worker invocation with a session check and 1 or 3 database reads.
- Known (`docs/test-results.md`, 2026-12-30): 500–2,400 `fetch` invocations a day on the whole Worker, 0 `exceededResources` in 14 days, and no signed-in route ended other than `ok`. The spec counted 7 accounts and 16 favorites on 2026-11-05.
- So Phase 4 removes no failure seen today. It removes the last list renders from the 10 ms budget and lets both lists open while the Worker is cold or failing. `priority-low` on the issue is right.

#### Design

**No cards file. A static shell, and the same queries as today, sent from the browser.**

1. **Shell.** Both pages stop reading the session, cookies and `searchParams` on the server. They render `AppShell`, the heading and a client component (`FavoritesList`, `MyRecipesList`) that starts as the skeleton. The export saves them as `public/ulubione.html` and `public/recipes.html`. Each `<main>` carries `data-list-page="ulubione|recipes"`, which the export requires before it saves, as it does for categories and profiles.
2. **`/ulubione` data.** One read, the query of today, through `loadBrowserClient()`: `favorites` → `recipe_id, recipe:public_recipes(card columns)`, `.eq('user_id', userId)`, newest first. `recipe === null` renders `UnavailableRecipeTile`; its „Usuń z ulubionych” becomes a button that calls `browserSession.setFavorite(id, false)` and drops the row, because a form POST to a file answers 405. Hearts read `session.favoriteIds`.
3. **`/recipes` data.** The two reads of today, from the browser: the page of own rows with `count: 'exact'` and the filters from the address (`whereInCategory`, `.contains('tags', [tag])`), and `category, extra_categories` of every own row for the chip counts. The third read goes away: hearts use `session.favoriteIds`. `.eq('user_id', userId)` is required, not only defence in depth: for staff `recipes_staff_select` returns everyone's recipes.
4. **Address in the browser.** `category`, `tag`, `strona`, `shared`, `duplicate` and `q` are read from `location.search` (`useLocationSearch`, as `CategoryResults` and `ProfileResults` do). A chip or „Pokaż kolejne” changes the address with `pushLocation` and runs one small read; „Pokaż kolejne” reads only the next 24 rows and appends them. `?strona=3` opened directly reads rows 0–71 in one request. `q` redirects in the browser to `searchPath(q, 'moje')`. The toasts keep their texts and `clearParam`.
5. **Own hidden recipes.** They come with the same `recipes` read (`hidden_at` is in `MY_OWN_RECIPE_COLUMNS`) and render `UnavailableRecipeTile`, as today. They are in no file, because no file holds any card.
6. **New and removed recipes.** Every visit reads the database, so a recipe added a minute ago is in the list and a deleted one is gone. There is no fetch-missing-rows path and no stale card. The card's link works either way: a recipe without a file is rendered by the Worker.
7. **Refresh while open.** The list is read on mount and again when `menu.myRecipesCount` (for `/recipes`) changes in the session store, which the header already refreshes on each page and on return to the tab; that covers „pojawi się za 1–3 minuty” after an add. `/ulubione` is read on mount only: a heart turned off there stays as an empty heart until the next visit, as today.
8. **Limits.** 24 card rows are 8.9 KB of JSON, 2.1 KB gzipped (measured on `public_recipes`, 2026-12-31). `/recipes` keeps 24 per step and the 984-row cap. `/ulubione` keeps one read of up to 1,000 rows: 300 favorites are about 110 KB of JSON (about 26 KB gzipped) and 300 cards with lazy images, which is acceptable; paging it is a behaviour change and stays out (open question 3).
9. **`RecipeListSnapshot`** („← Ulubione”, „Poprzedni / Następny”) is fed from the loaded rows, as today from the server rows.

**Why not static cards filtered by ids (the plan of 2026-11-05).** It needs a new build artefact (932 public cards, about 80 KB gzipped at 2.1 KB per 24) that every signed-in reader downloads to show a handful, a second path for recipes newer than the build, a third for hidden own recipes (never in a public file), and `tags` and `extra_categories` in every card for the `/recipes` filters. It would save one database read per visit that costs the Worker nothing; Supabase transfer per visit is the same as today, when the Worker makes that read. The files also refresh only on deploy while the deploy hook is missing, so the lists would lag the database for hours.

#### Auth on a static shell

- Both routes leave `PRIVATE_ROUTE_PREFIXES`; otherwise the export, which reads pages as a guest, gets the 307 and saves nothing. They join `GUEST_OPEN` in `middleware.test.ts`, and `/recipes/{slug}` keeps its 301. Once the files exist the Worker does not see these addresses at all.
- **Guest, no session cookie:** an inline script in the page, before the first paint, does `location.replace('/login?next=' + encodeURIComponent(pathname + search))`, the address the middleware sends today (`AUTH_COOKIE` from `auth-cookie.ts`, the pattern of `AUTH_COOKIE_SCRIPT`). The guest sees no list chrome. Without JavaScript a `<noscript>` block says „Zaloguj się, żeby zobaczyć tę listę” with a link to `/login`.
- **Cookie present:** the skeleton shows until `useBrowserSession()` is `user`, then the list loads.
- **Cookie present but the store says `guest`:** the token was rejected and supabase-js removed the cookie (to confirm in PR 1 with an expired token) → the same redirect. If the cookie is still there, the session check could not reach Supabase → „Nie udało się sprawdzić logowania” with „Spróbuj ponownie”, never a redirect, which is the rule `authTransient` follows on the server.
- **Failed list read:** `role="alert"` with „Nie udało się wczytać listy” and „Spróbuj ponownie” (the wording pattern of `/szukaj`).
- `/login` already sends a signed-in reader to `next` and validates it with `safeNext`; nothing changes there.
- **Service worker:** both routes stay „private-page” (network-only, never cached; offline shows the cached home page). Requests with `RSC` or `_rsc` are not intercepted. No change to `sw.js`.
- **Metadata:** `robots: { index: false }` on both pages, since a crawler now gets 200 where it got 307; `robots.txt` keeps disallowing them.

#### Accessibility and skeleton

- The skeleton is one component per list (`FavoritesSkeleton`, `MyRecipesSkeleton`) used by `loading.tsx` and by the client list while it waits, so the two cannot drift. It keeps `LoadingStatus` (`role="status"`) and `aria-hidden` on the bars.
- New e2e `list-skeleton.spec.ts`, modelled on `search-skeleton.spec.ts`: hold the Supabase REST answer, measure skeleton and list at 360–1920 px, compare columns, widths and top offset for both lists.
- After a filter or „Pokaż kolejne” the count is announced in a `role="status"` line (as `ProfileResults` does), results are `aria-busy` while a read runs, and focus stays on the control. „Pokaż kolejne” stays a link with a real address.
- Unchanged and re-checked: `h1`, heart names („Dodaj do ulubionych: {tytuł}”), targets ≥ 48 px, visible focus, no sideways scroll (`pnpm test:reflow`), `UnavailableRecipeTile` button ≥ 48 px.

#### `/u/{username}`

Nothing to do. Profiles are files since #783 (production 2026-12-01): the build saves a page per person with a public recipe, with its metadata in the file, and an unknown username has no file, so the Worker answers the real 404. A person whose first recipe appears after the build is rendered by the Worker until the next build. The Architecture section above is corrected to say so.

#### RSC payload files and client navigation

- `ulubione` and `recipes` join `FILE_BACKED` in `src/lib/rsc-files.ts` and `PAYLOAD_PAGE_RE` in the export (`rsc-files.test.ts` keeps the two equal), and the export saves `/_rsc/ulubione.txt` and `/_rsc/recipes.txt`. A menu link then reads the payload file; the query (`?category=`) is ignored by the file and read by the client list.
- `redirect('/recipes?shared=1')` in the add-recipe Server Action stays: the action's response is expected to carry the target page, rendered by the Worker, which is now the shell with no session and no read (to confirm in PR 2 on Next 16.5.3). The 303 answers of `/share` and `/api/recipes/delete` become plain GETs of the file. The three `revalidatePath('/ulubione')` calls have nothing left to revalidate and are removed.
- A tab opened before the deploy gets a payload with another build id and loads the page in full, as every file-backed page does.

#### Security and privacy

- **Nothing private in a file.** The export reads the pages without a cookie, so a file can hold only the shell. A unit test asserts that the saved HTML and payload of both pages contain the marker and no `/przepis/` link.
- **RLS is the only gate**, as it already is for hearts, home rows and scoped search: `favorites_owner_select`, `recipes_owner_select`; `recipes_staff_select` is why the owner filter is explicit. No new policy, grant, view or RPC.
- **What a signed-out or other person can observe:** that the two addresses exist and what the empty shell looks like. Lists, counts and ids come only from Supabase with the reader's own token.
- **In the browser:** the loaded list is kept in memory keyed by user id and dropped when the user changes (the `lastLoaded` pattern of `home-content.tsx`). `RecipeListSnapshot` writes titles to `sessionStorage`, as today. Sign-out already clears caches.
- **Privacy policy:** no new recipient; signed-in readers' browsers already call Supabase on every page.

#### Risks and rollback

- **A staff account without the owner filter** would list everyone's recipes: covered by a unit test on the query builder.
- **Supabase slow or down:** today the page fails on the Worker; after, the shell loads and the list shows the retry. Better, not worse.
- **Token refresh in the browser** on a page that needs the session at once: already exercised by hearts and `/szukaj?zakres=moje`; the undecided state above covers the failure.
- **Sizes above are estimates** for accounts with hundreds of items; only the 24-row figure is measured.
- **Rollback:** PR 3 is reverted by removing the two paths from the export (the Worker renders the shell again). PRs 1 and 2 are reverted by `git revert`; no data and no schema change anywhere.

#### Test plan

- **Unit:** query builders (owner filter, category, tag, range, count); address parsing and `myRecipesHref`; guest and undecided branches of the guard; „Usuń z ulubionych” through `setFavorite`; list cache dropped on user change; `middleware.test.ts` (`GUEST_OPEN`, `/recipes/{slug}` still 301); `rsc-files.test.ts`; export markers and the no-card assertion.
- **E2E on dev with the QA accounts** (`/api/dev/login?as=full|free`), read-only except one heart that is removed again: both lists render the same cards as before the change; category chip, tag, „Pokaż kolejne”, direct `?strona=2`; hidden row if the QA account has one; free account sees the empty state; guest is redirected with `next`; `list-skeleton.spec.ts`; `pnpm test:reflow`. Never add a recipe as QA.
- **Production after each deploy:** `pnpm smoke:prod`; as a guest, `/ulubione` and `/recipes` land on `/login?next=…`; after PR 3 both answer 200 from the asset layer (no Worker invocation in the dashboard for a signed-in visit, checked by the owner in Chrome) and a menu link requests `/_rsc/ulubione.txt`. Signed-in checks on production need the owner's account; results go to `docs/test-results.md`.

#### Implementation breakdown

Each PR ships alone and is merged before the next starts.

20. **PR 1, `/ulubione` in the browser.** Static shell, `FavoritesList`, the guard (inline redirect, undecided state), shared skeleton, the unavailable row without a Server Action, route out of `PRIVATE_ROUTE_PREFIXES`, noindex. Still served by the Worker, which now renders a shell with no session and no read. **Done when:** QA `full` and `free` see the same favorites as before, a guest lands on `/login?next=%2Fulubione`, and the skeleton test passes.
21. **PR 2, `/recipes` in the browser.** The same for „Moje przepisy”: both reads, filters, counts, „Pokaż kolejne”, toasts and the `q` redirect from the address. If it passes 200 changed lines, the guard and skeleton helpers from PR 1 are reused and the toasts move to a follow-up. **Done when:** QA `full` sees the same list, counts and filters as before, each chip and „Pokaż kolejne” makes one read, and a guest is redirected with the full `next`.
22. **PR 3, files and payloads.** Export both pages and their payloads, extend the two path patterns, `docs/recipe-files.md`, `smoke:prod` asserts the marker on both pages. **Done when:** production serves both without a Worker render, in-app links read `/_rsc/*.txt`, and the measurement is in `docs/test-results.md`.

#### Open questions for the owner

1. **No cards file: read the lists straight from Supabase in the browser?** Recommended: yes. It is less code, always fresh, and handles hidden and new recipes without extra paths; the issue's "static cards" wording is dropped.
2. **A guest who opens `/ulubione` or `/recipes` gets 200 and a redirect made by the browser, not a 307.** Recommended: accept. With JavaScript the result is the same; without it the reader sees a short „Zaloguj się” page.
3. **Keep `/ulubione` unpaged (every favorite at once)?** Recommended: yes for now; add „Pokaż kolejne” in a separate issue when an account passes about 200 favorites.
4. **Is Phase 4 worth doing now?** Recommended: PR 1 and PR 2 when the queue is free, since they also remove the Worker's database reads for these pages (one and three per visit); nothing fails today, so it should not jump ahead of fixes.
