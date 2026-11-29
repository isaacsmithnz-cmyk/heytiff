import { readFileSync } from "node:fs";
import path from "node:path";
import { casePasses, isTheSlip, parseCheckCase, parseKnown, parsePlant, planted, scoreRun, summarise, type CaseScore, type CheckCase, type Found, type Plant } from "../check-score";
import type { ReviewFinding } from "../../review";

const example = JSON.parse(readFileSync(path.resolve(process.cwd(), "evals/check/cases/example.json"), "utf8")) as { case: unknown; plants: unknown[] };
const base: CheckCase = parseCheckCase(example.case, "example.json");
const plants: Plant[] = example.plants.map((p) => parsePlant(p, "example.json"));
const plantOf = (id: string) => plants.find((p) => p.id === id)!;

const finding = (over: Partial<ReviewFinding>): ReviewFinding => ({
  id: "t1",
  kind: "mismatch",
  option: 0,
  topic: "Something",
  words: "Something is off.",
  put: "",
  tab: "proposal",
  block: "",
  lineIds: [],
  answers: [{ label: "Fix it", fix: "Fix it." }],
  state: "open",
  picked: null,
  reason: "",
  ...over,
});

describe("the example case", () => {
  it("reads, and every plant in it lands", () => {
    expect(base.lines.length).toBeGreaterThan(0);
    for (const p of plants) expect(() => planted(base, p)).not.toThrow();
  });
});

