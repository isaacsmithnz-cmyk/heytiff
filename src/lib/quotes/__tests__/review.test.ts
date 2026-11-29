import type { QuoteLine } from "../lines";
import { proposalOf } from "../lines-proposal";
import {
  answered,
  carried,
  fixesMessage,
  fixesSent,
  freshFindings,
  lineRefs,
  paymentFixOf,
  qualificationsOf,
  quoteStamp,
  reopened,
  reviewClear,
  reviewInput,
  reviewOf,
  reviewStep,
  ruleFindings,
  type QuoteReview,
  type ReviewFinding,
} from "../review";

/* TIFF'S CHECK BEFORE MARK READY TO SEND (Isaac, 26 November 2026: "Yes,
   build it" to https://claude.ai/artifact/5FtXp1LSQWQGpN4gcsCwwk), on job
   3608's real findings with a made-up client */

const line = (id: string, over: Partial<QuoteLine> = {}): QuoteLine =>
  ({
    id,
    optionIndex: 0,
    system: "VRF",
    group: "Units",
    position: 0,
    name: "PUMY-SP140VKMD2-A outdoor",
    code: "PUMY-SP140VKMD2-A",
    supplierKey: null,
    kind: "unit",
    qty: 1,
    unit: "",
    costCents: 324948,
    sellCents: 406295,
    source: "said",
    why: "",
    duct: false,
    visit: null,
    version: 1,
    updatedAt: "2026-11-26T10:00:00Z",
    updatedBy: "u",
    ...over,
  }) as QuoteLine;

const finding = (over: Partial<ReviewFinding>): ReviewFinding => ({
  id: "t1",
  kind: "mismatch",
  option: 0,
  topic: "Unit cooling figures",
  words: "The unit table says 14 kW; Mitsubishi's data says 15.5 kW.",
  put: "14, 8, 2.5 and 2 kW",
  tab: "proposal",
  block: "units-0",
  lineIds: [],
  answers: [{ label: "Use the maker's figures", fix: "Put the maker's cooling figures in the unit table." }],
  state: "open",
  picked: null,
  reason: "",
  ...over,
});

const review = (findings: ReviewFinding[], stamp = "s1"): QuoteReview => ({ at: "2026-11-26T10:30:00Z", by: "u", stamp, findings, usd: 0.12 });

describe("the quote's fingerprint", () => {
  it("is the same for the same quote, and changes with a price, a quantity or a word", () => {
    const ls = [line("a"), line("b", { kind: "labour", name: "Rough-in", qty: 48, unit: "h" })];
    const p = proposalOf({ title: "Air conditioning", intro: "A budget estimate." });
    const s = quoteStamp(ls, p);
    expect(quoteStamp([...ls].reverse(), p)).toBe(s);
    expect(quoteStamp([line("a", { sellCents: 1 }), ls[1]!], p)).not.toBe(s);
    expect(quoteStamp([ls[0]!, line("b", { kind: "labour", name: "Rough-in", qty: 46, unit: "h" })], p)).not.toBe(s);
    expect(quoteStamp(ls, proposalOf({ title: "Air conditioning", intro: "A firm price." }))).not.toBe(s);
    /* who changed it, and when, isn't the quote */
    expect(quoteStamp([line("a", { updatedAt: "2026-11-27T00:00:00Z", version: 9 }), ls[1]!], p)).toBe(s);
  });
});

describe("where the check leaves the quote", () => {
  it("asks for a check when there's none, or the quote changed since", () => {
    expect(reviewStep(null, "s1")).toEqual({ step: "check", again: false });
    expect(reviewStep(review([]), "s2")).toEqual({ step: "check", again: true });
  });
  it("is clear with nothing found, and walks the open ones in turn", () => {
    expect(reviewStep(review([]), "s1")).toEqual({ step: "clear", kept: 0 });
    const r = review([finding({ id: "a" }), finding({ id: "b", kind: "look" })]);
    expect(reviewStep(r, "s1")).toMatchObject({ step: "walk", n: 1, of: 2, at: { id: "a" } });
    const one = answered(r, "a", 0, "") as QuoteReview;
    expect(reviewStep(one, "s1")).toMatchObject({ step: "walk", n: 2, at: { id: "b" } });
    const both = answered(one, "b", "keep", "") as QuoteReview;
    expect(reviewStep(both, "s1")).toEqual({ step: "fix", fixes: 1 });
    expect(reviewClear(both, "s1")).toBe(false);
    /* the fixes gone to Tiff: the quote changes under them, and it's checked again */
    expect(reviewStep(fixesSent(both), "s1")).toEqual({ step: "clear", kept: 1 });
  });
  /* advice, not a gate (27 November 2026): either kind keeps with one press */
  it("keeps either kind as written without a reason", () => {
    const r = review([finding({ id: "a" }), finding({ id: "b", kind: "look" })]);
    expect(answered(r, "a", "keep", "  ")).not.toHaveProperty("error");
    expect(answered(r, "b", "keep", "")).not.toHaveProperty("error");
    expect(answered(r, "a", 3, "")).toEqual({ error: "That isn't one of the fixes." });
    expect(answered(r, "zz", 0, "")).toEqual({ error: "That finding isn't on the check." });
    const kept = answered(r, "a", "keep", "Budget estimate") as QuoteReview;
    expect(reopened(kept, "a").findings[0]).toMatchObject({ state: "open", reason: "" });
  });
});

