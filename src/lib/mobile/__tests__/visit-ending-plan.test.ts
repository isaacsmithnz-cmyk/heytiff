/* How a visit ended, in the words the job note's first line carries (the mock
   https://claude.ai/artifact/ESTib5qakLMfgTXmUW9vCy, 11 November 2026), from
   the real jobs it was drawn on. */

import { endingOf, endingWords, keptFromBefore, quoteMove, quoteSentWords, withEnding } from "../visit-ending-plan";

test("each answer in the words the office reads first", () => {
  expect(endingWords(endingOf({ answer: "finished" })!)).toBe("Finished");
  expect(endingWords(endingOf({ answer: "finished", detail: { quoteToo: true, quoteWords: "3 x 10” round white diffusers" } })!)).toBe("Finished, and a quote to build");
  expect(endingWords(endingOf({ answer: "coming_back", detail: { waiting: "parts", needed: "2 WiFi modules" } })!)).toBe("Coming back, waiting on parts: 2 WiFi modules");
  expect(endingWords(endingOf({ answer: "coming_back", detail: { waiting: "parts" } })!)).toBe("Coming back, waiting on parts");
  expect(endingWords(endingOf({ answer: "coming_back", detail: { waiting: "access" } })!)).toBe("Coming back, no access");
  expect(endingWords(endingOf({ answer: "coming_back", detail: { booked: "Thursday 7:00" } })!)).toBe("Coming back, booked Thursday 7:00");
  expect(endingWords(endingOf({ answer: "quote_first" })!)).toBe("Quote needed first");
  expect(endingWords(endingOf({ answer: "quote_first", detail: { quoteWho: "Luke" } })!)).toBe("Quote needed first, Luke to quote");
  expect(endingWords(endingOf({ answer: "quote_first", detail: { quoteWords: "Swap the\ncondensate pump ", quoteWho: "Luke Brown" } })!)).toBe(
    "Quote needed first: Swap the condensate pump, Luke Brown to quote",
  );
  expect(endingWords(endingOf({ answer: "cant", detail: { reason: "unsafe" } })!)).toBe("Can’t go ahead, unsafe");
  expect(endingWords(endingOf({ answer: "coming_back", detail: { waiting: "more_time" }, charge: { kind: "none", reason: "site_meeting" } })!)).toBe(
    "Coming back, more time needed · No charge, site meeting",
  );
});

test("an answer missing what it needs isn't one", () => {
  expect(endingOf({ answer: "coming_back" })).toBeNull();
  expect(endingOf({ answer: "cant" })).toBeNull();
  expect(endingOf({ answer: "done" })).toBeNull();
  expect(endingOf(null)).toBeNull();
  /* a no charge with no reason is the job's charge */
  expect(endingOf({ answer: "finished", charge: { kind: "none" } })!.charge).toEqual({ kind: "job" });
});

test("what an answer keeps is only what it asks", () => {
  expect(endingOf({ answer: "finished", detail: { waiting: "parts", reason: "unsafe" } })!.detail).toEqual({ quoteToo: false });
  expect(endingOf({ answer: "coming_back", detail: { waiting: "access", needed: "modules" } })!.detail).toEqual({ waiting: "access" });
});

test("the ending goes into the note's first line, any earlier one taken out", () => {
  const note = "Isaac, 8:45 to 2:45 · 4 photos\n\nGot the unit up and running.";
  expect(withEnding(note, "Finished")).toBe("Isaac, 8:45 to 2:45 · 4 photos · Finished\n\nGot the unit up and running.");
  expect(withEnding("Isaac, 8:45 to 2:45 · 4 photos · Coming back, no access\n\nWords.", "Finished")).toBe("Isaac, 8:45 to 2:45 · 4 photos · Finished\n\nWords.");
  expect(withEnding("Isaac, 7:45 to 8:15 · Finished · No charge, site meeting", "Coming back, no access")).toBe("Isaac, 7:45 to 8:15 · Coming back, no access");
  expect(withEnding("Isaac, 7:45 to 8:15", "Finished · No charge, site meeting")).toBe("Isaac, 7:45 to 8:15 · Finished · No charge, site meeting");
});

describe("an edit keeps what the office did", () => {
  const Q = "0a1b2c3d-0000-4000-8000-000000000001";
  it("keeps Checked on a still-finished job, Parts are in while still waiting on parts, Claimed on a still-warranty visit, and the quote job always", () => {
    const before = { checked: "2026-11-11", partsIn: "2026-11-10", claimed: "2026-11-11", quoteJob: Q };
    expect(keptFromBefore(before, { answer: "finished", detail: {}, charge: { kind: "job" } })).toEqual({ quoteJob: Q, checked: "2026-11-11" });
    expect(keptFromBefore(before, { answer: "coming_back", detail: { waiting: "parts" }, charge: { kind: "none", reason: "warranty" } })).toEqual({ quoteJob: Q, partsIn: "2026-11-10", claimed: "2026-11-11" });
    expect(keptFromBefore(before, { answer: "coming_back", detail: { waiting: "access" }, charge: { kind: "job" } })).toEqual({ quoteJob: Q });
    expect(keptFromBefore(null, { answer: "finished", detail: {}, charge: { kind: "job" } })).toEqual({});
  });
});

