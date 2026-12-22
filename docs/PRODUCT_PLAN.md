# Product plan

Last agreed: 2026-09-16. Nothing gets built unless it is on this list with a
reason next to it. The list is revisited only when real use changes our mind.

## Who it is for

- **Today**: the owner's own farm, about 100 head, mostly meat goats and
  broiler chickens (Cobb 500). Owner and one worker enter data.
- **Soon**: distributed free to other small farmers the owner does not know.
  They must be able to install, set up and use it without help.
- Cows, buffalo, sheep, ducks, quail and layers stay supported but are not the
  design centre.

## The decisions the app must help make

A notebook can record what happened. The app exists to answer these three
questions, in the units the farmer hears at the market.

| #   | Question                                                                    | Who asks                       | Unit                                |
| --- | --------------------------------------------------------------------------- | ------------------------------ | ----------------------------------- |
| D1  | Is this broiler batch on track for its age?                                 | Broiler farmer, weekly         | kg per bird at day N, deaths %, FCR |
| D2  | What did this batch cost per kilo produced, so what is my break-even price? | Broiler farmer, before selling | ₹ per kg live weight                |
| D3  | Should I sell this goat now?                                                | Meat goat farmer, monthly      | ₹ per kg live weight                |

Deferred questions (not built until D1–D3 are in real use): which goats to cull
or not buy again; which ration gives the best gain per rupee; where the money
went this month.

## Ranked backlog

Build strictly from the top. One item per branch. Each item ships only when
its "done" line is true.

### 1. D1 – Batch on track (broilers) — built, on main

Reason: the weekly question every broiler farmer asks; uses data already logged.

- Reference growth curve for Cobb 500 (as-hatched, approximate, from the
  published performance guide), editable in Settings and per batch:

  | Day | Weight kg | Cum. FCR | Cum. mortality % |
  | --- | --------- | -------- | ---------------- |
  | 7   | 0.19      | 0.90     | 1.0              |
  | 14  | 0.49      | 1.10     | 1.5              |
  | 21  | 0.95      | 1.25     | 2.0              |
  | 28  | 1.52      | 1.40     | 2.5              |
  | 35  | 2.16      | 1.52     | 3.0              |
  | 42  | 2.85      | 1.65     | 3.5              |

  Intermediate days are interpolated. A "generic" curve is offered for other
  breeds and the farmer can type in their own.

- Batch age = days since entry date plus an optional "age at arrival" (day-old
  chicks arrive at day 0 or 1).
- Batch page shows three verdicts against the curve for today: weight
  (last sample vs expected, as a percentage), mortality (actual vs expected),
  FCR (cumulative vs expected). Each is green (within 5 %), amber (5–15 %
  behind) or red (worse than 15 % behind), with the numbers beside it.
- Weight curve chart shows the reference line beside the batch's samples.
- Home shows one line per active batch: "Lot 3 · day 24 · weight 8 % behind".
- Done when: a batch with weights logged at three ages shows correct verdicts
  against the table above (unit test on the interpolation and the verdict
  thresholds), and the batch page and Home render them on a 360 px screen.

### 2. D2 – Cost per kilo produced and break-even price (broilers) — built, on main

Reason: the number the farmer needs before negotiating a sale; no new data.

- Batch page shows: total cost to date (before and after shared costs), live
  kilos on hand (count × last sample weight), **cost per live kilo**, and the
  same figure projected to a chosen sale day using the reference curve.
- A "sale calculator" sheet: enter buyer's rate per kg live weight; it shows
  expected revenue, profit, and margin for selling today and on the projected
  day.
- Batch sale event pre-fills total weight from count × sample weight.
- Done when: unit tests cover cost per kilo and the projection, and the sheet
  shows profit for a sample batch correctly.

### 3. D3 – Sell signal for meat goats — built, on main

Reason: the monthly question for goat farmers; turns weights and feed logs into
an action.

- Farm setting: current market rate per kg live weight for goats (entered by
  the farmer, with the date it was entered; stale after 30 days → shown grey).
- Per animal: gain over the last 30 days, feed cost over the same 30 days,
  **feed cost per kg gained** for the period, value of that gain at market rate,
  and a plain verdict: "Keeping it is paying" (gain value > feed cost by 20 %),
  "Break-even", or "Costing more than it gains". Also an estimate of value on
  hand: last weight × rate.
- Animals list can sort by verdict and by value on hand.
- Home: count of goats in "costing more than it gains" with a link.
- Done when: unit tests cover the 30-day window and the verdict thresholds,
  including animals with fewer than two weighings (no verdict, with a prompt
  to weigh), and the list sort works.

### 4. Accounts, worker roles, record-level sync — built, on main; live round trip pending Supabase setup

Reason: required for owner + worker on two phones, and for distribution.
Replaces the one-document-per-farm cloud backup.

- Supabase Postgres with one table per local table, every row carrying
  `farm_id`, `updated_at`, `deleted_at`; row-level security by farm membership.
- Farm membership table with roles **owner** and **worker**.
- Worker can add and edit: feed logs, weight logs, output logs, health logs,
  batch count events, pen moves. Worker cannot see: purchase prices, sale
  prices, expenses, cost or profit figures, reports. UI hides money entirely
  for workers.
- Sync: push local changes since last sync, pull remote changes since last
  sync, last-writer-wins per row by `updated_at`, soft deletes. Works offline
  and syncs when back online; conflicts are rare because rows are logs, not
  documents.
- Owner invites a worker by email; worker signs in with a one-time code.
- Migration: an existing single-phone farm is uploaded as the first sync.
- Done when: two browser contexts (owner and worker) log feed on the same farm
  offline, reconnect, and both see both entries; the worker's context never
  receives a price field (asserted at the API level, not just hidden in the
  UI).

### 5. Distribution readiness — built, on main; first-use observation pending

Reason: strangers must succeed without the owner's help.

- First-run walkthrough: four screens explaining pens, animals vs batches,
  feed logging, and backup.
- "Try with a demo farm" on the setup screen, which seeds sample goats, a
  broiler batch, feed and a month of logs, clearly marked and deletable.
- Feedback button on More that opens a prefilled email or WhatsApp message.
- Play Store wrapper with Capacitor, same code.
- Privacy note and data deletion path (delete farm from cloud and phone).
- Done when: a person who has never seen the app sets up a farm and logs a
  feed session without asking a question, observed once.

### 6. Logging that can be corrected and trusted, offline first — built, on main; live offline pass passed 2026-09-16

Reason: the live two-phone test on 2026-09-16 showed the flow works but has no
way to fix a wrong entry, no duplicate warning, no author, and no per-entry
sync state. Offline first with automatic sync when online is a product rule,
not an option, so this item also hardens the scheduler.

- **Today tab** on the Log screen: every entry logged today across all log
  types (feed, weight, milk and eggs, deaths and batch events, health, pen
  moves), newest first, with target, quantity, session, who logged it, and a
  pending / synced / failed mark per entry.
- **Edit and delete** any log entry from Today and from every timeline row.
  Owners may edit anything; workers only entries they created (the server
  already enforces this; the UI must not offer more). Delete is a soft delete
  and syncs like any other change.
- **Duplicate check on save**: same target, same session, same day shows the
  existing entry and offers Replace or Add anyway.
- **Double-tap guard**: every save button disables while the write runs; a
  second tap within a second is ignored. Applies to all log sheets.
- **Author on every timeline row** when the farm is linked to the cloud
  (email or "you"; workers see "owner" / their own name only).
- **Auto-sync hardening**: sync also when the app returns to the foreground
  (visibilitychange), immediately on the `online` event (already), and with
  retry and exponential backoff after a failure (30 s, 1 min, 2 min, capped at
  5 min) instead of waiting for the next timer. A visible count of entries
  waiting to sync on Home and on the Log screen when offline or failing. The
  app never blocks any action on connectivity.
- Done when: a worker logs the wrong quantity, sees it under Today, corrects
  it, and the owner's device shows the corrected value with the worker's name
  after a sync (fake-server test plus a live check); a double tap on save
  creates one row (test); a repeat log for the same animal and session shows
  the duplicate prompt (render check); with the network cut, a log saves, shows
  as waiting, and syncs by itself when the network returns without any tap
  (engine test with a fake offline flag plus a render check).

### 7. Daily-use fixes — built, on main

Reason: rough edges found in the first live day; each is small and hit daily.

- **Today tab date row**: chips Today / Yesterday and a date input; the list
  shows that day's entries across all log types with the same edit and delete.
  The tab label shows the count for the selected day.
- **Worker guard on farm-level settings**: pens (add, rename, delete) and the
  farm name, currency and species weights are owner-only; a worker sees pens
  read-only and only the language setting. These rows are not in the worker's
  writable set, so edits on a worker's phone never synced and only confused.
