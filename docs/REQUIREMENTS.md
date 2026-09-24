# Farmers Captain – Requirements

A mobile-first app for small livestock farms (goats, sheep, chickens, cows and
buffalo) that answers one question per animal or flock: **is it making money?**

## 1. Decisions taken

| Topic            | Decision                                                                                                                                                                                        | Why                                                                                                                    |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Platform         | Mobile-first installable web app (PWA). Confirmed. Wrap with Capacitor later if a Play Store listing is wanted.                                                                                 | One codebase, runs on any phone, can be installed to the home screen, and can be built and tested without an emulator. |
| Offline          | Required from day one. Confirmed. All data lives on the phone; cloud sync is a later phase.                                                                                                     | Sheds rarely have a signal.                                                                                            |
| Species          | Goats **and** chickens in phase 1. Confirmed. Individually tagged animals (goat, sheep, cow, buffalo) and count-based batches (chicken, duck, quail) ship together.                             | Goats need individual tracking; chickens need batch tracking. Both record types are built from the start.              |
| Users            | One farmer, one farm, one phone. Confirmed. No login in phase 1. Every record still carries a `farmId` so cloud accounts and sync in phase 3 need no migration.                                 | No backend needed to ship something useful.                                                                            |
| Hosting          | Vercel, deployed from this repository.                                                                                                                                                          | HTTPS address needed for install; free tier is enough.                                                                 |
| Languages        | English and Tamil from phase 1. English is the default; switchable in Settings.                                                                                                                 | All text lives in one translation file per language.                                                                   |
| App name         | Farmers Captain.                                                                                                                                                                                | Shown on the phone home screen; can change later.                                                                      |
| Stack            | React + TypeScript, Vite, Dexie over IndexedDB, Vite PWA plugin. No backend in phase 1.                                                                                                         | See section 8.                                                                                                         |
| Shared cost rule | Weighted head-days (see section 7). An expense can instead be tagged to one pen, animal or batch, in which case it is charged there directly. Species weights are a farm setting with defaults. | Plain head-days would charge a chick the same as a goat. Weights fix that while staying explainable.                   |
| Units and money  | kg, litres, and a currency chosen at farm setup (default INR).                                                                                                                                  | Indian small-farm context. UI strings kept in one file so Tamil and other languages can be added.                      |

## 2. Core concepts

- **Animal** – one individually tagged animal (goat, sheep, cow, buffalo).
- **Batch** – a group tracked by count, not by individual (broiler chicks, layers). Has an initial count, and count events for deaths, sales and additions.
- **Pen** – a physical housing group. Feed is often given per pen and divided across the animals living in it.
- **Target** – anything a log can point at: an animal, a batch, or a pen.

## 3. Features by phase

### Phase 1 – the ledger

1. **Farm setup**: name, currency, language, species weight factors.
2. **Pens**: create, rename, move animals between pens.
3. **Animal registry**: tag, species, breed, sex, date of birth, entry date, entry type (purchased / born on farm / transferred), purchase price, source, mother, pen, photo, notes.
4. **Batch registry**: name, species, entry date, initial count, total purchase price, pen. Count events: died, sold, added.
5. **Feed inventory**: feed items with stock and cost per unit, updated by purchases.
6. **Feed log**: date, session (morning / noon / evening), feed item, quantity, target. Cost is captured at logging time from the current cost per unit. "Repeat yesterday" shortcut.
7. **Weight log**: date, weight, method (scale / girth estimate). Batches record an average sample weight.
8. **Exit**: sold live, sold for meat, died, transferred. Meat sale records live weight and rate per kg, or carcass weight and rate. Death writes the animal off.
9. **Expenses**: labour, electricity, rent, water, other. Entered per period. Either tagged to a pen, animal or batch (charged directly) or left farm-wide (spread by weighted head-days).
10. **Animal and batch summary**: days on farm, total feed given and feed cost, weight gained, average daily gain, feed conversion ratio, revenue, cost, profit so far.
11. **Output log**: milk per session, eggs per day, manure, other. Quantity, unit, price, whether sold, used at home or fed back.
12. **Farm dashboard**: head count, today's feed entered or not, profit to date, best and worst animals.
13. **Backup**: export the whole database to a file and restore from it. Weekly reminder if no backup has been taken.

### Phase 2 – health and breeding (built)

