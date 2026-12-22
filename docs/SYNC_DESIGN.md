# Sync design (backlog item 4)

Goal: owner and worker use the same farm from two phones, offline first, with
the worker never receiving a price or profit figure. Replaces the
one-document-per-farm cloud backup from phase 3.

## Principles

1. **Local first.** Every phone keeps the full Dexie database it has today and
   works offline. Sync is a background exchange of changed rows.
2. **Rows, not documents.** Each local table maps to one Postgres table with
   the same columns (snake_case). Every row carries `farm_id`, `updated_at`
   (server-set on write), `deleted_at` (soft delete). Ids are the UUIDs the app
   already generates.
3. **Last writer wins per row**, by `updated_at`. Rows are logs, so true
   conflicts are rare; the losing version is discarded, never merged.
4. **Authorization lives in two SQL functions**, `pull_changes` and
   `push_changes`, both `security definer`. Tables also carry row-level
   security for defence in depth (owners: full access; workers: nothing
   directly). The client never reads tables directly.
5. **Money never leaves the server for a worker.** `pull_changes` strips money
   columns when the caller's role is `worker`. `push_changes` rejects any row
   type or column a worker may not write. This is the API-level guarantee the
   done line asks for, and it is tested against a real Postgres (PGlite) in
   vitest.

## Roles

| Role   | May read                                                                                                                                                                                                                                                                                                        | May write                                                                                                                                                        |
| ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| owner  | everything                                                                                                                                                                                                                                                                                                      | everything                                                                                                                                                       |
| worker | farm (name, currency, language, species weights, growth curves), pens, animals **without** purchase/exit money and source, batches without purchase price, batch events without price, feed items, feed logs (qty only), weight logs, output logs without price, health logs without cost, breedings, pen moves | feed logs, weight logs, output logs (no price), health logs (no cost), batch events (no price), pen moves. Insert and update of rows they created; never delete. |

Money columns, by table (stripped for workers on pull, rejected on push):

- animals: purchase_price, source, exit_rate_per_kg, exit_price
- batches: purchase_price
- batch_events: price
- output_logs: price_per_unit
- health_logs: cost
- feed_logs: cost_at_log (see note below)
- feed_purchases: entire table
- expenses: entire table
- farms: market_rates (item 3 setting)

Note on feed cost: `cost_at_log` is currently computed on the phone at logging
time from the purchase history. A worker's phone has no purchase history, so it
cannot compute it. Rule: the client computes `cost_at_log` only when it has
purchase data (owner); otherwise sends null. On the owner's phone, the summary
engine treats a null `cost_at_log` as "compute now from purchases dated on or
before the log date" (weighted average of purchases up to that date, falling
back to the overall average). This makes feed cost independent of who logged
the feed. Implement that fallback in `src/calc/feed.ts` and use it in
`summary.ts`.

## Schema (supabase/schema.sql, replaces the phase-3 file)

- `farms(id text pk, name, currency, language, species_weights jsonb,
growth_curves jsonb, market_rates jsonb, health_schedules jsonb, created_at, updated_at, deleted_at)`
- `farm_members(farm_id, user_id uuid, role text check in ('owner','worker'),
created_at, primary key (farm_id, user_id))`
- `farm_invites(id uuid pk, farm_id, email text, role, created_by, created_at,
accepted_at)`
- One table per local table: pens, animals, batches, batch_events, feed_items,
  feed_purchases, feed_logs, weight_logs, output_logs, health_logs, expenses,
  breedings, pen_moves. Columns = the TypeScript fields in snake_case, plus
  `farm_id, updated_at timestamptz default now(), deleted_at timestamptz null`.
  Photos are not synced (column omitted).
- Trigger `set_updated_at` on every table: `updated_at = now()` on insert and
  update, so ordering is by server clock, never phone clocks.
- Index `(farm_id, updated_at)` on every table.

Helper functions:

- `my_role(p_farm_id text) returns text` – role of `auth.uid()` in the farm or
  null.
