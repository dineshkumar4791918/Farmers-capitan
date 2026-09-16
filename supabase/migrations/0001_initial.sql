-- Migration 0001: the initial cloud schema of the record-level sync (backlog item 4), as it
-- was first applied to the farmers-captain project: schema.sql, functions.sql and grants.sql
-- of that day, verbatim and in that order. Later changes are the numbered migrations after
-- this one; supabase/schema.sql, functions.sql and grants.sql are a readable snapshot of the
-- result of applying every migration in order, and src/sync/sql.test.ts proves the two agree.
--
-- Idempotent, like every file here: safe to re-run.

-- ===========================================================================
-- schema.sql
-- ===========================================================================

-- Farmers Captain: record-level sync schema (backlog item 4, see docs/SYNC_DESIGN.md).
--
-- Run this file first in the Supabase SQL editor, then functions.sql, then grants.sql.
-- The file is idempotent: it can be re-run after an upgrade.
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
  created_at      timestamptz not null default now(),
  created_by      uuid        references auth.users (id) on delete set null,
  updated_at      timestamptz not null default now(),
  deleted_at      timestamptz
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
  created_by        uuid references auth.users (id) on delete set null,
  updated_at        timestamptz not null default now(),
  deleted_at        timestamptz,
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
  created_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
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
    'feed_logs', 'weight_logs', 'output_logs', 'health_logs', 'expenses', 'breedings', 'pen_moves'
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

-- ===========================================================================
-- functions.sql
-- ===========================================================================

-- Farmers Captain: sync and membership functions (backlog item 4, docs/SYNC_DESIGN.md).
--
-- Run after schema.sql, before grants.sql. Idempotent (create or replace).
--
-- Every function the client calls is `security definer` with a fixed search_path:
-- the client only ever talks to these through supabase.rpc(). Authorization is
-- decided here, from auth.uid() and the farm_members table:
--
--   owner   reads and writes everything in the farm
--   worker  reads everything except money (columns listed in money_columns() are
--           removed from pulled rows; feed_purchases and expenses are never sent),
--           writes only the tables in worker_writable_tables(), never a money
--           column, never a delete, and only rows it created itself.
--
-- The constants below are mirrored in src/sync/contract.ts and a vitest test
-- reads this file to make sure the two never drift.

-- ---------------------------------------------------------------------------
-- Constants
-- ---------------------------------------------------------------------------

-- Every synced table, in dependency order.
create or replace function public.sync_tables() returns text[]
language sql immutable set search_path = public as $$
  select array['farms', 'pens', 'animals', 'batches', 'batch_events', 'feed_items', 'feed_purchases',
               'feed_logs', 'weight_logs', 'output_logs', 'health_logs', 'expenses', 'breedings', 'pen_moves']
$$;

-- Tables a worker may insert into and update (own rows only).
create or replace function public.worker_writable_tables() returns text[]
language sql immutable set search_path = public as $$
  select array['batch_events', 'feed_logs', 'weight_logs', 'output_logs', 'health_logs', 'pen_moves']
$$;

-- Tables a worker never receives at all.
create or replace function public.worker_hidden_tables() returns text[]
language sql immutable set search_path = public as $$
  select array['feed_purchases', 'expenses']
$$;

-- Money columns per table: removed from a worker's pull, refused in a worker's push.
create or replace function public.money_columns(p_table text) returns text[]
language sql immutable set search_path = public as $$
  select case p_table
    when 'farms' then array['market_rates']
    when 'animals' then array['purchase_price', 'source', 'exit_rate_per_kg', 'exit_price']
    when 'batches' then array['purchase_price']
    when 'batch_events' then array['price']
    when 'feed_logs' then array['cost_at_log']
    when 'output_logs' then array['price_per_unit']
    when 'health_logs' then array['cost']
    else array[]::text[]
  end
$$;

-- ---------------------------------------------------------------------------
-- Membership
-- ---------------------------------------------------------------------------

