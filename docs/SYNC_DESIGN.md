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

| Role | May read | May write |
|---|---|---|
| owner | everything | everything |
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
  growth_curves jsonb, market_rates jsonb, created_at, updated_at, deleted_at)`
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
- `pull_changes(p_farm_id text, p_since timestamptz) returns jsonb` –
  `{ "server_time": ..., "tables": { "animals": [rows...], ... } }` with rows
  where `updated_at > p_since` (including soft-deleted ones), money columns
  removed for workers, and `feed_purchases`/`expenses` omitted entirely for
  workers. Raises if the caller is not a member.
- `push_changes(p_farm_id text, p_changes jsonb) returns jsonb` – input
  `{ "animals": [rows...], ... }`. For each row: upsert by id within the farm;
  a row is applied only if the incoming `client_updated_at` is newer than the
  stored `updated_at` **or** the stored row does not exist (this is the LWW
  rule; the server then stamps its own `updated_at`). Workers: only the tables
  and columns in the role table above; any other table or a money column
  present in a worker's row raises `insufficient_privilege`. Returns
  `{ "applied": n, "rejected": [ {table, id, reason} ] }`.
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
