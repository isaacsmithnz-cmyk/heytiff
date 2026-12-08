/**
 * @jest-environment node
 */
/* Isaac, 2026-10-12: "the quoting section should still be accessible. For
   techs who are quoting a job, but… the money visibility can be hidden…
   anyone with money access can review the quote and check the pricing".
   The money never leaves the server for someone without it. */
const grants = new Set<string>();
jest.mock("@/lib/auth0", () => ({ auth0: { getSession: async () => ({ orgId: "org-a", user: { sub: "u-tech" } }) } }));
jest.mock("@/lib/permissions-server", () => ({ can: async (g: string) => grants.has(g) }));
jest.mock("@/lib/workboard/all-jobs-query", () => ({ resolveJobCard: async () => ({ parentRemoteId: "job-1" }) }));
const changeLine = jest.fn(async () => ({ ok: true, line: null }));
const approveProposal = jest.fn(async () => ({ ok: true, byHand: {} }));
const setNoDesign = jest.fn(async () => ({ ok: true }));
const keepFit = jest.fn(async (..._a: unknown[]) => ({ ok: true }));
const LINE = {
  id: "l1", version: 1, updatedAt: "", updatedBy: "", optionIndex: 0, system: "", group: "Units", position: 0, name: "PEA-M125HAA",
  code: "PEA-M125HAA", supplierKey: "aad", kind: "unit", qty: 1, unit: "", costCents: 400000, sellCents: 520000, source: "said", why: "", duct: false,
};
/* the quote's rows and its choices, as the choice ops leave them */
let rows: Record<string, unknown>[] = [LINE];
let kept: unknown[] = [];
/* the rest of the draft's by-hand record a test sets: an approval, an accepted option */
let hand: Record<string, unknown> = {};
const addLine = jest.fn();
const removeLine = jest.fn();
const undoChange = jest.fn();
const changeChoices = jest.fn();
jest.mock("@/lib/quotes/lines-server", () => ({
  readEngine: async () => "lines",
  readLines: async () => rows,
  readChanges: async () => [{ id: 7, lineId: "l1", action: "change", before: { sellCents: 500000 }, after: { sellCents: 520000 }, why: "", madeBy: "u", madeAt: "" }],
  namesBySignIn: async () => ({}),
  changeLine: (...a: unknown[]) => (changeLine as jest.Mock)(...a),
  addLine: (...a: unknown[]) => (addLine as jest.Mock)(...a),
  copyOption: jest.fn(),
  removeLine: (...a: unknown[]) => (removeLine as jest.Mock)(...a),
  setEngine: jest.fn(),
  undoChange: (...a: unknown[]) => (undoChange as jest.Mock)(...a),
}));
jest.mock("@/lib/quotes/kits-server", () => ({ addKit: jest.fn() }));
jest.mock("@/lib/quotes/lookups-server", () => ({ packMakers: async () => [{ key: "daikin", name: "Daikin" }, { key: "fujitsu", name: "Fujitsu" }] }));
jest.mock("@/lib/quotes/fit-server", () => ({ linesFit: async () => [], coolingOf: async () => ({}) }));
jest.mock("@/lib/quotes/unit-card-server", () => ({ unitCardsOf: async () => ({}) }));
jest.mock("@/lib/quotes/lines-job-server", () => ({
  readByHand: async () => ({ accepted: [], names: [], loading: {}, compare: {}, supplier: null, proposal: null, researched: {}, variations: [], ...hand, ...(kept.length ? { choices: kept } : {}) }),
  changeChoices: (...a: unknown[]) => (changeChoices as jest.Mock)(...a),
  approveProposal: (...a: unknown[]) => (approveProposal as jest.Mock)(...a),
  markAccepted: jest.fn(),
  markVariation: jest.fn(),
  nameOption: jest.fn(),
  saveProposal: jest.fn(),
  setLoading: jest.fn(),
  setNoDesign: (...a: unknown[]) => (setNoDesign as jest.Mock)(...a),
  keepFit: (...a: unknown[]) => keepFit(...a),
  setSupplier: jest.fn(),
  startVariation: jest.fn(),
  startVersion: jest.fn(),
}));
jest.mock("@/lib/studio/job-designs-server", () => ({ readJobDesigns: async () => [{ id: "dsn_1", name: "6 Nostrud Avenue", updatedAt: "2026-10-27T03:00:00Z" }] }));
jest.mock("@/lib/quotes/quote-versions-server", () => ({ readVersions: async () => [{ n: 1, what: "", approvedAt: null, madeAt: "", options: [{ name: "Option 1", exGstCents: 1, incGstCents: 1, lines: [] }] }] }));
jest.mock("@/lib/templates/query", () => ({ orgTemplates: async () => null }));
jest.mock("@/lib/quotes/price-book-server", () => ({ readSuppliers: async () => [{ key: "aad", name: "AAD", itemCount: 9 }] }));
jest.mock("@/lib/quotes/session/store-server", () => ({ addEvents: jest.fn(), readSession: async () => null }));
jest.mock("@/lib/quotes/accepted-materials-server", () => ({ putAcceptedOnJob: jest.fn(), putVariationOnJob: jest.fn() }));
jest.mock("@/lib/workboard/visit-tasks-server", () => ({ addTasksToJob: jest.fn(), makeTasksFromQuote: jest.fn() }));
jest.mock("@/lib/quotes/settings-query", () => ({ readQuoteSettings: async () => ({ taskHours: { zone: null, grille: null, metre: null, visit: null } }) }));
jest.mock("@/lib/quotes/org-day-server", () => ({ readOrgDay: async () => ({ hours: { hours: 8 } }) }));
const reviewLetsApprove = jest.fn(async () => true);
const runReview = jest.fn(async () => ({ ok: true, review: { at: "", by: "u", stamp: "s", findings: [], usd: null } }));
const applyReviewFixes = jest.fn(async () => ({ ok: true, message: "From the check, fix these:\n1) Say 102 h", review: null }));
jest.mock("@/lib/quotes/review-server", () => ({
  reviewLetsApprove: (...a: unknown[]) => (reviewLetsApprove as jest.Mock)(...a),
  runReview: (...a: unknown[]) => (runReview as jest.Mock)(...a),
  answerReview: jest.fn(async () => ({ ok: true, review: null })),
  applyReviewFixes: (...a: unknown[]) => (applyReviewFixes as jest.Mock)(...a),
}));

