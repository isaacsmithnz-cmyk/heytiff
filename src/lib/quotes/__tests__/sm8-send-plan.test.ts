import { priceBuildUp, roundedUp } from "../buildup";
import { normaliseDraft } from "../proposal";
import { allowedQuoteFields, quoteRows } from "@/lib/integrations/sm8-quote-plan";
import type { SendPlan } from "../sm8-send-plan";
import { asPerQuoteItem, NOT_APPROVED, optionLines, planKey, sendContent, quoteDescription, quoteSummary,
  sendAsQuotePlan, sendPlan, usualTaxRate, type ProposalWords } from "../sm8-send-plan";

/* Isaac, 2026-10-05: "if a quote is accepted, then it can turn that into the
   work order for service mate… copy the scope and line items" */

const settings = { unitMarkupPct: 25, materialMarkupPct: 40, chargeOutCents: 14000, dayHours: 8, contingency: null };
const build = priceBuildUp(
  [
    { key: "o", group: "Units", name: "MXZ-4F71VGD", code: "MXZ-4F71VGD", supplierKey: "aad", qty: 1, unitBuyCents: 200000, kind: "unit" },
    { key: "c", group: "Install kit", name: "Pair coil 1/4 + 3/8", code: "PC1438", supplierKey: "aad", qty: 8, unitBuyCents: 762, kind: "material" },
  ],
  [{ stage: "Install", people: 3, days: 1 }],
  settings
);
const draft = normaliseDraft({
  intro: "Hi",
  options: [
    { name: "3-head multi", lines: ["MXZ-4F71 outdoor on wall brackets", "Three high walls"], units: [] },
    { name: "Three splits", lines: ["Three AP25 pairs"], units: [] },
  ],
  accepted: [0],
})!;
const base = { draft, showLines: false, job: { status: "Quote", invoiced: false }, existing: [{ uuid: "m-1", name: "As Per Quote" }], taxRateUuid: "gst" };

it("sends one line at the option's total when the customer sees totals only, and makes the job a work order", () => {
  const p = sendPlan({ ...base, accepted: [{ index: 0, build, left: 0 }] });
  if (!p.ok) throw new Error(p.why);
  expect(p.status).toEqual({ from: "Quote", to: "Work Order" });
  expect(p.workDone).toBe("Option 1: 3-head multi\n- MXZ-4F71 outdoor on wall brackets\n- Three high walls");
  expect(p.lines).toEqual([{ name: "Option 1: 3-head multi, as per quote", quantity: 1, unitPriceCents: build.exGstCents, unitCostCents: build.buyCents }]);
  expect(p.remove).toEqual([{ uuid: "m-1", name: "As Per Quote" }]);
  expect(p.exGstCents).toBe(build.exGstCents);
});

/* Isaac, 11 November 2026, on 2845: sent again over a Work Order, the quote
   would have taken "Partial invoice #2845A" (−$14,700) off the job */
it("never takes off a claim already billed: the quote's own lines come off, the partial invoice stays", () => {
  const existing = [
    { uuid: "m-ac", name: "AC Works" },
    { uuid: "m-vent", name: "Ventilation Works" },
    { uuid: "m-claim", name: "Partial invoice #2845A" },
    { uuid: "m-dep", name: "Deposit" },
    { uuid: "m-var", name: "Variation 1: extra exhaust fan" },
  ];
  const p = sendPlan({ ...base, job: { status: "Work Order", invoiced: false }, existing, accepted: [{ index: 0, build, left: 0 }] });
  if (!p.ok) throw new Error(p.why);
  expect(p.status).toBeNull();
  expect(p.remove.map((r) => r.uuid)).toEqual(["m-ac", "m-vent", "m-var"]);
  const q = sendAsQuotePlan({ draft, job: { status: "Quote", invoiced: false }, existing, taxRateUuid: "gst", approved: true, options: [{ index: 0, build, left: 0 }] });
  if (!q.ok) throw new Error(q.why);
  expect(q.remove.map((r) => r.uuid)).toEqual(["m-ac", "m-vent", "m-var"]);
});

