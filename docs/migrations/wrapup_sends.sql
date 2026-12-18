-- The wrap-up, one screen for the day (Isaac, 18 December 2026: "Yes, build
-- it", boards S7 to S11 of https://claude.ai/artifact/Jb8CygWnZxu15SwQwa6LUc).
--
-- wrapup_heard: what Tiff heard in a person's notes on a job on a day (how it
-- ended, what was used, what's to order, each with the words it came from),
-- kept so it's read once and reads the same every time the day is opened.
-- `print` is the notes' fingerprint: a new note reads them again.
--
-- wrapup_sends: a person's wrap-up of a job on a day, sent. One row each, so
-- a send twice (a lost answer, the phone trying again) does it once: the
-- ending, the used lines, what's to order, and ServiceM8's one line.
-- `done_at` is set when all of it went; a row without it is finished by the
-- next send.
--
-- New tables, read only by the new wrap-up route. A read that finds no
-- wrapup_heard just reads the notes each time. APPLY BEFORE MERGING.

create table if not exists public.wrapup_heard (
  org_id        uuid not null references public.organizations(id) on delete cascade,
  user_id       text not null,
  sm8_job_uuid  text not null,
  day           date not null,
  print         text not null,
  heard         jsonb not null,
  created_at    timestamptz not null default now(),
  primary key (org_id, user_id, sm8_job_uuid, day)
);

create table if not exists public.wrapup_sends (
  org_id        uuid not null references public.organizations(id) on delete cascade,
  user_id       text not null,
  sm8_job_uuid  text not null,
  day           date not null,
  sent          jsonb not null,
  note_id       uuid,
  created_at    timestamptz not null default now(),
  done_at       timestamptz,
  primary key (org_id, user_id, sm8_job_uuid, day)
);

-- the server's own key only, as every operations table
alter table public.wrapup_heard enable row level security;
alter table public.wrapup_sends enable row level security;