- `pull_changes(p_farm_id text, p_since timestamptz, p_limit integer, p_cursor jsonb) returns jsonb` –
  `{ "server_time": ..., "tables": { "animals": [rows...], ... } }` with rows
  where `updated_at > p_since` (including soft-deleted ones), money columns
  removed for workers, and `feed_purchases`/`expenses` omitted entirely for
  workers. Raises if the caller is not a member. With `p_limit` (migration 0015) each table returns at most that many rows ordered by `(updated_at, id)`
  and the result carries `"next": { "<table>": { "updated_at", "id" } }` for
  every table cut short; the phone passes it back as `p_cursor` and asks again,
  only for those tables, until `next` is empty. `server_time` is the first
  page's, which is safe: a row that changes between pages gets a later
  `updated_at` and comes next time.
- `leave_farm(p_farm_id text) returns void` – the caller gives up their own
  membership (migration 0015). The only owner may not: a farm with no owner
  could never be invited to, managed or deleted again, so they delete the farm
  instead. The phone calls it for a worker on "Leave this farm", best effort,
  and clears itself either way; an owner signing out keeps the farm.
- `push_changes(p_farm_id text, p_changes jsonb) returns jsonb` – input
  `{ "animals": [rows...], ... }`. For each row: upsert by id within the farm;
  a row is applied only if the incoming `client_updated_at` is newer than the
  stored `updated_at` **or** the stored row does not exist (this is the LWW
  rule; the server then stamps its own `updated_at`). Workers: only the tables
  and columns in the role table above; any other table or a money column
  present in a worker's row raises `insufficient_privilege`. Returns
  `{ "applied": n, "rejected": [ {table, id, reason} ] }`. A new log row
  whose target, feed item, batch or pen is missing or soft-deleted in the farm
  is rejected with `missing reference: <table>/<id>` (migration 0016,
  `reference_missing`); edits are not checked, so a correction always lands.
  The phone drops such a row: soft-deleted locally and no longer pending.
- `create_farm(p_farm jsonb) returns text` – inserts the farm and an owner
  membership for the caller.
- `invite_member(p_farm_id, p_email, p_role)` – owner only.
- `accept_invites() returns int` – matches pending invites to the caller's
  email (from `auth.jwt() ->> 'email'`) and creates memberships.
- `my_farms() returns jsonb` – farms the caller belongs to, with role.
- `delete_farm(p_farm_id)` – owner only; deletes everything (for the
  distribution-readiness data-deletion path).

Testing the SQL: `@electric-sql/pglite` runs real Postgres in vitest. Create a
stub `auth` schema with `auth.uid()` and `auth.jwt()` reading
`current_setting('app.user_id')` / `('app.email')` so tests can switch users.
Tests must prove: worker pull contains no money keys anywhere in the JSON;
worker push of a feed log succeeds; worker push of an animal purchase price or
an expense raises; owner pull after a worker push contains the worker's row;
LWW keeps the newer row.

## Client (src/sync/*)

- Dexie schema version 3: add `updatedAt`, `deletedAt` to every table
  (non-indexed except `[farmId+updatedAt]` where cheap), and a new table
  `syncState { farmId, lastPulledAt, lastPushedAt, pendingSince }`.
- Dexie hooks (`creating`, `updating`) stamp `updatedAt = now ISO` on every
  local write, and mark the farm dirty. Local deletes become soft deletes
  (`deletedAt`) everywhere the app currently calls `.delete()`; the snapshot
  loader filters out rows with `deletedAt`.
- `sync(farmId)`: push rows with `updatedAt > lastPushedAt` via
  `push_changes`, then pull via `pull_changes(lastPulledAt)`, apply rows with
  LWW against local `updatedAt`, then store `server_time` as `lastPulledAt`.
  Runs on: app start when online, every 5 minutes while open, after 20 s of
  quiet following a local write, and on the `online` event. One run at a time.
- Role on the client comes from `my_farms()` and is cached in `syncState`.
  `useRole()` hook. `<OwnerOnly>` wrapper and route guards hide: purchase and
  exit money fields, expenses, reports, feed purchase amounts, profit and cost
  tiles, cost breakdown, sell signal, cost per kilo, market rate settings,
  cloud farm deletion. The calc engine tolerates missing money (treat as 0);
  the UI never shows the resulting zeros to a worker.
- Sign-in: existing email one-time-code flow. After sign-in: `accept_invites()`,
  then `my_farms()`. If the phone already has a local farm and the account has
  no farms → offer "Upload this farm" (`create_farm` + first push). If the
  account has farms → pick one → full pull. One farm per phone stays the rule.
- Owner UI: More → Cloud → Members: list, invite by email with role, remove.
- Remove the old one-document backup code path (`farm_backups`) and its page
  sections; keep file backup and restore.

