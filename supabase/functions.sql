-- Farmers Captain: sync and membership functions (backlog item 4, docs/SYNC_DESIGN.md).
--
-- READABLE SNAPSHOT of the functions as the migrations in supabase/migrations/ leave them
-- (see the note at the top of schema.sql; sql.test.ts compares every function body). A
-- change goes into a new migration and here. Idempotent (create or replace).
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
               'feed_logs', 'weight_logs', 'output_logs', 'health_logs', 'expenses', 'breedings', 'pen_moves',
               'crop_types', 'products', 'product_logs']
$$;

-- Tables a worker may insert into and update (own rows only).
create or replace function public.worker_writable_tables() returns text[]
language sql immutable set search_path = public as $$
  select array['batch_events', 'feed_logs', 'weight_logs', 'output_logs', 'health_logs', 'pen_moves', 'product_logs']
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
    when 'products' then array['sale_price', 'raw_price']
    when 'product_logs' then array['input_costs', 'price_per_unit']
    else array[]::text[]
  end
$$;

-- Quotas (migration 0008). Abuse ceilings, not product limits: sign-in creates an account
-- for any email that asks, so nothing else stops one account from filling the project.
create or replace function public.max_farms_per_owner() returns integer
language sql immutable set search_path = public as $$ select 3 $$;

create or replace function public.max_rows_per_farm() returns bigint
language sql immutable set search_path = public as $$ select 250000::bigint $$;

create or replace function public.max_pending_invites() returns integer
language sql immutable set search_path = public as $$ select 50 $$;

-- ---------------------------------------------------------------------------
-- Usage
-- ---------------------------------------------------------------------------

-- Synced rows a farm holds, soft-deleted ones included: a tombstone is stored like any other
-- row and this is a ceiling on storage, not on live animals. `farms` is left out; it is one row.
-- Members only (migration 0010): the number is behind a check of its own, not only behind the
-- grants, because 0008 inherited grants that did not attach and left this reachable signed out.
create or replace function public.farm_row_count(p_farm_id text) returns bigint
language plpgsql stable security definer set search_path = public as $$
declare
  v_table text;
  v_n bigint;
  v_total bigint := 0;
begin
  if public.my_role(p_farm_id) is null then
    raise insufficient_privilege using message = 'insufficient_privilege: not a member of this farm';
  end if;
  foreach v_table in array public.sync_tables() loop
    if v_table = 'farms' then continue; end if;
    execute format('select count(*) from public.%I where farm_id = $1', v_table) into v_n using p_farm_id;
    v_total := v_total + v_n;
  end loop;
  return v_total;
end $$;