describe("what an edit does to the quote job", () => {
  const Q = "0a1b2c3d-0000-4000-8000-000000000001";
  const quote = (words: string) => endingOf({ answer: "finished", detail: { quoteToo: true, quoteWords: words } })!;
  const plain = endingOf({ answer: "finished" })!;
  it("opens it when the quote is first said, again when said the same, and revives one ServiceM8 was told isn't needed", () => {
    expect(quoteMove(null, quote("3 diffusers"))).toEqual({ kind: "open", revive: false });
    expect(quoteMove({ answer: "finished", detail: { quoteToo: true, quoteWords: "3 diffusers", quoteJob: Q } }, quote(" 3 diffusers "))).toEqual({ kind: "open", revive: false });
    expect(quoteMove({ answer: "finished", detail: { quoteToo: false, quoteJob: Q, quoteDropped: "noted" } }, quote("3 diffusers"))).toEqual({ kind: "open", revive: true });
  });
  it("drops it when the quote is taken off, or the visit didn't finish after all", () => {
    expect(quoteMove({ answer: "finished", detail: { quoteToo: true, quoteJob: Q } }, plain)).toEqual({ kind: "drop" });
    expect(quoteMove({ answer: "finished", detail: { quoteToo: true } }, endingOf({ answer: "coming_back", detail: { waiting: "parts" } })!)).toEqual({ kind: "drop" });
    expect(quoteMove({ answer: "finished", detail: { quoteToo: false } }, plain)).toBeNull();
    expect(quoteMove(null, plain)).toBeNull();
  });
  it("tells the open job new words, and opens with them when it never opened", () => {
    expect(quoteMove({ answer: "finished", detail: { quoteToo: true, quoteWords: "3 diffusers", quoteJob: Q } }, quote("4 diffusers"))).toEqual({ kind: "words", quoteJob: Q, words: "4 diffusers" });
    expect(quoteMove({ answer: "finished", detail: { quoteToo: true, quoteWords: "3 diffusers" } }, quote("4 diffusers"))).toEqual({ kind: "open", revive: false });
  });
  it("keeps the told-ServiceM8 mark only while the quote stays off", () => {
    expect(keptFromBefore({ quoteDropped: "noted" }, plain)).toEqual({ quoteDropped: "noted" });
    expect(keptFromBefore({ quoteDropped: "noted" }, quote("x"))).toEqual({});
  });
});

/* Bug 185 (Isaac, 11 December 2026, wrapping up a quote visit minutes after sending its quote: "I've already sent the
   quote off"): Quote needed first shows when it went, and the note says so. */
describe("the quote already sent", () => {
  test("the row says the day as today has it; the note only the time on the day wrapped up", () => {
    expect(quoteSentWords("2026-12-11 08:55:30", "2026-12-11", "2026-12-11")).toEqual({ title: "Today, 8:55 am", line: "8:55 am", sameDay: true });
    expect(quoteSentWords("2026-12-11 14:05:00", "2026-12-11", "2026-12-12")).toEqual({ title: "Yesterday, 2:05 pm", line: "2:05 pm", sameDay: true });
    expect(quoteSentWords("2026-12-03 12:00:00", "2026-12-11", "2026-12-11")).toEqual({ title: "Thursday 3 Dec, 12:00 pm", line: "3 Dec, 12:00 pm", sameDay: false });
  });

  test("a stamp that isn't one says nothing", () => {
    expect(quoteSentWords("", "2026-12-11", "2026-12-11")).toBeNull();
    expect(quoteSentWords("2026-12-11 25:00:00", "2026-12-11", "2026-12-11")).toBeNull();
  });

  test("the answer keeps when it went, and the note's first line says it", () => {
    const e = endingOf({ answer: "quote_first", detail: { quoteSent: "8:55 am" }, charge: { kind: "job" } });
    expect(e?.detail).toEqual({ quoteSent: "8:55 am" });
    expect(endingWords(e!)).toBe("Quote needed first, quote sent 8:55 am");
  });

  test("not sent yet, the line is as it was", () => {
    expect(endingWords(endingOf({ answer: "quote_first", detail: { quoteWords: "Swap the pump", quoteWho: "Sam" }, charge: { kind: "job" } })!)).toBe("Quote needed first: Swap the pump, Sam to quote");
  });
});
