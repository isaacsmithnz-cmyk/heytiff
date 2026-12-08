/**
 * @jest-environment node
 */
import { doingOf, openQuestions, phoneQuoteOf, phoneStageOf, phoneTurns, scopeOf, sendDetailsOf, wordOf, type LinesView, type Thread } from "../phone-quote";
import type { QuoteLine } from "@/lib/quotes/lines";
import { proposalOf } from "@/lib/quotes/lines-proposal";
import type { QuotePrice } from "@/lib/quotes/quote-price-server";

/* The phone's quote says what the web's figures say, with no buy price on it. */

const line = (over: Partial<QuoteLine>): QuoteLine =>
  ({ id: "l1", version: 1, updatedAt: "2026-11-01", updatedBy: "u", optionIndex: 0, system: "", group: "Units", position: 0, name: "Outdoor", code: "MUZ", supplierKey: null, kind: "unit", qty: 1, unit: "", costCents: 80000, sellCents: null, source: "said", why: "", duct: false, ...over }) as QuoteLine;

const view = (over: Partial<LinesView> = {}): LinesView => ({ money: true, lines: [line({})], accepted: [], optionNames: ["Unit 2"], sent: null, proposal: null, approved: false, ...over });

const build = { groups: [{ name: "Units", buyCents: 80000, sellCents: 100000, lines: [{ key: "l1", kind: "unit", name: "Outdoor", sellCents: 100000, buyCents: 80000 }] }], contingency: null, loading: null, labour: { personDays: 1, hours: 8, sellCents: 112000, visits: [] }, buyCents: 80000, exGstCents: 212000, gstCents: 21200, incGstCents: 233200 };
const price = { ok: true, chargeOutCents: 14000, options: [{ name: "Unit 2", build, unpriced: [], rows: 1, labourFrom: "you", profit: { profitCents: 60000, pct: 28.3 } }] } as unknown as QuotePrice;

const ev = (id: number, kind: string, body: Record<string, unknown>, author = "tiff"): Thread => ({ id, turnId: "t", kind, author, body, at: "2026-11-02T04:00:00Z" });

test("the figures are the web's, and a buy price never crosses", () => {
  /* a day's labour line: the card's hours are the lines' (bug 174) */
  const q = phoneQuoteOf(view({ lines: [line({}), line({ id: "l9", kind: "labour", group: "Labour", name: "Install: 1 person, 1 day", qty: 8, unit: "h" })] }), price, [], 0, false, {});
  expect(q.options[0]).toMatchObject({ title: "Unit 2", exCents: 212000, unitsCents: 100000, materialsCents: 0, labourCents: 112000, hours: 8 });
  expect(q.options[0]!.groups[0]).toMatchObject({ name: "Units", cents: 100000, lines: [{ name: "Outdoor", cents: 100000 }] });
  expect(JSON.stringify(q)).not.toContain("buyCents");
  expect(JSON.stringify(q)).not.toContain("costCents");
  expect(q.ready).toBe(true);
});

test("a unit line carries its specs off its maker's pack, and no other line does (bug 103)", () => {
  const card = { role: "outdoor" as const, model: "MUZ", kind: "Outdoor", rows: [{ label: "Weight", value: "32 kg" }] };
  const lines = [line({}), line({ id: "l2", name: "Indoor", code: "NOPE" }), line({ id: "l9", kind: "labour", group: "Labour", name: "Install", qty: 8, unit: "h" })];
  const q = phoneQuoteOf(view({ lines, cards: { l1: card, l2: null } }), price, [], 0, false, {});
  const all = q.options[0]!.groups.flatMap((g) => g.lines);
  expect(all.find((l) => l.id === "l1")!.specs).toEqual(card);
  expect(all.find((l) => l.id === "l2")!.specs).toBeNull();
  expect("specs" in all.find((l) => l.id === "l9")!).toBe(false);
  /* a server without the cards sends none */
  expect("specs" in phoneQuoteOf(view(), price, [], 0, false, {}).options[0]!.groups[0]!.lines[0]!).toBe(false);
});

