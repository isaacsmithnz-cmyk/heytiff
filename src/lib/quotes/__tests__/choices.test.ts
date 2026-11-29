import type { BuildSettings } from "../buildup";
import type { QuoteLine } from "../lines";
import { buildOf } from "../lines-price";
import {
  addAlt,
  addChoice,
  asBuiltWords,
  choiceKey,
  choicesOf,
  choicesView,
  dropAlt,
  dropChoice,
  keptLine,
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
    expect(priced.ranges[0]).toEqual({ lowCents: Math.min(...totals), highCents: Math.max(...totals), every: true });
  });

  it("past 256 ways, adds up each choice's lowest and highest", () => {
    const wide = Array.from({ length: 4 }, (_, i): QuoteChoice => ({
      key: `c-${i}`,
      name: `C ${i}`,
      option: 0,
      inPrice: 0,
      alts: [{ name: "In", lines: null }, ...Array.from({ length: 4 }, (_, j) => ({ name: `Alt ${j}`, lines: [fields({ ...pipe, qty: j + 1 })] }))],
    }));
    const out = priceChoices(build, wide, s);
    const base = buildOf(build, s).exGstCents;
    expect(out.ranges[0]!.every).toBe(false);
    expect(out.ranges[0]!.lowCents).toBe(wide.reduce((m, c) => m + Math.min(...out.diffs[c.key]!), base));
    expect(out.ranges[0]!.highCents).toBe(wide.reduce((m, c) => m + Math.max(...out.diffs[c.key]!), base));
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
