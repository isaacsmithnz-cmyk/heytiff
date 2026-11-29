-- CHOICES ON A QUOTE: ONE BUILD, AND WHAT THE CUSTOMER CAN SWAP (Isaac, 29
-- November 2026: "Yes, build it", after quote 3569's six options: "a better
-- way to streamline selection of grill plus or minus, selection of unit
-- size plus or minus… build out your own quote. Just by ticking things, it
-- will plus or minus the cost").
--
-- quote_lines.choice: the key of the choice a line is in ("unit-size-k3f9"),
-- when it is the alternative that's in the price; null for a line in no
-- choice. The choice itself, its name and its other alternatives' lines,
-- are kept in quote_drafts.draft.byHand.choices (src/lib/quotes/choices.ts).
-- The lines in the price stay ordinary rows, so every reader of a quote's
-- lines (the ServiceM8 send, the accepted materials, purchases, tasks, the
-- PDF, versions) keeps seeing the build exactly as it stands.
--
-- Applied 29 November 2026. One nullable column; additive and idempotent.

alter table public.quote_lines add column if not exists choice text;

comment on column public.quote_lines.choice is
  'The key of the choice this line is the in-price alternative of; null: in no choice. See src/lib/quotes/choices.ts.';
