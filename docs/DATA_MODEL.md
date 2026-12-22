# Data model

Storage: IndexedDB on the device (via Dexie). All ids are UUIDs. All dates are
ISO `YYYY-MM-DD` strings; timestamps are ISO datetimes. Money is stored as an
integer in the smallest currency unit (paise) to avoid float errors.

```mermaid
erDiagram
    Farm ||--o{ Pen : has
    Pen ||--o{ Animal : houses
    Pen ||--o{ Batch : houses
    Animal ||--o{ Animal : mother_of
    Batch ||--o{ BatchCountEvent : has
    FeedItem ||--o{ FeedPurchase : restocked_by
    FeedItem ||--o{ FeedLog : used_in
    Animal ||--o{ FeedLog : target
    Batch ||--o{ FeedLog : target
    Pen ||--o{ FeedLog : target
    Animal ||--o{ WeightLog : target
    Batch ||--o{ WeightLog : target
    Animal ||--o{ OutputLog : target
    Batch ||--o{ OutputLog : target
    Animal ||--o{ HealthLog : target
    Batch ||--o{ HealthLog : target
    Farm ||--o{ Expense : has
```

## Tables

### Farm

| field           | type                                                    | notes                                                                                                                                                                                                                                                                                                                         |
| --------------- | ------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| id              | string                                                  |                                                                                                                                                                                                                                                                                                                               |
| name            | string                                                  |                                                                                                                                                                                                                                                                                                                               |
| currency        | string                                                  | ISO code, default `INR`                                                                                                                                                                                                                                                                                                       |
| language        | `'en' \| 'ta'`                                          | default `en`                                                                                                                                                                                                                                                                                                                  |
| speciesWeights  | `Record<species, number>`                               | defaults: cow/buffalo 5, goat/sheep 1, chicken/duck/quail 0.05                                                                                                                                                                                                                                                                |
| createdAt       | datetime                                                |                                                                                                                                                                                                                                                                                                                               |
| growthCurves    | `GrowthCurve[]`?                                        | curves typed or edited by the farmer; an entry with a built-in id (`cobb500`, `generic-broiler`) replaces that built-in                                                                                                                                                                                                       |
| marketRates     | `Record<species, { perKgLive: int, enteredOn: date }>`? | buyer's rate per kg live weight (paise) keyed by species (`goat`, `sheep`), with the date it was entered; not indexed, no schema bump. Stale after 30 days. Drives the sell signal (REQUIREMENTS.md item 22).                                                                                                                 |
| keeps           | `'animals' \| 'crops' \| 'both'`?                       | what the farm keeps (item 15). Absent = animals. Decides the tabs, the forms and the cards; synced, so a worker's phone shows what the owner's does.                                                                                                                                                                          |
| note            | `string`?                                               | the owner's note to the workers (docs/REDESIGN.md). Synced, not money; a worker reads it and cannot write it (migration 0018).                                                                                                                                                                                                |
| healthSchedules | `HealthScheduleRow[]`?                                  | per-species health schedule rows `{ id, species, type: vaccine\|deworm\|treatment, name, firstDueDays, basis: birth\|entry\|age, repeatDays? }`; undefined = the built-in defaults in `calc/healthSchedule.ts`, `[]` = none. Not indexed, no schema bump; synced as `farms.health_schedules` jsonb (REQUIREMENTS.md item 25). |

Phase 1 has exactly one farm per phone. Every other table below still carries
a `farmId` (omitted from the field lists for brevity) so that sync and
multi-farm need no migration.

### Sync fields (every table above and below, Dexie schema version 3)

| field     | type      | notes                                                                                                                                                                                                                                  |
| --------- | --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| updatedAt | datetime? | stamped by the Dexie write hooks on every local insert and update (phone clock). A row is "still to be pushed" when it is after `SyncState.lastPushedAt`; rows applied from a pull get the run's start time, so they are never pending |
| deletedAt | datetime? | soft delete. Every `.delete()` in the app became `deletedAt = now`; the snapshot loader hides such rows and the marker syncs to the other phones                                                                                       |
| createdBy | string?   | auth user id that first pushed the row (from the server). A worker may only edit rows with their own id                                                                                                                                |

