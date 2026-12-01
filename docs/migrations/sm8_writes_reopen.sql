-- A quote declined by hand made a Quote again in ServiceM8 (Isaac, 1 December
-- 2026, the quote's Manually decline: "also show options if change of mind",
-- "either way"). A booking-kind status row may now also go from Unsuccessful
-- to Quote (actions/sm8-booking-queue queueReopenQuote): Undo on the quote's
-- Declined, and Manually accept after it. Until this is applied, that row is
-- refused at the insert, and Undo and Manually accept on a declined quote
-- say it didn't go; Manually decline works without it.
--
-- The shape check is rebuilt with one clause added beside the status changes
-- there now:
--   OR ((job_status_from = 'Unsuccessful') AND (job_status_to = 'Quote'))
-- Run as one transaction: read the current definition, add the clause, put it back.
do $$
declare def text;
begin
  select pg_get_constraintdef(oid) into def from pg_constraint
   where conrelid = 'public.sm8_writes'::regclass and conname = 'sm8_writes_shape_check';
  if def is null then raise exception 'sm8_writes_shape_check not found'; end if;
  if position('(job_status_from = ''Unsuccessful''::text)' in def) > 0 then return; end if;
  def := replace(def,
    '((job_status_from = ''Work Order''::text) AND (job_status_to = ''Completed''::text))',
    '((job_status_from = ''Work Order''::text) AND (job_status_to = ''Completed''::text)) OR ((job_status_from = ''Unsuccessful''::text) AND (job_status_to = ''Quote''::text))');
  if position('(job_status_from = ''Unsuccessful''::text)' in def) = 0 then raise exception 'the Completed clause was not found to add beside'; end if;
  execute 'alter table public.sm8_writes drop constraint sm8_writes_shape_check';
  execute 'alter table public.sm8_writes add constraint sm8_writes_shape_check ' || def;
end $$;