describe("the fixes and the qualifications", () => {
  it("asks Tiff for every fix in one message, and does a payment fix itself", () => {
    const r = review([
      finding({ id: "a", option: 1, state: "fix", picked: 0 }),
      finding({ id: "p", option: null, topic: "Payment terms", answers: [{ label: "Use Home, construction", fix: "op:payment:domestic_construction" }], state: "fix", picked: 0 }),
      finding({ id: "k", state: "kept", reason: "Budget only" }),
    ]);
    expect(fixesMessage(r)).toBe("From the check before it's marked ready to send, fix these:\n1) Option 2: Put the maker's cooling figures in the unit table.");
    expect(r.findings.map(paymentFixOf)).toEqual([null, "domestic_construction", null]);
    expect(fixesMessage(review([finding({ state: "kept", reason: "x" })]))).toBe("");
  });
  /* 3598's paper read "Fan quantity: right." (27 November 2026): a reason
     to keep one is for Tiff, never the customer */
  it("puts nothing kept on the paper, and carries what's kept to the next check", () => {
    const r = review([finding({ id: "k", topic: "Copper tees for CMY joints", kind: "look", state: "kept", reason: "Budget estimate; CMY joints on the firm price." }), finding({ id: "x", state: "kept", reason: "" })]);
    expect(qualificationsOf(r)).toEqual([]);
    const next = carried(r, [finding({ id: "n1", topic: "copper tees for cmy joints" }), finding({ id: "n2", topic: "Labour hours" })]);
    expect(next.map((f) => f.id)).toEqual(["k", "x", "n2"]);
  });
  /* the topics are a few fixed words now (29 November 2026): one kept is the
     same finding at the same spot, not every finding under its topic */
  it("keeps a kept one back by what it says and where, not its topic alone", () => {
    const kept = finding({ id: "k", topic: "Promised, not priced", block: "work-0", put: "Condensate pump", state: "kept" });
    const next = carried(review([kept]), [
      finding({ id: "n1", topic: "Promised, not priced", block: "work-0", put: "Condensate pump" }),
      finding({ id: "n2", topic: "Promised, not priced", block: "work-0", put: "Removal of the old system" }),
    ]);
    expect(next.map((f) => f.id)).toEqual(["k", "n2"]);
  });
  /* 3610 (Isaac, 27 November 2026: "I've done 3 rounds now"): what was fixed
     stays with the quote, asking nothing, and the next check is told */
  it("carries what was fixed to the next check without asking it again", () => {
    const r = review([finding({ id: "s", topic: "Trunking words", words: "Colorbond on the paper, metal on the lines.", state: "sent", picked: 0 }), finding({ id: "o", topic: "Hours", state: "open" })]);
    const next = carried(r, [finding({ id: "n", topic: "Drain length" })]);
    expect(next.map((f) => [f.id, f.state])).toEqual([["s", "sent"], ["n", "open"]]);
    expect(reviewStep({ ...r, findings: next }, r.stamp)).toEqual(expect.objectContaining({ step: "walk", n: 1, of: 1 }));
  });
  it("reads a kept check back as it was, and nothing where there's none", () => {
    const r = review([finding({ id: "a", state: "fix", picked: 0 })]);
    expect(reviewOf(JSON.parse(JSON.stringify(r)))).toEqual(r);
    expect(reviewOf(null)).toBeNull();
    expect(reviewOf({ findings: [] })).toBeNull();
  });
});


