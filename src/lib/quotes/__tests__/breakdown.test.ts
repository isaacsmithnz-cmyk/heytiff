import type { BuildSettings } from "../buildup";
import type { QuoteLine } from "../lines";
import { buildOf } from "../lines-price";
import { keptLine, priceChoices, type QuoteChoice } from "../choices";
import { breakdownAt, optionBreakdown, wholeDollars, LABOUR_NAME } from "../breakdown";
import { breakdownWordsFor, proposalOf } from "../lines-proposal";
import { normaliseDraft } from "../proposal";
import { breakdownText, sendAsQuotePlan, sendPlan } from "../sm8-send-plan";

/* THE PRICE BROKEN DOWN FOR THE CUSTOMER (Isaac, 30 November 2026, "1" to
   https://claude.ai/artifact/FigfyefNeEEcHLGPrm1zso), on a quote like
   3569's: a ducted build with a contingency, consumables, and a choice of
   vents. The figures are made up. */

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

const outdoor = line({ name: "Outdoor unit", code: "PUZ-ZM140", kind: "unit", costCents: 400033 });
const indoor = line({ name: "Indoor unit", code: "PEA-M140", kind: "unit", costCents: 250017 });
const duct = line({ group: "Ductwork and grilles", name: "Flex duct", qty: 6, costCents: 4321, duct: true });
const slots = line({ group: "Ductwork and grilles", name: "Ventmann double slot", qty: 8, costCents: 12011, duct: true, choice: "vents-c3d4" });
const plaster = line({ group: "Allowances", name: "Plastering allowance", costCents: 0, sellCents: 250000, choice: "vents-c3d4" });
const consumables = line({ group: "Allowances", name: "Consumables", costCents: 6917, estimate: true });
const pipe = line({ group: "Pipe, power and controls", name: "Pair coil", qty: 15, unit: "m", costCents: 2003 });
const install = line({ system: "", group: "Labour", name: "Rough-in and install: 3 people, 2 days", kind: "labour", qty: 48, unit: "h" });
const supervise = line({ system: "", group: "Labour", name: "Return: supervise plastering", kind: "labour", qty: 8, unit: "h", choice: "vents-c3d4" });
const lines = [outdoor, indoor, duct, slots, plaster, consumables, pipe, install, supervise];

const vents: QuoteChoice = {
  key: "vents-c3d4",
  name: "Vents",
  option: 0,
  inPrice: 0,
  alts: [
    { name: "Double slots", lines: null },
    { name: "Bar grilles", lines: [keptLine({ ...slots, name: "Linear bar grille", costCents: 4500 })!] },
    { name: "Triple slots", lines: [keptLine({ ...slots, name: "Ventmann triple slot", costCents: 15500 })!, keptLine(plaster)!, keptLine(supervise)!] },
  ],
};

const build = buildOf(lines, s);
const price = priceChoices(lines, [vents], s);
const b = optionBreakdown({ option: 0, lines, build, choices: [vents], price });

describe("an option's price, broken down", () => {
  it("adds up to the quote's total exactly, in whole dollars", () => {
    expect(b.totalCents).toBe(build.exGstCents);
    expect(breakdownAt(b, {})).toBe(build.exGstCents);
    for (const r of b.rows) expect(r.cents % 100).toBe(0);
    for (const a of b.choices[0]!.alts) expect(a.cents! % 100).toBe(0);
  });

  it("makes a row of each group at its lines' sells, a choice's lines and an estimate left out", () => {
    expect(b.rows.map((r) => r.name)).toEqual(["Units", "Ductwork and grilles", "Pipe, power and controls", LABOUR_NAME]);
    const ducts = b.rows.find((r) => r.key === "g:Ductwork and grilles")!;
    const ductSell = build.groups.find((g) => g.name === "Ductwork and grilles")!.lines.find((l) => l.key === duct.id)!.sellCents;
    expect(Math.abs(ducts.cents - ductSell)).toBeLessThan(100);
    expect(b.rows.some((r) => r.name === "Allowances")).toBe(false);
  });

  it("says a group's units by their models, and Installation by its labour", () => {
    expect(b.rows[0]!.detail).toBe("PUZ-ZM140 and PEA-M140");
    expect(b.rows.at(-1)!.detail).toBe("Rough-in and install: 3 people, 2 days");
  });

  it("puts what's no group's or choice's into Installation: the contingency, an estimate, the round up", () => {
    const parts = b.rows.filter((r) => r.key !== "labour").reduce((a, r) => a + r.cents, 0) + b.choices[0]!.alts[0]!.cents!;
    expect(b.rows.at(-1)!.cents).toBe(build.exGstCents - parts);
    /* more than the visits alone: it carries the contingency and consumables too */
    const visits = build.labour.visits[0]!.sellCents;
    expect(b.rows.at(-1)!.cents).toBeGreaterThan(visits);
  });

  it("gives a choice the quote with it less the quote without it, and every pick its own whole total", () => {
    const without = buildOf(
      lines.filter((l) => l.choice !== vents.key),
      s
    ).exGstCents;
    expect(b.choices[0]!.alts[0]!.cents).toBeCloseTo(build.exGstCents - without, -2);
    for (const j of [1, 2]) {
      expect(breakdownAt(b, { [vents.key]: j })).toBe(build.exGstCents + price.diffs[vents.key]![j]!);
    }
  });

  it("takes the names and lines a person typed over a row", () => {
    const typed = optionBreakdown({
      option: 0,
      lines,
      build,
      choices: [vents],
      price,
      words: { "g:Units": { name: "Mitsubishi Electric units", detail: "14 kW" }, labour: { name: "", detail: "" }, "c:vents-c3d4": { name: "Vents, choose one" } },
    });
    expect(typed.rows[0]).toMatchObject({ name: "Mitsubishi Electric units", detail: "14 kW" });
    /* an empty name keeps the row's own; an emptied line stays empty */
    expect(typed.rows.at(-1)).toMatchObject({ name: LABOUR_NAME, detail: "" });
    expect(typed.choices[0]!.name).toBe("Vents, choose one");
  });

  it("leaves a choice in its groups when its worth wasn't priced", () => {
    const plain = optionBreakdown({ option: 0, lines, build, choices: [vents], price: { diffs: price.diffs } });
    expect(plain.choices).toEqual([]);
    expect(breakdownAt(plain, {})).toBe(build.exGstCents);
  });
});