-- What the Cloud screen shows so a farm is warned long before it is refused.
-- { rows, max_rows, farms, max_farms }
create or replace function public.farm_usage(p_farm_id text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if public.my_role(p_farm_id) is null then
    raise insufficient_privilege using message = 'insufficient_privilege: not a member of this farm';
  end if;
  return jsonb_build_object(
    'rows', public.farm_row_count(p_farm_id),
    'max_rows', public.max_rows_per_farm(),
    'farms', (select count(*) from public.farm_members m join public.farms f on f.id = m.farm_id
              where m.user_id = auth.uid() and m.role = 'owner' and f.deleted_at is null),
    'max_farms', public.max_farms_per_owner());
end $$;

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
-- Refuses once the caller already owns max_farms_per_owner() of them (migration 0008).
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

-- Owner only. Invites an email address; the invite is redeemed by accept_invites()
-- once that person signs in. Re-inviting the same address replaces the pending invite.
-- Refuses past max_pending_invites() outstanding ones (migration 0008).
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
  if (select count(*) from public.farm_invites where farm_id = p_farm_id and accepted_at is null)
     >= public.max_pending_invites() then
    raise insufficient_privilege using message = format(
      'insufficient_privilege: this farm already has %s invites waiting to be accepted', public.max_pending_invites());
  end if;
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

-- Any member removes their own membership (migration 0015). The only owner may not leave: a
-- farm with no owner could never be invited to, managed or deleted again; they delete the farm
-- instead. An owner may leave when another owner remains.
create or replace function public.leave_farm(p_farm_id text) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_role text := public.my_role(p_farm_id);
  v_owners integer;
begin
  if v_role is null then
    raise insufficient_privilege using message = 'insufficient_privilege: not a member of this farm';
  end if;
  if v_role = 'owner' then
    select count(*) into v_owners from public.farm_members where farm_id = p_farm_id and role = 'owner';
    if v_owners <= 1 then
      raise exception 'leave_farm: the only owner cannot leave the farm; use delete_farm';
    end if;
  end if;
  delete from public.farm_members where farm_id = p_farm_id and user_id = auth.uid();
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
--
-- In pages (migration 0015): with p_limit each table returns at most that many rows and the
-- result carries "next": { "<table>": { "updated_at", "id" } } for every table cut short; pass
-- it back as p_cursor and ask again until "next" is empty. server_time is the first page's.
create or replace function public.pull_changes(
  p_farm_id text,
  p_since timestamptz default null,
  p_limit integer default null,
  p_cursor jsonb default null
) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_role text := public.my_role(p_farm_id);
  v_since timestamptz := coalesce(p_since, '-infinity'::timestamptz);
  v_tables jsonb := '{}'::jsonb;
  v_next jsonb := '{}'::jsonb;
  v_table text;
  v_rows jsonb;
  v_strip text[];
  v_after_at timestamptz;
  v_after_id text;
  v_n integer;
begin
  if v_role is null then
    raise insufficient_privilege using message = 'insufficient_privilege: not a member of this farm';
  end if;
  if p_limit is not null and p_limit < 1 then
    raise exception 'pull_changes: p_limit must be at least 1';
  end if;

  foreach v_table in array public.sync_tables() loop
    if v_role = 'worker' and v_table = any(public.worker_hidden_tables()) then
      continue;
    end if;
    v_strip := case when v_role = 'worker' then public.money_columns(v_table) else array[]::text[] end;
    v_after_at := (p_cursor -> v_table ->> 'updated_at')::timestamptz;
    v_after_id := p_cursor -> v_table ->> 'id';
    -- One row past the page, to know whether there is more without a second count.
    execute format(
      'select coalesce(jsonb_agg((to_jsonb(t) - $3) order by t.updated_at, t.id), ''[]''::jsonb)
         from (select * from public.%I t where t.%I = $1 and t.updated_at > $2
                 and ($4::timestamptz is null or (t.updated_at, t.id) > ($4, $5))
               order by t.updated_at, t.id limit $6) t',
      v_table, case when v_table = 'farms' then 'id' else 'farm_id' end)
      into v_rows using p_farm_id, v_since, v_strip, v_after_at, v_after_id, p_limit + 1;
    v_n := jsonb_array_length(v_rows);
    if p_limit is not null and v_n > p_limit then
      v_rows := (select coalesce(jsonb_agg(e.value order by e.ordinality), '[]'::jsonb)
                   from jsonb_array_elements(v_rows) with ordinality e where e.ordinality <= p_limit);
      v_next := v_next || jsonb_build_object(v_table, jsonb_build_object(
        'updated_at', v_rows -> (p_limit - 1) ->> 'updated_at', 'id', v_rows -> (p_limit - 1) ->> 'id'));
    end if;
    v_tables := v_tables || jsonb_build_object(v_table, v_rows);
  end loop;

  return jsonb_build_object('server_time', now(), 'tables', v_tables)
         || case when v_next = '{}'::jsonb then '{}'::jsonb else jsonb_build_object('next', v_next) end;
end $$;

-- What a new log row points at that is not there (migration 0016): the live animal, batch or
-- pen it targets, the feed item it names, the batch it counts, the pen it moves into, the
-- product it is about (migration 0019). Returns
-- '<table>/<id>' for the first thing missing, null when everything is there. Only the log
-- tables are checked, and only on insert: an edit of a row already stored must always land, or
-- a correction could be refused for a pen deleted since. A soft-deleted row counts as missing,
-- because the phone that wrote the log had not yet heard of the delete.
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

-- Applies rows from the phone: { "<table>": [ {row}, ... ], ... }.
--
-- Each row carries its columns in snake_case plus `client_updated_at` (the phone's
-- updatedAt). Last writer wins: a row is applied when the stored row does not
-- exist or `client_updated_at` is newer than the stored `updated_at`; otherwise it
-- is reported in `rejected` with reason 'stale'. The server then stamps its own
-- updated_at. Keys absent from a row are left untouched on update; a null clears
-- the column. farm_id, created_by and updated_at in the row are ignored.
--
-- A soft delete is final: once the stored row carries deleted_at, a row without
-- deleted_at (null or absent) is rejected with reason 'deleted' whatever its
-- client_updated_at, so an edit made on a phone that had not yet received the
-- delete cannot resurrect the row (migration 0004). A row that keeps the
-- tombstone follows last-writer-wins as usual.
--
-- Workers: a table outside worker_writable_tables(), or a money column with a
-- non-null value, raises insufficient_privilege and nothing from the push is
-- applied. A worker row with deleted_at set, or one that updates a row the worker
-- did not create, is rejected (the rest of the push still applies).
--
-- A row that would take the farm past max_rows_per_farm() is rejected with reason
-- 'farm is full' (migration 0008). Only inserts are refused; edits and deletes always
-- apply, so a farm at the ceiling can still be corrected and cleaned up.
--
-- A new log row whose target, feed item, batch or pen is missing or deleted in the farm is
-- rejected with reason 'missing reference: <table>/<id>' (migration 0016, reference_missing);
-- the phone drops it. Edits are not checked, so a correction always lands.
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
  v_existing_deleted_at timestamptz;
  v_client_updated_at timestamptz;
  v_applied integer := 0;
  v_rejected jsonb := '[]'::jsonb;
  -- Null until this push's first insert; counted once then, and only if there is one.
  v_rows_used bigint;
  v_rows_max bigint := public.max_rows_per_farm();
  v_missing text;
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
        execute format('select t.updated_at, t.created_by, t.deleted_at from public.%I t where %s', v_table, v_key_sql)
          into v_existing_updated_at, v_existing_created_by, v_existing_deleted_at using p_farm_id, v_id;

        if v_existing_updated_at is not null then
          if v_role = 'worker' and v_existing_created_by is distinct from v_uid then
            v_rejected := v_rejected || jsonb_build_object('table', v_table, 'id', v_id, 'reason', 'not created by caller');
            continue;
          end if;
          if v_existing_deleted_at is not null and (v_row->'deleted_at' is null or jsonb_typeof(v_row->'deleted_at') = 'null') then
            v_rejected := v_rejected || jsonb_build_object('table', v_table, 'id', v_id, 'reason', 'deleted');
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
          -- The row ceiling (migration 0008) applies to new rows only: an edit or a delete must
          -- always land, or a full farm could never be corrected or cleaned up again.
          if v_rows_used is null then v_rows_used := public.farm_row_count(p_farm_id); end if;
          if v_table <> 'farms' and v_rows_used >= v_rows_max then
            v_rejected := v_rejected || jsonb_build_object('table', v_table, 'id', v_id, 'reason', 'farm is full');
            continue;
          end if;
          -- A log against something the farm no longer has (migration 0016).
          v_missing := public.reference_missing(p_farm_id, v_table, v_row);
          if v_missing is not null then
            v_rejected := v_rejected || jsonb_build_object('table', v_table, 'id', v_id, 'reason', 'missing reference: ' || v_missing);
            continue;
          end if;
          execute format(
            'insert into public.%1$I (%2$s) select %2$s from jsonb_populate_record(null::public.%1$I, $1)',
            v_table, (select string_agg(quote_ident(c), ', ') from unnest(v_cols) c))
            using v_row;
          v_rows_used := v_rows_used + 1;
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

-- ---------------------------------------------------------------------------
-- Crash reports (migration 0009)
-- ---------------------------------------------------------------------------

create or replace function public.max_error_reports_per_call() returns integer
language sql immutable set search_path = public as $$ select 20 $$;

create or replace function public.max_error_reports_per_day() returns integer
language sql immutable set search_path = public as $$ select 100 $$;

-- Days a report is kept.
create or replace function public.error_report_days() returns integer
language sql immutable set search_path = public as $$ select 30 $$;

-- Stores redacted crash entries for a farm the caller belongs to. Input is the array the phone
-- holds (src/lib/errorLog.ts ErrorEntry, camelCase keys are not used here: snake_case like every
-- other call). Returns the number stored; entries past the per-call or per-day ceiling are
-- dropped rather than raising, so a phone with a full buffer is never stuck retrying.
create or replace function public.report_error(p_farm_id text, p_entries jsonb) returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_today integer;
  v_room integer;
  v_entry jsonb;
  v_n integer := 0;
begin
  if public.my_role(p_farm_id) is null then
    raise insufficient_privilege using message = 'insufficient_privilege: not a member of this farm';
  end if;
  if p_entries is null or jsonb_typeof(p_entries) <> 'array' then
    raise exception 'report_error: p_entries must be a JSON array';
  end if;

  select count(*) into v_today from public.error_reports
  where user_id = v_uid and received_at > now() - interval '1 day';
  v_room := least(public.max_error_reports_per_call(), public.max_error_reports_per_day() - v_today);
  if v_room <= 0 then
    return 0;
  end if;

  for v_entry in select e.value from jsonb_array_elements(p_entries) e loop
    exit when v_n >= v_room;
    if jsonb_typeof(v_entry) <> 'object' or nullif(v_entry->>'message', '') is null then
      continue;
    end if;
    insert into public.error_reports (farm_id, user_id, at, message, stack, screen, version, user_agent, language)
    values (
      p_farm_id,
      v_uid,
      coalesce((v_entry->>'at')::timestamptz, now()),
      left(v_entry->>'message', 500),
      left(v_entry->>'stack', 4000),
      left(v_entry->>'screen', 200),
      left(v_entry->>'version', 40),
      left(v_entry->>'userAgent', 300),
      left(v_entry->>'language', 16));
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

-- Deletes reports older than error_report_days(). Returns how many went. Called daily by the
-- keep-alive workflow; safe for anyone signed in to call, since it only removes old rows.
create or replace function public.purge_error_reports() returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_n integer;
begin
  delete from public.error_reports
  where received_at < now() - (public.error_report_days() || ' days')::interval;
  get diagnostics v_n = row_count;
  return v_n;
end $$;

-- Liveness check for the keep-alive job (docs/CLOUD.md). The only function an
-- anonymous caller may run: it touches no table and returns a constant.
create or replace function public.ping() returns text
language sql stable set search_path = public as $$
  select 'ok'::text
$$;