-- Role of the caller in a farm: 'owner', 'worker' or null.
create or replace function public.my_role(p_farm_id text) returns text
language sql stable security definer set search_path = public as $$
  select m.role from public.farm_members m
  where m.farm_id = p_farm_id and m.user_id = auth.uid()
$$;

-- Farms the caller belongs to, with the caller's role in each.
-- [{ farm_id, name, currency, role, updated_at }]
create or replace function public.my_farms() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'farm_id', f.id, 'name', f.name, 'currency', f.currency, 'role', m.role, 'updated_at', f.updated_at)
           order by f.name, f.id), '[]'::jsonb)
  from public.farm_members m
  join public.farms f on f.id = m.farm_id
  where m.user_id = auth.uid() and f.deleted_at is null
$$;

-- Creates a farm from a farms row (snake_case keys, id optional) and makes the
-- caller its owner. Returns the farm id. The first push then uploads the rows.
create or replace function public.create_farm(p_farm jsonb) returns text
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_id text;
begin
  if v_uid is null then
    raise insufficient_privilege using message = 'insufficient_privilege: sign in first';
  end if;
  if p_farm is null or jsonb_typeof(p_farm) <> 'object' then
    raise exception 'create_farm: p_farm must be a JSON object';
  end if;
  v_id := coalesce(nullif(p_farm->>'id', ''), gen_random_uuid()::text);
  if exists (select 1 from public.farms where id = v_id) then
    raise exception 'create_farm: farm % already exists', v_id using errcode = 'unique_violation';
  end if;

  insert into public.farms (id, name, currency, language, species_weights, growth_curves, market_rates, created_at, created_by)
  values (
    v_id,
    coalesce(nullif(p_farm->>'name', ''), 'My farm'),
    coalesce(nullif(p_farm->>'currency', ''), 'INR'),
    coalesce(nullif(p_farm->>'language', ''), 'en'),
    coalesce(p_farm->'species_weights', '{}'::jsonb),
    nullif(p_farm->'growth_curves', 'null'::jsonb),
    nullif(p_farm->'market_rates', 'null'::jsonb),
    coalesce((p_farm->>'created_at')::timestamptz, now()),
    v_uid);
  insert into public.farm_members (farm_id, user_id, role) values (v_id, v_uid, 'owner');
  return v_id;
end $$;

-- Owner only. Invites an email address; the invite is redeemed by accept_invites()
-- once that person signs in. Re-inviting the same address replaces the pending invite.
create or replace function public.invite_member(p_farm_id text, p_email text, p_role text default 'worker') returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_email text := lower(trim(p_email));
  v_id uuid;
begin
  if public.my_role(p_farm_id) is distinct from 'owner' then
    raise insufficient_privilege using message = 'insufficient_privilege: only the farm owner may invite members';
  end if;
  if p_role not in ('owner', 'worker') then
    raise exception 'invite_member: role must be owner or worker';
  end if;
  if v_email is null or v_email = '' or position('@' in v_email) = 0 then
    raise exception 'invite_member: a valid email address is required';
  end if;
  delete from public.farm_invites where farm_id = p_farm_id and lower(email) = v_email and accepted_at is null;
  insert into public.farm_invites (farm_id, email, role, created_by)
  values (p_farm_id, v_email, p_role, auth.uid())
  returning id into v_id;
  return v_id;
end $$;

