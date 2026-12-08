/**
 * @jest-environment node
 */
jest.mock("@/lib/supabase-server", () => ({ supabaseAdmin: {} }));

import { lineAlreadyOn, linesAfter, placeFor, type QuoteLineLike } from "../quote-add";
import { ACT_TOOLS, runActTool, type TurnState, type UsedFound } from "../tools";
import { cardFrom, cardLines } from "../cards";
import type { QuoteNow } from "../quote-door";
import type { JobBook } from "../find-job";
import type { Viewer } from "@/lib/tiff/registry";

/* FAKE DATA ONLY: a ducted quote with cable, an RCBO and a grille on it */
const L = (o: Partial<QuoteLineLike>): QuoteLineLike => ({ optionIndex: 0, system: "Ducted", group: "Pipe, power and controls", name: "", code: null, supplierKey: null, kind: "material", qty: 1, unit: "", ...o });
const lines: QuoteLineLike[] = [
  L({ name: "Flat TPS 2C+E 2.5mm", code: "TPS25", supplierKey: "sup", qty: 15, unit: "m" }),
  L({ name: "UniLine Single Module RCBO - 32A; 30mA", code: "RCBO32", supplierKey: "sup" }),
  L({ name: "Floor Grille 350 x 150", code: "FG350", supplierKey: "sup", group: "Ductwork and grilles", qty: 7 }),
  L({ name: "Zone controller", code: "ZC", supplierKey: "sup", choice: "zone-1" }),
  L({ name: "Install: 2 people, 1 day", kind: "labour", group: "Labour", system: "", qty: 16, unit: "h" }),
];

describe("where each thing goes on a quote", () => {
  it("raises the line for the same book item, sold the same way", () => {
    expect(lineAlreadyOn({ what: "cable", code: "TPS25", supplierKey: "sup", unit: "m" }, lines, 0)?.qty).toBe(15);
    expect(lineAlreadyOn({ what: "cable", code: "TPS25", supplierKey: "sup", unit: "" }, lines, 0)).toBeNull();
    expect(lineAlreadyOn({ what: "cable", code: "TPS25", supplierKey: "sup", unit: "m" }, lines, 1)).toBeNull();
  });
  it("never raises a line inside a choice", () => {
    expect(lineAlreadyOn({ what: "Zone controller", code: "ZC", supplierKey: "sup", unit: "" }, lines, 0)).toBeNull();
  });
  it("goes beside what's most like it, else in the option's usual group for parts", () => {
    expect(placeFor({ what: "UniLine RCBO 20A", code: "RCBO20", supplierKey: "sup", unit: "" }, lines, 0).group).toBe("Pipe, power and controls");
    expect(placeFor({ what: "Ceiling grille 300", code: "CG300", supplierKey: "sup", unit: "" }, lines, 0).group).toBe("Ductwork and grilles");
    expect(placeFor({ what: "Something else", unit: "" }, lines, 0)).toEqual({ group: "Pipe, power and controls", system: "Ducted" });
  });
  it("adds to each option given, raising what's there", () => {
    const after = linesAfter(lines, [{ what: "Flat TPS 2C+E 2.5mm", code: "TPS25", supplierKey: "sup", unit: "m", qty: 15, costCents: 120 }], [0], (f) => f);
    expect(after.filter((l) => l.code === "TPS25").map((l) => l.qty)).toEqual([30]);
    expect(lines[0]!.qty).toBe(15);
  });
});

