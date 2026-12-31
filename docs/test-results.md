# Wyniki testów i pomiarów

Dziennik pomiarów produkcji i prób rozwiązań. Nowe wpisy na górze, godziny w UTC. Każdy wpis mówi, co zmierzono, jak, wynik i czego wynik nie dowodzi.

Przed porównywaniem liczb: testy obciążeniowe rozdzielaj co najmniej 30 cichymi minutami, bo błędy trwają dłużej niż samo obciążenie. Pomiary zrobione kilka minut po sobie nie są porównywalne.

## 2026-12-31

### Po przeglądzie PR #832: link do tej samej strony z innym query, poprzedni/następny, eksport (09:45–10:10 UTC)

**Co:** czy po przejściu na pliki z danymi RSC lista kategorii i profilu nadąża za adresem, gdy link prowadzi do tej samej strony z innym query; co robi `<Link prefetch>` (poprzedni/następny przepis) dla strony z pliku; trzy poprawki eksportu.

**Jak:** lokalnie `next build` + eksport 4 przepisów, `next start` za serwerem zastępującym warstwę plików (jak we wpisie niżej; profil `/u/tola` zapisany ręcznie jako plik HTML i plik z danymi). Przeglądarka w aplikacji, znacznik `window.__mark`, własne opakowanie `fetch` zapisujące nagłówki żądań routera. Nowy test `e2e/saved-page-links.spec.ts` (`pnpm test:saved-pages`): na zwykłym `next start` udaje pliki przez `page.route` (adres strony odpowiada HTML-em bez względu na query i nagłówki, `/_rsc/….txt` danymi wyrenderowanymi bez query).

**Wynik:**

