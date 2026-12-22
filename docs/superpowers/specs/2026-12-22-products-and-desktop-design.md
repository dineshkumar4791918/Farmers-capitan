# Products made on the farm, and a desktop layout

Design, 2026-12-22. Approved by the owner 2026-12-22. Part A (item 21)
and Part B (item 22) are built. Where the build differs from this design,
`docs/PRODUCT_PLAN.md` says how.

Mockup the owner approved: https://claude.ai/artifact/2aG2X1Rv1RqawxDRrtcFWw
(three phone screens, two desktop screens, sample figures).

This is two pieces of work that ship separately, in this order:

- **Part A, item 21: the adaptive layout.** The same app on a laptop.
- **Part B, item 22: products.** What the farm makes from what it produces.

Each becomes its own entry in `docs/PRODUCT_PLAN.md` with the done line below,
one branch each, as the working agreement there says.

## Why

The owner wants the app to follow value-added products: paneer, ghee and curd
from milk; copra and oil from the grove; compost; and later meat. Today the
ledger stops at the farm gate. A raw output is one `OutputLog` whose fate is
picked when it is logged (`sold`, `home`, `fed_back`, `stored`), and nothing
can be made from it.

A competitor's flyer (a custom-software shop selling "Cow Farm & Milk Product
Management Software") lists products, stock, sales, billing and staff. Their
website shows only milk-booth billing; they have no farm ledger. The edge this
app has, and they cannot copy, is that it knows what a litre of milk cost to
produce. So a product here answers a decision, as D1 to D3 do:

> **D4. Is it worth making?** What did a kilo of this product cost me, what
> must it sell for, and did making it earn more than selling the raw output?

The owner also asked for a desktop version. Product costing now, and billing
and dues later, are desk work with many rows. Today the stylesheet has no
width breakpoint at all: every page is capped at 640 px, so a laptop shows a
phone column in an empty window.

## The whole road, so this stage is read in context

The owner answered "all of it" to sources (own and bought-in), products (milk,
coconut, meat and eggs, manure and crop goods), buyers (households, shops,
walk-in, one bulk buyer) and needs (costing, stock, billing). That is four
projects, agreed in this order:

1. **Making** (Part B here): products, batches, stock, cost, a plain sale.
2. **Selling**: a buyer list, selling stored raw harvest in part, bulk rates.
3. **Customers, bills, dues**: delivery rounds, monthly bills, payments in.
4. **Suppliers**: farmers bought from, fat-based milk rates, payments out.

Left out for now: staff commission, running a collection centre.

## Goals

- Part A: every existing screen is usable and looks intended at 1440 x 900,
  with no change to how it works on a phone.
- Part B: an owner defines a product, a worker records a batch in under a
  minute, and the owner sees cost per unit, break-even and "against raw".
- Both: offline first, English and Tamil, light and dark, and a worker never
  receives a price. These are existing rules and stay rules.

## Non-goals

- A buyer or customer record, bills, dues, delivery rounds (stages 2 and 3).
- A supplier record or payments owed (stage 4). Bought-in raw material is a
  quantity and what was paid, nothing more.
- Slaughter and dressed meat. Turning an animal or birds into meat is an
  exit, not an output, and needs its own design. See "Calls made" below.
- Desktop-only features, or a second set of screens for desktop.
- A layout tuned for tablets. Between phone and desktop widths the phone
  layout simply has more room.

## Anti-goals

- The flyer: eight shallow modules. Each stage must answer a decision.
- A cost that is a guess presented as a figure. Where a cost cannot be worked
  out, the screen says what is missing and shows no number.
- Blocking a save because stock does not reconcile. Logs arrive late and
  back-dated; the app reports a mismatch and never refuses the entry.
- Any change to what an existing figure means on a farm that makes no
  products. On one that does, an animal's profit and the feed stock still
  read as today; the one deliberate change is a season's harvest in store,
  which no longer counts what went into a product (below).

## Constraints found in the code

- Data lives on each device (Dexie, `src/db/db.ts`). A laptop and a phone
  share a farm only through cloud sync, so sync is in practice required for
  anyone using both. No change to sync is needed for that; the Welcome and
  Cloud screens already cover sign-in.
- Every synced table costs: a migration, `supabase/schema.sql`,
  `functions.sql`, `src/sync/contract.ts`, `mapping.ts`, the fake server, the
  valibot schema, the PGlite tests. So the model below uses two tables.
