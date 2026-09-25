# Farmers Captain — redesign handoff

> **Status (2026-09-25): applied, gaps closed.** Every route below is built and on main; see
> `docs/PRODUCT_PLAN.md` item 20 for what was built, the second pass that closed the gaps, and
> the three things left as they are (the Log as a page, the verdict words, Contact owner) and
> why. The icons live in `public/icons`, the tokens in `src/styles.tokens.css`, the fonts in
> `public/fonts` (self-hosted: the content policy allows nothing from another origin). The
> Tamil strings the design added are in `src/i18n/ta.ts`, marked for a native review.

Board: open `Farmers Captain Index.dc.html` — index grid (flows × variants) + design system. One file per variant: EN Light, EN Dark, TA Light, TA Dark, Worker. Inside each, sections are flows in user order (First run → Home → Log → Animals → Batches → Crops → Health → Feed → More).
Ids are stable across files: `2b` = animal detail; suffixes `-d` dark, `-t` Tamil, `-td` Tamil dark, `-w` worker, `-tw` Tamil worker. `6a–6f` are empty / offline / revoked / no-result states.

## How to apply

1. Copy `public/icons/*.svg` into the repo. Species/crop icons are `<img src="/icons/{species}.svg">` 32×32 in a 44×44 `--tile` box.
2. Add `@import './styles.tokens.css';` at the top of `src/styles.css` and delete the old `:root` block (names are compatible). Add `data-theme` toggling in Settings.
3. Add the Google Fonts link (or self-host) in `index.html`.
4. Update component styles route by route per "Structural changes" below; the board ids in this doc map to routes.

## Tokens

`handoff/tokens.css` — replaces the `:root` block in `src/styles.css`. Existing variable names are kept (`--bg`, `--card`, `--ink`, `--muted`, `--line`, `--green`, `--green-soft`, `--red`, `--amber`, `--tab-h`, `--sp-*`) so nothing breaks; new ones are additive. Dark theme = `<html data-theme="dark">`.

Fonts: add to `index.html`
`<link href="https://fonts.googleapis.com/css2?family=Nunito:wght@500;600;700;800&family=Noto+Sans+Tamil:wght@500;600;700&display=swap" rel="stylesheet">`
(or self-host both for offline; ~120 KB woff2 total).

## Icons

`icons/*.svg` → copy to `public/icons/`. 32×32 flat, no metadata.
Species (`AnimalSpecies | BatchSpecies`): goat, sheep, cow, buffalo, other, tree, chicken, duck, quail.
Crops (`BUILTIN_CROP_TYPES` by lowercased name): coconut, banana, paddy, groundnut, maize, sugarcane, brinjal, tomato, mango, co4-grass, sorghum, azolla.
Source: Microsoft Fluent Emoji (flat) — MIT. sugarcane / sorghum / co4-grass / azolla are custom in the same style.
UI glyphs: Lucide (ISC) — house, paw-print, wheat, ellipsis, plus, check, chevron-*, eye, search, weight, syringe, milk, arrow-right-left, list, pencil, settings, cloud, chart-column, receipt, shield-check, download, upload, users, fence, message-circle, book-open, x, minus, camera, triangle-alert, refresh-cw, trash, lock.
Done-state icon: `filter: grayscale(1); opacity: .55`.

## Structural changes vs current app (by route)

