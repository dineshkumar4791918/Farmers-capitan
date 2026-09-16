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

| # | Question | Who asks | Unit |
|---|---|---|---|
| D1 | Is this broiler batch on track for its age? | Broiler farmer, weekly | kg per bird at day N, deaths %, FCR |
| D2 | What did this batch cost per kilo produced, so what is my break-even price? | Broiler farmer, before selling | ₹ per kg live weight |
| D3 | Should I sell this goat now? | Meat goat farmer, monthly | ₹ per kg live weight |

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
  |---|---|---|---|
  | 7 | 0.19 | 0.90 | 1.0 |
  | 14 | 0.49 | 1.10 | 1.5 |
  | 21 | 0.95 | 1.25 | 2.0 |
  | 28 | 1.52 | 1.40 | 2.5 |
  | 35 | 2.16 | 1.52 | 3.0 |
  | 42 | 2.85 | 1.65 | 3.5 |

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

### 6. Logging that can be corrected and trusted, offline first — built, on main; live offline pass pending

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

### Deferred (not scheduled)

- **Rations / prepared feed** (soaked and sprouted grain). Record dry inputs
  from stock, a one-time wet yield ratio, and feeding in trough units, so cost
  and FCR stay on a dry basis. Skipped on 2026-09-16. Until built, log feed as
  **dry weight of grain used**, not wet weight, or item 3's feed cost per kg
  gained will be overstated. Re-open together with the ration comparison below
  once a dry-vs-sprouted pen trial is wanted.
- Cull / buy-again ranking by source and breed.
- Ration comparison: gain per rupee across pens.
- Monthly money alerts (feed price creep, mortality losses).
- Per-species default health schedules.
- Photos in backups and cloud.
- Layer and dairy specific screens.

## Status (2026-09-16)

Items 1–5 are merged to `main`; item 4's live round trip was verified on the
real server (owner and worker, both directions). Item 6 is built; its live
offline check (network off, log, network on, auto-sync) is pending. Done lines verified by tests and browser
checks in the build environment. Two done lines need the owner:

- Item 4: run `supabase/schema.sql`, `functions.sql`, `grants.sql` on the
  Supabase project (docs/CLOUD.md), set the two Vercel variables, then do one
  owner upload, one worker invite and one feed log from each phone.
- Item 5: watch one person who has never seen the app set up a farm and log a
  feed session without asking a question.

## Working agreement

- Each backlog item is one branch, merged to `main` after its "done" line is
  verified, and `main` deploys to production automatically.
- The item's "done" line is the acceptance test. If it cannot be met, the item
  is reworked or dropped, not shipped partially.
- New ideas go to the Deferred list with a reason, and are re-ranked only
  after items 1–3 have been used on the real farm for at least two weeks.