describe("the add-to-quote card", () => {
  const book: JobBook = {
    companies: [{ uuid: "co", name: "Rivers Bakery", parentUuid: null, address: "5A Lorem St, Sampleton NSW 2095" }],
    jobs: [{ uuid: "0000aaaa-0000-4000-8000-000000000001", number: "1001", address: "5A Lorem St, Sampleton NSW 2095", status: "Quote", companyUuid: "co", date: "2026-12-01" }],
  };
  const found: UsedFound[] = [
    { said: "15 m of power cable", name: "Flat TPS 2C+E 2.5mm", qty: 15, unit: "m", supplierKey: "sup", code: "TPS25", choices: null },
    {
      said: "a 20 amp breaker",
      name: "20 amp breaker",
      qty: 1,
      unit: null,
      supplierKey: null,
      code: null,
      choices: [
        { supplierKey: "sup", code: "RCBO20", name: "UniLine Single Module RCBO - 20A; 30mA", hint: "" },
        { supplierKey: "sup", code: "MCB20", name: "MCB 1 Pole 20A 6kA", hint: "" },
      ],
    },
  ];
  const quote = (o: Partial<QuoteNow> = {}): QuoteNow => ({
    lines: lines as QuoteNow["lines"],
    options: [{ index: 0, name: "Ducted", incGstCents: 1482000 }],
    sentAt: null,
    accepted: false,
    ...o,
  });
  const state = (q: QuoteNow): TurnState => ({
    viewer: { today: "2026-12-08", staffId: "me" } as Viewer,
    nowTime: "10:00",
    book: async () => book,
    team: async () => [],
    customers: async () => [],
    usedFind: async () => found,
    quote: { now: async () => q, after: async () => [1500600] },
    screenJob: null,
    cards: [],
    cardBase: 0,
    pick: null,
    seen: new Map([["1001", { uuid: "0000aaaa-0000-4000-8000-000000000001", number: "1001", client: "Rivers Bakery", address: "5A Lorem St, Sampleton NSW 2095" }]]),
  });
  const tool = ACT_TOOLS.find((t) => t.name === "propose_add_to_quote")!;

  it("finds each thing in the book, says what's on already, and prices it", async () => {
    const st = state(quote());
    const r = await runActTool(st, tool, { job: "1001", words: "15 m of power cable and a 20 amp breaker" });
    expect(r.ok).toBe(true);
    const c = st.cards[0]!;
    expect(c.kind).toBe("quote_add");
    expect(c.quote).toEqual({ options: [0], names: ["Option 1, Ducted"], prices: [{ before: 1482000, after: 1500600 }], sentAt: null });
    expect(c.items?.[0]).toMatchObject({ what: "Flat TPS 2C+E 2.5mm", qty: 15, unit: "m", already: 15, group: "Pipe, power and controls" });
    expect(c.items?.[1]?.choices).toHaveLength(2);
    expect(cardLines(c)[0]).toBe("Add to the quote on Option 1, Ducted");
  });
  it("puts up the options to pick from when there are several and none was said", async () => {
    const st = state(quote({ options: [{ index: 0, name: "Ducted", incGstCents: 1482000 }, { index: 1, name: "Split systems", incGstCents: 940000 }] }));
    await runActTool(st, tool, { job: "1001", words: "a 20 amp breaker" });
    expect(st.cards).toHaveLength(0);
    expect(st.pick?.options.map((o) => o.label)).toEqual(["Option 1, Ducted ($14,820)", "Option 2, Split systems ($9,400)", "Both options"]);
  });
  it("goes on both when both are said", async () => {
    const st = state(quote({ options: [{ index: 0, name: "Ducted", incGstCents: 1 }, { index: 1, name: "Split systems", incGstCents: 2 }] }));
    await runActTool(st, tool, { job: "1001", words: "a 20 amp breaker", option: "both" });
    expect(st.cards[0]?.quote?.options).toEqual([0, 1]);
  });
  it("says when the quote has gone to the customer, and refuses one that's been accepted", async () => {
    const st = state(quote({ sentAt: "2026-12-03T01:00:00Z" }));
    await runActTool(st, tool, { job: "1001", words: "a 20 amp breaker" });
    expect(st.cards[0]?.notes.join(" ")).toMatch(/went to the customer on 3 Dec.*send it again/);
    const r = await runActTool(state(quote({ accepted: true })), tool, { job: "1001", words: "a 20 amp breaker" });
    expect([r.ok, String(r.value)]).toEqual([false, expect.stringMatching(/variation/)]);
  });
  it("keeps its options, prices and items through the phone and back", () => {
    const st = state(quote());
    return runActTool(st, tool, { job: "1001", words: "15 m of power cable" }).then(() => {
      const back = cardFrom(JSON.parse(JSON.stringify(st.cards[0])))!;
      expect(back.quote).toEqual(st.cards[0]!.quote);
      expect(back.items?.[0]).toMatchObject({ already: 15, group: "Pipe, power and controls" });
      expect(cardFrom({ ...st.cards[0], quote: { options: [99, "x"] } })?.quote).toBeUndefined();
    });
  });
});
