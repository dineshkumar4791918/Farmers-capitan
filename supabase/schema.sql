-- Farmers Captain: record-level sync schema (backlog item 4, see docs/SYNC_DESIGN.md).
--
-- READABLE SNAPSHOT. The source of truth for the cloud schema is supabase/migrations/,
-- applied in file-name order (docs/CLOUD.md); this file, functions.sql and grants.sql show
-- the result of applying every migration. src/sync/sql.test.ts builds a database from each
-- and fails when they differ, so a change goes into a new migration AND into the snapshot.
-- The file is idempotent: running it on a fresh project gives the same database as the
-- migrations, except that the migration history is not recorded.
--
-- One Postgres table per local Dexie table, columns = the TypeScript fields in
-- snake_case (src/db/types.ts). Photos are not synced. Every synced table also
-- carries:
--   farm_id     the farm the row belongs to (farms use their own id)
--   created_by  auth user that first inserted the row (workers may only edit rows
--               they created)
--   updated_at  set by the server on every insert and update (last-writer-wins
--               order and the pull cursor); phone clocks are never trusted here
--   deleted_at  soft delete; rows are never hard-deleted except by delete_farm
--
-- Plain dates stay ISO 'YYYY-MM-DD' text and money stays an integer in the
-- smallest currency unit, exactly as on the phone, so rows round-trip unchanged.
--
-- The client never touches these tables directly: it calls the functions in
-- functions.sql. Row-level security below is defence in depth only: owners have
-- direct access to their farms, workers have none.

-- ---------------------------------------------------------------------------
-- Membership
-- ---------------------------------------------------------------------------

create table if not exists public.farms (
  id              text        primary key,
  name            text        not null,
  currency        text        not null default 'INR',
  language        text        not null default 'en',
  species_weights jsonb       not null default '{}'::jsonb,
  growth_curves   jsonb,
  market_rates    jsonb,                       -- money: stripped for workers
  health_schedules jsonb,                      -- per-species health schedule rows (migration 0003)
  created_at      timestamptz not null default now(),
  created_by      uuid        references auth.users (id) on delete set null,
  updated_at      timestamptz not null default now(),
  deleted_at      timestamptz,
  keeps           text,                        -- 'animals' | 'crops' | 'both' (migration 0011); null = animals
  note            text,                        -- the owner's note to the workers (migration 0018)
  makes_products  boolean                      -- the farm makes products (migration 0019); null = it does not
);

create table if not exists public.farm_members (
  farm_id    text        not null references public.farms (id) on delete cascade,
  user_id    uuid        not null references auth.users (id) on delete cascade,
  role       text        not null check (role in ('owner', 'worker')),
  created_at timestamptz not null default now(),
  primary key (farm_id, user_id)
);

create table if not exists public.farm_invites (
  id          uuid        primary key default gen_random_uuid(),
  farm_id     text        not null references public.farms (id) on delete cascade,
  email       text        not null,
  role        text        not null check (role in ('owner', 'worker')),
  created_by  uuid        references auth.users (id) on delete set null,
  created_at  timestamptz not null default now(),
  accepted_at timestamptz
);

create index if not exists farm_invites_email_idx on public.farm_invites (lower(email)) where accepted_at is null;

-- ---------------------------------------------------------------------------
-- Synced tables (one per Dexie table)
-- ---------------------------------------------------------------------------

create table if not exists public.pens (
  id         text not null,
  farm_id    text not null references public.farms (id) on delete cascade,
  name       text not null,
  notes      text,
  created_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  -- Plots (migration 0011): 'plot' or null (= pen); a plot's area in 'acre' or 'cent'. Not money.
  kind       text,
  area       double precision,
  area_unit  text,
  primary key (farm_id, id)
);

