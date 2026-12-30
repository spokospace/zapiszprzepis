# Reguły projektu zapiszprzepis

## Commits, issues and PRs — English only

Git commit subjects **and** bodies, and every issue and PR title, description and comment (reviews, label rationale, claim/status comments, backlog adoption comments included), must be written in English, even when `plan.md`, `change.md`, prompts or the conversation are in Polish.

**Why:** Keeps the git log consistent with the project's already-English file and identifier names (`createSupabaseServerClient`, `signInWithEmail`, …) and with the broader open-source convention. Polish words in Conventional-Commits subjects (observed during F-01 phase commits, e.g. „bootstrap środowiska Supabase", „klienty SSR + proxy") create mixed-language history that future tooling and contributors have to work around.

**How to apply:**
- English in commit subjects and bodies, including the phase-end ritual `<type>(<change-id>): <phase title> (p<N>)` — translate the Polish phase title from `plan.md` to a short English phrase rather than copying verbatim.
- The epilogue commit's "close out plan" body is also English.
- When proposing a commit message via `AskUserQuestion`, draft it in English; the user can still override.
- Issues and PRs: title, body and every comment in English. Polish UI copy is quoted verbatim in quotes or backticks (e.g. „Dodaj do ulubionych”, `Dodała/Dodał`); the surrounding sentence is English. Design-handoff files under `.ai/design/` have English kebab-case names (`recipe-versions.dc.html`, `changes-mobile-navigation.md`; no spaces or Polish letters), while their content stays Polish because the site is in Polish. When importing a handoff, rename its files and directories; in `.dc.html` files the `<dc-import name="…">` value is the file name, so rename it too.
- Existing Polish issue bodies (e.g. epic #201) are not rewritten just for language; translate a section only when the issue is edited for another reason.
- `plan.md`, `change.md`, specs under `.ai/specs/`, and chat stay in whichever language they were started in.

## One account (`spokospace`) — review and merge

The project has exactly one GitHub account, `spokospace`: owner, author of every PR (Claude sessions included) and the reviewer. **A PR whose tests pass may be merged.**

**Why:** GitHub blocks approving or requesting changes on your own PR, and every PR here is "your own". Rules built for several people (skip self-authored PRs, wait for an approval or a separate QA reviewer) would block every PR forever.

**How to apply:**
- Never skip a PR because its author is `spokospace` (`om-review-prs` and the other `om-*` skills included). Post the review as a `COMMENT`; the pipeline label (`merge-queue` / `changes-requested`) carries the verdict.
- Merge (squash) when both hold: the validation gate — `pnpm typecheck`, `pnpm lint`, `pnpm test` — passes on the PR head merged with the current `master`, and the PR's **`CI` check** (GitHub Actions, `.github/workflows/ci.yml`) is green on the current head. `CI` runs the same three commands plus the OpenNext Worker build and the Worker size check (`pnpm measure:worker`, fails above 2900 KiB gzipped; the free-plan limit is 3 MiB) and the Worker smoke check (`pnpm smoke:worker`: starts the built Worker locally and requests `/api/health`, `/login`, an unknown address and `/`, #820). It is the only check a PR has: Workers Builds runs only on `master` (preview builds for PR branches are off to save Cloudflare build minutes). After merging, confirm the `master` build passed (`SDLC.md`). Manual QA (`needs-qa`) is advisory for this account; this rule overrides the QA gate in `SDLC.md`. Note on the PR that it merged on green tests without manual QA.
- Still never merge: a draft, a PR with a merge conflict, a PR whose `CI` check is red or still running, a PR labeled `do-not-merge` / `blocked`, or one whose description or runbook requires a manual production step first (e.g. a migration applied through the Management API) until the owner confirms that step is done. `master` has no branch protection, so GitHub does not enforce the `CI` check; this rule and the merge skills do.

## Small slices, one change at a time

Work goes out in small slices, and each slice is merged as soon as it is green. Only one change is in progress in this repository at a time, across all Claude sessions and the Paperclip agent `dev-zapiszprzepis`.

**Why:** Owner, 2026-12-28: „musimy pracować zawsze na drobnych slices i od razu je mergować, aby nie robić konfliktów, trzeba ustawić odpowiednie flow, aby nie zaczynać zmian w 20 sesjach, bo przy tej stronie może to generować później więcej problemów”.

**How to apply:**
- **Before the first edit** run `gh pr list --state open` and `gh issue list --label in-progress`. If a PR is active (not from Renovate, not labeled `needs-human`, `do-not-merge` or `stale`) or an issue is claimed, finish and merge that first, or tell the owner and wait. Reading, planning and reviewing are always fine. Exception: a fix for broken production.
- **One slice = one PR:** at most 10 files and about 200 changed lines without tests and generated files. It works on its own and can go to production at once, because a merge to `master` deploys. Split a bigger issue into a checklist in an issue comment; every PR says `Refs #N`, the last one `Closes #N`.
- **Always branch from fresh `origin/master`**, never from an unmerged branch. Merge `origin/master` in again before the push.
- **Merge the same day**, by the rule in "One account" above, then remove the branch and the worktree. Do not start the next slice before the previous one is merged.
- A PR that has to wait for the owner gets `needs-human` and a comment with the one decision it waits for. Do not build further work on top of it.
- **The Paperclip queue** (label `paperclip-implement`) follows the same rule: it waits while any active PR is open, so a forgotten laptop PR stops the agent. An issue labeled `paperclip-implement` or `implementation-queued` belongs to the agent; do not start it on the laptop.

## Po każdym deployu i każdej zmianie sekretu: `pnpm smoke:prod`

Po każdym buildzie `master` (Workers Builds) i po każdej zmianie zmiennej albo sekretu Workera (panel Cloudflare, `wrangler secret put`) uruchom `pnpm smoke:prod`. Skrypt otwiera publiczne strony produkcji i sprawdza, czy każdy plik `/_next/static` (CSS, JS, fonty), do którego się odwołują, zwraca 200. Potem otwiera 30 losowych przepisów po jednym razie, bez ponawiania, i kończy się błędem, gdy więcej niż jeden się nie otworzy. Exit 1 = produkcja jest zepsuta.

**Dlaczego:** 2026-10-22 zapis sekretu `JINA_API_KEY` w panelu od razu wdrożył nową wersję Workera („Add secret: …”, źródło Dashboard), której HTML odwoływał się do nieistniejących plików: cała strona bez CSS i z `ChunkLoadError`, mimo że ostatni build był zielony. Zielony build nie dowodzi, że produkcja działa.

**Jak stosować:**
- „Zrobione/wdrożone” piszesz dopiero po `✓` ze `pnpm smoke:prod` na produkcji (obok sprawdzenia samej zmiany).
- Czerwony wynik: Cloudflare → Workers & Pages → zapiszprzepis-app → **Builds** → **Retry** przy ostatnim buildzie `master` (wgrywa kod i pliki razem; sekrety zostają), potem skrypt jeszcze raz. Token projektu nie ma uprawnień do Builds, więc Retry idzie przez panel (patrz „Dostęp agenta do Cloudflare”).
- Sekret zmieniaj, gdy żaden build nie trwa, i od razu po nim zrób Retry buildu `master` + `pnpm smoke:prod`.
- Domyślnie skrypt sprawdza `https://zapiszprzepis.pl` i tak go uruchamiaj. Adresy `workers.dev` i adresy podglądu wersji (`<version>-zapiszprzepis.<subdomain>.workers.dev`) są wyłączone (`workers_dev: false`, `preview_urls: false` w `wrangler.jsonc`, od 2026-12-16, po blokadach Workera zgłaszanych właśnie na adres `workers.dev`), więc nie podawaj ich jako argumentu. Argument służy tylko innemu hostowi, który publicznie serwuje aplikację. Wersji nie da się sprawdzić przed wdrożeniem na produkcję.

## Wyniki testów zapisuj na bieżąco w `docs/test-results.md`

Każdy pomiar produkcji, test obciążeniowy, próbę migracji i porównanie rozwiązań dopisz do [docs/test-results.md](docs/test-results.md) od razu po wykonaniu: co mierzono, jak, wynik i czego wynik nie dowodzi. Nowe wpisy na górze, godziny w UTC.

**Dlaczego:** właściciel chce mieć kontekst w repozytorium (decyzja 2026-11-06). Wyniki zostające w czacie albo w pamięci agenta giną dla kolejnych sesji.

**Jak stosować:**
- Dopisz wpis w tym samym PR, którego dotyczy pomiar. Pomiar po scaleniu: osobny PR tylko z dokumentacją.
- Nieudane próby i odrzucone rozwiązania też zapisuj, z powodem.
- Pliki z wynikami i badaniami mają angielskie nazwy (`test-results.md`, `static-architecture-research-2026-11.md`); treść może zostać po polsku.
- Rutynowych przebiegów `pnpm test`, `lint` i `typecheck` nie zapisuj. `pnpm smoke:prod` dopisz, gdy jest częścią pomiaru albo wyszedł czerwony.

## Dostęp agenta do Cloudflare

Produkcję serwuje Worker **`zapiszprzepis-app`** na koncie `7a4ca044…` (Szymon.spoko.space). Stary Worker `zapiszprzepis` jest od 2026-12-16 zablokowany przez Cloudflare (sprawa 02490659) i niczego nie serwuje: jego wersje i buildy nic nie mówią o produkcji. Zanim napiszesz „nie mam dostępu”, uruchom `pnpm exec wrangler whoami` i pokaż wynik.

**Dlaczego:** ta reguła przez dwa tygodnie twierdziła, że agent nie ma dostępu, choć token projektu działał, więc agenci odsyłali właściciela do panelu bez sprawdzenia (#566). Osobno wtyczka MCP Cloudflare, zalogowana na inne konto, utworzyła bazę D1 na złym koncie i wywaliła build (#636).

**Jak stosować:**
- **Wrangler + token projektu** (`CLOUDFLARE_API_TOKEN` i `CLOUDFLARE_ACCOUNT_ID` z `.claude/settings.local.json` głównego checkoutu): działają odczyty Workera (`deployments list`, `secret list`, `versions view`). Zapisu (`secret put`) nikt jeszcze nie sprawdził. Token nie ma uprawnień do Builds, R2 ani D1.
- **Panel w Claude in Chrome** (zalogowany jako Szymon.spoko.space): to, czego token nie obejmuje, np. Retry buildu, logi Workers Builds, D1. Gdy sesja nie ma Chrome, poproś właściciela.
- **Wtyczka MCP Cloudflare: nigdy w tym projekcie.** Jest zalogowana na konto cnk.one (`fff59bee…`), nie na konto Workera.
- `wrangler whoami` pokazuje inne konto albo błąd 10000: sesja nie ma tokenu projektu. To nie znaczy, że dostępu nie ma. Przed każdym zapisem sprawdź, czy konto to `7a4ca044…`.
- Deploy kodu tylko przez Workers Builds z `master` do `zapiszprzepis-app`. Nie deployuj z tej maszyny. Po merge sprawdź na commicie check „Workers Builds: zapiszprzepis-app” i czy `https://zapiszprzepis.pl/recipe-files-version.json` ma dzisiejszą datę. 2026-12-22 zielony check starego Workera wyglądał jak wdrożenie, a produkcja stała na wersji z 17.12.
- `wrangler.jsonc` ma `vars` bez `keep_vars`, więc zwykła zmienna dodana w panelu znika przy najbliższym buildzie. Trwały przełącznik to wpis w `vars` (PR) albo sekret (`wrangler secret put`).

## Skeleton (`loading.tsx`) zawsze zgadza się z układem strony

Każdy ekran, który ma `loading.tsx` (przepis `przepis/[slug]`, lista `recipes`, `ulubione`), ma skeleton o **tym samym układzie** co strona po wczytaniu: te same kolumny, szerokości, odstępy i przesunięcie od góry, na każdej szerokości (telefon, tablet, desktop). Zmiana układu strony i zmiana jej skeletona to **jeden PR**, nigdy „skeleton później”.

**Dlaczego:** 2026-10-29 skeleton przepisu był ręczną kopią układu i został w tyle po #604 (nagłówek `1fr | 1.6fr` zamieniony na dwie równe kolumny): na desktopie zdjęcie miało 400 px zamiast 524, treść zaczynała się 32 px wyżej, a po wczytaniu cała strona skakała (#637, #638). Na telefonie przyciski w skeletonie zapadały się do zera wysokości.

**Jak stosować:**
- Układ (kolumny, odstępy, ramka zdjęcia, stałe wysokości) trzymaj w jednym miejscu, które czytają i strona, i skeleton: dla przepisu to `src/app/przepis/[slug]/_components/recipe-split.ts`. Nie kopiuj klas ręcznie do `loading.tsx`. Nowy ekran ze skeletonem robi to samo (plik ze stałymi obok strony).
- Dodajesz, usuwasz albo przesuwasz blok na stronie (nowy wiersz, nowy przycisk, zmiana wysokości linii) → w tym samym PR dodaj, usuń albo przesuń odpowiadający mu wiersz w `loading.tsx`.
- Sprawdzaj pomiarem, nie okiem: `e2e/recipe-skeleton.spec.ts` trzyma żądanie RSC, mierzy skeleton i stronę przy 360–1920 px i porównuje kolumny, szerokości, odsunięcie od góry i zdjęcie. Wymaga builda produkcyjnego (w `next dev` linki nie są prefetchowane i skeleton się nie pokazuje): `pnpm build && E2E_PORT=7733 pnpm exec next start -p 7733`, potem `E2E_PORT=7733 pnpm test:skeleton`. Skeleton innego ekranu dostaje taki sam test.
- Wysokości zależne od danych (długość opisu, liczba składników, box „inne wersje”) mogą się różnić; kolumny i odsunięcia nie.
- Skeleton nie ma `flex-1` / `flex-[n]` w kolumnie (w kolumnie `flex-1` ma bazę 0 i zapada wysokość): proporcje szerokości dawaj tylko dla układu w wierszu.

## Przebudowa (epik E01) — zasady projektowe: WCAG, czytelność, model

Obowiązują **każdy ekran** przebudowy (publiczna aplikacja, wysoka czytelność; grupa docelowa obejmuje osoby starsze). Backlog: `.ai/specs/backlog-przebudowa.md`. Tokeny i prymitywy: `src/app/globals.css` + `src/app/components/ui/`.

- **WCAG 2.2 AA to standard każdego ekranu:** kontrast tekstu ≥ 4,5:1 (duże nagłówki 3:1), elementy UI i obramowania pól 3:1, cele dotyku ≥ 48 px, widoczny focus (`outline: 3px solid #1d4ed8; offset 2px`), linki podkreślone, ikony zawsze z podpisem (jedyny wyjątek: serce na zdjęciu karty — patrz „Ulubione” niżej).
- **Czytelność dla starszych osób:** treść 19 px (mobile), tekst pomocniczy ≥ 16 px w kolorze `#374151`, przyciski główne 56 px, bez przewijania strony w poziomie (WCAG 1.4.10, pilnuje `pnpm test:reflow`). Wyjątek: karuzela kart (`CardCarousel`) przewija się w swoim pasku. Żadnego gestu bez przycisku-odpowiednika, więc karuzela ma zawsze przyciski „Poprzednie” / „Następne”.
- **Pomarańcz z białym tekstem to `#c2410c`** — nigdy `#f97316` ani `#ea580c` z białym tekstem (2,8:1). Używaj tokenów (`bg-action`, `text-ink`, `border-field`…), nie surowych hexów.
- **Model:** jeden przepis na dany link źródłowy (globalny dedup, bez duplikatów). Publiczny slug bez loginu: `/przepis/{nazwa}`. „Moje przepisy” = dodane przeze mnie jako pierwsza osoba; gdy ktoś doda link, który już jest, przepis trafia do jego Ulubionych. „Ulubione” = serce, dowolne przepisy (nigdy gwiazdka): na stronie przepisu przycisk z podpisem; na kartach list samo serce w białym kółku 48 px na zdjęciu, z nazwą dostępną dla czytników („Dodaj do ulubionych: {tytuł}”).
- **Źródło zamiast loginu** na kartach i przepisie (np. `aniagotuje.pl`, „YouTube · {kanał}”). „Kto dodał”: drobna linijka „Dodane przez {nazwa}” z linkiem do `/u/{username}` — zawsze neutralnie, bez formy wg płci; profil `/u/{username}` też neutralny (decyzja właściciela 2026-10-28, #376: polityka prywatności obiecuje, że płci nie pokazujemy innym, a przy dwóch płciach „Dodała/Dodał” ją zdradza). Gość nie dostaje formy płci z bazy (`public_recipes.author_gender_form` = null, `profile_gender_form()` bez grantu dla anon/authenticated).
- **Badge źródła = ikona/logo + skrócony tekst** (decyzja właściciela, nadpisuje makiety i handoff README §39 „Facebook · {profil}”; **nie cofać do prefiksu „Facebook ·”**). Logo platformy niesie nazwę platformy, więc tekst jest możliwie krótki: **Facebook → logo „f” + sama nazwa autora** („Kulinarna Wiola”, bez słowa „Facebook”; gdy autor nieznany — samo „Facebook”); YouTube → „YouTube · {kanał}”; blog → domena bez `www.` lub skrót nazwy (`blogspot`/`wordpress`). Ogon marketingowy po spacjowanym myślniku ucinany (`trimAuthorTail`, #413). Źródłem prawdy są `src/lib/recipe-source.ts`, `src/app/components/source-badge.tsx` i ich testy — nie makiety `.dc.html`.
- **Dostęp:** gość przegląda i szuka; zalogowany (Facebook/Google) ma ulubione i galerię; dodawanie przepisów tylko z pełnym dostępem (kod lub płatność). Płeć opcjonalna: żadnego wymuszonego pytania po logowaniu („lepiej coś neutralnego niż wyskakujące okno”, #376); bez płci piszemy do użytkownika neutralnie. Podana płeć jest nieedytowalna i wpływa tylko na to, co użytkownik widzi o sobie (powitania, „Dodałaś”).
- **Wariant projektowy:** styl 1c (wysoka czytelność) + struktura nawigacji 1a. Wariant 1b (dolna nawigacja) niewdrażany.
- **Nagłówek (decyzje właściciela, nadpisują starsze makiety i specy):**
  - Nazwa to zawsze „Zapisz Przepis” (dwa słowa); w zdaniach z odmianą „w aplikacji Zapisz Przepis”; adres „zapiszprzepis.pl” (#339, pilnuje `brand-logo.test.ts`).
  - Nagłówek poniżej 1024 px, dla wszystkich (gość, zalogowany, pełny dostęp): napis „Zapisz Przepis” (sam tekst, bez ikony) · „Szukaj” · „MENU” (handoff v8, #340). Od `lg` logo = ikona `logo-icon.svg` + napis. To samo logo z ikoną (`BrandLogo`) na ekranach konta: `/login`, `/signup`, `/forgot-password`, `/reset-password`, `/auth/confirm`. Zawsze przez `src/app/components/brand-logo.tsx` (`BrandLogo` / `LogoIcon` + `LogoWordmark`); nigdy `logo-lettering.svg` ani stare `logo.svg` (#320, #331, #334 — pilnuje `brand-logo.test.ts`).
  - „Dodaj przepis” w nagłówku tylko od `lg`; poniżej jest w MENU („Moje”, bez pełnego dostępu z kłódką) i jako kafel na stronie głównej (#340). „Szukaj” ukryty na `/szukaj`.
  - „Powiadomienia” poniżej `lg` to wiersz w MENU („Moje”) + licznik na przycisku MENU; dzwonek w nagłówku tylko od `lg` (#323). Gość: „Zaloguj się” / „Załóż konto” są w MENU (#324), od `lg` w nagłówku.
  - Jeden link wstecz na ekran: „← Wróć” zastępuje logo pod stroną startową. Na stronie przepisu otwartej z listy nagłówek nazywa listę („← Wyniki”, „← Ciasteczka”) — poniżej `lg` nie ma osobnego paska listy ani „N z M”; od `lg` zostaje rząd A9 (#344, zastępuje #324 dla strony przepisu).
  - Źródłem prawdy jest `src/app/components/app-header.tsx` i jego testy — handoff `.dc.html` w tych punktach jest nieaktualny.

<!-- BEGIN @przeprogramowani/10x-cli -->

## Styl 1b i handoffy 13–17 — co jest zdecydowane (stan na 2026-11-04)

Makiety i instrukcje projektanta leżą w `.ai/design/` — zacznij od `.ai/design/README.md` (indeks, kolejność ważności, co zbudowano i czym kod świadomie różni się od makiet). Makiety `.dc.html` to referencje, nie kod; przy konflikcie wygrywa ten plik i kod z testami.

- **Promienie tylko z tokenów:** `rounded-pill` (przyciski, chipy, pola wyszukiwania, serce) i `rounded-tile` (4 px: karty, zdjęcia, ramki, inputy, komunikaty). Nigdy `rounded-[Npx]`, `rounded-field` ani `rounded-card` (aliasy usunięte, pilnuje `src/lib/radius-tokens.test.ts`). Wyjątek: panel podpowiedzi wyszukiwania ma `rounded-2xl` (16 px) według handoffu.
- **Przyciski:** główny `#c2410c` + biały tekst; drugorzędny biały z ramką 2 px `border-ink` (`buttonClasses('outline')`). Karta przepisu bez ramki i tła, plakietka źródła to płaska biała zakładka (`left-px`, `bottom-1.5`), serce 48 px z cieniem.
- **Zdjęcia kroków tylko dla zalogowanych** (decyzja właściciela, 2026-10-21): filtruje serwer (`visibleStepImages` w `src/lib/steps.ts`), gość dostaje sam tekst kroków, bez zdjęć, przełącznika i lightboxa. Nie przywracaj ich gościom.
- **„← Wróć” na przepisie** prowadzi do ekranu, od którego zaczęło się przeglądanie (strona główna, kategoria, Ulubione, Moje przepisy, wyniki wyszukiwania), nazwanego w napisie; punkt powrotu jest w `sessionStorage` (`src/lib/return-point.ts`) i ustawiają go tylko te ekrany, nigdy przepisy. „Poprzedni” tylko dla przepisu otwartego z listy.
- **Strona główna (handoff 14):** jedna kolumna, widoczna etykieta pola, „Powiedz, czego szukasz” poza polem (wiersz „albo” + przycisk, tylko gdzie jest Web Speech API), „Często szukane” w hero dla gościa i zalogowanego (5 haseł, 4 na telefonie), „Przepis dnia” osobnym blokiem 7fr/5fr pod linią. Nie ma baneru „wymaga uwagi” w hero (powiadomienia tylko w menu) i nie ma podpowiedzi pod polem hero — to byłaby nowa funkcja, nie dodawaj bez decyzji.
- **Inne wersje przepisu (handoff 16):** nagłówek z dopełniaczem z mapy `DISH_GENITIVE` (`src/lib/dish-versions.ts`; brak dania w mapie → „Inne wersje tego dania”), karta z sercem, „Ma dodatkowo / Nie ma” zwykłym czarnym pogrubieniem (kolor nie niesie znaczenia, WCAG 1.4.1) i max 2 wiersze, 3 kolumny od `lg`, karuzela z kartami 270 px na telefonie.
- **Filtr tagów kategorii:** na telefonie jeden wiersz przewijany w poziomie z „Więcej ›” / „‹ Wstecz” sięgającymi krawędzi ekranu; strona ma wszystkie karty kategorii, więc kliknięcie chipa filtruje je od razu w przeglądarce, bez zapytania do serwera (#739). Chipy zostają zwykłymi linkami (adres do udostępnienia i dla wyszukiwarek); bez JS link otwiera listę bez filtra, bo kategoria jest jednym plikiem dla każdego wariantu adresu.
- **Zmiana logiki to osobne issue**, nie część PR-a ze stylem (zasada samego handoffu: „nie zmieniaj istniejącej logiki”).

## 10xDevs AI Toolkit — Moduł 3, Lekcja 1

Rozpocznij Moduł 3, tworząc **trwałą umowę jakościową opartą na ryzyku** przed napisaniem jakiegokolwiek testu — a następnie przeprowadzaj każdą fazę wdrożenia przez standardowy łańcuch zmian.

```
PRD + mapa drogowa + archiwum
        │
        ▼
   /10x-test-plan  ──►  context/foundation/test-plan.md  (strategia §1–§5 zamrożona + książka kucharska §6 rośnie)
        │
        ▼  (jedna faza wdrożenia na raz, /clear między przekazaniami)
   /10x-new ──► /10x-research ──► /10x-plan ──► /10x-implement
```

`/10x-test-plan` to **stanowy orkiestrator**, a nie jednorazowy generator. Przy pierwszym uruchomieniu zapisuje fazowe wdrożenie do `context/foundation/test-plan.md`. Przy każdym kolejnym uruchomieniu ponownie wyprowadza stan z artefaktów na dysku i przedstawia następne przekazanie. Lekcja koncentruje się na **strategii i sekwencjonowaniu wdrożenia, a nie na konfiguracji**. Hooki, serwery MCP i YAML CI są konfigurowane w późniejszych lekcjach tego modułu.

### Router zadań — Od czego zacząć

| Umiejętność | Kiedy jej użyć |
| --- | --- |
| **Strategia jakości jako plik reguł (fokus lekcji)** | |
| `/10x-test-plan` | Masz PRD (i idealnie mapę drogową oraz kilka zarchiwizowanych fragmentów) i zamierzasz napisać pierwsze testy projektu, lub zauważyłeś, że testy generowane przez AI lądują na pomocnikach, podczas gdy krytyczne przepływy pozostają niepokryte. Pierwsze wywołanie uruchamia odkrywanie (PRD + mapa drogowa + archiwum + skan gorących punktów), 5-pytaniowy wywiad z użytkownikiem i przejście syntezy z obowiązkową kontrolą challengera, a następnie zapisuje `test-plan.md` w `context/foundation/` z mapą ryzyka (5–7 scenariuszy awarii), tabelą fazowego wdrożenia, tabelą stosu, tabelą bramek jakości, sekcją książki kucharskiej (`§6`, wypełnia się w miarę realizacji faz) i sekcją przestrzeni negatywnej (czego celowo nie testujemy). Kolejne wywołania posuwają wdrożenie o jedno przekazanie na raz. |
| `/10x-test-plan --status` | `test-plan.md` już istnieje i chcesz uzyskać zwięzłą migawkę stanu wdrożenia — które fazy są `not started`, `change opened`, `researched`, `planned`, `implementing` lub `complete`, i jakie jest następne działanie. Nie wykonuje żadnej pracy; bezpieczne do uruchomienia w dowolnym momencie. |
| `/10x-test-plan --refresh` | `test-plan.md` już istnieje i jedno z: pojawiło się nowe ryzyko z top-3 z mapy drogowej lub archiwum, data `checked:` narzędzia jest starsza niż trzy miesiące, zmienił się stos technologiczny projektu, lub §7 przestrzeń negatywna nie odpowiada już temu, w co wierzy zespół. Otwiera nowy folder zmian `test-plan-refresh-<RRRR-MM-DD>` zamiast edytować przewodnik na miejscu. |

### Łańcuch wdrożenia — co dzieje się po napisaniu przewodnika

Tabela §3 *Phased Rollout* przewodnika jest stanem orkiestratora. Dla każdego wiersza innego niż `complete` orkiestrator wybiera następne przekazanie na podstawie tego, które artefakty istnieją w `context/changes/<change-id>/`:

| Stan na dysku | Następne przekazanie | Status zmienia się na |
| --- | --- | --- |
| brak folderu zmian | `/10x-new <change-id>` | `change opened` |
| tylko `change.md` | `/10x-research` (z krótkim opisem ryzyk do zweryfikowania) | `researched` |
| `+ research.md` | `/10x-plan` (z ograniczeniami koszt × sygnał + aktualizacja książki kucharskiej) | `planned` |
| `+ plan.md` z oczekującymi elementami `## Progress` | `/10x-implement <change-id> phase <N>` | `implementing` / `complete` |
| `+ plan.md` w pełni `[x]` | Oznacz wiersz §3 jako `complete`; przejdź do następnego oczekującego wiersza | — |

Każde przekazanie to **punkt STOP**. Orkiestrator kopiuje następne polecenie do schowka, prosi użytkownika o `/clear` i uruchomienie go, a następnie kończy działanie. Ponownie wywołaj `/10x-test-plan` (bez argumentów), aby przejść dalej.

### Reguły priorytetyzacji opartej na ryzyku

- Ryzyka to **scenariusze awarii w kategoriach użytkownika / biznesowych**, a nie nazwy testów. „Wylogowany użytkownik uzyskuje dostęp do płatnych treści za pomocą nieaktualnego tokena” to ryzyko; „testowanie formularza logowania” nie.
- Od 5 do 7 ryzyk. Mniej jest zbyt ogólne; więcej sprawia, że priorytetyzacja jest bezużyteczna.
- Wpływ i prawdopodobieństwo to oceny użytkownika/biznesu, a nie złożoność techniczna.
- Każde ryzyko ma swoje źródło: sekcja PRD, zarchiwizowany fragment, wpis w mapie drogowej, pytanie z wywiadu Fazy 2, **katalog** gorących punktów z liczbą zmian, lub ograniczenie stosu technologicznego. Brak wymyślonych ryzyk.
- **Sygnał, a nie wiedza.** §2 cytuje *dowody, które podniosły ryzyko*, nigdy plik jako „miejsce, w którym występuje awaria”. Kotwice plik:linia, nazwy funkcji, nazwy schematów i nazwy modułów są zabronione w §2 — należą do danych wyjściowych `/10x-research`, generowanych dla każdej fazy wdrożenia w stosunku do bieżącego kodu. Plan jest specyfikacją QA; nie jest audytem kodu.
- Pokrycie nie jest metryką. **Pokrycie ryzyka** jest metryką.

### Reguły mapowania dwuwarstwowego

- Najpierw warstwa klasyczna: wygrywa najtańszy test, który daje prawdziwy sygnał. Promuj do e2e tylko wtedy, gdy żadna tańsza warstwa nie pokrywa ryzyka.
- Druga warstwa natywna dla AI, i tylko tam, gdzie dodaje sygnał, którego klasyczne testy nie dają tanio.
- Każdy wiersz natywny dla AI ma linię **„Kiedy NIE używać”**. Jeśli nie możesz jej napisać, usuń wiersz.
- Każda nazwa narzędzia zawiera datę `checked: <RRRR-MM-DD>`. Nazwy narzędzi są przykładami kategorii, a nie rekomendacjami.
- Obie warstwy muszą być niepuste w ostatecznym przewodniku, jeśli projekt tego wymaga. Tylko klasyczna to plan z 2020 roku; tylko natywna dla AI to szum. Fazy natywne dla AI nie są obowiązkowe — włącz je tylko wtedy, gdy brief uzasadniał je pod względem kosztu × sygnału.

### Reguły bramek jakości

- Wymagane bramki (lint, typecheck, unit+integration, e2e na krytycznych przepływach) muszą odpowiadać rzeczywistym krokom CI. Jeśli wymagana bramka nie jest jeszcze podłączona, oznacz ją jako `required after §3 Phase <N>` i pozwól nazwanej fazie wdrożenia ją podłączyć.
- Hook po edycji jest **zalecany lokalnie**, a nie jako substytut CI.
- Wielomodalny przegląd wizualny jest **selektywny**, stosowany do 1–3 krytycznych ekranów, a nie do każdej strony.
- Awaryjne rozwiązanie oparte na wizji (Anthropic Computer Use lub OpenAI CUA) jest zarezerwowane dla powierzchni niedostępnych dla DOM; drogie na akcję.

### Wzorce książki kucharskiej (§6) — wypełnia się z czasem

`test-plan.md` to zarówno fazowa strategia, jak i **rosnąca książka kucharska**. §6 zaczyna się jako miejsca docelowe (`TBD — see §3 Phase <N>`) i wypełnia się stopniowo — plan każdej fazy wdrożenia kończy się podfazą, która aktualizuje odpowiedni wpis w §6 (lokalizacja, nazewnictwo, test referencyjny, polecenie uruchomienia). Po zakończeniu Modułu 3, §6 staje się kanoniczną odpowiedzią na pytanie „jak dodać test dla X w tym projekcie?” — i to, co `/10x-tdd` czyta w Lekcji 2.

### Granice lekcji

- Nie pisz kodu testowego. To jest Lekcja 2 (`/10x-tdd` i tworzenie testów jednostkowych).
- Nie konfiguruj hooków, cyklu życia hooków ani hooków debugowania. To jest Lekcja 3.
- Nie konfiguruj serwerów MCP, API Playwright, kodu e2e ani kodu scenariuszy multimodalnych. To jest Lekcja 4.
- Nie uruchamiaj przepływu pracy od błędu do poprawki do testu regresji. To jest Lekcja 5.
- Nie twórz potoków CI/CD od podstaw ani nie pisz YAML GitHub Actions. Przewodnik nazywa bramki; konfiguracja jest własnością Modułu 1 Lekcji 5 i Modułu 2 Lekcji 5.
- Nie testuj modeli multimodalnych. Cytuj kryteria (koszt, opóźnienie, przyjazność dla agenta), nigdy ranking.
- Nie czytaj bazy kodu w celu zdobycia wiedzy (grafy wywołań, schematy, „który plik jest właścicielem tej awarii”). To jest zadanie `/10x-research`, dla każdej fazy wdrożenia.

### Ścieżki używane w tej lekcji

- `context/foundation/test-plan.md` — umowa jakościowa tworzona i utrzymywana przez `/10x-test-plan`
- `context/foundation/prd.md` — główne źródło ryzyka
- `context/foundation/roadmap.md` — ważenie prawdopodobieństwa
- `context/foundation/tech-stack.md` — dane wejściowe stosu (jeśli są obecne)
- `context/archive/<change-id>/plan.md` — zaimplementowana powierzchnia ryzyka
- `context/changes/<change-id>/` — folder zmian dla każdej fazy wdrożenia (jeden na wiersz w §3)

<!-- END @przeprogramowani/10x-cli -->

## Weryfikacja ekranów zalogowanego — konto QA (dev-only)

Agent **nie wpisuje haseł** w formularz logowania (Supabase auth to zewnętrzny host). Ekrany zalogowanego sprawdzaj na lokalnym dev serwerze przez `/api/dev/login`. Pełna instrukcja: **[docs/dev-qa-login.md](docs/dev-qa-login.md)**.

- **Tylko dla zalogowanych:** zdjęcia kroków, galeria, ulubione, „Moje przepisy”, powiadomienia. Gość, `curl`, `pnpm smoke:prod` ani zapytanie do bazy ich nie pokażą, więc nie dowodzą, że działają. „Zrobione” przy tych elementach wymaga zrzutu ekranu z konta QA.
- `/api/dev/login?as=full&next=/ścieżka` → `qa-full@zapiszprzepis.pl`, pełny dostęp (może dodawać przepisy),
- `/api/dev/login?as=free&next=/ścieżka` → `qa-free@zapiszprzepis.pl`, bez pełnego dostępu (ulubione, galeria, zablokowany kafel „Dodaj przepis”).
- Przełączanie kont = po prostu otwórz drugi URL (nadpisuje sesję). Wylogowanie z menu działa normalnie.
- W worktree przed `pnpm dev`: skopiuj `.env.local` z głównego checkoutu (jest w `.gitignore`), uruchom `pnpm install --frozen-lockfile` (worktree nie ma `node_modules`) i odpal dev na wolnym porcie. Obrazy ładują się leniwie: przewiń do nich (albo zrób zrzut), zanim je policzysz.
- 404 = route wyłączony / brak zmiennych → zgłoś ekran jako „niezweryfikowany”, nie obchodź. 409 = mail nie jest potwierdzonym kontem.
- **Lokalny dev = produkcyjna baza.** Zapisy kont QA to prawdziwe wiersze: trzymaj je minimalne i sprzątaj po teście (np. odznacz serce). **Nigdy nie dodawaj przepisów jako konto QA** — trafiłyby do publicznego katalogu.
- Nie zakładaj, nie usuwaj i nie zmieniaj kont QA samodzielnie — robi to właściciel w Supabase Dashboard.