On the server the same tables exist in snake_case (`supabase/schema.sql`) with
`farm_id`, `created_by`, `updated_at` (server clock) and `deleted_at`. The
field mapping lives in `src/sync/mapping.ts` and is tested against the SQL.
Money fields (`Animal.purchasePrice`, `source`, `exitRatePerKg`, `exitPrice`,
`Batch.purchasePrice`, `BatchCountEvent.price`, `FeedLog.costAtLog`,
`OutputLog.pricePerUnit`, `HealthLog.cost`, `Farm.marketRates`, and the whole
`FeedPurchase` and `Expense` tables) are never present on a worker's phone: the
server strips them and the write hooks drop them. `FeedLog.costAtLog` is
therefore optional; a log without it is priced by `calc/feed.ts` from the
purchases on or before the log date.

### SyncState

| field         | type                             | notes                                                                                                                                                    |
| ------------- | -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| farmId        | string                           | primary key; the one farm this phone follows                                                                                                             |
| lastPulledAt  | datetime \| null                 | `server_time` of the last successful pull; the next pull starts 60 s before it (`PULL_OVERLAP_MS`), re-applying rows harmlessly                          |
| lastPushedAt  | datetime \| null                 | the push cursor (phone clock): the newest `updatedAt` the last push carried, moved after every chunk, and the run's start time once the push is complete |
| role          | `'owner' \| 'worker'`            | cached from `my_farms()`; `useRole()` reads it, `'owner'` when there is no row                                                                           |
| userId        | string?                          | auth user the farm is linked to; sync runs only while that user is signed in                                                                             |
| dirty         | boolean?                         | local changes not yet pushed                                                                                                                             |
| clockOffsetMs | number?                          | server clock minus phone clock, measured around the last pull; added to `updatedAt` to form `client_updated_at`                                          |
| lastSkipped   | `{ table, id, path, reason }[]`? | the first five pulled rows the last run skipped because they failed the row schema (`src/db/schema.ts`); absent when it skipped nothing                  |

### Pen

A pen holds animals; a plot (item 15) holds crops. One table, because they are
one idea: a place whose costs belong to whoever is standing on it.

| field    | type                | notes                                                  |
| -------- | ------------------- | ------------------------------------------------------ |
| id       | string              |                                                        |
| name     | string              |                                                        |
| notes    | string?             |                                                        |
| kind     | `'plot'`?           | absent = a pen (a shed); `'plot'` = a field or a grove |
| area     | number?             | plot only                                              |
| areaUnit | `'acre' \| 'cent'`? | plot only; a cent is a hundredth of an acre            |

### Animal

| field           | type                                                           | notes                                                                                                                                |
| --------------- | -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| id              | string                                                         |                                                                                                                                      |
| tagNo           | string                                                         | unique within farm                                                                                                                   |
| species         | `'goat' \| 'sheep' \| 'cow' \| 'buffalo' \| 'other' \| 'tree'` | `tree` is a palm or fruit tree tagged on its own (item 16)                                                                           |
| breed           | string?                                                        |                                                                                                                                      |
| sex             | `'male' \| 'female'`                                           |                                                                                                                                      |
| dob             | date?                                                          |                                                                                                                                      |
| entryDate       | date                                                           |                                                                                                                                      |
| entryType       | `'purchased' \| 'born' \| 'transferred'`                       |                                                                                                                                      |
| purchasePrice   | int                                                            | 0 when born on farm                                                                                                                  |
| source          | string?                                                        | seller / market                                                                                                                      |
| motherId        | string?                                                        | Animal.id                                                                                                                            |
| penId           | string?                                                        |                                                                                                                                      |
| photo           | blob?                                                          | small, resized on device; in the cloud it is one object per animal in the `photos` bucket, and a backup carries it as text (item 19) |
| photoAt         | date-time?                                                     | when the photo was last set or cleared; synced, so a phone knows it holds an older copy                                              |
| photoSynced     | date-time?                                                     | local only: the photoAt whose photo this phone holds and the cloud has                                                               |
| photoPending    | boolean?                                                       | local only: this phone set or cleared the photo and has not sent it                                                                  |
| notes           | string?                                                        |                                                                                                                                      |
| status          | `'active' \| 'sold' \| 'dead' \| 'transferred'`                |                                                                                                                                      |
| exitDate        | date?                                                          |                                                                                                                                      |
| exitType        | `'live' \| 'meat' \| 'dead' \| 'transferred'`                  |                                                                                                                                      |
| exitWeightKg    | number?                                                        | live or carcass                                                                                                                      |
| exitWeightBasis | `'live' \| 'carcass'`?                                         |                                                                                                                                      |
| exitRatePerKg   | int?                                                           |                                                                                                                                      |
| exitPrice       | int?                                                           | total received; computed from weight × rate when given, editable                                                                     |
| exitNotes       | string?                                                        |                                                                                                                                      |

