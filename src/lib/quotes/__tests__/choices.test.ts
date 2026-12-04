import type { BuildSettings } from "../buildup";
import type { QuoteLine } from "../lines";
import { buildOf } from "../lines-price";
import { approvalStands } from "../lines-proposal";
import {
  addAlt,
  addChoice,
  approvalTimes,
  asBuiltWords,
  choiceKey,
  choicesOf,
  choicesView,
  dropAlt,
  dropChoice,
  edited,
  keptLine,
  optionDiff,
  priceChoices,
  putInPrice,
  renameChoice,
  type QuoteChoice,
} from "../choices";

/* CHOICES ON A QUOTE (Isaac, 29 November 2026: "Yes, build it"), on a quote
   like 3569's: one ducted build, a unit size and the vents to pick. The
   figures are made up. */

const s: BuildSettings = { unitMarkupPct: 25, materialMarkupPct: 40, chargeOutCents: 14000, dayHours: 8, contingency: { pct: 10, hours: 2 } };
let n = 0;
const line = (o: Partial<QuoteLine>): QuoteLine => ({
  id: `l${n++}`,
  version: 1,
  updatedAt: "",
  updatedBy: "isaac",
  optionIndex: 0,
  system: "Ducted",
  group: "Units",
  position: n,
  name: "x",
  code: null,
  supplierKey: null,
  kind: "material",
  qty: 1,
  unit: "",
  costCents: 0,
  sellCents: null,
  source: "by_hand",
  why: "",
  duct: false,
  ...o,
});

const outdoor14 = line({ name: "Outdoor unit", code: "PUZ-ZM140", kind: "unit", costCents: 400000, choice: "unit-size-a1b2" });
const indoor14 = line({ name: "Ducted indoor", code: "PEA-M140", kind: "unit", costCents: 250000, choice: "unit-size-a1b2" });
const slots = line({ group: "Ductwork and grilles", name: "Ventmann double slot", qty: 8, costCents: 12000, duct: true, choice: "vents-c3d4" });
const pipe = line({ group: "Pipe, power and controls", name: "Pair coil", qty: 15, unit: "m", costCents: 2000 });
const labour = line({ system: "", group: "Labour", name: "Install", kind: "labour", qty: 24, unit: "h", costCents: 0 });
const build = [outdoor14, indoor14, slots, pipe, labour];

const fields = (l: QuoteLine) => keptLine(l)!;
const unit: QuoteChoice = {
  key: "unit-size-a1b2",
  name: "Unit size",
  option: 0,
  inPrice: 0,
  alts: [
    { name: "14 kW", lines: null },
    { name: "16 kW", lines: [fields({ ...outdoor14, code: "PUZ-ZM160", costCents: 430000 }), fields({ ...indoor14, code: "PEA-M160", costCents: 262000 })] },
  ],
};
const vents: QuoteChoice = {
  key: "vents-c3d4",
  name: "Vents",
  option: 0,
  inPrice: 0,
  alts: [
    { name: "Double slots", lines: null },
    { name: "Bar grilles", lines: [fields({ ...slots, name: "Linear bar grille", costCents: 4500 })] },
    { name: "Triple slots", lines: [fields({ ...slots, name: "Ventmann triple slot", costCents: 15500 })] },
  ],
};