14. **Health log**: vaccine, deworming, treatment, check-up. Name, cost, optional repeat interval that sets the next due date. Logged for an animal, a batch or a whole pen. Dashboard lists items overdue or due within seven days; "Done" opens a prefilled entry that clears the reminder.
15. **Breeding**: mating record with sire and an expected date suggested from species gestation (goat 150, sheep 147, cow 283, buffalo 310 days). Dashboard lists births expected within fourteen days. Birth record creates each newborn as an animal born on the farm, linked to the mother, with suggested tags. Mother shows her offspring; a kid links back to its mother.
16. **Pen history**: every pen move is recorded with a date, so pen-level feed and pen-tagged expenses are shared by who was actually in the pen on each day.

### Phase 3 – insight and sharing (built)

17. **Reports**: period filter, revenue / cost / profit for the period, monthly cash-flow chart (cash basis), profit ranking across animals and batches, feed used, milk and eggs, batch mortality. Weight curve on each animal and batch.
18. **Export to CSV**: animals and batches summary, feed logs, output logs, and a money file with purchases, expenses and health. UTF-8 with BOM so Tamil opens correctly in spreadsheets.
19. **Accounts, worker roles and record-level sync** (optional, see CLOUD.md and SYNC_DESIGN.md; replaces the phase-3 one-document backup): email code sign-in. The owner uploads the phone's farm once ("Upload this farm") and invites workers by email; a worker signs in and opens the farm on their phone (one farm per phone). Every phone keeps its full local database and works offline; in the background (at start, every 5 minutes, 20 s after a change, on reconnect, or "Sync now") changed records are pushed and pulled, the later edit wins per record, and deletions are soft (a `deletedAt` marker) so they reach every phone. Roles: an **owner** sees and edits everything; a **worker** logs feed, weights, outputs, health events, batch counts and pen moves, edits only what they logged, cannot delete, and never receives purchase or sale prices, feed purchases, expenses, market rates or any cost or profit figure. That rule is enforced by the server functions (money columns are removed from a worker's pull and refused in a worker's push) and mirrored in the app, which hides every money field, tile, report and setting for a worker and drops money fields from a worker's local writes. Feed logged on a worker's phone carries no cost; the owner's phone prices it from the feed purchases on or before the log date. Owner controls: members list, invite, cancel invite, remove member, delete the farm from the cloud. File backup and restore stay as they were (restoring unlinks the phone).

### Phase 4 – decisions (see PRODUCT_PLAN.md)

20. **Batch on track** (built): a reference growth curve per batch (Cobb 500 built in, a generic broiler curve, or one the farmer types in Settings), a batch age that allows for the age at arrival, and three verdicts on the batch page for today: weight of the last sample against the curve at that age, cumulative mortality, and cumulative FCR. Each is green within 5 %, amber 5–15 % behind and red beyond, with the numbers beside it; the weight chart draws the curve beside the samples, and Home shows one line per active batch ("Lot 3 · day 24 · weight 8 % behind").
21. **Sell signal for meat goats** (D3): a farm setting holds the buyer's rate per kg live weight for goats and sheep with the date it was entered (grey with an "update" prompt after 30 days; editable in Settings or through a quick "Update rate" sheet from Home and the animal page). For every active goat or sheep the app looks at the last 30 days: weight gain between a baseline weighing (the closest one on or before the window start, else the earliest inside it) and the latest weighing, at least 7 days apart; feed cost from direct and pen-shared feed logs dated inside the window; feed cost per kg gained; value of the gain at the rate; and value on hand (last weight × rate). Verdict: **paying** when gain value > 1.2 × feed cost, **break-even** when gain value ≥ feed cost, **costing** otherwise; no verdict (with a prompt) when the rate is missing or there are fewer than two usable weighings. The animal page shows the card, the animals list sorts by verdict (costing first) or by value on hand, and Home counts the goats costing more than they gain with a link to that sorted list. Log feed as dry weight or the cost per kg gained will be overstated (see PRODUCT_PLAN.md, deferred rations).