### Batch

| field            | type                                                  | notes                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ---------------- | ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| id               | string                                                |                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| name             | string                                                | e.g. "Broiler lot 3"                                                                                                                                                                                                                                                                                                                                                                                                            |
| species          | `'chicken' \| 'duck' \| 'quail' \| 'other' \| 'crop'` | `crop` is a season of a crop (item 15)                                                                                                                                                                                                                                                                                                                                                                                          |
| entryDate        | date                                                  |                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| initialCount     | int                                                   |                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| purchasePrice    | int                                                   | total for the lot                                                                                                                                                                                                                                                                                                                                                                                                               |
| penId            | string?                                               |                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| status           | `'active' \| 'closed'`                                |                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| closedDate       | date?                                                 |                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| notes            | string?                                               |                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ageAtArrivalDays | int?                                                  | age of the birds on `entryDate`; default 0                                                                                                                                                                                                                                                                                                                                                                                      |
| growthCurveId    | string?                                               | reference curve to compare against; `none` switches it off; unset means Cobb 500 for chicken and none for other species                                                                                                                                                                                                                                                                                                         |
| kind             | `'flock' \| 'layer' \| 'crop' \| 'grove'`?            | absent = a flock for meat. `layer` is a flock kept for eggs (item 19): judged on eggs against feed, not on weight against a curve. `crop` makes the row a season of a crop (item 15): `entryDate` is the planting date, `penId` the plot, `purchasePrice` the seed and planting, `initialCount` the plants (1 when counted by area). `grove` is a stand of trees (item 16); a grove with `areaPlanted` shares its plot by land. |
| cropTypeId       | string?                                               | crop lot only: the crop it is a season of                                                                                                                                                                                                                                                                                                                                                                                       |
| areaPlanted      | number?                                               | crop lot only                                                                                                                                                                                                                                                                                                                                                                                                                   |
| areaUnit         | `'acre' \| 'cent'`?                                   | crop lot only                                                                                                                                                                                                                                                                                                                                                                                                                   |
| stageDates       | `Record<stage, date>`?                                | crop lot only: the day each of the crop type's named stages was reached                                                                                                                                                                                                                                                                                                                                                         |

Current count is derived: `initialCount + Σ added − Σ died − Σ sold`.
Batch age on a date = `date − entryDate + ageAtArrivalDays`.

A grove reuses it the same way, and the two figures it is read by are deliberately measured over
different spans: **yield per tree a year** is the trailing twelve months divided by the trees that
bear, because a tree's output is seasonal; **cost per nut** is everything the grove has drawn since
the farm started recording it, divided by everything harvested in that time, and leaves out what
the trees cost to plant, because a stand bearing for forty years must not load its establishment
onto this year's nuts. That planting cost stays in profit. `calc/standing.ts` holds both, and ranks
tagged trees weakest first — the sell signal of item 3 with "replace" for "sell".

A crop lot reuses the batch machinery whole: `died` is plants lost, `added` a
second planting, closing the batch ends the season. What it earned is the same
`TargetSummary` every animal and flock gets; `calc/crop.ts` adds only the three
figures a crop farmer asks and an animal farmer does not — how much came off it,
what one unit of that cost to grow, and what the harvest still in store must
fetch for the season to break even.

### CropType

The crops the farm grows (item 15), user-defined like a feed item. Twelve are
seeded as rows the first time a farm says it keeps crops; after that they are
the farmer's own, to rename, re-time or delete, and a crop deleted stays
deleted.

