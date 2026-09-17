-- Migration 0008: quotas, so one account cannot exhaust the project.
--
-- Sign-in creates an account for any email that asks (auth.signInWithOtp with
-- shouldCreateUser: true, which is what makes an invited worker's first sign-in work), and the
-- publishable key ships in the bundle. Anyone who finds the app can therefore reach create_farm
-- and push_changes. Nothing until now put a ceiling on what one of them could store, on a free
-- project with 500 MB of database and no managed backups.
--
-- Three ceilings, all enforced in the security-definer functions the client calls, never in the
-- client:
--   max_farms_per_owner()   farms one account may own
--   max_rows_per_farm()     synced rows one farm may hold; further inserts are refused, edits
--                           and deletes always go through, so a full farm can still be
--                           corrected and cleaned up
--   max_pending_invites()   invites one farm may have outstanding
--
-- They are abuse ceilings, not product limits: a real smallholding with three years of daily
-- logs sits around 50 000 rows, two hundred times under the row ceiling. What they do NOT do is
-- limit how many accounts exist; that is Supabase's auth rate limiting, and an allowlist in
-- create_farm if it is ever needed (docs/CLOUD.md).
--
-- The row count is taken once per push, and only when that push actually has a row to insert,
-- from the (farm_id, updated_at) indexes every synced table already carries. A trigger-kept
-- counter would be cheaper per push and would be one more thing that can drift from the truth.
--
-- Idempotent.

-- ---------------------------------------------------------------------------
-- Constants
-- ---------------------------------------------------------------------------

create or replace function public.max_farms_per_owner() returns integer
language sql immutable set search_path = public as $$ select 3 $$;

create or replace function public.max_rows_per_farm() returns bigint
language sql immutable set search_path = public as $$ select 250000::bigint $$;

create or replace function public.max_pending_invites() returns integer
language sql immutable set search_path = public as $$ select 50 $$;

-- ---------------------------------------------------------------------------
-- Counting
-- ---------------------------------------------------------------------------

-- Synced rows a farm holds, soft-deleted ones included: a tombstone is stored like any other
-- row and this is a ceiling on storage, not on live animals. `farms` is left out; it is one row.
create or replace function public.farm_row_count(p_farm_id text) returns bigint
language plpgsql stable security definer set search_path = public as $$
declare
  v_table text;
  v_n bigint;
  v_total bigint := 0;
begin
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
-- create_farm: a ceiling on farms per account
-- ---------------------------------------------------------------------------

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

  insert into public.farms (id, name, currency, language, species_weights, growth_curves, market_rates, health_schedules, created_at, created_by)
  values (
    v_id,
    coalesce(nullif(p_farm->>'name', ''), 'My farm'),
    coalesce(nullif(p_farm->>'currency', ''), 'INR'),
    coalesce(nullif(p_farm->>'language', ''), 'en'),
    coalesce(p_farm->'species_weights', '{}'::jsonb),
    nullif(p_farm->'growth_curves', 'null'::jsonb),
    nullif(p_farm->'market_rates', 'null'::jsonb),
    nullif(p_farm->'health_schedules', 'null'::jsonb),
    coalesce((p_farm->>'created_at')::timestamptz, now()),
    v_uid);
  insert into public.farm_members (farm_id, user_id, role) values (v_id, v_uid, 'owner');
  return v_id;
end $$;

-- ---------------------------------------------------------------------------
-- invite_member: a ceiling on outstanding invites
-- ---------------------------------------------------------------------------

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

-- ---------------------------------------------------------------------------
-- push_changes: a ceiling on rows per farm
-- ---------------------------------------------------------------------------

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