describe("what a stored draft holds, made safe", () => {
  it("keeps a choice whole: its key, name, option, the one in the price and the others' lines", () => {
    const [c] = choicesOf([unit]);
    expect(c).toMatchObject({ key: "unit-size-a1b2", name: "Unit size", option: 0, inPrice: 0 });
    expect(c!.alts[0]).toEqual({ name: "14 kW", lines: null });
    expect(c!.alts[1]!.lines!.map((l) => l.code)).toEqual(["PUZ-ZM160", "PEA-M160"]);
    /* a kept line is in no choice: the tag goes on again when it's a row */
    expect(c!.alts[1]!.lines![0]).not.toHaveProperty("choice");
  });

  it("gives the one in the price no lines of its own: its lines are the rows", () => {
    const [c] = choicesOf([{ ...unit, alts: [{ name: "14 kW", lines: [fields(outdoor14)] }, unit.alts[1]] }]);
    expect(c!.alts[0]!.lines).toBeNull();
  });

  it("caps it: 8 choices, 6 alternatives each, 200 lines an alternative", () => {
    const many = Array.from({ length: 10 }, (_, i) => ({ ...unit, key: `c-${i}` }));
    expect(choicesOf(many)).toHaveLength(8);
    const alts = Array.from({ length: 9 }, (_, i) => ({ name: `Alt ${i}`, lines: i === 0 ? null : [] }));
    expect(choicesOf([{ ...unit, alts }])[0]!.alts).toHaveLength(6);
    const lots = Array.from({ length: 250 }, () => fields(pipe));
    expect(choicesOf([{ ...unit, alts: [unit.alts[0], { name: "Long", lines: lots }] }])[0]!.alts[1]!.lines).toHaveLength(200);
  });

  it("leaves out what can't be a choice: a bad key, no name, a key twice, an alternative in the price it can't tell", () => {
    expect(choicesOf([{ ...unit, key: "Unit Size!" }])).toEqual([]);
    expect(choicesOf([{ ...unit, name: "  " }])).toEqual([]);
    expect(choicesOf([unit, { ...unit, name: "Again" }])).toHaveLength(1);
    expect(choicesOf([{ ...unit, inPrice: 7, alts: [{ name: "A", lines: [] }, { name: "B", lines: [] }] }])).toEqual([]);
    /* where it says none, the one alternative with no lines kept is the one */
    expect(choicesOf([{ ...unit, inPrice: undefined }])[0]!.inPrice).toBe(0);
    expect(choicesOf("nonsense")).toEqual([]);
  });

  it("keeps the rows a swap put in and when, and when what it offers last changed", () => {
    const [c] = choicesOf([{ ...unit, swapped: { ids: ["new-1", "new-1", "bad id!"], at: "2026-11-29T02:00:00Z" }, editedAt: "2026-11-29T01:00:00Z" }]);
    expect(c!.swapped).toEqual({ ids: ["new-1"], at: "2026-11-29T02:00:00Z" });
    expect(c!.editedAt).toBe("2026-11-29T01:00:00Z");
    expect(choicesOf([{ ...unit, swapped: { ids: [], at: "x" } }])[0]).not.toHaveProperty("swapped");
    expect(choicesOf([unit])[0]).not.toHaveProperty("editedAt");
  });

  it("keeps each alternative's name once in a choice", () => {
    expect(choicesOf([{ ...unit, alts: [unit.alts[0], { name: "14 KW", lines: [] }, unit.alts[1]] }])[0]!.alts.map((a) => a.name)).toEqual(["14 kW", "16 kW"]);
  });
});

it("makes a key from the choice's words, and never one that's taken", () => {
  expect(choiceKey("Unit size", [], "K3F9ab")).toBe("unit-size-k3f9");
  expect(choiceKey("Unit size", ["unit-size-k3f9"], "k3f9")).toBe("unit-size-k3f92");
  expect(choiceKey("!!!", [], "abcd")).toBe("choice-abcd");
  expect(choiceKey("A very long name for a choice that goes on and on", [], "abcd")).toMatch(/^[a-z0-9-]{1,40}$/);
});

