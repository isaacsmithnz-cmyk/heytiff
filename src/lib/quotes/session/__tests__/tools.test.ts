/**
 * @jest-environment node
 */
/* Tiff's hands on a quote (slice 4.2): what she gives is made safe, every
   line says where it came from, and nothing is priced but from the book. */
jest.mock("server-only", () => ({}));
const lines: Record<string, unknown>[] = [];
const addLine = jest.fn(async (_o: string, _j: string, row: Record<string, unknown>, _by?: string) => {
  lines.push(row);
  return { ok: true, line: { id: `l${lines.length}`, name: row.name, version: 1 } };
});
const changeLine = jest.fn(async () => ({ ok: true, line: { id: "l1", name: "x", version: 2 } }));
jest.mock("../../lines-server", () => ({
  addLine: (...a: unknown[]) => addLine(...(a as [string, string, Record<string, unknown>, string])),
  changeLine: (...a: unknown[]) => (changeLine as jest.Mock)(...a),
  copyOption: jest.fn(),
  readLines: jest.fn(async () => [{ id: "l1", unit: "m", optionIndex: 0 }]),
  removeLine: jest.fn(),
}));
const saveProposal = jest.fn(async (..._a: unknown[]) => ({ ok: true }));
const addKit = jest.fn();
jest.mock("../../kits-server", () => ({ addKit: (...a: unknown[]) => (addKit as jest.Mock)(...a) }));
const latestWriteUp = jest.fn(async (..._a: unknown[]): Promise<unknown> => null);
const openQuestions = jest.fn(async () => [{ id: 41, question: "How long is the pipe run?", put: "10 m" }]);
jest.mock("../store-server", () => ({
  readSession: jest.fn(async () => ({ id: "s1" })),
  readOpenQuestions: (...a: unknown[]) => (openQuestions as jest.Mock)(...a),
  readLatestWriteUp: (...a: unknown[]) => (latestWriteUp as jest.Mock)(...a),
}));
jest.mock("../job-files-server", () => ({ jobFiles: jest.fn(async () => []), lookAt: jest.fn(), planPickOf: jest.fn(async (_o: string, _j: string, id: string) => (id === "doc:abc" ? { documentId: "abc" } : null)) }));
const jobPlanRooms = jest.fn();
jest.mock("@/lib/jobs/plans-server", () => ({ jobPlanRooms: (...a: unknown[]) => jobPlanRooms(...a) }));
jest.mock("../../corrections-server", () => ({ readCorrections: jest.fn(async () => []), jobKind: jest.fn(async () => null) }));
jest.mock("../../lines-job-server", () => ({
  nameOption: jest.fn(async () => ({ ok: true })),
  addCompared: jest.fn(async () => ({ ok: true })),
  readByHand: jest.fn(async () => ({ supplier: null, proposal: { options: [{ summary: "Kept", areas: [], included: ["Commissioning"] }] } })),
  saveProposal: (...a: unknown[]) => saveProposal(...a),
}));
jest.mock("../../lookups-server", () => ({ lookupUnit: jest.fn(), lookupPairing: jest.fn(), lookupCharge: jest.fn() }));
jest.mock("../../design-read-server", () => ({ readJobDesign: jest.fn() }));
const runResearch = jest.fn();
jest.mock("../../research-server", () => ({ runResearch: (...a: unknown[]) => runResearch(...a) }));
jest.mock("../model-server", () => ({ sessionModelFor: () => "claude-opus-5-5" }));
jest.mock("../../quote-price-server", () => ({ readQuotePrice: jest.fn() }));
jest.mock("../../settings-query", () => ({ readQuoteSettings: jest.fn(async () => ({ profitTargetPct: 20, labourCostCents: null })) }));
jest.mock("../../org-day-server", () => ({ readOrgDay: jest.fn(async () => ({ rate: { perHourCents: 14000, from: "quoting" }, hours: { hours: 8, from: "quoting" }, dayCents: 112000 })) }));

const offer = (code: string, cents: number, supplierKey = "aad", name = code) => ({ supplierKey, supplierName: supplierKey.toUpperCase(), code, name, netCents: cents });
const product = (name: string, offers: ReturnType<typeof offer>[], o: Record<string, unknown> = {}) => ({
  key: `${offers[0]!.supplierKey}|${offers[0]!.code}`,
  name,
  category: "parts",
  offers,
  cheapest: offers[0],
  preferred: null,
  brand: null,
  quotes: 0,
  ...o,
});
const BOOK = [
  product("PAIRED COIL 1/4+1/2X20M", [offer("PC1412", 19100, "aad", "PAIRED COIL 1/4+1/2X20M")]),
  product("ISOLATOR 20A", [offer("ISO20", 2279, "reece", "ISOLATOR 20A"), offer("ISO20", 2400, "aad", "ISOLATOR 20A")]),
  product("MSZ-AP35VGKD2 indoor", [offer("MSZ-AP35VGKD2", 28376)], { category: "units" }),
  product("FEET", [offer("CMADJ", 1372, "aad"), offer("CMADJ", 1290, "go")], { preferred: offer("CMADJ", 1372, "aad") }),
  product("MITSUBISHI ELEC. DUCT OUT 10KW 1P R32", [offer("PUZ-ZM100VKA2", 310000)], { category: "units", brand: "Mitsubishi Electric" }),
  product("DAI DUCTED 10KW R32", [offer("FDYAN100A", 250000)], { category: "units", brand: "Daikin" }),
];
jest.mock("../../book-view-server", () => ({ bookProducts: jest.fn(async () => BOOK) }));

import { areaOf, bookPrice, isErr, kitAskOf, newLineOf, patchOf, questionOf, SESSION_TOOLS } from "../tools";
import { lookAt } from "../job-files-server";
import { sessionTools } from "../tools-server";
import { readLines } from "../../lines-server";
import { lookupCharge, lookupPairing, lookupUnit } from "../../lookups-server";
import { readJobDesign } from "../../design-read-server";

beforeEach(() => {
  lines.length = 0;
  addLine.mockClear();
  changeLine.mockClear();
});