create table if not exists public.animals (
  id                text not null,
  farm_id           text not null references public.farms (id) on delete cascade,
  tag_no            text not null,
  species           text not null,
  breed             text,
  sex               text not null,
  dob               text,
  entry_date        text not null,
  entry_type        text not null,
  purchase_price    bigint not null default 0,  -- money
  source            text,                       -- money (seller / market)
  mother_id         text,
  pen_id            text,
  notes             text,
  status            text not null default 'active',
  exit_date         text,
  exit_type         text,
  exit_weight_kg    double precision,
  exit_weight_basis text,
  exit_rate_per_kg  bigint,                     -- money
  exit_price        bigint,                     -- money
  exit_notes        text,
  target_weight_kg  double precision,
  -- Tagged trees (migration 0012): kind 'tree' or null (= an animal), which standing crop it is,
  -- and the day it started bearing. Not money.
  kind              text,
  crop_type_id      text,
  bearing_from      text,
  created_by        uuid references auth.users (id) on delete set null,
  updated_at        timestamptz not null default now(),
  deleted_at        timestamptz,
  photo_at          text,                       -- when the photo was last set or cleared (migration 0017); the photo is in storage
  primary key (farm_id, id)
);

create table if not exists public.batches (
  id                  text not null,
  farm_id             text not null references public.farms (id) on delete cascade,
  name                text not null,
  species             text not null,
  entry_date          text not null,
  initial_count       integer not null default 0,
  purchase_price      bigint not null default 0,  -- money
  pen_id              text,
  status              text not null default 'active',
  closed_date         text,
  notes               text,
  age_at_arrival_days integer,
  growth_curve_id     text,
  created_by          uuid references auth.users (id) on delete set null,
  updated_at          timestamptz not null default now(),
  deleted_at          timestamptz,
  -- Crop lots (migration 0011): kind 'crop' or null (= flock), the crop type, the area
  -- planted and its unit, and the date of each named stage ({stage: 'YYYY-MM-DD'}). Not money.
  kind                text,
  crop_type_id        text,
  area_planted        double precision,
  area_unit           text,
  stage_dates         jsonb,
  -- Groves (migration 0012): the day the stand started bearing.
  bearing_from        text,
  primary key (farm_id, id)
);

create table if not exists public.batch_events (
  id              text not null,
  farm_id         text not null references public.farms (id) on delete cascade,
  batch_id        text not null,
  date            text not null,
  type            text not null,
  count           integer not null default 0,
  total_weight_kg double precision,
  price           bigint,                       -- money
  notes           text,
  created_by      uuid references auth.users (id) on delete set null,
  updated_at      timestamptz not null default now(),
  deleted_at      timestamptz,
  primary key (farm_id, id)
);

create table if not exists public.feed_items (
  id         text not null,
  farm_id    text not null references public.farms (id) on delete cascade,
  name       text not null,
  unit       text not null default 'kg',
  -- Rations (migrations/0002_rations.sql): 'ration' or null; recipe = [{feedItemId, dryKg}];
  -- wet kg one batch yields; wet kg of one trough unit. Not money: workers see them.
  kind         text,
  recipe       jsonb,
  yield_wet_kg double precision,
  unit_wet_kg  double precision,
  created_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  -- Crop inputs (migration 0011): 'feed' (null), 'fertilizer', 'manure', 'pesticide', 'seed', 'fuel' or 'water'.
  category   text,
  primary key (farm_id, id)
);

-- Whole table is money: never pulled by or pushed from a worker.
create table if not exists public.feed_purchases (
  id           text not null,
  farm_id      text not null references public.farms (id) on delete cascade,
  feed_item_id text not null,
  date         text not null,
  qty          double precision not null default 0,
  total_cost   bigint not null default 0,
  created_by   uuid references auth.users (id) on delete set null,
  updated_at   timestamptz not null default now(),
  deleted_at   timestamptz,
  primary key (farm_id, id)
);

