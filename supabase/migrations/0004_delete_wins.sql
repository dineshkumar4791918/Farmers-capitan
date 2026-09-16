-- Migration 0004: a soft delete is final (docs/SYNC_DESIGN.md, "Client notes" on tombstones).
--
-- Before this, push_changes applied any row whose client_updated_at was newer than the
-- stored updated_at, including a row without deleted_at on top of a soft-deleted one: an
-- edit made on a phone that had not yet received the delete resurrected the row on every
-- phone. push_changes now rejects such a row with reason 'deleted'; the engine treats that
-- like 'stale' and the phone takes the tombstone from the next pull.
--
-- Idempotent (create or replace). Apply in the Supabase SQL Editor after schema.sql; the
-- body below is identical to push_changes in supabase/functions.sql, so running functions.sql
-- again is equivalent.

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
