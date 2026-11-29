/**
 * @jest-environment node
 */
/* A past note read back with what came of it (Isaac's walk, 29 November
   2026: "what's happening on 3611?" read a filed "book me Tuesday 2pm" as a
   booking still to make, and quote lines on the quote as still to add). */
jest.mock("@/lib/supabase-server", () => ({ supabaseAdmin: {} }));

import { noteWithOutcome } from "../tools";

const turns = (tiff: string) => [
  { who: "you", text: "book me Tuesday 2pm for an hour to measure up", at: "2026-11-29T01:00:00Z" },
  { who: "tiff", text: tiff, at: "2026-11-29T01:00:05Z" },
];

it("says a filed note is done, in Tiff's own last words on it", () => {
  expect(noteWithOutcome({ transcript: "book me Tuesday 2pm for an hour to measure up", status: "applied", turns: turns("Booked: you, Tue 1 Dec 2:00 to 3:00 pm.") })).toBe(
    '"book me Tuesday 2pm for an hour to measure up": filed, already done. Tiff said: Booked: you, Tue 1 Dec 2:00 to 3:00 pm.',
  );
});

it("says one set aside, taken back or still waiting as that", () => {
  expect(noteWithOutcome({ transcript: "x", status: "dismissed", turns: [] })).toBe('"x": set aside, nothing done.');
  expect(noteWithOutcome({ transcript: "x", status: "undone", turns: turns("Booked.") })).toBe('"x": taken back, nothing stands.');
  expect(noteWithOutcome({ transcript: "x", status: "clarifying", turns: turns("Which job?") })).toBe('"x": still waiting on an answer. Tiff asked: Which job?');
});

it("is the words alone when nothing says what came of it", () => {
  expect(noteWithOutcome({ transcript: "  last visit\nswapped the belts " })).toBe('"last visit swapped the belts"');
});
