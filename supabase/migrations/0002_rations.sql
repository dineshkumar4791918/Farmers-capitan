-- Backlog item 9: rations (soaked and sprouted feed). Adds the four ration columns to
-- feed_items. Idempotent: safe to run on a project created from the current schema.sql
-- (which already declares them) or from an earlier one. Run it in the Supabase SQL Editor;
-- functions.sql needs no change (push_changes reads the column list at call time).
alter table public.feed_items add column if not exists kind text;
alter table public.feed_items add column if not exists recipe jsonb;
alter table public.feed_items add column if not exists yield_wet_kg double precision;
alter table public.feed_items add column if not exists unit_wet_kg double precision;
