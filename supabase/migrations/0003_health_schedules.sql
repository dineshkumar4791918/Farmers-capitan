-- Backlog item 8: per-species health schedules, stored on the farm row as jsonb
-- (the app's Farm.healthSchedules). Null means "use the built-in defaults".
-- Idempotent; re-run supabase/functions.sql afterwards so create_farm inserts the column.
alter table public.farms add column if not exists health_schedules jsonb;