it("sends every line, labour by the person-day, when the customer sees line items — adding up to the same total", () => {
  const lines = optionLines(draft, 0, build, true);
  expect(lines.map((l) => [l.name, l.quantity])).toEqual([
    ["MXZ-4F71VGD", 1],
    ["Pair coil 1/4 + 3/8", 8],
    ["Labour", 3],
  ]);
  /* a person-day is the rate times the business's own day: $140 × 8 */
  expect(lines.at(-1)!.unitPriceCents).toBe(112000);
  const sum = lines.reduce((s, l) => s + l.quantity * l.unitPriceCents, 0);
  expect(Math.round(sum)).toBe(build.exGstCents);
});

it("gives a total's round up its own line, so the lines still add up to the total", () => {
  const up = roundedUp({ ...build, exGstCents: build.exGstCents + 1 });
  const lines = optionLines(draft, 0, up, true);
  expect(lines.at(-1)).toEqual({ name: "Rounding", quantity: 1, unitPriceCents: up.roundUpCents, unitCostCents: 0 });
  expect(optionLines(draft, 0, roundedUp({ ...build, exGstCents: 500 }), true).some((l) => l.name === "Rounding")).toBe(false);
});

it("folds a loading into the labour, never a line of its own, and still adds up to the total", () => {
  const loaded = priceBuildUp(
    [{ key: "o", group: "Units", name: "MXZ-4F71VGD", code: "MXZ-4F71VGD", supplierKey: "aad", qty: 1, unitBuyCents: 200000, kind: "unit" }],
    [{ stage: "Install", people: 3, days: 1 }],
    settings,
    { pct: 12, reason: "Parapet access" }
  );
  const lines = optionLines(draft, 0, loaded, true);
  expect(lines.map((l) => l.name)).toEqual(["MXZ-4F71VGD", "Labour"]);
  expect(Math.round(lines.reduce((s, l) => s + l.quantity * l.unitPriceCents, 0))).toBe(loaded.exGstCents);
});

it("refuses what ServiceM8 mustn't get: nothing accepted, a part-priced option, an invoiced job, a job past work order", () => {
  expect(sendPlan({ ...base, accepted: [] })).toEqual({ ok: false, why: "No option is marked accepted." });
  expect(sendPlan({ ...base, accepted: [{ index: 0, build, left: 2 }] })).toEqual({ ok: false, why: "The accepted option has 2 still to price: ServiceM8 must get the whole quote." });
  expect(sendPlan({ ...base, accepted: [{ index: 0, build, left: 0 }], job: { status: "Work Order", invoiced: true } }).ok).toBe(false);
  expect(sendPlan({ ...base, accepted: [{ index: 0, build, left: 0 }], job: { status: "Completed", invoiced: false } }).ok).toBe(false);
  expect(sendPlan({ ...base, accepted: [{ index: 0, build, left: 0 }], taxRateUuid: null }).ok).toBe(false);
  /* a work order not yet invoiced can be sent again (a variation before invoicing) */
  const again = sendPlan({ ...base, accepted: [{ index: 0, build, left: 0 }], job: { status: "Work Order", invoiced: false } });
  expect(again.ok && again.status).toBeNull();
});

it("puts amounts ServiceM8's way, takes the business's usual tax rate, and checks the total back", () => {
  expect(usualTaxRate(["gst", "gst", "free", null])).toBe("gst");
  expect(usualTaxRate([])).toBeNull();
});

/* Isaac, 2026-10-05: "if it adds wifi, does it specify in the quote?" */
it("says what a unit's order code gives it on the customer's line", () => {
  const withWifi = priceBuildUp(
    [{ key: "i", group: "Units", name: "MSZ-AP25VGD2", code: "MSZ-AP25VGKD2-A2", supplierKey: "aad", qty: 1, unitBuyCents: 40000, kind: "unit", features: ["Wi-Fi built in", "Demand response (DRED) ready"] }],
    [{ stage: "Install", people: 1, days: 1 }],
    settings
  );
  expect(optionLines(draft, 0, withWifi, true)[0]!.name).toBe("MSZ-AP25VGD2, Wi-Fi built in, Demand response (DRED) ready");
});

