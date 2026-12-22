# Changelog

All notable changes to Farmers Captain. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versions follow
[Semantic Versioning](https://semver.org/). `npm run release -- patch|minor|major`
moves the Unreleased section under a new version and tags it.

## Unreleased

### Added

- **Products made on the farm.** Turn on "This farm makes products" in Setup or
  Settings, define a product (paneer from milk, oil from copra), record each batch
  and what was sold, used at home or spoiled. The owner sees what a unit cost to
  make, or what is missing to say it, and what a batch earned against selling the
  raw output; product sales and costs join the farm totals, the cash flow and the
  money CSV. Milk, eggs and manure can be logged "For products". A worker records
  quantities and never sees a price. Needs cloud migration `0019_products.sql`
  before this build is deployed.
- CSV exports put a single quote in front of a text cell that a spreadsheet would
  run as a formula.
- **The wide layout.** From 900 px the app is laid out for a laptop: a side
  navigation in place of the tab bar, Animals and Crops with the list beside
  the open page, Home in two columns, Feed as a grid, Reports with tables
  beside (or under) the chart, and, with a mouse, sheets as centred dialogs.
  Enter in an input saves the form, but never deletes, exits or sells an
  animal.
  Below 900 px the layout is the phone's as before.
- **The redesign.** Every screen in the shape of the mobile app design of
  2026-09-24 (`docs/REDESIGN.md`): a dark header on Home with the feed round
  as a ring and the pens still to feed under it; pictures of the species and
  crops on every row; a dark hero and an action grid on an animal, batch,
  season or grove page; a stepper on the feed quantity; species as pictures
  and two-way questions as segments on the forms; days of feed left as bars.
  Nunito and Noto Sans Tamil, self-hosted. Light and dark, under Settings →
  Appearance or following the phone.
- **A note for the workers.** An owner writes it under Settings; it shows at
  the top of Home and the list pages on every worker's phone.
- Swipe right on a pen in Home's round to log the same feed as last time in
  one gesture. Every two- or three-way question on a form is a segment, the
  crop on a planting form is a picture, the growth curve editor is a page,
  and unsynced rows on the lists say Waiting.
- **Crops.** A farm now says what it keeps — animals, crops, or both — and the
  app becomes that farm. A farm of crops has Crops where Animals was and Inputs
  where Feed was, no morning and evening pills, no pens, no growth curves and
  no market rates; a farm of animals sees none of this.
- Crops are yours to define: a name in both languages, a harvest unit from a
  picklist of eight or a word of your own, optional stages, and a calendar
  ("top dressing at day 25", "pick every 7 days") that puts the work on the
  morning screen. Twelve crops arrive with the farm, in Tamil — coconut
  (தென்னை), banana, paddy, groundnut, maize, sugarcane, brinjal, tomato,
  mango, CO-4 grass, sorghum and azolla — to rename, re-time or delete.
- A plot is a field or a grove with an area, kept on the same screen as the
  pens. A season of a crop on a plot records what it cost, what came off it,
  what one kilo (or bag, or bunch) cost to grow, and what the harvest still in
  store must fetch for the season to break even.
- Fertilizer, manure, pesticide, seed, fuel and water are bought, stocked and
  applied exactly as feed is, so stock, cost per unit and days of cover work on
  them unchanged. A cost spread over a plot is shared between the crops growing
  on it by the land each one takes.
- Harvest can be put in store rather than sold or given away on the day it is
  picked, which is what the break-even price is asked about.
- Workers log applications and harvests and never see a price, as with feed.
  Defining a crop is the owner's.
- **Coconut, mango and every other tree that bears for years.** A grove is a
  stand of trees on a plot: how many, when they were planted and when they
  started bearing. Its page shows nuts per tree a year against last year's,
  what came off it this year, what a nut cost to grow and what it has earned.
- Tag the trees you want to watch and the grove ranks them, weakest first,
  marking the bottom quarter to replace; the morning screen says so too. It is
  the goat sell signal with one word changed. Tagging is optional, and a grove
  counted as a whole is what most farms will keep.
- Cost per nut counts what the grove has drawn since you started recording it
  and not what the trees cost to plant, because they bear for decades. The
  planting cost is still in the profit.
- A crop can now be sold more than one way. Coconut ships as nuts, tender nuts
  (இளநீர்) and copra (கொப்பரை), at their own prices and in their own units;
  copra is weighed, so it is counted beside the nuts and never inside them. Add
  or change the ways any crop is sold in Settings.
- The Log screen offers a crop its inputs and an animal its feeds, never the
  other way round: urea is not on a goat's list, nor maize on a groundnut
  lot's or a grove's. On a farm that keeps both, the screen asks two
  questions, "Who is being fed?" over the animals and "Which plot or crop?"
  over the plots, seasons and groves, so a grove is never offered as something
  to feed. A crop's form has no morning, noon or evening, its picker is
  labelled Input, and a farm with no input yet is told to add one rather than
  a feed.
- A season counted in plants can now have plants set into the gaps: "Plants
  added" beside "Plants lost" on the crop's page, with what the seedlings cost,
  which joins the planting cost. The page reads "200 plants · 20 lost · 20
  added". Birds bought into a broiler lot take a cost the same way.
- **Grass you grow is no longer free.** A fodder crop (CO-4, sorghum, azolla)
  names the feed item its cuttings go into, and gets one named after itself
  the first time it is planted. Log a cutting as fed back and it is in that
  item's stock at what it cost to grow: the slips, the water and the labour
  over every kilo cut. From there it is feed like any sack from the shop, in
  the goat's feed cost, FCR, sell signal and timeline and in the feed usage
  report. A bill that arrives later reprices the grass already fed.
- The lot's page shows kilos cut, kilos fed and the cost per kilo as feed. The
  Feed screen shows grown beside bought for the item, each at its own price,
  which is the number that says whether to plant more.
- Workers cut grass and log the feed and never see a rupee; their phones hold
  no costs, so there is nothing to price.
- **Layers.** A batch can be kept for eggs. It shows its laying rate over four
  weeks, eggs per hen, feed per dozen and whether the eggs pay for the feed,
  in place of the growth curve and weight tiles a hen has no use for. Home
  names a flock whose eggs are worth less than its feed.
- **Dairy.** A cow or buffalo shows litres a day this week against the month,
  days in milk and litres this lactation from her last calving, feed per
  litre, whether the milk pays for the feed, and a lactation curve by week.
  Fourteen days without a milk log reads as dry, on her page and on Home.
- Reports rank goats by seller and by breed on profit per head, and pens by
  gain per ₹100 of feed over the last month. Home raises a feed bought 15%
  dearer this month than before, and deaths this month when they pile up.
- A feed log can be marked spoiled or thrown away: it leaves the stock and
  costs what it cost, and counts for nothing in an FCR. A feed log with a cost
  of 0 is priced from the purchases; a worker's log the owner corrects keeps
  its own date's price.
- A cutting of fodder put in store is hay or silage, stock of its feed item. A
  sale grade may say what one of it is worth in the crop's unit, and the grove
  page then adds the year with all grades in. A grove may carry an area and
  then shares its plot by land.
- The server refuses a log against something the farm no longer has, and the
  phone drops it rather than showing "?" for ever. A worker leaving a farm
  gives up the membership on the server; the only owner cannot leave. Large
  farms pull in pages. Changes refused during a push that died are still
  reverted after an app restart.
- Photos are in the backup file, and follow the farm through the cloud: one
  photo per animal, read by every member, written by owners. A pulled row no
  longer wipes the phone's photo.
- Cloud: migrations `0011_crops.sql` through `0017_photos.sql` add the
  `crop_types` table, the new columns, `leave_farm`, the paged `pull_changes`,
  the referential checks in `push_changes` and the `photos` bucket. Apply them
  before this version reaches a phone that syncs.

### Changed

- On a farm that keeps both animals and crops, the Animals and Crops tabs are
  one **Farm** tab with a switch, on every screen width, and Feed moves from
  More back to the tab bar.

## 0.2.0 - 2026-09-17

### Security

- Signing out of a cloud farm now takes the farm off the phone with it. Before,
  the rows and the local role stayed in IndexedDB and neither is tied to who is
  signed in, so the next account to sign in on a shared phone opened the
  previous farm with its prices, costs and market rates. The warning names how
  many changes have not reached the cloud yet, and "Sync and sign out" is there
  while any are waiting. A farm that was never linked exists nowhere else, so
  signing out leaves it alone.
- "Remove this farm from this phone", and a phone whose membership the owner
  withdrew now stops asking. It used to keep the herd and retry the server
  every five minutes for ever; a refusal now stops the triggers for good and
  the screen says the access is gone and offers to clear the phone.
- Quotas on the server (migration 0008): three farms per account, 250 000 rows
  per farm and fifty outstanding invites. Sign-in creates an account for any
  email that asks — which is what makes an invited worker's first sign-in work
  — so nothing else stopped one account from filling a free project. Only new
  rows meet the row ceiling; edits and deletes always apply, so a full farm can
  still be corrected and cleaned up.
- The nightly database backup is encrypted (AES-256, `BACKUP_PASSPHRASE`) and
  the job refuses to run without the secret rather than uploading every farm's
  records and every account's email address in the clear.
- "Delete all data on this phone" now clears the error buffer too. Every other
  key it removed is prefixed `fc:` and that one is `fc.errors`, so the redacted
  crash text was being left behind.
- A content security policy is written into the built `index.html`, so the
  Capacitor Android build is covered as well; `vercel.json` only sends headers
  to the web app.
- Eight functions added by migrations 0008 and 0009 were executable by a
  signed-out caller, because they leaned on the `alter default privileges` at
  the end of 0001 and default privileges only attach to objects created by the
  role that set them. `farm_row_count` had no check of its own, so a stranger
  who knew a farm's id could have learned how many rows it holds. Migration
  0010 says the grants out loud and gives that function a membership check as
  well, and a test now walks every function in the schema so `ping` stays the
  only thing a signed-out client can reach.

### Added

- Opt-in automatic crash reports (More → Privacy, off until switched on). The
  same redacted text the emailed report carries — the last error messages, the
  app version, the browser and the language, with no farm, animal, price or
  email address in it — goes up with the next sync, so a crash can be fixed
  without the farmer having to write about it. Kept 30 days, readable only by
  the farm's owner, deleted with the farm (migration 0009).
- A nightly restore drill: the backup just taken is decrypted, loaded into an
  empty Postgres and checked — the tables, the policies, every function by
  name, that no table lost row-level security, and that the restored database
  answers `pull_changes` for a real owner.
- The keep-alive job now also asks the production URL for the app shell, so a
  broken deployment is noticed by something other than a farmer opening a white
  screen.
- A three-year load test (300 animals, 24 112 log rows) that fails the build if
  a screen starts reading the whole history again.
- LICENSE: all rights reserved, stated rather than implied.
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

- Screens read a 120-day window of logs instead of every row of every table,
  and the whole farm is no longer recomputed on every route and every change.
  The herd, the purchases and the expenses are still loaded whole; the four log
  tables are windowed. The four screens that show a lifetime figure — the
  animals list, reports, and the animal and batch pages — read the whole
  history themselves and say they are working while it loads. Feed stock, which
  no window can answer, is streamed off the feed indexes instead. The types
  make computing a lifetime figure from a window a compile error.
- Home's money tile reads nothing until the figures are actually shown, and its
  "Worth a look" card waits for the phone to be idle, so the morning's first
  three answers draw without waiting on either.
- The Cloud screen shows how much of the row quota the farm is using, and warns
  from four fifths of it.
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
