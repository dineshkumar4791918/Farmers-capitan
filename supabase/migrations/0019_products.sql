-- Migration 0019: products (docs/superpowers/specs/2026-12-22-products-and-desktop-design.md, Part B).
--
-- A farm may make things from what it produces: paneer from milk, oil from copra. A product is
-- defined by the owner (products); each batch made, and each lot sold, used at home or spoiled,
-- is a product log (product_logs), which a worker may add and edit as they do a feed log.
-- farms.makes_products turns the whole of it on.
--
-- Money is in four columns and nowhere else: products.sale_price and raw_price,
-- product_logs.input_costs and price_per_unit. All four are nullable, join money_columns(), and
-- so never reach a worker and are refused from one. input_costs is separate from inputs for that
-- reason: the rule strips whole columns, and a worker needs to see what went into a batch.
--
-- push_changes, pull_changes and the row quota read sync_tables() and information_schema, so they
-- are unchanged. Idempotent.

alter table public.farms add column if not exists makes_products boolean;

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

-- Same trigger, pull index, policies and grants as every synced table (migrations 0001 and 0011).
drop trigger if exists set_updated_at on public.products;
create trigger set_updated_at before insert or update on public.products
  for each row execute function public.set_updated_at();
create index if not exists products_farm_updated_idx on public.products (farm_id, updated_at);
alter table public.products enable row level security;
drop policy if exists "owner: select" on public.products;
drop policy if exists "owner: insert" on public.products;
drop policy if exists "owner: update" on public.products;
drop policy if exists "owner: delete" on public.products;
create policy "owner: select" on public.products for select using (
  exists (select 1 from public.farm_members m where m.farm_id = products.farm_id and m.user_id = auth.uid() and m.role = 'owner'));
create policy "owner: insert" on public.products for insert with check (
  exists (select 1 from public.farm_members m where m.farm_id = products.farm_id and m.user_id = auth.uid() and m.role = 'owner'));
create policy "owner: update" on public.products for update using (
  exists (select 1 from public.farm_members m where m.farm_id = products.farm_id and m.user_id = auth.uid() and m.role = 'owner'))
  with check (
  exists (select 1 from public.farm_members m where m.farm_id = products.farm_id and m.user_id = auth.uid() and m.role = 'owner'));
create policy "owner: delete" on public.products for delete using (
  exists (select 1 from public.farm_members m where m.farm_id = products.farm_id and m.user_id = auth.uid() and m.role = 'owner'));

revoke all on public.products from anon;
grant select, insert, update, delete on public.products to authenticated;

drop trigger if exists set_updated_at on public.product_logs;
create trigger set_updated_at before insert or update on public.product_logs
  for each row execute function public.set_updated_at();
create index if not exists product_logs_farm_updated_idx on public.product_logs (farm_id, updated_at);
alter table public.product_logs enable row level security;
drop policy if exists "owner: select" on public.product_logs;
drop policy if exists "owner: insert" on public.product_logs;
drop policy if exists "owner: update" on public.product_logs;
drop policy if exists "owner: delete" on public.product_logs;
create policy "owner: select" on public.product_logs for select using (
  exists (select 1 from public.farm_members m where m.farm_id = product_logs.farm_id and m.user_id = auth.uid() and m.role = 'owner'));
create policy "owner: insert" on public.product_logs for insert with check (
  exists (select 1 from public.farm_members m where m.farm_id = product_logs.farm_id and m.user_id = auth.uid() and m.role = 'owner'));
create policy "owner: update" on public.product_logs for update using (
  exists (select 1 from public.farm_members m where m.farm_id = product_logs.farm_id and m.user_id = auth.uid() and m.role = 'owner'))
  with check (
  exists (select 1 from public.farm_members m where m.farm_id = product_logs.farm_id and m.user_id = auth.uid() and m.role = 'owner'));
create policy "owner: delete" on public.product_logs for delete using (
  exists (select 1 from public.farm_members m where m.farm_id = product_logs.farm_id and m.user_id = auth.uid() and m.role = 'owner'));

revoke all on public.product_logs from anon;
grant select, insert, update, delete on public.product_logs to authenticated;