create table if not exists public.feed_logs (
  id           text not null,
  farm_id      text not null references public.farms (id) on delete cascade,
  date         text not null,
  session      text not null default 'morning',
  feed_item_id text not null,
  qty          double precision not null default 0,
  cost_at_log  bigint,                          -- money; null when logged by a worker
  target_type  text not null,
  target_id    text not null,
  created_by   uuid references auth.users (id) on delete set null,
  updated_at   timestamptz not null default now(),
  deleted_at   timestamptz,
  wasted       boolean,                         -- spoiled or thrown away (migration 0014)
  primary key (farm_id, id)
);

create table if not exists public.weight_logs (
  id          text not null,
  farm_id     text not null references public.farms (id) on delete cascade,
  date        text not null,
  target_type text not null,
  target_id   text not null,
  weight_kg   double precision not null default 0,
  method      text not null default 'scale',
  sample_size integer,
  created_by  uuid references auth.users (id) on delete set null,
  updated_at  timestamptz not null default now(),
  deleted_at  timestamptz,
  primary key (farm_id, id)
);

create table if not exists public.output_logs (
  id             text not null,
  farm_id        text not null references public.farms (id) on delete cascade,
  date           text not null,
  session        text,
  target_type    text not null,
  target_id      text not null,
  type           text not null,
  qty            double precision not null default 0,
  unit           text not null default 'count',
  price_per_unit bigint,                        -- money
  -- Which sale grade of the crop a harvest was (migration 0012): nuts, tender nuts, copra.
  grade          text,
  disposition    text not null default 'home',
  created_by     uuid references auth.users (id) on delete set null,
  updated_at     timestamptz not null default now(),
  deleted_at     timestamptz,
  primary key (farm_id, id)
);

create table if not exists public.health_logs (
  id            text not null,
  farm_id       text not null references public.farms (id) on delete cascade,
  date          text not null,
  target_type   text not null,
  target_id     text not null,
  type          text not null,
  name          text not null,
  cost          bigint not null default 0,     -- money; a worker's row keeps the default
  next_due_date text,
  notes         text,
  created_by    uuid references auth.users (id) on delete set null,
  updated_at    timestamptz not null default now(),
  deleted_at    timestamptz,
  primary key (farm_id, id)
);

-- Whole table is money: never pulled by or pushed from a worker.
create table if not exists public.expenses (
  id           text not null,
  farm_id      text not null references public.farms (id) on delete cascade,
  target_type  text not null default 'farm',
  target_id    text,
  category     text not null default 'other',
  amount       bigint not null default 0,
  period_start text not null,
  period_end   text not null,
  notes        text,
  created_by   uuid references auth.users (id) on delete set null,
  updated_at   timestamptz not null default now(),
  deleted_at   timestamptz,
  primary key (farm_id, id)
);

create table if not exists public.breedings (
  id            text not null,
  farm_id       text not null references public.farms (id) on delete cascade,
  mother_id     text not null,
  sire_id       text,
  sire_note     text,
  mating_date   text,
  expected_date text,
  status        text not null default 'expecting',
  birth_date    text,
  born_alive    integer,
  stillborn     integer,
  notes         text,
  created_by    uuid references auth.users (id) on delete set null,
  updated_at    timestamptz not null default now(),
  deleted_at    timestamptz,
  primary key (farm_id, id)
);

create table if not exists public.pen_moves (
  id          text not null,
  farm_id     text not null references public.farms (id) on delete cascade,
  target_type text not null,
  target_id   text not null,
  date        text not null,
  from_pen_id text,
  pen_id      text,
  created_by  uuid references auth.users (id) on delete set null,
  updated_at  timestamptz not null default now(),
  deleted_at  timestamptz,
  primary key (farm_id, id)
);