describe("what she gives, made safe", () => {
  it("a line says where it came from, and why", () => {
    expect(newLineOf({ name: "Isolator", group: "Pipe", kind: "material", qty: 1, source: "assumed" })).toEqual({ error: "Isolator: say why in why." });
    expect(newLineOf({ name: "Isolator", group: "Pipe", qty: 1, source: "by_hand", why: "x" })).toEqual({ error: "Isolator: say where it came from: said, assumed, unknown or fitted." });
    expect(newLineOf({ name: "Core hole", group: "Core holes", qty: 1, source: "unknown" })).toMatchObject({ source: "unknown", why: "" });
    expect(newLineOf({ name: "Install", group: "Labour", kind: "labour", code: "X", qty: 8, unit: "", source: "assumed", why: "a day" })).toMatchObject({ code: null, unit: "h" });
    expect(newLineOf({ name: "x", group: "y", option: 99, qty: -3, source: "said", why: "w" })).toMatchObject({ optionIndex: 19, qty: 0 });
  });

  it("a change names its line and version, and why", () => {
    expect(isErr(patchOf({ id: "l1", source: "assumed", why: "w" }))).toBe(true);
    expect(patchOf({ id: "l1", version: 2, qty: "12", source: "said", why: "“12 m”", price: 5 })).toEqual({ id: "l1", version: 2, patch: { qty: 12, source: "said", why: "“12 m”" } });
  });

  it("a question keeps up to five answers, each with the changes it can make", () => {
    const q = questionOf({
      question: "Single or three phase?",
      answers: [
        { label: "Single", changes: [] },
        { label: "Three", changes: [{ op: "swap", line_id: "l1", code: "PUZ-ZM125YKA2" }, { op: "explode" }, { op: "qty", line_id: "l2" }] },
      ],
    });
    expect(q).toEqual({ question: "Single or three phase?", why: "", topic: "", put: "", answers: [{ label: "Single", changes: [] }, { label: "Three", changes: [{ op: "swap", lineId: "l1", code: "PUZ-ZM125YKA2" }] }] });
  });

  it("marks an answer that leaves her work to do, as she asks it and as the thread keeps it", () => {
    const q = questionOf({ question: "Web or allowances?", answers: [{ label: "Research them on the web", changes: [], go_on: true }, { label: "Allowances", changes: [], go_on: false }] });
    expect(isErr(q) ? null : q.answers).toEqual([{ label: "Research them on the web", changes: [], goOn: true }, { label: "Allowances", changes: [] }]);
    expect(isErr(q) ? null : (questionOf(q) as typeof q).answers[0]).toEqual({ label: "Research them on the web", changes: [], goOn: true });
  });
});

