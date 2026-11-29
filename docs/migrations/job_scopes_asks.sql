-- A JOB'S ASKS AND ITS ANSWERS (join 3; Isaac, 29 November 2026: "Yes, build
-- it" to https://claude.ai/artifact/VgSpkqaXqanqa159Az1E7y).
--
-- asks: the job's answered asks (src/lib/jobs/job-asks.ts), each the
-- question as it was asked, who can answer it, the sheet it rests on, and
-- the answer: its words, who said it, how, when, and who saved it.
--
--   [{ "key": "…", "q": "…", "who": "Architect", "from": "A102",
--      "answer": { "text": "…", "said": "Architect", "how": "call", "at": "…", "by": "…" } }]
--
-- asks_stamp: the answers as the brief last read them, so a new answer is
-- read into the brief once. asks_at: when the asks were last written, so
-- two people answering at once can't lay one answer over the other.
--
-- SAFE TO APPLY BEFORE THE PR MERGES: three columns, one defaulted. Additive and idempotent.

alter table public.job_scopes
  add column if not exists asks jsonb not null default '[]'::jsonb,
  add column if not exists asks_stamp text,
  add column if not exists asks_at timestamptz;
