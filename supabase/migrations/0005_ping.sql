-- Migration 0005: public.ping() for the GitHub keep-alive job (docs/CLOUD.md).
-- Signed-out clients may call nothing else; this returns a constant and reads no table.
-- Idempotent.
create or replace function public.ping() returns text
language sql stable set search_path = public as $$
  select 'ok'::text
$$;
grant usage on schema public to anon;
grant execute on function public.ping() to anon;
