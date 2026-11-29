-- THE DAYS A SENT-BACK SHEET ASKS ABOUT (Isaac, 28 November 2026, "Yes,
-- build it" to the phone's Approvals: https://claude.ai/artifact/8yn1TWAa6Tna6DUZxXpSg9).
--
-- review_days: the dates the approver ticked when sending the sheet back,
-- beside review_note's question, so the person's timesheet can mark those
-- days "Isaac asked". Null where the sheet was sent back with a question
-- alone (the web's way) or never sent back.
--
-- SAFE TO APPLY BEFORE THE PR MERGES: one nullable column. Additive and idempotent.

alter table public.timesheets
  add column if not exists review_days date[];