/* Isaac, 2026-10-15, on 3231's sizes no brief gave: "It needs to be decided by the brief" */
describe("what her tools tell her", () => {
  const tool = (name: string) => SESSION_TOOLS.find((t) => t.name === name)!;
  const prop = (name: string, key: string) => (tool(name).input_schema as { properties: Record<string, { description?: string }> }).properties[key]!.description ?? "";

  it("takes a ducted kit's sizes as given, else the airflow guide's, never the business's usual", () => {
    expect(tool("add_kit").description).toMatch(/Every duct size \(takeoffs, fittings, reducers, outlet_mm\) is the brief's, a plan's or the person's; where none gives one, the airflow guide's \(airflow_check\), as assumed, never the business's usual/);
    expect(prop("add_kit", "takeoffs")).toMatch(/as the brief, a plan or the person gives them.*Where none gives them, the airflow guide's size/);
    expect(prop("add_kit", "outlet_mm")).toMatch(/as the brief, a plan or the person gives it\. Where none gives it, the airflow guide's for the air each carries, never the business's usual/);
  });

  it("names a unit by what it is, and writes the proposal plainly for the client", () => {
    expect(tool("add_lines").description).toMatch(/A unit is named by what it is, "Indoor unit" or "Outdoor unit", a multi's or VRF's head by the room it serves, "Indoor unit, Study"; its model is its code/);
    expect(tool("write_proposal").description).toMatch(/no hedge or working \(about, approximately, assumed, an allowance per item, a count not settled\), a choice still open as "Floor grille style to be confirmed with you", and never the business's own notes/);
  });
});

describe("a price from the book, never from her", () => {
  it("is the preferred offer of the code, else the lowest, by the metre off a roll", () => {
    expect(bookPrice(BOOK as never, "cmadj", "")).toMatchObject({ supplierKey: "aad", costCents: 1372 });
    expect(bookPrice(BOOK as never, "ISO20", "")).toMatchObject({ supplierKey: "reece", costCents: 2279 });
    expect(bookPrice(BOOK as never, "PC1412", "m")).toMatchObject({ costCents: 955, name: "PAIRED COIL 1/4+1/2X20M" });
    expect(bookPrice(BOOK as never, "MSZ-AP35VGKD2", "")).toMatchObject({ kind: "unit" });
    expect(bookPrice(BOOK as never, "NOPE", "")).toBeNull();
  });
});

describe("her tools, run", () => {
  const run = sessionTools("org-1", "job-1");

  it("works the labour out task by task, as a line a visit, its tasks on it", async () => {
    const out = await run("build_labour", { option: 0, visits: [{ stage: "Install", people: 2, tasks: [{ task: "Mount indoor", hours: 2 }, { task: "Commission", hours: 2 }] }] });
    expect(out).toMatchObject({ ok: true, said: "4 h over 1 visit" });
    expect(lines.at(-1)).toMatchObject({
      group: "Labour",
      kind: "labour",
      name: "Install: 2 people, half a day",
      unit: "h",
      costCents: 11200,
      source: "assumed",
      visit: { stage: "Install", people: 2, dayHours: 8, tasks: [{ task: "Mount indoor", hours: 2, was: null, byHand: false }, { task: "Commission", hours: 2, was: null, byHand: false }] },
    });
    expect(await run("build_labour", { option: 0, visits: [] })).toMatchObject({ ok: false });
  });

  /* 3671: "four hours times 140" — the rate stays on the labour, worked out again or changed */
  it("keeps an hourly rate the person gave on labour worked out again, and changes it only on labour", async () => {
    const { readLines, removeLine } = jest.requireMock("../../lines-server") as { readLines: jest.Mock; removeLine: jest.Mock };
    removeLine.mockResolvedValueOnce({ ok: true });
    readLines.mockResolvedValueOnce([{ id: "lab1", version: 3, optionIndex: 0, kind: "labour", updatedBy: "tiff", sellCents: 14000, visit: null }]);
    await run("build_labour", { option: 0, visits: [{ stage: "Install", people: 2, hours: 4, tasks: [{ task: "Fit filter boxes", hours: 4 }] }] });
    expect(lines.at(-1)).toMatchObject({ kind: "labour", sellCents: 14000 });

    readLines.mockResolvedValueOnce([{ id: "lab1", version: 3, optionIndex: 0, kind: "labour", name: "Install: 2 people" }]);
    changeLine.mockClear();
    expect(await run("change_line", { id: "lab1", version: 3, source: "said", why: "“140 an hour”", hour_rate_cents: 14000 })).toMatchObject({ ok: true });
    expect(changeLine).toHaveBeenCalledWith("org-1", "job-1", "lab1", 3, expect.objectContaining({ sellCents: 14000 }), "tiff", expect.anything());

    readLines.mockResolvedValueOnce([{ id: "lab1", version: 3, optionIndex: 0, kind: "labour", name: "Install: 2 people" }]);
    expect(await run("change_line", { id: "lab1", version: 3, source: "said", why: "“560 for the labour”", sell_each_cents: 56000 })).toMatchObject({ ok: false, error: expect.stringMatching(/lump price/) });

    readLines.mockResolvedValueOnce([{ id: "m1", version: 1, optionIndex: 0, kind: "material", name: "Filter box" }]);
    expect(await run("change_line", { id: "m1", version: 1, source: "said", why: "“140”", hour_rate_cents: 14000 })).toMatchObject({ ok: false, error: expect.stringMatching(/is for a labour line/) });
  });

  it("writes the job out, and the page draws it from her tool's own event", async () => {
    const out = await run("write_up", { read: ["Luke: two ducted systems"], visits: ["Rough-in: 2 people, 3.5 days, 55 h"] });
    expect(out).toMatchObject({ ok: true, said: "the job, written out", detail: { writeUp: { read: ["Luke: two ducted systems"], visits: ["Rough-in: 2 people, 3.5 days, 55 h"], sizing: [] } } });
    expect(await run("write_up", {})).toMatchObject({ ok: false });
  });

  /* Isaac, 13 November 2026: "Tiff is quite slow between turns" — an answer
     had her write all ~2,600 characters of it again for one figure */
  it("after an answer, changes only the sections she gives, onto the write-up as it stands", async () => {
    const kept = { read: ["Luke: two ducted systems"], sizing: ["Downstairs 10 kW"], work: ["Downstairs: PEAD-M100"], visits: [], unpriced: [], assuming: ["Pipe run 10 m"], pricedOn: [{ what: "Runs", said: "10 m pipe" }], toCheck: [] };
    latestWriteUp.mockClear();
    latestWriteUp.mockResolvedValueOnce(kept);
    const tools = sessionTools("org-1", "job-1");
    const out = await tools("write_up", { assuming: ["Pipe run 14 m"], priced_on: [{ what: "Runs", said: "14 m pipe" }] });
    expect(out).toMatchObject({ ok: true, said: "the write-up's Assuming, Priced on", value: { changed: "Assuming, Priced on" } });
    expect((out as unknown as { detail: { writeUp: unknown } }).detail.writeUp).toEqual({ ...kept, assuming: ["Pipe run 14 m"], pricedOn: [{ what: "Runs", said: "14 m pipe" }] });
    // a second change in the same step builds on the first, not on the kept one
    const again = await tools("write_up", { unpriced: ["The core hole"] });
    expect((again as unknown as { detail: { writeUp: { assuming: string[]; unpriced: string[] } } }).detail.writeUp).toMatchObject({ assuming: ["Pipe run 14 m"], unpriced: ["The core hole"], sizing: ["Downstairs 10 kW"] });
    expect(latestWriteUp).toHaveBeenCalledTimes(1);
  });

  it("researches a price for a line by its own call, and leaves the line for the person to use it on", async () => {
    runResearch.mockResolvedValueOnce({ ok: true, research: { priceCents: 130000, per: "a hole", summary: "s", source: { url: "https://q.au", title: "Q" } }, usd: 0.06, model: "claude-opus-5-5", searches: 2 });
    const out = await run("research_price", { line_id: "l1", what: "core hole" });
    expect(out).toMatchObject({ ok: true, said: "$1300.00 a hole", detail: { research: { lineId: "l1", priceCents: 130000 } }, cost: { usd: 0.06, model: "claude-opus-5-5" } });
    expect(changeLine).not.toHaveBeenCalledWith("org-1", "job-1", "l1", expect.anything(), expect.objectContaining({ sellCents: 130000 }), expect.anything(), expect.anything());
    runResearch.mockResolvedValueOnce({ ok: false, reason: "Nothing found", usd: 0.02, model: "claude-opus-5-5", searches: 1 });
    expect(await run("research_price", { line_id: "l1", what: "core hole" })).toMatchObject({ ok: false, error: "Nothing found", cost: { usd: 0.02 } });
    expect(await run("research_price", { line_id: "nope", what: "x" })).toMatchObject({ ok: false });
  });

  it("plans the parts she'll build, for the page to show as she works", async () => {
    const out = await run("plan_parts", { parts: [{ system: "Downstairs", group: "Units", detail: "PEA-M125HAA" }, { group: "Labour" }, { system: "x" }] });
    expect(out).toMatchObject({ ok: true, said: "2 parts", detail: { option: 0, parts: [{ system: "Downstairs", group: "Units", detail: "PEA-M125HAA" }, { system: "", group: "Labour", detail: "" }] } });
    expect(await run("plan_parts", { parts: [] })).toMatchObject({ ok: false });
  });

  /* 3423, Isaac, 30 October 2026: "Two technicians for the changeover": a
     client would hold the business to it */
  it.each(["Two technicians for the changeover", "Replaced in one day", "Both units replaced in one visit", "12 hours on site", "2 installers"])("keeps who goes and how long off the proposal: %s", async (words) => {
    expect(await run("write_proposal", { title: words })).toMatchObject({ ok: false });
  });

  it("writes an option's words into the proposal, leaving what she didn't give", async () => {
    const out = await run("write_proposal", { option: 0, summary: "A wall split in the living room.", work: [{ area: "Living", items: ["Unit above the window"] }] });
    expect(out).toMatchObject({ ok: true, said: "option 1" });
    expect(saveProposal).toHaveBeenCalledWith(
      "org-1",
      "job-1",
      { options: [{ summary: "A wall split in the living room.", areas: [{ name: "Living", items: ["Unit above the window"] }], included: ["Commissioning"] }] },
      "tiff",
      false
    );
    expect(await run("write_proposal", { option: 3, summary: "x" })).toMatchObject({ ok: false, error: "The quote has 1 option; there's no option 4." });
    expect(await run("write_proposal", { summary: "x" })).toMatchObject({ ok: false });
    expect(await run("write_proposal", {})).toMatchObject({ ok: false });
  });

  /* A PERSON'S OWN WORDS STAND (the Price overhaul, decision 5, 18 November
     2026: "1"): a block they typed is refused with their words, and written
     over only with replace_typed, which she then says */
  it("keeps the words a person typed unless she says the change asked for is in them", async () => {
    const typed = { supplier: null, proposal: { options: [{ summary: "Our words", areas: [], included: [] }], typed: ["summary-0"] } };
    const { readByHand } = jest.requireMock("../../lines-job-server") as { readByHand: jest.Mock };
    readByHand.mockResolvedValueOnce(typed).mockResolvedValueOnce(typed);
    saveProposal.mockClear();
    const refused = await run("write_proposal", { option: 0, summary: "Her words" });
    expect(refused).toMatchObject({ ok: false });
    expect(JSON.stringify(refused)).toContain("A person typed option 1's summary");
    expect(JSON.stringify(refused)).toContain("Our words");
    expect(saveProposal).not.toHaveBeenCalled();
    readByHand.mockResolvedValueOnce(typed).mockResolvedValueOnce(typed);
    const over = await run("write_proposal", { option: 0, summary: "Her words", replace_typed: true });
    expect(over).toMatchObject({ ok: true, said: "option 1, over what a person typed in option 1's summary" });
    expect(saveProposal).toHaveBeenCalled();
  });

  /* the payment switch (29 November 2026): she picks the kind of job, its
     stages filled from Templates as it's saved; a person's pick stands */
  it("picks the kind of job, and leaves a person's pick unless the change asked for is in it", async () => {
    saveProposal.mockClear();
    expect(await run("write_proposal", { payment: "domestic_construction" })).toMatchObject({ ok: true, said: "payment" });
    expect(saveProposal).toHaveBeenCalledWith("org-1", "job-1", { payment: { preset: "domestic_construction", stages: [] } }, "tiff", false);
    expect((SESSION_TOOLS.find((t) => t.name === "write_proposal")!.input_schema as { properties: Record<string, unknown> }).properties.payment).toMatchObject({ enum: ["domestic_small", "domestic_construction", "commercial"] });
    const picked = { supplier: null, proposal: { payment: { preset: "domestic_small" }, typed: ["payment"] } };
    const { readByHand } = jest.requireMock("../../lines-job-server") as { readByHand: jest.Mock };
    readByHand.mockResolvedValueOnce(picked).mockResolvedValueOnce(picked);
    saveProposal.mockClear();
    const refused = await run("write_proposal", { payment: "commercial" });
    expect(JSON.stringify(refused)).toContain("A person typed the payment terms");
    expect(JSON.stringify(refused)).toContain("Small job");
    expect(saveProposal).not.toHaveBeenCalled();
  });

  it("adds book items at the book's price, labour at the hour, and refuses a code the book hasn't got", async () => {
    const out = await run("add_lines", {
      lines: [
        { option: 0, system: "Living", group: "Pipe, power and controls", name: "pipe", code: "PC1412", kind: "material", qty: 6, unit: "m", source: "assumed", why: "6 m run" },
        { option: 0, group: "Labour", name: "Install: 2 people", kind: "labour", qty: 16, source: "said", why: "“two of us for a day”", costCents: 1 },
        { option: 0, group: "Units", name: "Made up", code: "FAKE-1", kind: "unit", qty: 1, source: "said", why: "x" },
        { option: 0, group: "Core holes", name: "Core hole through sandstone", kind: "material", qty: 1, source: "said", why: "“thick sandstone”" },
      ],
    });
    expect(out.ok).toBe(true);
    expect(lines.map((l) => [l.name, l.code ?? null, l.costCents, l.source])).toEqual([
      ["PAIRED COIL 1/4+1/2X20M", "PC1412", 955, "assumed"],
      ["Install: 2 people", null, 11200, "said"],
      ["Core hole through sandstone", null, 0, "unknown"],
    ]);
    expect(addLine.mock.calls.every((c) => c[3] === "tiff")).toBe(true);
    expect(out.ok && (out.value as { refused: string[] }).refused).toEqual(["Made up: FAKE-1 isn't in the business's book. Search the book for what it buys, or add it with no code as not known yet."]);
  });

  /* Isaac, 2026-10-15, on 3231: "[MITSUBISHI ELEC. DUCT OUT 10KW 1P R32].
     That's like a line code from a supplier… simplified to indoor unit,
     outdoor unit… indoor unit study, then model" */
  it("names a unit by what it is, its maker's pack first, its model the code, never the supplier's words", async () => {
    (lookupUnit as jest.Mock).mockImplementation(async (brand: string) => (brand === "daikin" ? { found: true, pack: "daikin", specs: { role: "indoor" } } : { found: false, reason: "no data pack" }));
    const out = await run("add_lines", {
      lines: [
        { option: 0, system: "Downstairs", group: "Units", name: "Two piece ducted unit", code: "PUZ-ZM100VKA2", kind: "unit", qty: 1, source: "assumed", why: "10 kW" },
        { option: 0, system: "Upstairs", group: "Units", name: "Indoor unit, Study", code: "MSZ-AP35VGKD2", kind: "unit", qty: 1, source: "said", why: "“a 3.5 in the study”" },
        { option: 0, system: "Living", group: "Units", name: "Outdoor unit", code: "FDYAN100A", kind: "unit", qty: 1, source: "assumed", why: "10 kW" },
        { option: 0, system: "Living", group: "Units", name: "High wall 3.5 kW indoor, brand to choose", kind: "unit", qty: 1, source: "unknown", why: "Which brand" },
      ],
    });
    expect(out.ok).toBe(true);
    expect(lines.map((l) => [l.name, l.code ?? null, l.kind])).toEqual([
      ["Outdoor unit", "PUZ-ZM100VKA2", "unit"],
      ["Indoor unit, Study", "MSZ-AP35VGKD2", "unit"],
      /* the pack says what it is, over her words */
      ["Indoor unit", "FDYAN100A", "unit"],
      /* no model yet: her words, saying what's to choose */
      ["High wall 3.5 kW indoor, brand to choose", null, "unit"],
    ]);
    expect(lookupUnit).toHaveBeenCalledWith("mitsubishi-electric", "PUZ-ZM100VKA2", "org-1");
    expect(lookupUnit).toHaveBeenCalledWith("daikin", "FDYAN100A", "org-1");
    (lookupUnit as jest.Mock).mockReset();
  });

  it("keeps a unit named by what it is when she swaps its model or renames it, in the room it's for", async () => {
    const was = (readLines as jest.Mock).getMockImplementation();
    let unit = { id: "u1", version: 1, kind: "unit", unit: "", optionIndex: 0, code: "MSZ-AP25VGKD2", name: "Indoor unit, Bed 1" };
    (readLines as jest.Mock).mockImplementation(async () => [unit]);
    try {
      await run("change_line", { id: "u1", version: 1, code: "MSZ-AP35VGKD2", source: "said", why: "“make it a 3.5”" });
      expect(changeLine).toHaveBeenLastCalledWith("org-1", "job-1", "u1", 1, expect.objectContaining({ code: "MSZ-AP35VGKD2", name: "Indoor unit, Bed 1" }), "tiff", "“make it a 3.5”");
      await run("change_line", { id: "u1", version: 1, name: "MSZ-AP25 high wall for the study", source: "assumed", why: "the room" });
      expect(changeLine).toHaveBeenLastCalledWith("org-1", "job-1", "u1", 1, expect.objectContaining({ name: "Indoor unit" }), "tiff", "the room");
      /* one kept before, by the supplier's words, is named by what it is once she changes it */
      unit = { ...unit, name: "MITSUBISHI ELEC. HWS IND 2.5KW" };
      await run("change_line", { id: "u1", version: 1, code: "MSZ-AP35VGKD2", source: "said", why: "“make it a 3.5”" });
      expect(changeLine).toHaveBeenLastCalledWith("org-1", "job-1", "u1", 1, expect.objectContaining({ name: "Indoor unit" }), "tiff", "“make it a 3.5”");
    } finally {
      (readLines as jest.Mock).mockImplementation(was);
    }
  });

  it("swaps a line's item at the book's price, never one she names", async () => {
    await run("change_line", { id: "l1", version: 1, code: "PC1412", source: "fitted", why: "the unit's 1/4 + 1/2" });
    expect(changeLine).toHaveBeenCalledWith("org-1", "job-1", "l1", 1, expect.objectContaining({ code: "PC1412", costCents: 955, sellCents: null, source: "fitted" }), "tiff", "the unit's 1/4 + 1/2");
    const refused = await run("change_line", { id: "l1", version: 1, code: "FAKE", source: "fitted", why: "w" });
    expect(refused).toMatchObject({ ok: false });
  });

  it("searches the book and says what it found", async () => {
    const out = await run("search_book", { text: "isolator" });
    expect(out).toMatchObject({ ok: true, said: "isolator: 1 found" });
    expect(out.ok && (out.value as { code: string }[])[0]).toMatchObject({ code: "ISO20", cost_each_cents: 2279 });
  });

  it("puts a question in the thread with its answers", async () => {
    const out = await run("ask", { question: "Which wall?", answers: [{ label: "North" }] });
    expect(out).toMatchObject({ ok: true, event: { kind: "question", body: { question: "Which wall?" } } });
  });

  it("asks for a figure with nothing to tap, saying what the quote has now", async () => {
    const out = await run("ask", { question: "How long is the pipe run, indoor to outdoor?", topic: "Pipe run, indoor to outdoor", put: "10 m", answers: [] });
    expect(out).toMatchObject({ ok: true, event: { kind: "question", body: { topic: "Pipe run, indoor to outdoor", put: "10 m", answers: [] } } });
  });

  /* Isaac, 14 November 2026: B, a typed number straight onto its line */
  it("keeps the line a number question fills, with its quantity as she asked", async () => {
    const was = (readLines as jest.Mock).getMockImplementation();
    (readLines as jest.Mock).mockImplementation(async () => [{ id: "cab", version: 1, kind: "material", unit: "m", qty: 10, optionIndex: 0, name: "Cable" }]);
    try {
      const out = await run("ask", { question: "How many metres of cable?", put: "10 m", answers: [], fills: { line_id: "cab", was: 99 } });
      expect(out).toMatchObject({ ok: true, event: { body: { fills: { lineId: "cab", times: 1, each: null, was: 10 } } } });
      expect(await run("ask", { question: "How many metres of cable?", answers: [], fills: { line_id: "gone" } })).toMatchObject({ ok: false });
      const tap = await run("ask", { question: "Which wall?", answers: [{ label: "North" }], fills: { line_id: "cab" } });
      expect(tap.ok && (tap.event!.body as { fills?: unknown }).fills).toBeUndefined();
    } finally {
      (readLines as jest.Mock).mockImplementation(was);
    }
  });

  /* 3627, 2 December 2026: a dollar question on a line still to price set its quantity */
  it("makes a number question on a line still to price set its price, and refuses a price on a priced line", async () => {
    const was = (readLines as jest.Mock).getMockImplementation();
    (readLines as jest.Mock).mockImplementation(async () => [
      { id: "dec", version: 1, kind: "material", unit: "", qty: 1, optionIndex: 0, name: "Decommissioning", source: "unknown", costCents: 0, sellCents: null },
      { id: "cab", version: 1, kind: "material", unit: "m", qty: 10, optionIndex: 0, name: "Cable", source: "assumed", costCents: 173, sellCents: null },
    ]);
    try {
      const q = { question: "What do you allow for decommissioning?", answers: [] };
      expect(await run("ask", { ...q, fills: { line_id: "dec" } })).toMatchObject({ ok: true, event: { body: { fills: { lineId: "dec", was: 1, sets: "price" } } } });
      expect(await run("ask", { ...q, fills: { line_id: "dec", sets: "quantity" } })).toMatchObject({ ok: true, event: { body: { fills: { sets: "quantity" } } } });
      expect(await run("ask", { question: "How many metres of cable?", answers: [], fills: { line_id: "cab" } })).toMatchObject({ ok: true, event: { body: { fills: { sets: "quantity" } } } });
      expect(await run("ask", { question: "What does the cable cost?", answers: [], fills: { line_id: "cab", sets: "price" } })).toMatchObject({ ok: false });
    } finally {
      (readLines as jest.Mock).mockImplementation(was);
    }
  });

  /* the 3465 review, 5 November 2026: the question's figures were hers, not the lines' */
  it("asks about the crew with the labour lines' own figures, and sends back hours no line has", async () => {
    const was = (readLines as jest.Mock).getMockImplementation();
    const visit = (stage: string, people: number, hours: number) => ({ stage, people, dayHours: 8, tasks: [{ task: "all of it", hours, was: null, byHand: false }] });
    (readLines as jest.Mock).mockImplementation(async () => [
      { id: "d1", version: 1, kind: "labour", unit: "h", qty: 44, optionIndex: 0, name: "Day 1: 5 people, 1 day", visit: visit("Day 1", 5, 44) },
      { id: "d2", version: 1, kind: "labour", unit: "h", qty: 17, optionIndex: 0, name: "Day 2: 2 people, 1 day", visit: visit("Day 2", 2, 17) },
    ]);
    try {
      const asked = await run("ask", { question: "I worked the labour out at 61 hours. Which crew and days do you want?", topic: "Crew and days", put: "Day 1: 5 people, 35 h; day 2: 2 people, 26 h", answers: [{ label: "Keep my two days (61 h)" }] });
      expect(asked).toMatchObject({ ok: true, event: { body: { put: "Day 1: 5 people, 44 h; Day 2: 2 people, 17 h (61 h in all)" } } });
      const wrong = await run("ask", { question: "Day 1 is 35 h and day 2 is 26 h. Which crew and days do you want?", topic: "Crew and days", answers: [] });
      expect(wrong).toMatchObject({ ok: false, error: expect.stringContaining("the question says 35 h, 26 h") });
    } finally {
      (readLines as jest.Mock).mockImplementation(was);
    }
  });

  /* the 3465 review, 5 November 2026: a plan's small print read close */
  it("looks at a part of a photo close, the part made safe", async () => {
    (lookAt as jest.Mock).mockResolvedValueOnce([{ type: "text", text: "seen" }]);
    const out = await run("look_at", { id: "p1", area: { left: 0.5, top: 0, width: 0.5, height: 0.5 } });
    expect(lookAt).toHaveBeenLastCalledWith("org-1", "job-1", "p1", { left: 0.5, top: 0, width: 0.5, height: 0.5 });
    expect(out).toMatchObject({ ok: true, said: "p1, close", value: { area: { left: 0.5 } } });
    expect(areaOf({ left: 0.98, top: -1, width: 3, height: 0.01 })).toEqual({ left: 0.95, top: 0, width: 0.05, height: 0.05 });
    expect(areaOf({ left: 0, top: 0, width: 1, height: 1 })).toBeNull();
    expect(areaOf({ left: 0.2 })).toBeNull();
  });

  /* Isaac, 11 November 2026: "surely there's a better way": the rooms off the job's plan, read once and kept */
  it("hands her the rooms off the job's plans, and has a job file read as a plan when she names one", async () => {
    const floor = { floor: "Ground floor", page: 1, sized_by: "the 7440 and 3300 mm printed on it", sure: true, rooms: [{ name: "BED. 1", kind: "room", area_m2: 20.4 }, { name: "ENTRY", kind: "circulation", area_m2: null }] };
    jobPlanRooms.mockResolvedValue({ plans: [{ plan: "Plan.jpg", state: "read", floors: [floor] }], said: "Sizes are as read off the plan." });
    expect(await run("plan_rooms", {})).toMatchObject({ ok: true, label: "Read the plan's rooms", said: "2 rooms, 1 sized", value: { plans: [{ floors: [{ rooms: [{ area_m2: 20.4 }, { area_m2: null }] }] }] } });
    expect(jobPlanRooms).toHaveBeenLastCalledWith("org-1", "job-1", { origin: null });
    await run("plan_rooms", { add: "doc:abc" });
    expect(jobPlanRooms).toHaveBeenLastCalledWith("org-1", "job-1", { add: { documentId: "abc" }, origin: null });
    expect(await run("plan_rooms", { add: "gone" })).toMatchObject({ ok: false, error: "That file isn't on the job, or isn't here yet." });
    jobPlanRooms.mockResolvedValueOnce({ plans: [], said: "No plan is in this job's Plans." });
    expect(await run("plan_rooms", {})).toMatchObject({ ok: true, said: "No plans on the job" });
    jobPlanRooms.mockResolvedValueOnce("This workspace's Plans can't be read just now.");
    expect(await run("plan_rooms", {})).toMatchObject({ ok: false, error: "This workspace's Plans can't be read just now." });
  });

  /* Isaac, 2026-10-11: answered in his own words, as in the chat */
  it("ticks off the open questions a person's own words answered, and only those", async () => {
    const out = await run("settle", { settled: [{ question: 41, answer: "14 m" }, { question: 99, answer: "yes" }] });
    expect(out).toMatchObject({ ok: true, said: "14 m", detail: { settled: [{ question: 41, answer: "14 m" }] }, value: { settled: 1, notOpen: [99] } });
    expect(await run("settle", { settled: [{ question: 99, answer: "yes" }] })).toMatchObject({ ok: false, error: "None of those is open. Open: 41." });
    expect(await run("settle", { settled: [{ question: 1, answer: "14 m" }] })).toMatchObject({ ok: true, detail: { settled: [{ question: 41, answer: "14 m" }] } });
    expect(await run("settle", { settled: [] })).toMatchObject({ ok: false });
  });

  /* Isaac, 2026-10-11, kits round 2: the plenums by the unit, the Ys and reducers by the layout */
  it("adds a ducted kit naming its indoor and the layout, so its parts come at their sizes", async () => {
    addKit.mockResolvedValueOnce({ ok: true, added: 18 });
    const out = await run("add_kit", {
      kit: "ducted",
      option: 0,
      system: "Downstairs",
      brand: "mitsubishi-electric",
      model: "PUZ-ZM125VKA2",
      indoor_model: "PEA-M125HAA",
      takeoffs: [400, 400],
      fittings: [{ in_mm: 400, outs_mm: [300, 300], count: 1 }, { in_mm: 300, outs_mm: [200, 200], count: 3 }],
      reducers: [{ from_mm: 400, to_mm: 300 }],
      return_grille: { w_mm: 900, h_mm: 550 },
    });
    expect(out).toMatchObject({ ok: true, said: "Ducted, 18 parts" });
    const [, , kit, facts, at, unit, , indoor] = addKit.mock.calls.at(-1)!;
    expect([kit, at, unit, indoor]).toEqual(["ducted", { optionIndex: 0, system: "Downstairs" }, { brand: "mitsubishi-electric", model: "PUZ-ZM125VKA2" }, { brand: "mitsubishi-electric", model: "PEA-M125HAA" }]);
    expect(facts).toMatchObject({
      takeoffs: [400, 400],
      fittings: [{ inMm: 400, outsMm: [300, 300], count: 1 }, { inMm: 300, outsMm: [200, 200], count: 3 }],
      reducers: [{ fromMm: 400, toMm: 300, count: 1 }],
      returnGrille: { w: 900, h: 550 },
    });
  });

  /* the 2026-10-12 bench: 3384's return grille, box and Ys were left unpriced and never asked */
  it("hands back what the kit couldn't size, for her to settle from the book or ask", async () => {
    addKit.mockResolvedValueOnce({ ok: true, added: 18, still: [{ name: "Return air grille, filtered", why: "Needs its size: pick it from your range" }, { name: "Y branches", why: "Needs the layout: where the main duct splits" }] });
    const out = await run("add_kit", { kit: "ducted", option: 0, system: "Upstairs" });
    expect(out).toMatchObject({ ok: true, said: "Ducted, 18 parts, 2 to settle", value: { added: 18, still_to_settle: [{ name: "Return air grille, filtered" }, { name: "Y branches" }] } });
  });

  /* the bench, 15 October: a VRF ducted head went on a multi outdoor, "pairing not checked" */
  it("checks an outdoor takes its indoors, by the maker's book, and asks for every indoor", async () => {
    (lookupPairing as jest.Mock).mockResolvedValueOnce({ found: true, system: "multi", connects: false, said: ["PEFY-P63VMA-E4 is not in MXZ-6F120VGD's list"] });
    const out = await run("pairing_check", { brand: "mitsubishi-electric", outdoor: "MXZ-6F120VGD", indoors: ["PEFY-P63VMA-E4", "PEFY-P63VMA-E4"] });
    expect(out).toMatchObject({ ok: true, label: "Checked the pairing", said: "MXZ-6F120VGD: doesn't connect", value: { connects: false } });
    expect(lookupPairing).toHaveBeenLastCalledWith("mitsubishi-electric", "MXZ-6F120VGD", ["PEFY-P63VMA-E4", "PEFY-P63VMA-E4"], "org-1");
    expect(await run("pairing_check", { brand: "mitsubishi-electric", outdoor: "MXZ-6F120VGD", indoors: [] })).toMatchObject({ ok: false, error: "Name the brand's pack, the outdoor and every indoor on it." });
  });

  /* 3209, 17 October: a whole 10 kg cylinder on a PUMY-SP112 the book puts at about 4 kg */
  it("works out the refrigerant to add by the maker's book, from the liquid pipe by size", async () => {
    (lookupCharge as jest.Mock).mockResolvedValueOnce({ found: true, system: "vrf", addKg: 4.1, prechargedKg: 3.5, maxKg: 12.5, said: ["20 m of 9.52 mm and 30 m of 6.35 mm of liquid pipe, 30 m to the farthest head"] });
    const out = await run("refrigerant_charge", {
      brand: "mitsubishi-electric",
      outdoor: "PUMY-SP112VKMD2-A",
      indoors: ["PEFY-P25VMX-E1", "PEFY-P71VMA-E4"],
      liquid_pipe: [{ size_mm: 9.52, metres: 20 }, { size_mm: 6.35, metres: 30 }],
      farthest_m: 30,
    });
    expect(out).toMatchObject({ ok: true, label: "Worked out the refrigerant", said: "PUMY-SP112VKMD2-A: 4.1 kg to add", value: { addKg: 4.1 } });
    expect(lookupCharge).toHaveBeenLastCalledWith("mitsubishi-electric", { outdoor: "PUMY-SP112VKMD2-A", indoors: ["PEFY-P25VMX-E1", "PEFY-P71VMA-E4"], liquidM: { "9.52": 20, "6.35": 30 }, farthestM: 30, method: "joint" }, "org-1");
    expect(await run("refrigerant_charge", { brand: "mitsubishi-electric", outdoor: "PUMY-SP112VKMD2-A", indoors: ["PEFY-P25VMX-E1"], liquid_pipe: [] })).toMatchObject({ ok: false, error: expect.stringMatching(/liquid pipe by size and metres/) });
  });

  it("says so for a tool that doesn't exist", async () => {
    expect(await run("drop_table", {})).toMatchObject({ ok: false, error: "There's no tool called drop_table." });
  });

  /* Isaac, 2026-10-15: "build a section in the data pack that recommended
     airflow numbers go through. So she has something to compare it with" */
  it("checks a ducted job's air against the guide, each check with its figure and reason", async () => {
    const out = await run("airflow_check", {
      unit: { airflow_ls: 1000, static_pa: 150 },
      outlets: [
        { count: 1, kind: "round_ceiling_diffuser", size: "250", zone: "Master" },
        { count: 1, kind: "round_ceiling_diffuser", size: "250", zone: "Bed 1" },
        { count: 1, kind: "round_ceiling_diffuser", size: "250", zone: "Bed 2" },
        { count: 1, kind: "round_ceiling_diffuser", size: "250", zone: "Bed 3" },
        { count: 3, kind: "round_ceiling_diffuser", size: "250", zone: "Living" },
        { count: 2, kind: "a hole in the ceiling", size: "250" },
      ],
      zones: [{ name: "Master" }, { name: "Bed 1" }, { name: "Bed 2" }, { name: "Bed 3" }, { name: "Living", stays_open: true }],
      return: { filtered: true, duct_mm: 400, ducts: 2 },
    });
    expect(out).toMatchObject({ ok: true, label: "Checked the air" });
    if (!out.ok) return;
    expect(out.said).toBe("12 of 14 within the guide, 1 to look at, 1 not known");
    const value = out.value as { guide: string; air: string; checks: { check: string; fit: string; reason: string }[] };
    expect(value.guide).toBe("Ducted airflow guide 2026.1");
    /* the outlet nobody can name isn't one */
    expect(value.air).toBe("1000 L/s over 7 outlets: 143 L/s each, shared evenly at full airflow.");
    expect(value.checks.find((c) => c.check === "1 × Ø250 flex run, Bed 1")!.reason).toBe("143 L/s through Ø250 flex runs at 2.9 m/s: within the 169 L/s the guide recommends.");
    expect(value.checks.find((c) => c.check === "External static")).toMatchObject({ fit: "unknown", reason: expect.stringMatching(/leaving 51 Pa for the duct: the index run's lengths are needed/) });
    expect(JSON.stringify(out.value).length).toBeLessThan(20_000);
  });

  /* Isaac, 2026-10-17, on 27 Proident: "I think Tiff can already read the studio design. Or can she not?" */
  it("reads the job's Studio design, the newest unless she names another, and lists the job's others", async () => {
    const read = {
      design: { id: "dsn_new", name: "12 Example St", saved: "15 Oct 2026" },
      basis: "Zone 5 (Sydney), residential, sized on heat/cool",
      rooms: 5,
      area_m2: 166.3,
      load_kw: 24.1,
      systems: [{ name: "System 1", kind: "Split", brand: "Mitsubishi Electric", outdoor: "MUZ-AP25VG2", load_kw: 1.7, capacity_kw: 2.5, covers: "yes", rooms: [], pipe: { drawn: true, total_m: 6 }, takeoff: ["Isolator, 1Ø 20 A: 1"] }],
    };
    (readJobDesign as jest.Mock).mockResolvedValueOnce({ found: true, read, others: [{ id: "dsn_old", name: "12 Example St, first go", saved: "2 Oct 2026" }] });
    const out = await run("read_design", {});
    expect(readJobDesign).toHaveBeenLastCalledWith("org-1", "job-1", null);
    expect(out).toMatchObject({ ok: true, label: "Read the design", said: "12 Example St: 1 system, 5 rooms", value: { design: read.design, systems: read.systems, other_designs: [{ id: "dsn_old" }] } });

    (readJobDesign as jest.Mock).mockResolvedValueOnce({ found: true, read, others: [] });
    const narrowed = await run("read_design", { id: "dsn_old", system: "System 1" });
    expect(readJobDesign).toHaveBeenLastCalledWith("org-1", "job-1", "dsn_old");
    expect(narrowed).toMatchObject({ ok: true, value: { systems: [{ name: "System 1", takeoff: ["Isolator, 1Ø 20 A: 1"] }] } });
  });

  it("says plainly when the job has no design, and names the job's designs for one that isn't its", async () => {
    (readJobDesign as jest.Mock).mockResolvedValueOnce({ found: false, reason: "There's no Studio design linked to this job." });
    expect(await run("read_design", {})).toMatchObject({ ok: true, label: "Read the design", said: "No design on this job", value: { design: null, said: "There's no Studio design linked to this job." } });
    (readJobDesign as jest.Mock).mockResolvedValueOnce({ found: false, reason: "That design isn't linked to this job.", designs: [{ id: "dsn_new", name: "12 Example St", saved: "15 Oct 2026" }] });
    expect(await run("read_design", { id: "dsn_nope" })).toMatchObject({ ok: false, error: "That design isn't linked to this job. Its designs: 12 Example St (dsn_new, saved 15 Oct 2026)." });
  });

  it("asks for the unit's airflow and the outlets before it checks anything", async () => {
    expect(await run("airflow_check", { outlets: [{ count: 2, kind: "round_ceiling_diffuser", size: "250" }] })).toMatchObject({ ok: false, error: "Give the unit's airflow in L/s, from unit_specs.", label: "Checked the air" });
    expect(await run("airflow_check", { unit: { airflow_ls: 700 }, outlets: [] })).toMatchObject({ ok: false, error: expect.stringMatching(/^Give the outlets/) });
  });
});

describe("what she's told of the design", () => {
  it("is a tool that reads the business's own design of the job, a design named by id, a long one a system at a time", () => {
    const t = SESSION_TOOLS.find((x) => x.name === "read_design")!;
    expect(t.description).toMatch(/The job's Studio design, as the business drew it/);
    expect(t.description).toMatch(/whether it covers the room/);
    expect(t.description).toMatch(/Says so plainly when the job has none/);
    expect(Object.keys((t.input_schema as { properties: Record<string, unknown> }).properties)).toEqual(["id", "system"]);
    expect((t.input_schema as { required?: string[] }).required).toBeUndefined();
  });
});

describe("what she's told of the air check", () => {
  it("is a tool, with the guide's figures as recommendations the brief overrides", () => {
    const t = SESSION_TOOLS.find((x) => x.name === "airflow_check")!;
    expect(t.description).toMatch(/Each check comes back with the guide's figure and the reason: a recommendation, never a size to settle without saying so/);
    expect((t.input_schema as { required: string[] }).required).toEqual(["unit", "outlets"]);
  });
});

/* sized from the rooms (slice 4.7): Studio's own load method */
describe("a room's load", () => {
  it("is Studio's: 145 W/m² in zone 5, a west wall heavier, an internal room lighter", async () => {
    const { roomLoads } = await import("../tools");
    const v = roomLoads({ rooms: [{ name: "Living", area_m2: 84 }, { name: "Bed 2", area_m2: 12, orientation: "W" }, { name: "Hall", area_m2: 6, internal: true }, { name: "Garage" }] });
    expect(v.rooms).toEqual([
      { name: "Living", area_m2: 84, load_kw: 12.18 },
      { name: "Bed 2", area_m2: 12, load_kw: 2.262 },
      { name: "Hall", area_m2: 6, load_kw: 0.74 },
    ]);
    expect(v.skipped).toEqual(["Garage: no area"]);
    expect(v.climate_zone).toBe(5);
    expect(roomLoads({ climate_zone: 2, rooms: [{ name: "Living", area_m2: 84 }] }).rooms[0]!.load_kw).toBe(13.44);
  });

  /* the 3465 review, 5 November 2026: her load summed the rooms of one zoned
     ducted system (22.3 kW) where the Studio sizes it at 0.7 (15.6 kW);
     stepped by zones, 13 November 2026: two rooms 0.85, four or more 0.7 */
  it("sizes one zoned ducted system on part of the rooms' sum by its zones, and an unzoned one at the sum", async () => {
    const { roomLoads } = await import("../tools");
    const rooms = [{ name: "Living", area_m2: 84 }, { name: "Bed 2", area_m2: 12, orientation: "W" }];
    const zoned = roomLoads({ zoned: true, rooms });
    expect(zoned.total_kw).toBe(14.442);
    expect(zoned.diversity).toBe(0.85);
    expect(zoned.system_kw).toBe(12.276);
    const four = roomLoads({ zoned: true, rooms: [...rooms, { name: "Bed 3", area_m2: 12 }, { name: "Bed 4", area_m2: 12 }] });
    expect(four.diversity).toBe(0.7);
    const plain = roomLoads({ rooms });
    expect(plain.diversity).toBe(1);
    expect(plain.system_kw).toBe(14.442);
    /* one room has nothing to share with */
    expect(roomLoads({ zoned: true, rooms: [rooms[0]] }).system_kw).toBe(12.18);
  });
});

describe("a price the person gave", () => {
  it("goes on as theirs, only when the line says so", () => {
    expect(newLineOf({ name: "AirTouch upgrade", group: "Zoning", kind: "material", qty: 1, source: "said", why: "“adds $1,480 plus GST”", sell_each_cents: 148000 })).toMatchObject({ sellCents: 148000 });
    /* her own judgement can't carry a price */
    expect(newLineOf({ name: "AirTouch upgrade", group: "Zoning", kind: "material", qty: 1, source: "assumed", why: "guess", sell_each_cents: 148000 })).not.toHaveProperty("sellCents");
    expect(patchOf({ id: "l1", version: 1, source: "said", why: "“$1,480”", sell_each_cents: 148000 })).toMatchObject({ patch: { sellCents: 148000 } });
    expect(newLineOf({ name: "Flex 250", group: "Ductwork and grilles", kind: "material", qty: 5, source: "assumed", why: "a bag an outlet", duct: true })).toMatchObject({ duct: true });
  });
  /* 3423's replay, 31 October 2026: "350 ex" on a labour line priced at one hour, with no word */
  it("is refused on a labour line, saying where it goes", () => {
    expect(newLineOf({ name: "Removal", group: "Labour", kind: "labour", qty: 1, source: "said", why: "“350 ex”", sell_each_cents: 35000 })).toEqual({ error: expect.stringMatching(/can't hold a lump price.*ask how many hours.*never put labour on a material line/) });
    expect(newLineOf({ name: "Install", group: "Labour", kind: "labour", qty: 12, source: "said", why: "“six hours”" })).toMatchObject({ qty: 12 });
  });
});

/* Quote 3671, 10 December 2026: "four hours times 140" went on a material
   line, so the option had no labour and said "1 line to price" for good */
describe("an hourly rate the person gave", () => {
  it("goes on a labour line with its hours as given", () => {
    const l = newLineOf({ name: "Service and install: 2 people", group: "Labour", kind: "labour", qty: 4, source: "said", why: "“four hours times 140”", hour_rate_cents: 14000 });
    expect(l).toMatchObject({ kind: "labour", qty: 4, unit: "h", sellCents: 14000 });
  });
  it("is only ever theirs, and only on labour", () => {
    expect(newLineOf({ name: "Install", group: "Labour", kind: "labour", qty: 4, source: "assumed", why: "usual", hour_rate_cents: 14000 })).toEqual({ error: expect.stringMatching(/only when the person gave it/) });
    expect(newLineOf({ name: "Filter box", group: "Materials", kind: "material", qty: 2, source: "said", why: "“140”", hour_rate_cents: 14000 })).toEqual({ error: expect.stringMatching(/is for a labour line/) });
    expect(newLineOf({ name: "Install", group: "Labour", kind: "labour", qty: 4, source: "said", why: "“four hours”" })).not.toHaveProperty("sellCents");
  });
  it("changes a labour line's rate, said so the run lets it past the lump-price rule", () => {
    expect(patchOf({ id: "l1", version: 2, source: "said", why: "“140 an hour”", hour_rate_cents: 14000 })).toMatchObject({ patch: { sellCents: 14000 }, byHour: true });
    expect(patchOf({ id: "l1", version: 2, source: "said", why: "“$1,480”", sell_each_cents: 148000 })).not.toHaveProperty("byHour");
    expect(patchOf({ id: "l1", version: 2, source: "said", why: "both", hour_rate_cents: 14000, sell_each_cents: 56000 })).toEqual({ error: expect.stringMatching(/Give one price/) });
    expect(SESSION_TOOLS.find((t) => t.name === "change_line")!.input_schema.properties).toHaveProperty("hour_rate_cents");
  });
});

/* Isaac, 2026-10-24: "ok" to the VRF kit */
it("asks for a VRF kit with its heads and the run's lengths", () => {
  const k = kitAskOf({ kit: "vrf", option: 1, system: "Upstairs", brand: "mitsubishi-electric", model: "PUMY-SP140VKMD2-A", heads: [{ model: "PEFY-P20VMX-E", branch_m: 6 }, { model: "PEFY-P15VMX-E" }], main_m: 10, between_m: 3, branch_m: 5 });
  expect(k.kit).toBe("vrf");
  expect(k.unit).toEqual({ brand: "mitsubishi-electric", model: "PUMY-SP140VKMD2-A" });
  expect(k.facts).toMatchObject({ vrfHeads: [{ model: "PEFY-P20VMX-E", branchM: 6 }, { model: "PEFY-P15VMX-E", branchM: undefined }], mainM: 10, betweenM: 3, branchM: 5 });
  expect(SESSION_TOOLS.find((t) => t.name === "add_kit")!.input_schema.properties).toHaveProperty("heads");
});


describe("a question that's one of the job's asks (join 3, slice 2)", () => {
  it("keeps the ask's id as she gives it, and nothing that isn't one", () => {
    const q = questionOf({ question: "Is kitchen exhaust ours?", job_ask: "ask-3f2a9c", answers: [{ label: "Ours", changes: [], go_on: false }] });
    expect(!isErr(q) && q.jobAsk).toBe("ask-3f2a9c");
    const kept = questionOf(JSON.parse(JSON.stringify(q)));
    expect(!isErr(kept) && kept.jobAsk).toBe("ask-3f2a9c");
    const mine = questionOf({ question: "Pipe run?", job_ask: "drop table", answers: [] });
    expect(!isErr(mine) && "jobAsk" in mine).toBe(false);
  });

  it("is offered to her on ask", () => {
    const ask = SESSION_TOOLS.find((t) => t.name === "ask")!;
    expect(Object.keys((ask.input_schema as { properties: Record<string, unknown> }).properties)).toContain("job_ask");
  });
});