test("labour's hours are its crew's and the duct contingency's, once each, as the web's card counts them (bug 174)", () => {
  const crew = [line({ id: "l1" }), line({ id: "l2", kind: "labour", name: "Install: 5 people, 1 day", qty: 40, unit: "h", costCents: 11569 }), line({ id: "l3", kind: "labour", name: "Return: 1 person, 1 day", qty: 8, unit: "h", costCents: 11569 })];
  const ducted = { ...price, options: [{ ...(price as unknown as { options: Record<string, unknown>[] }).options[0]!, build: { ...build, contingency: { buyCents: 0, sellCents: 0, hours: 3 }, labour: { personDays: 0, hours: 3, sellCents: 739500, visits: [] } } }] } as unknown as QuotePrice;
  expect(phoneQuoteOf(view({ lines: crew }), ducted, [], 0, false, {}).options[0]!.hours).toBe(51);
});

test("without money access there is no figure, and nothing can be marked ready", () => {
  const q = phoneQuoteOf(view({ money: false }), null, [], 0, false, {});
  expect(q.options[0]).toMatchObject({ exCents: null, profitCents: null });
  expect(q.options[0]!.groups[0]!.lines[0]!.cents).toBeNull();
  expect(q.ready).toBe(false);
});

test("an option with only its number has no title of its own", () => {
  const q = phoneQuoteOf(view({ optionNames: ["Option 1"] }), null, [], 0, false, {});
  expect(q.options[0]!.title).toBe("");
});

test("Mark ready to send waits on her questions, and says so", () => {
  const q = phoneQuoteOf(view(), price, [], 2, false, {});
  expect(q.ready).toBe(false);
  expect(q.why).toBe("2 questions to answer");
  expect(q.state).toEqual({ word: "2 to answer", tone: "look" });
});

test("a line she assumed is one to check", () => {
  const q = phoneQuoteOf(view({ lines: [line({ kind: "material", source: "assumed", why: "run not given" })] }), price, [], 0, false, {});
  expect(q.options[0]!.groups[0]!.lines[0]).toMatchObject({ check: true, second: "run not given" });
  expect(q.scope.check).toEqual(["Outdoor: run not given"]);
});

test("her latest write-up says the scope, over what the lines assumed", () => {
  const up = (toCheck: string) => ev(1, "tool", { name: "write_up", detail: { writeUp: { to_check: [{ what: "Drain", said: toCheck }], priced_on: [{ what: "", said: "2 people, 6 hours each" }] } } });
  const s = scopeOf([up("old"), up("3 m")], [line({ source: "assumed" })], ["Switchboard"]);
  expect(s).toEqual({ check: ["Drain: 3 m"], pricedOn: ["2 people, 6 hours each"], notIncluded: ["Switchboard"] });
});

test("the card says where it's up to, furthest first", () => {
  const q = { working: false, accepted: false, sent: false, approved: false, asked: 0, toPrice: 0, money: true, lines: 3 };
  expect(wordOf(q)).toEqual({ word: "Priced", tone: "info" });
  expect(wordOf({ ...q, approved: true })).toEqual({ word: "Ready to send", tone: "good" });
  expect(wordOf({ ...q, approved: true, sent: true })).toEqual({ word: "Sent", tone: "info" });
  expect(wordOf({ ...q, approved: true, sent: true, accepted: true })).toEqual({ word: "Customer accepted", tone: "good" });
  expect(wordOf({ ...q, working: true })).toEqual({ word: "Tiff's working on it", tone: "info" });
  expect(wordOf({ ...q, lines: 0 })).toBeNull();
});

test("the conversation reads as yours, hers and what was marked, without her working lines", () => {
  const turns = phoneTurns(
    [
      ev(1, "message", { text: "350 ex in this case" }, "me"),
      ev(2, "reply", { text: "Thinking", working: true }),
      ev(3, "tool", { name: "add_lines" }),
      ev(4, "reply", { text: "Removal is **$350** ex." }),
      ev(5, "milestone", { text: "Proposal approved" }, "sam"),
    ],
    { sam: "Sam" },
    "me",
  );
  expect(turns.map((t) => [t.side, t.text])).toEqual([
    ["me", "350 ex in this case"],
    ["tiff", "Removal is $350 ex."],
    ["mark", "Proposal approved by Sam"],
  ]);
});

