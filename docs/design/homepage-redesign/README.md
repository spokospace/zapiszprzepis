# Redesign strony głównej — brief i mockup

Kontekst dla sesji agentów pracujących nad redesignem strony głównej zapiszprzepis.pl.
Mockup koncepcyjny: [`mockup.html`](./mockup.html) — jeden plik, otwiera się lokalnie
w przeglądarce, działa na przykładowych danych (zdjęcia przeskalowane do 560 px,
żeby plik nie ważył 5 MB). Mockup jest kierunkiem wizualnym, nie kodem do przepisania 1:1.

## Punkt wyjścia

Serwis jest głównie dla starszych osób. Duży tekst, duże cele dotykowe i jawne
etykiety są ważniejsze niż minimalizm. Produkcyjnych wzorców UX nie „modernizować"
kosztem czytelności. Audyt produkcji (2026-12-12): strona czysta i czytelna, ale
sterylna — białe hero bez zdjęcia w pierwszym ekranie, pasek kategorii ucinał
„Napoje" do „Nap…" pod gradientem przycisku „Więcej", kolory akcji niespójne
(pomarańcz na głównej, granat na stronie przepisu), karty bez metadanych,
CTA i stopka wyglądające na niedokończone.

## Decyzje właściciela (wiążące)

- **Font bezszeryfowy.** Editorialowy serif (Fraunces) odrzucony — „nie wygląda
  za dobrze". Mockup używa Manrope 700/800 w nagłówkach i Intera w tekście;
  to propozycja, nie zatwierdzony wybór.
- **Logo bez zmian:** prawdziwa ikonka `public/logo-icon.svg` + dwuwyrazowy
  wordmark „Zapisz Przepis" („Zapisz" granatowe, „Przepis" pomarańczowe).
  Starego letteringu (`logo.svg`, `logo-lettering.svg`) nie przywracać.
- **Kategorie na stronie głównej z ikonkami** jak obecnie (Lucide, pomarańczowe),
  nie ze zdjęciami. Zdjęcia kategorii co najwyżej jako OG images podstron kategorii.
- **Zdjęcia bez border radius** — ostre narożniki, prostokątne karty z cienkim
  obramowaniem. Przyciski/wyszukiwarka/panele: umiarkowane promienie, profesjonalnie.
- **Płaskie tła.** Bez dekoracyjnych gradientów, blobów i poświat („ai slop").
  Hero: jednolite ciepłe tło `#FFF7ED`; CTA: jednolity granat `#172033`, bez radius.
- **Copy neutralne:** przepisy to też ciasta i desery — nie zawężać do
  gotowania/garnka/obiadu. „Przygotowuj", nie „gotuj" (poza produkcyjną etykietą
  „Zacznij gotować" na stronie przepisu). Fraza „zbieraj ulubione" brzmi źle
  (kalka z angielskiego) — nagłówek CTA: „Twoje przepisy z internetu, w jednym miejscu".
- **Tekst nie na zdjęciach.** Tytuł Przepisu dnia pod fotografią, na jednolitym
  panelu; na mniejszym ekranie karta Przepisu dnia full width, bez bocznych paddingów.
- **Stopka zwarta** na mobile i tablecie (tablet: logo+opis na całą szerokość,
  pod nim 3 kolumny linków w jednym rzędzie).

## Czego nie ruszać (produkcyjne wzorce, działają dobrze)

- **Wyszukiwarka hero** jak na produkcji (`home-search.tsx`, `popular-searches.tsx`):
  widoczna etykieta „Czego szukasz?", wysokie pigułkowe pole z tekstowym przyciskiem
  „Szukaj", duży przycisk „Powiedz, czego szukasz", „Nie wiesz, co wpisać? Kliknij:"
  z popularnymi frazami. Hierarchia: „Szukaj" najmocniejsze (pomarańcz), przycisk
  głosowy granatowy, popularne frazy jako spokojne tagi, nie buttony — chipy
  rozpraszały przy szukaniu głosowym.
- **Pasek kategorii w navbarze** na desktopie (szybka nawigacja, widoczna zamiast
  ukrytej w menu), ale przyciski „Więcej ›"/„‹ Wstecz" poza obszarem przewijania,
  bez gradientu nad tekstem — żadna nazwa nie może być ucięta.
- **Drawer menu** jak na produkcji (`app-menu.tsx`): przycisk ikona + podpis „Menu",
  panel pełnoekranowy na telefonie / 460 px od `sm`, płaskie wiersze min. 56 px,
  sekcja gościa, wszystkie 13 kategorii w siatce 2 kolumn.
- **Strona przepisu trzyma się produkcji** (nie przeprojektowywać): wiersz
  „← Kategoria · N z M" + breadcrumb, zdjęcie 4:3 ze znacznikiem źródła
  i miniaturkami obok tytułu/autora/opisu/metadanych („Łącznie", „Wychodzi"),
  przyciski „Zacznij gotować" + „Zapisz", ciche „Drukuj"/„Udostępnij", karta innych
  wersji, składniki w jasnym panelu z grupami i ilościami po prawej, przygotowanie
  z paskiem postępu i odhaczanymi numerami kroków, inne wersje dania z porównaniem
  składników, tagi, „Podobne". Przepis ma własną stronę z adresem, nigdy modal.

## Zakres redesignu strony głównej (z mockupu)

1. Ciepłe hero z Przepisem dnia w pierwszym ekranie + produkcyjna wyszukiwarka.
2. Pasek cech pod hero — pełnoszeroki, ale dyskretny i mały (sekcja głównie pod SEO).
3. Kafelki kategorii z ikonkami (9 dla gościa, jak obecnie).
4. Sekcja „Na dziś" (Śniadanie/Obiad/Deser) i „Ostatnio dodane" — karty przepisów
   z metadanymi (czas, porcje, zapisy), sercem i znacznikiem źródła.
5. „Jak zapisać przepis w trzech krokach" na jednolitym ciepłym tle.
6. CTA „Twoje przepisy z internetu, w jednym miejscu" — płaski granat, przykładowe
   karty w układzie wachlarza.
7. Rozbudowana, ale zwarta stopka (Kategorie / Pomoc / Konto + pasek prawny).
8. Poprawka copy na produkcji: usunąć „Zapisuj przepisy z linku i zbieraj ulubione".

## Kryteria akceptacji

- Brak regresji SEO i wydajności; wyszukiwarka głosowa i obecne trasy kategorii działają.
- Widok gościa i zalogowanego; responsywność 360/390/768/1024/1280/1920 px bez overflow.
- Czytelność dla seniorów zachowana: duży tekst, duże cele dotykowe, jawne etykiety.
- Mockup jako kierunek wizualny, nie do przepisania 1:1; przy wątpliwościach
  trzymać się produkcji.
