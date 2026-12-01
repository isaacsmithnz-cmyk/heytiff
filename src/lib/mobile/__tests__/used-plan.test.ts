/**
 * @jest-environment node
 */

/* One materials list a day, shared by the whole job (Isaac, 3 November
   2026: "if you've got three guys doing the same job and they all decide to
   do their daily wrap-up at the same time, who decides?"). Drawn on 1352,
   Mon 2 Nov: Alex says 6 m of pair coil, 2 lengths of trunking, 2 of drain
   and some wall brackets; Leonardo then says 8 m of 3/8 5/8 and a roll of
   tape; Isaac, a moment later, 2 lengths of trunking. */

import { amount, catalogueSearches, changeFrom, dayAllowed, foundOf, keyOf, planAdd, rankCandidates, settle, tripsOf, unitOfItem, viewOf, type Candidate, type Ready, type UsedRow } from "../used-plan";

const COIL = { supplierKey: "reece", code: "PC3858", name: "Pair coil 3/8 x 5/8" };
const at = (hm: string) => `2026-11-02T${hm}:00.000Z`;
const row = (over: Partial<UsedRow>): UsedRow => ({
  id: "l1",
  sm8_job_uuid: "job-1352",
  day: "2026-11-02",
  supplier_key: null,
  code: null,
  name: "Thing",
  qty: 1,
  unit: null,
  choices: null,
  added_by: "auth0|alex",
  added_by_staff: "card-alex",
  words: "",
  open_repeat: null,
  history: [],
  removed_at: null,
  created_at: at("05:31"),
  updated_at: at("05:31"),
  ...over,
});
const ready = (over: Partial<Ready>): Ready => ({ said: "", name: "Thing", qty: 1, unit: null, supplierKey: null, code: null, choices: null, ...over });
const coilRow = row({ supplier_key: COIL.supplierKey, code: COIL.code, name: COIL.name, qty: "6.000", unit: "m", history: [{ at: at("05:31"), by: "auth0|alex", staff: "card-alex", kind: "said", qty: 6 }] });
const leo = { by: "auth0|leo", staff: "card-leo", at: at("05:33") };

test("Leonardo's Add: the new thing goes on, the one already there is a question", () => {
  const { add, asks } = planAdd([coilRow], [ready({ ...COIL, qty: 8, unit: "m", said: "8 metres of 3/8 5/8" }), ready({ name: "Tape", qty: 1, unit: "roll" })]);
  expect(add.map((a) => a.name)).toEqual(["Tape"]);
  expect(asks).toEqual([{ row: coilRow, said: 8 }]);
});

test("a thing not in the book is the same thing by its name, whatever the case", () => {
  const brackets = row({ name: "Wall brackets", qty: 2 });
  expect(planAdd([brackets], [ready({ name: " wall Brackets", qty: 2 })]).asks).toHaveLength(1);
  expect(keyOf({ supplierKey: null, code: null, name: "Wall Brackets " })).toBe("name:wall brackets");
});

test("the same thing twice in one Add is one line, both figures together", () => {
  const { add } = planAdd([], [ready({ ...COIL, qty: 4, unit: "m" }), ready({ ...COIL, qty: 2, unit: "m" })]);
  expect(add).toHaveLength(1);
  expect(add[0]!.qty).toBe(6);
});

test("settled: in total is the figure said, more is on top, leave it keeps the first", () => {
  expect(settle(coilRow, 8, "total", leo)).toMatchObject({ qty: 8, open_repeat: null });
  expect(settle(coilRow, 8, "total", leo).history.at(-1)).toMatchObject({ kind: "total", qty: 8, was: 6, said: 8, by: "auth0|leo" });
  expect(settle(coilRow, 8, "more", leo)).toMatchObject({ qty: 14 });
  expect(settle(coilRow, 8, "leave", leo).history.at(-1)).toMatchObject({ kind: "agreed", qty: 6 });
});

test("the same figure again, said as in total, is agreeing", () => {
  const trunking = row({ name: "Trunking 2.4 m", qty: 2 });
  expect(settle(trunking, 2, "total", leo)).toMatchObject({ qty: 2, history: [expect.objectContaining({ kind: "agreed" })] });
  expect(settle(trunking, 2, "more", leo)).toMatchObject({ qty: 4 });
});

test("not sure, leave it: the first figure still counts, the other is kept open until someone settles it", () => {
  const open = settle(coilRow, 8, "open", leo);
  expect(open.qty).toBe(6);
  expect(open.open_repeat).toEqual({ by: "auth0|leo", staff: "card-leo", qty: 8, at: at("05:33") });
  const later = settle({ ...coilRow, open_repeat: open.open_repeat, history: open.history }, 8, "total", { by: "auth0|isaac", staff: "card-isaac", at: at("05:40") });
  expect(later).toMatchObject({ qty: 8, open_repeat: null });
  expect(later.history.map((s) => s.kind)).toEqual(["said", "open", "total"]);
});