| field      | type                                 | notes                                                                                                                                                                                                          |
| ---------- | ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| id         | string                               |                                                                                                                                                                                                                |
| name       | string                               | unique within the farm, case-insensitive                                                                                                                                                                       |
| nameTa     | string?                              | the name in Tamil; shown when the app is in Tamil, else the typed name                                                                                                                                         |
| shape      | `'season' \| 'standing' \| 'fodder'` | what the farmer picks rather than invents, because it decides the arithmetic: a season is planted and closed (item 15), a standing crop bears for years (item 16), a fodder crop is cut and fed back (item 17) |
| unit       | string                               | the harvest unit: one of kg, nos, bag, bundle, bunch, litre, tonne, quintal, or a word the farmer typed                                                                                                        |
| stages     | `string[]`?                          | optional named stages (sown, transplanted, flowering, harvest); a lot records a date for each                                                                                                                  |
| schedules  | `CropScheduleRow[]`?                 | the crop's calendar: `{ id, kind: 'apply' \| 'harvest', category?, name, firstDueDays, repeatDays? }`, on the same engine as the health schedules of item 25                                                   |
| grades     | `CropGrade[]`?                       | the ways the crop is sold, each with its own unit (`{ id, name, nameTa?, unit }`, item 16); a harvest names one in `OutputLog.grade`                                                                           |
| feedItemId | string?                              | fodder only (item 17): the feed item its cuttings go into. Set on the crop type form, or made and named after the crop the first time one is planted (`src/db/fodder.ts`)                                      |
| notes      | string?                              |                                                                                                                                                                                                                |

An `apply` row is closed by a feed log of an input in its category, on the lot
or on the plot it stands on; a `harvest` row by a harvest log on the lot. Both
are logs the farmer was going to write anyway, so nothing is ticked twice.
`calc/cropSchedule.ts` computes what is due; `calc/crop.ts` computes what a
season cost, what came off it and what the rest must fetch.

### GrowthCurve (embedded in Farm)

| field  | type                 | notes                                                                                            |
| ------ | -------------------- | ------------------------------------------------------------------------------------------------ |
| id     | string               | `cobb500` and `generic-broiler` are built in (constants in `src/calc/growthCurve.ts`)            |
| name   | string               |                                                                                                  |
| points | `GrowthCurvePoint[]` | rows `{ day, weightKg, fcr, mortalityPct }`; `fcr` and `mortalityPct` are cumulative to that day |

Expected values between rows are interpolated linearly. Before the first row the
weight runs from a 0.042 kg day-old chick and mortality from 0; after the last
row the last segment's slope continues. Verdicts: green within 5 % of the curve,
amber 5–15 % behind, red beyond (behind = lighter, more deaths, higher FCR).
Computed on demand, not stored.

### BatchCountEvent

| field         | type                          | notes                                                                                                                                                                |
| ------------- | ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| id            | string                        |                                                                                                                                                                      |
| batchId       | string                        |                                                                                                                                                                      |
| date          | date                          |                                                                                                                                                                      |
| type          | `'died' \| 'sold' \| 'added'` |                                                                                                                                                                      |
| count         | int                           |                                                                                                                                                                      |
| totalWeightKg | number?                       | for sales                                                                                                                                                            |
| price         | int?                          | for a sale, the total received; for an addition, what the birds or plants cost, counted in the batch's purchase price (a season's gaps replanted, item 15 follow-up) |
| notes         | string?                       |                                                                                                                                                                      |

### FeedItem

| field       | type                                                                 | notes                                                                                                                                                    |
| ----------- | -------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| id          | string                                                               |                                                                                                                                                          |
| name        | string                                                               | e.g. "Groundnut cake"                                                                                                                                    |
| unit        | `'kg' \| 'bundle' \| 'litre' \| 'bucket' \| 'mug' \| 'bag' \| 'nos'` | bucket and mug are trough units of a ration                                                                                                              |
| stockQty    | number                                                               | updated by purchases and logs                                                                                                                            |
| costPerUnit | int                                                                  | latest weighted average from purchases                                                                                                                   |
| kind        | `'ration'`?                                                          | a prepared feed (soaked or sprouted grain, item 25); absent for a plain item                                                                             |
| recipe      | `{ feedItemId, dryKg }[]`?                                           | ration only: dry kg of each ingredient (a kg feed item) in one prepared batch                                                                            |
| yieldWetKg  | number?                                                              | ration only: wet kg one batch yields                                                                                                                     |
| unitWetKg   | number?                                                              | ration only: wet kg of one bucket or mug (1 when the unit is kg)                                                                                         |
| category    | `InputCategory`?                                                     | `feed` (absent), `fertilizer`, `manure`, `pesticide`, `seed`, `fuel`, `water` (item 15). A crop input is bought, stocked and applied exactly as feed is. |