describe("each change, against the choices as they stand", () => {
  it("adds a choice, its lines in the price the first alternative, and refuses a ninth or a name twice", () => {
    const next = addChoice([], { key: "vents-x", name: "Vents", option: 0, inName: "Double slots" });
    expect(next).toEqual([{ key: "vents-x", name: "Vents", option: 0, inPrice: 0, alts: [{ name: "Double slots", lines: null }] }]);
    expect(addChoice(next as QuoteChoice[], { key: "vents-y", name: "vents", option: 0, inName: "A" })).toEqual({ refuse: "There's a choice of that name on this option already." });
    const eight = Array.from({ length: 8 }, (_, i) => ({ ...unit, key: `c-${i}`, name: `C ${i}` }));
    expect(addChoice(eight, { key: "c-9", name: "Ninth", option: 0, inName: "A" })).toEqual({ refuse: "A quote holds 8 choices at most." });
  });

  it("adds an alternative out of the price, and does nothing the second time", () => {
    const once = addAlt([unit], unit.key, "12 kW", [fields(outdoor14)]) as QuoteChoice[];
    expect(once[0]!.alts.map((a) => a.name)).toEqual(["14 kW", "16 kW", "12 kW"]);
    expect(once[0]!.inPrice).toBe(0);
    expect(addAlt(once, unit.key, "12 kW", [])).toEqual(once);
    expect(addAlt([], unit.key, "12 kW", [])).toMatchObject({ stale: true });
  });

  it("puts another in the price: the old rows kept under their alternative, the new one's lines the rows", () => {
    const next = putInPrice([unit], unit.key, 1, 0, [fields(outdoor14), fields(indoor14)], "16 kW") as QuoteChoice[];
    expect(next[0]!.inPrice).toBe(1);
    expect(next[0]!.alts[1]!.lines).toBeNull();
    expect(next[0]!.alts[0]!.lines!.map((l) => l.code)).toEqual(["PUZ-ZM140", "PEA-M140"]);
    expect(next[0]).not.toHaveProperty("swapped");
  });

  it("keeps the rows a swap put in while an approval stood, and drops the last swap's when another has none", () => {
    const at = "2026-11-29T02:00:00Z";
    const next = putInPrice([unit], unit.key, 1, 0, [fields(outdoor14)], "16 kW", { ids: ["new-1", "new-2"], at }) as QuoteChoice[];
    expect(next[0]!.swapped).toEqual({ ids: ["new-1", "new-2"], at });
    const back = putInPrice(next, unit.key, 0, 1, [], "14 kW") as QuoteChoice[];
    expect(back[0]).not.toHaveProperty("swapped");
  });

  it("stamps a change to what a choice offers, and leaves a refusal as it is", () => {
    const now = "2026-11-29T03:00:00Z";
    const named = edited([unit, vents], renameChoice([unit, vents], vents.key, 1, "Linear bar grilles", "Bar grilles"), vents.key, now) as QuoteChoice[];
    expect(named[1]!.editedAt).toBe(now);
    expect(named[0]).not.toHaveProperty("editedAt");
    expect(edited([vents], dropAlt([vents], vents.key, 0), vents.key, now)).toEqual({ refuse: "The one in the price stays. Put another in the price first." });
    /* pressed twice, nothing changed: nothing stamped */
    expect((edited([vents], addAlt([vents], vents.key, "Bar grilles", []), vents.key, now) as QuoteChoice[])[0]).not.toHaveProperty("editedAt");
  });

  it("refuses a pick made on an old copy: another in the price since, or the alternative not the one named", () => {
    const moved = { refuse: "Someone changed that choice just now. It's been reloaded.", stale: true };
    expect(putInPrice([{ ...unit, inPrice: 1, alts: [{ name: "14 kW", lines: [] }, { name: "16 kW", lines: null }] }], unit.key, 1, 0, [])).toEqual(moved);
    expect(putInPrice([unit], unit.key, 1, 0, [], "12 kW")).toEqual(moved);
    expect(putInPrice([unit], unit.key, 5, 0, [])).toEqual(moved);
  });

  it("renames a choice or an alternative, never two alternatives the same", () => {
    expect((renameChoice([unit], unit.key, null, "Size") as QuoteChoice[])[0]!.name).toBe("Size");
    expect((renameChoice([unit], unit.key, 1, "16 kW, PUZ-ZM160", "16 kW") as QuoteChoice[])[0]!.alts[1]!.name).toBe("16 kW, PUZ-ZM160");
    expect(renameChoice([unit], unit.key, 1, "14 kW")).toEqual({ refuse: "That choice has an alternative of that name already." });
    expect(renameChoice([unit], unit.key, 1, "X", "12 kW")).toMatchObject({ stale: true });
  });

  it("takes an alternative off, never the one in the price, and keeps the one in the price in its place", () => {
    expect(dropAlt([vents], vents.key, 0)).toEqual({ refuse: "The one in the price stays. Put another in the price first." });
    const after = dropAlt([{ ...vents, inPrice: 2, alts: [{ name: "Double slots", lines: [] }, vents.alts[1]!, { name: "Triple slots", lines: null }] }], vents.key, 1, "Bar grilles") as QuoteChoice[];
    expect(after[0]!.alts.map((a) => a.name)).toEqual(["Double slots", "Triple slots"]);
    expect(after[0]!.inPrice).toBe(1);
    /* pressed twice, the second names an alternative that's gone */
    expect(dropAlt(after, vents.key, 1, "Bar grilles")).toMatchObject({ stale: true });
  });

  it("takes a choice off", () => {
    expect(dropChoice([unit, vents], unit.key)).toEqual([vents]);
  });
});

