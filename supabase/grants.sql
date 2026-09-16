-- Farmers Captain: role grants. Run last, after schema.sql and functions.sql.
--
-- Supabase-specific (the roles anon / authenticated exist only there), which is
-- why it lives apart from the schema and functions that the PGlite tests load.
--
-- Signed-out clients (anon) get nothing. Signed-in clients (authenticated) may
-- call the functions; direct table access is still governed by row-level
-- security in schema.sql (owners only). The functions are security definer and
-- run as their owner, so they do not need table grants themselves.

revoke all on all tables in schema public from anon;
revoke execute on all functions in schema public from anon, public;

grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant execute on all functions in schema public to authenticated;

-- Objects created by future upgrades get the same treatment.
alter default privileges in schema public revoke execute on functions from anon, public;
alter default privileges in schema public grant execute on functions to authenticated;
alter default privileges in schema public grant select, insert, update, delete on tables to authenticated;

-- The one exception for signed-out clients: the keep-alive job's liveness check.
grant usage on schema public to anon;
grant execute on function public.ping() to anon;