/* the slips (29 November 2026, quality control): each on the quote to see */
describe("the counted slips", () => {
  const labour = (id: string, name: string) => line(id, { kind: "labour", group: "Labour", name, unit: "h", qty: 16, visit: { stage: "install", people: 2, days: 1, tasks: [] } as unknown as QuoteLine["visit"] });
  /* the payment switch picks them by the kind of job (Isaac, 29 November 2026, "Yes, build it") */
  it("says nothing of payment terms", () => {
    const ls = [line("u"), labour("r", "Rough-in"), labour("i", "Install"), labour("f", "Fit-off")];
    expect(ruleFindings({ lines: ls, fits: [] })).toEqual([]);
  });
  it("is a part that doesn't fit, on its line", () => {
    const [f] = ruleFindings({ lines: [line("c", { name: "PAIRED COIL 1/4+1/2", kind: "material", unit: "m", qty: 21 })], fits: [{ key: "c", state: "misfit", why: "The outdoor connects 3/8 + 5/8" }] });
    expect(f).toMatchObject({ tab: "breakdown", lineIds: ["c"], put: "21 m", kind: "slip" });
  });
  it("is a line with no price, and a quantity of 0", () => {
    const fs = ruleFindings({
      lines: [line("n", { code: "PAR-ZM01A-A", name: "Main controller", kind: "material", costCents: 0, sellCents: null }), line("z", { qty: 0 }), line("s", { costCents: 0, sellCents: 30000, name: "Removal" })],
      fits: [],
    });
    expect(fs.map((f) => [f.topic, f.lineIds, f.kind])).toEqual([
      ["No price", ["n"], "slip"],
      ["Quantity 0", ["z"], "slip"],
    ]);
    expect(fs[0]!.words).toBe("Main controller PAR-ZM01A-A has no price.");
  });
  it("is the same thing twice in one group of one option, not four units for four rooms", () => {
    const removal = { kind: "material" as const, group: "Allowances", name: "Decommissioning and removal of old system", code: null, sellCents: 55000, costCents: 0 };
    const fs = ruleFindings({
      lines: [
        line("r1", removal),
        line("r2", removal),
        line("r3", { ...removal, optionIndex: 1 }),
        line("b1", { name: "Indoor unit, Bed 1", code: "PEFY-P20VMX-E1" }),
        line("b2", { name: "Indoor unit, Bed 2", code: "PEFY-P20VMX-E1" }),
      ],
      fits: [],
    });
    expect(fs).toHaveLength(1);
    expect(fs[0]).toMatchObject({ topic: "Priced twice", lineIds: ["r1", "r2"], option: 0, kind: "slip" });
    expect(fs[0]!.words).toBe("Decommissioning and removal of old system is on option 1's Allowances twice.");
  });
});

describe("what Tiff reads", () => {
  it("names each line short, and knows the name back, or a line's own id", () => {
    const ls = [line("aaaa-1"), line("bbbb-2", { optionIndex: 1 })];
    const { refOf, idOf } = lineRefs(ls);
    expect(ls.map(refOf)).toEqual(["L1", "L2"]);
    expect([idOf("L2"), idOf(" l1 "), idOf("aaaa-1"), idOf("L9"), idOf("made-up")]).toEqual(["bbbb-2", "aaaa-1", "aaaa-1", undefined, undefined]);
    const words = reviewInput(ls, null, ["One", "Two"], () => 15.5);
    expect(words).toContain("- [L1] Units | unit | PUMY-SP140VKMD2-A outdoor (PUMY-SP140VKMD2-A) | 1  | sells $4062.95 each | maker's cooling 15.5 kW");
    expect(words).toContain("## Option 2 (index 1): Two\n- [L2]");
    expect(words).not.toContain("aaaa-1");
  });
  it("puts the rules first, then her findings under the check's tag", () => {
    const rule = finding({ id: "rule-qty-z", kind: "slip" });
    const fresh = freshFindings([rule], [finding({ id: "p1", block: "work-0" }), finding({ id: "u2", block: "" })], "abc");
    expect(fresh.map((f) => f.id)).toEqual(["rule-qty-z", "abc-p1", "abc-u2"]);
  });
  it("reads a slip back as a slip", () => {
    const r = review([finding({ id: "s", kind: "slip" })]);
    expect(reviewOf(JSON.parse(JSON.stringify(r)))!.findings[0]!.kind).toBe("slip");
  });
});