test("the amount changed by hand clears an open repeat and says what it was", () => {
  const changed = amount({ ...coilRow, open_repeat: { by: "auth0|leo", staff: null, qty: 8, at: at("05:33") } }, 7, leo);
  expect(changed).toMatchObject({ qty: 7, open_repeat: null });
  expect(changed.history.at(-1)).toMatchObject({ kind: "amount", qty: 7, was: 6 });
});

test("the phone's line: names in place of ids, yours marked, an open repeat said", () => {
  const names = new Map([
    ["auth0|alex", "Alex"],
    ["auth0|leo", "Leonardo"],
  ]);
  const open = settle(coilRow, 8, "open", leo);
  const line = viewOf({ ...coilRow, ...open, qty: open.qty }, names, "auth0|leo");
  expect(line).toMatchObject({ key: "reece|PC3858", name: "Pair coil 3/8 x 5/8", qty: 6, unit: "m", matched: true, choices: null, open: { by: "Leonardo", mine: true, qty: 8 } });
  expect(line.steps.map((s) => [s.by, s.mine, s.kind])).toEqual([
    ["Alex", false, "said"],
    ["Leonardo", true, "open"],
  ]);
});

test("a line carries the key the quote's parts are matched by, so a part said aloud leaves From the quote", () => {
  expect(viewOf(row({ supplier_key: "reece", code: "PC3858", name: "Pair coil 3/8 x 5/8" }), new Map(), "").key).toBe(keyOf(COIL));
  expect(viewOf(row({ name: "Indoor unit, Living MSZ-AP20VG" }), new Map(), "").key).toBe(keyOf({ supplierKey: null, code: "MSZ-AP20VG", name: "Indoor unit, Living MSZ-AP20VG" }));
});

const cand = (code: string, name: string, more: Partial<Candidate> = {}): Candidate => ({ supplierKey: "reece", code, name, uom: "EA", timesBought: null, preferred: false, ...more });

test("the book's items for a thing: one per code, preferred first, then the most bought", () => {
  const ranked = rankCandidates([
    cand("A", "Ultrafil 16 x 20 x 2", { timesBought: 3 }),
    cand("B", "Ultrafil 16 x 16 x 2", { timesBought: 9 }),
    cand("B", "Ultrafil 16 x 16 x 2", { supplierKey: "aad", timesBought: 1 }),
    cand("C", "Ultrafil 24 x 24 x 4", { preferred: true }),
  ]);
  expect(ranked.map((c) => [c.supplierKey, c.code])).toEqual([
    ["reece", "C"],
    ["reece", "B"],
    ["reece", "A"],
  ]);
});

test("found: the pick is the book's item; Which one? keeps the words and up to four choices; one choice is the pick", () => {
  const items = [cand("A", "Ultrafil 16 x 16 x 2"), cand("B", "Ultrafil 16 x 20 x 2"), cand("C", "Ultrafil 24 x 24 x 4")];
  const thing = { said: "a 400 by 400 in-line filter", name: "In-line filter 400 x 400", qty: 1, unit: "", search: ["ultrafil"] };
  expect(foundOf(thing, items, { pick: 0, choices: [] })).toMatchObject({ name: "Ultrafil 16 x 16 x 2", supplierKey: "reece", code: "A", qty: 1, unit: null, choices: null });
  const which = foundOf(thing, items, { pick: -1, choices: [{ index: 0, hint: "About 400 x 400" }, { index: 1, hint: "About 400 x 500" }, { index: 9, hint: "gone" }] });
  expect(which).toMatchObject({ name: "In-line filter 400 x 400", supplierKey: null, code: null });
  expect(which.choices).toEqual([
    { supplierKey: "reece", code: "A", name: "Ultrafil 16 x 16 x 2", hint: "About 400 x 400", unit: null },
    { supplierKey: "reece", code: "B", name: "Ultrafil 16 x 20 x 2", hint: "About 400 x 500", unit: null },
  ]);
  expect(foundOf(thing, items, { pick: -1, choices: [{ index: 2, hint: "" }] })).toMatchObject({ code: "C", choices: null });
});

