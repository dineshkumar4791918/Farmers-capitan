# Screens (phone, 360 px wide, bottom tab bar)

Tabs: **Home · Animals · Log · Feed · More**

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
