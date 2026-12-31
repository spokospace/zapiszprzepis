# Przepisy jako pliki: odświeżanie i pilne zdjęcie strony

Strony `/przepis/{slug}` są plikami zapisanymi podczas builda. Cloudflare podaje je bez uruchamiania Workera, więc zmiany w bazie nie widać od razu.

## Jak zmiana trafia na stronę

1. Trigger w bazie podnosi `content_version`, gdy zmieni się przepis albo profil.
2. Cron Workera co 5 minut porównuje tę liczbę z `recipe-files-version.json` z ostatniego builda.
3. Gdy pliki są w tyle, cron woła deploy hook `RECIPE_FILES_DEPLOY_HOOK`: najwyżej raz na 10 minut i 12 razy na dobę (UTC).
4. Build trwa około 4-7 minut.

Zwykle zmiana lub usunięcie przepisu widać więc po około 10-15 minutach. Bez sekretu `RECIPE_FILES_DEPLOY_HOOK` pliki zostają stare aż do następnego builda `master`, dlatego `"all"` w `scripts/recipe-files.json` wymaga hooka.

Po 12 buildach w ciągu doby kolejna zmiana czeka do północy UTC albo do ręcznego Retry.

## Gdy baza nie odpowiada, build się nie udaje

Pliki przepisów powstają z bazy podczas builda. Jeśli lista przepisów się nie wczyta albo wyeksportuje się mniej niż 90% przepisów, `scripts/export-recipe-files.mjs` kończy się błędem i build pada. Workers Builds niczego wtedy nie wdraża, więc na produkcji zostaje ostatnia dobra wersja. Wcześniej skrypt wypisywał „skipped” i build przechodził bez plików; 2026-11-11 przy zablokowanym Supabase (402) dało to 404 na każdym przepisie, bo Worker też nie mógł ich wyrenderować.

- CI (`.github/workflows/ci.yml`) nie ma bazy, więc ustawia `RECIPE_FILES_EXPORT=skip`: build bez plików przepisów, tylko do pomiaru Workera. Nigdy nie ustawiaj tego w Workers Builds.
- Gdy produkcja już straciła pliki: Cloudflare → Workers & Pages → zapiszprzepis-app → Deployments → **Rollback** przy ostatniej dobrej wersji (token projektu nie ma do tego uprawnień). Wersja zawiera swoje pliki, więc przepisy wracają od razu.
- Przed scaleniem czegokolwiek do `master` sprawdź, czy Supabase odpowiada; każde scalenie to build produkcji.

## Automatyczna kontrola po wdrożeniu

Build z deploy hooka nikt nie ogląda, a GitHub Actions nie ma minut. Dlatego cron co 5 minut (`src/lib/post-deploy-check.ts`) sprawdza każdą nową wersję Workera raz: `/sitemap.xml` musi odpowiedzieć 200 i wymieniać przepisy, `/szukaj` i trzy najstarsze przepisy z mapy muszą odpowiedzieć 200, a każdy plik `/_next/static`, który wskazują, musi się załadować (nie 404 i nie HTML w miejscu CSS/JS). Nie sprawdza tras z Workera (`/`, `/login`): 503 tam to znany problem obciążenia, a kontrola nie ma go zaogniać.

- Wynik: wiersz w Observability (`post-deploy: version … ok` albo `… FAILED`) i rekord `deploy-check/last.json` w R2 (`zapiszprzepis-backups`).
- Nieudaną kontrolę powtarza następne uruchomienie crona, do 3 prób na wersję.
- `FAILED` = to samo co czerwony `pnpm smoke:prod`: Builds → Retry ostatniego builda `master`, potem `pnpm smoke:prod`.
- Kontrola nie zastępuje `pnpm smoke:prod` po zmianie sekretu: ten sam cron ją uruchomi, bo zmiana sekretu też tworzy wersję.

## Strona główna jako plik

`/` jest zapisywana jak przepisy, jako `public/index.html`. „Przepis dnia” jest w pliku zamrożony, więc `recipe-files-version.json` zapisuje też `day` (dzień warszawski zapisanej strony), a cron co 5 minut prosi o build po polskiej północy (w ramach tych samych limitów: raz na 10 minut, 12 na dobę). Gdy `/` nie wyeksportuje się, `day` to `null`, strona zostaje na Workerze i dziennego builda nie ma. 