22. **Cost per kilo and break-even price** (D2): the batch page of every chicken, duck or quail batch shows a "Cost per kilo" card with cost to date (before and after shared costs), live kilos on hand (current count × last average sample weight) and **cost per live kilo** = cost to date ÷ live kilos on hand, after shared costs with the before-shared figure in smaller text; it is blank with a prompt until a weight is logged, and a closed batch with nothing on hand divides by the kilos recorded on its sale events instead. Beside it the same figure is projected to an editable sale day (default: the last row of the batch's growth curve, 42 for Cobb 500) using the curve from today on: birds left after the curve's mortality, expected weight per bird, feed still to give from the cumulative FCR, feed priced at the batch's average feed cost per kg (else the farm's average kg feed price, else 0 and the card says so) and shared costs continued at today's daily rate; the assumptions are stated on the card and a batch without a curve gets a hint instead. A "Sale calculator" sheet takes the buyer's rate per kg live weight (remembered per farm on the phone) and shows live kilos, break-even rate, revenue, cost, profit and margin for today and for the sale day. "Sell birds" pre-fills total weight = birds × last average weight (recomputed as the count changes) and, when a rate was entered in the calculator, price = weight × rate; both stay editable.

### Phase 5 – distribution

23. **Distribution readiness** (built): a four-screen walkthrough after the farm is created (pens; animals vs batches; feed logging in three taps; backup), skippable, replayable from More; "Try with a demo farm" on the setup screen seeds a farm flagged `demo: true` (two pens, six goats over 90 days including one sold for meat and one born on the farm, a 24-day Cobb 500 batch with deaths and weekly weights, two feed items with purchases and a month of pen-level feed logs, milk, a deworming due soon, a farm-wide labour expense and a goat market rate) with a Home banner and "Delete demo and start my farm"; More → Send feedback opens a prefilled email or WhatsApp message (app version, farm counts, language, device); More → Privacy & data explains that data stays on the phone unless cloud backup is on, what the cloud stores, no analytics, no ads, and offers "Delete all data on this phone" (double confirmation) and, when signed in, "Delete my farm from the cloud"; a Capacitor Android wrapper (`android/`, `capacitor.config.ts`, `npm run cap:sync`) for the Play Store, documented in PLAY_STORE.md. Same web code, no schema change.

### Phase 6 – logging that can be corrected and trusted

24. **Correctable logs, offline first** (built): the Log screen gets a **Today** tab listing everything logged today (feed, weights, milk and eggs, health, batch counts, pen moves) newest first, with the target, what was logged, the session, who logged it and, on a linked farm, whether the entry is waiting to sync, synced or failed. Tapping a Today row or any logged row on an animal's or batch's timeline opens the same sheet that created it, pre-filled, with Save and Delete (soft delete, so the deletion reaches every phone). An owner may correct anything; a worker corrects only what they logged (rows created on their phone or with their user id as author) and sees other rows read-only with a hint; a worker may delete only rows the cloud has not received yet, because the server refuses every worker delete. Saving a new feed log, milk log or weight for a target that already has one for the same session and date (same date for weights) shows the existing quantity with **Replace** or **Add anyway**. Every Save button disables while its write runs, and the save functions are single-flight, so a double tap creates one row. When the farm is linked, timeline rows show "by you", the member's email name (owner) or "owner" (worker). Sync also runs when the app comes back to the foreground after 30 s, retries a failed run after 30 s, 1 min, 2 min and then every 5 min until it succeeds, and reports how many entries are waiting to sync on Home and on the Log screen. No action ever waits for connectivity.

25. **Health schedules per species** (built): the farm holds one list of schedule rows (`{ species, type: vaccine | deworm | treatment, name, firstDueDays, basis: birth | entry | age, repeatDays? }`), with built-in starting points used until the farmer saves their own: goat and sheep get PPR (vaccine, first at 120 days from birth, repeat 365), enterotoxaemia (90, repeat 180) and deworming (30, repeat 90); cow and buffalo get FMD (120, repeat 180) and deworming (90, repeat 90); chicken batches get ND Lasota at day 7, IBD at day 14 and an ND booster at day 21 of age (days since entry plus the age at arrival), no repeats; duck and quail have none. For every active animal (birth basis uses the date of birth, else the entry date) and batch, each row of its species is due at basis + first due days when nothing matching was ever logged, else at the last matching log + repeat (a log matches by type and case-insensitive name, on the target itself or on the pen it was in that day); a row without a repeat is finished once logged, and a log that carries its own next-due date silences the schedule row for that target. Home's "Health due" card lists schedule items together with manual reminders (overdue or due within 7 days, one list sorted by date, a manual reminder for the same target, type and name wins), and "Done" opens the health sheet prefilled with the type, name and repeat interval; the animal and batch pages get a "Health plan" card with the next 60 days and a Log button per row. Settings gets a "Health schedules" card ("Starting points, edit to match your vet's advice") grouped by species with add, edit, delete and "Reset to defaults"; the rows live on the farm row (`healthSchedules`, synced as jsonb, no index) so every phone of the farm shares them.

