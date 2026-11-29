-- TAKE THE ANSWER (join 3, slice 4; Isaac, 29 November 2026: "Yes, build it").
--
-- asks_read: the ids of the emails filed on the job (email_in_messages) that
-- Tiff has read for the asks they answer (src/lib/jobs/job-asks.ts). An email
-- is read once, and only while the job has asks open; one filed since is due.
--
-- SAFE TO APPLY BEFORE THE PR MERGES: one defaulted column. Additive and idempotent.

alter table public.job_scopes add column if not exists asks_read jsonb not null default '[]'::jsonb;