- **Sender domain guidance** in docs/CLOUD.md: authenticate a sending domain in
  Brevo (DKIM, DMARC) so sign-in codes stop landing in spam.
- Done when: yesterday's entries are visible and editable from Today (render
  check); a worker's phone offers no pen or farm-name editing (render check);
  the day-filter helper has unit tests including a back-dated entry.

### 8. Health schedules per species — built, on main; cloud column applied

Reason: reminders today start only after a first manual entry; a farmer wants
a new goat's vaccinations and deworming planned from the day it arrives.

- Farm-level schedule per species: rows of { type vaccine/deworm/treatment,
  name, first due (days after birth, or after entry when birth date is
  unknown), repeat every N days (optional) }. Built-in starting points, marked
  "edit to match your vet's advice": goat and sheep — PPR at 120 days then
  yearly, enterotoxaemia at 90 days then every 180, deworming at 30 days then
  every 90; cow and buffalo — FMD at 120 then every 180, deworming every 90;
  broiler batch (days of age) — ND Lasota day 7, IBD day 14, ND booster
  day 21; layers same plus repeats. Editable and resettable in Settings.
- Reminders: for each active animal or batch and each schedule row, next due
  = last matching health log (same type and name) + repeat, else first due
  from birth or entry date. Merged into the existing due list on Home and the
  health item flow; "Done" prefills the entry as now.
- Animal and batch pages get a "Health plan" list of upcoming scheduled items
  with dates, tappable to log.
- Done when: unit tests show a goat born 100 days ago with no logs has PPR due
  in 20 days, logging PPR moves it to 365 days later, a batch at day 7 shows
  ND Lasota, a schedule row edited in Settings changes the dates; Home
  renders schedule items and marking one done clears it (render check).

### 9. Rations for soaked and sprouted feed — built, on main; cloud columns applied

Reason: the owner's farm feeds soaked and sprouted grain; logging wet weight
overstates feed cost and FCR, which feeds the goat sell signal (item 3).

- A ration is a feed item of kind "ration": a recipe of dry ingredients
  (existing feed items, kg per batch), a measured wet yield per batch (kg),
  and a trough unit (kg, bucket or mug) with its wet weight.
- Logging a ration: the farmer logs trough units as today. The app converts
  to dry-equivalent kg = units × unit wet kg ÷ yield × batch dry kg, prices it
  from the ingredients' current cost per kg in recipe proportion, and deducts
  each ingredient's dry stock. FCR and feed usage reports use dry-equivalent
  kg; the sell signal's feed cost is correct without any change of habit.
- Workers log rations like any feed; cost stays owner-side as now.
- Sync: new feed item columns (kind, recipe, yield_wet_kg, unit_wet_kg) as an
  idempotent migration file plus schema.sql, contract.ts, mapping and the
  PGlite tests.
- Not in scope: preparation batches and spoilage (a ration is assumed used
  within its batch). Recorded for later.
- Done when: unit tests show 10 kg corn + 5 kg millet dry with 27 kg wet
  yield: feeding 3 kg wet equals 1.667 kg dry, costs the proportional
  ingredient cost, and corn stock drops by 1.111 kg; FCR uses dry kg; a render
  check creates a ration and logs it in buckets with the right cost line.

### 10. Production readiness — built, on main; both GitHub jobs verified green 2026-09-16

Reason: strangers will install this and trust it with a season of data. Nothing
here adds a feature; each line removes a way to lose data, lose trust, or lose a
user. Decisions taken 2026-09-16: Supabase stays on the free tier for now;
error reports are sent only when the user chooses to send one.

- **Error boundary.** A rendering crash on one screen shows "Something went
  wrong. Your data is safe." with Go Home and Report a problem, instead of a
  blank app. Errors, unhandled rejections and boundary catches go to a ring
  buffer (last 20, in local storage) holding message, stack, screen, app
  version and device; never a farm, animal, price or email.
- **Report a problem.** On the More screen and in the boundary: shows what will
  be sent, then opens the phone's email app to the feedback address with the
  buffer in the body. Nothing is sent without the tap.
- **Update prompt.** The service worker stops reloading on its own; a "New
  version ready · Update" line appears and the reload happens on tap, or on
  the next cold start. An entry being typed is never lost to an update.
- **App version** shown on More and included in reports and backups.
- **Keep the free project awake.** A GitHub Actions job pings the Supabase
  REST endpoint daily with the publishable key, so the project never reaches
  Supabase's seven-day inactivity pause. Documented in docs/CLOUD.md with what
  to do if it pauses anyway.
- **Nightly backup of the cloud database.** A GitHub Actions job runs `pg_dump`
  against the project every night and keeps the dump as a repository artifact
  for 30 days. Needs one repository secret (the database connection string)
  that the owner adds; the job fails loudly if it is missing. Restore steps in
  docs/CLOUD.md.
- **iOS install hint.** On Safari, the install card explains Add to Home Screen
  and that data is kept only for an installed app.
- **Privacy page facts.** Where data lives (Supabase, Mumbai region), what a
  worker can and cannot see, what a problem report contains, how to delete
  everything (already possible), and the feedback address.
- Not in scope: automatic crash upload, paid tier, analytics, custom domain,
  Play Store build (decided against).
- Done when: a thrown render error on the animal page shows the boundary and
  Go Home works with data intact; the problem report opens an email whose body
  contains the error and version and no farm data (test asserts the redaction);
  a new deployment shows the update line and does not reload a half-filled
  feed form; the two GitHub Actions jobs run green once (ping) and produce a
  dump artifact (backup) on the owner's repository; the Privacy page states
  the facts above; Tamil strings present.

### 11. Engineering baseline — built, on main

Reason: strangers will run this and other people will change it. Nothing here
adds a feature; each line makes the next change safer, or closes a way for bad
data to enter. Decided 2026-09-16: all three tiers, built together.

Tier 1, tooling:

- **Continuous integration.** A GitHub Actions workflow runs typecheck, lint,
  unit tests, build and the browser tests on every push and pull request.
  `main` should be protected so it merges only when that passes (owner sets
  the branch rule; the workflow is the check it requires).
- **Browser tests in the repository.** The Playwright test runner under
  `e2e/`, covering farm setup, feed log and the Today tab, health schedules,
  rations, worker guards, the crash boundary and the problem report, run
  against the built app at 360 px.
- **Lint and format.** ESLint (TypeScript, React hooks, accessibility rules)
  and Prettier, applied to the whole tree once, then enforced in CI.
- **Typed translation keys**, so a misspelt key fails the typecheck.
- **Security headers** on Vercel: a content security policy that allows only
  the app's own origin and the Supabase project, no framing, no sniffing.
- **Releases.** A version bump script that tags a release and writes
  CHANGELOG.md; the app, backups and problem reports already show the version.
- **Dependabot** for weekly dependency and Actions updates.

Tier 2, structure:

- **One write path per table.** Every database write from a screen goes
  through a function in `src/db/` (animals, batches, pens, farm, feed items,
  purchases, expenses, as logs already do), with single-flight saves and the
  duplicate checks living there. No `db.<table>.add/put/update/delete` in
  `src/pages` or `src/components`.
- **Validation at the boundaries.** A backup file and every pulled cloud row
  are checked against a schema before they touch the local database; a bad
  file is refused with a readable reason, a bad row is skipped and reported.
- **Migrations as the single source of truth** for the cloud schema:
  `supabase/migrations/0001_initial.sql` onward, `schema.sql` generated from
  them, the PGlite tests applying migrations in order.

Tier 3, scale:

- **Per-table live queries** so a write re-reads only its own table, not all
  fourteen; the snapshot and summary stay the same shape.
- **Lazy-loaded More screens** (reports, settings, backup, privacy, expenses,
  pens) as the Cloud screen already is.
- **Component tests** with React Testing Library for the sheets and forms,
  in the same vitest run.

- Done when: CI is green on `main` with all five jobs; `npm run lint` and
  `npm run format:check` pass on the whole tree; the e2e suite passes locally
  and in CI; a misspelt `t()` key fails `tsc`; response headers on
  production include the policy; `grep` finds no direct table writes outside
  `src/db`; a backup file with a wrong shape is refused with a message and a
  pulled row with a wrong shape is skipped and counted; migrations alone
  bring up the PGlite test database; a feed-log save re-reads one table
  (measured); unit test count and speed numbers do not regress.

### 12. UI to production grade — built, on main

Reason: a screen tour at 360 px on the demo farm showed labels wrapping to two
and three lines, big forms in bottom sheets fighting the phone keyboard, lists
so tall that two and a half rows fill a screen, and raw browser controls for
dates and photos. Decided 2026-09-16: full-screen pages for the big forms,
Home reordered so today's work comes first, entry weight optional on every
animal.

