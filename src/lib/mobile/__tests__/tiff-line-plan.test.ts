/**
 * @jest-environment node
 */

/* Tiff's line under a note (the notes and wrap-up mock, board S1; Isaac, 19 December 2026: "not tiff heard. just the
   symbol and her summary in bold"): made only from what heard.ts read in the note, so it never says what the note
   didn't; at most two parts, on one line. */

import { NOTHING_HEARD, heardOf, type Heard, type HeardEnding, type HeardNote } from "@/lib/mobile/heard";
import type { Answer } from "@/lib/mobile/visit-ending-plan";
import { LINE_FITS, endingPart, orderPart, tiffLineOf, usedPart } from "@/lib/mobile/tiff-line-plan";

const NOTE1 = "Pulled the old ducted unit out, return air box is rusted through so it all needs replacing. Back Thursday to run the new duct.";
const ORDER =
  'Order for 3612: 2 x drain traps; 2 x return air plenums with 16" spigots on the back and filter trap; 4 x 16/12/12 branches; 2 x bags of 12" duct; 1 x Linear 4-zone kit with 2 x wireless receivers, 6 x 12" ceiling spigots, 1 roll of foil tape and 20 cable ties.';
const one = (text: string): HeardNote[] => [{ at: "2026-12-19T00:42:00.000Z", text, from: "heytiff" }];
const NINE = ["Drain traps", "Return air plenums", "Branches", "Duct", "Zone kit", "Wireless receivers", "Ceiling spigots", "Foil tape", "Cable ties"];

test("the board's two lines, from the two notes as heard.ts reads them", () => {
  const back = heardOf({ ending: { answer: "coming_back", waiting: "none", reason: "none", notes: [1], words: "Back Thursday to run the new duct" }, used: [], toOrder: [] }, one(NOTE1));
  expect(tiffLineOf(back)).toBe("Coming back Thursday to run the new duct");
  const order = heardOf({ ending: { answer: "none", waiting: "none", reason: "none", notes: [], words: "" }, used: [], toOrder: [{ note: 1, words: ORDER.slice(16), what: "", items: NINE }] }, one(ORDER));
  expect(tiffLineOf(order)).toBe("9 things to order, all kept");
});

test("a note with nothing to act on has no line", () => {
  expect(tiffLineOf(NOTHING_HEARD)).toBeNull();
  const gate = heardOf({ ending: { answer: "none", waiting: "none", reason: "none", notes: [], words: "" }, used: [], toOrder: [] }, one("Gate code 4821. Old unit isolated at the board."));
  expect(tiffLineOf(gate)).toBeNull();
});

test("an ending the note's own words weren't found for says nothing", () => {
  /* the read said Finished, but its words aren't in the note: heard.ts keeps the answer with no words, the line drops it */
  const h = heardOf({ ending: { answer: "finished", waiting: "none", reason: "none", notes: [1], words: "All done and tested" }, used: [], toOrder: [] }, one("Gate code 4821."));
  expect(h.ending?.words).toBe("");
  expect(tiffLineOf(h)).toBeNull();
});

test("an ending in the words the job note's first line uses", () => {
  const e = (answer: Answer, more: Partial<HeardEnding> = {}): HeardEnding => ({ answer, at: [], words: "said so", ...more });
  expect(endingPart(e("finished"))).toBe("Finished");
  expect(endingPart(e("quote_first"))).toBe("Quote needed first");
  expect(endingPart(e("cant", { reason: "cancelled" }))).toBe("Can’t go ahead, customer cancelled");
  expect(endingPart(e("coming_back", { waiting: "parts" }))).toBe("Coming back, waiting on parts");
  expect(endingPart(e("coming_back"))).toBe("Coming back");
});

test("coming back with the person's when, in their words, and why when it fits", () => {
  const back = (words: string, waiting?: "parts" | "access") => endingPart({ answer: "coming_back", at: [], words, ...(waiting ? { waiting } : {}) });
  expect(back("Back Thursday to run the new duct.")).toBe("Coming back Thursday to run the new duct");
  expect(back("need to come back tomorrow", "parts")).toBe("Coming back tomorrow, waiting on parts");
  expect(back("I'll be back Monday")).toBe("Coming back Monday");
  /* no when after "back": the plain words */
  expect(back("will have to come back", "access")).toBe("Coming back, no access");
  /* "back" too far in to be the ending's: the plain words */
  expect(back("spigots on the back of the box need replacing")).toBe("Coming back");
  /* too long for one line: the plain words */
  expect(back("Back after the builder has finished the ceiling and the sparky has been through")).toBe("Coming back");
});

test("what's to order: a list kept whole is counted, one thing named", () => {
  expect(orderPart([])).toBeNull();
  expect(orderPart([{ what: "9 parts", items: NINE, words: ORDER, at: "x" }])).toBe("9 things to order, all kept");
  expect(orderPart([{ what: "Compressor contactor", items: [], words: "needs a new contactor", at: "x" }])).toBe("Compressor contactor to order");
  expect(orderPart([{ what: "needs a new one", items: [], words: "needs a new one", at: "x" }])).toBe("1 thing to order");
});

test("what was used, with its amounts; counted when the names don't fit", () => {
  expect(usedPart([])).toBeNull();
  expect(
    usedPart([
      { name: "R32 refrigerant", qty: 2, unit: "kg", words: "2 kg of R32", at: "x" },
      { name: "Drain trap", qty: 1, unit: null, words: "a drain trap", at: "x" },
    ]),
  ).toBe("Used 2 kg R32 refrigerant, 1 x drain trap");
  expect(usedPart([{ name: "Cable ties", qty: null, unit: null, words: "cable ties", at: "x" }])).toBe("Used cable ties");
  const many = ["Copper pipe 3/8 inch", "Copper pipe 5/8 inch", "Armaflex insulation", "Duct tape", "Cable ties"].map((name) => ({ name, qty: 5, unit: "m", words: name, at: "x" }));
  expect(usedPart(many)).toBe("Used 5 things");
});

test("two parts when they fit one line, the first alone when they don't", () => {
  const h: Heard = {
    ending: { answer: "coming_back", at: [], words: "back tomorrow", waiting: "parts" },
    used: [],
    toOrder: [{ what: "Contactor", items: ["Contactor"], words: "new contactor", at: "x" }],
  };
  expect(tiffLineOf(h)).toBe("Coming back tomorrow, waiting on parts");
  expect(tiffLineOf({ ...h, ending: { answer: "finished", at: [], words: "all done" } })).toBe("Finished · Contactor to order");
  for (const line of [tiffLineOf(h), tiffLineOf({ ...h, ending: null })]) expect(line!.length).toBeLessThanOrEqual(LINE_FITS);
});
