-- CLOCKED OFF BY MISTAKE (Isaac, 30 November 2026: "How do you undo a clock
-- off if someone taps it by mistake?", then "Yes, also a safe guard if
-- someone pressed clock off then back on again quickly" to
-- https://claude.ai/artifact/QFqJoLaxipdqVFDQ3JSESL).
--
-- staff_days gains:
--   off_pressed_at  when Clock off was pressed (off_at is the time it was
--                   for, which can be earlier): Carry on is open for two
--                   hours from the press
--   carried_at      when a clocked-off day was carried on: its next Clock
--                   off writes the timesheet over, as HeyTiff's first Clock
--                   off wrote it
--
-- SAFE TO APPLY BEFORE THE PR MERGES: new nullable columns.

alter table public.staff_days
  add column if not exists off_pressed_at timestamptz,
  add column if not exists carried_at timestamptz;