- **Foundations.** One type scale (13 / 15 / 17 / 22 px) and one spacing scale.
  Every button label, tile title and row title is one line, truncating with an
  ellipsis rather than wrapping; a test fails the build if any of them wraps at
  360 px in English or Tamil. Page headers carry a title and icon actions, never
  two text buttons beside the title.
- **Forms.** A form with more than four fields is a full-screen page with a
  sticky Save bar: add or edit an animal (already a page), a batch, a ration, a
  feed item with its first purchase, an expense, a health schedule row. Quick
  logs of four fields or fewer stay as bottom sheets and become keyboard-safe:
  the sheet sizes to the visible viewport, the focused field scrolls into view,
  and the action row stays reachable above the keyboard.
- **Controls.** Dates shown and entered as day/month/year, a photo button that
  says "Add photo" and shows a thumbnail, numeric keypads for numbers, money and
  quantity fields that start empty rather than at 0.
- **Density.** An animal or batch row is two lines: tag with verdict, then
  species, pen, days and weight, with the money figure right-aligned. Home is
  ordered today's work first (today's feed, what is due, quick log buttons),
  then the numbers, then banners, which collapse once dismissed.
- **Entry weight.** Add animal gains "Weight at entry (kg)", optional for every
  animal and labelled "Birth weight" when it was born on the farm. Filling it
  writes the first weight log dated the entry date, so daily gain, feed cost per
  kilo and the goat sell signal work from the first day. An optional target
  weight per animal shows as progress towards sale on the animal page.
- Done when: a screenshot tour of every screen at 360 and 390 px, in English
  and Tamil, shows no wrapped button or title and no element behind the tab bar;
  the wrap test passes; a form opened with the keyboard up keeps its fields and
  Save visible; adding an animal with an entry weight shows daily gain from the
  next weight log; the 22 browser tests and the unit suite stay green.

### 13. The morning screen and the welcome — built, on main

Reason: Home was ordered by today's work in item 12, but it still shows four
competing decision cards, an unbounded health-due list and money the owner may
not want on screen in front of people. The first screen a stranger sees is a
form asking for a farm name, not a welcome. Decided 2026-09-17 with the owner:
money hides and unhides with the choice remembered, and the app is going to a
few other farmers, so the first screen is written for one of them.

**Home is the morning screen.** It answers, in order, the four things a goat and
broiler farmer does between waking and finishing the first round:

1. **Feed.** Today's two sessions with their logged state and the log buttons,
   as now. This stays first and stays the biggest target.
2. **Anything wrong or due today.** Health due collapses to the two most urgent
   plus a count that opens the full list, rather than filling the screen with
   every overdue item. Deaths logged yesterday on an open batch surface here.
3. **Enough feed to get through.** `feedStocks` already computes days left per
   item and nothing shows it on Home; an item under about five days appears as
   a warning line with an Add button. Running out is what ruins a morning and
   it is currently buried on the Feed tab.
4. **Anything to decide.** The four cards (on track, the costing goat, best
   performer, needs attention) become one "Worth a look" card listing only what
   changed or crossed a line, each row tapping through to where it is decided.

**Money on Home hides and unhides.** One control on Home, remembered in local
storage per phone, default hidden. When hidden, every figure on Home reads as a
dash; the tiles keep their shape so the layout does not jump. It only affects
Home, not the animal page or Reports, and it is separate from the worker rule,
which is enforced on the server and is not a preference.

**The welcome.** The first screen becomes a welcome written for a farmer handed
the link: the name, one line on what the app does, the language choice (built
separately), then two buttons — start my farm, or try the demo. The farm name
and currency move to a second step, so the first screen asks for nothing.

**The Tamil gaps left in data, not in the interface.** The first-run language
choice, the Tamil demo farm, the Tamil confirmation word and FCR landed on
2026-09-17; the screen tour then found four places where English leaks into an
otherwise Tamil screen, all because the string is seeded data or a chart label
rather than an interface string:

- The built-in health schedule names (Deworming, Enterotoxaemia, PPR, FMD) are
  hard-coded in `src/calc/healthSchedule.ts` and stored on the farm row, so
  Home's due list reads Latin names beside translated types. Translate at
  display time for the built-in rows, leaving a farmer's own names as typed.
- The built-in growth curve names (Cobb 500, Generic broiler) stay English on
  the batch page, its chart legend and Settings. Cobb 500 is a breed and stays;
  "Generic broiler" is ours and should read Tamil.
- The Reports cash-flow chart's month axis is English in a Tamil interface.
- `kg` stays Latin on animal rows and tiles while the Feed screen says கிலோ.
  Pick one and use it everywhere.
- Minor, not Tamil: the offline-ready toast covers the Start button on setup.

- Done when: on a 360x640 phone Home's first three answers are above the fold
  with the demo farm loaded; health due never exceeds two rows plus a count; a
  feed item under five days left shows on Home; the money toggle survives a
  reload and hides every figure on Home; the welcome screen asks for nothing;
  the browser and wrap suites stay green in both languages.

### 14. Four faults found on a real iPhone — built, on main

Reason: the owner opened the app on an iPhone on 2026-09-17 and found four
things no simulation had caught. Two share one cause. Recorded with the
screenshots they came from.

1. **A bottom sheet opens with its body out of view.** Tapping "Update rate"
   shows the sheet's title and nothing else until it is scrolled, and the page
   behind is visible below it rather than a dimmed backdrop. The same for every
   remaining sheet. The keyboard-safe sizing added in item 12 uses the
   VisualViewport API; on a real iPhone the box it computes is wrong, so the
   sheet is neither full height nor anchored to the visible bottom.
2. **The page scrolls sideways once the keyboard opens**, leaving the title
   indented and the money column cut off at the right edge.
3. **An exited animal still counts in its pen.** `countOn` returns 0 only for
   dates strictly after `lastDayOnFarm`, so an animal sold today still counts
   today. Needs confirming against what the owner saw before deciding whether
   that rule or the write path is at fault.
4. **Tapping Search zooms the whole app in.** Same cause as 2: iOS Safari zooms
   to any focused control whose font is under 16 px, and the search box is
   styled as a chip at 15 px. Form fields were pinned to 17 px in item 12 for
   exactly this reason, but only `.field` controls were covered.

- Done when: every sheet opens with its first field and its Save visible on an
  iPhone with the keyboard up; no control anywhere in the app is under 16 px and
  a test proves it; no page scrolls sideways with the keyboard open; an animal
  exited today no longer counts in its pen, with a unit test; and the browser
  and wrap suites stay green in both languages.

### 15. Crops: types, plots, and a season on a plot — built, on main; cloud migration applied

Reason: the owner grows coconut (தென்னை), fodder and other crops beside the
goats and broilers, and none of it is in the ledger. The app's one idea — a
thing arrives, costs money every day, produces something, leaves, and you want
to know what it earned — is not about animals. A season of groundnut on a plot
is a batch; the cost-per-kilo maths of item 2 already answers what a paddy
farmer asks. Decided 2026-09-18: crops are user-defined, the farm chooses
whether it keeps them at all, and everything is loggable but nothing is
required.

Custom crops, fixed shapes. The user defines the crop: its name in both
languages, its harvest unit, its schedules. What the user picks rather than
invents is the **shape**, because the shape decides the arithmetic — exactly as
today a farmer cannot invent a species, but goat, sheep and cow are one shape
and chicken, duck and quail are another.

| Shape    | Behaves like              | For                          | Answers                                                    |
| -------- | ------------------------- | ---------------------------- | ---------------------------------------------------------- |
| Season   | a broiler batch           | paddy, groundnut, vegetables | cost per kg produced, break-even price, profit this season |
| Standing | a dairy cow               | coconut, mango, areca        | yield per tree per year, cost per nut, which trees earn    |
| Fodder   | a cow whose milk you keep | CO-4, sorghum, azolla        | cost per kg cut, carried into the animals' feed cost       |

This item is the type system, plots, and the Season shape. Standing crops are
item 16, fodder and the loop item 17: one branch each, per the working
agreement.

- **What the farm keeps.** Setup and Settings ask: animals, crops, or both. A
  goat farm never sees a Plots tab or a harvest button; a crop farm never sees
  pens or feed sessions. The demo farm, the walkthrough and Home follow the
  choice. Stored on the farm row (`keeps: 'animals' | 'crops' | 'both'`), so it
  syncs and a worker's phone shows the same tabs as the owner's.