/* the job's asks (join 3, slice 2): none open unless a test says */
jest.mock("@/lib/workboard/job-scope-server", () => ({ readJobAsks: async () => [] }));

import { GET, POST } from "../route";

const get = () => GET(new Request("http://x/api/workboard/quote-lines?job=job-1"));
const post = (body: Record<string, unknown>) => POST(new Request("http://x/api/workboard/quote-lines", { method: "POST", body: JSON.stringify({ job: "job-1", ...body }) }));

beforeEach(() => {
  rows = [LINE];
  kept = [];
  hand = {};
  grants.clear();
  changeLine.mockClear();
  approveProposal.mockClear();
  setNoDesign.mockClear();
});

it("is the Workboard's: a tech reads the quote's work, never its money", async () => {
  expect((await get()).status).toBe(403);
  grants.add("workboard");
  const a = await (await get()).json();
  expect(a).toMatchObject({ ok: true, money: false, versions: [], suppliers: [] });
  expect(a.lines[0]).toMatchObject({ name: "PEA-M125HAA", qty: 1, costCents: 0, sellCents: null });
  /* the history's price change is gone */
  expect(a.changes).toEqual([]);
  expect(JSON.stringify(a)).not.toMatch(/520000|400000/);
  /* a tech adds a kit too: every installed pack its unit can be read off */
  expect(a.packs).toEqual([{ key: "daikin", name: "Daikin" }, { key: "fujitsu", name: "Fujitsu" }]);
});

it("gives the money to whoever has it", async () => {
  grants.add("workboard").add("financials");
  const a = await (await get()).json();
  expect(a).toMatchObject({ money: true });
  expect(a.lines[0]).toMatchObject({ costCents: 400000, sellCents: 520000 });
  expect(a.versions).toHaveLength(1);
});

it("lets a tech change the work, never a price, and keeps pricing and approving for money access", async () => {
  grants.add("workboard");
  await post({ op: "change", id: "l1", version: 1, patch: { qty: 2, sellCents: 1 } });
  expect(changeLine).toHaveBeenCalledWith("org-a", "job-1", "l1", 1, { qty: 2 }, "u-tech", "");
  const refused = await post({ op: "approve" });
  expect(refused.status).toBe(403);
  expect(approveProposal).not.toHaveBeenCalled();
  expect((await post({ op: "supplier", key: "aad" })).status).toBe(403);
  expect((await post({ op: "accept", option: 0 })).status).toBe(403);
});

/* the Design step (Isaac, 28 October 2026): the job's designs and No design
   go to whoever has the Studio, and only they press No design */
