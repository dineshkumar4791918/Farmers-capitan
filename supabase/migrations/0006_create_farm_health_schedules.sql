-- Migration 0006: create_farm inserts farms.health_schedules (backlog item 8).
--
-- Migration 0003 added the column and asked for functions.sql to be re-run by hand so that
-- create_farm carries the uploaded farm's schedules; this file records that change as a
-- migration, so applying the migrations in order reproduces the snapshot in functions.sql
-- without a manual step. On a project where functions.sql was re-run after 0003 it changes
-- nothing. Idempotent (create or replace); the body is identical to create_farm in
-- supabase/functions.sql.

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
