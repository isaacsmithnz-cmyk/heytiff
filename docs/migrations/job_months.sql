-- Planning: a job's months (Isaac, 15 December 2026, B on
-- https://claude.ai/artifact/MiEVqUSPtcWQdndRVUqsLq: "dispatch style page
-- then planning as a seperate one?", then "Planning first").
--
-- THE ONE THING PLANNING STORES. The year reads everything else: the jobs and
-- their bookings from the ServiceM8 mirror, who's away from its availability,
-- a maintenance job's month from the site's last service. What nothing holds
-- is the office's plan for a job that has no days yet: "the rough-in at
-- Exampleton is March, fit-off May". One row is one stretch of a job's year,
-- a half month at the least, with the stage it is, or none (a maintenance
-- visit's month, or a project planned before its stages are known).
--
-- (job_plans is a job's DRAWINGS, the plan sets read into Plans; this is
-- its months.)
--
-- PROVIDER-NEUTRAL like projects: the job is (provider, remote_id) TEXT, the
-- ServiceM8 job's uuid today. Dates are DAYS: a stretch starts on the 1st or
-- the 16th and ends on the 15th or the month's last, which the app keeps to;
-- the table only holds that it runs forwards.

create table if not exists public.job_months (
  id                 uuid primary key default gen_random_uuid(),
  org_id             uuid not null references public.organizations(id) on delete cascade,
  job_provider       text not null default 'servicem8',
  job_remote_id      text not null,
  -- a stage of the job's (Rough-in, Fit-off …) or null: just "planned"
  stage              text,
  starts_on          date not null,
  ends_on            date not null,
  created_by_user_id text,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz,
  constraint job_months_forwards check (ends_on >= starts_on)
);

create index if not exists job_months_org_span_idx
  on public.job_months (org_id, starts_on);
create index if not exists job_months_org_job_idx
  on public.job_months (org_id, job_remote_id);

-- Read and written by the server alone (supabaseAdmin), as every workboard
-- table is: RLS on with no policy keeps the browser's key out.
alter table public.job_months enable row level security;