test("some wall brackets: no count said is no count, and a unit only from the list", () => {
  expect(foundOf({ said: "some wall brackets", name: "Wall brackets", qty: 0, unit: "", search: ["bracket"] }, [], undefined)).toMatchObject({ name: "Wall brackets", qty: null, unit: null, choices: null });
  expect(foundOf({ said: "6 metres", name: "Pair coil", qty: 6, unit: "metres", search: [] }, [], undefined).unit).toBeNull();
  expect(foundOf({ said: "6 metres", name: "Pair coil", qty: 6, unit: "M", search: [] }, [], undefined).unit).toBe("m");
});

test("a list's day: up to tomorrow and two weeks back", () => {
  expect(dayAllowed("2026-11-03", "2026-11-03")).toBe(true);
  expect(dayAllowed("2026-11-04", "2026-11-03")).toBe(true);
  expect(dayAllowed("2026-11-05", "2026-11-03")).toBe(false);
  expect(dayAllowed("2026-10-20", "2026-11-03")).toBe(true);
  expect(dayAllowed("2026-10-19", "2026-11-03")).toBe(false);
  expect(dayAllowed("3 Nov", "2026-11-03")).toBe(false);
});

describe("across trips: each trip its own list, the job so far adds them up", () => {
  /* 1937, Whitlock Building: Isaac's real list from Wednesday 4 November, and Friday if he went back */
  const ISAAC = "auth0|isaac";
  const names = new Map([[ISAAC, "Isaac"], ["auth0|leo", "Leonardo"]]);
  const DRAIN = { supplier_key: "reece", code: "D20", name: "Drain 20 mm", unit: "m" };
  const wed = (over: Partial<UsedRow>) => row({ day: "2026-11-04", added_by: ISAAC, created_at: "2026-11-04T05:37:18Z", ...over });
  const fri = (over: Partial<UsedRow>) => row({ day: "2026-11-06", added_by: ISAAC, created_at: "2026-11-05T23:12:00Z", ...over });
  const rows = [
    fri({ id: "f1", ...DRAIN, qty: "3.000" }),
    fri({ id: "f2", name: "All Purpose Sealant Silicone 300g Cartridge Clear", qty: "1.000" }),
    wed({ id: "w1", ...DRAIN, qty: "6.000" }),
    wed({ id: "w2", name: "Star Plug Wall Anchor Green 7mm PVC for 10-1 2G Screws", qty: "10.000", created_at: "2026-11-04T05:37:19Z" }),
    wed({ id: "w3", name: "All Purpose Sealant Silicone 300g Cartridge Clear", qty: "1.000", created_at: "2026-11-04T05:37:20Z" }),
    wed({ id: "w4", name: "Gone", qty: "1.000", removed_at: "2026-11-04T06:00:00Z" }),
  ];

  test("Friday: Wednesday is the trip before, the job so far is both", () => {
    const { trips, total } = tripsOf(rows, names, ISAAC, "2026-11-06");
    expect(trips.map((t) => [t.day, t.people, t.lines.map((l) => l.id)])).toEqual([["2026-11-04", ["Isaac"], ["w1", "w2", "w3"]]]);
    expect(total.map((x) => [x.name, x.qty, x.unit, x.days])).toEqual([
      ["Drain 20 mm", 9, "m", ["2026-11-04", "2026-11-06"]],
      ["Star Plug Wall Anchor Green 7mm PVC for 10-1 2G Screws", 10, null, ["2026-11-04"]],
      ["All Purpose Sealant Silicone 300g Cartridge Clear", 2, null, ["2026-11-04", "2026-11-06"]],
    ]);
  });

  test("the newest trip first, and everyone who put something on it", () => {
    const more = [...rows, row({ id: "o1", day: "2026-10-02", added_by: "auth0|leo", name: "Tape", qty: 1, created_at: "2026-10-02T03:00:00Z" }), wed({ id: "w5", added_by: "auth0|leo", name: "Tape", qty: 2, created_at: "2026-11-04T06:10:00Z" })];
    const { trips, total } = tripsOf(more, names, ISAAC, "2026-11-06");
    expect(trips.map((t) => [t.day, t.people])).toEqual([["2026-11-04", ["Isaac", "Leonardo"]], ["2026-10-02", ["Leonardo"]]]);
    expect(total.find((x) => x.name === "Tape")).toMatchObject({ qty: 3, days: ["2026-10-02", "2026-11-04"] });
  });

  test("the same thing in another unit is its own line, not added", () => {
    const { total } = tripsOf([wed({ id: "a", name: "Trunking", qty: 6, unit: "m" }), fri({ id: "b", name: "Trunking", qty: 2, unit: null })], names, ISAAC, "2026-11-06");
    expect(total.map((x) => [x.qty, x.unit])).toEqual([[6, "m"], [2, null]]);
  });

  test("on the day itself there's no earlier trip", () => {
    expect(tripsOf(rows.filter((r) => r.day === "2026-11-04"), names, ISAAC, "2026-11-04").trips).toEqual([]);
  });

  test("a list can be changed for two weeks", () => {
    expect(changeFrom("2026-11-06")).toBe("2026-10-23");
    expect(dayAllowed(changeFrom("2026-11-06"), "2026-11-06")).toBe(true);
  });
});