it("gives the job's designs to whoever has the Studio, and nothing to anyone else", async () => {
  grants.add("workboard");
  const without = await (await get()).json();
  expect(without.designs).toBeNull();
  grants.add("studio");
  const a = await (await get()).json();
  expect(a.designs).toEqual([{ id: "dsn_1", name: "6 Nostrud Avenue", updatedAt: "2026-10-27T03:00:00Z" }]);
  expect(a.noDesign).toBeNull();
});

it("keeps No design for anyone quoting with the Studio, a tech included", async () => {
  grants.add("workboard");
  expect((await post({ op: "design", skip: true })).status).toBe(403);
  expect(setNoDesign).not.toHaveBeenCalled();
  grants.add("studio");
  await post({ op: "design", skip: true });
  expect(setNoDesign).toHaveBeenCalledWith("org-a", "job-1", true, "u-tech");
  await post({ op: "design", skip: false });
  expect(setNoDesign).toHaveBeenLastCalledWith("org-a", "job-1", false, "u-tech");
});

/* Keep the line (27 November 2026): anyone quoting keeps a flagged line, or takes the keep back */
it("keeps a line past its fit check as it is, and takes the keep back, for anyone quoting", async () => {
  grants.add("workboard");
  await post({ op: "keep-fit", id: "l1", keep: true });
  expect(keepFit).toHaveBeenLastCalledWith("org-a", "job-1", LINE, true, "u-tech");
  await post({ op: "keep-fit", id: "l1", keep: false });
  expect(keepFit).toHaveBeenLastCalledWith("org-a", "job-1", LINE, false, "u-tech");
  const gone = await (await post({ op: "keep-fit", id: "nope", keep: true })).json();
  expect(gone).toMatchObject({ ok: false, reason: "That line isn't on the quote any more." });
  expect(keepFit).toHaveBeenCalledTimes(2);
});

/* TIFF'S CHECK (review.ts): advice, not a gate (Isaac, 27 November 2026) */
it("marks it ready to send whatever Tiff's check says, and runs the check for money access only", async () => {
  grants.add("workboard").add("financials");
  reviewLetsApprove.mockResolvedValue(false);
  await post({ op: "approve" });
  expect(approveProposal).toHaveBeenCalledTimes(1);
  reviewLetsApprove.mockResolvedValue(true);
  await post({ op: "review" });
  expect(runReview).toHaveBeenCalledWith("org-a", "job-1", "u-tech");
  const fixed = await (await post({ op: "review-fix" })).json();
  expect(fixed.fixes).toMatch(/Say 102 h/);
  grants.delete("financials");
  expect((await post({ op: "review" })).status).toBe(403);
});

/* THE CUSTOMER'S CHOICES (choices.ts; Isaac, 29 November 2026: "Yes, build
   it"): one build, and pick-one groups of its lines. The rows here change
   as the quote's own add, change, remove and undo would, each a change in
   its history, and the choices as the draft would keep them. */