- **Crop type** (new table `crop_types`, user-defined like a feed item): name
  and Tamil name, shape, harvest unit, optional named stages (sown,
  transplanted, flowering, harvest), and schedule rows with the same first-due
  and repeat-interval engine as item 8's health schedules ("manure every 90
  days", "harvest every 50"). Built-in starting points ship the way the
  health schedules do — editable, deletable, in Tamil:

  | Crop       | Tamil        | Shape    | Unit    |
  | ---------- | ------------ | -------- | ------- |
  | Coconut    | தென்னை       | Standing | nuts    |
  | Banana     | வாழை         | Season   | bunches |
  | Paddy      | நெல்         | Season   | bags    |
  | Groundnut  | நிலக்கடலை    | Season   | kg      |
  | Maize      | மக்காச்சோளம் | Season   | kg      |
  | Sugarcane  | கரும்பு      | Season   | tonnes  |
  | Brinjal    | கத்தரிக்காய் | Season   | kg      |
  | Tomato     | தக்காளி      | Season   | kg      |
  | Mango      | மா           | Standing | kg      |
  | CO-4 grass | CO-4 புல்    | Fodder   | kg      |
  | Sorghum    | சோளம்        | Fodder   | kg      |
  | Azolla     | அசோலா        | Fodder   | kg      |

  Units are a picklist (kg, nos, bags, bundles, bunches, litres, tonnes,
  quintal) plus a free name; one harvest unit per crop type in this item.

- **Plot** is a pen with an area (acres or cents). Same table, a `kind`
  column, same cost-sharing by whoever is on it. A grove, a field and a shed
  are the one thing: a place with costs.
- **Crop lot** (Season shape) is a batch with `kind: 'crop'`, a crop type, a
  planted date, a plant count or area, optional stage dates, and a status.
  Batch events carry over unchanged: `died` is plants lost, `added` is a
  second planting, `sold` is a sale of harvest. `closeBatch` ends the season.
- **Inputs** are feed items with a `category`: feed, fertilizer, manure,
  pesticide, seed, fuel, water. Purchases, weighted-average cost, stock and
  days-left already work; an application is a feed log against a plot or a
  lot, with "same as last time" and "save and next" as today. Rations become
  mixes with no change of maths.
- **Harvest** is an output log with the crop type's unit, against a lot. Milk
  and eggs already are this; the unit becomes a column rather than a kind.
- **Sale** is what it is: quantity × price to a buyer, money, worker-blind.
- **Home** gains the same answers it gives for animals: inputs and harvests due
  today per plot, a lot whose cost per kg has crossed its break-even, and the
  work of the day in one list. No new screen: the Today tab lists harvests and
  applications beside feed and weights.
- **Workers** log applications and harvests; the server strips price and
  purchase cost as it does for feed; `crop_types` and the new columns join the
  worker-writable and money lists in contract.ts and functions.sql, proved in
  PGlite.
- **Sync**: one idempotent migration (crop_types, `farms.keeps`, `pens.kind`,
  `pens.area`, `batches.kind`, `batches.crop_type_id`, stage dates,
  `feed_items.category`, `output_logs.unit`), schema.sql, contract.ts, mapping,
  the fake server and the PGlite tests, as item 4 laid down.
- Not in scope: unit conversions (nuts to copra kg, bags to kg); intercropping;
  per-plant tracking of a Season crop; reports beyond the cash-flow and profit
  ranking, which generalise as they are.
- Done when: a farm set to "crops" shows no pen, feed session or animal
  control anywhere and a farm set to "animals" shows nothing of this item; a
  farmer adds a crop type with a Tamil name and a unit and it appears on the
  planting form; a groundnut lot on a 2-acre plot with seed, two fertilizer
  applications, ploughing labour and 800 kg harvested sold at ₹60 shows the
  right cost per kg, break-even price and profit, with a unit test on the
  numbers and a browser test on the screens in both languages; a worker's pull
  carries the harvest and never the price; the load-test farm gains three
  seasons and `scale.test.ts` still holds the window.

**Built.** All of the above, with three decisions worth writing down because
they are not what the sketch said.

1. **A disposition gained `stored`.** Break-even needs somewhere for harvest to
   sit between the field and the buyer. With only sold, home and fed back, a
   farmer filling sacks in September had to claim on the day they picked it
   that it was already sold or given away, and "what must the rest fetch" had
   no rest to ask about. Milk and eggs keep their three; the harvest sheet
   offers In store, Sold and Used at home, and In store is the default.
2. **A farm-wide expense still goes to the animals, and to the crops only when
   there are no animals.** Splitting wages between a goat and a groundnut plot
   means treating head-days and acres as one unit, which is a guess dressed up
   as a figure. Within a plot the split is by area planted, not plant count: a
   groundnut lot of twenty thousand plants and a brinjal lot of two hundred on
   one field are not in a hundred to one relationship. A mixed farm that wants
   the groundnut to carry part of the wages charges that expense to the plot or
   to the crop, which the expense form already offered.
3. **Feed gives up its tab on a farm that keeps both.** Five slots is five
   slots, and Home, Animals, Crops, Log and More is the honest set. The daily
   work is on Log either way; the Feed screen is stock-keeping, so it sits with
   the rest of it under More. A farm of only crops keeps five tabs with Crops
   where Animals was and Inputs where Feed was.

Also built beyond the sketch: the guide has a crops track (plots, a season,
logging inputs) so a crop farm is not taught to put goats in pens, and the
load-test farm gained two plots, three crop types and three seasons.

### 16. Standing crops: coconut — built, on main; cloud migration applied

Reason: தென்னை is the owner's main crop, and a palm is not a batch. It is
planted once, bears for forty years, is harvested in rounds every 45–60 days,
costs climbing labour per tree per round, and is eventually felled. That is a
dairy cow: an asset with recurring input and recurring output, and the
question a coconut farmer asks — which palms are poor bearers and should be
replaced — is the goat question "which doe is not earning her feed" (item 3).

- **The choice the app already offers.** Tag palms individually when you want
  to watch them (an animal with `kind: 'tree'`: planted date, variety,
  bearing-from date), or count the grove as a whole (a batch with
  `kind: 'grove'`). Both in one grove, as goats and a broiler lot share a pen
  today. Per-tree is opt-in; logging 200 palms one by one is real work and the
  grove total is what most farmers keep.
- **Harvest rounds.** A harvest is an output log in nuts against the grove or
  the palm; the crop type's schedule puts the next round on Home. Yield per
  palm per year is the grove's nuts over the trailing twelve months divided by
  bearing palms, the way ADG is computed over the weight log.
- **Costs per palm-year.** Manure, fertilizer, irrigation and climbing labour
  are applications and expenses against the grove, split by palm-days exactly
  as pen costs split by head-days. Cost per nut follows. A felled palm is an
  exit; a new planting is an entry.
- **Worth a look**: the grove's yield per palm against its own trailing year
  and, when palms are tagged, the palms in the bottom quarter — the coconut
  version of the sell signal, with "replace" rather than "sell" as the verdict.
- **Sale types.** Nuts, tender nuts (இளநீர்) and copra (கொப்பரை) sell at
  different prices; a sale carries which. Conversion between them stays out
  of scope; a copra sale is recorded in kg with its own price.
- Not in scope: intercropping under the palms (banana, fodder, cocoa sharing
  the grove's water and labour) — the pen-sharing split fits it and it is the
  first thing after this item; disease and pest records beyond a health log
  against the grove (rhinoceros beetle, red palm weevil are treatments like
  any other).
- Done when: a grove of 60 palms with three harvest rounds, a manure
  application, six months of irrigation cost and two climbing bills shows
  nuts per palm per year, cost per nut and profit, with unit tests; tagging
  four palms and logging their rounds separately ranks them and puts the
  weakest on Home; a browser test plants, harvests and sells in Tamil; the
  standing shape reuses the animal and batch tables with no new target type
  in the calc engine.

**Built.** All of it, and the last clause turned out to be the easy one: the
standing shape needed no new target type and, for cost sharing, no new code at
all. A season shares a plot by area because its plant count is arbitrary; a
grove and a tagged palm fall through to the head count, which is palms, which
is what a farmer means when two groves stand on one plot and the water bill
arrives. Migration 0012 is five columns.

Three decisions worth recording.

1. **Cost per nut leaves out what the palms cost to plant.** A stand that bears
   for forty years must not load its establishment onto this year's nuts, so
   the per-unit figure counts only what the grove has drawn since the farm
   started recording it. The planting price stays in profit, where it belongs,
   and is its own bar in the cost breakdown.
2. **A grove is a planting cohort.** Its palms went in together and bear
   together, so one bearing date answers for all of them and a stand planted
   later is its own grove — which is how a farmer already speaks of "the new
   block". That avoided a "how many of the sixty are bearing" column that
   nobody could keep accurate.
3. **A standing crop's calendar is a cycle, not a countdown.** A grove bearing
   since 2024 and entered into the app today has picked hundreds of rounds
   nobody recorded; reporting the first round as 1,400 days late would be
   arithmetic rather than information, so an unlogged row on a standing crop
   reads as due now and follows its repeat from the first round logged.

Sale grades are general rather than coconut-specific: a crop type carries the
ways it is sold, each with its own unit, and the harvest sheet asks which and
relabels its quantity field. That is also how a farm that seeded its crops
before this item gives its coconut the three grades it should have.

### 17. Fodder and the loop — built, on main; cloud migration applied

Reason: the owner grows feed for the goats, and today that grass is free and
the plot's costs vanish into farm expenses. Neither a crop app nor a livestock
app can say whether growing your own beats buying, because neither holds both
halves of the ledger. This one does.

- A Fodder lot is a Season or Standing crop whose harvest is not sold but
  **fed**: a harvest of CO-4 in kg creates a feed purchase of the matching
  feed item at the lot's running cost per kg (inputs and expenses to date ÷ kg
  cut to date). From then on it is ordinary feed: it goes into stock, gets
  logged to a pen, and lands in every goat's feed cost, FCR and sell signal at
  what it actually cost to grow.