describe("what each alternative does to the price", () => {
  const priced = priceChoices(build, [unit, vents], s);
  const swapped = (out: string, lines: QuoteLine[]) => buildOf([...build.filter((l) => l.choice !== out), ...lines], s).exGstCents - buildOf(build, s).exGstCents;

  it("prices the option again with each swapped in: the one in the price is nothing", () => {
    expect(priced.diffs[unit.key]![0]).toBe(0);
    expect(priced.diffs[unit.key]![1]).toBe(swapped(unit.key, [{ ...outdoor14, code: "PUZ-ZM160", costCents: 430000 }, { ...indoor14, code: "PEA-M160", costCents: 262000 }]));
    expect(priced.diffs[vents.key]![1]).toBeLessThan(0);
    expect(priced.diffs[vents.key]![2]).toBeGreaterThan(0);
  });

  it("never adds up line sells: the duct contingency moves with the vents, and every total rounds up to the $5", () => {
    const bar = { ...slots, name: "Linear bar grille", costCents: 4500 };
    const lineSells = Math.round(8 * 4500 * 1.4) - Math.round(8 * 12000 * 1.4);
    /* the contingency's 10% of the duct's buy, sold at the markup, comes off with the slots */
    expect(priced.diffs[vents.key]![1]).toBe(swapped(vents.key, [bar]));
    expect(priced.diffs[vents.key]![1]).not.toBe(lineSells);
    for (const d of [...priced.diffs[unit.key]!, ...priced.diffs[vents.key]!]) expect(Math.abs(d % 500)).toBe(0);
  });

  it("says the lowest and highest over every way the customer could pick", () => {
    const totals: number[] = [];
    for (const u of [[outdoor14, indoor14], unit.alts[1]!.lines!.map((f, i) => ({ ...f, id: `u${i}`, version: 1, updatedAt: "", updatedBy: "" }))])
      for (const v of [[slots], ...vents.alts.slice(1).map((a) => a.lines!.map((f, i) => ({ ...f, id: `v${i}`, version: 1, updatedAt: "", updatedBy: "" })))])
        totals.push(buildOf([pipe, labour, ...u, ...v], s).exGstCents);
    expect(priced.ranges[0]).toMatchObject({ lowCents: Math.min(...totals), highCents: Math.max(...totals), every: true });
  });

  /* Isaac, 29 November 2026: "provide lowest price for as per quote" */
  it("names the way of picking each end comes to, and what the lowest comes to at buy", () => {
    const r = priced.ranges[0]!;
    /* the 14 kW and the bar grilles are the cheapest; the 16 kW and the triple slots the dearest */
    expect(r.low).toEqual({ [unit.key]: 0, [vents.key]: 1 });
    expect(r.high).toEqual({ [unit.key]: 1, [vents.key]: 2 });
    const bar = { ...slots, id: "b", choice: vents.key, name: "Linear bar grille", costCents: 4500 };
    const lowest = buildOf([pipe, labour, outdoor14, indoor14, bar], s);
    expect(r.lowCents).toBe(lowest.exGstCents);
    expect(r.lowBuyCents).toBe(lowest.buyCents);
  });

  it("past 256 ways, puts each choice's own cheapest and dearest together, and prices that", () => {
    const wide = Array.from({ length: 4 }, (_, i): QuoteChoice => ({
      key: `c-${i}`,
      name: `C ${i}`,
      option: 0,
      inPrice: 0,
      alts: [{ name: "In", lines: null }, ...Array.from({ length: 4 }, (_, j) => ({ name: `Alt ${j}`, lines: [fields({ ...pipe, qty: j + 1 })] }))],
    }));
    const out = priceChoices(build, wide, s);
    const base = buildOf(build, s).exGstCents;
    const r = out.ranges[0]!;
    expect(r.every).toBe(false);
    /* each choice's cheapest is the one in the price, its dearest the fourth */
    expect(r.low).toEqual(Object.fromEntries(wide.map((c) => [c.key, 0])));
    expect(r.high).toEqual(Object.fromEntries(wide.map((c) => [c.key, 4])));
    expect(r.lowCents).toBe(base);
    expect(r.lowBuyCents).toBe(buildOf(build, s).buyCents);
    const dearest = wide.map((c, i) => ({ ...pipe, id: `w${i}`, qty: 4, choice: c.key }));
    expect(r.highCents).toBe(buildOf([...build, ...dearest], s).exGstCents);
  });

  it("prices with the option's loading on its labour, as the quote is", () => {
    const loaded = priceChoices(build, [unit], s, { 0: { pct: 10, reason: "Two storeys" } });
    expect(loaded.ranges[0]!.lowCents).toBe(buildOf(build, s, { pct: 10, reason: "Two storeys" }).exGstCents);
  });

  it("leaves a line tagged for a choice that isn't there in the build", () => {
    const out = priceChoices([...build, line({ name: "Stray", costCents: 1000, choice: "gone-0000" })], [unit], s);
    expect(out.ranges[0]!.lowCents).toBe(buildOf([...build, line({ name: "Stray", costCents: 1000 })], s).exGstCents);
  });
});

