-- Migration 0016: server-side referential checks (docs/PRODUCT_PLAN.md, Deferred: sync and
-- server, hardening #1).
--
-- A worker offline for a day logs feed against a pen the owner deleted that morning. Until now
-- the server took the row and every phone showed it against "?" for ever. Now a new log row
-- whose target, feed item, batch or pen is missing or soft-deleted in the farm is refused with
-- reason 'missing reference: <table>/<id>', and the phone that sent it drops it: the thing it
-- was about is gone, and a row nobody can read was never worth keeping. Edits are not checked,
-- so a correction of a row already stored always lands. Idempotent: replaces push_changes in
-- place and adds one helper.

-- What a new log row points at that is not there (migration 0016): the live animal, batch or
-- pen it targets, the feed item it names, the batch it counts, the pen it moves into. Returns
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
  if not (p_table = any(array['feed_logs', 'weight_logs', 'output_logs', 'health_logs', 'pen_moves', 'batch_events'])) then
    return null;
  end if;
  if p_table = 'batch_events' then
    v_id := p_row->>'batch_id';
    select exists (select 1 from public.batches b where b.farm_id = p_farm_id and b.id = v_id and b.deleted_at is null) into v_ok;
    if not v_ok then return 'batches/' || coalesce(v_id, ''); end if;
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

revoke execute on function public.reference_missing(text, text, jsonb) from anon, public;
grant execute on function public.reference_missing(text, text, jsonb) to authenticated;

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