- The Feed screen shows grown and bought side by side per item, with cost per
  kg for each, which is the number that decides whether to plant more.
- Cut-and-carry perennials (CO-4 is cut every 45 days for years) are Standing
  with a harvest schedule; annual sorghum is a Season.
- Not in scope: fodder sold off the farm (it is a Season crop sold as any
  other); silage and hay as separate stock states.
- Done when: 2 acres of CO-4 with seed, water and labour and 40 cuttings over a
  year prices the grass per kg; a goat fed that grass shows the cost in its
  feed cost and its FCR moves accordingly, with a unit test that the price
  flows through end to end; the Feed screen shows grown against bought for the
  item; a worker logging a cutting on their phone never sees the cost.

**Built.** All of it. A fodder crop type names the feed item its cuttings go
into (`crop_types.feed_item_id`, migration 0013, one column); planting one
makes that item if the crop has none, named after the crop. A cutting logged
"Fed back" on the lot becomes, on the owner's phone, a purchase of that item
dated the day it was cut and priced at the lot's cost per kilo; from there it
is ordinary feed, in stock, in the goat's feed cost, FCR, sell signal, timeline
and the feed usage report. The Feed screen shows grown beside bought, each at
its own price. The plan's numbers hold in a unit test (2 acres, ₹18,000, 40
cuttings, ₹3 a kg, a goat at ₹180 and an FCR of 10) and in a browser test that
also runs the same farm as a worker and finds no rupee anywhere.

Four decisions worth recording.

1. **The purchase is derived, never stored.** The obvious build writes a
   `feed_purchases` row when the cutting is logged. That row would need the
   lot's cost, which the phone logging the cutting may not hold (a worker's
   never does), and it would freeze the price on the day: a water bill that
   arrives next month would leave last month's grass underpriced. So the
   purchases are worked out on the owner's phone from the lot's ledger every
   time the farm is priced, and `computeFarm` runs twice on a farm that grows
   fodder: once to cost the lots, once more with the cuttings added as
   purchases. A fodder lot eats fertiliser, not grass, so its own cost is the
   same in both passes and the second one is exact. A farm that grows no
   fodder pays for one pass, as before.
2. **A feed log of grown grass carries no `costAtLog`.** Every other feed log
   is priced on the phone that writes it, and that price is authoritative. A
   log of the farm's own grass is left unpriced on purpose, so the summary
   prices it from the lot, which is what lets the water bill reprice it.
3. **The price is the lot's lifetime cost over every cutting, fed or sold.**
   The slips, the water and the labour grew all the grass; a cutting sold to a
   neighbour drew on them as much as one fed to the goats. Planting cost is
   included, because a fodder lot is a season and its planting is the season's
   (the standing-crop rule of item 16 is for a stand that bears for decades).
   Only the cuttings fed back become stock.
4. **A fodder crop is plantable as a season or as a stand.** CO-4 is cut for
   years and sits better on the grove form with a bearing date; sorghum is a
   season. Both are a batch on a plot, both feed back the same way, and the
   farmer picks the form that matches the crop rather than the app deciding.

### 18. Replanting a season — built, on the feature branch

Reason (owner, 2026-09-19): a plot of two hundred brinjal loses plants, and the
gaps are set again with the same crop. The data model already said a count
event of type `added` is a second planting, and the batch page for broilers
has had "Add birds" since item 4, but the season page offered only "Plants
lost", so a replanting had nowhere to go.

- "Plants added" beside "Plants lost" on a season counted in plants, opening
  the same sheet the broiler page uses, with what the seedlings cost. That
  cost is purchase price, like the first planting's, so cost per unit,
  break-even and profit carry it; the cash-flow report books it in its month.
  A worker logs the count and never the price, as with a sale.
- The page reads the count: "200 plants · 20 lost · 20 added". A lot counted
  by area still tracks no plants, on purpose.
- Not changed: a grove. A felled palm is a `died` event and its replacement is
  its own grove on the same plot, because a young palm must not be counted
  among the bearers (item 16, decision 2); a tagged tree replaces one by one.
  A different variety of the same crop is the same lot; a different crop is a
  new lot on the plot.
- Done when: a lot of 200 at ₹1,000 that loses 20 and replants 20 at ₹300
  shows 200 plants and ₹1,300 of planting cost, in a unit test and in a
  browser test; no new table or column.

### Hardening pass (2026-09-16) — merged to main

Three reviews ran against items 1–9 after the backlog emptied. What they fixed:

- Health due: a pen-level treatment from before an animal arrived no longer
  counts as that animal's; a goat sold today or a batch closed today no longer
  shows in Health due.
- Sync: phone clock skew is measured against the server on every pull and
  corrected on push (before, a phone running behind had every edit refused and
  reverted); a soft delete is final, so an edit from a phone that had not yet
  seen the delete cannot resurrect the row (migration `0004_delete_wins.sql`,
  applied live); pushes go in chunks of 500 rows and resume after a failed
  chunk; "Delete all data on this phone" also clears the sync state, so the
  next farm on that phone is not pushed into the old cloud farm; a backup
  restored on a phone linked as worker keeps its prices.
- Speed on a farm of 80 goats, 3 broiler lots and 6 months of logs, low-end
  phone profile: cold open 757 → 464 ms, save-to-Today 412 → 159 ms, animals
  list 149 → 53 ms. Vendor code is now in separate files, so an app update
  downloads about 73 kB gzipped instead of 197 kB.
- Test count 199 → 252.

### 19. The Deferred list, built — on the feature branch

Reason: the owner asked for every deferred item (2026-09-24). The list below
was written as things not to forget; it is now what was built, item by item,
with the decision each one took. Migrations 0014–0017. Nothing on the list was
dropped except what was decided against for now (platform, at the end) and the
one performance watch item, which is not a feature.

**Livestock shapes** (`src/calc/layers.ts`, `src/calc/dairy.ts`):

- **Layers.** A batch can be kept for eggs (`kind: 'layer'`, asked on the batch
  form beside meat). It is read the way a dairy cow is and a broiler lot is
  not: laying rate over four weeks of hen-days, eggs per hen since arrival,
  feed per dozen, and whether the eggs pay for the feed by the sell signal's
  rule (paying above 1.2×, break-even between, costing below). Home-used eggs
  are priced at what the sold ones fetched. The batch page shows these in place
  of the growth curve, weight, FCR and cost-per-kilo blocks, and a laying flock
  defaults to no curve. Home names a flock whose eggs are worth less than its
  feed. No new column: the egg log was requirements item 11.
- **Dairy.** A cow or a buffalo, or any animal that has had milk logged, gets a
  milk block on her page: litres a day over the last week against the last
  four; days in milk and litres this lactation, from the last calving the app
  recorded (a delivered breeding), else from the first milking; feed per litre
  over the window and over her life; the same verdict; dry after fourteen days
  without a milk log after milking, because dried off and not written down are
  both worth a look; a lactation curve by week. Home names a cow costing more
  than her milk and one gone dry unremarked.

**Decisions on top of the ledger** (`src/calc/decisions.ts`), none with a new
row:

- **Cull or buy again.** Reports: goats by seller and by breed, best earners
  first, average profit per head with sold and standing alike, gain and FCR
  beside. A card waits for a second group, because one group is a list, not a
  comparison.
- **Ration comparison.** Reports: gain per ₹100 of feed by pen over the last 30
  days, off the sell signal's own gain and feed, with what each pen was fed
  most of.