/* Isaac, 2026-10-15: a unit line is named by what it is, "indoor unit
   study, then model"; ServiceM8's line is all there is of it there */
it("gives a unit named by what it is its model on ServiceM8's line", () => {
  const named = priceBuildUp(
    [
      { key: "o", group: "Units", name: "Outdoor unit", code: "MXZ-3F68VF", supplierKey: "aad", qty: 1, unitBuyCents: 300000, kind: "unit" },
      { key: "i", group: "Units", name: "Indoor unit, Study", code: "MSZ-AP25VGKD2-A2", supplierKey: "aad", qty: 1, unitBuyCents: 40000, kind: "unit", features: ["Wi-Fi built in"] },
    ],
    [{ stage: "Install", people: 1, days: 1 }],
    settings
  );
  expect(optionLines(draft, 0, named, true).slice(0, 2).map((l) => l.name)).toEqual(["Outdoor unit: MXZ-3F68VF", "Indoor unit, Study: MSZ-AP25VGKD2-A2, Wi-Fi built in"]);
});

/* a send goes only as it was shown */
describe("planKey", () => {
  it("is the same for the same plan, and changes with any line", () => {
    const plan = { ok: false as const, why: "There's no quote on this job." };
    expect(planKey(plan)).toBe(planKey({ ...plan }));
    expect(planKey(plan)).not.toBe(planKey({ ok: false, why: "There's no quote on this job!" }));
  });
});

/* "resend to sm8 if quote edited at all" (Isaac, 1 December 2026) */
describe("sendContent", () => {
  const sent: SendPlan = {
    ok: true,
    status: { from: "Quote", to: "Work Order" },
    workDone: "Option 1: Ducted",
    lines: [{ name: "As Per Quote", quantity: 1, unitPriceCents: 1_500_000, unitCostCents: 900_000 }],
    remove: [{ uuid: "m-1", name: "As Per Quote" }],
    taxRateUuid: "gst",
    exGstCents: 1_500_000,
  };
  it("stays the same once it's gone, though the job is now a Work Order with the lines it sent", () => {
    expect(sendContent({ ...sent, status: null, remove: [{ uuid: "m-2", name: "As Per Quote" }] })).toBe(sendContent(sent));
  });
  it("changes with the quote's words, lines or total, and is nothing for a plan that can't go", () => {
    expect(sendContent({ ...sent, workDone: "Option 1: Ducted, 14 kW" })).not.toBe(sendContent(sent));
    expect(sendContent({ ...sent, exGstCents: 1_600_000 })).not.toBe(sendContent(sent));
    expect(sendContent({ ok: false, why: "No option is marked accepted." })).toBe("");
  });
});

/* Slice 7.3 (Isaac's go 2026-10-11, trial first): the approved quote to
   ServiceM8 as a quote, before it's accepted */
