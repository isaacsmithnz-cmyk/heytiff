/**
 * @jest-environment node
 */

/* What Tiff heard in someone's notes on a job, for the wrap-up (boards S7 and
   S11 of the 18 December 2026 mock): how it ended, what was used, what's to
   order, each quote the person's own words or dropped, a list kept whole. */

const create = jest.fn();
jest.mock("@anthropic-ai/sdk", () => ({ __esModule: true, default: class { beta = { messages: { create } }; messages = { create }; } }));
jest.mock("@/lib/tiff/usage", () => ({ logUsage: () => undefined }));

import { findWords, hear, heardOf, keptHeard, ownWords, promptOf, type HeardNote } from "@/lib/mobile/heard";

const NOTE1 = "Pulled the old ducted unit out, return air box is rusted through so it all needs replacing. Back Thursday to run the new duct.";
const ORDER = 'Order for 3612: 2 x drain traps; 2 x return air plenums with 16" spigots; 4 x 16/12/12 branches; 1 roll of foil tape and 20 cable ties.';
const notes: HeardNote[] = [
  { at: "2026-12-16T23:42:00.000Z", text: NOTE1, from: "heytiff" },
  { at: "2026-12-17T04:12:00.000Z", text: ORDER, from: "heytiff" },
  { at: "2026-12-17T04:20:00.000Z", text: "Used 2 kg of R32 and 5 metres of 3/8 pipe", from: "servicem8" },
];

test("the person's own words are found however they're spelt back: case, curly quotes, runs of space", () => {
  expect(ownWords(NOTE1, "back thursday  to run the new duct")).toBe("Back Thursday to run the new duct");
  expect(ownWords("Swapped the isolator, it’s burnt", "it's burnt")).toBe("it’s burnt");
  expect(findWords(NOTE1, "Back Friday")).toBeNull();
  expect(ownWords(NOTE1, "")).toBeNull();
});

test("an ending, used things and a list to order, each with the words it came from", () => {
  const h = heardOf(
    {
      ending: { answer: "coming_back", waiting: "parts", reason: "none", notes: [1, 2], words: "Back Thursday to run the new duct" },
      used: [
        { note: 3, words: "2 kg of R32", name: "R32 refrigerant", qty: 2, unit: "kg" },
        { note: 3, words: "5 metres of 3/8 pipe", name: 'Copper pipe 3/8"', qty: 5, unit: "M" },
      ],
      toOrder: [{ note: 2, words: ORDER.slice(16), what: "", items: ["Drain traps", "Return air plenums", "Branches", "Foil tape", "Cable ties"] }],
    },
    notes
  );
  expect(h.ending).toEqual({ answer: "coming_back", waiting: "parts", at: [notes[0]!.at, notes[1]!.at], words: "Back Thursday to run the new duct" });
  expect(h.used).toEqual([
    { name: "R32 refrigerant", qty: 2, unit: "kg", words: "2 kg of R32", at: notes[2]!.at },
    { name: 'Copper pipe 3/8"', qty: 5, unit: "m", words: "5 metres of 3/8 pipe", at: notes[2]!.at },
  ]);
  expect(h.toOrder).toEqual([{ what: "5 parts", items: ["Drain traps", "Return air plenums", "Branches", "Foil tape", "Cable ties"], words: ORDER.slice(16), at: notes[1]!.at }]);
});

test("a quote that isn't the person's words is dropped, never shown as theirs", () => {
  const h = heardOf(
    {
      ending: { answer: "finished", waiting: "none", reason: "none", notes: [1], words: "All done and tested" },
      used: [{ note: 3, words: "two kilos of refrigerant", name: "R32", qty: 2, unit: "kg" }],
      toOrder: [{ note: 1, words: "order a new return air box", what: "Return air box", items: [] }],
    },
    notes
  );
  /* the ending stands, heard in note 1, with no quote */
  expect(h.ending).toEqual({ answer: "finished", at: [notes[0]!.at], words: "" });
  expect(h.used).toEqual([]);
  expect(h.toOrder).toEqual([]);
});