A ration's feed logs stay in trough units; `calc/ration.ts` derives the dry-equivalent kg, the ingredient stock deductions and the cost from the ingredients' purchases. None of the four fields is money, so workers receive them. They are not indexed (no Dexie version bump); the cloud columns are added by `supabase/migrations/0002_rations.sql`.

### FeedPurchase

| field      | type   | notes |
| ---------- | ------ | ----- |
| id         | string |       |
| feedItemId | string |       |
| date       | date   |       |
| qty        | number |       |
| totalCost  | int    |       |

### FeedLog

| field      | type                               | notes                                                                                                                                                                                                                                      |
| ---------- | ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| id         | string                             |                                                                                                                                                                                                                                            |
| date       | date                               |                                                                                                                                                                                                                                            |
| session    | `'morning' \| 'noon' \| 'evening'` |                                                                                                                                                                                                                                            |
| feedItemId | string                             |                                                                                                                                                                                                                                            |
| qty        | number                             |                                                                                                                                                                                                                                            |
| costAtLog  | int?                               | qty × cost per unit at time of logging; missing when logged on a worker's phone, and read as missing when 0, so the owner's phone prices it from the purchases on or before the log date; a corrected log that was unpriced stays unpriced |
| targetType | `'animal' \| 'batch' \| 'pen'`     |                                                                                                                                                                                                                                            |
| targetId   | string                             |                                                                                                                                                                                                                                            |
| wasted     | boolean?                           | spoiled or thrown away (migration 0014): draws the stock and charges the pen's occupants as feed would, but counts for nothing in an FCR                                                                                                   |

### WeightLog

| field      | type                    | notes                                |
| ---------- | ----------------------- | ------------------------------------ |
| id         | string                  |                                      |
| date       | date                    |                                      |
| targetType | `'animal' \| 'batch'`   |                                      |
| targetId   | string                  |                                      |
| weightKg   | number                  | for a batch, the average of a sample |
| method     | `'scale' \| 'estimate'` |                                      |
| sampleSize | int?                    | batches only                         |

### OutputLog

| field        | type                                                   | notes                                                                                                                                                                                                   |
| ------------ | ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| id           | string                                                 |                                                                                                                                                                                                         |
| date         | date                                                   |                                                                                                                                                                                                         |
| session      | `'morning' \| 'evening'`?                              | milk                                                                                                                                                                                                    |
| targetType   | `'animal' \| 'batch'`                                  |                                                                                                                                                                                                         |
| targetId     | string                                                 |                                                                                                                                                                                                         |
| type         | `'milk' \| 'eggs' \| 'manure' \| 'other' \| 'harvest'` | `harvest` is what came off a crop (item 15)                                                                                                                                                             |
| qty          | number                                                 |                                                                                                                                                                                                         |
| unit         | string                                                 | `litre`, `count` or `kg` for milk, eggs and manure; a harvest carries its crop type's unit, which may be a word the farmer typed, so this is an open string. `src/lib/units.ts` turns one into a label. |
| pricePerUnit | int?                                                   |                                                                                                                                                                                                         |
| disposition  | `'sold' \| 'home' \| 'fed_back' \| 'stored'`           | only `sold` counts as revenue; `stored` is harvest in the barn, which is what a season's break-even price is asked about; `fed_back` on a fodder lot is grass that became feed (see _Grown feed_ below) |

### HealthLog

| field       | type                                                | notes |
| ----------- | --------------------------------------------------- | ----- |
| id          | string                                              |       |
| date        | date                                                |       |
| targetType  | `'animal' \| 'batch' \| 'pen'`                      |       |
| targetId    | string                                              |       |
| type        | `'vaccine' \| 'deworm' \| 'treatment' \| 'checkup'` |       |
| name        | string                                              |       |
| cost        | int                                                 |       |
| nextDueDate | date?                                               |       |
| notes       | string?                                             |       |