## Done line (unchanged from the plan)

Two browser contexts (owner and worker) log feed on the same farm offline,
reconnect, and both see both entries; the worker's context never receives a
price field, asserted at the API level. Because a live Supabase project is not
available in the build environment, the API-level assertion is proven by the
PGlite tests against the real SQL, and the two-context flow is proven by the
sync engine's tests against an in-memory implementation of the same RPC
contract. A live round trip is verified once the owner configures Supabase.

## Client notes

Where the client (`src/sync/*`, `src/db/db.ts`) departs from the section above,
and why:

- **syncState** is `{ farmId, lastPulledAt, lastPushedAt, role, userId?, dirty?, carried? }`.
  `carried` holds the rejections of a push that died mid-run, so a restart of
  the app before the next run completes forgets nothing; the run that completes
  reverts and reports them and clears it.
  There is no `pendingSince`: a row is pending when its `updatedAt` is after
  `lastPushedAt`, so the cursor alone says what is left to push. `userId` ties
  the link to the account that made it (sync runs only while that user is
  signed in; another account on the same phone sees the farm as not linked).
- **Phone clock only for "pending".** Rows applied from a pull get
  `updatedAt = the run's start time on the phone`, not the server's
  `updated_at`, and `lastPushedAt` is that same start time. Comparing a server
  stamp with a phone stamp to decide what is unpushed would lose local writes
  whenever the phone clock lags the server; this way skew cannot. The server
  still orders last-writer-wins by its own clock against `client_updated_at`,
  exactly as the SQL section says.
- **No `[farmId+updatedAt]` index.** The tables are small enough to scan on
  each sync, and one farm per phone makes the compound index pointless.
- **Workers omit money columns** instead of sending them as null (both are
  accepted): `health_logs.cost` is `not null default 0`, so an explicit null
  would fail the insert.
- **Defence in depth on the phone.** The Dexie `creating`/`updating` hooks drop
  every money field from a worker's local writes (`LOCAL_MONEY_FIELDS`), so a
  worker's database never holds a price even if a code path tries to store
  one; the tests scan every row of the worker's database for that.
- **Rejected pushes are reverted.** A row the server refused (`stale`,
  `not created by caller`, `workers cannot delete`, `missing client_updated_at`)
  takes the server's version: from the same pull when it is there, otherwise
  from one extra `pull_changes(farm, null)` filtered to those ids. A rejected
  row the server never had is simply no longer pending.
- **Worker edits outside the writable tables** (for example the animal's
  `penId` that "Move pen" also updates) are never pushed; the pen move row
  itself is, and pen history is reconstructed from pen moves on every phone.
  The stale `penId` is overwritten by the next remote change to that row.
- **Feed cost of a worker's log** is priced on the owner's phone by
  `calc/feed.ts` (`feedCoster`): purchases of that item dated on or before the
  log, else the overall average, else 0; the summary, reports and timeline all
  use it, so feed cost does not depend on who logged the feed. A ration log
  (backlog item 9) is priced the same way through its ingredients: its
  dry-equivalent kg split in recipe proportion, each share at that ingredient's
  cost per kg on the log date. The ration's own columns (`kind`, `recipe`,
  `yield_wet_kg`, `unit_wet_kg`, migration `0002_rations.sql`) are not money, so
  a worker's phone can show the dry kg per bucket; only the cost stays owner-side.
- **"Upload this farm"** is offered whenever the phone's farm is not one of
  the account's farms (a superset of "the account has no farms"), so an owner
  with a second farm can still upload. A signed-in account with no farms also
  sees "Ask the owner to invite <email>".
- **Joining from a new phone.** A phone without a farm can open More → Cloud
  (linked from the Setup screen when the cloud is configured), sign in and
  "Open on this phone", so a worker never has to create a throwaway farm.
- **Triggers, backoff and pending count** (`src/sync/scheduler.ts`, backlog item 6).
  Besides the triggers listed above (start, every 5 min, 20 s after a write, the
  `online` event), the sync runs when `document.visibilitychange` turns visible and
  the last successful run is 30 s old or more. A failed run is retried after 30 s,
  then 1 min, 2 min, and every 5 min (cap) until a run succeeds; the `online` event
  resets the backoff and runs at once. The status carries `pendingCount`, the number
  of rows the next push would send (`updatedAt` after `lastPushedAt`, counted the
  same way `collectChanges` does), refreshed after every local write and every run;
  Home and the Log screen show "N entries waiting to sync" from it. A local write
  never waits for connectivity. Timeline rows use `createdBy` for "by you / owner /
  member" and the Today list compares each row's `updatedAt` with `lastPushedAt`
  for its waiting / synced mark.