describe("sent as a quote", () => {
  const quote = { draft, job: { status: "Quote", invoiced: false }, existing: [{ uuid: "m-1", name: "Old line" }], taxRateUuid: "gst" };

  it("puts the scope in the quote's description, its heading in the job's, and one As Per Quote line at its price, the job left a Quote", () => {
    const p = sendAsQuotePlan({ ...quote, approved: true, options: [{ index: 0, build, left: 0 }] });
    if (!p.ok) throw new Error(p.why);
    expect(p.status).toBeNull();
    expect(p.workDone).toBe("Option 1: 3-head multi\n- MXZ-4F71 outdoor on wall brackets\n- Three high walls");
    expect(p.jobDescription).toBe("Option 1: 3-head multi");
    expect(p.lines).toEqual([{ name: "As Per Quote", quantity: 1, unitPriceCents: build.exGstCents, unitCostCents: build.buyCents }]);
    expect(p.remove).toEqual([{ uuid: "m-1", name: "Old line" }]);
  });

  /* Isaac, 11 November 2026, on 2845: "I need to change it back to a quote again ... for it to be received in service mate" */
  it("sends a Work Order's revised quote back to a Quote, its claim kept", () => {
    const p = sendAsQuotePlan({
      ...quote,
      approved: true,
      job: { status: "Work Order", invoiced: false },
      existing: [{ uuid: "m-1", name: "Old line" }, { uuid: "c-1", name: "Partial invoice #2845A" }],
      options: [{ index: 0, build, left: 0 }],
    });
    if (!p.ok) throw new Error(p.why);
    expect(p.status).toEqual({ from: "Work Order", to: "Quote" });
    expect(p.remove).toEqual([{ uuid: "m-1", name: "Old line" }]);
    const [job] = quoteRows("job-1", p);
    expect(job).toMatchObject({ fields: { status: "Quote", job_description: p.jobDescription }, label: "Quote: back to a Quote, its description and the job's summary" });
    expect(allowedQuoteFields("job", { status: "Quote" })).toEqual({ status: "Quote" });
    expect(allowedQuoteFields("job", { status: "Completed" })).toEqual({});
  });

  it("gives each option its line where there are several", () => {
    const p = sendAsQuotePlan({ ...quote, approved: true, options: [{ index: 0, build, left: 0 }, { index: 1, build, left: 0 }] });
    if (!p.ok) throw new Error(p.why);
    expect(p.lines.map((l) => l.name)).toEqual(["Option 1: 3-head multi, as per quote", "Option 2: Three splits, as per quote"]);
  });

  it("queues the quote's description, the job's and its lines, never its status", () => {
    const p = sendAsQuotePlan({ ...quote, approved: true, options: [{ index: 0, build, left: 0 }] });
    if (!p.ok) throw new Error(p.why);
    const [job, off, add] = quoteRows("job-1", p);
    expect(job).toMatchObject({
      object: "job",
      op: "update",
      fields: { work_done_description: p.workDone, job_description: p.jobDescription },
      label: "Quote: its description and the job's summary",
    });
    expect(job!.fields).not.toHaveProperty("status");
    expect(off).toMatchObject({ op: "delete", label: "Quote: line Old line taken off" });
    expect(add).toMatchObject({ op: "create", fields: { name: "As Per Quote", quantity: "1" }, label: "Quote: line As Per Quote added" });
    expect(allowedQuoteFields("job", { job_description: "x", status: "Unsuccessful" })).toEqual({ job_description: "x" });
  });

  /* 3446 (2026-10-21): the approved proposal never reached ServiceM8, only the option's name */
  const proposal: ProposalWords = {
    title: "Air conditioning: master bedroom, kitchen and bedroom",
    intro: "We'll supply and install three Mitsubishi Electric AP series high wall units.",
    options: [
      {
        summary: "A 2.5 kW split for the master, and a multi for the kitchen and bedroom.",
        areas: [
          { name: "Master", items: ["2.5 kW indoor and outdoor unit", "Pipe, cable, drain and wall bracket"] },
          { name: "Commissioning", items: ["Pressure test, vacuum, commissioning and handover"] },
        ],
        included: ["Supply and installation of all units listed"],
      },
      { summary: "Three splits.", areas: [], included: [] },
    ],
    notIncluded: ["Mains power to the outdoor units, run by your electrician"],
    payment: { preset: "domestic_small", stages: [{ when: "Deposit, on accepting", percent: 10 }, { when: "Balance, within 7 days of finishing", percent: 90 }] },
  };

  /* Isaac, 11 November 2026: "Job description is a summary. Quote description is the full proposal" */
  it("puts the approved proposal's words in the quote's description, and its summary in the job's", () => {
    const p = sendAsQuotePlan({ ...quote, approved: true, options: [{ index: 0, build, left: 0 }], proposal });
    if (!p.ok) throw new Error(p.why);
    expect(p.jobDescription).toBe("Air conditioning: master bedroom, kitchen and bedroom\n\nA 2.5 kW split for the master, and a multi for the kitchen and bedroom.");
    expect(p.workDone).toBe(
      [
        "Air conditioning: master bedroom, kitchen and bedroom",
        "We'll supply and install three Mitsubishi Electric AP series high wall units.",
        "Option 1: 3-head multi",
        "A 2.5 kW split for the master, and a multi for the kitchen and bedroom.",
        "Master:\n- 2.5 kW indoor and outdoor unit\n- Pipe, cable, drain and wall bracket\n\nCommissioning:\n- Pressure test, vacuum, commissioning and handover",
        "Included:\n- Supply and installation of all units listed",
        "Not included:\n- Mains power to the outdoor units, run by your electrician",
        "Payment:\n- Deposit, on accepting: 10%\n- Balance, within 7 days of finishing: 90%",
      ].join("\n\n")
    );
    // the lines are as before: one As Per Quote at its price
    expect(p.lines).toEqual([{ name: "As Per Quote", quantity: 1, unitPriceCents: build.exGstCents, unitCostCents: build.buyCents }]);
  });

  it("gives every option its own scope, and leaves out what the proposal doesn't say", () => {
    const text = quoteDescription(draft, [0, 1], { ...proposal, intro: "", notIncluded: [], payment: { preset: "domestic_small", stages: [] } });
    expect(text).toContain("Option 2: Three splits\n\nThree splits.");
    expect(text).not.toContain("Not included");
    expect(text).not.toContain("Payment");
    // with no proposal, the draft's lines as before
    expect(quoteDescription(draft, [0])).toBe("Option 1: 3-head multi\n- MXZ-4F71 outdoor on wall brackets\n- Three high walls");
  });

  it("sums up several options under their headings, the introduction left out", () => {
    expect(quoteSummary(draft, [0, 1], proposal)).toBe(
      "Air conditioning: master bedroom, kitchen and bedroom\n\nOption 1: 3-head multi\nA 2.5 kW split for the master, and a multi for the kitchen and bedroom.\n\nOption 2: Three splits\nThree splits."
    );
    expect(quoteSummary(draft, [0, 1])).toBe("Option 1: 3-head multi\nOption 2: Three splits");
  });

  it("an accepted quote's work done is its option in the proposal's words", () => {
    const p = sendPlan({ ...base, accepted: [{ index: 0, build, left: 0 }], proposal });
    if (!p.ok) throw new Error(p.why);
    expect(p.workDone).toBe(
      "Option 1: 3-head multi\n\nA 2.5 kW split for the master, and a multi for the kitchen and bedroom.\n\nMaster:\n- 2.5 kW indoor and outdoor unit\n- Pipe, cable, drain and wall bracket\n\nCommissioning:\n- Pressure test, vacuum, commissioning and handover\n\nIncluded:\n- Supply and installation of all units listed"
    );
  });

  /* 3054 (Isaac, 30 November 2026): the work order went with its option's
     name alone, and the job still said what it was before the requote */
  it("an accepted quote sends its summary as the job's description, beside the scope, and its row stays the accepted one", () => {
    const p = sendPlan({ ...base, job: { status: "Quote", invoiced: false }, accepted: [{ index: 0, build, left: 0 }], proposal });
    if (!p.ok) throw new Error(p.why);
    expect(p.jobDescription).toBe("Air conditioning: master bedroom, kitchen and bedroom\n\nA 2.5 kW split for the master, and a multi for the kitchen and bedroom.");
    expect(p.asQuote).toBeUndefined();
    const [job] = quoteRows("j-1", p);
    expect(job).toMatchObject({ object: "job", op: "update", label: "Accepted quote: the job's scope and status" });
    expect(job!.fields).toEqual({ work_done_description: p.workDone, job_description: p.jobDescription, status: "Work Order" });
    /* with no proposal, the job's description is left as it is */
    const bare = sendPlan({ ...base, accepted: [{ index: 0, build, left: 0 }] });
    if (!bare.ok) throw new Error(bare.why);
    expect(bare.jobDescription).toBeUndefined();
    expect(quoteRows("j-1", bare)[0]!.fields).not.toHaveProperty("job_description");
  });

  it("goes only approved, only on a Quote or a Work Order, and only whole", () => {
    expect(sendAsQuotePlan({ ...quote, approved: false, options: [{ index: 0, build, left: 0 }] })).toEqual({ ok: false, why: NOT_APPROVED });
    expect(sendAsQuotePlan({ ...quote, approved: true, job: { status: "Completed", invoiced: false }, options: [{ index: 0, build, left: 0 }] })).toMatchObject({ ok: false, why: "The job is a Completed in ServiceM8: only a Quote or a Work Order is sent as a quote." });
    expect(sendAsQuotePlan({ ...quote, approved: true, options: [{ index: 0, build, left: 2 }] })).toMatchObject({ ok: false, why: "2 still to price: ServiceM8 must get the whole quote." });
  });
});

