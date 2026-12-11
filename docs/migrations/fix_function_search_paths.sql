-- search_job_photos and hq_workspace_setup_tables ran with whatever
-- search_path the caller had (Supabase security advisor, 11 December 2026).
-- Neither resolves a name through it: search_job_photos names its one table
-- as public.job_photo_readings and otherwise uses only built-ins, which
-- pg_catalog always supplies; hq_workspace_setup_tables returns a literal
-- array. An empty search_path is the strictest setting and changes nothing.
--
-- The two source files now carry the same setting, so re-running them keeps it.
--
-- Applied to the live database 11 December 2026.

alter function public.search_job_photos(uuid, text, integer) set search_path = '';
alter function public.hq_workspace_setup_tables() set search_path = '';
