-- company_cards — the business's fuel cards, credit cards and trade accounts,
-- in the Wallet on the phone (Isaac, 30 November 2026: "licences + company
-- cards (not full infor just last 4 digits or something)"; mock
-- https://claude.ai/artifact/L5Ae36rF31frs2bjCjv8CE, "Own place in More").
--
-- THE LAST FOUR, AND NEVER MORE. A card here is a name for the team to tell
-- cards apart ("Fuel card •• 4821, with Sam, for Van 2"), not a way to pay.
-- `last4` is exactly four digits by CHECK, so a whole card number, a CVV or
-- an expiry typed in the wrong box is refused by the database itself, not
-- only by the app. There is no column a full number could go in.
--
-- WHO HAS IT. `holder_staff_id` is the staff card holding it now; NULL is the
-- whole team (a trade account anyone may quote). company_card_holds is the
-- record of who had it from when to when, one row per hand-over, so "who had
-- the fuel card in July" has an answer.
--
-- POSTURE: RLS ON with NO policies (deny-all to the public keys); every read
-- and write is service-role behind the phone's requireMobile, the whole list
-- behind can("assets_all") (the fleet and equipment register's grant), and a
-- card's own holder may see it and report it lost. Composite FKs carry org_id
-- so a card can't be held by another org's staff card (house pattern, cf.
-- calendar_events). Postgres 15 or later (`on delete set null (col)`).
--
-- READ-ONLY CHECKS, BEFORE:
--   select to_regclass('public.company_cards');                 -- expect null
--   select to_regclass('public.company_card_holds');            -- expect null
--   -- the holder key needs staff_profiles unique on (id, org_id):
--   select conname, pg_get_constraintdef(oid) from pg_constraint
--     where conrelid = 'public.staff_profiles'::regclass and contype in ('p', 'u');
--   select current_setting('server_version_num')::int >= 150000;  -- expect t
-- AND AFTER:
--   select count(*) from public.company_cards;                    -- expect 0
--   select relrowsecurity from pg_class where oid = 'public.company_cards'::regclass;        -- t
--   select relrowsecurity from pg_class where oid = 'public.company_card_holds'::regclass;   -- t
--   select count(*) from pg_policies where tablename in ('company_cards', 'company_card_holds');  -- 0
--
-- APPLY THIS BEFORE THE DEPLOY THAT READS IT. Until then the Wallet still
-- opens: its company cards say they can't be read, and nothing else breaks.

-- staff_profiles is already unique on (id, org_id) (staff_profiles_id_org_key,
-- read 30 November 2026), so the holder keys below need no index of their own.

create table if not exists public.company_cards (
  id                uuid primary key default gen_random_uuid(),
  org_id            uuid not null references public.organizations(id) on delete cascade,

  -- fuel card, a payment card, or an account with a supplier
  kind              text not null default 'card'
                      check (kind in ('fuel', 'card', 'account')),
  label             text not null
                      check (length(btrim(label)) between 1 and 60),
  last4             text not null
                      check (last4 ~ '^[0-9]{4}$'),
  -- what it's for, in the team's words: "Van 2, Hiace", "Tools under $500"
  used_for          text
                      check (used_for is null or length(used_for) <= 80),
  -- the month printed on the card, kept as its first day; null for an
  -- account with no card
  expires_on        date,

  holder_staff_id   uuid,

  status            text not null default 'active'
                      check (status in ('active', 'lost')),
  lost_at           timestamptz,
  lost_by_user_id   text,

  created_by_user_id text,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz,

  constraint company_cards_holder_fkey
    foreign key (holder_staff_id, org_id)
    references public.staff_profiles (id, org_id) on delete set null (holder_staff_id)
);

create unique index if not exists company_cards_id_org_uniq
  on public.company_cards (id, org_id);
create index if not exists company_cards_org_idx
  on public.company_cards (org_id, status);
create index if not exists company_cards_holder_idx
  on public.company_cards (org_id, holder_staff_id);

create table if not exists public.company_card_holds (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organizations(id) on delete cascade,
  card_id     uuid not null,
  -- null: the whole team had it
  staff_id    uuid,
  from_at     timestamptz not null default now(),
  to_at       timestamptz,
  by_user_id  text,

  constraint company_card_holds_card_fkey
    foreign key (card_id, org_id)
    references public.company_cards (id, org_id) on delete cascade,
  constraint company_card_holds_staff_fkey
    foreign key (staff_id, org_id)
    references public.staff_profiles (id, org_id) on delete set null (staff_id)
);

create index if not exists company_card_holds_card_idx
  on public.company_card_holds (org_id, card_id, from_at desc);

alter table public.company_cards enable row level security;
alter table public.company_card_holds enable row level security;

comment on table public.company_cards is
  'The business''s fuel cards, payment cards and supplier accounts, for the phone''s Wallet. The last four digits only, by CHECK: never a whole number or a CVV.';
comment on column public.company_cards.holder_staff_id is
  'The staff card holding it now; null is the whole team.';
comment on table public.company_card_holds is
  'Who had a company card from when to when: one row per hand-over, the open one with no to_at.';