- **TabBar** — 4 tabs + centre lime Log button (56px, raised). Farms that keep both animals and crops: Crops replaces Feed in the bar (as today), Feed under More.
- **/ Home** — dark-green header: greeting + farm name, sync pill, feed-round ring (pens fed / pens), two big actions. Body: Morning/Evening segment → TO DO list (swipe right = mark fed; tap = open log sheet prefilled) → DONE list (who/when) → Feed stock bars → Money tiles (owner) → Worth a look. Banners collapse to one line (unchanged behaviour). Worker: no money, "Note from <owner>" card, Synced/Waiting per row.
- **/log** — bottom sheet, 4 segments. Step 1 lists done pens ticked and highlights the next one. Step 2: target header, "Same as last time", session, item + quantity stepper, "Save & next". Duplicate-entry warning inline with Replace. Today tab shows sync marks.
- **/animals** — species icon avatar, verdict pill (Sell/Hold/Pregnant/Sold), meta "pen · days · weight", profit right (owner). Sort chips owner-only.
- **/animals/:id** — dark hero card, 4 tiles, target progress, sell-signal card, cost bar, 2×2 action grid, danger exit button, health plan, weight curve, timeline.
- **/batches/:id** — same shell; on-track verdict tiles vs growth curve, sample-vs-reference curve, cost-per-kilo card, 3×2 actions.
- **/crops, /crops/:id** — grouped list (groves / seasons / fodder); grove page with grades table and tagged palms ranked weakest-first.
- **/feed** — stock quantity leads, price · days left · daily use, cover bar (red < 3 d, amber < 7 d), Buy button, grown-vs-bought for fodder.
- **Forms** (`/animals/new` etc.) — species as icon picker, 2–3-way choices as segmented controls, two-column field rows, sticky Cancel/Save bar (unchanged).
- **More** — profile card + icon list. Reports: profit hero, paired-bar cash flow, ranking bars, CSV export grid. Cloud: status card with quota bar, members list, invite field, "what a worker sees".
- **First run** — language chooser (two large cards, each in its own script) → Welcome (dark, two buttons) → Setup (name, Animals/Crops/Both picker, language, currency) → 4-step walkthrough.

## Tamil rules

No letter-spacing on caps labels (Tamil has none). One type step smaller than English at the same slot, line-height 1.55+. Pills use the app's own short forms from `ta.ts`: காத்திருக்கிறது (pending), ஒத்திசைந்தது (synced), இல்லை (not yet). Sync pill shows time + ✓ only. Numerals stay Latin.

## Empty & error states (6a–6f)

- **6a Home, first day** — dark header says nothing to feed yet; three start cards (pen, animals/batch, feed item) + demo link. Replaces the current `home.noAnimals` line.
- **6b / 6c** — Animals and Feed empty cards: species trio / wheat tile, one sentence, primary + secondary action. Use `.empty` → this card pattern.
- **6d Offline (worker)** — amber banner above the header, sync pill "N waiting", every unsynced row carries the Waiting pill. Maps to `sync.offline` + `logs.pending`.
- **6e Access removed** — `sync.revokedTitle/Body` as a full-page card with Clear this phone / Contact owner.
- **6f Search, no match** — inline message + Show exited / Add <tag>.

## Worker rule set (from `-w` screens)

Server strips money; UI hides: profit/value columns, verdict pills (Sell/Hold), sort chips, cost cards, price fields on forms, "Went to · ₹" on outputs. Adds: owner note card (`--info-soft`) at top of every list page, "who logged" in place of the money column, Waiting/Synced pills on Today.

## Tamil vocabulary

Board uses the app's own `src/i18n/ta.ts` terms: கால்நடை (animal), கொட்டகை (pen), குறி எண் (tag), பசு (cow), பறவைகள் (birds), மருத்துவம் (health), முன்பு போலவே (same as last time), சேமி + அடுத்து (save & next), காத்திருக்கிறது / ஒத்திசைந்தது (pending / synced). ~30 new strings (owner note, offline banner, empty states, sell-signal copy) are marked for native review in the TA files.

## Not designed

None. Settings sub-editors are on the board as 7a (growth curve), 7b (health schedule), 7c (crop type) — full-page forms with the sticky Cancel/Save bar, same shell as the ration form (5f). Species pickers use `/icons/{species}.svg`; the Repeat control uses short labels (Once / 90 d / 180 d / Custom) to fit 360 px.
Growth-curve editor, health-schedule editor, crop-type editor (Settings sub-forms) — follow the ration form pattern (5f).