test("a Stop reads after the last of the work it stopped, as the web shows it (bug 139)", () => {
  const turns = phoneTurns(
    [
      ev(1, "message", { text: "Price the loft" }, "me"),
      ev(2, "milestone", { text: "Stopped", stop: true }, "me"),
      ev(3, "reply", { text: "Priced the head." }),
    ],
    {},
    "me",
  );
  expect(turns.map((t) => [t.side, t.text])).toEqual([
    ["me", "Price the loft"],
    ["tiff", "Priced the head."],
    ["mark", "Stopped by you"],
  ]);
});

test("an open question carries its answers' prices; one the book can't make can't be tapped; an answered one is gone", () => {
  const ask = (id: number) => ev(id, "question", { question: "How long is the run?", why: "It's priced at 3 m", answers: [{ label: "3 m is right", changes: [] }, { label: "5 m", changes: [] }] });
  const q = openQuestions([ask(1), ask(2)], { 1: { deltas: [0, null], answered: null }, 2: { deltas: [], answered: { index: 0 } } });
  expect(q).toEqual([
    {
      id: 1,
      question: "How long is the run?",
      put: "",
      answers: [
        { label: "3 m is right", delta: 0, can: true },
        { label: "5 m", delta: null, can: false },
      ],
    },
  ]);
});

test("an answer tapped while she works is that question's answer at once: it isn't asked again, and sits under it, waiting (bug 173)", () => {
  const ask = ev(1, "question", { question: "Where does the drain go?", answers: [{ label: "Falls to a drain point", changes: [] }, { label: "Condensate pump", changes: [] }] });
  const tapped = ev(2, "message", { text: "Falls to a drain point", tap: { event: 1, index: 0 }, question: "Where does the drain go?", queued: true }, "u");
  expect(openQuestions([ask], undefined).map((q) => q.id)).toEqual([1]);
  expect(openQuestions([ask, tapped], undefined)).toEqual([]);
  const turns = phoneTurns([ask, tapped], {}, "u");
  expect(turns.find((t) => t.id === 2)).toMatchObject({ side: "me", text: "Falls to a drain point", to: { event: 1, question: "Where does the drain go?" } });
});

const pad = (id: number) => ev(id, "question", { question: "Pad or brackets?", put: "Rubber feet", answers: [{ label: "Pad only", changes: [] }, { label: "Brackets", changes: [] }] });
const crew = (id: number) => ev(id, "question", { question: "What crew?", answers: [] });

test("a unit's line says the model she picked, not the words she took it from", () => {
  const q = phoneQuoteOf(view({ lines: [line({ name: "Indoor unit, Study", code: "MSZ-AP35VGKD2-A2", why: '"high wall three point five kilowatt"' })] }), price, [], 0, false, {});
  expect(q.options[0]!.groups[0]!.lines[0]).toMatchObject({ name: "Indoor unit, Study", second: "MSZ-AP35VGKD2-A2", model: true });
});

test("a unit with no model yet says why, and isn't called a model", () => {
  const q = phoneQuoteOf(view({ lines: [line({ code: null, source: "unknown", why: "brand to choose" })] }), price, [], 0, false, {});
  expect(q.options[0]!.groups[0]!.lines[0]).toMatchObject({ second: "brand to choose", model: false });
});

test("a labour line worked out task by task carries its tasks", () => {
  const visit = { stage: "Install", people: 3, tasks: [{ task: "Drain 2 runs to gutter", hours: 1.5, byHand: false, was: null }] };
  const q = phoneQuoteOf(view({ lines: [line({ kind: "labour", code: null, name: "Install: 3 people, 1 day", why: "Worked out task by task", visit } as Partial<QuoteLine>)] }), price, [], 0, false, {});
  expect(q.options[0]!.groups[0]!.lines[0]).toMatchObject({ second: "", tasks: [{ task: "Drain 2 runs to gutter", hours: 1.5 }] });
});

test("an answer tapped is your words, under her question", () => {
  const turns = phoneTurns([pad(1), ev(2, "reply", { text: "Built." }), ev(3, "message", { text: "Pad only", answered: 1, index: 0, question: "Pad or brackets?" }, "me")], {}, "me");
  expect(turns.at(-1)).toMatchObject({ side: "me", text: "Pad only", to: { event: 1, question: "Pad or brackets?", answers: ["Pad only", "Brackets"] } });
});