-- The new tables join the sync. pull_changes and the row quota walk this list; push_changes only
-- checks names against it and takes the tables in the order jsonb_each gives, so the phone sends a
-- product in a push before the logs that name it (src/sync/engine.ts).
create or replace function public.sync_tables() returns text[]
language sql immutable set search_path = public as $$
  select array['farms', 'pens', 'animals', 'batches', 'batch_events', 'feed_items', 'feed_purchases',
               'feed_logs', 'weight_logs', 'output_logs', 'health_logs', 'expenses', 'breedings', 'pen_moves',
               'crop_types', 'products', 'product_logs']
$$;

-- A worker records batches and sales; only an owner defines a product.
create or replace function public.worker_writable_tables() returns text[]
language sql immutable set search_path = public as $$
  select array['batch_events', 'feed_logs', 'weight_logs', 'output_logs', 'health_logs', 'pen_moves', 'product_logs']
$$;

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
    when 'products' then array['sale_price', 'raw_price']
    when 'product_logs' then array['input_costs', 'price_per_unit']
    else array[]::text[]
  end
$$;

-- create_farm carries the switch, as it does `keeps`: the first sync of an uploaded farm pulls the
-- farm row back over the phone's, and would otherwise turn products off on the phone that had them on.
-- It carries the owner's note too: migration 0018 added the column and left this function alone, so
-- a note written before the upload was lost the same way.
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

  insert into public.farms (id, name, currency, language, species_weights, growth_curves, market_rates, health_schedules, keeps, makes_products, note, created_at, created_by)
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
    (p_farm->>'makes_products')::boolean,
    nullif(p_farm->>'note', ''),
    coalesce((p_farm->>'created_at')::timestamptz, now()),
    v_uid);
  insert into public.farm_members (farm_id, user_id, role) values (v_id, v_uid, 'owner');
  return v_id;
end $$;

-- A new product log whose product is missing or deleted is refused, as migration 0016 does for the
-- other logs. An edit of a stored one still lands.
create or replace function public.reference_missing(p_farm_id text, p_table text, p_row jsonb) returns text
language plpgsql stable security definer set search_path = public as $$
declare
  v_type text;
  v_id text;
  v_ok boolean;
begin
  if not (p_table = any(array['feed_logs', 'weight_logs', 'output_logs', 'health_logs', 'pen_moves', 'batch_events',
                               'product_logs'])) then
    return null;
  end if;
  if p_table = 'batch_events' then
    v_id := p_row->>'batch_id';
    select exists (select 1 from public.batches b where b.farm_id = p_farm_id and b.id = v_id and b.deleted_at is null) into v_ok;
    if not v_ok then return 'batches/' || coalesce(v_id, ''); end if;
    return null;
  end if;
  if p_table = 'product_logs' then
    v_id := p_row->>'product_id';
    select exists (select 1 from public.products p where p.farm_id = p_farm_id and p.id = v_id and p.deleted_at is null) into v_ok;
    if not v_ok then return 'products/' || coalesce(v_id, ''); end if;
    return null;
  end if;
  v_type := p_row->>'target_type';
  v_id := p_row->>'target_id';
  if v_type = 'animal' then
    select exists (select 1 from public.animals a where a.farm_id = p_farm_id and a.id = v_id and a.deleted_at is null) into v_ok;
    if not v_ok then return 'animals/' || coalesce(v_id, ''); end if;
  elsif v_type = 'batch' then
    select exists (select 1 from public.batches b where b.farm_id = p_farm_id and b.id = v_id and b.deleted_at is null) into v_ok;
    if not v_ok then return 'batches/' || coalesce(v_id, ''); end if;
  elsif v_type = 'pen' then
    select exists (select 1 from public.pens p where p.farm_id = p_farm_id and p.id = v_id and p.deleted_at is null) into v_ok;
    if not v_ok then return 'pens/' || coalesce(v_id, ''); end if;
  end if;
  if p_table = 'feed_logs' then
    v_id := p_row->>'feed_item_id';
    select exists (select 1 from public.feed_items f where f.farm_id = p_farm_id and f.id = v_id and f.deleted_at is null) into v_ok;
    if not v_ok then return 'feed_items/' || coalesce(v_id, ''); end if;
  elsif p_table = 'pen_moves' then
    v_id := p_row->>'pen_id';
    select exists (select 1 from public.pens p where p.farm_id = p_farm_id and p.id = v_id and p.deleted_at is null) into v_ok;
    if not v_ok then return 'pens/' || coalesce(v_id, ''); end if;
  end if;
  return null;
end $$;