it("tells the page each alternative's lines in words, the one in the price its rows, and the option as built", () => {
  const v = choicesView([unit, vents], build);
  expect(v[0]!.alts[0]!.lines).toEqual(["Outdoor unit", "Ducted indoor"]);
  expect(v[1]!.alts[0]!.lines).toEqual(["8 Ventmann double slot"]);
  expect(v[1]!.alts[1]!.lines).toEqual(["8 Linear bar grille"]);
  expect(JSON.stringify(v)).not.toMatch(/costCents|400000/);
  expect(asBuiltWords(v, 0)).toBe("14 kW, Double slots");
  expect(asBuiltWords(v, 1)).toBe("");
});

/* THROUGH A SWAP (Isaac, 29 November 2026): the office puts in the price
   what the customer ticked, then presses Customer accepted. The approval,
   and the send that went under it, stand through the swap; a change to a
   line's quantity or price still takes it off. */
describe("an approval, through a swap to what the customer ticked", () => {
  const approved = { approvedAt: "2026-11-29T01:00:00Z", updatedAt: "2026-11-29T00:30:00Z" };
  const before = [outdoor14, indoor14, slots, pipe, labour].map((l) => ({ ...l, updatedAt: "2026-11-29T00:00:00Z" }));
  /* the bar grilles put in at 2 pm: a new row, its first version, in the vents choice */
  const bar = { ...slots, id: "new-9", name: "Linear bar grille", costCents: 4500, version: 1, updatedAt: "2026-11-29T02:00:00Z" };
  const after = [...before.filter((l) => l.id !== slots.id), bar];
  const swapped: QuoteChoice = { ...vents, inPrice: 1, alts: [{ name: "Double slots", lines: [fields(slots)] }, { name: "Bar grilles", lines: null }, vents.alts[2]!], swapped: { ids: ["new-9"], at: bar.updatedAt } };

  it("stands through the swap: the row it put in, unchanged, isn't a change, and the rows it took out are gone", () => {
    expect(approvalStands(approved, approvalTimes(before, [unit, vents]))).toBe(true);
    expect(approvalStands(approved, approvalTimes(after, [unit, swapped]))).toBe(true);
    /* the same row put in by hand, on no swap's list, is a change */
    expect(approvalStands(approved, approvalTimes(after, [unit, { ...swapped, swapped: undefined }]))).toBe(false);
  });

  it("comes off with a change to that row's quantity or price, as with any line", () => {
    const more = after.map((l) => (l.id === "new-9" ? { ...l, qty: 10, version: 2, updatedAt: "2026-11-29T03:00:00Z" } : l));
    expect(approvalStands(approved, approvalTimes(more, [unit, swapped]))).toBe(false);
    const dearer = after.map((l) => (l.id === "new-9" ? { ...l, sellCents: 9000, version: 2, updatedAt: "2026-11-29T03:00:00Z" } : l));
    expect(approvalStands(approved, approvalTimes(dearer, [unit, swapped]))).toBe(false);
    /* and with a change to any other line */
    const pipeMore = after.map((l) => (l.id === pipe.id ? { ...l, qty: 20, version: 2, updatedAt: "2026-11-29T03:00:00Z" } : l));
    expect(approvalStands(approved, approvalTimes(pipeMore, [unit, swapped]))).toBe(false);
  });

  it("only for a row still in that choice", () => {
    const out = after.map((l) => (l.id === "new-9" ? { ...l, choice: null } : l));
    expect(approvalStands(approved, approvalTimes(out, [unit, swapped]))).toBe(false);
  });

  it("comes off with a change to what a choice offers: an alternative added, named or taken off", () => {
    expect(approvalStands(approved, approvalTimes(before, [unit, { ...vents, editedAt: "2026-11-29T02:30:00Z" }]))).toBe(false);
    expect(approvalStands(approved, approvalTimes(before, [unit, { ...vents, editedAt: "2026-11-29T00:45:00Z" }]))).toBe(true);
  });
});