/* The item decides how it's counted, from the business's own book (Alex, 1 December 2026, bugs 169 and 170: "Can't
   add values in feet and pipe"; Isaac, 2 December: "maybe she should just show you the item from price book, and it
   knows quantity there", "need this to be bulletproof across orgs"). Made-up suppliers' spellings, no one's book. */
test("by the metre: a Sold by that says so, a name that says per metre, or a coil whose name gives its length", () => {
  for (const uom of ["M", "MTR", "mtrs", "LM", "Metre", "per m", "METERS"]) expect(unitOfItem({ name: "Flat twin 2.5", uom })).toBe("m");
  expect(unitOfItem({ name: "Flat Twin 2C +E 2.5mm PVC per metre", uom: null })).toBe("m");
  expect(unitOfItem({ name: "DRAIN HOSE 16MM (MTR)", uom: null })).toBe("m");
  expect(unitOfItem({ name: "PAIRED COIL 1/4 + 3/8 X 5M 9mm(R.61/.55)", uom: null })).toBe("m");
  expect(unitOfItem({ name: "PAIRED COIL 1/4+3/8X20M (6.35-9.52)", uom: "EA" })).toBe("m");
  expect(unitOfItem({ name: "Insulated pair 1/4 3/8 x 15 m", uom: "COIL" })).toBe("m");
});

test("counted: a length in a name that isn't a coil's, a length sold whole, a roll, and anything the book doesn't say", () => {
  expect(unitOfItem({ name: "CONDENSER FEET SET 2 1M PVC", uom: null })).toBeNull();
  expect(unitOfItem({ name: "DWV PVC PIPE 40MM X 6MTR (LEN)", uom: "LEN" })).toBeNull();
  expect(unitOfItem({ name: "PVC DUCT TAPE 48MM X 30M ROLL", uom: "ROLL" })).toBeNull();
  expect(unitOfItem({ name: "ISOLATOR SMALL 2 POLE 20A IP56 (EA)", uom: "EA" })).toBeNull();
  expect(unitOfItem({ name: "PAIRED COIL 1/4 + 3/8", uom: null })).toBeNull();
  expect(unitOfItem({ name: "Wall bracket 450", uom: "Stück" })).toBeNull();
});

test("found: the item's count, and an amount kept only where it was said the same way", () => {
  const coil = cand("PC", "PAIRED COIL 1/4 + 3/8 X 5M");
  const feet = cand("CF", "CONDENSER FEET SET 2 1M PVC");
  const said = (qty: number, unit: string) => ({ said: "x", name: "x", qty, unit, search: [] });
  expect(foundOf(said(0, ""), [coil], { pick: 0, choices: [] })).toMatchObject({ code: "PC", unit: "m", qty: null });
  expect(foundOf(said(6, "m"), [coil], { pick: 0, choices: [] })).toMatchObject({ unit: "m", qty: 6 });
  expect(foundOf(said(2, ""), [coil], { pick: 0, choices: [] })).toMatchObject({ unit: "m", qty: null });
  expect(foundOf(said(2, ""), [feet], { pick: 0, choices: [] })).toMatchObject({ unit: null, qty: 2 });
  expect(foundOf(said(6, "m"), [feet], { pick: 0, choices: [] })).toMatchObject({ unit: null, qty: null });
  expect(foundOf(said(0, ""), [coil, feet], { pick: -1, choices: [{ index: 0, hint: "" }, { index: 1, hint: "" }] }).choices?.map((c) => c.unit)).toEqual(["m", null]);
  expect(foundOf(said(0, ""), [coil], { pick: -1, choices: [{ index: 0, hint: "" }] })).toMatchObject({ code: "PC", unit: "m" });
});

test("catalogue words: pipe is also looked for as coil, with its sizes, and the off cut left out", () => {
  expect(catalogueSearches({ search: ["pipe", "offcut"], name: "Pipe off cut" })).toEqual(["coil"]);
  expect(catalogueSearches({ search: ["pipe", "1/4", "3/8"], name: "Pipe 1/4 3/8" })).toContain("coil 1/4 3/8");
  expect(catalogueSearches({ search: ["bracket"], name: "Wall brackets" })).toEqual([]);
});