| Sprawdzenie | Przed poprawką (5c28bfc) | Po poprawce |
|---|---|---|
| `/przepisy/ciasta?tag=szybkie` → „Ciasta” w pasku kategorii | adres `/przepisy/ciasta`, lista dalej „3 przepisy: szybkie” (błąd; przed #740 to kliknięcie było pełnym wczytaniem) | „Wszystkie: 248 przepisów”, 24 karty, bez przeładowania |
| `e2e/saved-page-links.spec.ts`, test „the category link in the bar clears a tag filter” | nie przechodzi („76 przepisów: biszkoptowe” zamiast „Wszystkie: 248 przepisów”) | 3 z 3 przechodzą |
| tag → inna kategoria („Zupy”) | działało (inna strona, komponent montowany od nowa) | działa, „Wszystkie: 37 przepisów” |
| chip tagu, „Wyczyść”, „Pokaż kolejne”, Wstecz ×2 na kategorii | działało | działa, żadnego żądania do serwera |
| profil `/u/tola?kategoria=ciasta`: chip „Desery”, „Wszystkie”, „Pokaż kolejne”, Wstecz ×2 | działało (na profilu nie ma linku do samego profilu poza chipami) | działa, żadnego żądania do serwera |
| przepis → „Dodane przez” (profil bez pliku) → chip kategorii | — | nawigacja klienta: 404 dla `/_rsc/u/….txt`, potem odpowiedź Workera; chip filtruje |
| lista → przepis → „Następny” → „Poprzedni” → Wstecz → „Wróć: Ciasta” | działało | działa, po jednym pliku `/_rsc/przepis/….txt` na kliknięcie |
| wyszukiwarka w nagłówku → wynik → przepis → Wstecz | — | wysłanie formularza to zwykłe wczytanie dokumentu `/szukaj?q=` (tak jak przed #740); przepis z wyników to nawigacja klienta z pliku, „Wróć: Wyniki” |
| zalogowany (konto QA, pełny dostęp): tag → „Ciasta” w pasku → przepis | — | filtr czyści się bez przeładowania; przepis po nawigacji klienta i po pełnym wczytaniu ten sam (5 zdjęć, „Zapisz w ulubionych”) |

- **Przyczyna:** `useLocationSearch` czytał `window.location.search` i słuchał tylko `popstate` oraz własnego zdarzenia. Plik HTML i plik z danymi są wyrenderowane bez query, więc router przy linku do tej samej strony zostawia komponent na miejscu i nic nie każe mu odczytać adresu ponownie. Teraz query pochodzi z routera (`useSearchParams`), a przed hydratacją dalej jest puste, więc plik pasuje do każdego query.
- **Pierwsza klatka po miękkiej nawigacji (uwaga 2 z przeglądu):** router zmienia `window.location` dopiero przy zatwierdzeniu, więc stary hook przy montowaniu innej kategorii mógł przez jeden render widzieć query poprzedniej strony; `useSyncExternalStore` poprawiał to zaraz po zatwierdzeniu, a `RecipeListSnapshot` zapisywał wtedy listę drugi raz, już dobrą, więc zły zapis nie zostawał. Nie zmierzyłem tej jednej klatki. Po poprawce nie ma jej skąd wziąć: query i drzewo strony pochodzą z tego samego renderu routera.
- **`<Link prefetch>` (poprzedni/następny):** po przewinięciu do przycisków router wysyła najpierw prefetch drzewa (`Next-Router-Prefetch: 1`, `Next-Router-Segment-Prefetch: /_tree`); strona z pliku odpowiada na niego HTML-em, więc pełny prefetch w ogóle się nie zaczyna. Kliknięcie „Następny” to zwykłe żądanie nawigacji, które czyta plik: nowy nagłówek po 54 ms (lokalnie). Pełny prefetch w Next 16.5.3 nie ma nagłówka `Next-Router-Prefetch` (kod `segment-cache/cache.js`), więc gdyby ruszył, dostałby ten sam plik co kliknięcie; opisane w `rsc-files.ts` i w teście.
- **Eksport:** dane RSC są zapisywane tylko wtedy, gdy odpowiedź przyszła spod tego samego adresu (przekierowanie do innego przepisu = brak pliku); wiersz błędu jest wykrywany także zaraz po wierszu tekstowym (`hasErrorRow` czyta wiersze po kolei); log mówi „N RSC payloads saved for M pages”, a gdy N < 90% M, build wypisuje `WARNING: only N RSC payloads for M saved pages…` na stderr i idzie dalej. Lokalnie: „19 RSC payloads saved for 19 pages”.

**Czego to nie dowodzi:** niczego na produkcji. Wariant prefetchu „tylko metadane” nie był osobno wywoływany. Pełny prefetch, który trafia w plik, nie wystąpił w przeglądarce, więc jego przyjęcie przez router znam tylko z kodu. `e2e/saved-page-links.spec.ts` nie jest uruchamiany w CI (jak pozostałe testy Playwright).

### Linki w aplikacji do stron z plików: pełne wczytanie dziś, plik z danymi RSC po zmianie (#740) (07:40–08:50 UTC)

**Co:** co dostaje router Next.js (16.5.3), gdy link w aplikacji prowadzi do strony zapisanej jako plik, ile to kosztuje, i czy po zapisaniu danych RSC jako plików (`/_rsc/….txt`, `src/lib/rsc-files.ts`) przejście jest nawigacją po stronie klienta bez Workera.

**Jak:**

1. Produkcja (`release` 94b715b63382), pojedyncze żądania `curl`: dokument, żądanie nawigacji (`RSC: 1`, `Next-Router-State-Tree`, `Next-Url`, `?_rsc=`) i prefetch (`Next-Router-Prefetch: 1`, `Next-Router-Segment-Prefetch: /_tree`) dla `/przepis/zapiekanka`, `/szukaj`, `/` i `/przepisy/ciasta`; do tego `/login?_rsc=` z `RSC: 1` dla porównania z trasą Workera.
2. Produkcja, przeglądarka w aplikacji (gość, bez service workera): `/przepisy/ciasta` → kliknięcie karty przepisu → „Następny przepis”. Znacznik `window.__mark` ustawiony przed kliknięciem (pełne wczytanie go kasuje), `performance.getEntriesByType('navigation' | 'resource')`. Osobno `/przepisy/zupy`: 7 s po wczytaniu, z przewinięciem o 600 px, lista żądań z `_rsc`.
3. Kod routera przeczytany w `node_modules/next/dist/client/components` (`router-reducer/fetch-server-response.js`, `app-router-state.js`, `segment-cache/decode-server-response.js`).
4. Lokalnie: `next build` + `scripts/export-recipe-files.mjs` z listą 4 przepisów (kategorie eksportują się wszystkie), `next start` i przed nim mały serwer zastępujący warstwę plików Cloudflare (plik odpowiada pierwszy, bez względu na nagłówki i query; reszta idzie do `next start`; brak pliku `/_rsc/` = 404). Ta sama przeglądarka, te same kroki. Zalogowany: sesja konta QA (`/api/dev/login?as=full` na `next dev` pod `localhost`, ciasteczko wspólne dla portów).
5. Zbudowany Worker (WSL, `opennextjs-cloudflare build` z tą samą listą 4 przepisów, `wrangler dev --local`; 6 rdzeni, `nice`): `curl` i ta sama przeglądarka; `pnpm measure:worker`; liczba plików w `.open-next/assets`.

**Wynik:**

Produkcja dziś (przed zmianą):

| Żądanie | Odpowiedź |
| --- | --- |
| Dokument, nawigacja RSC i prefetch dla każdej z 4 stron z plików | to samo: `200`, `Content-Type: text/html`, ten sam `ETag`, `Cache-Control: public, max-age=0, must-revalidate`, `CF-Cache-Status: HIT`, bez `Vary`, bez `x-opennext` (Worker się nie uruchamia) |
| `/login?_rsc=abc12` z `RSC: 1` (trasa Workera) | `307` na `/login?_rsc=<właściwa wartość>`, `x-opennext: 1` (Next sprawdza `_rsc` względem nagłówków) |

- **Twierdzenie z #740 potwierdzone.** Kliknięcie karty na `/przepisy/ciasta` i potem „Następny przepis”: w obu przypadkach jedno żądanie `…?_rsc=…` (odpowiedź HTML), po nim pełne wczytanie dokumentu; `window.__mark` znika. Router wymaga typu `text/x-component`, inaczej robi zwykłą nawigację przeglądarki.
- Koszt jednego przejścia lista → przepis dziś: 2 pobrania tego samego HTML (zmierzone 21,4 kB + 21,4 kB po kompresji dla `/przepis/kolejny-twarogowy-sztollen`) i ponowny start całej aplikacji w przeglądarce. Worker: 0 wywołań.
- **Prefetch marnuje więcej niż kliknięcie.** `/przepisy/zupy`, 7 s po wczytaniu z jednym przewinięciem: 32 żądania prefetch (po dwa na widoczną kartę: z `?from=kategoria` i bez), każde zwraca cały HTML przepisu, 21,6–26,8 kB po kompresji, razem ok. 810 kB, których router nie może użyć. Tak jest od przejścia na pliki; ta zmiana tego nie rusza (patrz „Czego to nie dowodzi”).

Po zmianie, lokalnie (serwer zastępczy i zbudowany Worker, wynik ten sam):

| Krok | Żądania | Dokument | Worker |
| --- | --- | --- | --- |
| lista → przepis z plikiem | 1 × `/_rsc/przepis/{slug}.txt` | nie (`__mark` zostaje) | nie (plik statyczny) |
| przepis → następny przepis z plikiem | 1 × `/_rsc/przepis/{slug}.txt` | nie | nie |
| przepis → kategoria, → `/szukaj`, „← Wróć” | 1 × `/_rsc/….txt` albo 0 (strona z pamięci routera) | nie | nie |
| to samo po nieudanym prefetchu tej strony (HTML) | jak wyżej | nie | nie |
| przepis bez pliku | `/_rsc/….txt` → 404 (wartownik w `custom-worker.ts`), potem zwykłe żądanie RSC → `text/x-component` | nie | tak, 2 wywołania (404 bez Next.js + render jak dziś) |
| plik z innym identyfikatorem builda (karta sprzed wdrożenia) | 1 × `/_rsc/….txt`, potem pełne wczytanie właściwego adresu | tak, jedno, czyste | nie |

- `?from=kategoria` działa po nawigacji klienta: plik jest zapisany bez query, a nagłówek pokazuje „← Ciasta” (adres czyta przeglądarka).
- Zalogowany (konto QA z pełnym dostępem), `/przepis/kolejny-twarogowy-sztollen` po nawigacji klienta i po pełnym wczytaniu: to samo menu zalogowanego, przycisk „Zapisz w ulubionych”, 12 zdjęć kroków (przyciski „Powiększ zdjęcie do kroku N”), 18 obrazów, ta sama lista przycisków i długość tekstu.
- Zbudowany Worker: `/_rsc/przepis/zapiekanka.txt?from=kategoria&_rsc=abc12` → `200`, `Content-Type: text/plain; charset=utf-8`, `X-Robots-Tag: noindex`, 71 116 bajtów; `/_rsc/przepis/nie-ma-takiego.txt` → `404`, `text/plain`, „Not found”; `/przepis/zapiekanka` z `RSC: 1` → dalej HTML z pliku (jak na produkcji). Przeglądarka na tym Workerze: 3 przejścia, 3 pliki `/_rsc/`, jeden dokument (pierwszy).

Rozmiary (surowe / `gzip -6`; Cloudflare kompresuje `text/plain` sam, zwykle Brotli, więc liczby z produkcji będą trochę inne):

| Strona | Dane RSC (plik) | HTML |
| --- | --- | --- |
| `/przepis/kolejny-twarogowy-sztollen` | 39,6 kB / 8,4 kB | 147,3 kB / 21,7 kB |
| `/przepis/zapiekanka` | 71,1 kB / 11,6 kB | 214,9 kB / 28,6 kB |
| `/przepis/bulki-poznanskie-jak-dawniej` | 81,3 kB / 12,8 kB | 245,2 kB / 30,8 kB |
| `/przepisy/ciasta` | 99,9 kB / 17,1 kB | 287,9 kB / 32,4 kB |
| `/` | 33,8 kB / 7,4 kB | 108,3 kB / 16,9 kB |
| `/szukaj` | 13,7 kB / 3,4 kB | 53,2 kB / 9,3 kB |

Przejście lista → przepis (sztollen): dziś ok. 43 kB w 2 żądaniach i pełne wczytanie; po zmianie ok. 8,4 kB w 1 żądaniu, bez wczytania dokumentu.

Limity i budżet:

| Pomiar | Wartość |
| --- | --- |
| Worker (`pnpm measure:worker`, build z WSL) | 10 300 KiB surowe, 2158 KiB gzip; budżet 2900 KiB |
| Pliki w `.open-next/assets` przy 4 przepisach i 13 kategoriach | 118, w tym 19 HTML i 19 plików `/_rsc/` |
| Szacunek dla produkcji (mapa strony: 932 przepisy, 13 kategorii, 3 profile, `/`, `/szukaj`) | ok. 1030 plików dziś → ok. 1980 po zmianie (951 plików `/_rsc/`) |
| Limit Cloudflare (Workers Free, dokumentacja z 2026-12-31) | 20 000 plików na wersję, 25 MiB na plik |
| Eksport: żądania do lokalnego serwera | 2 na stronę zamiast 1 (HTML, zaraz po nim dane tej samej strony) |

**Odrzucone:**

- **Reguła przepisująca w strefie** (URL Rewrite na nagłówek `RSC`, plan ze specyfikacji): ustawienie poza repozytorium, nie wdraża się razem z buildem, nie da się go sprawdzić przed produkcją, a chybienie i tak wymagałoby obsługi w Workerze. Warstwa plików sama nie umie wybierać po nagłówku (`_redirects`, `_headers`, `run_worker_first` działają po ścieżce).
- **`run_worker_first` dla `/przepis/*`:** Worker odpowiadałby z pliku bez renderu, ale uruchamiałby się przy każdym wejściu na przepis, czyli odwrotnie niż cel #740.
- **Przepisywanie w service workerze:** przy pierwszej wizycie i bez service workera nic by nie dało; `public/sw.js` celowo nie dotyka żądań RSC.
- **Rozszerzenie `.rsc`:** nieznane rozszerzenie dostaje `application/octet-stream`, którego Cloudflare nie kompresuje; `.txt` daje `text/plain` (tak samo robi Next w trybie `output: 'export'`).
- **Jeden osobny przebieg po dane na końcu eksportu:** dane powstawałyby minuty po HTML tej samej strony; teraz skrypt pyta o nie zaraz po zapisaniu HTML.

**Czego to nie dowodzi:**

- Nic z „po zmianie” nie jest zmierzone na produkcji: typ i kompresja pliku `.txt` na krawędzi Cloudflare, czas builda z ok. 950 dodatkowymi żądaniami, liczba plików po pełnym eksporcie. Do sprawdzenia po scaleniu: `curl -sI https://zapiszprzepis.pl/_rsc/przepis/zapiekanka.txt` (200, `text/plain`, bez `x-opennext`), to samo z `--compressed -w '%{size_download}'`, kliknięcie karty i „Następny przepis” w przeglądarce (jedno żądanie `/_rsc/`, brak dokumentu), `/_rsc/przepis/nie-ma-takiego.txt` → 404 „Not found”, log builda (`[recipe-files] N RSC payloads saved`, N ≈ liczba przepisów + 18), `pnpm smoke:prod`.
- Prefetch został bez zmian: dalej pobiera HTML, którego router nie użyje (ok. 810 kB na `/przepisy/zupy`). Osobna zmiana: odpowiadać na prefetch z pliku albo nie wysyłać go dla stron z plików.
- CPU wartownika 404 w Workerze nie jest zmierzone (odpowiada przed Next.js; lokalnie 26–54 ms czasu ściany w `wrangler dev`, co nie mówi nic o CPU na produkcji).
- Service worker: lokalnie nie był aktywny. Żądanie pliku zachowuje `?_rsc=`, a `public/sw.js` pomija każdy adres z `_rsc` (test `src/lib/sw.test.ts`), ale w przeglądarce z aktywnym service workerem nikt tego nie kliknął.
- Test `e2e/recipe-skeleton.spec.ts` (zmieniony warunek wstrzymywania żądania) nie był uruchomiony: wymaga pełnego builda z eksportem wszystkich przepisów.
- Sprawdzone w jednej przeglądarce (Chromium w aplikacji), nie w Safari ani Firefoksie. Zachowanie routera wynika z kodu Next 16.5.3; aktualizacja Next może je zmienić, a wtedy link wraca do pełnego wczytania (nie do błędu), bo każda nieudana próba kończy się zwykłym żądaniem.

## 2026-12-30

### Wyjątki `/_next/image` z 21.12: żądania HEAD omijały `serveImage` (#828) (10:15–10:35 UTC)

**Co:** dlaczego 21.12.2026 o 16:27–16:29 UTC Worker `zapiszprzepis-app` zgłosił 480 × `scriptThrewException` na `/_next/image`, skąd wzięły się odpowiedzi 403 i czy obecny kod (Next 16.5.3, OpenNext 1.21.2) zachowuje się tak samo.

**Jak:**

1. Produkcja, tylko odczyt (GraphQL, token projektu, bez generowania ruchu), okno 16:26–16:31 UTC:
   - strefa, `httpRequestsAdaptiveGroups` dla `/_next/image` z wymiarami `clientRequestHTTPMethodName edgeResponseStatus edgeResponseContentTypeName` oraz dla hosta `img.zapiszprzepis.pl` z `requestSource edgeResponseStatus cacheStatus`;
   - konto, `workersSubrequestsAdaptiveGroups` (`scriptName: "zapiszprzepis-app"`, wymiary `hostname httpResponseStatus requestOutcome`), `imagesTransformationsAdaptiveGroups`, `workersInvocationsAdaptive` (`datetimeMinute status`, `sum{requests subrequests responseBodySize}`);
   - REST `GET /accounts/{id}/workers/scripts/zapiszprzepis-app/versions/b237f8a5…` (bindingi wersji z 21.12).
2. Lokalnie zbudowany Worker (WSL, `opennextjs-cloudflare build` z placeholderem Supabase jak w CI, potem `wrangler dev --local` tak jak `scripts/smoke-worker.mjs`; 4 rdzenie, `nice`). 26 przypadków, każdy metodą GET i HEAD: prawdziwe zdjęcie z `img.zapiszprzepis.pl` (kilkanaście pojedynczych żądań do produkcyjnego hosta zdjęć w dwóch przebiegach, bez serii), brakujący obiekt, niedozwolony host, złe `w`/`q`, brak i powtórzenie `url`, źródło na zamkniętym porcie oraz lokalny serwer zastępczy na `127.0.0.1:8798` (poprawne zdjęcie, uszkodzony plik WebP, 10 bajtów, pusta odpowiedź, HTML, 403, 404, 429, 500, zerwane połączenie, połączenie zerwane w połowie pliku, pętla przekierowań, odpowiedź po 9 s). Serwer zastępczy dopisano do listy dozwolonych hostów tylko w zbudowanym pliku `.open-next/cloudflare/images.js` kopii w WSL; reszta buildu bez zmian. Seria: 240 różnych adresów (20 źródeł × 12 szerokości, na przemian GET i HEAD), 40 naraz, wyłącznie do serwera zastępczego.
3. Kod routera zasobów Cloudflare (`workers-shared/router-worker`) przeczytany w `miniflare/dist/src/workers/assets/router.worker.js`, kod bindingu Images w repozytorium `cloudflare/workerd` (`src/cloudflare/internal/images-api.ts`).
4. Testy: `pnpm exec vitest run src/lib/image-cache.test.ts` i `node scripts/smoke-worker.mjs` na kodzie z `origin/master` i na poprawce.

**Wynik:**

Produkcja, 21.12 16:26–16:31 UTC:

| Pomiar | Wartość |
| --- | --- |
| `/_next/image` według metody (strefa) | HEAD: 709 × 200 (381 `jpeg`, 328 `webp`) i 467 × 403 `text/plain`; GET: 9; PUT: 3 |
| 403 na minutę (strefa) / wyjątki na minutę (Worker) | 16:27: 62 / 60; 16:28: 374 / 388; 16:29: 31 / 32 |
| Podżądania Workera do `img.zapiszprzepis.pl` | 1187 × 200 (845 z pamięci krawędzi, 342 z R2), ani jednego 4xx/5xx |
| Podżądania Workera do bindingu Images (host pusty) | 704 × 200 (średnio 34 kB) i **483 × 429** (średnio 70 bajtów) |
| Transformacje Images zapisane w oknie 16:25–16:30 | 713, wszystkie z bindingu `zapiszprzepis-app` |
| Wywołania z wyjątkiem | 480, po dokładnie 2 podżądania (źródło + Images), treść odpowiedzi 0 bajtów, P50 czasu 132 ms |
| Wywołania udane w tych samych minutach | 733, P50 treści 27 kB |

- **Crawler pytał metodą HEAD, nie GET.** `custom-worker.ts` kierował do `serveImage` tylko GET, więc HEAD szedł prosto do handlera OpenNext: bez pamięci krawędzi i bez `try/catch`. Handler nie patrzy na metodę i dla każdego HEAD pobiera źródło i wykonuje transformację.
- **Binding Images odpowiedział 429 na 483 z 1187 wywołań** (do 1033 żądań na minutę). `output()` bindingu rzuca wtedy `ImagesError`, handler OpenNext tego nie łapie („Throws an exception on unexpected errors”), stąd 480 wyjątków. Źródło zdjęć było sprawne przez cały czas.
- **403 nie pochodzi z aplikacji, z WAF-u ani z limitera.** Router zasobów Cloudflare dla `/_next/image` ze zdalnym `url` sprawdza typ odpowiedzi, gdy żądanie nie jest `GET` z nagłówkiem `Sec-Fetch-Dest: image` (crawlery, curl, każdy HEAD): odpowiedź bez `Content-Type` albo o typie innym niż `image/*` i `text/plain` zamienia na `403 Blocked` (`text/plain`). Odpowiedź błędu po wyjątku Workera też tak kończy.
- Wersja `b237f8a5` miała te same bindingi co dziś (m.in. `images:IMAGES`, `NEXT_PUBLIC_SUPABASE_URL`) i handlery `fetch` + `scheduled`. Handler obrazów OpenNext 1.20.16 i 1.21.2 różni się tylko obsługą `/cdn-cgi/image/` w trybie deweloperskim.

Lokalny Worker, kod z `origin/master` (pełna tabela 52 wierszy: przypadki z kodem 400 pominięte, GET i HEAD odpowiadają w nich tak samo):

| Przypadek | GET | HEAD |
| --- | --- | --- |
| prawdziwe zdjęcie | 200 `image/webp`, `max-age=86400`, powtórka z pamięci w 16 ms | 200, `max-age=315360000, immutable`, powtórka 90 ms (bez pamięci) |
| brakujący obiekt na `img.zapiszprzepis.pl`, serwer zastępczy 403 / 404 / 429 / 500 | kod źródła, `text/plain` | to samo |
| uszkodzony plik WebP (binding rzuca `ImagesError` 9523) | 502 `Image unavailable` | **403 `text/plain`** |
| zerwane połączenie ze źródłem | 502 | **403** |
| połączenie zerwane w połowie pliku | 502 | **403** |
| źródło na zamkniętym porcie (host z listy zapasowej) | **403 `Blocked`** zamiast 302 | **403** |
| względny `url` z błędnym kodowaniem (`/%E0%A4%A`) | 502 | **500 `text/html`** (wyjątek bez podmiany przez router) |
| pętla przekierowań / odpowiedź po 9 s | 508 / 504 | 508 / 504 |
| POST z uszkodzonym plikiem | — | 403 `Blocked` (sprawdzone osobno `curl -X POST`) |

- Odtworzono sygnaturę z produkcji: HEAD + wyjątek handlera = 403 `text/plain` bez treści.
- Drugi błąd, niewidoczny w pomiarze z 21.12: przekierowanie zapasowe (`Response.redirect`, bez `Content-Type`) router zamienia na 403 każdemu klientowi bez `Sec-Fetch-Dest: image`. Awaryjne 302 do oryginału działało więc tylko w przeglądarkach.

Po poprawce (HEAD i GET przez `serveImage`, inne metody 405, przekierowanie z `Content-Type: text/plain`, `cache.put` z `catch`):

| Przypadek | GET | HEAD |
| --- | --- | --- |
| prawdziwe zdjęcie | 200, `max-age=86400`, powtórka 12 ms | 200, `max-age=86400`, 13–27 ms z pamięci |
| uszkodzony plik WebP, zerwane połączenie, zerwane w połowie, błędne kodowanie | 502 | 502 |
| źródło na zamkniętym porcie | 302 do oryginału | 302 do oryginału |
| seria 240 adresów, 40 naraz | 120 × 200 | 120 × 200 (3,7 s) |

| Test | Kod z `origin/master` | Poprawka |
| --- | --- | --- |
| `src/lib/image-cache.test.ts` (17 testów, 6 nowych) | 5 nie przechodzi | 17 przechodzi |
| `node scripts/smoke-worker.mjs` (7 tras, 3 nowe) | 3 nie przechodzą: HEAD 403, GET 403 `Blocked`, POST 403 `Blocked` | 7 przechodzi (HEAD 302, GET 302, POST 405), 9,7 s |

Hipotezy odrzucone:

- Źródło odpowiada 4xx/5xx albo nie odpowiada: wszystkie 1187 podżądań do hosta zdjęć miało kod 200; lokalnie taki przypadek daje czysty kod źródła, 504 albo 508, bez wyjątku.
- Adres spoza `remotePatterns`, złe `w`/`q`: zawsze 400 z walidacji, bez wyjątku.
- Brak bindingu Images: wersja z 21.12 go miała; bez bindingu handler zwraca oryginał.
- Limiter Workera (`ratelimits`) albo reguła strefy: żaden z czterech limiterów nie obsługuje tej trasy, a 403 ma typ `text/plain` i odpowiada 1:1 wyjątkom Workera.
- Limit 50 podżądań albo połączeń: 2 podżądania na wywołanie.
- Limit CPU: P50 2,8 ms.

**Czego to nie dowodzi:**

- Kodu 429 z bindingu Images nie odtworzono lokalnie: lokalny binding (sharp) nie ma limitów. Lokalnie rzuca ten sam `ImagesError` z tej samej funkcji (`throwErrorIfErrorResponse`) dla uszkodzonego pliku. Treść produkcyjnej odpowiedzi 429 i dokładny próg limitu są nieznane (logi wygasły).
- Po poprawce nie mierzono produkcji. Warunek z issue (brak `scriptThrewException` przy następnym prawdziwym crawlu) da się sprawdzić dopiero po deployu i kolejnej serii; zapytanie: `workersInvocationsAdaptive` z wymiarem `status`.
- Poprawka nie usuwa limitu Images: przy takiej serii część żądań dalej dostanie 429 z bindingu, tylko teraz kończy się to przekierowaniem 302 do oryginału zamiast wyjątkiem. Każdy HEAD bez wpisu w pamięci nadal wykonuje transformację (i zapisuje ją w pamięci dla GET).
- Gdy źródło zrywa połączenie w połowie pliku, lokalny workerd wypisuje 2 × `Uncaught Error: Network connection lost` na żądanie, także po poprawce, mimo czystej odpowiedzi 502. To odrzucone obietnice wewnątrz OpenNext lub bindingu; nie sprawdzono, czy produkcja liczy je jako `scriptThrewException`. 21.12 ten przypadek nie wystąpił (wszystkie podżądania do źródła zakończone, kod 200).
- 9 żądań GET i 3 PUT na `/_next/image` w oknie (HTTP/3: 5 × 504 i 3 × 204 bez treści, 3 × 302, 1 × 200) nie zostały wyjaśnione; wyglądają na operacje Cache API Workera, nie sprawdzono.
- Zachowanie routera zasobów odczytano z kodu dołączonego do miniflare 5.20261217.1; zgodność z produkcją potwierdza tylko zgodność sygnatury (403 `text/plain` przy wyjątku).

### Trasy za błędami limitu zasobów Workera `zapiszprzepis-app` (#741) (09:55–10:05 UTC)

**Co:** które adresy kończą się błędem limitu zasobów (`exceededResources`, błąd 1102) na produkcyjnym Workerze `zapiszprzepis-app`. Okno z issue (2026-11-06, stary Worker `zapiszprzepis`) jest poza retencją logów, więc zmierzono całe życie nowego Workera: 2026-12-17 – 2026-12-30 10:00 UTC.

**Jak:** tylko odczyt, bez generowania ruchu.

1. Liczniki wywołań: Cloudflare GraphQL, token projektu.

   ```graphql
   query($a:String!,$d:Date!){viewer{accounts(filter:{accountTag:$a}){
     workersInvocationsAdaptive(limit:9000,filter:{scriptName:"zapiszprzepis-app",date_geq:$d}){
       sum{requests} dimensions{date eventType status}}}}}
   ```

   Dla okien 15-minutowych: filtr `datetime_geq` / `datetime_lt` i wymiary `datetimeFifteenMinutes status scriptVersion` (27–30.12). Dla jednej serii: `datetimeMinute status httpResponseStatus coloCode`.
2. Adresy nieudanych wywołań: Workers Logs w panelu (Observability → Events), filtr `$workers.outcome != "ok"` oraz `contains($workers.outcome, "exceeded")`, zakres przez parametr `time=<od>/<do>` w adresie. Token projektu dostaje na API logów 403.
3. Seria z 21.12 (poza logami): analityka strefy, `httpRequestsAdaptiveGroups` z filtrem `clientRequestHTTPHost:"zapiszprzepis.pl"`, okno 16:26–16:30 UTC, wymiary `clientRequestPath edgeResponseStatus`, `userAgent clientCountryName edgeResponseStatus`, `edgeResponseStatus cacheStatus`.

**Wynik:**

Wywołania na dzień (UTC), `fetch` według statusu i osobno cron:

| Dzień | success | exceededResources | scriptThrewException | clientDisconnected | cron (wszystkie success) |
| --- | --- | --- | --- | --- | --- |
| 17.12 | 1193 | 0 | 0 | 0 | 0 |
| 18.12 | 1152 | 0 | 0 | 16 | 2 |
| 19.12 | 1818 | 0 | 0 | 0 | 2 |
| 20.12 | 1307 | 0 | 0 | 0 | 2 |
| 21.12 | 1565 | 0 | 480 | 2 | 2 |
| 22.12 | 2423 | 0 | 0 | 2 | 12 |
| 23.12 | 8015 | 0 | 0 | 1 | 288 |
| 24.12 | 497 | 0 | 0 | 0 | 288 |
| 25.12 | 1307 | 0 | 0 | 0 | 288 |
| 26.12 | 1258 | 0 | 0 | 0 | 298 |
| 27.12 | 1245 | 0 | 0 | 0 | 287 |
| 28.12 | 870 | 0 | 0 | 12 | 287 |
| 29.12 | 1889 | 0 | 0 | 0 | 289 |
| 30.12 (do 10:00) | 535 | 0 | 27 | 2 | 119 |

- **Błędów limitu zasobów nie ma: 0 `exceededResources` w 14 dni** (ok. 25 tys. wywołań `fetch` i 2,2 tys. wywołań cron). Statusu `canceled` GraphQL nie pokazuje wcale.
- Okna 15-minutowe, 27.12 00:00 – 30.12 10:00 UTC, wszystko poza `success`: 28.12 03:45 `clientDisconnected` 10, 28.12 12:00 `clientDisconnected` 2, 30.12 01:30 `scriptThrewException` 27, 30.12 07:30 `clientDisconnected` 2.
- Workers Logs trzyma 7 dni (najstarsze zdarzenie: 23.12 ok. 10:00 UTC; zakres 17.12 – 23.12 09:00 jest pusty). W zakresie 23.12 – 30.12 10:20 filtr `contains($workers.outcome, "exceeded")` zwraca 0 zdarzeń. Wszystkie wywołania z wynikiem innym niż `ok`:

| Kiedy (UTC) | Adres | Wynik | Kto | Klasa |
| --- | --- | --- | --- | --- |
| 28.12 03:49 (10) i 12:02 (2) | `/_next/image` | `canceled`, CPU 5 ms | Chrome 137 na Linuksie z polskiej serwerowni („webhosting servers”), referer `/` | robot bez przedstawienia się; przerwał pobieranie zdjęć strony głównej |
| 30.12 01:33–01:41 | `/api/health` | wyjątek | sonda po deployu | znany incydent #820, wyłączony z pomiaru |
| 30.12 07:32 (2) | `/regulamin`, `/polityka-prywatnosci` (prefetch `?_rsc=`) | przerwane przez klienta | przeglądarka gościa | strony gościa renderowane przez Workera; nie błąd |

- Żadne wywołanie cron i żadna trasa zalogowanego nie skończyły się inaczej niż `ok`.

Seria 480 × `scriptThrewException` z 21.12 (w pięciominutowym oknie 16:25 UTC, nie 16:15; wersja `b237f8a5`):

- Minuty 16:27–16:29 UTC, kolokacja TXL: 480 wyjątków (HTTP 500 po stronie Workera) i 702 udane odpowiedzi 200. CPU wyjątków: P50 2,7–2,9 ms, P99 6,6–22 ms, więc to nie limit CPU.
- Strefa, 16:26–16:30: 1731 żądań, z tego 1671 od `Mozilla/5.0 (compatible; CrawlPro/1.0; +https://crawlpro.pl)` z Polski (1204 × 200, 467 × 403). Według adresu: `/_next/image` 709 × 200 i 467 × 403; reszta to kategorie i przepisy z kodem 200. Na krawędzi nie ma ani jednego kodu 500.
- Wniosek: crawler audytu SEO pobrał w 3 minuty ok. 1200 wariantów `/_next/image`; ok. 40% skończyło się wyjątkiem Workera, a gość dostał 403.

**Czego to nie dowodzi:**

- Brak błędów 1102 dotyczy ruchu, jaki był (500–2400 wywołań dziennie, publiczne strony jako pliki). Nie mówi, co się stanie przy crawlu dynamicznych adresów ani przy zimnym starcie pod obciążeniem; ruchu celowo nie generowano. Pomiar z 150 przepisów (wpisy z listopada) dotyczył starego Workera i renderu gościa, którego dziś dla przepisów nie ma.
- Adresów 36 błędów z 2026-11-06 nie da się już ustalić: logi i stary Worker są niedostępne.
- Przyczyna wyjątków z 21.12 jest nieznana: logi z tego dnia wygasły, a analityka strefy nie udostępnia na tym planie parametrów zapytania (`clientRequestQuery`) ani ASN, więc nie wiadomo, o jakie zdjęcia i szerokości pytał crawler ani skąd 403 przy wyjątku (Worker zapisał 500). Wersję `b237f8a5` zastąpiły buildy z `master` od 22.12; nie sprawdzono, czy obecny kod reaguje tak samo.
- Liczby w nagłówku panelu („Success”/„Errors”) liczą wiersze logów według poziomu, nie wywołania według wyniku; nie porównuj ich z GraphQL.

### Cron keep-alive Supabase działa na `zapiszprzepis-app` (#116) (09:55–10:05 UTC)

**Co:** czy zaplanowany handler Workera naprawdę się uruchamia i sięga do Postgresa.

**Jak:** REST Cloudflare `GET /accounts/{id}/workers/scripts/zapiszprzepis-app/schedules`, licznik `eventType: cron` z zapytania wyżej, Workers Logs w panelu (szukane frazy `keep-alive:` i `backup:`), Management API Supabase (status projektu, `select … from api_limit_snapshots`), pojedyncze żądania `curl` do produkcji, checki commitów `master`.

**Wynik:**

- Wyzwalacze Workera: `0 4 * * *` i `30 3 * * *` (utworzone 17.12 09:51 UTC) oraz `*/5 * * * *` (22.12 22:55 UTC); to samo deklaruje `wrangler.jsonc` na `master`. Odczyt bazy robi `0 4` (`keepDatabaseAwake`: `GET /rest/v1/recipes?select=id&limit=1`; do tego Search Console i salda API) oraz `30 3` (backup do R2 kluczem service role). `*/5` to watchdog: odświeżenie plików przepisów, kontrola po deployu, failover Inngest.
- Wywołania cron: 2 dziennie 18–21.12, 288 dziennie od 23.12, wszystkie `success` (tabela wyżej).
- Logi 24–30.12, każdy dzień: 04:00:15–04:00:16 UTC `keep-alive: Supabase database reached` (zdarzenie `scheduled`, cron `0 4 * * *`) i 03:30:45–03:30:49 UTC `backup: wrote recipes/<dzień>.json (recipes=932 recipe_shares=1196)`. Ani jednej linii `keep-alive: Supabase responded …` ani `keep-alive: failed`.
- Supabase: projekt `ACTIVE_HEALTHY`; jedyny wiersz `api_limit_snapshots` (zapisywany przez cron `0 4`) ma `fetched_at` 2026-12-30 04:00:29 UTC.
- Produkcja o 10:00 UTC: `/api/health` 200 (`db: ok`, `release: 68c9b17e8720` = czoło `master`), `/login` 200, `/` 200, `/przepisy/zupy` 200, nieznany adres 404. Sześć ostatnich commitów `master` ma zielony check „Workers Builds: zapiszprzepis-app”.

**Czego to nie dowodzi:** że sam ping wystarcza, żeby Supabase nie wstrzymał projektu przy zerowym ruchu. Tego nie da się sprawdzić na działającej stronie: baza ma codziennie ruch gości, backup i cron co 5 minut. Logów bramy API Supabase z żądaniem o 04:00 nie udało się odczytać przez Management API (endpoint logów odrzucił zapytanie); dowodem po stronie bazy jest zapis w `api_limit_snapshots`, a po stronie Workera odpowiedź 200 z PostgREST, po której dopiero pojawia się linia w logu. Logi sprzed 23.12 wygasły, więc dla 18–23.12 jest tylko licznik udanych wywołań cron.

### Kontrola CI, która uruchamia zbudowanego Workera (#820) (07:15 UTC)

**Co:** czy nowy krok CI „Worker smoke check” (`pnpm smoke:worker`, `scripts/smoke-worker.mjs`) przechodzi na obecnym `master` i pada na zestawie, który 30.12 dał na produkcji błąd 1101: Next 16.5.3 z `@opennextjs/cloudflare` 1.20.16 (#757, cofnięte w #819).

**Jak:** ten sam workflow na dwóch gałęziach. Gałąź PR #821 (`master` + kontrola) i gałąź próbna z dodatkowo nałożonym commitem `d064f91` (aktualizacja z #757). Skrypt uruchamia `.open-next/worker.js` w lokalnym workerd (`wrangler dev --local`, bez deployu, z zastępczym projektem Supabase na `127.0.0.1`) i pyta o `/api/health`, `/login`, `/zupelnie/nieznany` i `/`. Wcześniej to samo w WSL (Node 22) na obu zestawach.

**Wynik:**

| Zestaw | Build i rozmiar | Kontrola | Odpowiedzi |
| --- | --- | --- | --- |
| `master` (Next 16.4.5) | ✓ | ✓, 10 s | `/api/health` 503 (własny JSON, baza nieosiągalna), `/login` 200, nieznany adres 404, `/` 200 |
| Next 16.5.3 + OpenNext 1.20.16 | ✓ | ✗, 4 s | wszystkie cztery 500: `ReferenceError: e is not defined` w `next/dist/server/load-manifest.external.js` |

- Przebiegi: zielony [52701229475](https://github.com/spokospace/zapiszprzepis/actions/runs/52701229475), czerwony [52701237653](https://github.com/spokospace/zapiszprzepis/actions/runs/52701237653). W WSL wynik taki sam (12 s i 4 trasy z 500).
- Krok dodaje do zadania „Worker build and size” około 10 s (zadanie trwało 48 s; trzy ostatnie przebiegi `master` bez kroku: 53–61 s). Z tego 7 s to `/`, która bez bazy czeka na nieudane odczyty.
- Samo `wrangler dev` z konfiguracją projektu nie startuje bez logowania: binding Workers AI jest zdalny („Failed to start the remote proxy session”). Dlatego skrypt używa `--local`.

**Czego to nie dowodzi:** kontrola nie ma bazy, więc sprawdza, że Worker startuje i renderuje, a nie że strony pokazują dane. W CI `/` renderuje Worker (build bez plików przepisów), a na produkcji jest plikiem. Lokalny workerd nie ma limitu 10 ms CPU ani limitu rozmiaru, więc błędów 1102 i odrzuconego uploadu nie wykryje. Awarii z #758 (zestaw narzędzi Cloudflare) nie odtworzono tą kontrolą.

## 2026-12-14

### TTFB stron publicznych z USA po przejściu na pliki (#545) (23:17 UTC)

**Co:** czy goście i roboty spoza Europy dostają publiczne strony szybko, teraz gdy przepisy, kategorie i profile są plikami (#777, #786 i wcześniejsze). Kryterium z #545: mediana TTFB z US East ≤ 0,5 s dla `/przepis/{slug}`, `/przepisy/{kategoria}` i `/u/{username}`.

**Jak:** sesja w chmurze, Cloudflare `IAD`/`EWR` (US East). `curl` z User-Agentem `AhrefsBot/7.0`, 10 żądań na adres po kolei, `time_starttransfer`. Tuż wcześniej `pnpm smoke:prod` ✓ (3 strony × 10 prób, 19 plików statycznych, 30 przepisów) po buildzie `master` z #791–#794.

**Wynik:**

| Adres | min | mediana | max | Kody |
| --- | --- | --- | --- | --- |
| `/przepis/zakwas-buraczany` | 0,147 s | 0,182 s | 0,542 s | 200 × 10 |
| `/przepis/jagodzianki-z-jasminowymi-jagodami-i-tymiankiem` | 0,144 s | 0,189 s | 0,468 s | 200 × 10 |
| `/przepis/zakwas-na-zur` | 0,142 s | 0,162 s | 0,204 s | 200 × 10 |
| `/przepisy/zupy` | 0,146 s | 0,171 s | 0,263 s | 200 × 10 |
| `/u/uzytkownik-4` | 0,131 s | 0,162 s | 0,201 s | 200 × 10 |
| `/u/tola` | 0,140 s | 0,179 s | 0,463 s | 200 × 10 |

- Mediana każdego adresu 0,16–0,19 s, czyli poniżej celu 0,5 s; w #545 (2026-10-26, ten sam region) było 0,5–2,5 s, a w audycie Ahrefs 1,8–17 s.
- Pierwsze żądanie do przepisu bywa wolniejsze (do 0,68 s we wcześniejszej próbie o 23:10 UTC), kolejne 0,15–0,45 s.
- Plik kategorii ma `ETag` i `cf-cache-status: HIT`, bez Workera.

**Czego to nie dowodzi:** to jedno miejsce (US East) i ruch sekwencyjny, nie współbieżny crawl. Nie sprawdzono Azji ani Ameryki Południowej. Profil bez publicznych przepisów i nieistniejące adresy nadal idą przez Workera. Ponownego crawla Ahrefs (drugie kryterium #545) nie zrobiono; wymaga konta właściciela.

## 2026-12-01

### Profile jako pliki na produkcji po #786 (14:02–14:12 UTC)

**Co:** czy po scaleniu #786 (commit `d745da6`, 14:04:03 UTC) profile `/u/{username}` są na produkcji plikami i czy filtr działa z pliku.

**Jak:** przed scaleniem REST Supabase 200, `pnpm typecheck` i `pnpm test` (2804 testy) na gałęzi połączonej z `master`, `pnpm smoke:prod` ✓. Po buildzie `master` (udany 14:07:58 UTC, wersja Workera `1e8e1548`): `curl -sD -` na `https://zapiszprzepis.pl`, przeglądarka jako gość, `pnpm smoke:prod`.

**Wynik:**

| Zapytanie | Wynik |
| --- | --- |
| `GET /u/tola`, `/u/uzytkownik-3`, `/u/uzytkownik-4` | 200, bez `x-opennext`, z `ETag` (plik), z CSP, `X-Frame-Options` i HSTS |
| `GET /u/tola?kategoria=zupy&strona=2` | 200, ten sam `ETag` co `/u/tola` |
| `GET /u/uzytkownik-5` (profil bez publicznych przepisów) | 200, `x-opennext: 1` (Worker) |
| `GET /u/nie-ma-takiego-profilu` | 404, `x-opennext: 1` (Worker) |
| `GET /przepisy/zupy`, `/sitemap.xml` | 200, pliki; mapa ma 952 adresy |

- Plik Toli: 560 KB, 75 KB gzip.
- Przeglądarka: `/u/tola?kategoria=zupy` pokazuje „Dodane przepisy: 828”, „Zupy: 32 przepisy” i 12 kart; „Pokaż kolejne” daje 24 karty i `?strona=2` w tym samym dokumencie, pierwsza nowa karta 96 px pod górą okna, żadnego żądania o `/u/…`, 24 z 24 zdjęć wczytane, konsola bez błędów.
- `pnpm smoke:prod` o 14:08 UTC: ✓ (3 strony × 10 prób, 19 plików statycznych, 30 przepisów).

**Czego to nie dowodzi:** baza odpowiadała, więc prawdziwej przerwy bazy nie było; wynik pokazuje, że te trzy profile nie potrzebują Workera ani bazy. Ramki właściciela na produkcji nie sprawdzano (wymaga zalogowania; sprawdzona lokalnie na koncie QA). Rekordu kontroli po wdrożeniu z crona w R2 nie odczytano.

### Po scaleniu #777: kategorie jako pliki na produkcji, podgląd #786 z nagłówkami (13:00–13:12 UTC)

**Co:** czy po buildzie `master` z #777 (commit `4afd73a`, scalony 12:58 UTC) kategorie są na produkcji plikami i czy podgląd #786 po połączeniu z gałęzią #777 ma nagłówki bezpieczeństwa na plikach kategorii i profili.

**Jak:** `curl -sD -` na `https://zapiszprzepis.pl` (wersja Workera `5a078860`, wdrożona 13:05:52 UTC) i na podglądzie #786 (wersja `47419edc`, commit `eda7b21`); `pnpm smoke:prod`.

**Wynik:**

| Zapytanie | Wynik |
| --- | --- |
| produkcja `GET /przepisy/zupy`, `/przepisy/ciasta?tag=kruche&strona=2` | 200, bez `x-opennext`, z `ETag` (plik), z CSP i HSTS |
| produkcja `GET /przepisy/ciasta` | 288 KB, 32 KB gzip |
| produkcja `GET /u/tola` | 200, `x-opennext: 1`: profil nadal z Workera, bo #786 nie jest scalony |
| podgląd #786 `GET /u/tola`, `/u/uzytkownik-4`, `/przepisy/zupy` | 200, pliki, wszystkie z CSP, `X-Frame-Options` i HSTS |
| podgląd #786 `GET /u/nie-ma-takiego-profilu` | 404 z Workera |

- `pnpm smoke:prod` o 13:11 UTC: ✓ (3 strony × 10 prób, 19 plików statycznych, 30 przepisów).
- Test `public-headers.test.ts` przy sześciu blokach w `public/_headers` przekraczał 5 s: wzorzec z `\s+` cofał się wykładniczo przez puste linie między blokami. Po zamianie na `[ \t]+` trwa poniżej 1 ms i nadal wykrywa `Cache-Control` w bloku przepisów i kategorii.

**Czego to nie dowodzi:** filtrów kategorii na produkcji w przeglądarce nie sprawdzano w tym pomiarze (tylko nagłówki i rozmiar). Profile jako pliki są sprawdzone tylko na podglądzie.

### Profil jako plik na podglądzie PR #786 (12:12–12:20 UTC)

**Co:** czy build Workers Builds z gałęzi `feat/static-profile-pages` (commit `a7beb10`) zapisał profile jako pliki i czy Cloudflare podaje je bez uruchamiania Workera.

**Jak:** `curl -sD -` na adresie podglądu wersji `5642f3c3` (`https://5642f3c3-zapiszprzepis.szymon-spoko-space.workers.dev`), potem przeglądarka jako gość. Podgląd czyta produkcyjną bazę.

**Wynik:**

| Zapytanie | Wynik |
| --- | --- |
| `GET /u/tola`, `/u/uzytkownik-3`, `/u/uzytkownik-4` | 200, bez `x-opennext`, z `ETag` i `CF-Cache-Status` (plik), z CSP, `X-Frame-Options` i HSTS z `public/_headers` |
| `GET /u/tola?kategoria=zupy&strona=2` | 200, ten sam `ETag` co `/u/tola` (ten sam plik) |
| `GET /u/tola.html` | 307 na `/u/tola` |
| `GET /u/uzytkownik-5` (profil bez publicznych przepisów) | 200, `x-opennext: 1` (Worker) |
| `GET /u/nie-ma-takiego-profilu` | 404, `x-opennext: 1` (Worker) |
| `GET /przepisy/zupy` (plik z #777) | 200, plik, **bez** CSP, `X-Frame-Options` i HSTS: w `public/_headers` nie ma bloku `/przepisy/*` |

- Rozmiar: `tola` 560 KB (75 KB gzip, 71 KB brotli), `uzytkownik-4` 157 KB (21 KB gzip), `uzytkownik-3` 56 KB (10 KB gzip).
- Przeglądarka: wejście na `/u/tola?kategoria=zupy` pokazuje „Zupy: 32 przepisy” i 12 kart; chip „Ciasta” daje „Ciasta: 229 przepisów”, a „Pokaż kolejne” 24 karty i `?strona=2` w tym samym dokumencie. Żadnego żądania o `/u/…`; jedyne żądania poza zdjęciami i `/_next/static` to prefetch stron przepisów widocznych kart. Zdjęcia kart wczytane (12 z 12), konsola bez błędów.

**Czego to nie dowodzi:** to podgląd, nie `zapiszprzepis.pl`; po buildzie `master` trzeba powtórzyć `curl -sI https://zapiszprzepis.pl/u/tola` i `pnpm smoke:prod`. Baza odpowiadała, więc przerwy bazy nie było: wynik pokazuje tylko, że plik nie potrzebuje Workera ani bazy. Ramki właściciela na podglądzie nie sprawdzano (logowanie kontem QA działa tylko lokalnie); sprawdzona lokalnie, wpis niżej. Brak nagłówków na plikach kategorii to sprawa #777, nie tego PR.

### Profil `/u/{username}` jako plik: sprawdzenie lokalne (#783, 11:55–12:10 UTC)

**Co:** czy profil po zmianie z #783 pokazuje wszystkie przepisy osoby, filtruje je w przeglądarce bez pytania serwera i czy skrypt builda zapisuje go jako plik.

**Jak:** `pnpm dev` na gałęzi `feat/static-profile-pages` (na #777), prawdziwa baza (REST 200). Przeglądarka: desktop i 375 px, gość i konto QA (`/api/dev/login?as=full`). Eksport: `exportProfilePages` wywołane na lokalnym serwerze dla trzech profili z mapy i jednej nazwy bez profilu.

**Wynik:**
- `/u/tola`: 828 przepisów, 13 kategorii z licznikami, 12 kart. Chip „Zupy” zmienia adres na `?kategoria=zupy` i nagłówek na „Zupy: 32 przepisy” w tym samym dokumencie, bez żadnego żądania do serwera; „Pokaż kolejne” daje 24 karty i `?strona=2`, a pierwsza nowa karta ląduje 96 px pod górą okna; wstecz wraca do 12 kart.
- Wejście wprost na `?kategoria=ciasta&strona=3` pokazuje 36 kart („Ciasta: 229 przepisów”), `canonical` wskazuje `/u/tola`. Nieznana kategoria jest pomijana, `?strona=99999` pokazuje całą listę.
- Nazwa bez profilu: 404. Profil bez przepisów (`/u/uzytkownik-5`): 200 z `noindex`.
- Ramka właściciela: jest na własnym profilu konta QA (przycisk 56 px, link do `/settings`), nie ma jej na cudzym profilu ani u gościa. Serca na kartach działają jak wcześniej (12 przycisków).
- 375 px: bez przewijania w poziomie, chipy 48 px. Konsola bez błędów z tej strony.
- Eksport: zapisane `tola`, `uzytkownik-3`, `uzytkownik-4`; nazwa bez profilu (404) pominięta. Plik Toli z serwera deweloperskiego ma 567 KB (79 KB gzip): 337 KB to dane kart, 143 KB to 816 linków w `<noscript>`.
- `pnpm typecheck` i `pnpm test` (2799 testów) przechodzą.

**Czego to nie dowodzi:** nie było pełnego `pnpm build` z eksportem (czyta cały katalog z Supabase), więc rozmiar pliku z builda produkcyjnego i podawanie go przez zasoby Cloudflare bez Workera potwierdza dopiero podgląd PR (wpis wyżej). Zachowanie przy niedostępnej bazie wynika z tego, że plik nie pyta serwera; nie było próby z wyłączoną bazą na produkcji.

## 2026-11-29

### Mapa strony jako plik na produkcji (#784, 22:09–22:31 UTC)

**Co:** czy Supabase nadal blokuje API i czy po scaleniu #784 `/sitemap.xml` jest plikiem z przepisami.

**Jak i wynik:**

| Kiedy | Zapytanie | Wynik |
| --- | --- | --- |
| 22:09, przed scaleniem | REST `public_recipes` kluczem publicznym, `Prefer: count=exact` | 200, 932 przepisy (blokada zdjęta) |
| 22:09 | `GET /sitemap.xml` | 200, `x-opennext: 1` (Worker), 952 adresy, 932 przepisy |
| 22:09 | `/u/tola`, `/u/uzytkownik-3`, `/u/uzytkownik-4`; `/u/nieistnieje-xyz` | 200; 404 |
| 22:09 | `GET /llms.txt` | 200, 932 przepisy |
| 22:20 | `pnpm smoke:prod` (wersja `f12828e6` z 2026-11-28 23:04) | ✓ |
| 22:23:52 | scalenie #784 (`822adf3`) | build `master` zakończony sukcesem o 22:30, wersja `c7237ee0` wdrożona 22:29:38 |
| 22:29:44 | `HEAD /sitemap.xml` co 30 s | nagłówek `x-opennext` zniknął |
| 22:30 | `GET /sitemap.xml` | 200, `application/xml`, bez `x-opennext`, z `ETag` i `CF-Cache-Status: HIT`; 952 adresy: 17 stałych, 932 przepisy, 3 profile; 932 `<lastmod>` |
| 22:31 | `pnpm smoke:prod` na `c7237ee0` | ✓ (3 strony × 10 prób, 19 plików statycznych, 30 przepisów) |

Błędy z 2026-11-24 (mapa bez przepisów, profile 500) ustąpiły same, gdy wróciła baza, jeszcze przed scaleniem. #784 zmienia to, co stanie się przy następnej przerwie bazy: mapa jest plikiem z builda i nie czyta bazy.

**`lastmod`:** 902 z 932 przepisów ma datę 2026-11-09, 23 mają 2026-11-11, 6 ma 2026-11-10. To dzień przepisania adresów zdjęć na R2 (`--rewrite-db --apply`, wpis z 2026-11-09), które zmieniło `updated_at` prawie wszystkich wierszy. Data jest zgodna z bazą, ale nie mówi, kiedy zmieniła się treść przepisu.

**Nie dowodzi:** że kontrola po wdrożeniu z crona zapisała `ok` dla `c7237ee0` (rekord `deploy-check/last.json` jest w R2, którego token projektu nie czyta; wiersz jest w Observability), ani że mapa przetrwa przerwę bazy na produkcji (sprawdzone tylko lokalnie na atrapie, wpis z 2026-11-24).

## 2026-11-24

### Kategorie jako pliki: sprawdzenie na kopii bazy, bez Workera (#739, PR #777)

**Co:** czy strona kategorii z PR #777 działa jako sam plik, z filtrami i stronami w przeglądarce, zanim Supabase zostanie odblokowany (REST nadal 402).

**Jak:** lokalna atrapa PostgREST podająca 932 przepisy z kopii bazy z 2026-11-12; `next build` i `scripts/export-recipe-files.mjs` z adresem atrapy; potem serwer, który podaje wyłącznie pliki (`public/**` i `/_next/static`), a na wszystko inne odpowiada 503 i to loguje. Przeglądarka: desktop i 375 px.

**Wynik:**
- Eksport: 932 z 932 przepisów i 13 z 13 kategorii zapisane w 28 s. `ciasta.html` ma 288 KB (32 KB gzip) przy 211 KB (18 KB gzip) dzisiejszej strony z Workera; zawiera 24 karty i 224 linki do pozostałych przepisów w `<noscript>`.
- Z samego pliku: wejście z `?tag=kruche` pokazuje 48 przepisów, drugi chip zawęża do 2, „Wyczyść” wraca do 248, „Pokaż kolejne” daje 48 kart i adres `?strona=2`, wstecz i dalej przywracają poprzednie widoki. `?strona=99` pokazuje całą kategorię, nieznany tag jest pomijany. Bez błędów w konsoli poza zdjęciami, bez przewijania w poziomie przy 375 px.
- Jedyne żądania, które wymagały Workera, to `/_next/image` (zdjęcia kart) i `favicon.ico`. Żadnego żądania o dane ani RSC.

**Czego to nie dowodzi:** atrapa obsługuje tylko zapytania tej strony, więc nie sprawdza prawdziwego PostgREST ani RLS. Pliki podawał lokalny serwer, nie zasoby Cloudflare, więc po buildzie `master` trzeba potwierdzić brak wywołań Workera na produkcji. Zdjęcia kart nadal idą przez Workera (jak na każdej stronie), więc kategoria nie zależy od bazy, ale zdjęcia zależą od Workera. Przy wejściu z filtrem w adresie przez chwilę widać listę bez filtra, zanim wczyta się JS.

### Mapa strony bez przepisów i profile z kodem 500 (00:40–01:00 UTC)

**Co:** `https://zapiszprzepis.pl/sitemap.xml` wymienia 17 adresów (strona główna, 13 kategorii, 3 strony prawne) i ani jednego `/przepis/…`; 2026-11-06 miała 946. `/u/tola`, `/u/uzytkownik-3` i `/u/uzytkownik-4` odpowiadają gościowi 500. Zgłoszone ze skanu bez ciasteczek z 2026-11-21.

**Jak i wynik (produkcja, 00:42 UTC):**

| Zapytanie | Wynik |
| --- | --- |
| `GET /sitemap.xml` | 200, `x-opennext: 1` (odpowiada Worker), 17 `<loc>`, 0 z `/przepis/` |
| `GET {supabase}/rest/v1/public_recipes?select=slug&limit=1` kluczem publicznym | 402, `exceed_cached_egress_quota, exceed_egress_quota, exceed_storage_size_quota` |
| `GET /u/tola`, `/u/uzytkownik-3`, `/u/uzytkownik-4` | 500 |
| `GET /u/nieistnieje-xyz` (nie ma takiego profilu) | 500, nie 404 |
| `GET /llms.txt` | 200, same kategorie, 0 przepisów |
| `GET /przepis/zapiekanka` (plik) | 200 |

**Przyczyna:** jedna dla obu błędów, i nie jest nią żaden commit. Od 2026-11-11 REST Supabase odpowiada 402 (limit planu Free, blokada do 2026-11-28, wpis niżej). Trasa `src/app/sitemap.ts` czyta `public_recipes` przy każdym wejściu, a przy błędzie odczytu zwraca 200 z samymi stronami stałymi: stąd 17 adresów. Strona profilu rzuca błąd przy pierwszym zapytaniu (`[profile] Profile query failed`), także dla nazwy, której nie ma. Przepisy, `/szukaj` i strona główna działają, bo są plikami z builda `7af0f678` (2026-11-11 02:35). #732, #734 i okres #722–#749 nie mają z tym związku: #734 usunął z mapy jeden adres (`/szukaj`), a po #749 mapa nadal miała przepisy (wpis z 2026-11-09 liczy z niej tytuły).

**Poprawka (ten PR):** build zapisuje odpowiedź trasy jako `public/sitemap.xml` i pada, gdy mapa wymienia mniej niż 90% przepisów; kontrola po wdrożeniu z crona czyta mapę i zgłasza błąd, gdy nie ma w niej przepisów (`docs/recipe-files.md`). Profile zostają na Workerze: osobne zgłoszenie.

**Sprawdzenie lokalne:** `next dev` z `NEXT_PUBLIC_SUPABASE_URL` wskazującym na lokalną atrapę REST, która zna tylko odczyty listy z `public_recipes`. Atrapa podaje 905 przepisów: adresy `/przepis/…` z eksportu z 2026-10-30, które 2026-11-21 odpowiedziały 200. Daty są zmyślone (`created_at` co godzinę, co piąty wiersz ze zmienionym `last_modified`).

| Stan atrapy | `/sitemap.xml` z trasy | `exportSitemap` + `sitemapShortfall('all', …, 905)` |
| --- | --- | --- |
| odpowiada | 200, 925 adresów: 17 stałych, 905 przepisów, 3 profile; 905 `<lastmod>` równych `last_modified` z atrapy | plik 169 624 B, 925 adresów; „ships” |
| 402 na wszystko | 200, 17 adresów, 0 przepisów | bez pliku; `the sitemap lists only 0 of 905 recipes` (build pada) |

Przy 402 `/u/tola` na lokalnym serwerze odpowiada 500 z `[profile] Profile query failed: Service for this project is restricted`, czyli tak jak produkcja. Plik `public/sitemap.xml` zostawiony przy działającym `next dev` daje 500 z komunikatem Next o konflikcie pliku i trasy.

**Nie dowodzi:** że cały `pnpm build` przechodzi z nowym krokiem (nie uruchomiłem pełnego builda: laptop miał 13 GB wolnej pamięci przy pracującym zadaniu innej sesji; pierwszy pełny przebieg to build `master` po scaleniu), że Cloudflare poda plik `/sitemap.xml` przed Workerem (wynika z tego samego mechanizmu, co `/` i `/szukaj`, do sprawdzenia nagłówkiem `x-opennext` po wdrożeniu), ani że prawdziwe `last_modified` w bazie są sensowne: baza nie odpowiada też przez Management API (`select 1` kończy się 544, „connection timeout”, przy statusie projektu `ACTIVE_HEALTHY`), więc nie dało się ich odczytać. Poprawka trafi na produkcję dopiero z buildem, który wczyta listę przepisów, czyli po odblokowaniu Supabase.
## 2026-11-12

### Skąd się wziął transfer z Supabase (okres 28.10–28.11)

**Co:** która usługa i co w aplikacji zużyło limity planu Free, zanim Supabase zablokował API.

**Jak:** wykresy dzienne w panelu Supabase (Usage, „Egress per day” z podziałem na usługi, „Cached Egress per day”) odczytane w Chrome; liczba buildów z `wrangler deployments list`; rozmiar danych, które czyta render jednego przepisu, policzony zapytaniem SQL przez Management API (sam odczyt), dla tych samych kolumn i limitów co `readSimilarRecipes` i odczyt przepisu.

**Wynik:**
- Transfer z cache (12,51 GB) to zdjęcia z Supabase Storage: 6,56 GB 4 listopada, około 1 GB 6 i 9 listopada. Od 10 listopada, po przeniesieniu zdjęć na R2, jest bliski zera.
- Zwykły transfer (5,58 GB) to w dni ze skokami (1, 3, 9 listopada) też głównie Storage (np. 3.11: 894 MB Storage, 4 MB PostgREST). Ale od 5–6 listopada codziennie 300–560 MB idzie przez PostgREST (6.11: 558 MB, 9.11: 417 MB, 10.11: 319 MB), a przed 5 listopada było to kilka MB dziennie. 5–6 listopada weszły pliki przepisów z eksportem wszystkich przepisów przy każdym buildzie (#720, #722, #723) i automatyczne buildy z crona.
- Jeden build czyta z bazy około 35 MB: render każdego z 932 przepisów pobiera blok „Podobne” (dwa zapytania po 50 kart z opisem i tagami, średnio 19,6 KB + 13,9 KB), a to daje około 30 MB na build. Same przepisy to 2,5 MB.
- 300–560 MB dziennie odpowiada 9–16 buildom dziennie (cron pozwala na 12, do tego scalenia do `master`). 9 listopada w ciągu doby było 9 wdrożeń.
- Limit 5 GB na 30 dni to około 166 MB dziennie, czyli przy obecnym eksporcie najwyżej 4–5 buildów dziennie. Bez zmian limit skończy się także w następnym okresie, mimo że zdjęć już tam nie ma.
- Pozostałe odczyty jednego builda (tym samym SQL): pule „Podobne” czytane raz na kategorię to razem 456 KB (największa kategoria, ciasta: 248 przepisów, 119 KB); `dish_versions` dla 680 przepisów z daniem to 4,2 MB; same przepisy 2,5 MB. Po zmianie „Podobne” na pulę na kategorię (`perf/similar-category-pool`) build powinien czytać około 8 MB, czyli 12 buildów dziennie to około 100 MB, poniżej 166 MB. Szacunek z SQL, nie pomiar na produkcji: do sprawdzenia w panelu po odblokowaniu bazy.

**Czego to nie dowodzi:** panel nie dzieli transferu PostgREST na zapytania, więc udział buildów to wniosek ze zbieżności dat i z wyliczenia rozmiaru, a nie z logów. Nie wiadomo, czy Supabase liczy bajty przed kompresją, czy po niej. Ruch użytkowników (kategorie, Worker) mieści się w tej samej kategorii i nie da się go z wykresu oddzielić. Wpis z 2026-11-11 przypisywał zwykły transfer głównie zdjęciom; dla dni od 5 listopada to nieprawda.

## 2026-11-11

### Awaria: build przy zablokowanym Supabase usunął pliki przepisów (23:51–00:05 UTC)

**Co się stało:** organizacja Supabase przekroczyła limity planu Free w tym okresie rozliczeniowym (transfer 5,58 z 5,5 GB, transfer z cache 12,51 z 5,5 GB, pamięć 1,15 z 1,1 GB; zużyte głównie przez zdjęcia sprzed przeniesienia na R2 9 listopada). Po okresie ostrzeżenia Supabase zablokowało API projektu do 28 listopada: REST odpowiada `402 … exceed_egress_quota, exceed_storage_size_quota`, panel i Management API działają, baza jest cała (932 przepisy, 7 kont). O 23:51 scalenie #772 (sama dokumentacja) uruchomiło build `master`. `scripts/export-recipe-files.mjs` nie wczytał listy przepisów (402), wypisał „skipped” i build przeszedł: wersja `dd1d0fe1` nie miała ani jednego pliku przepisu, a Worker też nie mógł ich wyrenderować. Każdy przepis odpowiadał 404, kategorie 500. Scaliłem bez sprawdzenia, czy Supabase działa.

**Wykrycie:** `pnpm smoke:prod` po buildzie: „recipes → the sitemap lists none”; `curl` przepisów: 404.

**Naprawa:** rollback w panelu Cloudflare do `7af0f678` (#770, zbudowana 2026-11-11 02:35, gdy baza działała); `wrangler rollback` z tokenem projektu odpowiada „No access”. Po rollbacku 40 z 40 losowych przepisów (slugi z kopii bazy) odpowiada 200, strona główna 200. `pnpm smoke:prod` nadal czerwony, bo sitemapa czyta bazę na żywo i jest pusta; to nie dowodzi braku plików. Nie działają (do odblokowania bazy): kategorie, logowanie, ulubione, dodawanie przepisów, sitemapa.

**Kopia:** pełny zrzut wszystkich tabel `public` oraz `auth.users` i `auth.identities` jako JSON przez Management API, 4,1 MB, poza repozytorium (dane osobowe).

**Zabezpieczenie:** eksport kończy się błędem, gdy lista się nie wczyta albo wyeksportuje się mniej niż 90% przepisów, więc build pada i zostaje ostatnia dobra wersja (`docs/recipe-files.md`). Sprawdzone lokalnie przy zablokowanym Supabase: `recipe list: 402`, kod wyjścia 1.

### Transkrypcja lektora na produkcji (#768)

**Co:** pierwszy import rolki po wdrożeniu #768 (wersja Workera `aa711a74`, binding `env.AI` widoczny w `wrangler versions view`, `pnpm smoke:prod` ✓ o 01:08 UTC).

**Jak:** `scripts/refresh-recipes.ts pizza-z-kurczaka-keto --run` (wymuszone ponowne wydobycie, ta sama ścieżka co „Odśwież przepis”) dla przepisu 1115, rolka `2499006300627404`, 48 s polskiego lektora, podpis z samymi składnikami.

**Wynik:** share 1225 `completed` o 01:10:10 UTC, ok. 2 minuty po kolejce. Przepis miał 0 kroków, ma 5; kroki odpowiadają nagraniu (papier posmarowany olejem, 200 stopni, ok. 20 minut, jalapeño na koniec), których nie ma w podpisie. Facebook oddał manifest zapytaniu z Cloudflare, a Worker zmieścił się w limicie CPU. Jedna literówka modelu („Zapiekć”) poprawiona ręcznie przez MCP.

**Ile filmów na tym zyska:** lokalnie (yt-dlp + faster-whisper z `vad_filter`) sprawdziłem 15 pozostałych filmów z Facebooka z #766 (bez desek i jajek, 678 nie dało się pobrać). Mowę ma tylko 1115; w pozostałych 14 jest muzyka, a VAD wykrywa 0–1 s mowy. W 4 z nich Whisper i tak zwraca zmyślone krótkie zdanie („Thank you.”, „For more information visit www.fema.gov”). W imporcie taki tekst idzie do drugiego przebiegu LLM, który nie znajduje kroków, więc przepis zostaje przy składnikach z podpisu; kosztuje to jedno dodatkowe wywołanie OpenAI.

**Nie dowodzi:** że sposób działa dla każdej strony na Facebooku ani jak często filmy z lektorem trafiają do importu. Jeden przypadek na produkcji.

### Transkrypcja lektora z rolek na Facebooku (#766, #767)

**Co:** czy da się wyciągnąć sposób przygotowania z filmu, gdy podpis posta podaje same składniki. Źródło próby: rolka `1804457920964851` (przepis 122, siedem przekąsek z ciasta francuskiego, lektor po polsku).

**Jak i wynik:**

| Krok | Wynik |
| --- | --- |
| Podpisy 29 postów z #766 przez `fetchFacebookPost` | 0 z opisem przygotowania; 3 linkują do bloga z pełnym przepisem (698, 725, 818), 1 do bloga, który zwraca 404 (702) |
| yt-dlp + faster-whisper `large-v3-turbo` lokalnie (GPU RTX PRO 3000) | film 40 MB pobrany bez logowania; transkrypcja 163 s nagrania w 21 s, język `pl`, praktycznie bez błędów |
| Klatki filmu co 4 s (ffmpeg) | tekst na ekranie to tylko napisy lektora, bez ilości składników |
| Zwykły `fetch` strony `/reel/<id>` albo `/watch?v=<id>` bez nagłówków przeglądarki | 460 KB HTML bez manifestu DASH |
| `GET /watch/?v=<id>&_rdr` z `Accept: text/html…` i `Sec-Fetch-Mode: navigate` (jak yt-dlp) | przekierowanie na `/Smaczny1/videos/<id>/`, 990 KB HTML z `dash_manifest_xml_string`; ścieżka `audio/mp4` (HE-AAC 52 kb/s) ma 1 054 156 B |
| Ten plik m4a przez REST API Workers AI `@cf/openai/whisper-large-v3-turbo` (`vad_filter: true`) | HTTP 200 w 7,5 s, `pl` (p = 0,9995), tekst taki sam jak z lokalnego Whispera |

Workers AI na planie Free: 10 000 neuronów dziennie, model zużywa 46,63 neuronu na minutę nagrania (cennik sprawdzony 2026-11-11), czyli ok. 140 na trzyminutową rolkę.

**Nie dowodzi:** że Facebook odda manifest zapytaniu z adresu Cloudflare (sprawdzone tylko z domowego łącza), ani że przeszukanie 1 MB HTML zmieści się w limicie CPU Workera na planie Free. To pokaże dopiero pierwszy import rolki po wdrożeniu #767.

## 2026-11-09

### Zdjęcia: z Supabase Storage do Cloudflare R2 (przekroczony limit planu Free)

**Co:** Supabase ostrzegł (3 dni do 2026-11-11, potem błędy 402), że organizacja przekroczyła limity: pamięć 1,31 GB z 1,1 GB, transfer 11,4 GB z 5,5 GB. Zapytanie o `storage.objects` (Management API): cały bucket `recipe-images` to 3764 pliki, 1255,8 MB, średnio 342 KB; 506 plików JPEG ma ponad 500 KB i zajmuje 584 MB. Decyzja właściciela: zdjęcia nie mają być w Supabase, mają być kompresowane i cachowane.

**Jak:** bucket R2 `zapiszprzepis-images` z domeną `img.zapiszprzepis.pl`; skrypt `scripts/migrate-images-to-r2.ts` kopiuje każdy plik, JPEG/PNG powyżej 150 KB zamienia na WebP (długi bok do 1600 px, jakość 82), zapisuje z `Cache-Control: public, max-age=31536000, immutable`. Próba na co 40. pliku (95 plików): 33,8 MB → 11,9 MB (35%).

**Wynik:** skopiowane 3764 z 3764 plików. Pierwszy przebieg: 2724 plików, 1040 odrzuconych przez Supabase kodem 429 (zbyt szybkie pobieranie; po tym „Too many connections” przy listowaniu), więc dodałem ponawianie i obniżyłem równoległość z 6 do 3; drugi przebieg skończył bez błędów. Rozmiar po migracji ok. 459 MB (945 → 331 MB w pierwszym, 310 → 127 MB w drugim przebiegu) wobec 10 GB darmowego limitu R2.

**Przełączenie (2026-11-09 22:44–22:55 UTC):** PR #756 zmergowany po zielonym `CI`; wersja Workera `ff9dcc41` ma binding `IMAGE_BUCKET` (`wrangler versions view`); `pnpm smoke:prod` ✓. `--rewrite-db --apply`: 925 przepisów i 32 wiersze `recipes_merged_duplicates`; w `recipes` zostało 0 adresów Supabase, w archiwum 2 (klucze `ffd65e00…/114.jpg` i `/210.jpg`; nie ma ich w `storage.objects` (zapytanie przez Management API zwraca 0 wierszy), a publiczny adres odpowiada `404 NoSuchKey`; pierwsze sprawdzenie dawało samo HTTP 400, które niczego nie dowodziło). Po wygaśnięciu cache (HTML do 15 min, dane do 1 h) strona główna i 3 losowe przepisy z sitemapy: wszystkie adresy zdjęć na `img.zapiszprzepis.pl`, ani jednego z Supabase (54, 72, 231 i 285 adresów); `pnpm smoke:prod` ✓. Konto QA (`/api/dev/login?as=full`, lokalny dev na bazie produkcyjnej): strona przepisu ze zdjęciami kroków, okładka z R2 przez `/_next/image`, 12 z 13 obrazów w widoku załadowanych, 0 błędnych (pozostały jest leniwy).

**Usunięcie z Supabase (2026-11-10, po zgodzie właściciela):** przed usunięciem skrypt sprawdził, że każdy z 3764 obiektów z Supabase ma kopię w R2 (HEAD przez S3) i że żaden przepis nie ma `image_url` z Supabase; potem `storage.remove` w paczkach po 100: usunięto 3764 z 3764. Zapytanie po fakcie: `storage.objects` ma 0 wierszy; `pnpm smoke:prod` ✓, okładka na `img.zapiszprzepis.pl` odpowiada 200.

**Dosprzątanie archiwum scaleń (2026-11-12):** sprawdzenie wszystkich tabel z adresami zdjęć (`recipes`, `recipe_gallery_images`, `profiles`, `recipes_deleted_by_staff`, `recipes_merged_duplicates`) znalazło adresy Supabase tylko w `recipes_merged_duplicates`: `--rewrite-db` przepisał tam `row_data`, ale nie kolumny `image_url` / `image_urls` (34 z 35 wierszy). Strona ani `recipes_unmerge` ich nie czytają (przywracanie bierze `row_data`), więc nie było widocznych skutków. Poprawka przez Management API (najpierw w wycofanej transakcji): 32 wiersze dostały kolumny skopiowane z `row_data`; w 2 (114, 210) także `row_data` wskazywało na plik, którego nie było w Supabase (adres odpowiada 402), więc okładka jest tam `null` w kolumnie i w `row_data`. Po fakcie: 0 wierszy z adresem Supabase, 33 okładki na R2, 2 bez okładki, 0 rozbieżności między kolumną a `row_data`. Puste buckety `recipe-images` i `avatars` zostały; zmiana awatara nadal wysyła plik do Supabase Storage (`avatars`).

**Nie dowodzi:** że transfer spadnie; to pokaże dopiero panel Usage Supabase kilka dni po przełączeniu (rozliczenie pamięci też odświeża się z opóźnieniem). Kompresja nowych zdjęć w Workerze (binding Cloudflare Images) nie była jeszcze sprawdzona na produkcji: żaden nowy przepis nie został dodany od deployu. Konto QA sprawdzono lokalnie, nie na produkcji.

### Powtórzone `<title>` przepisów: od 43 grup do zera (#745, #746, #749)

**Jak:** wszystkie adresy `/przepis/…` z `https://zapiszprzepis.pl/sitemap.xml`, pobrane po 8 naraz (to statyczne pliki), wyciągnięty `<title>` każdej strony i policzone grupy adresów o identycznym tytule. Te same kroki w trzech momentach.

**Wynik:**

| Kiedy | Stan | Grupy z tym samym tytułem | Adresy w tych grupach |
| --- | --- | --- | --- |
| 2026-11-06 (audyt SEO z Uper) | tytuł = `{title} · Zapisz Przepis` | 43 | 103 |
| 2026-11-09 09:13 (deploy `22a0996f`, #746) | domyślnie `{title} {description}`, gdy opis to krótki wariant | 7 | 16 |
| 2026-11-09 09:40 (deploy `083e3d81`) | do tego `meta_title` 13 przepisów, ustawione narzędziem MCP `recipes_set_meta_title` | 0 | 0 |

Ostatni pomiar: 926 adresów, 926 pobranych, 0 błędów. Wszystkie 13 przepisów pokazują nowe tytuły (np. `slonecznikowiec-3` → „Słonecznikowiec z karmelizowanym słonecznikiem · Zapisz Przepis”). `pnpm smoke:prod` po obu deployach: ✓.

**Po drodze: zapisy przepisów przez API nie działały od #722.** Pierwsze 13 wywołań `recipes_set_meta_title` (09:28) skończyło się błędem, choć próbne (`dry_run`) przeszły. W logach Supabase: `POST 400 /rest/v1/rpc/admin_set_meta_title_as`, `proxy_status: PostgREST; error=21000`. Rola `authenticator` ładuje `pg_safeupdate`, a wyzwalacz `bump_recipe_content_version()` z #722 robił `update public.recipe_files_state set content_version = content_version + 1` bez `WHERE`. Każdy insert, update i delete na `recipes` (i zmiana nazwy w `profiles`) przez API kończył się więc błędem od 2026-11-06: import 1214 z 2026-11-07 padł z „Database insert failed: UPDATE requires a WHERE clause”, a `content_version` stał na 1, więc automatyczne odświeżanie plików przepisów ani razu nie ruszyło. Ta sama funkcja wywołana bezpośrednio przez Management API działała (tam `safeupdate` nie jest ładowany), dlatego sprawdzenia migracji tego nie wykryły. Poprawka (#749, `where id`) wgrana przez Management API ok. 09:34; potem 13 zapisów przeszło, `content_version` 1 → 14, cron zamówił build o 09:35:39, a ponowiony import 1214 zakończył się przepisem 1115. Przegląd wszystkich funkcji w `public` na produkcji: innej zmiany bez `WHERE` nie ma; nowy test `src/lib/sql-safeupdate.test.ts` pilnuje tego w migracjach.

**Nie dowodzi:** że Google przyjął nowe tytuły (to widać dopiero w Search Console po ponownym zindeksowaniu), ani że tytuły są unikalne w obrębie wszystkich stron serwisu (liczone tylko `/przepis/…` z sitemapy, bez kategorii i profili). Nowy przepis o nazwie, która już jest, znowu może dać powtórzony tytuł, dopóki nie dostanie wariantu w opisie albo `meta_title`. Nie sprawdzałem, ile importów poza 1214 nie powiodło się od 2026-11-06 bez zapisanego błędu (np. przerwanych przed zapisem statusu).

## 2026-11-07

### Strona główna: przeskoki od podmiany czcionki i od nieznanego imienia (#744)

**Jak:** lokalny `next dev`, Playwright (Chromium headless, Pixel 7, szerokości 360/375/412/430/768/1280 px), sieć 400 KB/s + 150 ms, CPU ×4, konto QA `free` z zaślepioną odpowiedzią Supabase (`profiles_private` → imię „Mateusz”/„Ania”). Rejestrator `requestAnimationFrame` zapisywał przy każdej zmianie: tekst i wysokość `h1`, podtytuł, pozycję pola szukania i sekcji pod hero, liczbę wczytanych plików czcionki.

**Wynik przed poprawką:** przy 412 px z imieniem w cache nagłówek miał 3 wiersze (113 px) w pierwszej klatce i 2 wiersze (76 px) po wczytaniu czcionki: pole szukania skakało o 38 px. Przyczyna: `font-display: swap` i zapasowy Arial Bold, o ok. 11% szerszy niż Atkinson 800. Bez cache przy 375 px nagłówek ukryty miał 2 wiersze, a po imieniu 3 (+38 px); przy 768 px 1 wiersz zamiast 2 (+50 px).

**Wynik po poprawce:** plik czcionki jest preładowany (oba podzbiory, widoczny `fl:2` ok. 0,7 s nawet przy ograniczonej sieci), `font-display: optional`, zapasowa czcionka `Atkinson Fallback` z `size-adjust` (400: 98,5%, 600-700: 97%, 800: 89%), rezerwa wysokości nagłówka dla czytelnika bez cache (2 wiersze do 1023 px, 3 wiersze do 399 px). Z cache oraz bez cache: zero zmian wysokości nagłówka i pozycji sekcji w każdej mierzonej szerokości. `pnpm test:reflow`: 114 zielonych.

**Nie dowodzi:** pomiaru na prawdziwym telefonie (Android podstawia Roboto zamiast Arial, więc `size-adjust` jest tam przybliżeniem), ani zachowania przy imionach dłuższych niż „Mateusz” przy 360 px bez cache. Pierwsze wejście na nowym urządzeniu nadal czeka na imię z bazy (nagłówek ukryty z zarezerwowanym miejscem); pełne usunięcie wymagałoby zapisania imienia przy logowaniu po stronie serwera.

### Strona główna: skoki powitania i wiersza „Powiedz” (#737)

**Jak:** lokalny `pnpm dev` w oknie 375 px, `PerformanceObserver`/`layout-shift` po załadowaniu; gość oraz konto QA `free` (`/api/dev/login`). Dla konta zalogowanego ręcznie ustawiony wpis `zp-greeting` w `localStorage` z imieniem „Mateuszu”.

**Wynik:** po poprawce 0 wpisów `layout-shift` na stronie głównej: gość (wiersz „Powiedz, czego szukasz” 52 px jest od pierwszej klatki), zalogowany bez cache (nagłówek ukryty, potem tekst) i zalogowany z cache (`--zp-greeting` ustawione przed hydracją, nagłówek widoczny od razu; po odpowiedzi bazy tekst poprawiony bez przesunięcia). `pnpm test:reflow`: 114 testów zielonych.

**Nie dowodzi:** że nic nie miga na prawdziwym telefonie przy wolnej sieci (nie mierzyłem klatka po klatce ani na produkcji), ani że wpis o prawdziwym imieniu działa (konta QA nie mają imienia). Stan sprzed poprawki nie był zmierzony, tylko wyczytany z kodu.

### Czy Google widzi przepisy: Search Console i HTML pliku

**Jak:** tabela `search_console_daily` (kopia raportu Search Console, zapisywana przez cron Workera), wiersze `page` od 29.10 do 6.11. Osobno plik `public/przepis/zapiekanka.html` z lokalnego builda: dane `Recipe` w JSON-LD i miejsce, w którym stoi tekst składników.

**Wynik:** 338 różnych adresów `/przepis/…` miało wyświetlenia w Google w ciągu 9 dni (dziennie 30-157 adresów, 44-270 wyświetleń, 0-5 kliknięć). JSON-LD `Recipe` w pliku ma nazwę, opis, obraz, 7 składników i 7 kroków. Tekst składnika stoi też w samym HTML-u, w blokach `hidden`, które skrypt `$RC` odsłania (15 takich bloków), więc nie zależy od JavaScriptu przeglądarki w sensie dostępności tekstu w pliku.

**Nie dowodzi:** że Google indeksuje całą treść widoczną po wykonaniu skryptu. Nie miałem dostępu do Search Console dla `zapiszprzepis.pl` (konto serwisowe z moich instrukcji widzi tylko spoko.space, catalog.polo.blue i uper.pl), więc nie zrobiłem Inspekcji adresu URL ani nie widziałem, jaką wersję strony Google zapisał. Nie wiem, czy liczba kliknięć jest niska z powodu pozycji, czy treści. Dane z 6.11 są niepełne (30 adresów).

### Zdjęcia: liczby do decyzji o `/_next/image`

**Jak:** zapytanie tylko do odczytu o `storage.objects` przez Management API (token projektu).

**Wynik:** jeden bucket `recipe-images`: 3763 plików, 1255 MB razem. Średnio 342 KB na plik, mediana 209 KB, największy 5073 KB. Przy limicie 5 GB transferu w miesiącu daje to około 15 000 pobrań oryginału o średniej wielkości (około 500 dziennie), czyli około 4 razy tyle, ile jest plików w całym buckecie (15 000 / 3763). Dziś każde zdjęcie na liście i w przepisie idzie przez `/_next/image` na Workerze, a Supabase oddaje oryginał tylko przy trafieniu poza pamięć podręczną.

**Decyzja właściciela (2026-11-07):** opcja 1, zdjęcia zostają na `/_next/image` na Workerze. Opcje 2 i 3 zostają opisane poniżej jako zapas, gdyby obrazy okazały się przyczyną błędów limitu.

**Opcje:**

1. Zostawić `/_next/image` na Workerze: transfer z Supabase zależy od trafień w pamięć podręczną Cloudflare (zmniejszone obrazy, ale bez pomiaru, czy mniej niż w opcji 3), ale Worker dalej wykonuje te żądania (zasób CPU, nie liczony tu). Gdy zmniejszanie rzuci wyjątek albo zwróci 5xx, Worker przekierowuje na oryginał w Supabase i nie zapisuje tego przekierowania, więc powtarzające się błędy podają pełne obrazy i podnoszą transfer.
2. Zdjęcia bezpośrednio z Supabase, bez zmniejszania: Worker odciążony, ale lista 24 kart to około 8 MB oryginałów na wejście, więc 5 GB wystarczyłoby na około 600 wejść w miesiącu. To jest wyliczenie z samych rozmiarów: przy 100 pełnych wejściach na listę w miesiącu wychodzi około 0,8 GB, czyli poniżej limitu. Czy to za mało, zależy od ruchu w miesiącu, pamięci podręcznej przeglądarek i CDN oraz innego transferu z Supabase, których tu nie mierzyłem, więc opcji 2 nie wykluczam samymi liczbami.
3. Zmniejszone kopie zapisane raz przy imporcie (kilka szerokości w Supabase Storage) i podawane bezpośrednio: Worker odciążony, transfer zależy od rozmiaru kopii i liczby pobrań (30-60 KB na kartę to niepotwierdzony przykład; rozmiar kopii trzeba zmierzyć przed decyzją), ale wymaga migracji istniejących 3763 plików i zmian w imporcie.

**Nie dowodzi:** nie znam bieżącego zużycia transferu w Supabase ani liczby żądań `/_next/image` na dobę (GraphQL Workera nie dzieli po ścieżce). Przed wyborem opcji 3 trzeba odczytać z panelu Supabase (Usage → Egress) zużycie z tego miesiąca i z Cloudflare liczbę żądań obrazów; opcję 2 trzeba ocenić z tych samych danych o ruchu.

## 2026-11-06

### Przekroczenia limitów zasobów od 21:10 do 23:10 UTC: poprawka do stanu z 22:00

**Jak:** Cloudflare GraphQL, `exceededResources` po minutach, od 21:10 UTC do odczytu o ok. 23:10. Sam wynik nie wskazuje limitu przekroczonego w poszczególnych zdarzeniach (`exceededResources` obejmuje też inne limity niż CPU); że to limit CPU, potwierdza tylko treść błędu 1102, którą widziałem przy `/login` w moim smoke teście.

**Wynik:** 55 przekroczeń w pięciu minutach: 21:38 (3), 21:39 (1), 21:59 (9), 22:00 (23), 22:02 (19), wszystkie na wersji `89a871db`. Od 22:03 do odczytu 0, także po trzech nowszych wersjach (PR #731 i #732). W tym samym oknie 3039 udanych. Wpis z 22:00 mówił o 4 błędach, bo był odczytany przed 21:59.

**Przyczyny:** 22:02 (19) zbiega się z moim `pnpm smoke:prod` (`/login` 503 w 9 z 10 prób), a smoke test sam jest obciążeniem. 21:59-22:00 (32) nie mam czym wyjaśnić: w tych minutach tylko odczytywałem dane z API, bez ruchu na stronie. Nie znam adresów, bo GraphQL ich nie podaje.

**Nie dowodzi:** że błędy ustały dzięki #731 i #732: cisza po 22:03 to dwie godziny, nocą, i bez próby obciążenia. Nie wiem, czy 21:59-22:00 to ruch zewnętrzny (bot, analizator), czy skutek mojego włączenia HTTPS o 22:02 (zaczęło się wcześniej, więc raczej nie).

### Strona główna jako plik na produkcji (PR #732)

**Jak:** podgląd gałęzi przed scaleniem (nagłówki, treść, przeglądarka), po scaleniu i buildzie `master` pięć żądań `/` z tego komputera oraz `pnpm smoke:prod`. Plik wersji na produkcji: `{"version":1,"day":"2026-11-07"}`.

**Wynik:** `/` odpowiada 200 w 0,07-0,10 s (pierwsze żądanie 0,25 s), bez nagłówka `x-opennext`, z danymi `WebSite`. Na podglądzie strona w przeglądarce miała H1, kategorie, „Ostatnio dodane” i 5 kart, bez błędów w konsoli. `pnpm smoke:prod` przeszedł (`✓`: 3 strony po 10 prób, 19 plików, 30 przepisów).

**Nie dowodzi:** że „Przepis dnia” zmieni się po północy: dzienny build po polskiej północy jest w kodzie i testach jednostkowych, ale nie był jeszcze widziany na produkcji (do sprawdzenia po 23:00 UTC z zapasem na build: północ w Warszawie to zimą 23:00 UTC). Widok zalogowanego na stronie głównej z pliku nie był sprawdzany. Zwykłe żądanie `curl` to nie ruch: nie wiem, czy `/` wytrzyma szczyt, ale nie startuje już Workera. Kategorie dalej idą przez Workera.

### Always Use HTTPS włączone w strefie (22:02 UTC)

**Jak:** za zgodą właściciela przełącznik SSL/TLS → Edge Certificates → Always Use HTTPS włączony w panelu (token projektu nie ma uprawnień do ustawień strefy). Sprawdzenie `curl -I` po kilkunastu sekundach.

**Wynik:** `http://zapiszprzepis.pl/przepis/zapiekanka`, ten sam adres z `?x=1`, `http://www.zapiszprzepis.pl/` i `http://zapiszprzepis.pl/` odpowiadają 301 na `https://` z tą samą ścieżką i zapytaniem. Przed zmianą było 200. Wersja https nadal 200. Przełączenie zadziałało w ciągu około 20 sekund.

**Przy okazji (`pnpm smoke:prod` zaraz potem, czerwony):** `/` 8 z 10 prób 503, `/login` 9 z 10 prób 503, a krok „recipes” zgłosił, że sitemap nie zawiera adresów. Ręcznie chwilę później: `/` 200, `/przepis/zapiekanka` 200, `/sitemap.xml` 200, `/login` 503. Strony główna i `/login` idą przez Workera, więc to ten sam znany problem 1102, a nie skutek przekierowania (503, nie pętla przekierowań). To kilka minut po czterech błędach z 21:38.

**Nie dowodzi:** że przekierowanie nie ma żadnych skutków ubocznych (np. HSTS nie włączono, zostaje do osobnej decyzji). Czerwony smoke nie jest powtórzony po 30 cichych minutach, więc nie wiem, czy `/` i `/login` wracają same. Nie kontynuuję prób obciążających produkcję.

### Worker po przepisach i `/szukaj` jako plikach: stan o 22:00

**Jak:** Cloudflare GraphQL (`workersInvocationsAdaptive`), skrypt `zapiszprzepis`, okno od 12:15 do 22:00 UTC. Wersja `89a871db` (wdrożona 21:09), poprzednie wersje `78af6b56` (14:21) i `191b152b` (18:31).

**Wynik:** 4 przekroczenia limitu CPU (`exceededResources`), wszystkie w minutach 21:38 (3) i 21:39 (1) na wersji `89a871db`, czyli około 30 minut po wdrożeniu. Wcześniej w oknie 0. Pozostałe: 4142 udane, 74 rozłączenia klienta, 1 rozłączenie strumienia. Mediana CPU udanych 6,4 ms, p90 29,9 ms w tym ujęciu. Wcześniejszy odczyt „38,3 ms mediana, p90 264 ms” pochodzi z innego widoku panelu, więc liczb nie należy porównywać bez ustalenia, czym się różnią (kwantyle GraphQL liczą też crony i żądania zasobów).

**Nie dowodzi:** nie wiem, które adresy dały te 4 błędy (GraphQL nie podaje ścieżki; potrzebne Workers Logs), więc nie wiem, czy to strona główna, kategoria albo `/_next/image`. Cztery żądania nie wystarczą do wniosku o trendzie, ale kończą serię „0 błędów” z notatki wieczornej.

### Uper SEO: analiza sitemapy po plikach dla wszystkich przepisów i `/szukaj`

**Jak:** ten sam analizator właściciela co rano, 946 adresów, start po 17:54, eksport CSV o 18:04. Wersja `78af6b56`, od ostatniego wdrożenia minęło ponad 3,5 godziny. Dane o Workerze z Cloudflare GraphQL, odczyt o 18:05. Po analizie `pnpm smoke:prod`.

**Wynik:** 946 z 946 adresów odpowiedziało 200, bez błędów i bez ponowień, także 925 przepisów, 13 kategorii i strona główna. Rano było 6 błędów 503 na 444 sprawdzone adresy, a końcowy wynik tamtej analizy nie jest znany. `pnpm smoke:prod` przeszedł zaraz po analizie (`✓`).

Dane Cloudflare (wersja `78af6b56`, godzina):

| Godzina | Udane | Limit CPU | Rozłączenia |
|---|---|---|---|
| 17:00 (w tym analiza) | 210 | 0 | 0 |
| 18:00 (do odczytu o 18:05) | 4 | 0 | 0 |

Dla porównania rano, w godzinie analizy: 525 udanych, 82 przekroczenia limitu CPU, 24 rozłączenia.

**Przy okazji:** `/szukaj` jest w sitemapie, choć ma `noindex`. 43 grupy przepisów mają ten sam tytuł (np. „Ciasteczka owsiane” z sufiksami `-2`, `-3`, `-4` w adresie).

**Nie dowodzi:** analizator czyta tylko dokumenty HTML, bez zdjęć i bez nawigacji w aplikacji. Tylko około 20 z 946 adresów trafia do Workera, więc wynik nie mówi, że strona główna i kategorie wytrzymają większy ruch. Poranny wynik to stan odczytany w trakcie analizy, więc porównanie liczb jest przybliżone. Dane Cloudflare mogą być próbkowane, a godzina 18:00 jest niepełna. To jedna analiza, a nie seria.

### `/szukaj` jako plik na produkcji (PR #726)

**Jak:** scalenie o 14:09, build `master` gotowy o 14:12. Pięć żądań `/szukaj?q=ser`, ten sam przebieg gościa co na podglądzie (desktop i Pixel 7), `pnpm smoke:prod`.

**Wynik:** 0,08-0,10 s zamiast 0,50-1,40 s przed zmianą, bez nagłówka `x-opennext`, z nagłówkami bezpieczeństwa. Wyniki, „Pokaż kolejne”, kategoria, wejście w przepis i powrót działają, bez błędów w konsoli i bez poziomego przewijania. `pnpm smoke:prod` przeszedł.

**Nie dowodzi:** czas to samo pobranie pliku, a wyniki dochodzą osobnym zapytaniem: pełne otwarcie z wynikami zajęło 1,1 s na desktopie i 0,55 s na telefonie w pojedynczych próbach. Zalogowany był sprawdzony tylko na lokalnym dev. Uper SEO po tych zmianach jeszcze nie powtórzony.

### `/szukaj` jako plik: przed zmianą i skeleton

**Stan przed zmianą:** `/szukaj?q=ser` na produkcji, 3 żądania: 1,40 s, 1,27 s, 0,50 s, każde z renderem na Workerze. Samo `search_recipes` z przeglądarki 0,10-0,25 s. Próba jest mała, kierunek wyraźny.

**Skeleton:** `e2e/search-skeleton.spec.ts` mierzy zapisany plik i stan ładowania przy 360-1920 px. Pierwsza wersja nie zgadzała się z wynikami, choć wyglądała dobrze: zakładki miały 68 px zamiast 60, pole 56 zamiast 60, a lista lądowała 8-29 px obok. Rozmiary były zgadywane, pomiar je poprawił. Po poprawkach 6 z 6 przechodzi.

**Pomyłka po drodze:** tytuł karty nie zmieniał się na produkcyjnym buildzie, choć kod go ustawiał, bo tytuł strony dochodził później i go nadpisywał. Na serwerze deweloperskim wyglądało to podobnie, ale dopiero build to potwierdził. Tytuł ustawiamy teraz też po nadejściu wyników.

**Na podglądzie Cloudflare, jako plik (gość, desktop i telefon Pixel 7):** `/szukaj?q=ser` 5 żądań, 0,09-0,16 s, bez nagłówka `x-opennext`, z nagłówkami bezpieczeństwa. Wyniki, „Pokaż kolejne”, filtr kategorii, wejście w przepis i powrót działają, bez błędów w konsoli i bez poziomego przewijania. Zdjęcia kart się ładują.

**Konto QA na lokalnym dev:** „Moje” i „Ulubione” odpowiadają bez błędu (konto ma 0 przepisów i 0 ulubionych, więc lista jest pusta).

**Zaskoczenie:** planowaliśmy, że „Pokaż kolejne” i kategoria nie będą pytać bazy drugi raz, ale na podglądzie każde z nich dało 1 zapytanie. Link w obrębie aplikacji dostaje z pliku HTML zamiast danych Next.js, więc przeglądarka ładuje stronę od nowa. Działa poprawnie, a oszczędność dotyczy tylko nawigacji bez przeładowania.

**Nie dowodzi:** skeleton zakłada gościa z filtrem „Kategoria”. Zalogowany ma dodatkowy wiersz „Szukaj w:”, więc u niego lista przesuwa się po wczytaniu. Pusty `/szukaj` przez chwilę pokazuje karty skeletonu, bo plik nie zna adresu. Zdjęcia kart nadal idą przez `/_next/image` na Workerze, więc strona wyników nie jest w pełni wolna od Workera. Pełny dostęp w zakładce „Na blogach” nie był klikany, bo to płatne zapytanie.

### Wyszukiwarka: migracja wgrana na produkcję (PR #724)

**Jak:** migracja i test `supabase/tests/search_word_similarity.sql` w jednej transakcji o 13:19, potem przeładowanie schematu. Zapytania jako gość przez publiczne API, zakresy zalogowanego w bloku cofniętym wyjątkiem, ekran kontem QA na lokalnym dev (ta sama baza).

**Wynik:**
- Test przeszedł, nowy indeks jest, starego nie ma, wersja zarejestrowana.
- Gość: `pierogów` 3 wyniki, `sałatka z kurczakiem` 22, `ciasto z jabłkami` 14, `dyni` 3. Pełne żądanie z tego komputera 100-250 ms, razem z siecią.
- Gość pytający o „Moje” i „Ulubione” dostaje pustą listę, bez błędu uprawnień.
- Właściciel przepisów: „Moje” dla `ciasto` zwraca 140 (limit), „Ulubione” 3.
- Konto QA: `pierogów` w „Ulubionych” znalazło „Pierogi leniwe”. Serce usunięte po teście, ulubione QA znów puste.

**Nie dowodzi:** „Moje” nie było sprawdzone na ekranie, bo konto QA nie ma przepisów i nie wolno ich dodawać. Działanie na prawdziwym ruchu nie jest jeszcze zmierzone.

### Wyszukiwarka: próba `search_recipes` z podobieństwem (PR #724)

**Jak:** cała migracja w jednej transakcji zakończonej wyjątkiem, na danych produkcyjnych. Po próbie stary indeks był na miejscu, a nowego nie było. 171 zapytań wybranych ręcznie, bez logów prawdziwych wyszukiwań.

| | Dziś | Po zmianie |
|---|---|---|
| Zapytania bez wyniku | 40 | 6 |
| Wyniki bez słowa o tym samym początku | nie liczono w tym zestawie | 69 z 9564 |
| Czas, rzadkie słowo (`pierogów`) | nie mierzono | 4 ms |
| Czas, `ciasto z jabłkami` | 12 ms | 98 ms |

Zniknęły 34 wyniki: 33 dla `dyni` i 1 dla `zup`. W sprawdzonej próbce były to prawie same przepisy z budyniem.

**Nie dowodzi:** miara szumu zaniża wynik, bo patrzy tylko na początek słowa (`cukina` łapie „cukier”, a to się nie liczy). „Moje” i „Ulubione” nie były sprawdzone na zalogowanym koncie. Krótkie słowa są szerokie: `mak` 527 wyników (łapie „mąkę”), `pier` 705 (łapie „pieprz”).

**Status:** migracja wgrana, patrz wpis wyżej.

### Wyszukiwarka: Pagefind, dziś i `pg_trgm`

**Jak:** Pagefind 1.6 lokalnie, indeks z 925 przepisów (tytuł i składniki), `forceLanguage: pl`. Te same 90 zapytań w każdej opcji. `pg_trgm` to `word_similarity` z progiem 0,6 na tekście bez polskich znaków, zapytaniem tylko do odczytu.

| | Dziś | Pagefind | Pagefind po czyszczeniu indeksu | `pg_trgm` 0,6 |
|---|---|---|---|---|
| Zapytania bez wyniku | 29 | 3 | 1 | 6 |
| Wyniki przypadkowe | 20 z 2013 (1%) | 3031 z 11448 (26%) | 1955 z 10816 (18%) | 141 z 8051 (2%) |

Próg `pg_trgm` na 151 zapytaniach: 0,5 to 925 przypadkowych wyników i 1 puste zapytanie, 0,6 to 150 i 6, 0,7 to 42 i 18.

Pagefind: `żurek` 562 wyniki, prawie same przypadkowe; `kasza` 256, z czego 232 przypadkowe; „mak” łączy z „mąką”; `makron` 489. Pierwsze wyszukiwanie pobiera około 170 KB bez kompresji serwera, indeks ma 946 plików i 2,1 MB.

**Wniosek:** Pagefind odrzucony, bo polski stemming za mocno skraca słowa. Dalej poszło `pg_trgm`.

**Nie dowodzi:** zapytania wybrane ręcznie; miara szumu zaniża wynik także dla Pagefind.

### Wszystkie przepisy jako pliki (PR #723)

**Jak:** scalenie o 12:10, build `master` gotowy o 12:13. Losowa próbka 60 z 925 adresów z sitemapy, `pnpm smoke:prod`, przepis spoza pilotażu w przeglądarce.

**Wynik:** 60 z 60 odpowiedziało 200 bez Workera (brak nagłówka `x-opennext`). `pnpm smoke:prod` przeszedł. „Smażaniki z kiełbasą” wyświetlają się poprawnie, bez błędów w konsoli i bez poziomego przewijania.

**Nie dowodzi:** strona główna, kategorie, `/szukaj` i zapytania `.rsc` dalej idą przez Workera, więc tam 503 może wracać. Widok zalogowanego nie był sprawdzany. Uper SEO po wdrożeniu jeszcze nie powtórzony.

### Automatyczne odświeżanie plików

**Jak:** ręczne podbicie `content_version` z 0 na 1, bez zmiany treści przepisów, na 20 przepisach z pilotażu.

**Wynik:** podbicie 11:51:19, cron wywołał hook 11:55:39, nowe pliki na produkcji najpóźniej 11:57:54. `pnpm smoke:prod` przeszedł po tym buildzie.

**Nie dowodzi:** czasu builda dla wszystkich przepisów. Ten pierwszy build `master` trwał około 3 minut 40 sekund.

### Wyłącznik jednego adresu

**Jak:** tymczasowa reguła Single Redirect 302 na `/przepis/salatka-kongresowa`, przepis podawany z pliku.

| Adres | Wynik z regułą |
|---|---|
| zwykły, z `?x=1`, z `?_rsc=abc` | 302 na stronę główną |
| `http://` i `www.` | 302 na stronę główną |
| z `/` na końcu | 307 na adres bez ukośnika |
| inny przepis | 200 |

**Wynik:** reguła wygrywa z plikiem. Po jej usunięciu przepis wrócił z pełną treścią. Formularz Cloudflare domyślnie ustawia 301, trzeba wybrać 302. Instrukcja: [recipe-files.md](recipe-files.md).

### Uper SEO: analiza sitemapy przed plikami dla wszystkich

**Jak:** analizator sitemapy właściciela, 946 adresów, sam zwalnia przy obciążeniu. Wersja `10cf9b49`, 20 przepisów z plików.

**Wynik:** 6 błędów 503 na 444 sprawdzone adresy w chwili odczytu. W tym czasie przepis z pliku dał 200, a przepis z Workera i kategoria 1102. Końcowy wynik analizy nieznany.

Dane Cloudflare (wersja, godzina):

| Godzina | Wersja | Udane | Limit CPU | Rozłączenia |
|---|---|---|---|---|
| 08:00 | `10cf9b49` | 445 | 3 | 0 |
| 09:00 | `10cf9b49` (analiza) | 525 | 82 | 24 |
| 09:00 | `7467701b` (tuż po wdrożeniu) | 39 | 12 | 17 |
| 10:00 | `7467701b` (po ciszy) | 14 | 0 | 0 |

`pnpm smoke:prod`: 4 z 30 przepisów padło przed wdrożeniem, 12 z 30 tuż po nim, `✓` po 30 cichych minutach (10:14).

**Wniosek:** to najlepszy test z prawdziwego życia. Powtórzyć po każdej dużej zmianie.

### Eksport wszystkich przepisów do plików

**Jak:** eksport lokalny, potem build próbnej gałęzi w Cloudflare i próbka na jej podglądzie.

**Wynik:** 925 z 925 w 34 sekundy, 171 MB HTML, 1005 plików statycznych. Build w Cloudflare około 4 minut (szacunek z czasów wersji). 61 z 61 przepisów z próbki podanych bez Workera.

**Uwaga:** pierwszy build `master` z PR #722 padł po 15 minutach 38 sekundach na wysyłce do R2 (`zapiszprzepis-inc-cache`, timeout). Retry przeszedł w około 2 minuty. Przyczyna nieznana.

## 2026-11-05 i wcześniej

### Pilotaż: 20 przepisów jako pliki (PR #720)

**Jak:** 100 żądań w tempie około 3 na sekundę po 30 cichych minutach, wersja `10cf9b49`. Telefon: CPU 4x i wolne 4G, te same przepisy.

| | Pliki | Worker |
|---|---|---|
| 100 żądań | 100 z 100, mediana 0,09 s | 100 z 100, mediana 0,96 s |
| LCP | 1660 ms | 2156 ms |
| TBT | 191 ms | 243 ms |
| CLS | 0 | 0 |

**Nie dowodzi:** odporności na 503, bo w tym teście Worker też przeszedł wszystko. Później, w nocy, 150 przepisów na zmianę z plików i Workera przeszło 150 z 150 po obu stronach. Tempo 3 na sekundę było celem, realnie 1-2.

### Próba obciążeniowa przepisów na Workerze

**Jak:** 150 różnych przepisów po kolei, bez ponawiania i bez ciasteczek.

| Data | Wersja | Błędy na 150 |
|---|---|---|
| 2026-11-04 | przed #719 | 69 (12% w pierwszych 50, 84% w ostatnich 50) |
| 2026-11-05 | `9ee008cc` | 26 |
| 2026-11-05 | `e308ff40` (#719) | 62, potem 42, kilka minut po innych testach |

Mediana CPU udanego renderu: około 85 ms na `9ee008cc`, 45 ms na `e308ff40`, przy limicie 10 ms. Po serii 40 przepisów co 2 sekundy padło 16 z 40 na produkcji, a na adresie podglądu tej samej wersji 0 z 40. Po 30 cichych minutach produkcja przeszła 40 z 40.

**Nie dowodzi:** przyczyny utrzymywania się błędów po obciążeniu, wciąż nieznanej. Sam `pnpm smoke:prod` jest za krótki, żeby ocenić poprawkę: w jednej godzinie raz przeszedł, raz nie.
