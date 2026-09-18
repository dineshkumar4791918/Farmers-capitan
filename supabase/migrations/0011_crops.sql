-- Migration 0011: crops (docs/PRODUCT_PLAN.md item 15).
--
-- A farm may keep animals, crops, or both. A crop is a user-defined type (crop_types, one row
-- per crop the farm grows, like a feed item); a plot is a pen with an area; a season of a crop
-- on a plot is a batch with kind 'crop'; an input (fertilizer, seed, ...) is a feed item with a
-- category; a harvest is an output log of type 'harvest' in the crop type's unit. Nothing here
-- is money: workers receive every new column and the new table, and the money they never see
-- stays what it was (a lot's purchase_price is its seed cost, a harvest's price_per_unit its
-- sale price, both already in money_columns()).
--
-- push_changes / pull_changes read the column list from information_schema, so the new columns
-- need nothing beyond being added; the new table joins sync_tables() and gets the same trigger,
-- pull index and row-level security as every synced table. Grants are said out loud, as
-- migration 0010 learned to. Idempotent.

alter table public.farms add column if not exists keeps text;

alter table public.pens add column if not exists kind text;
alter table public.pens add column if not exists area double precision;
alter table public.pens add column if not exists area_unit text;

alter table public.batches add column if not exists kind text;
alter table public.batches add column if not exists crop_type_id text;
alter table public.batches add column if not exists area_planted double precision;
alter table public.batches add column if not exists area_unit text;
alter table public.batches add column if not exists stage_dates jsonb;

alter table public.feed_items add column if not exists category text;

create table if not exists public.crop_types (
  id         text not null,
  farm_id    text not null references public.farms (id) on delete cascade,
  name       text not null,
  name_ta    text,
  shape      text not null default 'season',
  unit       text not null default 'kg',
  stages     jsonb,
  schedules  jsonb,
  notes      text,
  created_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  primary key (farm_id, id)
);

-- Same trigger, pull index and policies as the do-block of migration 0001 gives every synced table.
drop trigger if exists set_updated_at on public.crop_types;
create trigger set_updated_at before insert or update on public.crop_types
  for each row execute function public.set_updated_at();
create index if not exists crop_types_farm_updated_idx on public.crop_types (farm_id, updated_at);
alter table public.crop_types enable row level security;
drop policy if exists "owner: select" on public.crop_types;
drop policy if exists "owner: insert" on public.crop_types;
drop policy if exists "owner: update" on public.crop_types;
drop policy if exists "owner: delete" on public.crop_types;
create policy "owner: select" on public.crop_types for select using (
  exists (select 1 from public.farm_members m where m.farm_id = crop_types.farm_id and m.user_id = auth.uid() and m.role = 'owner'));
create policy "owner: insert" on public.crop_types for insert with check (
  exists (select 1 from public.farm_members m where m.farm_id = crop_types.farm_id and m.user_id = auth.uid() and m.role = 'owner'));
create policy "owner: update" on public.crop_types for update using (
  exists (select 1 from public.farm_members m where m.farm_id = crop_types.farm_id and m.user_id = auth.uid() and m.role = 'owner'))
  with check (
  exists (select 1 from public.farm_members m where m.farm_id = crop_types.farm_id and m.user_id = auth.uid() and m.role = 'owner'));
create policy "owner: delete" on public.crop_types for delete using (
  exists (select 1 from public.farm_members m where m.farm_id = crop_types.farm_id and m.user_id = auth.uid() and m.role = 'owner'));

revoke all on public.crop_types from anon;
grant select, insert, update, delete on public.crop_types to authenticated;

-- The new table joins the sync. Owner-only to write (a worker logs applications and harvests,
-- never defines a crop), so worker_writable_tables() is unchanged; not money, so workers pull it.
create or replace function public.sync_tables() returns text[]
language sql immutable set search_path = public as $$
  select array['farms', 'pens', 'animals', 'batches', 'batch_events', 'feed_items', 'feed_purchases',
               'feed_logs', 'weight_logs', 'output_logs', 'health_logs', 'expenses', 'breedings', 'pen_moves',
               'crop_types']
$$;

-- create_farm carries what the farm keeps, so a farm made on one phone opens with the same tabs on another.
create or replace function public.create_farm(p_farm jsonb) returns text
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_id text;
  v_owned integer;
begin
  if v_uid is null then
    raise insufficient_privilege using message = 'insufficient_privilege: sign in first';
  end if;
  if p_farm is null or jsonb_typeof(p_farm) <> 'object' then
    raise exception 'create_farm: p_farm must be a JSON object';
  end if;
  select count(*) into v_owned
  from public.farm_members m join public.farms f on f.id = m.farm_id
  where m.user_id = v_uid and m.role = 'owner' and f.deleted_at is null;
  if v_owned >= public.max_farms_per_owner() then
    raise insufficient_privilege using message = format(
      'insufficient_privilege: this account already owns %s farms, the most it may own', public.max_farms_per_owner());
  end if;
  v_id := coalesce(nullif(p_farm->>'id', ''), gen_random_uuid()::text);
  if exists (select 1 from public.farms where id = v_id) then
    raise exception 'create_farm: farm % already exists', v_id using errcode = 'unique_violation';
  end if;

  insert into public.farms (id, name, currency, language, species_weights, growth_curves, market_rates, health_schedules, keeps, created_at, created_by)
  values (
    v_id,
    coalesce(nullif(p_farm->>'name', ''), 'My farm'),
    coalesce(nullif(p_farm->>'currency', ''), 'INR'),
    coalesce(nullif(p_farm->>'language', ''), 'en'),
    coalesce(p_farm->'species_weights', '{}'::jsonb),
    nullif(p_farm->'growth_curves', 'null'::jsonb),
    nullif(p_farm->'market_rates', 'null'::jsonb),
    nullif(p_farm->'health_schedules', 'null'::jsonb),
    nullif(p_farm->>'keeps', ''),
    coalesce((p_farm->>'created_at')::timestamptz, now()),
    v_uid);
  insert into public.farm_members (farm_id, user_id, role) values (v_id, v_uid, 'owner');
  return v_id;
end $$;
