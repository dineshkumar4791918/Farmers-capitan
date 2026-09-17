-- Migration 0009: opt-in crash reports.
--
-- Until now the only way a crash reached anyone was a farmer choosing More -> Send feedback and
-- posting the text by email. In practice that means nobody hears about a crash, and the app can
-- be broken on a phone for weeks with no sign of it anywhere.
--
-- This is the same text, carried by the app instead of by the farmer, and only when the farmer
-- has turned it on (More -> Privacy, off until then). What is stored is what src/lib/errorLog.ts
-- already redacts for the email: no address, no amount, and no farm, pen, animal or feed name.
-- Nothing here can hold a price: there is no money column and no row of any synced table.
--
-- The client never writes the table. report_error() is the only way in, and it:
--   * takes members of the farm only, whatever their role
--   * truncates every field, so one phone cannot post a megabyte of stack
--   * takes at most max_error_reports_per_call() entries per call
--   * refuses a user past max_error_reports_per_day(), so a loop cannot fill the project
--
-- Reports are kept 30 days. purge_error_reports() does the deleting and the keep-alive workflow
-- calls it daily (docs/CLOUD.md); deleting the farm takes its reports with it.
--
-- Idempotent.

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
-- Ceilings
-- ---------------------------------------------------------------------------

create or replace function public.max_error_reports_per_call() returns integer
language sql immutable set search_path = public as $$ select 20 $$;

create or replace function public.max_error_reports_per_day() returns integer
language sql immutable set search_path = public as $$ select 100 $$;

-- Days a report is kept.
create or replace function public.error_report_days() returns integer
language sql immutable set search_path = public as $$ select 30 $$;

-- ---------------------------------------------------------------------------
-- The one way in
-- ---------------------------------------------------------------------------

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

-- ---------------------------------------------------------------------------
-- Retention
-- ---------------------------------------------------------------------------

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

-- Migration 0001 granted the tables and functions that existed then; these are new.
grant select, insert, update, delete on public.error_reports to authenticated;
revoke all on public.error_reports from anon;
grant execute on function public.report_error(text, jsonb) to authenticated;
grant execute on function public.purge_error_reports() to authenticated;
grant execute on function public.max_error_reports_per_call() to authenticated;
grant execute on function public.max_error_reports_per_day() to authenticated;
grant execute on function public.error_report_days() to authenticated;
revoke execute on function public.report_error(text, jsonb) from anon, public;
revoke execute on function public.purge_error_reports() from anon, public;