describe("whole dollars that add up", () => {
  it("gives the spare dollars to the largest remainders", () => {
    expect(wholeDollars([561838, 224807, 162966, 15680, 981755, 987954], 2935000)).toEqual([561800, 224800, 163000, 15700, 981800, 987900]);
  });
  it("takes dollars back the same way when the parts come to more", () => {
    const w = wholeDollars([10060, 10070, 10080], 30100);
    expect(w.reduce((a, c) => a + c, 0)).toBe(30100);
  });
});

describe("the switch and the typed words, kept on the proposal", () => {
  it("is off until turned on, and keeps only words for a row it knows", () => {
    expect(proposalOf({}).breakdown).toBe(false);
    const p = proposalOf({ breakdown: true, breakdownWords: { "0:g:Units": { name: " Mitsubishi units ", detail: "14 kW" }, "0:labour": { name: "Install", detail: "" }, junk: { name: "x" }, "0:c:BAD KEY": { name: "x" } } });
    expect(p.breakdown).toBe(true);
    expect(p.breakdownWords).toEqual({ "0:g:Units": { name: "Mitsubishi units", detail: "14 kW" }, "0:labour": { name: "Install", detail: "" } });
    expect(breakdownWordsFor(p, 0)).toEqual({ "g:Units": { name: "Mitsubishi units", detail: "14 kW" }, labour: { name: "Install", detail: "" } });
    expect(breakdownWordsFor(p, 1)).toEqual({});
  });
});

describe("sent to ServiceM8 with its rows", () => {
  const draft = normaliseDraft({ intro: "Hi", options: [{ name: "Ducted, 5 zones", lines: ["Ducted system"], units: [] }], accepted: [0] })!;
  const job = { status: "Quote", invoiced: false };
  const choices = { list: [vents], price };
  const option = { index: 0, build, left: 0 };

  it("as a quote: a line a row, each choice at its lowest way of picking, on the As Per Quote item, adding up to the lowest", () => {
    const plan = sendAsQuotePlan({ draft, options: [option], approved: true, job, existing: [], taxRateUuid: "gst", asPerQuote: "apq", choices, breakdowns: { 0: b } });
    if (!plan.ok) throw new Error(plan.why);
    const low = price.ranges[0]!;
    expect(plan.lines.map((l) => l.name)).toEqual(["Units", "Ductwork and grilles", "Pipe, power and controls", LABOUR_NAME, `Vents: ${vents.alts[low.low[vents.key]!]!.name}`]);
    expect(plan.lines.every((l) => l.materialUuid === "apq" && l.quantity === 1)).toBe(true);
    expect(plan.exGstCents).toBe(low.lowCents);
    expect(plan.lines.reduce((n, l) => n + (l.unitCostCents ?? 0), 0)).toBe(low.lowBuyCents);
    /* the description writes the rows and each alternative at its whole price */
    expect(plan.workDone).toContain("Price breakdown, ex GST");
    expect(plan.workDone).toContain("- Double slots: $");
    expect(plan.workDone).not.toContain("Your choices, ex GST");
  });

  it("once accepted, with totals only: the rows, the choice as ticked, adding up to the quote", () => {
    const plan = sendPlan({ draft, accepted: [option], showLines: false, job, existing: [], taxRateUuid: "gst", choices: { list: [vents] }, breakdowns: { 0: b } });
    if (!plan.ok) throw new Error(plan.why);
    expect(plan.lines.at(-1)!.name).toBe("Vents: Double slots");
    expect(plan.lines.reduce((n, l) => n + l.unitPriceCents, 0)).toBe(build.exGstCents);
    expect(plan.lines.reduce((n, l) => n + (l.unitCostCents ?? 0), 0)).toBe(build.buyCents);
  });

  it("with line items shown, sends the build's lines as before", () => {
    const plan = sendPlan({ draft, accepted: [option], showLines: true, job, existing: [], taxRateUuid: "gst", breakdowns: { 0: b } });
    if (!plan.ok) throw new Error(plan.why);
    expect(plan.lines.some((l) => l.name === "Flex duct")).toBe(true);
  });

  it("says nothing with no breakdown", () => {
    expect(breakdownText(null)).toBe("");
  });
});