- **Monthly money alerts.** Home, Worth a look: a feed bought 15 % dearer this
  month than over the three months before; deaths this month when they
  outnumber last month's or reach three, with the purchase value they took.

**Rations:**

- **Cost rules, settled.** A log stamped with a cost of 0 is priced from the
  purchases like an unpriced one, so buying the grain next week prices last
  week's feed. A worker's unpriced log the owner corrects stays unpriced, so it
  keeps being priced as of its own date, not at today's average. Editing a
  recipe still moves past logs' dry kg and stock and not their cost, because
  the cost they carry is what was paid.
- **Spoilage.** A feed log can be marked spoiled or thrown away
  (`feed_logs.wasted`, migration 0014). It draws the stock and lands its cost
  on the pen's occupants as the feed would have, and counts for nothing in the
  kilos an animal is judged on. Preparation batches were not built as rows:
  what mattered was that a batch gone off had nowhere to go, and now it has.

**Crops:**

- **Unit conversions between grades.** A grade in another unit may carry what
  one of it is worth in the crop's unit (a kilo of copra from about five nuts).
  With every grade convertible the grove page adds the year in nuts, all grades
  in; the yield and the cost per nut stay nuts alone; without a factor nothing
  is guessed.
- **Intercropping.** A grove may carry an area. With one it shares its plot by
  land, as a season does, so a banana or fodder planting under the palms and
  the grove above it split the water by the land each takes rather than by
  plants against palms. Without one it shares by palms, as before.
- **Silage and hay.** A cutting off a fodder lot put in store is stock of the
  crop's feed item from the day it was cut, priced like one fed back; the
  harvest sheet on a fodder lot says "In store (hay, silage)". Fodder sold off
  the farm needed nothing: it was a season sold as any other and priced the
  same way already. Per-plant tracking of a season stays out: tagging brinjal
  plants is not a thing a farmer does.

**Sync and server:**

- **Referential checks** (migration 0016). A new log row whose target, feed
  item, batch or pen is missing or deleted in the farm is refused with
  'missing reference: <table>/<id>', and the phone that sent it drops it:
  soft-deleted locally, no longer pending, counted among the refused changes
  on the Cloud screen. Edits are not checked, so a correction always lands.
- **Carried rejections survive a restart** (`syncState.carried`).
- **A worker leaves for real** (`leave_farm`, migration 0015): the membership
  goes with the phone's copy. The **last-owner rule** lives there: the only
  owner of a farm may not leave it; they delete the farm instead. An owner
  signing out of a phone keeps the farm.
- **A pull comes in pages** (migration 0015): `pull_changes` takes a page size
  and a per-table cursor and says where each table cut short continues; the
  phone asks page by page, only for the tables that continue.
- **Photos** (migration 0017): a backup file carries each photo as text beside
  the row; in the cloud a photo is one object per animal in a Storage bucket,
  read by any member and written by owners, and the row carries only when the
  photo last changed. The engine sends an owner's pending photo after the
  rows, fetches what it is owed and clears a copy the owner removed; a failure
  there never fails the run. A pulled row no longer wipes the phone's photo,
  which it did before on a linked farm.