describe("the customer's choices", () => {
  const VENTS = { ...LINE, id: "l2", group: "Ductwork and grilles", name: "Ventmann double slot", code: "VDS", qty: 8, costCents: 12000, sellCents: null };
  let n = 100;
  const history = new Map<number, { action: "add" | "change" | "remove"; before: Record<string, unknown> | null; after: Record<string, unknown> | null }>();
  const ops = () => [...changeLine.mock.calls, ...addLine.mock.calls, ...removeLine.mock.calls].length;
  beforeEach(() => {
    grants.add("workboard").add("financials");
    rows = [{ ...LINE }, { ...VENTS }];
    n = 100;
    history.clear();
    for (const m of [changeLine, addLine, removeLine, undoChange, changeChoices]) m.mockReset();
    changeLine.mockImplementation((async (_o: string, _j: string, id: string, version: number, patch: Record<string, unknown>) => {
      const i = rows.findIndex((r) => r.id === id);
      if (i < 0) return { ok: false, reason: "That line has gone. Reload the quote.", stale: true };
      if (rows[i]!.version !== version) return { ok: false, reason: "Someone changed that line just now. It's been reloaded.", stale: true };
      const before = rows[i]!;
      rows[i] = { ...before, ...patch, version: version + 1 };
      history.set(++n, { action: "change", before, after: rows[i]! });
      return { ok: true, line: rows[i], changeId: n };
    }) as never);
    addLine.mockImplementation(async (_o: string, _j: string, input: Record<string, unknown>) => {
      const row = { ...input, id: `new-${n + 1}`, version: 1, updatedAt: "", updatedBy: "" };
      rows.push(row);
      history.set(++n, { action: "add", before: null, after: row });
      return { ok: true, line: row, changeId: n };
    });
    removeLine.mockImplementation(async (_o: string, _j: string, id: string, version: number) => {
      const row = rows.find((r) => r.id === id);
      if (!row || row.version !== version) return { ok: false, reason: "Someone changed that line just now. It's been reloaded.", stale: true };
      rows = rows.filter((r) => r.id !== id);
      history.set(++n, { action: "remove", before: row, after: null });
      return { ok: true, line: null, changeId: n };
    });
    /* an undo puts a row back as it was, as undoChange does */
    undoChange.mockImplementation(async (_o: string, _j: string, id: number) => {
      const h = history.get(id)!;
      if (h.action === "add") rows = rows.filter((r) => r.id !== h.after!.id);
      if (h.action === "remove") rows.push(h.before!);
      if (h.action === "change") rows = rows.map((r) => (r.id === h.before!.id ? h.before! : r));
      return { ok: true, line: null };
    });
    changeChoices.mockImplementation(async (_o: string, _j: string, _by: string, change: (c: unknown[]) => unknown) => {
      const next = change(kept);
      if (next && typeof next === "object" && "refuse" in next) return { ok: false, reason: (next as { refuse: string }).refuse };
      kept = next as unknown[];
      return { ok: true, byHand: {} };
    });
  });
  const vents = () => kept[0] as { key: string; name: string; inPrice: number; alts: { name: string; lines: Record<string, unknown>[] | null }[] };

  it("is pricing, so money access's", async () => {
    grants.delete("financials");
    for (const op of ["choice-add", "choice-lines", "choice-alt", "choice-price", "choice-name", "choice-remove", "choice-alt-remove"]) expect((await post({ op })).status).toBe(403);
    expect(ops()).toBe(0);
  });

  it("makes a choice of the rows ticked, each tagged as a change, and does nothing pressed twice", async () => {
    const a = await (await post({ op: "choice-add", option: 0, name: "Vents", inName: "Double slots", lineIds: ["l2"] })).json();
    expect(a.ok).toBe(true);
    expect(vents()).toMatchObject({ name: "Vents", option: 0, inPrice: 0, alts: [{ name: "Double slots", lines: null }] });
    expect(vents().key).toMatch(/^vents-[a-z0-9]{4}$/);
    expect(changeLine).toHaveBeenCalledWith("org-a", "job-1", "l2", 1, { choice: vents().key }, "u-tech", "In the Vents choice");
    /* the page is told it by name and in words, never its money */
    expect(a.choices).toEqual([{ key: vents().key, name: "Vents", option: 0, inPrice: 0, alts: [{ name: "Double slots", lines: ["8 Ventmann double slot"] }] }]);
    await post({ op: "choice-add", option: 0, name: "Vents", inName: "Double slots", lineIds: ["l2"] });
    expect(kept).toHaveLength(1);
    expect(changeLine).toHaveBeenCalledTimes(1);
  });

  it("refuses a line in another choice, and a line gone since", async () => {
    await post({ op: "choice-add", option: 0, name: "Vents", inName: "Double slots", lineIds: ["l2"] });
    const taken = await (await post({ op: "choice-add", option: 0, name: "Grilles", inName: "Slots", lineIds: ["l2"] })).json();
    expect(taken).toMatchObject({ ok: false, reason: "Ventmann double slot is in the Vents choice already." });
    const gone = await (await post({ op: "choice-add", option: 0, name: "Unit", inName: "14 kW", lineIds: ["nope"] })).json();
    expect(gone).toMatchObject({ ok: false, stale: true });
    expect(kept).toHaveLength(1);
  });

  it("adds an alternative as a copy of the rows in the price, out of the price, once", async () => {
    await post({ op: "choice-add", option: 0, name: "Vents", inName: "Double slots", lineIds: ["l2"] });
    await post({ op: "choice-alt", key: vents().key, name: "Bar grilles" });
    await post({ op: "choice-alt", key: vents().key, name: "Bar grilles" });
    expect(vents().alts.map((a) => a.name)).toEqual(["Double slots", "Bar grilles"]);
    expect(vents().inPrice).toBe(0);
    expect(vents().alts[1]!.lines).toEqual([expect.objectContaining({ name: "Ventmann double slot", qty: 8, costCents: 12000 })]);
    expect(vents().alts[1]!.lines![0]).not.toHaveProperty("choice");
  });

  it("puts an alternative in the price through the quote's own add and remove, the old rows kept under theirs", async () => {
    await post({ op: "choice-add", option: 0, name: "Vents", inName: "Double slots", lineIds: ["l2"] });
    const key = vents().key;
    kept = [{ ...vents(), alts: [vents().alts[0], { name: "Bar grilles", lines: [{ ...VENTS, name: "Linear bar grille", costCents: 4500 }] }] }];
    const a = await (await post({ op: "choice-price", key, alt: 1, altName: "Bar grilles" })).json();
    expect(a.ok).toBe(true);
    expect(addLine).toHaveBeenCalledWith("org-a", "job-1", expect.objectContaining({ name: "Linear bar grille", optionIndex: 0, choice: key }), "u-tech", "Vents: Bar grilles in the price");
    expect(removeLine).toHaveBeenCalledWith("org-a", "job-1", "l2", 2, "u-tech", "Vents: Bar grilles in the price");
    expect(vents().inPrice).toBe(1);
    expect(vents().alts[1]!.lines).toBeNull();
    expect(vents().alts[0]!.lines).toEqual([expect.objectContaining({ name: "Ventmann double slot", costCents: 12000 })]);
    expect(rows.map((r) => r.name)).toEqual(["PEA-M125HAA", "Linear bar grille"]);
    expect(a.choices[0].alts.map((x: { name: string; lines: string[] }) => [x.name, x.lines])).toEqual([
      ["Double slots", ["8 Ventmann double slot"]],
      ["Bar grilles", ["8 Linear bar grille"]],
    ]);
    /* pressed twice: it's in the price already */
    const calls = ops();
    expect((await (await post({ op: "choice-price", key, alt: 1, altName: "Bar grilles" })).json()).ok).toBe(true);
    expect(ops()).toBe(calls);
  });

  it("refuses a pick made on an old copy, and undoes the rows when the choice can't be written", async () => {
    await post({ op: "choice-add", option: 0, name: "Vents", inName: "Double slots", lineIds: ["l2"] });
    const key = vents().key;
    kept = [{ ...vents(), alts: [vents().alts[0], { name: "Bar grilles", lines: [{ ...VENTS, name: "Linear bar grille" }] }] }];
    const calls = ops();
    const old = await (await post({ op: "choice-price", key, alt: 1, altName: "Triple slots" })).json();
    expect(old).toMatchObject({ ok: false, stale: true });
    expect(ops()).toBe(calls);
    /* someone saved the quote meanwhile: the swap is undone, newest first */
    changeChoices.mockResolvedValueOnce({ ok: false, reason: "The quote changed as you pressed it. Try again." });
    const raced = await (await post({ op: "choice-price", key, alt: 1, altName: "Bar grilles" })).json();
    expect(raced).toMatchObject({ ok: false, reason: "The quote changed as you pressed it. Try again." });
    const undone = undoChange.mock.calls.map((c) => c[2]);
    expect(undone).toEqual([...undone].sort((x, y) => y - x));
    expect(undone).toHaveLength(2);
    expect(rows.map((r) => r.name).sort()).toEqual(["PEA-M125HAA", "Ventmann double slot"]);
    expect(vents().inPrice).toBe(0);
  });

  it("changes which rows are in the price, renames, and takes an alternative off, never the one in the price", async () => {
    await post({ op: "choice-add", option: 0, name: "Vents", inName: "Double slots", lineIds: ["l2"] });
    const key = vents().key;
    await post({ op: "choice-lines", key, lineIds: ["l1"] });
    expect(rows.find((r) => r.id === "l1")!.choice).toBe(key);
    expect(rows.find((r) => r.id === "l2")!.choice).toBeNull();
    await post({ op: "choice-name", key, name: "Grilles" });
    await post({ op: "choice-name", key, alt: 0, altName: "Double slots", name: "Slots" });
    expect(vents()).toMatchObject({ name: "Grilles", alts: [{ name: "Slots" }] });
    await post({ op: "choice-alt", key, name: "Bars" });
    const inPrice = await (await post({ op: "choice-alt-remove", key, alt: 0, altName: "Slots" })).json();
    expect(inPrice).toMatchObject({ ok: false, reason: "The one in the price stays. Put another in the price first." });
    await post({ op: "choice-alt-remove", key, alt: 1, altName: "Bars" });
    expect(vents().alts.map((a) => a.name)).toEqual(["Slots"]);
    /* pressed twice, the alternative it names has gone */
    expect((await (await post({ op: "choice-alt-remove", key, alt: 1, altName: "Bars" })).json()).ok).toBe(false);
  });

  it("takes a choice off: its rows untagged, the build as it was in the price", async () => {
    await post({ op: "choice-add", option: 0, name: "Vents", inName: "Double slots", lineIds: ["l2"] });
    const key = vents().key;
    await post({ op: "choice-remove", key });
    expect(kept).toEqual([]);
    expect(changeLine).toHaveBeenLastCalledWith("org-a", "job-1", "l2", 2, { choice: null }, "u-tech", "Out of the Vents choice");
    expect(rows.map((r) => r.name)).toEqual(["PEA-M125HAA", "Ventmann double slot"]);
    expect((await (await post({ op: "choice-remove", key })).json()).ok).toBe(true);
  });
  /* THROUGH A SWAP (Isaac, 29 November 2026): the office puts in the price
     what the customer ticked, then presses Customer accepted */
  describe("once it's marked ready, sent or accepted", () => {
    const APPROVED = { approvedAt: "2026-11-29T01:00:00.000Z", approvedBy: "u-isaac", updatedAt: "2026-11-29T00:30:00.000Z" };
    const ready = async () => {
      rows = rows.map((r) => ({ ...r, updatedAt: "2026-11-29T00:00:00.000Z" }));
      await post({ op: "choice-add", option: 0, name: "Vents", inName: "Double slots", lineIds: ["l2"] });
      /* tagging is a change: it's marked ready after it */
      rows = rows.map((r) => ({ ...r, updatedAt: "2026-11-29T00:10:00.000Z" }));
      kept = [{ ...vents(), alts: [vents().alts[0], { name: "Bar grilles", lines: [{ ...VENTS, name: "Linear bar grille", costCents: 4500 }] }] }];
      hand = { proposal: { ...APPROVED } };
      return vents().key;
    };
    /* the rows' times as the database would stamp them */
    const stamped = (at: string, id?: string) => (rows = rows.map((r) => (!id || r.id === id ? { ...r, updatedAt: r.updatedAt || at } : r)));

    it("keeps the rows a swap put in while it stood, so it still stands, and Send to ServiceM8 still goes", async () => {
      const key = await ready();
      expect((await (await get()).json()).approved).toBe(true);
      expect((await (await post({ op: "choice-price", key, alt: 1, altName: "Bar grilles" })).json()).ok).toBe(true);
      const added = rows.filter((r) => r.name === "Linear bar grille").map((r) => r.id);
      expect(vents()).toMatchObject({ inPrice: 1, swapped: { ids: added } });
      stamped("2026-11-29T02:00:00.000Z");
      expect((await (await get()).json()).approved).toBe(true);
    });

    it("comes off with a change to the swapped-in row's quantity, as with any line", async () => {
      const key = await ready();
      await post({ op: "choice-price", key, alt: 1, altName: "Bar grilles" });
      stamped("2026-11-29T02:00:00.000Z");
      const bar = rows.find((r) => r.name === "Linear bar grille")!;
      await post({ op: "change", id: bar.id, version: 1, patch: { qty: 10 } });
      rows = rows.map((r) => (r.id === bar.id ? { ...r, updatedAt: "2026-11-29T03:00:00.000Z" } : r));
      expect((await (await get()).json()).approved).toBe(false);
    });

    it("keeps nothing for a swap made with no approval standing", async () => {
      const key = await ready();
      hand = {};
      await post({ op: "choice-price", key, alt: 1, altName: "Bar grilles" });
      expect(vents()).not.toHaveProperty("swapped");
    });

    it("counts an alternative added, named or taken off as a change: the paper says them", async () => {
      const key = await ready();
      await post({ op: "choice-alt", key, name: "Triple slots" });
      expect(typeof (kept[0] as { editedAt?: string }).editedAt).toBe("string");
      expect((await (await get()).json()).approved).toBe(false);
    });

    it("refuses a swap on the option the customer accepted, saying how to change it", async () => {
      const key = await ready();
      hand = { proposal: { ...APPROVED }, accepted: [0] };
      const calls = ops();
      const a = await (await post({ op: "choice-price", key, alt: 1, altName: "Bar grilles" })).json();
      expect(a).toMatchObject({ ok: false, reason: "The quote is accepted as built: Double slots. To change what's in the price, Undo Customer accepted first; a change after it's accepted is a variation." });
      expect(ops()).toBe(calls);
      expect(vents().inPrice).toBe(0);
    });
  });
});