describe("planted", () => {
  it("changes words on the paper, and only there", () => {
    const c = planted(base, plantOf("kw"));
    expect(c.id).toBe("kw");
    expect(c.proposal!.options[0]!.areas[0]!.items[0]).toContain("7.1 kW");
    expect(base.proposal!.options[0]!.areas[0]!.items[0]).toContain("5 kW");
    expect(c.lines).toEqual(base.lines);
  });

  it("takes a line off, and its fit with it", () => {
    const p = plantOf("promised");
    const id = (p.slip[0] as { lineId: string }).lineId;
    const c = planted(base, p);
    expect(c.lines.some((l) => l.id === id)).toBe(false);
    expect(c.fits.some((f) => f.key === id)).toBe(false);
    expect(base.lines.some((l) => l.id === id)).toBe(true);
  });

  it("copies a line beside the one it's copied from", () => {
    const c = planted(base, plantOf("twice"));
    const i = c.lines.findIndex((l) => l.id === "copy-1");
    expect(i).toBeGreaterThan(0);
    expect(c.lines[i - 1]!.code).toBe(c.lines[i]!.code);
  });

  it("sets payment terms, and adds to a named area", () => {
    const c = planted(base, { id: "x", from: base.id, kind: "payment", slip: [{ op: "payment", preset: "commercial" }, { op: "add", block: "work-0", area: "New system", item: "An outlet in the bathroom" }], expect: { blocks: ["payment"] } });
    expect(c.proposal!.payment.preset).toBe("commercial");
    expect(c.proposal!.options[0]!.areas.find((a) => a.name === "New system")!.items).toContain("An outlet in the bathroom");
  });

  it("fails loudly where the slip doesn't land", () => {
    expect(() => planted(base, { id: "x", from: base.id, kind: "kw", slip: [{ op: "words", block: "work-0", find: "not on the paper", put: "y" }], expect: { blocks: ["work-0"] } })).toThrow(/doesn't go in work-0/);
    expect(() => planted(base, { id: "x", from: base.id, kind: "promised", slip: [{ op: "drop", lineId: "nope" }], expect: { blocks: ["work-0"] } })).toThrow(/no line nope/);
    expect(() => planted(base, { id: "x", from: base.id, kind: "bath-outlet", slip: [{ op: "add", block: "work-0", area: "Nowhere", item: "y" }], expect: { blocks: ["work-0"] } })).toThrow();
  });
});

describe("isTheSlip", () => {
  it("is at its spot: one of its lines, or its block", () => {
    expect(isTheSlip(finding({ lineIds: ["a", "b"] }), { lineIds: ["b"] })).toBe(true);
    expect(isTheSlip(finding({ block: "work-0" }), { blocks: ["included-0", "work-0"] })).toBe(true);
    expect(isTheSlip(finding({ block: "work-1" }), { blocks: ["work-0"] })).toBe(false);
  });

  it("says what it's about where the plant asks", () => {
    expect(isTheSlip(finding({ block: "work-0", words: "The removal isn't priced." }), { blocks: ["work-0"], words: "remov" })).toBe(true);
    expect(isTheSlip(finding({ block: "work-0", words: "The drain hose is short." }), { blocks: ["work-0"], words: "remov" })).toBe(false);
    expect(isTheSlip(finding({ topic: "Unit cooling figures", lineIds: ["u1"] }), { lineIds: ["u1"], words: "kw|cooling" })).toBe(true);
  });
});

describe("scoring", () => {
  const rule: Found = { source: "rule", finding: finding({ id: "rule-payment", block: "payment" }) };
  const noise: Found = { source: "read", finding: finding({ id: "t2", block: "notIncluded" }) };

  it("counts everything on a clean quote against it", () => {
    const r = scoreRun([rule, noise], null);
    expect(r).toEqual({ extra: [rule, noise], caughtBy: null });
  });

  it("splits a planted run into the catch and the rest, the rules' catch first", () => {
    const p: Plant = { id: "p", from: "c", kind: "payment", slip: [{ op: "payment", preset: "domestic_small" }], expect: { blocks: ["payment"] } };
    const theirs: Found = { source: "read", finding: finding({ id: "t3", block: "payment" }) };
    expect(scoreRun([theirs, rule, noise], p)).toEqual({ extra: [noise], caughtBy: "rule" });
    expect(scoreRun([theirs, noise], p)).toEqual({ extra: [noise], caughtBy: "read" });
    expect(scoreRun([noise], p)).toEqual({ extra: [noise], caughtBy: null });
  });

  it("counts a known finding as expected, not against the check, on its quote and its plants", () => {
    const known = [{ case: "c", why: "a builder on a home's terms", expect: { blocks: ["payment"] } }];
    expect(scoreRun([rule, noise], null, undefined, known)).toEqual({ extra: [noise], caughtBy: null, known: 1 });
    const p: Plant = { id: "p", from: "c", kind: "twice", slip: [{ op: "drop", lineId: "x" }], expect: { blocks: ["notIncluded"] } };
    expect(scoreRun([rule, noise], p, undefined, known)).toEqual({ extra: [], caughtBy: "read", known: 1 });
    expect(() => parseKnown({ case: "c", expect: {} }, "known.json")).toThrow(/says nowhere/);
  });

  it("passes a case only when every run is clean and, planted, caught", () => {
    const p = plantOf("twice");
    const ok: CaseScore = { id: "a", plant: p, runs: [{ extra: [], caughtBy: "read" }, { extra: [], caughtBy: "rule" }] };
    expect(casePasses(ok)).toBe(true);
    expect(casePasses({ ...ok, runs: [...ok.runs, { extra: [], caughtBy: null }] })).toBe(false);
    expect(casePasses({ ...ok, runs: [...ok.runs, { extra: [noise], caughtBy: "read" }] })).toBe(false);
    expect(casePasses({ id: "c", plant: null, runs: [{ extra: [], caughtBy: null }, { extra: [], caughtBy: null, error: "busy" }] })).toBe(false);
    expect(casePasses({ id: "c", plant: null, runs: [] })).toBe(false);
  });

  it("sums clean and planted apart, and each kind of slip", () => {
    const s = summarise([
      { id: "c1", plant: null, runs: [{ extra: [rule, noise], caughtBy: null }, { extra: [], caughtBy: null }] },
      { id: "c2", plant: null, runs: [{ extra: [], caughtBy: null }] },
      { id: "p1", plant: plantOf("twice"), runs: [{ extra: [noise], caughtBy: "read" }, { extra: [], caughtBy: null }, { extra: [], caughtBy: null, error: "x" }] },
    ]);
    expect(s.clean).toEqual({ cases: 2, runs: 3, findings: 2, byRule: 1, byRead: 1, passed: 1 });
    expect(s.planted).toEqual({ cases: 1, runs: 2, caught: 1, byRule: 0, byRead: 1, extra: 1, passed: 0 });
    expect(s.kinds).toEqual({ twice: { caught: 1, of: 2 } });
    expect(s.errors).toBe(1);
  });
});

describe("reading cases", () => {
  it("refuses a plant that says nowhere to find it", () => {
    expect(() => parsePlant({ id: "p", from: "c", kind: "kw", slip: [{ op: "drop", lineId: "x" }], expect: {} }, "f.json")).toThrow(/says nowhere/);
    expect(() => parsePlant({ id: "p", from: "c", kind: "kw", slip: [], expect: { blocks: ["work-0"] } }, "f.json")).toThrow(/no slip/);
  });

  it("refuses a case with no lines", () => {
    expect(() => parseCheckCase({ id: "c", lines: [], facts: { business: "B" } }, "f.json")).toThrow(/no lines/);
  });
});