### Expense

| field       | type                                                        | notes                                                                                  |
| ----------- | ----------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| id          | string                                                      |                                                                                        |
| targetType  | `'farm' \| 'pen' \| 'animal' \| 'batch'`                    | `farm` means shared and split by weighted head-days; anything else is charged directly |
| targetId    | string?                                                     | empty when `farm`                                                                      |
| category    | `'labour' \| 'electricity' \| 'rent' \| 'water' \| 'other'` |                                                                                        |
| amount      | int                                                         |                                                                                        |
| periodStart | date                                                        |                                                                                        |
| periodEnd   | date                                                        |                                                                                        |
| notes       | string?                                                     |                                                                                        |

### Breeding

| field        | type                                     | notes                                                          |
| ------------ | ---------------------------------------- | -------------------------------------------------------------- |
| id           | string                                   |                                                                |
| motherId     | string                                   | Animal.id                                                      |
| sireId       | string?                                  | Animal.id when the sire is on the farm                         |
| sireNote     | string?                                  | free text otherwise                                            |
| matingDate   | date?                                    |                                                                |
| expectedDate | date?                                    | suggested from species gestation, editable                     |
| status       | `'expecting' \| 'delivered' \| 'failed'` |                                                                |
| birthDate    | date?                                    |                                                                |
| bornAlive    | int?                                     | each becomes an Animal with `entryType: 'born'` and `motherId` |
| stillborn    | int?                                     |                                                                |
| notes        | string?                                  |                                                                |

### PenMove

| field      | type                  | notes               |
| ---------- | --------------------- | ------------------- |
| id         | string                |                     |
| targetType | `'animal' \| 'batch'` |                     |
| targetId   | string                |                     |
| date       | date                  |                     |
| fromPenId  | string?               | pen before the move |
| penId      | string?               | pen after the move  |

The pen a target was in on a date is the latest move on or before that date; before the first move it is that move's `fromPenId`; with no moves it is the current `penId` on the row.

### Product (item 22)

| field                         | type   | notes                                                                             |
| ----------------------------- | ------ | --------------------------------------------------------------------------------- |
| name, nameTa?                 | string | named once on the farm                                                            |
| unit                          | string | a harvest unit or a typed word                                                    |
| rawType                       | string | `milk`, `eggs`, `harvest`, `manure`, `other` or `product`: what it is made from   |
| rawCropTypeId?, rawProductId? | string | which crop, or which product; never made from itself, directly or through another |
| keepsDays?                    | int    | shelf life; older stock reads "Sell today"                                        |
| salePrice?, rawPrice?         | int    | money, per unit, each with the date it was entered (`salePriceOn`, `rawPriceOn`)  |

### ProductLog (item 22)

| field         | type     | notes                                                                              |
| ------------- | -------- | ---------------------------------------------------------------------------------- |
| date          | date     |                                                                                    |
| productId     | string   |                                                                                    |
| type          | string   | `made`, `sold`, `home`, `spoiled`                                                  |
| qty           | number   | in the product's unit                                                              |
| inputs?       | object[] | `made` only: `{ id, kind: own, bought, stock, cost or product, qty?, unit?, ... }` |
| inputCosts?   | object   | money, `made` only: input id to paise, for `bought` and `cost`                     |
| byProducts?   | object[] | `made` only: `{ label, qty, unit }`, a note                                        |
| pricePerUnit? | int      | money, `sold` only                                                                 |
| notes?        | string   |                                                                                    |

`Farm.makesProducts` (absent = false) turns products on. Money is in the four fields marked
and nowhere else. Nothing derived is stored: stock, average cost, batch cost and against raw
are worked out by `src/calc/products.ts`. Indexes (Dexie version 5): `products: id, farmId`;
`productLogs: id, farmId, productId, date`. The write path is `src/db/products.ts`.

## Write path

Every write from a screen goes through one module per table in `src/db/`
(backlog item 11). Screens keep their forms and messages; the module owns the
validation and the rules, returns `{ ok: true, id }` or `{ ok: false, reason }`
instead of throwing, and is single-flight: a second identical call while the
first is still running shares its promise, so a double tap writes one row.
`updatedAt`, `createdBy` and the worker money stripping stay in the Dexie hooks
(`db.ts`); the modules never duplicate them. Deletes are soft (`deletedAt`).
`src/db/writePath.test.ts` scans `src/pages` and `src/components` and fails on
any `db.<table>.add/put/update/delete/bulk*`, `db.table(`, `db.transaction(` or
`softDelete(`; demo and seed loaders inside `src/db` keep their bulk writes.

