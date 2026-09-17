-- Migration 0010: the grants migrations 0008 and 0009 assumed they would inherit.
--
-- 0001 ends with `alter default privileges in schema public revoke execute on functions from
-- anon, public`, and 0008 leaned on that instead of saying anything about its own functions.
-- Default privileges only attach to objects created by the role that set them, and 0001 was
-- applied by hand in the SQL editor while 0008 went through the management API as a different
-- role. So the five functions 0008 added kept Postgres's default of EXECUTE for PUBLIC, which
-- includes `anon`: Supabase's own database linter flagged
-- `farm_row_count` and `farm_usage` as reachable at /rest/v1/rpc/ without signing in.
--
-- farm_usage refuses a non-member itself, so the exposure there was noise. farm_row_count had
-- no check of its own — it is only ever called from inside farm_usage and push_changes, both of
-- which check first — so a signed-out caller who knew a farm's id could have learned how many
-- rows it holds. Farm ids are UUIDs, so this was hard to exploit and worth nothing if it were,
-- but it is not what the grants are supposed to say.
--
-- Two fixes, because either alone would do and neither should be the only one:
--   1. Say the grants out loud, the way 0009 already does, rather than inheriting them.
--   2. Give farm_row_count the membership check it never had, so the number is behind a check
--      whatever the grants happen to say. push_changes and farm_usage are security definer but
--      auth.uid() is still the caller's, so their own membership carries through.
--
-- Idempotent.

-- Synced rows a farm holds, soft-deleted ones included: a tombstone is stored like any other
-- row and this is a ceiling on storage, not on live animals. `farms` is left out; it is one row.
-- Members only (migration 0010).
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

-- 0009's three constants had the same hole for the same reason. Supabase's linter did not
-- flag them, because it only looks at `security definer` functions and these are plain `sql`;
-- the test in src/sync/quotas.test.ts checks every function in the schema by name, which is
-- what found them.
--
-- Signed-out clients get nothing here. public.ping() stays the one exception (migration 0005).
revoke execute on function public.farm_row_count(text) from anon, public;
revoke execute on function public.farm_usage(text) from anon, public;
revoke execute on function public.max_farms_per_owner() from anon, public;
revoke execute on function public.max_rows_per_farm() from anon, public;
revoke execute on function public.max_pending_invites() from anon, public;
revoke execute on function public.max_error_reports_per_call() from anon, public;
revoke execute on function public.max_error_reports_per_day() from anon, public;
revoke execute on function public.error_report_days() from anon, public;

grant execute on function public.farm_row_count(text) to authenticated;
grant execute on function public.farm_usage(text) to authenticated;
grant execute on function public.max_farms_per_owner() to authenticated;
grant execute on function public.max_rows_per_farm() to authenticated;
grant execute on function public.max_pending_invites() to authenticated;
grant execute on function public.max_error_reports_per_call() to authenticated;
grant execute on function public.max_error_reports_per_day() to authenticated;
grant execute on function public.error_report_days() to authenticated;