-- Crop types (migration 0011): the crops the farm grows, user-defined like a feed item. Shape is
-- 'season' | 'standing' | 'fodder'; unit is the harvest unit; stages = ['sown', ...];
-- schedules = [{id, kind: 'apply'|'harvest', category?, name, firstDueDays, repeatDays?}]. Not money.
create table if not exists public.crop_types (
  id         text not null,
  farm_id    text not null references public.farms (id) on delete cascade,
  name       text not null,
  name_ta    text,
  shape      text not null default 'season',
  unit       text not null default 'kg',
  stages     jsonb,
  schedules  jsonb,
  -- Sale grades (migration 0012): [{id, name, nameTa, unit}] — nuts, tender nuts, copra.
  grades     jsonb,
  -- Fodder (migration 0013): the feed item a cutting goes into when it is fed rather than sold.
  feed_item_id text,
  notes      text,
  created_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  primary key (farm_id, id)
);

-- Products (migration 0019): what the farm makes from its produce, user-defined like a crop type.
-- raw_type is what it is mainly made from; raw_crop_type_id names the crop of a 'harvest',
-- raw_product_id the product of a 'product'. Owner-only to write.
create table if not exists public.products (
  id               text not null,
  farm_id          text not null references public.farms (id) on delete cascade,
  name             text not null,
  name_ta          text,
  unit             text not null default 'kg',
  raw_type         text not null check (raw_type in ('milk', 'eggs', 'harvest', 'manure', 'other', 'product')),
  raw_crop_type_id text,
  raw_product_id   text,
  keeps_days       integer,
  sale_price       bigint,                      -- money
  sale_price_on    text,
  raw_price        bigint,                      -- money
  raw_price_on     text,
  created_by       uuid references auth.users (id) on delete set null,
  updated_at       timestamptz not null default now(),
  deleted_at       timestamptz,
  primary key (farm_id, id)
);

-- What happened to a product (migration 0019): a batch made, or some sold, used at home or spoiled.
-- inputs = [{id, kind, qty?, unit?, from?, feedItemId?, productId?, label?}], by_products =
-- [{label, qty, unit}]; neither ever holds an amount. input_costs = {<input id>: paise} is a column
-- of its own so that the whole-column money rule takes it from a worker.
create table if not exists public.product_logs (
  id             text not null,
  farm_id        text not null references public.farms (id) on delete cascade,
  date           text not null,
  product_id     text not null,
  type           text not null check (type in ('made', 'sold', 'home', 'spoiled')),
  qty            double precision not null default 0,
  inputs         jsonb,
  input_costs    jsonb,                         -- money
  by_products    jsonb,
  price_per_unit bigint,                        -- money
  notes          text,
  created_by     uuid references auth.users (id) on delete set null,
  updated_at     timestamptz not null default now(),
  deleted_at     timestamptz,
  primary key (farm_id, id)
);

-- ---------------------------------------------------------------------------
-- Server clock on every write
-- ---------------------------------------------------------------------------

create or replace function public.set_updated_at() returns trigger
language plpgsql set search_path = public as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- Trigger, pull index and row-level security for every synced table.
do $$
declare
  t text;
  farm_col text;
  owner_check text;
begin
  foreach t in array array[
    'farms', 'pens', 'animals', 'batches', 'batch_events', 'feed_items', 'feed_purchases',
    'feed_logs', 'weight_logs', 'output_logs', 'health_logs', 'expenses', 'breedings', 'pen_moves',
    'crop_types', 'products', 'product_logs'
  ] loop
    farm_col := case when t = 'farms' then 'id' else 'farm_id' end;

    execute format('drop trigger if exists set_updated_at on public.%I', t);
    execute format(
      'create trigger set_updated_at before insert or update on public.%I for each row execute function public.set_updated_at()', t);

    execute format('create index if not exists %I on public.%I (%I, updated_at)', t || '_farm_updated_idx', t, farm_col);

    -- Owners may touch their farms' rows directly; workers and strangers get nothing.
    -- farm_members' own policy lets a user see only their own membership rows, which
    -- is exactly what this subquery needs, so there is no policy recursion.
    owner_check := format(
      'exists (select 1 from public.farm_members m where m.farm_id = %I.%I and m.user_id = auth.uid() and m.role = ''owner'')',
      t, farm_col);

    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "owner: select" on public.%I', t);
    execute format('drop policy if exists "owner: insert" on public.%I', t);
    execute format('drop policy if exists "owner: update" on public.%I', t);
    execute format('drop policy if exists "owner: delete" on public.%I', t);
    execute format('create policy "owner: select" on public.%I for select using (%s)', t, owner_check);
    execute format('create policy "owner: insert" on public.%I for insert with check (%s)', t, owner_check);
    execute format('create policy "owner: update" on public.%I for update using (%s) with check (%s)', t, owner_check, owner_check);
    execute format('create policy "owner: delete" on public.%I for delete using (%s)', t, owner_check);
  end loop;
