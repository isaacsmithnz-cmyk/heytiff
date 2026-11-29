import type { QuoteLine } from "../lines";
import { proposalOf } from "../lines-proposal";
import { reviewInput } from "../review";
import { flat, matchFindings, matchPrompt, paperRows, sameFigure, saidOnPaper } from "../review-match";

/* Her read matches the paper to the lines; code says what doesn't. A
   made-up 5 kW split replacement with a made-up client. */

const line = (id: string, over: Partial<QuoteLine> = {}): QuoteLine =>
  ({
    id,
    optionIndex: 0,
    system: "Split",
    group: "Units",
    position: 0,
    name: "Indoor unit",
    code: "MSZ-AP50VGKD2-A2",
    supplierKey: null,
    kind: "unit",
    qty: 1,
    unit: "",
    costCents: 34242,
    sellCents: null,
    source: "said",
    why: "",
    duct: false,
    visit: null,
    version: 1,
    updatedAt: "2026-11-29T00:00:00Z",
    updatedBy: "u",
    ...over,
  }) as QuoteLine;

const lines = [
  line("in"),
  line("out", { name: "Outdoor unit", code: "MUZ-AP50VGD2-A2", costCents: 101088 }),
  line("grilles", { group: "Ductwork", kind: "material", name: "Floor Grille Anodised 350 X 150", code: "FGA3515", qty: 8, costCents: 3500 }),
  line("custom", { group: "Ductwork", kind: "material", name: "CUSTOM LINEAR BAR GRILLE UP TO 1.5M", code: "AFLBG-1.5", qty: 2, costCents: 17857 }),
  line("labour", { group: "Labour", kind: "labour", name: "Install: 2 people, 5 hours", code: null, qty: 10, unit: "h", costCents: 11200 }),
  line("free", { group: "Allowances", kind: "material", name: "Nothing yet", code: null, costCents: 0 }),
  line("other", { optionIndex: 1, name: "Outdoor unit", code: "MUZ-AP25VGD2-A2" }),
];
const kw: Record<string, number> = { in: 5, out: 5 };
const proposal = proposalOf({
  title: "Air conditioning replacement",
  intro: "We'll take out the old split and put in a new one.",
  options: [
    {
      summary: "A 5 kW wall split, with eight floor grilles.",
      areas: [
        { name: "Removal", items: ["Recover the refrigerant and remove the old units"] },
        { name: "New system", items: ["MSZ-AP50 5 kW indoor unit on the wall", "MUZ-AP50 outdoor unit", "Ten floor grilles, 350 x 150"] },
      ],
      included: ["The units listed", "The existing circuit is assumed suitable"],
    },
    { summary: "A smaller one.", areas: [], included: [] },
  ],
  notIncluded: ["Custom grilles, quoted at the client's request", "Switchboard upgrades"],
});
const q = { lines, proposal, coolKw: (l: QuoteLine) => kw[l.id] ?? null };
const empty = { promises: [], unsaid: [], figures: [], contradicts: [], covers: [] };
const run = (over: Partial<typeof empty> | Record<string, unknown>, extra: Partial<Parameters<typeof matchFindings>[1]> = {}) => matchFindings({ ...empty, ...over }, { ...q, ...extra }).findings;

