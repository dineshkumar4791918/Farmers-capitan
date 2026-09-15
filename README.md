# Farmers Captain

Mobile-first, offline-first web app for small livestock farms. Tracks every
animal or batch from arrival to sale: days on farm, feed given and its cost,
weight gained, milk and eggs, and profit before and after shared costs.

Docs: [Requirements](docs/REQUIREMENTS.md) · [Data model](docs/DATA_MODEL.md) · [Screens](docs/SCREENS.md)

## Phase 1 (this version)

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

## Run locally

```
npm install
npm run dev        # http://localhost:5173
npm test           # calculation engine tests
npm run build      # typecheck + production build to dist/
```

## Deploy to Vercel

1. Sign in at vercel.com and choose **Add New → Project**.
2. Import the `Farmers-capitan` GitHub repository.
3. Framework preset **Vite**. Build command `npm run build`, output directory `dist`. No environment variables.
4. Deploy. Open the URL on a phone, then use the browser menu **Add to Home screen** to install.

Routing for the single-page app is handled by `vercel.json`.
