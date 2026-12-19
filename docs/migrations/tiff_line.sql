-- Tiff's line under a note (Isaac, 19 December 2026: "not tiff heard. just
-- the symbol and her summary in bold", board S1 of
-- https://claude.ai/artifact/Jb8CygWnZxu15SwQwa6LUc).
--
-- tiff_line: what Tiff took from one note written in HeyTiff, one line
-- ("Coming back Thursday to run the new duct", "9 things to order, all
-- kept"), made from her checked read of the note (lib/mobile/heard) after
-- it's saved. Null when she took nothing from it. The note's own words are
-- never changed.
--
-- One nullable column, read only by the phone's job read. Before it's here
-- nothing is kept and every note reads as having no line. APPLY BEFORE
-- MERGING.

alter table public.workboard_notes add column if not exists tiff_line text;
