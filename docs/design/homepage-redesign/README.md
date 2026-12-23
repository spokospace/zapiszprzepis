# Homepage redesign — brief and mockup

Context for agent sessions working on the zapiszprzepis.pl homepage redesign.
Concept mockup: [`mockup.html`](./mockup.html) — a single file, opens locally in a
browser, runs on sample data (images downscaled to 560 px so the file is not 5 MB).
The mockup is a visual direction, not code to copy 1:1.

## Starting point

The audience is mainly older users. Large text, large touch targets and explicit
labels matter more than minimalism. Do not "modernize" production UX patterns at
the cost of readability. Production audit (2026-12-12): the site is clean and
readable but sterile — a white hero with no photo in the first viewport, the
category bar truncated "Napoje" to "Nap…" under the "Więcej" button gradient,
action colors inconsistent (orange on the homepage, navy on the recipe page),
cards without metadata, CTA and footer looking unfinished.

## Owner decisions (binding)

- **Sans-serif font.** An editorial serif (Fraunces) was rejected — "doesn't look
  good". The mockup uses Manrope 700/800 for headings and Inter for text;
  that is a proposal, not an approved choice.
- **Logo unchanged:** the real `public/logo-icon.svg` icon + two-word
  "Zapisz Przepis" wordmark ("Zapisz" navy, "Przepis" orange).
  Do not restore the old lettering (`logo.svg`, `logo-lettering.svg`).
- **Homepage categories with icons** as today (Lucide, orange), not photos.
  Category photos at most as OG images for category pages.
- **Photos with no border radius** — sharp corners, rectangular cards with a thin
  border. Buttons/search/panels: moderate radii, professional.
- **Flat backgrounds.** No decorative gradients, blobs or glows ("ai slop").
  Hero: flat warm `#FFF7ED`; CTA: flat navy `#172033`, no radius.
- **Neutral copy:** recipes include cakes and desserts — do not narrow copy to
  cooking/pots/dinners. "Przygotowuj", not "gotuj" (except the production
  "Zacznij gotować" label on the recipe page). "Zbieraj ulubione" sounds wrong
  (an English calque) — CTA heading: "Twoje przepisy z internetu, w jednym miejscu".
- **No text over photos.** Recipe of the Day title below the photo, on a solid
  panel; on smaller screens the card is full width, no side padding.
- **Compact footer** on mobile and tablet (tablet: logo+description full width,
  then 3 link columns in one row).

## Do not change (production patterns that work)

- **Hero search** as in production (`home-search.tsx`, `popular-searches.tsx`):
  visible "Czego szukasz?" label, tall pill field with a text "Szukaj" button,
  large "Powiedz, czego szukasz" button, "Nie wiesz, co wpisać? Kliknij:" with
  popular phrases. Hierarchy: "Szukaj" strongest (orange), voice button navy,
  popular phrases as calm tags, not buttons — chips were distracting next to
  voice search.
- **Category bar in the navbar** on desktop (fast navigation, visible instead of
  hidden in a menu), but "Więcej ›"/"‹ Wstecz" buttons outside the scroll area,
  no gradient over text — no name may be truncated.
- **Menu drawer** as in production (`app-menu.tsx`): icon + "Menu" label button,
  full-screen panel on phones / 460 px from `sm`, flat rows min. 56 px,
  guest section, all 13 categories in a 2-column grid.
- **Recipe page stays close to production** (do not redesign it): the
  "← Category · N of M" row + breadcrumb, 4:3 photo with source badge and
  thumbnails next to title/author/description/metadata ("Łącznie", "Wychodzi"),
  "Zacznij gotować" + "Zapisz" buttons, quiet "Drukuj"/"Udostępnij", other-versions
  card, ingredients in a light panel with groups and amounts on the right,
  preparation with a progress bar and tickable step numbers, other versions of
  the dish with ingredient comparison, tags, "Podobne". A recipe is its own page
  with a URL, never a modal.

## Homepage redesign scope (from the mockup)

1. Warm hero with Recipe of the Day in the first viewport + production search.
2. Feature strip under the hero — full width but discreet and small (mainly for SEO).
3. Category tiles with icons (9 for guests, as today).
4. "Na dziś" (Śniadanie/Obiad/Deser) and "Ostatnio dodane" — recipe cards with
   metadata (time, servings, saves), heart and source badge.
5. "Jak zapisać przepis w trzech krokach" on a flat warm background.
6. CTA "Twoje przepisy z internetu, w jednym miejscu" — flat navy, sample cards
   in a fan layout.
7. Expanded but compact footer (Kategorie / Pomoc / Konto + legal bar).
8. Production copy fix: remove "Zapisuj przepisy z linku i zbieraj ulubione".

## Acceptance criteria

- No SEO or performance regressions; voice search and current category routes work.
- Guest and signed-in views; responsive at 360/390/768/1024/1280/1920 px, no overflow.
- Readability for older users preserved: large text, large touch targets, explicit labels.
- Mockup as visual direction, not 1:1; when in doubt, stay close to production.