test("nothing heard is nothing chosen; a note that isn't there, an answer that isn't one, are nothing", () => {
  expect(heardOf({ ending: { answer: "none", waiting: "none", reason: "none", notes: [], words: "" }, used: [], toOrder: [] }, notes).ending).toBeNull();
  expect(heardOf({ ending: { answer: "maybe" }, used: [{ note: 9, words: "2 kg of R32", name: "R32", qty: 2, unit: "kg" }], toOrder: [] }, notes)).toEqual({ ending: null, used: [], toOrder: [] });
  expect(heardOf(null, notes)).toEqual({ ending: null, used: [], toOrder: [] });
  /* no amount said is no amount, never a guess */
  expect(heardOf({ used: [{ note: 3, words: "2 kg of R32", name: "R32", qty: 0, unit: "" }] }, notes).used[0]).toMatchObject({ qty: null, unit: null });
});

test("a list split up by the read is put back whole: one stretch of the note, first thing to last", () => {
  const h = heardOf(
    {
      toOrder: [
        { note: 2, words: "2 x drain traps", what: "Drain traps", items: ["Drain traps"] },
        { note: 2, words: "20 cable ties", what: "Cable ties", items: ["Cable ties"] },
      ],
    },
    notes
  );
  expect(h.toOrder).toHaveLength(1);
  expect(h.toOrder[0]!.words).toBe(ORDER.slice(ORDER.indexOf("2 x drain traps"), -1));
  expect(h.toOrder[0]!.what).toBe("2 parts");
});

test("a single thing to order keeps its name", () => {
  const sm8: HeardNote[] = [{ at: "2026-12-16T02:35:00.000Z", text: "Contactor on the compressor burnt out, needs a new one. Back next week.", from: "servicem8" }];
  const h = heardOf({ ending: { answer: "coming_back", waiting: "parts", reason: "none", notes: [1], words: "Back next week" }, toOrder: [{ note: 1, words: "needs a new one", what: "Compressor contactor", items: [] }] }, sm8);
  expect(h.toOrder).toEqual([{ what: "Compressor contactor", items: ["Compressor contactor"], words: "needs a new one", at: sm8[0]!.at }]);
});

test("the read sees each note numbered, with where it was written", () => {
  expect(promptOf(notes.slice(1), "3612, Harbour Dental")).toBe(`Job: 3612, Harbour Dental\n\nNote 1 (in HeyTiff):\n${ORDER}\n\nNote 2 (in ServiceM8):\nUsed 2 kg of R32 and 5 metres of 3/8 pipe`);
});

test("hear: the model's answer, checked; a failure hears nothing", async () => {
  process.env.ANTHROPIC_API_KEY = "test";
  create.mockResolvedValue({ stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify({ ending: { answer: "finished", waiting: "none", reason: "none", notes: [1], words: "Used 2 kg of R32" }, used: [], toOrder: [] }) }] });
  expect((await hear(notes.slice(2))).ending).toMatchObject({ answer: "finished", words: "Used 2 kg of R32" });
  const err = jest.spyOn(console, "error").mockImplementation(() => {});
  create.mockRejectedValue(new Error("overloaded"));
  expect(await hear(notes.slice(2))).toEqual({ ending: null, used: [], toOrder: [] });
  err.mockRestore();
  expect(await hear([])).toEqual({ ending: null, used: [], toOrder: [] });
});

test("a kept read that isn't one reads as nothing heard", () => {
  expect(keptHeard("junk")).toEqual({ ending: null, used: [], toOrder: [] });
  expect(keptHeard({ ending: { answer: "sideways" }, used: [{ name: "R32", words: "2 kg" }], toOrder: [{ words: "x" }] })).toEqual({ ending: null, used: [{ name: "R32", words: "2 kg" }], toOrder: [] });
});
