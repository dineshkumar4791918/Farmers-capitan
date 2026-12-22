# Farmers Captain

[![CI](https://github.com/dineshkumar4791918/Farmers-capitan/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/dineshkumar4791918/Farmers-capitan/actions/workflows/ci.yml)

Offline-first web app for small livestock farms, built for the phone and laid
out for a laptop screen too (900 px and wider). Tracks every animal or batch
from arrival to sale: days on farm, feed given and its cost, weight gained,
milk and eggs, and profit before and after shared costs.

Docs: [Product plan](docs/PRODUCT_PLAN.md) · [Requirements](docs/REQUIREMENTS.md) · [Data model](docs/DATA_MODEL.md) · [Screens](docs/SCREENS.md)

## Phase 1

- Farm setup, English and Tamil, currency choice
- Pens, individually tagged animals (goat, sheep, cow, buffalo) and count-based batches (chicken, duck, quail)
- Feed items, purchases with weighted average cost, stock and days-left warning
- Feed logging per pen, animal or batch with "same as last time" and "save and next"
- Weight log, milk and egg log, exit and sale (live or meat, by weight and rate)
- Batch deaths, sales and additions; close and reopen
- Expenses tagged to the farm, a pen, an animal or a batch; farm-wide ones split by species-weighted head-days
- Per-animal and per-batch summary: days on farm, ADG, FCR, cost breakdown, profit
- Backup to a JSON file and restore; weekly reminder
- Installable (PWA) and fully offline; all data stays on the phone in IndexedDB

## Phase 2

- Health log (vaccine, deworming, treatment, check-up) for an animal, batch or whole pen, with repeat interval and next due date
- Dashboard reminders for overdue and upcoming health items; "Done" logs the repeat in one tap
- Breeding: mating record with sire and expected date from species gestation; expected births on the dashboard
- Birth record creates each newborn as an animal born on the farm, linked to the mother; offspring list and mother link
- Pen moves are dated, so feed and pen expenses are shared by who was actually in the pen each day

## Phase 3

- Reports: monthly cash-flow chart, profit ranking, feed used, milk and eggs, batch mortality, weight curves
- CSV export of animals, feed logs, output logs and money records
- Optional cloud sync with email sign-in: the owner and the farm's workers use the same farm from several phones, offline first, with changed records exchanged in the background and the later edit winning per record. A worker logs feed, weights, outputs, health and batch counts and never receives a price, cost or profit figure (enforced by the server, not only hidden). Setup in [docs/CLOUD.md](docs/CLOUD.md), design in [docs/SYNC_DESIGN.md](docs/SYNC_DESIGN.md)

## Products

- For a farm that makes things from what it produces (paneer from milk, oil from copra): products, batches, stock, sales, home use and spoilage
- The owner sees what a unit cost to make, from the farm's own feed and crop records, and whether making it beat selling the raw output; a cost that cannot be worked out says what is missing instead of showing a figure
- A worker records batches and sales and never sees a price

## Distribution

- First-run walkthrough: four screens (pens, animals vs batches, feed logging, backup) after the farm is created; **More → Show the guide again** replays it
- **Try with a demo farm** on the setup screen: six goats, a broiler batch, feed, a month of logs, milk and a health reminder, marked with a banner on Home and deletable in one tap
- **More → Send feedback**: a prefilled email or WhatsApp message with the app version and farm size
- **More → Privacy & data**: plain-language privacy note, "Delete all data on this phone" and, when signed in, "Delete my farm from the cloud"
- Play Store: the same build wrapped with Capacitor, see [docs/PLAY_STORE.md](docs/PLAY_STORE.md)

## Run locally

```
npm install
npm run dev        # http://localhost:5173
npm test           # calculation engine tests
npm run build      # typecheck + production build to dist/
npm run cap:sync   # build and copy into the Android project (docs/PLAY_STORE.md)
```

## Checks and releases

```
npm run typecheck      # tsc; a misspelt t('...') key fails here (src/i18n/i18next.d.ts)
npm run lint           # ESLint: TypeScript, React hooks, accessibility (eslint.config.js)
npm run format:check   # Prettier (.prettierrc); `npm run format` rewrites
npm run test:e2e       # Playwright browser tests against the built app (e2e/)
npm run release -- patch|minor|major   # bump, move CHANGELOG "Unreleased", commit, tag; prints the push command
```

The CI workflow (`.github/workflows/ci.yml`) runs typecheck, lint, format
check, unit tests, build and the browser tests on every push and pull request.
The browser tests run the phone layout at 360 × 740, and the wide layout at
1440 × 900 in the `desktop-chromium` project (`e2e/desktop.spec.ts`).
Dependabot opens grouped weekly updates. Response headers, including the
content security policy, live in `vercel.json`; the same policy is written into
the built `index.html` by `vite.config.ts`, because nothing sends headers inside
the Capacitor Android WebView.

Two scheduled workflows need repository secrets, and say so when they are
missing: `SUPABASE_DB_URL` and `BACKUP_PASSPHRASE` for the nightly encrypted
backup and its restore drill ([docs/CLOUD.md](docs/CLOUD.md)). The keep-alive
job also checks that the production URL is still serving the app.

## Scale

Screens read a 120-day window of the log tables; the herd, the feed purchases
and the expenses are small enough to load whole (`src/db/loaders.ts`). The four
screens that show a lifetime figure — the animals list, reports, and the animal
and batch pages — read the whole history themselves and say so while it loads,
because an animal's profit is every log it ever had and a windowed one would be
quietly wrong. The types enforce it: `computeFarm` takes a `FullSnapshot` and a
`WindowedSnapshot` is not assignable to one.

`src/db/scale.test.ts` holds the ceiling to a farm of 300 animals and three
years of daily logging, and fails the build if a screen starts reading the whole
history again.

## Licence

Proprietary, all rights reserved: see [LICENSE](LICENSE).

## Deploy

The repository is linked to the Vercel project `farmers-capitan`. Every push to
`main` deploys to production; every push to another branch gets a preview URL.
Framework preset Vite, build `npm run build`, output `dist`, no environment
variables required. Optional cloud sync needs the two variables described in
[docs/CLOUD.md](docs/CLOUD.md).

On a phone, open the deployed URL and use the browser menu **Add to Home screen**
to install.

Routing for the single-page app is handled by `vercel.json`.
