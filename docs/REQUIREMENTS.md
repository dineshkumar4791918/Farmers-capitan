# Farmers Captain – Requirements

A mobile-first app for small livestock farms (goats, sheep, chickens, cows and
buffalo) that answers one question per animal or flock: **is it making money?**

## 1. Decisions taken

| Topic | Decision | Why |
|---|---|---|
| Platform | Mobile-first installable web app (PWA). Wrap with Capacitor later if a Play Store listing is wanted. | One codebase, runs on any phone, can be installed to the home screen, and can be built and tested without an emulator. |
| Offline | Required from day one. All data lives on the phone; cloud sync is a later phase. | Sheds rarely have a signal. |
| First species | Goats first, with the batch model built in so chickens are an easy second. | Goats need individual tracking; chickens need batch tracking. Building both record types now avoids a rewrite. |
| Users | One farm per install in phase 1. Accounts and multi-farm sync in a later phase. | No backend needed to ship something useful. |
| Shared cost rule | Per head per day by default. Configurable per farm. | Simple, explainable to a farmer, and fair across species when combined with a species weight factor later. |
| Units and money | kg, litres, and a currency chosen at farm setup (default INR). | Indian small-farm context. UI strings kept in one file so Tamil and other languages can be added. |

## 2. Core concepts

- **Animal** – one individually tagged animal (goat, sheep, cow, buffalo).
- **Batch** – a group tracked by count, not by individual (broiler chicks, layers). Has an initial count, and count events for deaths, sales and additions.
- **Pen** – a physical housing group. Feed is often given per pen and divided across the animals living in it.
- **Target** – anything a log can point at: an animal, a batch, or a pen.

## 3. Features by phase

### Phase 1 – the ledger

1. **Farm setup**: name, currency, shared-cost rule.
2. **Pens**: create, rename, move animals between pens.
3. **Animal registry**: tag, species, breed, sex, date of birth, entry date, entry type (purchased / born on farm / transferred), purchase price, source, mother, pen, photo, notes.
4. **Batch registry**: name, species, entry date, initial count, total purchase price, pen. Count events: died, sold, added.
5. **Feed inventory**: feed items with stock and cost per unit, updated by purchases.
6. **Feed log**: date, session (morning / noon / evening), feed item, quantity, target. Cost is captured at logging time from the current cost per unit. "Repeat yesterday" shortcut.
7. **Weight log**: date, weight, method (scale / girth estimate). Batches record an average sample weight.
8. **Exit**: sold live, sold for meat, died, transferred. Meat sale records live weight and rate per kg, or carcass weight and rate. Death writes the animal off.
9. **Shared expenses**: labour, electricity, rent, other. Entered per period and spread across head-days.
10. **Animal and batch summary**: days on farm, total feed given and feed cost, weight gained, average daily gain, feed conversion ratio, revenue, cost, profit so far.
11. **Farm dashboard**: head count, today's feed entered or not, profit to date, best and worst animals.

### Phase 2 – outputs and health

12. **Output log**: milk per session, eggs per day, manure, other. Quantity, unit, price, whether sold or consumed at home.
13. **Health log**: vaccination, deworming, treatment. Cost and next due date, with a due-today list on the dashboard.
14. **Breeding**: kidding / calving records that create new animals linked to the mother.

### Phase 3 – insight and sharing

15. Reports and charts: weight curves, profit per animal ranking, monthly cash flow.
16. Export to CSV / spreadsheet.
17. Cloud backup and sync, accounts, multiple farms, farm workers with limited access.

## 4. Formulas

Notation: `today` is replaced by `exitDate` once the animal has left.

- **Days on farm** = `(exitDate ?? today) − entryDate`
- **Direct feed cost** = Σ feed logs pointing at this animal or batch, using the cost per unit at the time of logging
- **Pen feed share** = for each pen-level feed log, `log.cost × (this target's head count in the pen ÷ total head count in the pen on that date)`
- **Feed cost** = direct feed cost + pen feed share
- **Weight gained** = last weight − first weight
- **Average daily gain (ADG)** = weight gained ÷ days between first and last weighing
- **Feed conversion ratio (FCR)** = total feed kg ÷ weight gained (lower is better)
- **Shared cost share** = Σ over expense periods of `expense.amount × (this target's head-days in the period ÷ farm head-days in the period)`
- **Health cost** = Σ health logs pointing at this target
- **Cost to date** = purchase price + feed cost + health cost + shared cost share
- **Revenue to date** = Σ sold outputs + exit sale price
- **Profit to date** = revenue to date − cost to date
- **Batch extras**: mortality % = deaths ÷ initial count; cost per head = cost to date ÷ current count; live weight estimate = current count × average sample weight

Born-on-farm animals start with purchase price 0. Their mother's feed during pregnancy stays with the mother; this is a known simplification.

## 5. Caveats that shaped the design

- Individual and batch records are separate types that share the same log tables through a polymorphic target.
- Feed logging must be possible at pen level or the per-animal numbers will never be filled in.
- Shared cost allocation is a policy, not a fact. The app shows it separately from direct costs so a farmer can see both.
- Weights may be estimates. The method is stored so estimated and measured weights can be told apart.
- Every daily action (feed, milk) must be doable in three taps or fewer from the home screen, or the app will not be used.
- Deleting an animal is never allowed once it has logs; it is exited instead, so history stays intact.

## 6. Non-functional

- Works fully offline; data stored on device (IndexedDB). No login in phase 1.
- Loads in under 3 seconds on a low-end Android phone on 3G after first visit.
- Touch targets at least 44 px; usable one-handed on a 360 px wide screen.
- All user-facing text in one translation file.
- Export/backup of the whole database to a file from day one, so no farmer loses data when changing phones.