describe("what she's shown", () => {
  it("is the paper a row each, tagged with its block", () => {
    const words = reviewInput(lines, proposal, ["Split"], (l) => kw[l.id] ?? null);
    expect(words).toContain("[work-0] Removal: Recover the refrigerant and remove the old units");
    expect(words).toContain("[included-0] The existing circuit is assumed suitable");
    expect(words).toContain("[notIncluded] Switchboard upgrades");
    expect(words).toContain("maker's cooling 5 kW");
  });
  it("asks for lists, never a judgement, and the covers only where there's a set", () => {
    const p = matchPrompt({ business: "Example Air" });
    expect(p).toMatch(/"promises"/);
    expect(p).toMatch(/Don't judge the quote/);
    expect(p).toContain('"covers": [], as nothing is listed');
    expect(matchPrompt({ business: "B", asked: true })).not.toContain('"mismatch" finding too');
  });
});

describe("promised, not priced", () => {
  it("is a promise on the paper that no line on its option prices", () => {
    const [f, ...rest] = run({
      promises: [
        { block: "work-0", quote: "Removal: Recover the refrigerant and remove the old units", lineIds: [] },
        { block: "work-0", quote: "MSZ-AP50 5 kW indoor unit on the wall", lineIds: ["in", "labour"] },
      ],
    });
    expect(rest).toEqual([]);
    expect(f).toMatchObject({ kind: "mismatch", topic: "Promised, not priced", option: 0, block: "work-0", tab: "proposal", lineIds: [] });
    expect(f!.words).toBe("The paper says “Removal: Recover the refrigerant and remove the old units”; nothing on the lines prices it.");
    expect(f!.answers.map((a) => a.label)).toEqual(["Add it to the lines", "Take it off the paper"]);
    expect(f!.answers[0]!.fix).toBe("Add a line for “Removal: Recover the refrigerant and remove the old units” to option 1, priced from the book.");
  });
  it("drops what isn't on that block word for word, an assumption, and lines from another option", () => {
    expect(run({ promises: [{ block: "work-0", quote: "Recover the gas and remove the old units", lineIds: [] }] })).toEqual([]);
    expect(run({ promises: [{ block: "included-0", quote: "Recover the refrigerant and remove the old units", lineIds: [] }] })).toEqual([]);
    expect(run({ promises: [{ block: "notIncluded", quote: "Switchboard upgrades", lineIds: [] }] })).toEqual([]);
    expect(run({ promises: [{ block: "included-0", quote: "The existing circuit is assumed suitable", lineIds: [] }] })).toEqual([]);
    /* case and spacing aside, it's the same words */
    expect(run({ promises: [{ block: "work-0", quote: "recover  the refrigerant and remove the old units.", lineIds: [] }] })).toHaveLength(1);
    /* a line of option 2 doesn't price option 1 */
    expect(run({ promises: [{ block: "work-0", quote: "MUZ-AP50 outdoor unit", lineIds: ["other", "made-up"] }] })).toHaveLength(1);
  });
  it("says one promise once", () => {
    const p = { block: "work-0", quote: "MUZ-AP50 outdoor unit", lineIds: [] };
    expect(run({ promises: [p, p] })).toHaveLength(1);
  });
});

describe("priced, not said", () => {
  it("is a unit the paper never names", () => {
    const old = line("old", { code: "ASW18KMTAA", costCents: 98000 });
    const [f] = run({ unsaid: [{ lineId: "old" }] }, { lines: [...lines, old] });
    expect(f).toMatchObject({ topic: "Priced, not said", tab: "breakdown", lineIds: ["old"], option: 0, put: "Indoor unit ASW18KMTAA" });
    expect(f!.words).toBe("Indoor unit ASW18KMTAA is priced, and the paper doesn't say it.");
  });
  it("drops a line said by its code, as the paper writes the model, or its own name", () => {
    expect(run({ unsaid: [{ lineId: "in" }, { lineId: "out" }, { lineId: "nope" }] })).toEqual([]);
    const words = flat("MSZ-AP50 5 kW indoor unit");
    expect(saidOnPaper(line("x"), words)).toBe(true);
    expect(saidOnPaper(line("x", { code: "MSZ-AP25VGKD2-A2" }), words)).toBe(false);
    expect(saidOnPaper(line("x", { code: null, name: "Removal of old system" }), flat("Removal of old system and disposal"))).toBe(true);
  });
});

describe("a wrong figure", () => {
  it("is a kW or a count on the paper that isn't its line's", () => {
    const fs = run({
      figures: [
        { block: "work-0", quote: "MSZ-AP50 5 kW indoor unit on the wall", paper: "5 kW", line: "5 kW", lineIds: ["in"] },
        { block: "work-0", quote: "Ten floor grilles, 350 x 150", paper: "Ten", line: "8", lineIds: ["grilles"] },
        { block: "summary-0", quote: "A 5 kW wall split", paper: "5 kW", line: "7.1 kW", lineIds: ["in"] },
      ],
    });
    expect(fs).toHaveLength(1);
    expect(fs[0]).toMatchObject({ topic: "Wrong figure", block: "work-0", lineIds: ["grilles"], put: "Ten" });
    expect(fs[0]!.words).toBe("The paper says Ten; the line is 8.");
    expect(fs[0]!.answers).toEqual([{ label: "Use the line's figure", fix: "In “Ten floor grilles, 350 x 150” on option 1's proposal, change Ten to 8." }]);
  });
  it("is a kW against the maker's, and drops a figure not in its quote", () => {
    const quote = "MSZ-AP50 5 kW indoor unit on the wall";
    const [f] = run({ figures: [{ block: "work-0", quote, paper: "5 kW", line: "5 kW", lineIds: ["in"] }] }, { coolKw: (l) => (l.id === "in" ? 6 : null) });
    expect(f).toBeUndefined();
    const [g] = run({ figures: [{ block: "work-0", quote, paper: "5 kW", line: "6 kW", lineIds: ["in"] }] }, { coolKw: (l) => (l.id === "in" ? 6 : null) });
    expect(g!.words).toBe("The paper says 5 kW; the line is 6 kW.");
    expect(run({ figures: [{ block: "work-0", quote, paper: "7 kW", line: "6 kW", lineIds: ["in"] }] }, { coolKw: (l) => (l.id === "in" ? 6 : null) })).toEqual([]);
  });
  it("takes one model as the start of the other", () => {
    expect(sameFigure("MSZ-AP50", "MSZ-AP50VGKD2-A2")).toBe(true);
    expect(sameFigure("Eight", "8")).toBe(true);
    expect(sameFigure("2.5 kW", "2.5")).toBe(true);
    expect(sameFigure("MSZ-AP50", "MSZ-AP60VGD2")).toBe(false);
  });
});

describe("not included, and priced", () => {
  it("is a Not included item a priced line is", () => {
    const [f] = run({ contradicts: [{ quote: "Custom grilles, quoted at the client's request", lineIds: ["custom"] }] });
    expect(f).toMatchObject({ topic: "Said twice", block: "notIncluded", lineIds: ["custom"], option: 0 });
    expect(f!.words).toBe("Not included says “Custom grilles, quoted at the client's request”, and CUSTOM LINEAR BAR GRILLE UP TO 1.5M AFLBG-1.5 is priced.");
    expect(f!.answers.map((a) => a.label)).toEqual(["Take it out of Not included", "Take the line off"]);
  });
  it("drops one not in Not included, or with nothing priced", () => {
    expect(run({ contradicts: [{ quote: "Custom ducts", lineIds: ["custom"] }] })).toEqual([]);
    expect(run({ contradicts: [{ quote: "Switchboard upgrades", lineIds: ["free"] }] })).toEqual([]);
  });
});

describe("the builder's set", () => {
  it("makes a requirement nothing covers a finding, and keeps the covers", () => {
    const fine = [
      { text: "A budget estimate, not a firm quote", from: "Email" },
      { text: "Ventilation to AS1668.2", from: "A000" },
    ];
    const got = matchFindings({ ...empty, covers: [{ n: 1, state: "said", by: "Budget estimate" }, { n: 2, state: "missing", by: "" }] }, { ...q, fine });
    expect(got.covers).toHaveLength(2);
    expect(got.findings).toEqual([expect.objectContaining({ topic: "Asked for, not covered", words: "The builder's set asks for “Ventilation to AS1668.2”; nothing on the quote covers it." })]);
  });
});

it("reads nothing from what isn't her lists", () => {
  expect(matchFindings(null, q)).toEqual({ findings: [], covers: [] });
  expect(matchFindings({ promises: "x", unsaid: [null], figures: [{}], contradicts: [{ quote: 3 }] }, q).findings).toEqual([]);
  expect([...paperRows(null).keys()]).toEqual([]);
});