/* 3607, 2 December 2026: two options the same job but for the zone control */
describe("an option that's a small change from another, as a choice", () => {
  const onOff = line({ optionIndex: 0, group: "Pipe, power and controls", name: "Zone interface, on/off", code: "ZC-S", costCents: 50000 });
  const damper = line({ optionIndex: 0, group: "Ductwork and grilles", name: "Zone damper, 24V", code: "ZD", qty: 5, costCents: 7500 });
  const unitA = line({ optionIndex: 0, name: "Ducted indoor", code: "PEA-M125", kind: "unit", costCents: 300000 });
  const linear = line({ optionIndex: 1, group: "Pipe, power and controls", name: "Zone interface, linear", code: "ZC-L", costCents: 57800 });
  const sensors = line({ optionIndex: 1, group: "Pipe, power and controls", name: "Wireless sensor", code: "ZR-S", qty: 5, costCents: 5500 });
  const other = [{ ...damper, id: "d2", optionIndex: 1 }, { ...unitA, id: "u2", optionIndex: 1 }, linear, sensors];

  test("what the base has that the other hasn't is in the price; the other's in its place", () => {
    const d = optionDiff([onOff, damper, unitA], other);
    expect(d.only.map((l) => l.id)).toEqual([onOff.id]);
    expect(d.extra.map((f) => f.name)).toEqual(["Zone interface, linear", "Wireless sensor"]);
    expect(d.extra.every((f) => !("id" in f) && !f.choice)).toBe(true);
  });

  test("a line the other only adds leaves nothing of the base's in the price", () => {
    const kicker = line({ optionIndex: 1, name: "Second kitchen kicker (allowance)", sellCents: 40000 });
    const d = optionDiff([onOff, damper], [{ ...onOff, id: "o2", optionIndex: 1 }, { ...damper, id: "d3", optionIndex: 1 }, kicker]);
    expect(d.only).toEqual([]);
    expect(d.extra.map((f) => f.name)).toEqual(["Second kitchen kicker (allowance)"]);
  });

  test("a count that differs is a difference; one the same on both is matched once each", () => {
    const d = optionDiff([damper, { ...damper, id: "d9" }], [{ ...damper, id: "d2", optionIndex: 1, qty: 6 }, { ...damper, id: "d4", optionIndex: 1 }]);
    expect(d.only).toHaveLength(1);
    expect(d.extra.map((f) => f.qty)).toEqual([6]);
  });
});