| module         | functions                                                                                                                                                                                                              | rules it owns                                                                                                                                                                                                                                           |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `farm.ts`      | `createFarm`, `saveFarmSettings(db, role, farmId, changes)`, `saveHealthScheduleRow` / `deleteHealthScheduleRow` / `resetHealthSchedules`, `saveGrowthCurve` / `deleteGrowthCurve`, `saveMarketRate`, `farmChangesFor` | farm name required; a worker's save is filtered to the language (`forbidden` when nothing is left); a schedule row needs a name and a first due day ≥ 0, repeat 0 = once; a curve needs one valid point; a rate must be > 0                             |
| `pens.ts`      | `savePen`, `deletePen`, `findDuplicatePen`, `penOccupants`                                                                                                                                                             | name required and unique in the farm (case-insensitive); delete refused (`in_use`) while an active animal or batch is in the pen                                                                                                                        |
| `animals.ts`   | `saveAnimal`, `exitAnimal`, `deleteAnimal`, `findDuplicateTag`, `statusForExit`                                                                                                                                        | tag and entry date required; tag unique in the farm (case-insensitive); the form never touches status or exit fields; a born animal has purchase price 0; exit only from `active`                                                                       |
| `batches.ts`   | `saveBatch`, `closeBatch`, `reopenBatch`, `deleteBatch`                                                                                                                                                                | name, count > 0 and entry date required; the form never changes status or closed date (closed batch immutability); close only an active batch, reopen only a closed one                                                                                 |
| `breedings.ts` | `saveMating`, `recordBirth`, `markBreedingFailed`, `expectingOf`, `findDuplicateKid`                                                                                                                                   | one expecting pregnancy per mother; a birth writes the kids (as `born` animals) and the delivery in one transaction, refused (`duplicate`) when a kid tag is empty, on the farm already or repeated in the litter; only an expecting pregnancy can fail |
| `feedItems.ts` | `saveFeedItem`, `deleteFeedItem`, `findDuplicateFeedItem`, `rationComplete`, `feedItemInUse`                                                                                                                           | name required and unique in the farm (case-insensitive); a ration needs an ingredient, a batch yield and a unit weight; delete refused (`in_use`) while a live ration recipe, feed log or purchase references the item                                  |
| `purchases.ts` | `saveFeedPurchase`, `deleteFeedPurchase`                                                                                                                                                                               | feed item, date and quantity > 0 required                                                                                                                                                                                                               |
| `expenses.ts`  | `saveExpense`, `deleteExpense`                                                                                                                                                                                         | amount > 0 and both dates required; `period` when the end is before the start; a direct charge needs a target id, a farm charge never keeps one                                                                                                         |
| `logs.ts`      | `saveFeedLog`, `saveWeightLog`, `saveOutputLog`, `saveHealthLog`, `saveBatchEvent`, `savePenMove`, `deleteLog`, `findDuplicate*`, `canEditLog`, `canDeleteLog`                                                         | duplicate detection per log type, worker edit and delete permission, pen move keeps the target's current pen in step (item 6)                                                                                                                           |

Shared pieces live in `writePath.ts` (`singleFlight`, `keyOf`, `markDeleted`,
the `SaveResult` / `DeleteResult` types). Screens map a reason to the message
they already had: `required` → `common.required`, `duplicate` →
`animals.tagExists` (also reused for a pen or feed item name), the farm helpers
to `schedule.needName` / `onTrack.needRow`.

## Head-days

Head-days for a target over a period = number of days the target was on the
farm in that period × head count (1 for an animal, current count for a batch on
each day). Weighted head-days = head-days × `Farm.speciesWeights[species]`.
Farm-wide expenses are split in proportion to weighted head-days. See
REQUIREMENTS.md section 7 for a worked example. Computed on demand, not stored.

## What a crop counts as when a cost is shared