end $$;

-- Membership rows: a user sees their own memberships only. Everything else goes
-- through the functions (create_farm, accept_invites, remove_member, ...).
alter table public.farm_members enable row level security;
drop policy if exists "member: select own" on public.farm_members;
create policy "member: select own" on public.farm_members
  for select using (user_id = auth.uid());

-- Invites: the farm owner may read them directly; changes go through the functions.
alter table public.farm_invites enable row level security;
drop policy if exists "owner: select" on public.farm_invites;
create policy "owner: select" on public.farm_invites
  for select using (exists (
    select 1 from public.farm_members m
    where m.farm_id = farm_invites.farm_id and m.user_id = auth.uid() and m.role = 'owner'));

-- ---------------------------------------------------------------------------
-- Opt-in crash reports (migration 0009)
-- ---------------------------------------------------------------------------
--
-- The redacted text of src/lib/errorLog.ts, carried by the app instead of by the farmer, and
-- only once the farmer has turned it on. No money column, no row of any synced table. The
-- client never writes this table: report_error() in functions.sql is the only way in.

create table if not exists public.error_reports (
  id          uuid        primary key default gen_random_uuid(),
  farm_id     text        references public.farms (id) on delete cascade,
  user_id     uuid        references auth.users (id) on delete set null,
  at          timestamptz not null,
  received_at timestamptz not null default now(),
  message     text        not null,
  stack       text,
  screen      text,
  version     text,
  user_agent  text,
  language    text
);

create index if not exists error_reports_farm_received_idx on public.error_reports (farm_id, received_at desc);
create index if not exists error_reports_user_received_idx on public.error_reports (user_id, received_at desc);

-- The farm's owner may read its reports. Nobody writes the table directly: report_error() is
-- security definer and does not need a policy to insert.
alter table public.error_reports enable row level security;
drop policy if exists "owner: select" on public.error_reports;
create policy "owner: select" on public.error_reports
  for select using (exists (
    select 1 from public.farm_members m
    where m.farm_id = error_reports.farm_id and m.user_id = auth.uid() and m.role = 'owner'));

-- ---------------------------------------------------------------------------
-- DEPRECATED: phase-3 one-document backup. Kept so phones still running the
-- old app keep working until they update; the new client does not use it.
-- Drop it once every phone runs the record-level sync.
-- ---------------------------------------------------------------------------

create table if not exists public.farm_backups (
  user_id    uuid        not null references auth.users (id) on delete cascade,
  farm_id    text        not null,
  name       text        not null,
  data       jsonb       not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, farm_id)
);

alter table public.farm_backups enable row level security;

drop policy if exists "own rows: select" on public.farm_backups;
drop policy if exists "own rows: insert" on public.farm_backups;
drop policy if exists "own rows: update" on public.farm_backups;
drop policy if exists "own rows: delete" on public.farm_backups;
create policy "own rows: select" on public.farm_backups
  for select using (auth.uid() = user_id);
create policy "own rows: insert" on public.farm_backups
  for insert with check (auth.uid() = user_id);
create policy "own rows: update" on public.farm_backups
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "own rows: delete" on public.farm_backups
  for delete using (auth.uid() = user_id);

-- Authentication: in Supabase → Authentication → Providers enable Email, and under
-- Email templates make sure the "Magic Link" template includes {{ .Token }} so the
-- 6-digit code is sent. The app signs in with a one-time code, no password.
