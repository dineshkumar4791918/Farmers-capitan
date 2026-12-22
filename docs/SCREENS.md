# Screens (phone, 360 px wide, bottom tab bar)

Tabs: **Home · Animals · Log · Feed · More**. A farm of crops has **Home · Crops · Log ·
Inputs · More**; a farm that keeps both has **Home · Farm · Log · Feed · More**, where Farm
opens the half (animals or crops) last visited and each list has a switch at the top.
From 900 px wide the layout changes: see [Wide screen](#wide-screen-900-px-and-above).

## Home

- Head count by species, active batches with current count.
- "Today" strip: feed logged for morning / evening yes or no, health items due (phase 2).
- Profit to date for the farm, and a two-item list: best and worst animal by profit.
- Large quick action buttons: **Log feed** and **Log milk / eggs**.

## Animals

- Search by tag. Filter chips: pen, species, status.
- Row: photo thumbnail, tag, breed, days on farm, last weight, profit so far coloured green or red.
- Segmented switch to show **Batches** in the same list.
- Floating **+** to add an animal or batch.

## Animal detail

- Header card: tag, species, sex, pen, days on farm.
- Four stat tiles: last weight, ADG, FCR, profit so far (before and after shared costs).
- Cost breakdown bar: purchase · feed · health · shared.
- Tabs: Timeline · Feed · Weight · Outputs · Health (phase 2).
- Actions: log weight, move pen, **Exit animal** (sell / died / transfer).

## Batch detail

- Same layout with count instead of tag, mortality %, cost per head, live weight estimate.
- Actions: record deaths, sell some, add birds, close batch.

## Log (bottom sheet from anywhere)

- Segments: **Feed · Milk / eggs · Health · Today**.
- Step 1: pick target – a pen, an animal, or a batch. Recent targets shown first.
- Step 2: feed item and quantity. Session defaults to morning before noon, evening after.
- "Same as yesterday" fills every field from the last log for that target.
- Save keeps the sheet open on the next pen so a full round of the farm is one flow.
- Saving a second feed (or milk, or weight) entry for the same target, session and date asks
  **Replace** or **Add anyway**, showing the existing quantity.
- **Today**: every entry logged today, newest first – target, what was logged, session, who
  logged it, and on a linked farm a Waiting / Synced / Not synced mark. Tap a row to correct or
  delete it in the same sheet that created it. Workers see other people's rows read-only.
- A line "N entries waiting to sync" appears above the list while local changes have not
  reached the cloud (also on Home).
- The same tap-to-correct works on every logged row of an animal's or batch's timeline, where
  linked farms also show "by you" / the member's name.

## Feed

- Feed items with stock left and cost per kg. Red when stock is below three days of usage.
- Add purchase: item, quantity, total paid.

## More

- Pens, Expenses (tag to a pen / animal / batch, or leave farm-wide), Reports (phase 3), Backup and restore, Settings (farm name, currency, species weights, language).

## Products

Only on a farm that makes products (Setup or Settings, "This farm makes products"). The
**Products** tab takes Feed's (or Inputs') place; Feed is then under More.

- **List**, three views: **Stock** (quantity, the owner's cost per unit or a dash, "Sell today"
  past the shelf life), **Made** and **Sold** by day. The owner adds a product here.
- **Product form** (owner): name, Tamil name, unit, made from (milk, eggs, a harvest, manure,
  something else, another product), shelf life, sale price, raw material price. A product with
  records, or one another product is made from, cannot be deleted.
- **Make a batch** (full screen): date; what went in (own raw material, bought, feed stock,
  other cost, another product), filled in like the last batch, quantities included, without
  the money paid; quantity made and by-products as a note. The owner sees cost per unit, sale
  price and against raw, or "Cost incomplete" and what is missing.
- **Product page**: in stock, and for the owner cost per unit, sale price and against raw over
  28 days; **Make a batch** and **Take out** (sold, used at home, spoiled; price for the owner);
  the batches (a table on wide) and what was taken out. Tap a row to correct it.
- **Home**: raw material kept for products and not yet used, with **Make**; products in stock;
  on the owner's money tile, the week's batches against raw.
- **Log**, Milk / eggs: the output sheet offers **For products**, and products are listed to
  make a batch from.
- A worker sees products, stock and batches, records batches and movements, and sees no cost,
  price or result card.

## Wide screen (900 px and above)

The same screens at the same addresses.

- A 240 px side navigation instead of the tab bar: farm name and role, **Log**, Home, Animals /
  Crops / Farm, Feed or Inputs (or Products, with Feed or Inputs under it), then what More lists, and **More** at the foot.
- Pages up to 1200 px wide. Full-screen forms keep a 640 px column beside the navigation.
- **Animals** and **Crops**: the list on the left, the open page on the right. The first row
  opens by itself. A deleted item says "This is no longer here." An empty list takes the
  whole width.
- **Home**: header and figures across the top, then two columns: the round on the left (about
  3:2) and the rest on the right, or two equal columns when there is no round.
- **Feed**: stock cards in a grid.
- **Reports**: cash-flow and profit tables beside the chart and ranking, or underneath when
  the card is narrower than 760 px.
- With a mouse a sheet is a centred dialog, up to 560 px; on a touch screen it stays a bottom
  sheet. Escape closes it.
- Enter in an input saves a sheet, a full-screen form or the feed form on Log. It does not from
  a select or a textarea, nor on a danger action: a delete, or an animal's exit sheet, sale included.
- A worker has no money entries and no Reports.