test("an answer in your own words comes apart from the question sent with it", () => {
  const turns = phoneTurns([crew(1), ev(2, "reply", { text: "Built." }), ev(3, "message", { text: "What crew? Three guys" }, "me")], {}, "me");
  expect(turns.at(-1)).toMatchObject({ side: "me", text: "Three guys", to: { event: 1, question: "What crew?" } });
});

test("her closing list of open questions goes, the chat asks them; a list that isn't them stays", () => {
  const said = (text: string, ...asks: Thread[]) => phoneTurns([...asks, ev(9, "reply", { text })], {}, "me")[0]!.text;
  expect(said("Built.\n\nQuestions still open:\n1. Pad or brackets?\n2. What crew?", pad(1), crew(2))).toBe("Built.");
  expect(said("Built.\n1. Pad or brackets?\n2. What crew?", pad(1))).toContain("1. Pad");
  expect(said("Steps:\n1. Rough in\n2. Install")).toContain("1. Rough in");
});

test("a question she settled from words that came without it follows what she said, once", () => {
  const settle = ev(4, "tool", { name: "settle", detail: { settled: [{ question: 1, answer: "3 guys" }] } });
  const turns = phoneTurns([crew(1), ev(2, "reply", { text: "Built." }), ev(3, "message", { text: "Three guys" }, "me"), settle, ev(5, "reply", { text: "Done." })], {}, "me");
  expect(turns.map((t) => t.text)).toEqual(["Built.", "What crew?", "Three guys", "Done."]);
});

/* Isaac, 6 November 2026, on 3054: "Need to be able to remove line items, swap them out etc on web and mobile" */
test("each line carries what the phone needs to change it, its twins on the other options, and still no cost", () => {
  const plenum = (o: Partial<QuoteLine>) => line({ id: "p1", group: "Ductwork and grilles", name: "Return plenum", code: null, kind: "material", costCents: 0, source: "unknown", ...o });
  const q = phoneQuoteOf(view({ lines: [plenum({}), plenum({ id: "p2", optionIndex: 1, version: 3 })], optionNames: ["", ""] }), null, [], 0, false, {});
  expect(q.options[0]!.groups[0]!.lines[0]).toMatchObject({ id: "p1", version: 1, qty: 1, unknown: true, swap: true, twins: [{ id: "p2", version: 3, option: 1 }] });
  expect(q.options[1]!.groups[0]!.lines[0]!.twins).toEqual([{ id: "p1", version: 1, option: 0 }]);
  expect(JSON.stringify(q)).not.toContain("costCents");
  /* a variation's option is its own change */
  const v = phoneQuoteOf(view({ lines: [plenum({}), plenum({ id: "p2", optionIndex: 1 })], variations: [{ option: 1 }] }), null, [], 0, false, {});
  expect(v.options[0]!.groups[0]!.lines[0]!.twins).toEqual([]);
  /* a tech swaps nothing: the book carries prices */
  expect(phoneQuoteOf(view({ money: false }), null, [], 0, false, {}).options[0]!.groups[0]!.lines[0]!.swap).toBe(false);
});

/* Isaac, 13 November 2026: "Build E, the answering while she works" */
describe("answering while she works", () => {
  const at = "2026-11-12T02:44:00Z";
  const q = (id: number, question: string): Thread => ({ id, turnId: "t1", kind: "question", author: "tiff", body: { question, why: "", answers: [] }, at });
  const thread: Thread[] = [
    q(1, "How many metres of power cable to the new outdoor?"),
    q(2, "How many metres of trunking down to the outdoor unit?"),
    { id: 3, turnId: "t1", kind: "usage", author: "tiff", body: {}, at },
    { id: 4, turnId: null, kind: "message", author: "u1", body: { text: "How many metres of power cable to the new outdoor? 15" }, at },
    { id: 5, turnId: "t2", kind: "tool", author: "tiff", body: { name: "change_line" }, at },
    { id: 6, turnId: null, kind: "message", author: "u1", body: { text: "How many metres of trunking down to the outdoor unit? 1", queued: true }, at },
  ];

  it("marks what waits for her Next, and asks on past what it answers", () => {
    const turns = phoneTurns(thread, {}, "u1");
    expect(turns.find((t) => t.id === 6)).toMatchObject({ text: "1", waiting: true });
    expect(turns.find((t) => t.id === 4)?.waiting).toBeUndefined();
    // one she's on and one waiting for her: neither is asked again
    expect(openQuestions(thread, undefined)).toEqual([]);
    expect(openQuestions(thread.slice(0, 5), undefined).map((x) => x.id)).toEqual([2]);
  });
});