26. **Rations for soaked and sprouted feed** (built): the owner adds a ration on the Feed screen ("Add ration"): a name, a trough unit (kg, bucket or mug) with the wet kg of one unit, the dry ingredients of one prepared batch (existing kg feed items with their dry kg) and the wet kg that batch yields; the sheet shows dry kg per batch, dry kg per unit and today's cost per unit, and warns when an ingredient has never been bought (it counts as 0 until then). Tapping the ration row edits it. Everyone logs a ration in trough units like any feed; the app converts to dry-equivalent kg (section 4), prices the log from the ingredients' cost per kg in recipe proportion (owner's phone; a worker's log is priced the same way on the owner's phone from the purchases on or before the log date), deducts each ingredient's dry stock in the same proportion, and uses the dry kg in FCR, the feed usage report (units and dry kg) and the sell signal's window feed cost. The ration itself carries no stock or purchases ("made to order"). Preparation batches and spoilage are out of scope: a batch is assumed used up. Sync adds four non-money columns to feed items (`supabase/migrations/0002_rations.sql`).
27. **Crops** (built): the farm says what it keeps — animals, crops, or both — on the setup screen and in Settings (`farms.keeps`, synced, absent = animals), and the app becomes that farm: a farm of crops has Crops where Animals was and Inputs where Feed was, with no pens, no morning and evening feed pills, no growth curves, no market rates and no species weights; a farm of animals sees nothing of this item; a farm that keeps both gets a tab for each, and Feed moves under More because five tab slots is five. A **crop type** is the farmer's own (`crop_types`, owner-only to write): a name, a name in Tamil, a shape (`season`, `standing` or `fodder` — only season is implemented here; standing and fodder are the next two items), a harvest unit from a picklist of eight or a word they type, optional named stages, and a calendar of rows (`apply` of an input category, or `harvest`) on the same first-due-and-repeat engine as the health schedules of item 25. Twelve crops are seeded as rows the first time a farm says it keeps crops — coconut (தென்னை), banana, paddy, groundnut, maize, sugarcane, brinjal, tomato, mango, CO-4 grass, sorghum, azolla — and are the farmer's own from then on, so one deleted stays deleted. A **plot** is a pen with `kind: 'plot'` and an area in acres or cents, on the same screen as the pens. A **season** is a batch with `kind: 'crop'`: the crop type, the planting date, the plot, the area planted, the plants (1 when counted by area) and the seed and planting cost, with batch events carrying over unchanged (`died` is plants lost, `added` a second planting, closing the batch ends the season). An **input** is a feed item with a category (fertilizer, manure, pesticide, seed, fuel, water), bought, stocked and applied exactly as feed is; an application spread over a plot is shared between the crops on it by the land each takes, and a farm-wide expense goes to the animals, or to the crops when there are no animals (section 7). A **harvest** is an output log of type `harvest` in the crop's unit, put in store, sold or used at home; the season's page shows what came off it, what one unit cost to grow and what the harvest still in store must fetch to break even. Workers log applications and harvests and never see a price, as with feed. Sync adds the `crop_types` table and eight non-money columns (`supabase/migrations/0011_crops.sql`).

28. **Standing crops** (built): a crop type of shape `standing` is a tree that is planted once and bears for years. A **grove** is a batch with `kind: 'grove'` — the crop, the plot, how many trees, the day they were planted and the day they started bearing — and its page shows the harvest of the trailing twelve months per bearing tree against the year before, what came off it this year, what one unit cost to grow and what it has earned; felling trees is a `died` batch event and a later planting is its own grove, because a grove is a planting cohort whose trees bear together. A **tagged tree** is an animal with `kind: 'tree'`, its tag the number on the trunk, its breed the variety and its exit a felling; tagging is optional and starts from the grove, which carries its crop, plot and bearing date across. The grove's page ranks the trees the farmer tagged by the trailing year's harvest, weakest first, marking the bottom quarter to replace, and Home shows the same when there is anything to show — the sell signal of item 22 with "replace" for "sell". Cost per unit counts only what the grove has drawn since the farm started recording it and never the planting cost, which stays in profit and in the cost breakdown. A crop type may carry the **ways it is sold** (`grades`), each with its own unit: coconut ships with nuts, tender nuts (இளநீர்) and copra (கொப்பரை), and because copra is weighed rather than counted it is reported beside the nuts and never added to them; conversion between grades is out of scope. Groves and tagged trees share a plot's costs by tree-days, the same rule animals share a pen by. Workers log rounds and never see a price. Sync adds five non-money columns (`supabase/migrations/0012_standing_crops.sql`).

29. **Fodder and the loop** (built): a crop type of shape `fodder` is grass grown to be fed, and names the feed item its cuttings go into (`crop_types.feed_item_id`, owner-only; made and named after the crop the first time one is planted if the owner picked none). It is planted as a season or as a stand, on the crop or grove form. A harvest logged **fed back** on such a lot is, on the owner's phone, a purchase of that feed item dated the day it was cut and priced at the lot's lifetime cost per kilo — planting, inputs, treatments, its own expenses and its share of shared ones, over every cutting whether fed or sold — and from then on it is ordinary feed: in stock, logged to a pen or a goat, and in every animal's feed cost, FCR, sell signal, timeline and the feed usage report at what it cost to grow. Nothing is stored for it (section 5 of DATA_MODEL, _Grown feed_): the purchases are derived every time the farm is priced, so a bill that arrives later reprices the grass already fed, and a feed log of a grown item carries no price of its own. The lot's page shows kilos cut, kilos fed and the cost per kilo as feed; the Feed screen shows grown beside bought for the item, each at its own price. Workers log cuttings and feed and never see a price: their phones hold no costs, so the derived purchases are ₹0 and nothing shows. Sync adds one non-money column (`supabase/migrations/0013_fodder.sql`).

30. **Layers** (built): a batch kept for eggs (`kind: 'layer'`) shows its laying rate over four weeks of hen-days, eggs per hen since arrival, feed per dozen, and whether the eggs pay for the feed by the goat sell signal's rule; the growth-curve, weight, FCR and cost-per-kilo blocks give way to these. Home names a flock whose eggs are worth less than its feed.

31. **Dairy** (built): a cow or buffalo, or any animal with milk logged, shows litres a day this week against the month, days in milk and litres this lactation from the last recorded calving, feed per litre, the same verdict, a dry flag after fourteen days without milk, and a lactation curve by week. Home names a cow costing more than her milk and one gone dry.

32. **Decisions over the ledger** (built): Reports rank goats by seller and by breed on average profit per head (sold and standing alike) and pens by gain per ₹100 of feed over the last 30 days; Home raises a feed bought 15 % dearer this month than over the three before, and deaths this month when they outnumber last month's or reach three.

33. **Spoilage and cost rules** (built): a feed log can be marked spoiled or thrown away (`feed_logs.wasted`): it draws the stock and charges the pen's occupants as feed would, and counts for nothing in an FCR. A log with a cost of 0 is repriced from the purchases like an unpriced one; a worker's unpriced log the owner corrects stays unpriced.

34. **Crop gaps** (built): a cutting off a fodder lot put in store is hay or silage, stock of the crop's feed item from the day it was cut; a sale grade may carry what one of it is worth in the crop's unit, and with every grade convertible the grove page adds the year with all grades in; a grove may carry an area and then shares its plot by land.

35. **Sync hardening** (built): the server refuses a new log against a missing or deleted target, feed item, batch or pen and the phone drops it (migration 0016); rejections carried by a failed run survive a restart; a worker leaving gives up the membership on the server and the only owner may not leave (`leave_farm`, migration 0015); a pull comes in pages with a per-table cursor (migration 0015).

36. **Photos** (built): a backup file carries each photo as text and a restore brings it back; in the cloud a photo is one object per animal in the `photos` bucket, read by members and written by owners, with `animals.photo_at` saying when it last changed (migration 0017); a pulled row never wipes the phone's photo.
37. **The redesign** (built): every screen in the shape of `docs/REDESIGN.md`, in both languages, light and dark, owner and worker; the owner's note to the workers on the farm row (migration 0018), shown on a worker's Home and lists.

### Later

24. Finer roles than owner and worker (for example a read-only accountant).
25. Photos in cloud and file backups.

## 4. Formulas

Notation: `today` is replaced by `exitDate` once the animal has left.

- **Days on farm** = `(exitDate ?? today) − entryDate`
- **Direct feed cost** = Σ feed logs pointing at this animal or batch, using the cost per unit at the time of logging
- **Pen feed share** = for each pen-level feed log, `log.cost × (this target's head count in the pen ÷ total head count in the pen on that date)`
- **Feed cost** = direct feed cost + pen feed share
- **Weight gained** = last weight − first weight
- **Average daily gain (ADG)** = weight gained ÷ days between first and last weighing
- **Feed conversion ratio (FCR)** = total feed kg ÷ weight gained (lower is better); feed kg counts kg-unit items at their quantity and rations at their dry-equivalent kg (bundles and litres count 0)
- **Ration** (item 25; `calc/ration.ts`): batch dry kg = Σ ingredient dry kg; dry per wet kg = batch dry kg ÷ yield wet kg; **dry-equivalent kg** of a log = units × wet kg per unit (1 when the unit is kg) × dry per wet kg; **ingredient share** = dry-equivalent kg × (ingredient dry kg ÷ batch dry kg), deducted from that ingredient's stock; **cost per dry kg** = Σ (ingredient dry kg ÷ batch dry kg) × ingredient cost per kg (0 for an ingredient never bought); **ration log cost** = dry-equivalent kg × cost per dry kg. Worked example: corn 10 kg + millet 5 kg dry, 27 kg wet yield, bucket = 3 kg wet: one bucket = 1.667 kg dry = 1.111 kg corn + 0.556 kg millet, priced at those weights, and FCR counts 1.667 kg.
- **Direct expense cost** = Σ expenses tagged to this target, plus a head-count share of expenses tagged to its pen
- **Shared cost share** = Σ over farm-wide expenses of `expense.amount × (this target's weighted head-days in the period ÷ farm weighted head-days in the period)`
- **Health cost** = Σ health logs pointing at this target
- **Cost to date** = purchase price + feed cost + health cost + direct expense cost + shared cost share
- **Revenue to date** = Σ sold outputs + exit sale price
- **Profit to date** = revenue to date − cost to date
- **Batch extras**: mortality % = deaths ÷ initial count; cost per head = cost to date ÷ current count; live weight estimate = current count × average sample weight
- **Cost per live kilo** = cost to date ÷ live weight estimate (before shared costs uses cost to date without the shared cost share); for a closed batch with no birds on hand, ÷ Σ total weight on sold events
- **Projection to sale day** (batch with a growth curve; `E(d)` is the curve's expected weight, FCR and cumulative mortality at age `d`, `now` is today's age):
  - birds on sale day = round(current count × (100 − mortality(sale)) ÷ (100 − mortality(now)))
  - projected live kg = birds on sale day × weight(sale)
  - feed still to give (kg) = max(0, FCR(sale) × projected live kg − FCR(now) × live weight estimate); without a weight sample the live weight estimate is taken as current count × weight(now)
  - feed rate = feed cost ÷ kg of kg-unit feed logged to the batch; else the purchase-weighted average cost per kg of the farm's kg feed items; else 0
  - extra shared cost = shared cost share ÷ days on farm × (sale day − now)
  - projected cost = cost to date + feed still to give × feed rate + extra shared cost; projected cost per live kilo = projected cost ÷ projected live kg
- **Sale calculator** (rate `r` per kg live weight): revenue = live kg × r; profit = revenue − cost (after shared costs; earlier sales from the batch are not deducted); margin % = profit ÷ revenue; break-even rate = cost ÷ live kg = cost per live kilo
- **Sale pre-fill**: total weight = birds sold × last average sample weight; price = total weight × r

Born-on-farm animals start with purchase price 0. Their mother's feed during pregnancy stays with the mother; this is a known simplification.

## 5. Caveats that shaped the design

- Individual and batch records are separate types that share the same log tables through a polymorphic target.
- Pen membership is historical: a pen move records the date and the previous pen, and allocation uses the pen an animal was in on the day of the log.
- Feed logging must be possible at pen level or the per-animal numbers will never be filled in.
- Shared cost allocation is a policy, not a fact. The app shows it separately from direct costs so a farmer can see both.
- Weights may be estimates. The method is stored so estimated and measured weights can be told apart.
- Every daily action (feed, milk) must be doable in three taps or fewer from the home screen, or the app will not be used.
- Every log form defaults to today but accepts any past date. Feed stock and costs are recomputed from the logs, never adjusted incrementally, so back-dated entries stay correct.
- Deleting an animal is never allowed once it has logs; it is exited instead, so history stays intact.

## 6. Non-functional

- Works fully offline; data stored on device (IndexedDB). No login in phase 1.
- Loads in under 3 seconds on a low-end Android phone on 3G after first visit.
- Touch targets at least 44 px; usable one-handed on a 360 px wide screen.
- All user-facing text in one translation file.
- Export/backup of the whole database to a file from day one, so no farmer loses data when changing phones.

## 7. Shared cost allocation, explained

Feed, medicine and purchase price belong to one animal, so they are easy. Labour,
electricity, rent and water belong to the whole farm. To show profit per animal
we have to split them, and any split is a policy choice. The app makes that
policy visible instead of hiding it.

### Step 1: is the expense really shared?

When entering an expense the farmer can tag it to a pen, an animal or a batch.
Electricity for the brooder lamps goes to the chick batch. A vet visit for one
goat goes to that goat. Tagged expenses are charged directly and never split.
Only untagged expenses are shared.

### Step 2: split shared expenses by weighted head-days

A head-day is one head on the farm for one day. Plain head-days would give a
200-bird chick batch 20 times the labour cost of 10 goats, which no farmer would
accept. So each species has a weight factor, editable in farm settings:

| Species              | Default weight | Meaning                                        |
| -------------------- | -------------- | ---------------------------------------------- |
| Cow, buffalo         | 5.0            | one cow takes the labour of about five goats   |
| Goat, sheep          | 1.0            | the reference unit                             |
| Chicken, duck, quail | 0.05           | twenty birds take about the labour of one goat |

Weighted head-days = head-days × species weight. Each target's share of a
farm-wide expense = its weighted head-days ÷ farm weighted head-days.

### Worked example

Farm in one 30-day month: 10 goats all month, one batch of 200 chicks all month,
labour bill ₹6,000 untagged.

| Target       | Head-days | Weight | Weighted head-days | Share          | Cost   |
| ------------ | --------- | ------ | ------------------ | -------------- | ------ |
| Each goat    | 30        | 1.0    | 30                 | 30 ÷ 600 = 5 % | ₹300   |
| All 10 goats | 300       | 1.0    | 300                | 50 %           | ₹3,000 |
| Chick batch  | 6,000     | 0.05   | 300                | 50 %           | ₹3,000 |
| Farm total   | 6,300     |        | 600                | 100 %          | ₹6,000 |

With plain head-days the same bill would charge each goat ₹29 and the chick
batch ₹5,714. The weighted version matches how the work is actually spread.

If a goat is sold on day 15 it earns only 15 head-days that month, so it takes
half a goat's share. If 20 chicks die on day 10, the batch counts 200 birds for
10 days and 180 for the remaining 20.

### Step 3: show it separately

Every animal and batch summary shows two profit lines:

- **Profit before shared costs** – purchase, feed, health and directly tagged
  expenses only. This is hard fact.
- **Profit after shared costs** – the above minus the allocated share. This is
  the honest number but it depends on the weights.

A farmer who disagrees with the split can change the weights, and every number
recalculates because shares are computed on demand, never stored.

## 8. Storage and stack

**Database: IndexedDB in the phone's browser, accessed through Dexie.**

- IndexedDB is the only real database a web app can use offline. It ships in
  every browser, stores hundreds of megabytes, survives app restarts and phone
  reboots, and needs no install or server.
- Dexie is a thin library over it that gives typed tables, indexes, schema
  versions with migrations, transactions and live queries that re-render the
  screen when data changes.
- Nothing leaves the phone in phase 1. Backup is a JSON file of every table,
  exported through the share sheet and restored by picking the file.
- Data is deleted if the user clears site data in the browser. The app asks
  for persistent storage on first run, which stops the browser evicting it
  under storage pressure, and the weekly backup reminder covers the rest.

**Phase 3 sync** adds a hosted Postgres (Supabase or similar) with the same
table shapes. Every row already has a UUID and a `farmId`, and every write is
append-only or a status change, so sync is a matter of pushing changed rows
rather than redesigning the model.

**Stack**: React + TypeScript, Vite, Dexie, Vite PWA plugin (service worker,
manifest, install prompt), react-i18next for English and Tamil, deployed on
Vercel from this repository.
