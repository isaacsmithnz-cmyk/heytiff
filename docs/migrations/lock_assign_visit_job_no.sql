-- assign_visit_job_no() is the trigger on maintenance_visits that gives a
-- visit its job number. It runs as SECURITY DEFINER, and Postgres's default
-- grant let anon and authenticated execute it through /rest/v1/rpc. A trigger
-- function refuses a direct call, but nothing outside the trigger should hold
-- the grant (Supabase security advisor, 11 December 2026).
--
-- Postgres checks EXECUTE only when a trigger is created, not when it fires,
-- so visits still get their numbers. service_role keeps its grant.
--
-- Applied to the live database 11 December 2026.

revoke execute on function public.assign_visit_job_no() from public, anon, authenticated;