A shared cost is split by head-days for animals and by **acre-days** for a crop
lot (`costShareOn` / `costShareDays` in `src/calc/headcount.ts`). Twenty
thousand groundnut plants and two hundred brinjal on one field are not in a
hundred to one relationship; their areas are. A lot planted without an area
counts as one, so two such lots on a plot split its costs evenly rather than
not at all.

A grove and a tagged tree share a plot by **palm-days**: a grove's head count is its trees and a
tagged tree's is one, so they fall through to the same rule the animals use and needed no code of
their own. That is what a farmer means when two groves stand on one plot and the water bill
arrives.

A **farm-wide** expense goes to the animals, and to the crops only when there
are no animals to carry it: a goat's head-days and a groundnut's acres are not
the same unit, so dividing wages between them by one number would be a guess
dressed up as a figure. A mixed farm that wants a crop to carry part of a bill
charges that expense to the plot or to the crop, which the expense form offers.

## Shapes with a verdict

A goat (item 21 of the requirements), a laying flock and a dairy animal (item 19) are all judged the same way: what they gave over a window against the feed
they ate, paying above 1.2×, break-even between, costing below (`verdictFor` in
`src/calc/sellSignal.ts`). `src/calc/layers.ts` reads a `kind: 'layer'` batch
over 28 days of hen-days; `src/calc/dairy.ts` reads a cow or buffalo, or any
animal with milk logged, over 28 days, with the lactation counted from the last
delivered breeding. `src/calc/decisions.ts` ranks animals by seller and breed,
pens by gain per rupee, and raises the month's money alerts, all over rows that
already exist.

## Grown feed

A harvest logged `fed_back` on a lot of a fodder crop is feed the farm did not
buy (item 17). Nothing is stored for it: on the owner's phone `computeFarm`
prices the farm once to cost every lot, then turns each such cutting into a
`FeedPurchase` of the crop's feed item, dated the day it was cut, at the lot's
lifetime cost per kilo (planting, inputs, treatments, its expenses and its
share of shared ones, over every cutting fed or sold), and prices the farm
again with those purchases added (`src/calc/fodder.ts`, `FarmSummary.grownPurchases`).
The purchase ids are `grown:<harvest id>` so they can never collide with a row.
A feed log of a grown item is written without `costAtLog`, so a bill that
arrives later reprices the grass already fed; a worker's phone, which holds no
costs, derives purchases of ₹0 and shows none of it. Stock counts the fed-back
kilos as bought ones (`FeedTotals.grownQty`, streamed like the rest), and the
Feed screen shows grown beside bought, each at its own price.

## Pen feed allocation

A pen-level feed log on a date is split across every target that was in that pen
on that date (per PenMove history) in proportion to head count. Animals count as 1 each; a batch counts
as its current count. A later phase can add a species weight factor (for
example one cow ≈ 6 goats) as a farm setting.

## Indexes

- SyncState: `farmId` (primary key)

- Animal: `tagNo`, `status`, `penId`
- Batch: `status`, `penId`
- FeedLog / WeightLog / OutputLog / HealthLog: `[targetType+targetId]`, `date`
- FeedPurchase: `feedItemId`
- Expense: `periodStart`, `[targetType+targetId]`
- HealthLog: also `nextDueDate`
- Breeding: `motherId`, `status`, `expectedDate`
- PenMove: `date`, `[targetType+targetId]`
- Every table: `farmId`

## Row schemas and the boundaries they guard

`src/db/schema.ts` declares one valibot schema per table above, plus the backup
file. Each is asserted at the type level to infer exactly its row type from
`types.ts` with the money fields optional (a worker's phone never holds them),
so a field added to a type without a schema line fails `tsc`. Ids are non-empty
strings, plain dates must be `YYYY-MM-DD`, the sync stamps and `createdAt` must
be ISO date-times, enums are the literal sets of `types.ts`. Unknown keys are
stripped, never refused. Two boundaries use them: a backup file is checked whole
before `importBackup` writes anything (a bad value refuses the file with the
path, `tables.animals[3].entryDate`), and every pulled cloud row is checked
after mapping in the sync engine (a bad row is skipped, counted, and its
`{ table, id, path }` kept in `SyncState.lastSkipped`). Details in
docs/SYNC_DESIGN.md under "Validation at the boundaries".
