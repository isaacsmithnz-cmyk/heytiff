-- ── shop drawings (Isaac, 29–30 November 2026: "build it out overnight and test it") ──
-- A shop drawing is the sheetmetal pieces drawn from a site sketch, kept on a
-- job and shared with the shop as a PDF (one page a piece). The pieces are the
-- phone's own list (src/lib/shop-drawing/types.ts), checked on every save
-- (validate.ts) and stored whole: a drawing is edited by one person at a time
-- and read whole, so one jsonb column, with `version` to catch two phones
-- saving over each other.
--
-- `sm8_job_uuid` is the mirror's job uuid, as tasks and job_stars keep it: the
-- mirror is disposable, the drawing is ours, so it is not a foreign key.
-- `sketch_document_id` is the photo of the sketch, a job photo in `documents`;
-- the drawing outlives a deleted photo (set null).
-- `shared_state` is the drawing as it was when last shared, so the phone can
-- say "Changed since you shared it".
--
-- POSTURE: RLS ON, NO policies, as tasks: the app reads and writes it with the
-- service role, by org. Adds a table and nothing else.
-- APPLY THIS BEFORE MERGING THE PR.
create table if not exists public.shop_drawings (
  id                  uuid primary key,
  org_id              uuid not null references public.organizations(id) on delete cascade,
  sm8_job_uuid        text not null check (char_length(sm8_job_uuid) between 1 and 80),
  pieces              jsonb not null default '[]'::jsonb check (jsonb_typeof(pieces) = 'array'),
  note                text not null default '' check (char_length(note) <= 1000),
  sketch_document_id  uuid references public.documents(id) on delete set null,
  shared_at           timestamptz,
  shared_state        text check (shared_state is null or char_length(shared_state) <= 400000),
  version             integer not null default 1,
  created_by          text not null check (char_length(created_by) between 1 and 200),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);
create index if not exists shop_drawings_job_idx on public.shop_drawings (org_id, sm8_job_uuid, created_at desc);
alter table public.shop_drawings enable row level security;