/* bug 82, Luke, 24 November 2026, on 3595: "When you send two pricing
   options it doesn't assign item code in Service m8" */
describe("an option's line on the business's As Per Quote item", () => {
  const quote = { draft, job: { status: "Quote", invoiced: false }, existing: [], taxRateUuid: "gst" };
  const APQ = "5950a91c-0000-4000-8000-000000000001";

  it("picks the live As Per Quote item its lines use most", () => {
    const items = [
      { uuid: "aaaa", name: "As Per Quote", active: 1 },
      { uuid: "bbbb", name: " as per quote ", active: 1 },
      { uuid: "cccc", name: "As Per Quote", active: 0 },
      { uuid: "dddd", name: "Option 1: A, as per quote", active: 1 },
    ];
    expect(asPerQuoteItem(items, ["bbbb", "BBBB", "aaaa", "cccc", "cccc", "cccc", null])).toBe("bbbb");
    expect(asPerQuoteItem(items.slice(0, 1), [])).toBe("aaaa");
    expect(asPerQuoteItem(items.slice(2), ["cccc"])).toBeNull();
  });

  it("puts every option's line on it, sent as a quote, and queues it", () => {
    const p = sendAsQuotePlan({ ...quote, approved: true, asPerQuote: APQ, options: [{ index: 0, build, left: 0 }, { index: 1, build, left: 0 }] });
    if (!p.ok) throw new Error(p.why);
    expect(p.lines.map((l) => l.materialUuid)).toEqual([APQ, APQ]);
    const adds = quoteRows("job-1", p).filter((r) => r.op === "create");
    expect(adds.map((r) => r.fields.material_uuid)).toEqual([APQ, APQ]);
    expect(allowedQuoteFields("jobmaterial", adds[1]!.fields)).toMatchObject({ material_uuid: APQ, name: "Option 2: Three splits, as per quote" });
  });

  it("puts an accepted option's one line on it too, and never a line of its build", () => {
    const one = sendPlan({ ...base, existing: [], asPerQuote: APQ, accepted: [{ index: 0, build, left: 0 }] });
    if (!one.ok) throw new Error(one.why);
    expect(one.lines.map((l) => l.materialUuid)).toEqual([APQ]);
    expect(optionLines(draft, 0, build, true, APQ).every((l) => l.materialUuid === undefined)).toBe(true);
  });

  it("sends no item where the business has none", () => {
    const p = sendAsQuotePlan({ ...quote, approved: true, asPerQuote: null, options: [{ index: 0, build, left: 0 }, { index: 1, build, left: 0 }] });
    if (!p.ok) throw new Error(p.why);
    expect(quoteRows("job-1", p).some((r) => "material_uuid" in r.fields)).toBe(false);
  });
});