-- Owner only. Withdraws a pending invite.
create or replace function public.cancel_invite(p_invite_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_farm_id text;
begin
  select farm_id into v_farm_id from public.farm_invites where id = p_invite_id;
  if v_farm_id is null then return; end if;
  if public.my_role(v_farm_id) is distinct from 'owner' then
    raise insufficient_privilege using message = 'insufficient_privilege: only the farm owner may cancel invites';
  end if;
  delete from public.farm_invites where id = p_invite_id and accepted_at is null;
end $$;

-- Called by the client right after sign-in. Turns every pending invite for the
-- caller's email into a membership. Returns the number of invites accepted.
-- An existing membership is kept as is (an owner is never downgraded).
create or replace function public.accept_invites() returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_email text := lower(coalesce(auth.jwt() ->> 'email', (select u.email from auth.users u where u.id = v_uid)));
  v_n integer := 0;
  r record;
begin
  if v_uid is null or v_email is null then
    return 0;
  end if;
  for r in
    select id, farm_id, role from public.farm_invites
    where accepted_at is null and lower(email) = v_email
    order by created_at
  loop
    insert into public.farm_members (farm_id, user_id, role)
    values (r.farm_id, v_uid, r.role)
    on conflict (farm_id, user_id) do nothing;
    update public.farm_invites set accepted_at = now() where id = r.id;
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

-- Owner only. Members and pending invites of a farm, for the Members screen.
-- { members: [{ user_id, email, role, created_at }], invites: [{ id, email, role, created_at }] }
create or replace function public.list_members(p_farm_id text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if public.my_role(p_farm_id) is distinct from 'owner' then
    raise insufficient_privilege using message = 'insufficient_privilege: only the farm owner may list members';
  end if;
  return jsonb_build_object(
    'members', coalesce((
      select jsonb_agg(jsonb_build_object('user_id', m.user_id, 'email', u.email, 'role', m.role, 'created_at', m.created_at)
                       order by m.created_at)
      from public.farm_members m left join auth.users u on u.id = m.user_id
      where m.farm_id = p_farm_id), '[]'::jsonb),
    'invites', coalesce((
      select jsonb_agg(jsonb_build_object('id', i.id, 'email', i.email, 'role', i.role, 'created_at', i.created_at)
                       order by i.created_at)
      from public.farm_invites i
      where i.farm_id = p_farm_id and i.accepted_at is null), '[]'::jsonb));
end $$;

-- Owner only. Removes another member; the owner leaves by deleting the farm.
-- Rows the member created stay in the farm.
create or replace function public.remove_member(p_farm_id text, p_user_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.my_role(p_farm_id) is distinct from 'owner' then
    raise insufficient_privilege using message = 'insufficient_privilege: only the farm owner may remove members';
  end if;
  if p_user_id = auth.uid() then
    raise exception 'remove_member: the owner cannot remove themselves; use delete_farm';
  end if;
  delete from public.farm_members where farm_id = p_farm_id and user_id = p_user_id;
end $$;

-- Owner only. Hard-deletes the farm and every row, member and invite in it.
create or replace function public.delete_farm(p_farm_id text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.my_role(p_farm_id) is distinct from 'owner' then
    raise insufficient_privilege using message = 'insufficient_privilege: only the farm owner may delete the farm';
  end if;
  delete from public.farms where id = p_farm_id;  -- cascades to every synced table
end $$;

-- ---------------------------------------------------------------------------
-- Sync
-- ---------------------------------------------------------------------------

-- Rows changed since p_since (null = everything), soft-deleted ones included.
--   { "server_time": <timestamptz>, "tables": { "<table>": [ {row}, ... ], ... } }
-- Workers get money columns removed and never get the hidden tables. Store
-- server_time as the next p_since. Rows are ordered by (updated_at, id).
create or replace function public.pull_changes(p_farm_id text, p_since timestamptz default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_role text := public.my_role(p_farm_id);
  v_since timestamptz := coalesce(p_since, '-infinity'::timestamptz);
  v_tables jsonb := '{}'::jsonb;
  v_table text;
  v_rows jsonb;
  v_strip text[];
begin
  if v_role is null then
    raise insufficient_privilege using message = 'insufficient_privilege: not a member of this farm';
  end if;

  foreach v_table in array public.sync_tables() loop
    if v_role = 'worker' and v_table = any(public.worker_hidden_tables()) then
      continue;
    end if;
    v_strip := case when v_role = 'worker' then public.money_columns(v_table) else array[]::text[] end;
    execute format(
      'select coalesce(jsonb_agg((to_jsonb(t) - $3) order by t.updated_at, t.id), ''[]''::jsonb)
         from public.%I t where t.%I = $1 and t.updated_at > $2',
      v_table, case when v_table = 'farms' then 'id' else 'farm_id' end)
      into v_rows using p_farm_id, v_since, v_strip;
    v_tables := v_tables || jsonb_build_object(v_table, v_rows);
  end loop;

  return jsonb_build_object('server_time', now(), 'tables', v_tables);
end $$;

-- Applies rows from the phone: { "<table>": [ {row}, ... ], ... }.
--
-- Each row carries its columns in snake_case plus `client_updated_at` (the phone's
-- updatedAt). Last writer wins: a row is applied when the stored row does not
-- exist or `client_updated_at` is newer than the stored `updated_at`; otherwise it
-- is reported in `rejected` with reason 'stale'. The server then stamps its own
-- updated_at. Keys absent from a row are left untouched on update; a null clears
-- the column. farm_id, created_by and updated_at in the row are ignored.
--
-- Workers: a table outside worker_writable_tables(), or a money column with a
-- non-null value, raises insufficient_privilege and nothing from the push is
-- applied. A worker row with deleted_at set, or one that updates a row the worker
-- did not create, is rejected (the rest of the push still applies).
--
-- Returns { "applied": n, "rejected": [ { "table", "id", "reason" }, ... ] }.
create or replace function public.push_changes(p_farm_id text, p_changes jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_role text := public.my_role(p_farm_id);
  v_table text;
  v_rows jsonb;
  v_row jsonb;
  v_id text;
  v_table_cols text[];
  v_money text[];
  v_unknown text[];
  v_cols text[];
  v_set text;
  v_key_sql text;
  v_existing_updated_at timestamptz;
  v_existing_created_by uuid;
  v_client_updated_at timestamptz;
  v_applied integer := 0;
  v_rejected jsonb := '[]'::jsonb;
begin
  if v_role is null then
    raise insufficient_privilege using message = 'insufficient_privilege: not a member of this farm';
  end if;
  if p_changes is null or jsonb_typeof(p_changes) <> 'object' then
    raise exception 'push_changes: p_changes must be a JSON object keyed by table name';
  end if;

  for v_table, v_rows in select e.key, e.value from jsonb_each(p_changes) e loop
    if not (v_table = any(public.sync_tables())) then
      raise exception 'push_changes: unknown table %', v_table;
    end if;
    if v_role = 'worker' and not (v_table = any(public.worker_writable_tables())) then
      raise insufficient_privilege using message = format('insufficient_privilege: a worker may not write %s', v_table);
    end if;
    if jsonb_typeof(v_rows) <> 'array' then
      raise exception 'push_changes: % must be an array of rows', v_table;
    end if;

    select array_agg(c.column_name::text) into v_table_cols
    from information_schema.columns c where c.table_schema = 'public' and c.table_name = v_table;
    v_money := public.money_columns(v_table);
    v_key_sql := case when v_table = 'farms' then 't.id = $2' else 't.farm_id = $1 and t.id = $2' end;

    for v_row in select e.value from jsonb_array_elements(v_rows) e loop
      if jsonb_typeof(v_row) <> 'object' or nullif(v_row->>'id', '') is null then
        v_rejected := v_rejected || jsonb_build_object('table', v_table, 'id', v_row->>'id', 'reason', 'missing id');
        continue;
      end if;
      v_id := v_row->>'id';

      if v_role = 'worker' then
        if exists (select 1 from jsonb_each(v_row) e where e.key = any(v_money) and jsonb_typeof(e.value) <> 'null') then
          raise insufficient_privilege using message =
            format('insufficient_privilege: a worker may not write money columns of %s', v_table);
        end if;
        if v_row->'deleted_at' is not null and jsonb_typeof(v_row->'deleted_at') <> 'null' then
          v_rejected := v_rejected || jsonb_build_object('table', v_table, 'id', v_id, 'reason', 'workers cannot delete');
          continue;
        end if;
      end if;

      select array_agg(k) into v_unknown
      from jsonb_object_keys(v_row) k where k <> 'client_updated_at' and not (k = any(v_table_cols));
      if v_unknown is not null then
        v_rejected := v_rejected || jsonb_build_object('table', v_table, 'id', v_id,
          'reason', 'unknown columns: ' || array_to_string(v_unknown, ', '));
        continue;
      end if;
      if v_table = 'farms' and v_id <> p_farm_id then
        v_rejected := v_rejected || jsonb_build_object('table', v_table, 'id', v_id, 'reason', 'farm id mismatch');
        continue;
      end if;

      begin
        v_client_updated_at := (v_row->>'client_updated_at')::timestamptz;
        execute format('select t.updated_at, t.created_by from public.%I t where %s', v_table, v_key_sql)
          into v_existing_updated_at, v_existing_created_by using p_farm_id, v_id;

        if v_existing_updated_at is not null then
          if v_role = 'worker' and v_existing_created_by is distinct from v_uid then
            v_rejected := v_rejected || jsonb_build_object('table', v_table, 'id', v_id, 'reason', 'not created by caller');
            continue;
          end if;
          if v_client_updated_at is null then
            v_rejected := v_rejected || jsonb_build_object('table', v_table, 'id', v_id, 'reason', 'missing client_updated_at');
            continue;
          end if;
          if v_client_updated_at <= v_existing_updated_at then
            v_rejected := v_rejected || jsonb_build_object('table', v_table, 'id', v_id, 'reason', 'stale');
            continue;
          end if;
        end if;

        v_row := (v_row - 'client_updated_at' - 'updated_at' - 'created_by' - 'farm_id')
                 || jsonb_build_object('created_by', coalesce(v_existing_created_by, v_uid));
        if v_table <> 'farms' then
          v_row := v_row || jsonb_build_object('farm_id', p_farm_id);
        end if;
        select array_agg(k) into v_cols from jsonb_object_keys(v_row) k;

        if v_existing_updated_at is null then
          execute format(
            'insert into public.%1$I (%2$s) select %2$s from jsonb_populate_record(null::public.%1$I, $1)',
            v_table, (select string_agg(quote_ident(c), ', ') from unnest(v_cols) c))
            using v_row;
        else
          -- Only the columns present in the row change; the trigger bumps updated_at.
          select coalesce(string_agg(format('%I = r.%I', c, c), ', '), 'id = r.id') into v_set
          from unnest(v_cols) c
          where c not in ('id', 'farm_id', 'created_by') and not (v_role = 'worker' and c = any(v_money));
          execute format(
            'update public.%1$I t set %2$s from jsonb_populate_record(null::public.%1$I, $3) r where %3$s',
            v_table, v_set, v_key_sql)
            using p_farm_id, v_id, v_row;
        end if;
        v_applied := v_applied + 1;
      exception when others then
        v_rejected := v_rejected || jsonb_build_object('table', v_table, 'id', v_id, 'reason', sqlerrm);
      end;
    end loop;
  end loop;

  return jsonb_build_object('applied', v_applied, 'rejected', v_rejected);
end $$;

-- ===========================================================================
-- grants.sql
-- ===========================================================================

-- Farmers Captain: role grants. Run last, after schema.sql and functions.sql.
--
-- Supabase-specific (the roles anon / authenticated exist only there), which is
-- why it lives apart from the schema and functions that the PGlite tests load.
--
-- Signed-out clients (anon) get nothing. Signed-in clients (authenticated) may
-- call the functions; direct table access is still governed by row-level
-- security in schema.sql (owners only). The functions are security definer and
-- run as their owner, so they do not need table grants themselves.

revoke all on all tables in schema public from anon;
revoke execute on all functions in schema public from anon, public;

grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant execute on all functions in schema public to authenticated;

-- Objects created by future upgrades get the same treatment.
alter default privileges in schema public revoke execute on functions from anon, public;
alter default privileges in schema public grant execute on functions to authenticated;
alter default privileges in schema public grant select, insert, update, delete on tables to authenticated;