- Money is whole-column on the server (`MONEY_COLUMNS`): a column is either
  stripped for a worker or it is not. Money cannot hide inside a JSON column
  a worker also receives.
- Screens read a 120-day window of log tables; lifetime figures read history
  themselves, and `src/db/scale.test.ts` fails the build otherwise.
- Derived figures are never stored (feed stock, grown fodder purchases).
- The tab bar has five slots and all five are used.
- Browser tests run only at 360 x 740.

---

## Part A: the adaptive layout (item 21)

### Approaches considered

1. **Widen only.** A side rail for the tab bar, cards flowing into columns.
   Cheap, but still phone screens made bigger, with no tables.
2. **Adaptive layout.** One set of routes and components; the shell changes
   by width. **Chosen by the owner.**
3. **A separate office app.** Best fit per screen, but two interfaces to
   build, test and translate for one developer.

### What changes

One breakpoint: **wide** is a viewport of 900 px or more. Below it nothing
changes.

**Shell.** On wide, the bottom tab bar is replaced by a side navigation on
the left: the farm name and role, a Log button, then Home, Farm, Feed and
inputs, Expenses, Reports, Cloud, Settings. (Part B adds Products.) The items
are the routes that exist today; nothing new is reachable. The content area
sits to the right, up to about 1200 px wide.

**Pages.** The 640 px cap on `.page` lifts on wide. Cards arrange in a grid
rather than a single column. Home on wide follows the mockup: the header
figures as a row of tiles, the round on the left, stock on the right.

**List and detail.** On wide, Animals, Crops and Feed show the list on the
left and the chosen item on the right, using the routes that exist
(`/animals` and `/animals/:id`). With nothing chosen the right side shows the
first item. On a phone they remain two screens.

**Sheets.** A bottom sheet becomes a centred dialog (about 560 px) on wide.
The keyboard handling in `src/lib/viewport.ts` applies to the phone only.

**Full-screen forms.** On wide they keep their 640 px column, centred, with
the side navigation still visible. The sticky Save bar stays.

**Reports.** On wide, the profit ranking and the cash flow also show as plain
tables, beside the charts. CSV export is unchanged.

**Pointer and keyboard.** Hover states on rows and buttons. Enter saves a
form or sheet, Escape closes a sheet. Visible focus on everything reachable
by Tab.

**The Farm tab, on every width.** On a farm that keeps both animals and
crops, the Animals and Crops tabs become one **Farm** tab with a two-way
switch, and the freed slot returns Feed to the tab bar. A farm that keeps
only animals or only crops sees no change. Routes do not change.

### Done when

At 1440 x 900 every route shows the side navigation and no tab bar, no page
is a 640 px column except a form, Animals shows list and detail together, a
sheet opens as a dialog and closes on Escape, and Reports shows a table; at
360 x 740 every existing browser test passes unchanged, except the one
assertion in `e2e/crops.spec.ts` that names a mixed farm's five tabs, which
is updated for the Farm tab; a new Playwright
project at 1440 x 900 covers Home, Animals, Log, Feed, Reports and a form, in
both languages and both themes; a farm that keeps both shows a Farm tab on
the phone with Feed back in the bar.

### Left to the builder

The grid columns per page, the exact width of the side navigation, whether
list and detail is a layout route or a CSS arrangement, and how the 2,411
line `src/styles.css` is organised to take the wide rules.

---

## Part B: products (item 22)

### Approaches considered

1. **A batch of product is a `Batch`**, as a crop lot is. Fits the house
   pattern, but a `Batch` has one pen, a head count and a life; a batch of
   paneer has many inputs from many animals and is over in an hour. The
   reuse that made crops cheap would here bend every batch screen.
2. **A product is a `FeedItem` and making it is a ration.** The ration
   machinery already turns ingredients into something else. But a ration is
   a fixed recipe whose cost flows to animals; a product's cost must stop at
   the product and meet a selling price.