- **Worker deletes.** The server refuses every delete from a worker, so the app offers
  Delete to a worker only for rows that have no `createdBy` yet (never pushed); a
  synced own row can be corrected but only the owner can delete it.
- **`deleteFarmEverywhere()`** (`src/sync/index.ts`) deletes the farm from the
  cloud when this phone owns it and then wipes the phone; the Privacy page of
  backlog item 5 calls it.
- **File restore unlinks the phone** (`importBackup` clears `syncState`); the
  restored rows are re-stamped as local changes and are uploaded in full when
  the farm is linked again.
- **Tests.** `engine.test.ts` proves the done line against an in-memory server
  that mirrors `functions.sql` (`fakeServer.ts`); `e2e.test.ts` runs the very
  same scenario (`testScenario.ts`) against the real SQL in PGlite through the
  same `SyncApi` interface.
- **A soft delete is final** (migration `0004_delete_wins.sql`). `push_changes` rejects a row
  without `deleted_at` on top of a soft-deleted one with reason `deleted`, whatever its
  `client_updated_at`, so an edit made on a phone that had not yet received the delete cannot
  resurrect the row; the engine treats `deleted` like `stale` and the phone takes the
  tombstone from the pull. A row that keeps its tombstone still follows last-writer-wins.
- **Clock offset.** `client_updated_at` is the row's `updatedAt` shifted by
  `syncState.clockOffsetMs` (server clock minus phone clock, measured around every pull, so
  its error is at most half the round trip). Without it a phone whose clock lagged the server
  had every edit of an existing row refused as `stale` and silently reverted, and a phone
  running ahead beat newer edits made on correct clocks. "Pending" is still decided on the
  phone's clock alone. A pull never overwrites a row stamped after the run's push cursor
  (`lastPushedAt`, the newest stamp the push carried): that write is still unpushed and the
  server rules on it in the next run.
- **Chunked push.** Pending rows go oldest first in chunks of `PUSH_CHUNK_ROWS` (500), one
  `push_changes` call each; after each chunk `lastPushedAt` moves to its newest stamp (rows
  sharing a stamp are never split), so a run that dies on the wire resumes with the rest and
  no row is sent twice. The pending products, pens, animals, batches and feed items that a
  chunk's logs name go in a push of their own before the chunk, whatever their stamp, because
  the server refuses a new log whose parent it does not have; the cursor does not move for
  them. Rejections returned before the failure are saved in
  `syncState.carried` as each chunk lands, and reverted and reported by the next run that
  completes, after a restart too. Pulls are paged (migration 0015): the pull asks for
  further pages until no table is cut short.
- **Wipe and restore forget the link.** "Delete all data on this phone" and a file restore
  clear `syncState` and reset the role to owner, so the next farm on the phone is its own
  (it is not pushed into the old cloud farm, and its prices are not dropped by a stale worker
  role) and a restored file keeps its prices. Relinking a restored farm to a cloud farm that
  still exists would push the file's rows over newer cloud rows; the Cloud page only offers
  "Open on this phone" (wipe and pull) for such a farm, so that path is not reachable today.
- **Health schedules** (backlog item 8) travel on the farm row as `farms.health_schedules`
  jsonb (`Farm.healthSchedules`, not money, so workers receive them; null = built-in
  defaults); `supabase/migrations/0003_health_schedules.sql` adds the column to an
  existing project and `create_farm` inserts it like `growth_curves` (migration `0006`).
- **Crops** (backlog item 15) join the sync as one new table and eight new columns, added by
  `supabase/migrations/0011_crops.sql`: `crop_types` (the crops the farm grows), `farms.keeps`,
  `pens.kind` / `area` / `area_unit`, `batches.kind` / `crop_type_id` / `area_planted` /
  `area_unit` / `stage_dates`, `feed_items.category` and the open `output_logs.unit`. None of it
  is money, so a worker receives every one of them; `crop_types` is not in
  `worker_writable_tables()`, because a worker logs an application or a harvest and does not
  define a crop. `create_farm` carries `keeps`, so a farm opened on a second phone shows the same
  tabs. The pull and push functions read the column list from `information_schema`, so the new
  columns needed nothing beyond being added.