/* THE CUSTOMER'S CHOICES, IN PLAIN WORDS (Isaac, 29 November 2026: "maybe
   just have a way to write the options out in plain text. provide lowest
   price for as per quote"), on a quote like 3569's: one ducted build, a
   unit size and the vents to pick. Its figures are made up. */
describe("a quote with the customer's choices", () => {
  const ducted = normaliseDraft({ intro: "Hi", options: [{ name: "Ducted, 5 zones", lines: ["Indoor unit in the roof"], units: [] }] })!;
  const UNIT = "unit-size-a1b2";
  const VENTS = "vents-c3d4";
  const list = [
    { key: UNIT, name: "Unit size", option: 0, inPrice: 0, alts: [{ name: "14 kW" }, { name: "16 kW" }] },
    { key: VENTS, name: "Vents", option: 0, inPrice: 1, alts: [{ name: "Bar grilles" }, { name: "Double slots" }, { name: "Triple slots" }] },
  ];
  /* as built, 14 kW and double slots: $28,589.30; each other against it */
  const choices = {
    list,
    price: {
      diffs: { [UNIT]: [0, 41910], [VENTS]: [-189950, 0, 39740] },
      ranges: { 0: { lowCents: 2668980, highCents: 2940580, every: true, low: { [UNIT]: 0, [VENTS]: 0 }, high: { [UNIT]: 1, [VENTS]: 2 }, lowBuyCents: 1912345 } },
    },
  };
  const asBuilt = { ...build, exGstCents: 2858930 };
  const quote = { draft: ducted, job: { status: "Quote", invoiced: false }, existing: [], taxRateUuid: "gst", approved: true, options: [{ index: 0, build: asBuilt, left: 0 }] };
  const WRITTEN = [
    "Your choices, ex GST",
    "Unit size, pick one:",
    "- 14 kW: included",
    "- 16 kW: add $419.10",
    "Vents, pick one:",
    "- Bar grilles: take off $1,899.50",
    "- Double slots: included",
    "- Triple slots: add $397.40",
    "",
    "With what's included: $28,589.30. From $26,689.80 (14 kW and Bar grilles) to $29,405.80 (16 kW and Triple slots).",
  ].join("\n");

  it("sends its As Per Quote line at the lowest way of picking, named, at that way's buy", () => {
    const p = sendAsQuotePlan({ ...quote, choices });
    if (!p.ok) throw new Error(p.why);
    expect(p.lines).toEqual([{ name: "As Per Quote, from: 14 kW and Bar grilles", quantity: 1, unitPriceCents: 2668980, unitCostCents: 1912345 }]);
    expect(p.exGstCents).toBe(2668980);
  });

  it("writes each choice out after the option's scope, each alternative against the one included, as the Proposal does, in plain words", () => {
    const p = sendAsQuotePlan({ ...quote, choices });
    if (!p.ok) throw new Error(p.why);
    expect(p.workDone).toBe(`Option 1: Ducted, 5 zones\n- Indoor unit in the roof\n\n${WRITTEN}`);
    expect(p.workDone).not.toMatch(/\+|−/);
    /* and the job's description names them */
    expect(p.jobDescription).toBe("Option 1: Ducted, 5 zones\nChoices: unit size, vents.");
  });

  it("names them after the option's summary, and writes them after its scope, with the proposal's words", () => {
    const proposal: ProposalWords = {
      title: "Ducted air conditioning for your Kensington home",
      intro: "",
      options: [{ summary: "A three-phase ducted system, 5 zones.", areas: [], included: [] }],
      notIncluded: [],
      payment: { preset: "domestic_small", stages: [] },
    };
    const p = sendAsQuotePlan({ ...quote, choices, proposal });
    if (!p.ok) throw new Error(p.why);
    expect(p.jobDescription).toBe("Ducted air conditioning for your Kensington home\n\nA three-phase ducted system, 5 zones. Choices: unit size, vents.");
    expect(p.workDone).toBe(["Ducted air conditioning for your Kensington home", "Option 1: Ducted, 5 zones", "A three-phase ducted system, 5 zones.", WRITTEN].join("\n\n"));
  });

  it("says one cheaper than the one included as taking off, and the same as the same", () => {
    const odd = { ...choices, price: { ...choices.price, diffs: { [UNIT]: [0, 0], [VENTS]: [-189950, 0, -200000] } } };
    const text = quoteDescription(ducted, [0], null, odd);
    expect(text).toContain("- 16 kW: the same price");
    expect(text).toContain("- Triple slots: take off $2,000.00");
    /* read on its own, there's no price as built to say */
    expect(text).not.toContain("With what's included");
  });

  it("joins three choices' names so an alternative's own commas stay its own (3569: \"Linear bar grilles, every room, no plastering\")", () => {
    const WIFI = "wifi-e5f6";
    const three = {
      list: [...list.slice(0, 1), { ...list[1]!, alts: [{ name: "Linear bar grilles, every room, no plastering" }, { name: "Double slots" }, { name: "Triple slots" }] }, { key: WIFI, name: "Wi-Fi", option: 0, inPrice: 0, alts: [{ name: "None" }, { name: "Wi-Fi adaptor" }] }],
      price: { ...choices.price, diffs: { ...choices.price.diffs, [WIFI]: [0, 25000] }, ranges: { 0: { ...choices.price.ranges[0], low: { [UNIT]: 0, [VENTS]: 0, [WIFI]: 0 } } } },
    };
    const p = sendAsQuotePlan({ ...quote, choices: three });
    if (!p.ok) throw new Error(p.why);
    expect(p.lines[0]!.name).toBe("As Per Quote, from: 14 kW; Linear bar grilles, every room, no plastering and None");
  });

  it("with several options, the option with choices goes at its lowest, the other as built", () => {
    const two = normaliseDraft({ intro: "Hi", options: [{ name: "Ducted", lines: [], units: [] }, { name: "Splits", lines: [], units: [] }] })!;
    const p = sendAsQuotePlan({ ...quote, draft: two, options: [{ index: 0, build: asBuilt, left: 0 }, { index: 1, build, left: 0 }], choices });
    if (!p.ok) throw new Error(p.why);
    expect(p.lines.map((l) => [l.name, l.unitPriceCents])).toEqual([
      ["Option 1: Ducted, as per quote, from: 14 kW and Bar grilles", 2668980],
      ["Option 2: Splits, as per quote", build.exGstCents],
    ]);
    expect(p.exGstCents).toBe(2668980 + build.exGstCents);
  });

  it("without choices, sends as it always has", () => {
    const p = sendAsQuotePlan({ ...quote, choices: { list: [], price: null } });
    if (!p.ok) throw new Error(p.why);
    expect(p.lines).toEqual([{ name: "As Per Quote", quantity: 1, unitPriceCents: 2858930, unitCostCents: build.buyCents }]);
    expect(p.workDone).toBe("Option 1: Ducted, 5 zones\n- Indoor unit in the roof");
  });

  it("accepted, keeps the rows as the build the customer ticked, and says which after the scope", () => {
    const picked = [{ ...list[0]!, inPrice: 1 }, { ...list[1]!, inPrice: 0 }];
    const p = sendPlan({ draft: ducted, showLines: false, job: { status: "Quote", invoiced: false }, existing: [], taxRateUuid: "gst", accepted: [{ index: 0, build: asBuilt, left: 0 }], choices: { list: picked } });
    if (!p.ok) throw new Error(p.why);
    expect(p.workDone).toBe("Option 1: Ducted, 5 zones\n- Indoor unit in the roof\n\nAs chosen:\n- Unit size: 16 kW\n- Vents: Bar grilles");
    expect(p.lines).toEqual([{ name: "Option 1: Ducted, 5 zones, as per quote", quantity: 1, unitPriceCents: 2858930, unitCostCents: build.buyCents }]);
  });
});