## Kategorie jako pliki

Każda kategoria jest zapisywana jako `public/przepisy/{kategoria}.html` (#739). Strona zawiera wszystkie karty kategorii (największa, ciasta, ok. 250), a `?tag=` i `?strona=` filtruje przeglądarka, więc jeden plik odpowiada na każdy wariant adresu i Worker się nie uruchamia. Serwer i plik pokazują pierwszą stronę bez filtra; po wczytaniu JS lista przełącza się na adres. Bez JS link chipa otwiera listę bez filtra. Kategoria, która się nie wyeksportuje, zostaje na Workerze (log: `categories stay on the Worker`); nie wpływa to na próg 90% przepisów. Listę kategorii skrypt czyta z `RECIPE_CATEGORIES` w `src/lib/recipe-categories.ts`.

## Profile jako pliki

Profil `/u/{username}` każdej osoby, która ma publiczny przepis, jest zapisywany jako `public/u/{username}.html` (#783). Strona zawiera karty wszystkich przepisów tej osoby (największy profil: 828 przepisów, plik 560 KB, 75 KB gzip), a `?kategoria=` i `?strona=` filtruje przeglądarka, więc jeden plik odpowiada na każdy wariant adresu, Worker się nie uruchamia i profil działa, gdy baza nie odpowiada. Wcześniej strona czytała bazę przy każdym wejściu: od 2026-11-11, przy zablokowanym Supabase (402), każdy profil odpowiadał 500.

- Ramka „Tak widzą Twój profil inni” z linkiem do ustawień pojawia się w przeglądarce, po odczytaniu sesji (`ProfileOwnerBox`), więc plik jest taki sam dla wszystkich.
- Serwer i plik pokazują pierwsze 12 przepisów bez filtra; po wczytaniu JS lista przełącza się na adres. Bez JS link chipa otwiera listę bez filtra, a pozostałe przepisy są zwykłymi linkami w `<noscript>`.
- Zmiana nazwy albo obrazka w ustawieniach jest widoczna na profilu po następnym buildzie (zwykle 10-15 minut), jak podpis „Dodane przez” na przepisach.
- Listę profili skrypt bierze z tego samego odczytu co listę przepisów (`author_username`), więc przy krótkiej liście slugów w `scripts/recipe-files.json` profile zostają na Workerze. Profil, który się nie wyeksportuje, też (log: `profiles stay on the Worker`); nie wpływa to na próg 90% przepisów.
- Na Workerze zostają: profil bez publicznych przepisów (nie ma go w mapie, ma `noindex`), profil założony po ostatnim buildzie i nazwa bez profilu (404). Te adresy nadal odpowiadają 500, gdy baza nie odpowiada.
- Pliki dostają nagłówki bezpieczeństwa z `public/_headers` (`/u/*`), bo middleware Workera ich nie widzi.

## Linki w aplikacji: plik z danymi strony (`/_rsc/…`)

Kliknięcie linku w aplikacji nie pobiera całej strony: router Next.js prosi o dane strony (RSC) pod tym samym adresem, z nagłówkiem `RSC: 1`. Warstwa plików Cloudflare nie patrzy na nagłówki, więc odpowiadała plikiem HTML, a Next.js wczytywał wtedy stronę od nowa (dwa pobrania HTML i utrata stanu strony). Od #740 jest tak:

- Build zapisuje obok każdej zapisanej strony jej dane: `public/_rsc/przepis/{slug}.txt`, `public/_rsc/przepisy/{kategoria}.txt`, `public/_rsc/u/{username}.txt`, `public/_rsc/szukaj.txt` i `public/_rsc/index.txt` (strona główna). Skrypt pyta o nie zaraz po zapisaniu HTML tej samej strony, żądaniem z `RSC: 1` bez drzewa routera, więc odpowiedź zawiera całą stronę i pasuje niezależnie od tego, skąd przychodzi czytelnik.
- W przeglądarce `installRscFileFetch` (`src/lib/rsc-files.ts`, włączany w `src/app/layout.tsx`, tylko w buildzie produkcyjnym) opakowuje `fetch`: żądanie nawigacji (GET, `RSC: 1`, bez nagłówków prefetch) do zapisanej strony idzie najpierw po plik `/_rsc/….txt`. Next.js nie ma ustawienia na adres tych żądań, dlatego jest to opakowanie `fetch`, a nie konfiguracja.
- Plik jest zwykłym zasobem statycznym: Worker się nie uruchamia. Rozszerzenie `.txt` daje typ `text/plain`, który Cloudflare kompresuje.
- Brak pliku (przepis dodany po buildzie, slug scalony albo ukryty): `custom-worker.ts` odpowiada na adres `/_rsc/….txt` kodem 404 bez uruchamiania Next.js, a przeglądarka ponawia zwykłe żądanie pod adresem strony, jak przed #740. W konsoli przeglądarki zostaje wtedy jeden wpis 404.
- Dane, które nie zapisały się podczas builda (błąd, ucięta odpowiedź, inny identyfikator builda, przekierowanie do innej strony), nie mają pliku. Link pyta wtedy Workera (404 dla pliku, potem zwykłe żądanie), jak przy przepisie dodanym po buildzie. Build wypisuje `N RSC payloads saved for M pages`; gdy N jest poniżej 90% M, dopisuje na stderr `WARNING: only N RSC payloads…` i idzie dalej. Takie ostrzeżenie po aktualizacji Next.js znaczy, że sprawdzenie odpowiedzi (`isPayload` w skrypcie) przestało do niej pasować.
- Prefetch (linki widoczne na ekranie) nie korzysta z plików i działa jak wcześniej: strona z pliku odpowiada na niego HTML-em, który router odrzuca. Dotyczy to też `<Link prefetch>` przy „Poprzedni / Następny przepis”: pełny prefetch nie startuje, a kliknięcie czyta plik.
- Plik HTML i plik z danymi są wyrenderowane bez query, a jeden plik obsługuje każdy wariant adresu (`?tag=`, `?strona=`, `?kategoria=`). Lista kategorii i profilu czyta więc query z routera (`useLocationSearch`, `src/app/components/use-location-search.ts`), nie z `window.location`: link do tej samej strony z innym query (np. „Ciasta” w pasku kategorii na `/przepisy/ciasta?tag=…`) nie montuje komponentu od nowa i nie wywołuje `popstate`. Nowy komponent, który filtruje po query na zapisanej stronie, ma używać tego samego hooka. Pilnuje `e2e/saved-page-links.spec.ts` (`pnpm test:saved-pages`, na buildzie produkcyjnym).

**Ten sam build, zawsze.** Dane, HTML i `/_next/static` trafiają na produkcję w jednym wdrożeniu. Karta otwarta przed wdrożeniem dostaje dane z nowego builda; mają inny identyfikator builda (`"b"` w pierwszym wierszu) niż kod w karcie, więc Next.js wczytuje stronę w całości. Tak samo zachowuje się po każdym wdrożeniu przy stronach z Workera.

**Wyłączenie:** usuń `<RscFileFetch />` z `src/app/layout.tsx` (linki wracają do pełnego wczytania strony). Pliki `/_rsc/` mogą zostać, nic ich wtedy nie czyta.

Dla zalogowanych nic się nie zmienia: plik jest zbudowany bez sesji, a serce, przyciski właściciela, galeria i zdjęcia kroków dochodzą w przeglądarce, tak samo po kliknięciu linku jak po pełnym wczytaniu.

## Mapa strony jako plik

`/sitemap.xml` jest zapisywana podczas builda jako `public/sitemap.xml`: skrypt pobiera odpowiedź trasy `src/app/sitemap.ts` z właśnie zbudowanego serwera, po wszystkich przepisach. Mapa wymienia więc przepisy z chwili builda, razem z `lastmod`, i nie zależy od tego, czy baza odpowiada w chwili, gdy pyta robot. Odświeża się z plikami przepisów (ten sam cron i deploy hook).

- Przy `"all"` build pada, gdy mapa wymienia mniej niż 90% przepisów z bazy (`the sitemap lists only N of M recipes`). Zostaje wtedy ostatnia dobra wersja, ze swoją mapą.
- Sama trasa przy błędzie bazy odpowiada 200 z samymi stronami stałymi (strona główna, kategorie, strony prawne). Tak było na produkcji od 2026-11-11: Supabase odpowiadał 402, mapa miała 17 adresów i ani jednego przepisu, i nikt tego nie zauważył. Trasa odpowiada już tylko w `pnpm dev` i w buildzie bez plików.
- Kontrola po wdrożeniu (wyżej) i `pnpm smoke:prod` kończą się błędem, gdy mapa nie wymienia przepisów.
- Plik zostawiony w `public/` przez wcześniejszy lokalny build skrypt usuwa przed startem serwera. W `pnpm dev` taki plik daje 500 na `/sitemap.xml` (Next zgłasza konflikt pliku i trasy): usuń `public/sitemap.xml`.

Nadal czytają bazę przy każdym wejściu i nie działają, gdy baza nie odpowiada: `/llms.txt` (zostają same kategorie), wersje `.md` i profile bez pliku (wyżej).

## Pilne zdjęcie jednej strony

Dla sprawy prawnej albo danych, które nie mogą czekać na build. Sprawdzone 2026-11-06 na przepisie podawanym z pliku: reguła wygrywa z plikiem, działa w kilkadziesiąt sekund od zapisania i obejmuje też adresy z query string, HTTP i ukośnikiem na końcu (ten przez przekierowanie). Po jej usunięciu przepis wraca od razu.

1. Cloudflare → strefa `zapiszprzepis.pl` → Rules → Redirect Rules → Create rule (Single Redirect; plan Free ma 10 reguł).
2. Warunek: `URI Path` równa się `/przepis/{slug}`.
3. Akcja: Static, adres `https://zapiszprzepis.pl/`, kod 302 (domyślne 301 przeglądarki zapamiętują na stałe), bez zachowania query string. Wdróż.
4. Sprawdź:
   ```bash
   curl -sI https://zapiszprzepis.pl/przepis/{slug}
   ```
   Ma odpowiedzieć 302 z `Location: https://zapiszprzepis.pl/`.
5. Usuń albo ukryj przepis w bazie. Build usunie plik.
6. Gdy build się skończy, usuń regułę i sprawdź, czy adres odpowiada 404.

Reguła nie sięga do pamięci telefonu: kto otworzył przepis wcześniej, może mieć kopię w service workerze i zobaczy ją offline. Nie usuwa też zdjęć z magazynu.

Reguła nie usuwa też karty przepisu z listy kategorii: plik `public/przepisy/{kategoria}.html` ma tytuł, zdjęcie, źródło i autora każdego przepisu kategorii, aż build z kroku 5 go podmieni. Sprawdzenie z kroku 4 dotyczy tylko adresu przepisu, nie karty. Reguła na adres kategorii ukryłaby całą kategorię, więc nie jest celowanym rozwiązaniem; kartę usuwa dopiero build. To samo dotyczy profilu osoby, która dodała przepis (`public/u/{username}.html`).

Plik zniknie też bez reguły, po buildzie. Reguła skraca czas z kilkunastu minut do chwili jej zapisania.

## HTTP na HTTPS dla adresów z plików (do ustawienia w strefie)

**Zrobione 2026-11-06 22:02 UTC** (włączone w panelu za zgodą właściciela, sprawdzone `curl -I`: 301 na `https://`). Przed zmianą `http://zapiszprzepis.pl/przepis/zapiekanka` odpowiadał 200 bez przekierowania, bo `custom-worker.ts` (który robił to przekierowanie) nie działa na adresach podawanych z plików. Kroki poniżej to opis i sposób sprawdzenia lub cofnięcia.

1. Cloudflare → strefa `zapiszprzepis.pl` → SSL/TLS → Edge Certificates → **Always Use HTTPS** → włącz.
2. Sprawdź:
   ```bash
   curl -sI http://zapiszprzepis.pl/przepis/zapiekanka
   curl -sI http://www.zapiszprzepis.pl/
   ```
   Oba mają odpowiedzieć `301` z `Location: https://…`.
3. Sprawdź, że nic nie zapętla się z regułą kill switch (302 na `/` powyżej) i że `pnpm smoke:prod` przechodzi.

Opcjonalnie dodaj **Automatic HTTPS Rewrites** (SSL/TLS → Edge Certificates), jeśli gdzieś zostały adresy `http://` w treści. Cofnięcie: wyłącz przełącznik.

## Powrót do Workera

`[]` w `scripts/recipe-files.json` i build `master`: wszystkie przepisy znów idą przez Workera.
