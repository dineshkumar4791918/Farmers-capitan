-- Migration 0015: leaving a farm, and pulling in pages (docs/PRODUCT_PLAN.md, Deferred:
-- sync and server).
--
-- 1. leave_farm(p_farm_id): a member removes their own membership. Until now "Leave this farm"
--    only wiped the phone and the server kept the membership, so a worker who left was still a
--    member. The last-owner rule lives here: the only owner of a farm may not leave it, because
--    a farm with no owner could never be invited to, managed or deleted again; they delete the
--    farm instead. An owner may leave when another owner remains.
--
-- 2. pull_changes(p_farm_id, p_since, p_limit, p_cursor): the same pull, optionally in pages.
--    With p_limit each table returns at most that many rows ordered by (updated_at, id), and
--    the result carries "next": { "<table>": { "updated_at", "id" } } for every table that was
--    cut short. The phone passes that back as p_cursor and asks again until "next" is empty.
--    server_time is the first page's, which is safe: a row that changes between pages gets an
--    updated_at after it and is pulled next time. Without p_limit nothing changes, so a phone
--    on the old build still pulls whole. Replaces the function in place (same name, new
--    defaulted parameters), so the old two-argument call keeps working.
--
-- Idempotent.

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

revoke execute on function public.leave_farm(text) from anon, public;
grant execute on function public.leave_farm(text) to authenticated;

drop function if exists public.pull_changes(text, timestamptz);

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

revoke execute on function public.pull_changes(text, timestamptz, integer, jsonb) from anon, public;
grant execute on function public.pull_changes(text, timestamptz, integer, jsonb) to authenticated;