/* streamed (Isaac, 14 November 2026: "Just get it all built") */
describe("what she's at, on the phone", () => {
  const t = (id: number, kind: string, body: Record<string, unknown> = {}): Thread => ({ id, turnId: "t1", kind, author: "tiff", body, at: "2026-11-14T00:00:00.000Z" }) as Thread;
  it("names the tool she's begun and carries her words as she writes them, plain", () => {
    const events = [t(1, "message", { text: "15" }), t(2, "tool", { name: "read_quote" })];
    expect(doingOf(events, null, { tool: "write_up", text: "" })).toMatchObject({ step: "Writing the proposal" });
    expect(doingOf(events, null, { tool: null, text: "The total is **$6,995**" })).toMatchObject({ step: "Reading the job", typing: "The total is $6,995" });
    expect(doingOf(events, null, null).typing).toBeUndefined();
  });
});

/* the payment switch on the phone (29 November 2026): the kind of job and
   the three to press, in the business's own words */
describe("the proposal's kind of job", () => {
  it("says which kind it is and the three, in Templates' words", () => {
    const proposal = proposalOf({ title: "Air conditioning", payment: { preset: "domestic_construction" } });
    const q = phoneQuoteOf(view({ proposal, paymentTerms: { domestic_small: { label: "Small home job" } } }), null, [], 0, false, {});
    expect(q.proposal).toMatchObject({
      payment: "domestic_construction",
      kinds: [
        { key: "domestic_small", label: "Small home job" },
        { key: "domestic_construction", label: "Construction" },
        { key: "commercial", label: "Business" },
      ],
    });
  });
});

/* The quote's stages on the phone, as the web's quote panel decides them (Isaac, 2 December 2026, "Build" to the mock). */
describe("phoneStageOf", () => {
  const base = { owner: true, money: true, status: "Quote", sentForReal: true, accepted: false, variations: false };

  it("offers Manually decline to an owner once it's gone, while ServiceM8 has it as a Quote", () => {
    expect(phoneStageOf(base)).toEqual({ declined: false, declinable: true, reopenable: false });
    expect(phoneStageOf({ ...base, sentForReal: false, accepted: true }).declinable).toBe(true);
  });

  it("not before it's gone, not to someone who isn't an owner, not past Quote, not on a variation", () => {
    expect(phoneStageOf({ ...base, sentForReal: false }).declinable).toBe(false);
    expect(phoneStageOf({ ...base, owner: false }).declinable).toBe(false);
    expect(phoneStageOf({ ...base, status: "Work Order", accepted: true }).declinable).toBe(false);
    expect(phoneStageOf({ ...base, variations: true }).declinable).toBe(false);
  });

  it("declined is Unsuccessful in ServiceM8, with the owner's Undo", () => {
    expect(phoneStageOf({ ...base, status: "Unsuccessful" })).toEqual({ declined: true, declinable: false, reopenable: true });
    expect(phoneStageOf({ ...base, status: "Unsuccessful", owner: false })).toEqual({ declined: true, declinable: false, reopenable: false });
  });
});

describe("sendDetailsOf", () => {
  it("says what one press puts on the job, with no price but the total", () => {
    const d = sendDetailsOf({
      ok: true,
      status: { to: "Work Order" },
      exGstCents: 363000,
      lines: [{ name: "Option 1", quantity: 1, unitPriceCents: 363000, unitCostCents: 285500 } as { name: string; quantity: number }],
      remove: [{ name: "Labour Warranty" }],
      jobDescription: " Replace the attic split ",
      workDone: "Supply and install",
    });
    expect(d).toEqual({ becomes: "Work Order", exGstCents: 363000, lines: [{ name: "Option 1", quantity: 1 }], off: ["Labour Warranty"], jobDescription: "Replace the attic split", workDone: "Supply and install" });
  });
});
