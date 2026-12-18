-- An ask is a note with a person: a HeyTiff note on a job that asks one
-- member of the workspace something, and the one task it put on their list.
--
-- WHY (the notes and wrap-up mock, row 9; Isaac, "Yes, build it", 18
-- December 2026). An @name in a HeyTiff note reached nobody, so asks were
-- made in ServiceM8, and each one landed in HeyTiff as a to-do nobody ticked
-- (119 open on one person). Now the note's box asks: "Ask who?", the person
-- picked, and the note goes to ServiceM8 as written, as any note does, and
-- onto their list. Asks made in ServiceM8 no longer make tasks
-- (src/lib/dashboard/mention-settle.ts).
--
-- WHAT WRITES IT. src/lib/workboard/note-asks.ts:
--   - askOnNote, when the note is saved with a person (the phone's
--     POST /api/mobile/jobs/[id]/notes, `askTo`): the row first, as the
--     lease (one per note), then the task, assigned to the person asked and
--     made by the asker, on the note's job, its title short and the note's
--     whole words its detail; then the person's phone hears it;
--   - asksSeen, when the person asked opens the job's notes (seen_at, and
--     the task's acknowledged_at, its "Got it");
--   - answerOnNote, when the person asked answers on the note (`answers`):
--     answered_at, the answer note, and the task ticked off; and
--     answeredByTick, when they tick the task (lib/dashboard/task-actions):
--     answered_at. Either way the asker's phone hears "Jordan answered on
--     3620", and told_at says it went. A reopened task, answered only by its
--     tick, is asked again (answered_at null).
--
-- WHAT READS IT. The job's notes on the phone (GET /api/mobile/jobs/[id]):
-- "Asked Jordan · seen 2:05 pm" under the note, "Answered, Sam told" under
-- the answer; and the phone's To do, so the task opens the job at its note.
--
-- NO WORDS ARE STORED. The note's words are workboard_notes'; the task keeps
-- its own copy as the person's to-do.
--
-- POSTURE: RLS on, no policies; enforcement app-layer, like every other
-- table here. The staff keys are composite with org_id, so an ask can never
-- name another workspace's person.
--
-- APPLY BEFORE MERGING the asks-from-notes pull request. Additive and
-- idempotent: one new table and three indexes, nothing altered; running it
-- twice changes nothing. Without it the phone's Ask sheet saves the note and
-- says the ask couldn't be made, and nothing else changes.
--
-- READ-ONLY CHECKS, BEFORE:
--   select to_regclass('public.note_asks');                         -- expect null
--   select to_regclass('public.workboard_notes'), to_regclass('public.tasks');
--   select conname from pg_constraint where conrelid = 'public.staff_profiles'::regclass and contype in ('p', 'u');
--     -- staff_profiles unique on (id, org_id), as mention_asks relies on
-- AND AFTER:
--   select count(*) from public.note_asks;                          -- expect 0
--   select relrowsecurity from pg_class where oid = 'public.note_asks'::regclass;  -- t
--   select count(*) from pg_policies where tablename = 'note_asks';                -- 0
--
-- ROLLBACK: drop table if exists public.note_asks;
--           (the tasks it made stay, as the person's tasks)

create table if not exists public.note_asks (
  id               uuid primary key default gen_random_uuid(),
  org_id           uuid not null references public.organizations (id) on delete cascade,
  note_id          uuid not null references public.workboard_notes (id) on delete cascade,
  sm8_job_uuid     text not null,
  asked_by         uuid not null,
  asked_to         uuid not null,
  task_id          uuid references public.tasks (id) on delete set null,
  seen_at          timestamptz,
  answered_at      timestamptz,
  answer_note_id   uuid references public.workboard_notes (id) on delete set null,
  told_at          timestamptz,
  created_at       timestamptz not null default now(),
  constraint note_asks_asked_by_fkey foreign key (asked_by, org_id)
    references public.staff_profiles (id, org_id) on delete cascade,
  constraint note_asks_asked_to_fkey foreign key (asked_to, org_id)
    references public.staff_profiles (id, org_id) on delete cascade
);

-- One ask per note: the lease, and what makes a resend of the same note a no-op.
create unique index if not exists note_asks_one_per_note
  on public.note_asks (org_id, note_id);

-- The asks on one job, for its notes.
create index if not exists note_asks_by_job
  on public.note_asks (org_id, sm8_job_uuid);

-- A task back to the ask that made it: its tick answers it.
create index if not exists note_asks_by_task
  on public.note_asks (org_id, task_id) where task_id is not null;

alter table public.note_asks enable row level security;

comment on table public.note_asks is
  'An ask on a HeyTiff job note: who asked whom, the task it put on their list, and when it was seen, answered and the asker told. No words.';