**Tamil.** The three gaps the list named (built-in schedule names, built-in
curve names, the chart's month labels) were already translated in the code
when the list was consolidated; the status was stale. Closed by reading.

Two decisions worth recording.

1. **A shape's verdict is the sell signal's rule, three times.** Goats, hens and
   cows are all judged on what they gave against what they ate over a window,
   paying above 1.2×, costing below 1×. One rule the farmer already knows,
   rather than three thresholds to learn.
2. **A refused log is dropped, not kept.** The alternative, keeping a row about
   something the farm no longer has on the one phone that wrote it, showed
   "?" for ever and was never worth keeping. The Cloud screen still counts it.

### 20. The redesign — built, on the feature branch; cloud migration applied

**What.** The mobile app design handed over on 2026-09-24 (`docs/REDESIGN.md`, the
route-by-route list; the board files stay in the design project), applied to every screen.

**Done line.** Every route on the board reads as the board draws it, in English and Tamil,
light and dark, owner and worker; every browser test still passes; nothing that worked
before works differently underneath.

**Built.**

- **Tokens, type and theme.** The design's token sheet is the app's `:root`
  (`src/styles.tokens.css`); every old name kept. Nunito and Noto Sans Tamil are
  self-hosted (the content policy allows nothing from another origin, and the app is
  offline first). Tamil takes one type step smaller and taller lines through `:lang(ta)`.
  Dark applies through `data-theme` on the document, chosen under Settings → Appearance and
  kept on the phone (`src/lib/theme.ts`), or from the phone's own setting.
- **Shapes.** Cards, tiles, rows, buttons, fields, pills, chips, the sheet, the toast, the
  tab bar with Log raised in the middle (and in the middle on a farm that keeps both). The
  species and crop icons (`public/icons`, `src/components/SpeciesIcon.tsx`) sit in a 44 px
  tile on every row, form and hero.
- **Home.** The dark header: greeting, farm, sync pill, the ring of pens fed this session,
  two big actions. The round under it (`src/calc/round.ts`): Morning / Evening, who is still
  to feed with a tap into the log, who has been and by whom. Then deaths, the feed stock as
  bars of days left, what is due, the numbers, what is worth a look. The first day is three
  start cards. The stock now comes before what is due, as the board orders it; the morning
  spec measures the header, the round and the stock above the fold.
- **The owner's note** to the workers (migration 0018, `farms.note`): written under
  Settings, shown in the info tint at the top of a worker's Home and list pages.
- **Lists.** Animals with the picture, the verdict, a pregnant pill and two empty states
  (nothing yet; nothing matches, with "Add G-07"). Feed with the quantity leading, a cover
  bar and Buy. Crops grouped into groves, seasons and fodder.
- **Detail pages.** One dark hero (`src/components/DetailHero.tsx`) for an animal, a batch, a
  season and a grove; an action grid of glyphs; the ending action alone in red.
- **Log.** Pictures on the rows, the fed ones ticked, the next one outlined; a stepper
  around the quantity.
- **Forms.** Species as pictures; two- and three-way questions as segments
  (`ChoiceField` in `src/components/ui.tsx`, radio inputs underneath); the schedule's
  repeat as Once / 90 d / 180 d / Custom; what the farm keeps as three tiles on setup.
- **More, Reports, Cloud, first run.** Profile card and glyph rows; a dark profit hero and
  an export grid; the quota as a bar and the access-removed card; a dark welcome; the offline
  line above every screen while entries wait.

**The gaps, closed (2026-09-25).** A second pass against the board, route by route: every
two- and three-way question is a segment (session, weight method, live or carcass, health
kind, invite role, pen or plot, acre or cent, language); the crop on the crop and grove forms
is a picture; the owner's note is on Log too; every unsynced row on Animals and Crops carries
Waiting, and Home's done rows say Waiting or Synced on a linked phone; a worker's animal rows
say who added the animal where the owner's say what it earned; the first-day Home offers the
demo; the growth curve editor is a full page with the sticky bar (7a,
`src/pages/CurveForm.tsx`); each grade and calendar row of the crop type form is a card of its
own (7c); the rest of the glyph set is drawn (`src/components/glyphs.tsx`); the board's own
lines are on screen (the sell line on Home for an animal past its target, the closing margin
under a break-even verdict, the sell window in the sale calculator, the weakest-first hint, the
walkthrough's "one round"); and swipe right on a row of the round logs the same feed as last
time in one gesture (`src/db/quickFeed.ts`), or opens the form for a pen never fed.

**Not built, and why.** The Log stays a page rather than the board's bottom sheet: the feed
form takes the keypad, and a sheet under a keypad was the fault of item 14. The verdicts keep
the app's words (paying, costing, break-even) rather than the board's Sell / Hold, because the
sell-signal item defined them and the Tamil carries them. "Contact the owner" on the
access-removed card has nothing to open: the farm row carries no owner contact, and a removed
worker cannot ask the server. The Tamil strings the design added (`docs/design/ta.redesign.ts`
and the ones marked "native review pending" in `src/i18n/ta.ts`) still want a native reader.

### 21. The adaptive layout — built, on the feature branch

**Why.** The app was a phone app only: on a laptop it drew one 640 px column over a bottom
tab bar. The owner asked for the same app, laid out for a laptop screen (design:
`docs/superpowers/specs/2026-12-22-products-and-desktop-design.md`, Part A). One set of
routes and components; the shell changes by width.

**Done line.** At 1440 x 900 every route shows the side navigation and no tab bar, no page
is a 640 px column except a form, Animals shows list and detail together, a sheet opens as
a dialog and closes on Escape, and Reports shows a table; at 360 x 740 every existing
browser test passes unchanged, except the one assertion in `e2e/crops.spec.ts` that names a
mixed farm's five tabs, which is updated for the Farm tab; a new Playwright project at
1440 x 900 covers Home, Animals, Log, Feed, Reports and a form, in both languages and both
themes; a farm that keeps both shows a Farm tab on the phone with Feed back in the bar.

**Built.**

- **One breakpoint.** Wide is 900 px and above (`src/lib/wide.ts`), and every wide rule is
  in `src/styles.wide.css`. Below 900 the layout is the phone's as before; the Farm tab
  below is the one change there.
- **Shell.** A 240 px side navigation replaces the tab bar (`src/components/SideNav.tsx`):
  the farm and this phone's role, a Log button, Home, the farm, Feed or Inputs, what More
  lists, and More itself at the foot (feedback, the guide and the version live only there).
  Pages are at most 1200 px wide, full-screen forms keep a 640 px column, dialogs are at
  most 560 px.
- **The Farm tab, on every width.** A farm that keeps both has Home, Farm, Log, Feed, More.
  Farm opens the half last visited, with an Animals / Crops switch at the top of each list,
  and Feed is back on the bar instead of inside More. A farm that keeps one of the two has
  the same tabs as before.
- **List beside item** (`src/components/SplitRoute.tsx`). Animals and Crops show the list
  with the open page beside it, and the first row opens by itself. The list keeps its sort,
  search and filters while the item changes. An item that no longer exists says "This is no
  longer here." and an empty list takes the whole width.
- **Resizing across 900** keeps the open page, an open sheet and what was typed. Scroll
  position is not carried, and going from wide to phone on an item resets the list's search
  and filters.
- **Sheets, keyboard and pointer.** With a mouse a sheet is a centred dialog. A wide touch
  screen (a tablet on its side) keeps the phone's bottom sheet, which stays clear of the
  on-screen keyboard. Enter in an input saves a sheet, a full-screen form or the feed form on
  the Log page; not from a select or a textarea, and never a danger action (a delete, or an
  animal's exit sheet, which is also where it is sold). Hover and keyboard focus show.
- **Home** is two columns under the header and figures: equal without a round. With one, the
  round has the left column and the split is about 3:2 from roughly 1090 px up, nearly equal
  at 900 so that the banners are not clipped.
- **Reports** show the cash flow and the profit ranking as tables too, beside the chart and
  the list where the card is at least 760 px wide and underneath otherwise.
- **Feed** is a grid of stock cards.
- **Workers** see no money entries and no Reports at any width.
- **Tests.** A `desktop-chromium` Playwright project at 1440 x 900 (`e2e/desktop.spec.ts`).

**Narrower than the design.** Feed is not split into a list and an item: the design had it
beside Animals and Crops, and on wide it is a card grid instead. Enter does not save the farm
settings page. A sheet is a dialog only where there is a mouse. The design had cards
arranged in a grid, but only Home, Reports and Feed do so: Log, More, Pens, Expenses,
Settings, Backup, Cloud and Privacy are one column up to 1200 px wide, and the page of an
animal, batch, season, grove or palm is one column beside its list.

**Known limits.**

- On a farm that keeps both, the Animals page has two switches stacked (Animals / Crops,
  then Animals / Batches).
- A tagged palm's page marks no row in the list, because palms are not listed there.
- Edit leaves the split, so on return the list's sort, search and filters are reset.
- At 900 the Tamil backup banner wraps.
- Long Tamil feed names wrap on the Feed cards (on the phone too).
- The new Tamil strings still want a native reader.

Item 22 below is Part B of the same design.

### 22. Products made on the farm — built, on the feature branch; cloud migration not yet applied

**Why.** The ledger stopped at the farm gate: milk was sold, taken home or fed back, and
nothing could be made from it. A product answers a fourth decision, **D4: is it worth
making?** What a kilo cost, what it must sell for, and whether making it earned more than
selling the raw output (design:
`docs/superpowers/specs/2026-12-22-products-and-desktop-design.md`, Part B).

**Done line.** On a farm with six cows logging milk and feed, the owner adds "Paneer"
(kg, from milk, sells at Rs 380, raw milk at Rs 45); a batch of 40 L own milk, 10 L bought
at Rs 420, Rs 60 of stock inputs and Rs 190 of labour making 7.5 kg shows the cost per kg,
the break-even and the difference against raw that a unit test computes from the same
figures; selling 5 kg leaves 2.5 kg in stock and adds its revenue to the month's cash flow;
an oil batch drawing copra reduces copra stock and carries copra's cost; a batch with no
feed logged in its window shows "cost incomplete" and no figure; a worker's pull carries
the batch and never a price, proved in PGlite; browser tests cover the product form, Make a
batch and a sale, in both languages, at phone and desktop widths; `scale.test.ts` still
holds.

**Built.**

- **A setting.** "This farm makes products", in Setup and in Settings. Off, the farm sees no
  change. On, Products takes the tab Feed or Inputs had (Feed moves under More on a phone and
  keeps its own entry in the wide side navigation).
- **Products and their log.** Two tables: the products the owner defines, and what happened
  to them: made, sold, used at home, spoiled. A worker records batches and movements and
  corrects their own; only the owner defines a product.
- **A batch** takes the farm's own milk, eggs, manure or harvest, raw material bought in,
  feed stock, a plain cost with a label, and another product. The form starts with what went
  into the last batch, quantities included; only the money paid is left out.
- **Cost.** Own milk and eggs at what keeping the herd or the layer flocks cost over the 28
  days ending on the batch date; own harvest at the lots' cost per unit over the 365 days
  before; manure at nothing. A product's cost per unit is the running average of what is in
  stock, which is also its break-even price. A cost that cannot be worked out says "Cost
  incomplete" and what is missing, with no figure and no zero.
- **Against raw** is what a batch earned over selling its raw material at the listed prices.
  It needs both prices and every other input priced, not the raw's own cost, so it can stand
  beside "Cost incomplete".
- **Stock** of a product, of a feed item and of a harvest in store drops by what batches drew.
- **The ledger.** Farm totals and the monthly cash flow gain sales and what was paid for
  batches; the money CSV lists the same. Totals also count priced bought stock used up.
  Home-grown fodder used in a product is not added to farm cost a second time. An animal's
  profit does not change; her page, a layer flock's and a crop lot's say how much went to
  products.
- **Screens.** The Products list (Stock, Made, Sold), the product form, Make a batch, the
  product page with its "Take out" sheet (batches are a table on wide), product stock and
  "kept for products, not yet used" on Home, a line on the owner's money tile for the week's
  batches against raw, and the products listed under Milk / eggs on Log.
- **Milk, eggs and manure can be kept:** "For products" on the output sheet, stored as the
  existing `stored` disposition.
- **The demo farm** makes paneer: seven batches and two sales.
- **CSV.** A text cell that begins with `=`, `+`, `-`, `@`, a tab or a carriage return is
  written with a single quote in front, in every export, so a spreadsheet does not run a
  name or a note as a formula. The same quote goes in front of `=`, `+`, `-` or `@` after a
  comma, semicolon, tab, double quote or line break inside the text, and a text holding any
  of those is quoted whole, whichever separator the spreadsheet splits on. A product sale
  with no price has an empty amount, not a 0.
- **Cloud.** Migration `0019_products.sql`, which also makes `create_farm` keep the owner's
  note: one written before the farm was uploaded used to be lost. **The owner applies it to
  Supabase before the build that uses it is deployed** (docs/CLOUD.md).
- **Tests.** Unit and PGlite tests, a three-year load farm with three products, and
  `e2e/products.spec.ts` with additions to the worker, desktop and one-line specs.

**Narrower than, or different from, the design.**

- A batch must say what went in: the form will not save one with no input, and one that
  arrives without is "cost incomplete". A cost amount needs its label.
- A farm's own raw material can be an input only of a product made from milk, eggs, manure
  or a harvest.
- A price or a cost of 0 is stored as not set.
- The Products list does not stop at the loaded window: for an owner with stock whose cost
  the window cannot say, it reads the whole history and shows the dash until it has.
- The break-even price is the cost per unit, shown once.

**Known limits.**

- A harvest's cost is the lot's figure as of today, not as of the batch date.
- A feed with only some of its logs priced gives a low cost, with no warning.
- Eggs from a flock that is not a layer flock are not costed.
- A chain of three products all made on one day (one from another from another) is ordered
  by id, so the middle or last one can read "cost incomplete".
- A row on the Make form with neither a quantity nor an amount is left out of the save without
  saying so. With an amount typed, Save waits for the quantity.
- "Same as last time" and the "logged / left" hint see only the loaded 120 days.
- The product page's "Cost incomplete" card covers every batch ever made, old ones included.
- Turning the setting off leaves past product money in the farm totals.
- Home pays for one raw-cost working the first time it shows the week's figure. Timings on a
  real phone are not measured.
- The new Tamil strings still want a native reader, and some are cut short at 360 px.

### Deferred (not scheduled)

- **The last lifetime scan.** Feed stock is streamed off the feed indexes
  rather than held in memory, but it still reads every feed log: 98 ms on the
  three-year farm of `src/db/scale.test.ts`. It holds no rows and never blocks
  a tap, and it is the next thing to watch. An incremental total kept by the
  write hooks would close it, at the risk of drifting from the logs; not worth
  the risk at 98 ms.

**Platform, decided against for now:** a Play Store build (the app is
installed from the browser as a web app); a paid tier, analytics, a custom
domain; protecting `main` on green CI (needs GitHub Pro on a private
repository, see the production review below).

**Open on the owner's side**, not features but not done:

- Cut a release: items 15–19 are all under Unreleased at 0.2.0
  (`npm run release -- minor` makes v0.3.0). Push the v0.2.0 tag from a machine
  that can push tags; the build environment's proxy cannot.
- Item 5: watch one person who has never seen the app set up a farm and log a
  feed session without asking a question.
- Sending-domain authentication in Brevo (docs/CLOUD.md, Deliverability), so
  sign-in codes stop landing in spam.

### Production review (2026-09-17)

A review against production-grade asked what would actually go wrong, rather
than what was unfinished. Everything below is built and on the branch.

- **A shared phone handed the next account the last one's farm.** Signing out
  called Supabase and nothing else; the rows and the local role stayed in
  IndexedDB and neither is tied to who is signed in. Signing out of a linked
  farm now takes the farm with it, after saying so and naming the changes that
  have not reached the cloud. Was hardening #3.
- **A removed worker kept everything and asked for ever.** A refused
  membership now stops the sync triggers for good, and the screen offers to
  clear the phone. "Remove this farm from this phone" is there for anyone
  linked. Was hardening #2.
- **Nothing capped one account.** Quotas in migration 0008: three farms per
  account, 250 000 rows per farm, fifty outstanding invites. Only new rows meet
  the row ceiling, so a full farm can still be corrected.
- **Nobody heard about a crash.** Opt-in automatic reports (migration 0009) of
  the same redacted text the emailed report carried, kept 30 days, readable
  only by the farm's owner. The keep-alive job also asks the production URL for
  the app shell now.
- **The backup was plaintext and had never been restored.** Encrypted with a
  required passphrase, and a second CI job restores it nightly into an empty
  Postgres and checks the app came back, down to no table having lost
  row-level security. Rehearsing that against a real Postgres found two faults
  in the job itself before it ever ran.
- **Every screen read the whole farm.** A 120-day window now; the four screens
  that show a lifetime figure read the history themselves, feed stock is
  streamed off the indexes, and the types make computing a lifetime figure from
  a window a compile error. `src/db/scale.test.ts` holds the ceiling at 300
  animals and three years.
- Four smaller faults: the service worker was registered twice, `<html lang>`
  stayed `en` for a returning Tamil reader, the Capacitor build had no content
  security policy, and "Delete all data on this phone" walked past the
  `fc.errors` buffer. Plus a LICENSE, which a repository without one does not
  have by default.

Settled on 2026-09-17, in this order:

1. **Migrations 0008 to 0012 are applied** to the farmers-captain project and
   verified there: 19 tables, none without row-level security, and `ping` the
   only function an anonymous caller can execute. `0011_crops.sql` and
   `0012_standing_crops.sql` were both applied on 2026-09-18, each ahead of its
   branch reaching main, which is the order the runbook asks for; `0013_fodder.sql`
   (one column, `crop_types.feed_item_id`) followed the same day, the same way.
   `0014_spoilage.sql` to `0017_photos.sql` (item 19) were applied on
   2026-09-24, ahead of the branch reaching main, and checked on the project:
   `feed_logs.wasted` and `animals.photo_at` are there, `leave_farm`, the
   four-argument `pull_changes` and `reference_missing` exist, the `photos`
   bucket is private with its four policies, and `ping` is still the only
   function a signed-out caller can execute. `0018_owner_note.sql` (one column,
   `farms.note`, item 20) followed the same day, the same way. Checked on the
   project rather than assumed: `crop_types` has row-level security, four owner
   policies, its update trigger and no grant to `anon`; `sync_tables()` returns
   fifteen tables including it; it is not worker-writable; and every new column
   on farms, pens, animals, batches, feed items, output logs and crop types is
   there.
2. **`BACKUP_PASSPHRASE` is set**, and the nightly backup has run green end to
   end: encrypted, decrypted, restored into an empty Postgres, and the restored
   database answered `pull_changes` for the real owner with the real farm.
3. **Protecting `main` is not available on this repository.** Rulesets and
   branch protection need GitHub Pro on a private repository; the API answers
   "Upgrade to GitHub Pro or make this repository public to enable this
   feature". Deferred until the plan changes or the repository goes public.

   What that leaves: CI still runs on every push and every pull request, and a
   red run still emails the owner — nothing stops a push to `main` that has not
   passed, and `main` deploys to production on push. Until the plan changes the
   guard is the habit of working on a branch and merging only on green, not the
   repository. A `pre-push` hook that runs the checks locally would be a real
   substitute if the habit proves not to be one.

4. **Cut the first release.** Everything is still under "Unreleased" at 0.1.0
   with no tag, so a rollback today means finding an older Vercel deployment
   rather than a version.

## Status (2026-09-16)

Items 1–9 are built, merged to `main` and live. Item 4's live round trip was
verified on the real server (owner and worker, both directions); item 6 passed
its live offline check; items 7–9's cloud columns (`farms.health_schedules`,
ration columns on `feed_items`) are applied on the Supabase project. Done lines
verified by tests and browser checks in the build environment.

Item 14 is merged. The root cause of the zoom was wider than the first
diagnosis: the page font sat on `html`, so every `rem` token computed a
sixteenth small and EVERY control in the app, including the form fields item 12
pinned to 17 px, measured under 16 px. The scale is restored and a `max(16px,
...)` floor now guards every control, with `e2e/no-zoom.spec.ts` failing the
build if one drops below. The sheet had four separate geometry faults, fixed
and pinned by `e2e/sheet-viewport.spec.ts`. A pen now stops counting an animal
exited today without touching the costing functions. 385 unit tests, 44 browser
tests.

Item 13 is merged: Home answers the morning in order (feed, what is wrong or
due, whether the feed will last, what is worth deciding), money on Home hides
and unhides with the choice remembered, the first screen is a welcome that asks
for nothing, and Tamil is complete to the data layer (first-run language
choice, Tamil demo farm, translated built-in schedule and curve names, Tamil
month axis, one spelling of kg). 367 unit tests, 35 browser tests.

Item 12 (UI to production grade) is merged: one type and spacing scale, no
wrapped button or title in either language (guarded by `e2e/no-wrap.spec.ts`),
the forms of more than four fields as full-screen pages with sticky Save bars,
keyboard-safe quick-log sheets, day/month/year dates, an optional weight at
entry and target sale weight per animal (cloud column applied), and Home
ordered by today's work.

Item 10 (production readiness), the hardening pass and item 11 (engineering
baseline: CI, lint, browser tests in the repository, one write path per
table, boundary validation, migrations as the source of truth, per-table live
queries, lazy screens, component tests) are merged to `main` and live, and
items 15 and 16 (crops, standing crops) followed them there on 2026-09-18.
Test count 517 unit and component, 56 browser. The next step is a week of real
use by the owner and the worker, with friction noted as it happens, before the
Deferred list is re-ranked.

Tamil gaps closed (2026-09-17), on top of items 5 and 12: a first-run language
chooser ("English" / "தமிழ்", two taps, shown once on a phone that has never
chosen one and never to a returning phone, a phone with a farm, or a worker
opening the cloud screen); the demo farm built in the chosen language; the
typed delete confirmation asking for a Tamil word on a Tamil keyboard; and
"FCR" written out in Tamil everywhere but the growth-curve column header.

Item 17 (fodder and the loop) is merged and live as of 2026-09-18, with
migration 0013 applied. The ranked backlog is empty. Everything not built,
what is still the owner's to do, and what was decided against, is in one place:
the Deferred list above.

## Working agreement

- Each backlog item is one branch, merged to `main` after its "done" line is
  verified, and `main` deploys to production automatically.
- The item's "done" line is the acceptance test. If it cannot be met, the item
  is reworked or dropped, not shipped partially.
- New ideas go to the Deferred list with a reason, and are re-ranked only
  after items 1–3 have been used on the real farm for at least two weeks.
