-- Runaway: let the app's API roles use the tables and functions.
-- Newer Supabase projects no longer grant these automatically, which showed up as
-- "permission denied for table profiles". Row level security still decides which rows
-- each person can see or change; these grants only open the door for the API.
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on all tables in schema public to anon, authenticated;
grant usage, select on all sequences in schema public to anon, authenticated;
grant execute on all functions in schema public to anon, authenticated;

-- Same for anything added by later migrations.
alter default privileges in schema public grant select, insert, update, delete on tables to anon, authenticated;
alter default privileges in schema public grant usage, select on sequences to anon, authenticated;
alter default privileges in schema public grant execute on functions to anon, authenticated;