- **Standing crops** (backlog item 16) add five columns and no table, by
  `supabase/migrations/0012_standing_crops.sql`: `animals.kind` / `crop_type_id` / `bearing_from`
  for a tagged tree, `batches.bearing_from` for a grove, `crop_types.grades` for the ways a crop
  is sold and `output_logs.grade` for which one a harvest was. None is money, so a worker
  receives every one of them; a worker logs a round and still may not price it.
- **Fodder** (backlog item 17) adds one column, by `supabase/migrations/0013_fodder.sql`:
  `crop_types.feed_item_id`, the feed item a fodder crop's cuttings go into. Not money, so a
  worker receives it and sees where a cutting lands. The purchase that a fed-back cutting
  becomes is never a row: it is derived on the owner's phone from the lot's costs
  (`docs/DATA_MODEL.md`, _Grown feed_), so a worker, who cannot write `feed_purchases` and
  holds no costs, pushes the cutting as an ordinary `output_logs` row without a price and
  never sees the figure the owner's phone works out from it. Proved in `src/sync/sql.test.ts`:
  the worker sees the link, pushes a fed-back cutting without a price, is refused one with a
  price, and receives no `feed_purchases` at all.
- **Validation at the boundaries** (backlog item 11). `src/db/schema.ts` holds one valibot
  schema per table, asserted at the type level to match `src/db/types.ts` with the money
  fields optional (a worker's phone never has them), plus the backup file. Two places check
  against them before anything reaches Dexie. A pulled row is checked after `toLocal` in the
  engine's `apply`: a row that fails (a column of the wrong type, a malformed date, an empty
  id, an enum value the app does not know) is skipped and never stored, the run goes on, the
  outcome carries `skipped: n` and `syncState.lastSkipped` keeps the first five as
  `{ table, id, path, reason }`; the row is tried again at the next pull that carries it. A
  backup file is checked whole before the restore transaction: a bad value refuses the file
  with `BackupError` (`path` like `tables.animals[3].entryDate`) and nothing is written;
  unknown keys, in the envelope or in a row, are stripped, so a file from an older or newer
  app version restores what this version knows. Unknown columns in a pull are already
  dropped by `toLocal` (it maps known columns only).
- **Migrations are the single source of truth** for the cloud schema:
  `supabase/migrations/0001_initial.sql` (the first schema, functions and grants, verbatim)
  and the numbered files after it, applied in order. `schema.sql`, `functions.sql` and
  `grants.sql` are a readable snapshot; `sql.test.ts` builds one PGlite database from the
  migrations alone (and runs every server test on it) and one from the snapshot, and fails on
  any difference in columns, constraints, indexes, triggers, policies, function bodies or
  grants. See docs/CLOUD.md for the rule when changing the schema.
- **Products** (backlog item 22) join the sync as two tables and one column, by
  `supabase/migrations/0019_products.sql`: `products`, `product_logs` and
  `farms.makes_products`. The money is `products.sale_price` and `raw_price`, and
  `product_logs.input_costs` and `price_per_unit`: whole columns, so a worker's pull has none
  and a worker's push with one is refused. What went into a batch (`inputs`) carries no
  amount. A worker may write `product_logs`, not `products`. A new product log whose product
  is missing or deleted is rejected with `missing reference: products/<id>`, which is why the
  phone pushes pending products ahead of their logs. Dexie version 5 clears the pull cursor
  once, so a phone that updates late pulls everything again and gets the product rows it
  skipped.
- **Photos** travel outside the rows (migration 0017). A photo is one object
  per animal at `<farm id>/<animal id>` in the `photos` Storage bucket, read by
  any member of the farm and written by its owners (policies on
  `storage.objects` over `my_role`). The row carries `photo_at`, when the photo
  was last set or cleared. After the rows of a run, the engine sends an owner's
  pending photo (`photoPending`, set by the animal form) or removes the object
  when the photo was cleared, and fetches a photo whose row version
  (`photoAt`) is not the one this phone holds (`photoSynced`); a fetch that
  finds nothing clears the local copy. A failure there is logged and never
  fails the run. A pulled row keeps the phone's `photo`, `photoSynced` and
  `photoPending`, which no pull carries.