3. **Two new tables: products, and a product log.** A catalogue the farmer
   defines, as crop types are, and one log table where a row is "made",
   "sold", "used at home" or "spoiled", as `output_logs` and `batch_events`
   already work. **Chosen** (the builder's call, handed over by the owner):
   it is the smallest model that does not distort an existing one.

### The model

**`products`** (owner writes; workers read all but the money):

| field                    | notes                                                                                                    |
| ------------------------ | -------------------------------------------------------------------------------------------------------- |
| id, farmId, name, nameTa | as `CropType`                                                                                            |
| unit                     | what it is counted in: one of `HARVEST_UNITS` or a typed word                                            |
| rawType                  | what it is mainly made from: `milk`, `eggs`, `harvest`, `manure`, `other`, or `product`                  |
| rawCropTypeId            | when `rawType` is `harvest`: which crop                                                                  |
| rawProductId             | when `rawType` is `product`: which product (oil from copra)                                              |
| keepsDays                | optional shelf life; drives the "sell today" warning                                                     |
| salePrice                | **money.** What a unit sells for, with `salePriceOn`                                                     |
| rawPrice                 | **money.** What a unit of the raw output would sell for instead, with `rawPriceOn`. Drives "against raw" |
| sync fields              | `updatedAt`, `deletedAt`, `createdBy`                                                                    |

**`product_logs`** (workers may add, and edit their own):

| field                       | notes                                                                            |
| --------------------------- | -------------------------------------------------------------------------------- |
| id, farmId, date, productId |                                                                                  |
| type                        | `made`, `sold`, `home`, `spoiled`                                                |
| qty                         | in the product's unit                                                            |
| inputs                      | `made` only. What went in, without money (below). Not indexed                    |
| inputCosts                  | **money.** `made` only. `{ [inputId]: paise }` for the inputs that carry a price |
| byProducts                  | `made` only, optional: `{ label, qty, unit }[]`, a note of what else came out    |
| pricePerUnit                | **money.** `sold` only                                                           |
| notes                       |                                                                                  |
| sync fields                 |                                                                                  |

An **input** is `{ id, kind, qty?, unit?, ... }` and has five kinds:

- `own`: the farm's own raw output, by quantity. Its price is worked out, not
  stored (see costing).
- `bought`: raw material bought in. Quantity, a free-text "from", and what
  was paid in `inputCosts`.
- `stock`: a feed item or input from the Feed screen (salt, firewood,
  packaging). Carries `feedItemId` and a quantity; it draws that stock and is
  priced by the feed coster, as a feed log is.
- `cost`: money with a label and no quantity (labour, fuel, a hired press).
  The amount is in `inputCosts`.
- `product`: another product, by `productId` and quantity (copra into oil).
  It draws that product's stock.

Money lives in its own columns (`salePrice`, `rawPrice`, `inputCosts`,
`pricePerUnit`) so the server's whole-column rule strips it for a worker, and
`LOCAL_MONEY_FIELDS` drops it on a worker's phone.

**`farms.makesProducts`** (boolean, synced, absent means false): turns the
feature on. Set in Setup and Settings.

**Milk and eggs can be kept.** The output sheet for milk, eggs and manure
gains the choice harvest already has: **For products** (the existing
disposition `stored`). No new disposition value.

### What is worked out, never stored

All on the owner's phone, in a new `src/calc/products.ts`, tested like the
rest of `src/calc`.

**Stock of a product** is a running quantity and a running value, kept the
way the feed coster keeps a feed item: every `made` adds its quantity and its
cost; every `sold`, `home`, `spoiled` and every later batch that drew it as a
`product` input takes quantity out at the average cost per unit at that
moment. One rule, used everywhere a product's cost per unit is asked for.

**Cost of a batch** = the sum of its inputs:

- `bought` and `cost`: the amount in `inputCosts`.
- `stock`: quantity x the feed coster's price on that date.
- `product`: quantity x that product's average cost per unit on that date.
- `own`: quantity x **what the raw output cost to produce**:
  - milk and eggs: over the 28 days ending on the batch date, the cost of
    keeping the herd or flock (feed as `allocateFeed` shares it, health
    costs, expenses charged to them and their share of shared expenses, all
    within the window) divided by what it gave in the window. The purchase
    price of an animal is not in it: a cow is not used up by a litre of
    milk. "The herd" is the whole dairy herd, dry cows and heifers
    included, as the owner decided (end of this document). Milk of every
    species is pooled; so are eggs.
  - manure: nothing. Manure is what is left over from keeping animals for
    milk, eggs or meat, and those already carry the keeping cost; charging
    it again would count the same rupees twice. Compost costs what was added
    to make it.
  - harvest: the season's `costPerUnit` (`src/calc/crop.ts`) or the grove
    year's cost per nut (`src/calc/standing.ts`), for the product's crop,
    averaged across the lots that harvested in the last 365 days, weighted
    by what each harvested. A fodder crop cannot be a product's raw material
    in this stage.

**Cost per unit** of a batch = batch cost / quantity made. Of a product: the
running average above. **Break-even price** = cost per unit. **Margin** =
sale price less cost per unit.

**Against raw**, for one batch, is the extra money from making rather than
selling the farm's own raw output:

    quantity made x the product's sale price
    less every input that is not the own raw output (bought, stock, cost, product)
    less own raw quantity x raw price

"Own raw" is the `own` inputs of the product's `rawType` only; bought-in
material is not part of the comparison, because it would not have been
bought. What the own raw cost to produce is on both sides and cancels, so
this figure needs no feed logs and is shown even when the batch's cost is
incomplete. It uses the product's listed sale price, not what was later
received, and ignores spoilage: it is the answer on the day of making. For
the mockup's batch it is 7.5 x 380 - (420 + 60 + 190) - 40 x 45 = Rs 380.
(The mockup, drawn before this rule was fixed, shows Rs 350.) Shown only when
the product has both prices.

**The oldest stock on hand**, for the `keepsDays` warning, takes quantities
out first-in-first-out: the made date of the oldest batch not yet fully taken
out. This is for age only, never for cost.

**When a cost cannot be worked out** (no feed logged in the window, a bought
input with no amount, a worker's phone): the batch shows its quantities and
"cost incomplete" with what is missing. No figure, no zero.

**Raw on hand**, as a hint only: output logged "For products", less what
batches recorded as `own` input, as a running balance that never goes below
zero. For milk and eggs the balance looks back two days, because older milk
is not there to be used; for a harvest it looks back over the loaded window.
Shown on the Make form ("52 L logged, 12 L sold, 40 L left"), and it is what
puts "kept for products, not yet used" on Home. A batch that uses more than
was logged still saves, with a note.

**Which screens can show a cost.** The cost of own raw output needs feed
logs before the batch, and a harvest's needs up to a year of the crop. So
the product page, the Make form's result card and Reports read the history
they need themselves and say so while it loads, as the animal page and
Reports do today; `scale.test.ts` gains a ceiling for them. Home and the
Products list work from the loaded window: quantities always, "against raw"
always (it needs no history), cost per unit when every batch on hand falls
inside the window and otherwise a dash.

### What it does to the existing ledger

- **Farm totals.** Revenue gains the `sold` product logs. Cost gains only
  what products added: `bought`, `cost` and `stock` inputs. The own raw
  output is not added again; the animals and crops already carry what it
  cost. The monthly cash flow is cash that moved, so it gains `sold`,
  `bought` and `cost` only: a `stock` input was already counted the day it
  was bought. The money CSV lists the same three.
- **An animal's profit does not change.** Milk kept for
  products is not revenue to the cow, as milk taken home is not today. The
  animal page says how much went to products, so a low figure explains
  itself. Crediting the cow with a transfer price is deliberately not built:
  see "Calls made".
- **Feed stock** drops by `stock` inputs, exactly as a feed log draws it.
- **A season's or grove's harvest in store** drops by what batches drew as
  `own` input of that crop, oldest stored harvest first, and the crop page
  shows a "went to products" line. Its break-even price is then asked of
  what is truly still in the barn. Like the cow, the season is not credited
  with revenue for it.

### Screens

As drawn in the mockup.

- **Products tab** (phone) and navigation item (wide), shown when
  `makesProducts` is on. On every such farm, whatever it keeps, Products
  takes the slot Feed (or Inputs) holds; Feed goes under More on the phone
  and keeps its own item on wide.
  Stock, Made and Sold as three views. A row is a product: quantity in stock
  and, for the owner, cost per unit. A product past `keepsDays` is marked.
- **Make a batch**: a full-screen form. Went in (add inputs, "same as last
  time" prefilled from the product's previous batch), came out (quantity,
  optional by-products), and for the owner the result card: cost per unit,
  sale price, against raw.
- **Product page**: tiles (in stock, cost per unit, sells at, against raw),
  the batches, sales and other movements, with edit and delete as other logs
  have. On wide, the batches are a table.
- **Product form** (owner): name, Tamil name, unit, made from, shelf life,
  sale price, raw price.
- **Take out of stock**: a sheet. Sold (with price for the owner), used at
  home, or spoiled.
- **Home**: the to-do gains "raw output kept for products, not yet used" with
  a Make button, and a product stock card. The owner's money tile gains what
  products earned against raw this week.
- **Log**: no new segment. In the Output mode a farm that makes products sees
  its products listed under their own heading, each opening Make a batch.
- **Worker**: sees products, stock and batches; records batches and
  movements with quantities; never sees a cost, a price or a result card.
- **Guide and demo farm**: the demo farm gains one product with a week of
  batches; the walkthrough is not extended in this item.

### Sync, backup, scale

- One idempotent migration, `0019_products.sql`: the two tables, the column
  on `farms`, `sync_tables()`, `money_columns()`, `worker_writable_tables()`
  (adds `product_logs`), the referential check of migration 0016 (a product
  log must point at a product that exists), grants, and the snapshots in
  `schema.sql` and `functions.sql`. Mirrored in `contract.ts`, `mapping.ts`,
  the fake server, the valibot schemas and the PGlite tests.
- Dexie version 5: `products: 'id, farmId'`,
  `productLogs: 'id, farmId, productId, date'`.
- Backup files include both tables; a backup made before this item imports
  as it does today.
- Both tables are loaded whole, as feed purchases and expenses are. The
  load-test farm gains three products and three years of daily batches, and
  `scale.test.ts` holds its ceiling.

### Done when

On a farm with six cows logging milk and feed, the owner adds "Paneer"
(kg, from milk, sells at Rs 380, raw milk at Rs 45); a batch of 40 L own
milk, 10 L bought at Rs 420, Rs 60 of stock inputs and Rs 190 of labour
making 7.5 kg shows the cost per kg, the break-even and the difference
against raw that a unit test computes from the same figures; selling 5 kg
leaves 2.5 kg in stock and adds its revenue to the month's cash flow; an
oil batch drawing copra reduces copra stock and carries copra's cost; a
batch with no feed logged in its window shows "cost incomplete" and no
figure; a worker's pull carries the batch and never a price, proved in
PGlite; browser tests cover the product form, Make a batch and a sale, in
both languages, at phone and desktop widths; `scale.test.ts` still holds.

### Left to the builder

File layout, component names, the exact form order, the wording of every
string in both languages (Tamil marked for native review, as the redesign's
were), icon choice, and whether the three product views are tabs or a
segmented control.

---

## Calls made, for the owner to check

These were not asked and are the designer's proposals.

1. **A plain sale is in stage 1**, moved up from stage 2. Stock that can
   only grow is useless, so "sold, used at home, spoiled" ship with making.
   Stage 2 keeps buyers and selling stored raw harvest.
2. **Meat is deferred.** Slaughter ends an animal or reduces a flock; it is
   an exit with a carcass yield, not an output. It gets its own design after
   this stage.
3. **Own raw output is charged at what it cost to produce**, over 28 days,
   without the animal's purchase price. The alternative, charging it at the
   raw selling price, would hide the true break-even.
4. **The cow is not credited for milk made into products.** Her page will
   say how much went to products. The dairy verdict is unaffected as long as
   some milk has ever been sold raw, because it values litres at the last
   raw price.
5. **By-products are a note only.** Whey and the like are recorded as a
   label and a quantity. Putting them into feed stock at no cost is left
   out: a zero-cost purchase would pull down the average price of that feed
   item and understate what the animals eating it cost. (The mockup's line
   "Whey goes to the goats as feed" is therefore not built in this stage.)
6. **The Farm tab** merges Animals and Crops only on a farm that keeps both.
7. **Wide starts at 900 px**, with one breakpoint.
8. **Products is a setting** (`makesProducts`), so a farm that makes nothing
   sees no change.

## Decided by the owner (2026-12-22)

**The whole dairy herd carries the cost of a litre of milk**: every cow,
buffalo and milking goat on the farm during the 28 days, dry cows and
heifers included, because a dry cow still eats. In the code's terms: every
animal `isDairy` is true for (`src/calc/dairy.ts`) that was on the farm on
any day of the window, for the days it was there. The same holds for eggs:
every layer flock on the farm in the window, laying or not.
