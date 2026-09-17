# Changelog

All notable changes to Farmers Captain. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versions follow
[Semantic Versioning](https://semver.org/). `npm run release -- patch|minor|major`
moves the Unreleased section under a new version and tags it.

## Unreleased

### Added

- Daily-use fixes: Today tab date row (Today, Yesterday, any date) with the same
  edit and delete; farm-level settings and pens are owner-only, a worker sees
  them read-only (plan item 7).
- Health schedules per species: vaccine, deworming and treatment rows with
  first-due and repeat intervals, built-in starting points per species,
  reminders from the day an animal or batch arrives, editable in Settings
  (item 8).
- Rations for soaked and sprouted feed: a recipe of dry ingredients, a wet
  yield and a trough unit; logged as trough units, costed and stocked as
  dry-equivalent kilos so FCR and the sell signal stay honest (item 9).
- Production readiness: error boundary with "Your data is safe", problem
  report by email with only the last errors and the app version, update
  prompt instead of silent reload, app version on More, keep-alive ping and
  nightly backup of the cloud database from GitHub Actions, iOS install hint,
  privacy page facts (item 10).
- Engineering baseline: continuous integration (typecheck, lint, format, unit
  tests, build, browser tests), ESLint and Prettier, typed translation keys,
  security headers on Vercel, release script with this changelog, Dependabot
  (item 11).
- First-run language chooser: on a phone that has never chosen one, two large
  taps, "English" and "தமிழ்", each in its own script, before the setup screen
  and the walkthrough. Never shown to a returning phone, a phone that already
  holds a farm, or a worker opening the cloud screen (items 5 and 12).

### Changed

- The demo farm is built in the chosen language: pen, feed, batch, breed and
  note text now reads in Tamil for a Tamil farmer, with the same ids, dates and
  numbers as before.
- The typed delete confirmation asks for a word in the language on screen
  (நீக்கு in Tamil, DELETE in English), trimmed and case-insensitive.
- Tamil reads "தீவன மாற்று விகிதம்" instead of "FCR" on the animal and batch
  pages; the abbreviation stays only in the growth-curve column header.

## 0.1.0 - 2026-09-16

### Added

- Batch on track: reference growth curve for broilers, weekly weight, FCR and
  mortality checks against it, plain verdicts on the batch page and Home
  (item 1).
- Cost per kilo produced and break-even price for broilers, with a sale
  calculator sheet and projection to a chosen sale day (item 2).
- Sell signal for meat goats: gain, feed cost per kilo gained and value on
  hand against a market rate, with a verdict per animal and a count on Home
  (item 3).
- Accounts, owner and worker roles, and record-level cloud sync on Supabase:
  offline first, changed rows exchanged in the background, later edit wins,
  workers never receive prices or profit (item 4).
- Distribution readiness: first-run walkthrough, demo farm, feedback by email
  or WhatsApp, privacy note and data deletion, Android wrapper with Capacitor
  (item 5).
- Logging that can be corrected and trusted: Today tab, edit and delete of any
  entry, duplicate warning, author per entry, per-entry sync state, hardened
  offline scheduler (item 6).
- Phase 1 to 3 foundation: farm setup in English and Tamil, pens, animals and
  batches, feed stock and logging, weights, milk and eggs, exits and sales,
  expenses with shared-cost split, health and breeding records, reports, CSV
  export, JSON backup and restore, installable offline PWA.
