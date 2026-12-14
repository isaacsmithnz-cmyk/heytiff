/* HOW A SYSTEM IS BUILT, AFTER THE 3570 WALK (items 10 to 16 of the walk of
   10 December 2026, mocked at https://claude.ai/artifact/9bmh83GS2Ht12K89TCWwtH,
   "build 10 to 16", 14 December 2026). The engine's half, on a made-up
   house over the real Mitsubishi pack: a new system built as the last one
   was, and with nothing on after the first; robes named for their rooms;
   zones that don't touch combined, each keeping its shape; Place all; a
   zone split in two. */

import { readFileSync, existsSync } from "fs";
import { join } from "path";
import { PACK_SECTIONS, type DataPack, type PackMeta } from "../packs/schema";
import { assemblePack, type PackSource } from "../packs/loader";
import { createDesign, type DesignDocument, type DesignObject, type Point } from "../document";
import { addHead, chooseOutdoor, placeAll, spotsIn } from "../builder";
import { claimZone, familyOf, newSystem, retypeSystem, startLikeLast, zoneIdsOf } from "../zones";
import { allocationsOf } from "../allocations";
import { canJoin, cutOutline, joinRefusal, joinRooms, splitZone } from "../room-edit";
import { partsOf } from "../zone-parts";
import { pointInPolygon, polygonArea } from "../geometry";
import { roomLoadKw, type RoomObj } from "../loads-room";
import { ownRobes, type ReadSpace, type SheetReading } from "../reading";

const SEED_DIR = join(__dirname, "../../../../data/packs/mitsubishi-electric@2026.1");
function loadPack(): DataPack {
  const meta = JSON.parse(readFileSync(join(SEED_DIR, "meta.json"), "utf8")) as PackMeta;
  const sections: PackSource["sections"] = {};
  for (const s of PACK_SECTIONS) {
    const f = join(SEED_DIR, `${s}.json`);
    if (existsSync(f)) sections[s] = JSON.parse(readFileSync(f, "utf8"));
  }
  return assemblePack({ meta, sections });
}
const pack = loadPack();
const ME = "mitsubishi-electric";

const box = (x: number, y: number, w: number, h: number): Point[] => [
  { x, y },
  { x: x + w, y },
  { x: x + w, y: y + h },
  { x, y: y + h },
];
function room(doc: DesignDocument, id: string, name: string, points: Point[], floorId = doc.floors[0].id, more: Record<string, unknown> = {}) {
  doc.objects.push({ id, type: "room", systemId: null, floorId, plane: "room", geometry: { kind: "polygon", points }, props: { name, ...more } } as DesignObject);
}
const roomOf = (d: DesignDocument, id: string) => d.objects.find((o) => o.id === id)! as RoomObj;
const pts = (o: DesignObject) => (o.geometry.kind === "polygon" ? o.geometry.points : []);

/** a made-up house: Kitchen/Family, Banquet and two bedrooms on the ground,
    a robe across the hall from Bed 3, scaled 10 mm to a unit */
function house(): DesignDocument {
  const doc = createDesign({ name: "Fake VRF house", mode: "blank" });
  doc.floors[0] = { ...doc.floors[0], scaleMmPerUnit: 10 };
  room(doc, "kf", "Kitchen/Family", box(0, 0, 800, 400), undefined, { externalWalls: [0, 3], hasExternalWalls: true });
  room(doc, "banquet", "Banquet", box(800, 0, 400, 400));
  room(doc, "bed2", "Bed 2", box(0, 500, 400, 400));
  room(doc, "bed2wir", "Bed 2 WIR", box(400, 500, 150, 400));
  room(doc, "bed3", "Bed 3", box(700, 500, 400, 400));
  /* across a 1.2 m hall from Bed 3 */
  room(doc, "bed3wir", "Bed 3 WIR", box(700, 1020, 200, 150));
  return doc;
}

/* a VRF on the house's Kitchen/Family and Bed 2, ducted heads */
function vrf(doc: DesignDocument): { doc: DesignDocument; id: string } {
  const made = newSystem(doc, pack.meta.version, ME);
  let d: DesignDocument = {
    ...made.doc,
    systems: made.doc.systems.map((s) => (s.id === made.systemId ? { ...s, settings: { ...s.settings, family: "vrf" as const } } : s)),
  };
  for (const z of ["kf", "bed2"]) d = claimZone(d, made.systemId, z);
  d = retypeSystem(d, pack, made.systemId);
  d = addHead(d, pack, { systemId: made.systemId, zoneId: "kf", iduModel: "PEFY-P50VMA-E4" });
  d = addHead(d, pack, { systemId: made.systemId, zoneId: "kf", iduModel: "PEFY-P50VMA-E4" });
  d = addHead(d, pack, { systemId: made.systemId, zoneId: "bed2", iduModel: "PEFY-P25VMA-E4" });
  return { doc: d, id: made.systemId };
}

const formOf = (brand: string, model: string) => (brand === ME ? (pack.indoor_units.find((u) => u.model === model)?.form_factor ?? null) : null);

describe("10: a new system starts as the last one was built", () => {
  it("takes the brand, the kind and the head type of the system built last", () => {
    const { doc } = vrf(house());
    const like = startLikeLast(doc, formOf);
    expect(like.brand).toBe(ME);
    expect(like.family).toBe("vrf");
    expect(like.headType).toBe(pack.indoor_units.find((u) => u.model === "PEFY-P50VMA-E4")!.form_factor);
    const made = newSystem(doc, pack.meta.version, like);
    const sys = made.doc.systems.find((s) => s.id === made.systemId)!;
    expect(sys.brand).toBe(ME);
    expect(familyOf(sys)).toBe("vrf");
    expect(sys.settings.headType).toBe(like.headType);
    expect(made.doc.packPins[ME]).toBeTruthy();
  });

  it("starts as before on a design with no system, and a split's kind is left to its zones", () => {
    expect(startLikeLast(house(), formOf)).toEqual({ brand: "" });
    const doc = house();
    const made = newSystem(doc, pack.meta.version, ME);
    let d = claimZone(made.doc, made.systemId, "bed2");
    d = addHead(d, pack, { systemId: made.systemId, zoneId: "bed2", iduModel: "MSZ-AP25VGKIT" });
    const like = startLikeLast(d, formOf);
    expect(like.brand).toBe(ME);
    expect(like.family).toBeUndefined();
  });
});

describe("11: only a design's first system starts with zones on", () => {
  it("switches on the lived-in zones for the first system and nothing after it", () => {
    const doc = house();
    const floor = doc.floors[0].id;
    const first = newSystem(doc, pack.meta.version, "", floor);
    expect(zoneIdsOf(first.doc.systems[0]).sort()).toEqual(["banquet", "bed2", "bed3", "kf"]);
    const second = newSystem(first.doc, pack.meta.version, "", floor);
    expect(zoneIdsOf(second.doc.systems.find((s) => s.id === second.systemId)!)).toEqual([]);
  });
});

describe("12: a robe is named for the room it opens off", () => {
  const space = (name: string, outline: Point[]): ReadSpace => ({ name, named: true, kind: name.includes("WIR") ? "cupboard" : "room", outline, written: "", existing: false, openTo: "", stair: "" });
  const sheet = (spaces: ReadSpace[], doors: [Point, Point][] = []): SheetReading => ({
    sheetId: "s1",
    planUp: "",
    spaces,
    openings: doors.map(([a, b]) => ({ kind: "door", tag: "", a, b, widthMm: 820, room: "WIR", external: false, facing: "" })),
    marks: [],
    furniture: [],
    checklist: [],
    flags: [],
  });

  it("takes the bedroom its door opens into", () => {
    /* WIR between Bed 2 and Bed 3, its door into Bed 3 */
    const read = ownRobes(
      sheet([space("Bed 2", box(0, 0, 400, 400)), space("WIR", box(400, 0, 150, 400)), space("Bed 3", box(550, 0, 400, 400))], [[{ x: 550, y: 150 }, { x: 550, y: 230 }]])
    );
    expect(read.spaces.map((s) => s.name)).toEqual(["Bed 2", "Bed 3 WIR", "Bed 3"]);
    expect(read.openings[0].room).toBe("Bed 3 WIR");
  });

  it("takes the one bedroom it shares a wall with, and keeps its name when two do", () => {
    const one = ownRobes(sheet([space("Bed 2", box(0, 0, 400, 400)), space("WIR", box(400, 0, 150, 400)), space("Hall", box(550, 0, 120, 400))]));
    expect(one.spaces[1].name).toBe("Bed 2 WIR");
    const two = ownRobes(sheet([space("Bed 2", box(0, 0, 400, 400)), space("WIR", box(400, 0, 150, 400)), space("Bed 3", box(550, 0, 400, 400))]));
    expect(two.spaces[1].name).toBe("WIR");
    /* a robe the plan already names for its room is left as it is */
    const named = ownRobes(sheet([space("Bed 2", box(0, 0, 400, 400)), space("Bed 2 robe", box(400, 0, 150, 400))]));
    expect(named.spaces[1].name).toBe("Bed 2 robe");
  });
});

describe("13: zones combine whether they touch or not", () => {
  it("joins a robe across the hall, each keeping its own shape and the hall left out", () => {
    const doc = house();
    expect(canJoin(doc, ["bed3", "bed3wir"])).toBe(true);
    const j = joinRooms(doc, null, ["bed3", "bed3wir"]);
    const z = roomOf(j, "bed3");
    expect(j.objects.some((o) => o.id === "bed3wir")).toBe(false);
    expect(z.props.name).toBe("Bed 3");
    expect(Math.abs(polygonArea(pts(z)))).toBeCloseTo(400 * 400 + 200 * 150, 0);
    expect(partsOf(z)).toHaveLength(2);
    /* the hall between them isn't in it */
    expect(pointInPolygon({ x: 800, y: 960 }, pts(z))).toBe(false);
    expect(pointInPolygon({ x: 800, y: 1100 }, pts(z))).toBe(true);
    /* its load is that of the two rooms' area, as one room's */
    const same = house();
    room(same, "ref", "Bed 3", box(0, 2000, 400, 475), undefined, { hasExternalWalls: false });
    expect(roomLoadKw(j, z)).toBeCloseTo(roomLoadKw(same, roomOf(same, "ref"))!, 2);
  });

  it("traces a room that touches one of its parts with that part", () => {
    const doc = house();
    room(doc, "ens", "Ensuite", box(1100, 500, 150, 400));
    const once = joinRooms(doc, null, ["bed3", "bed3wir"]);
    const twice = joinRooms(once, null, ["bed3", "ens"]);
    const z = roomOf(twice, "bed3");
    expect(partsOf(z)).toHaveLength(2);
    expect(Math.abs(polygonArea(pts(z)))).toBeCloseTo(550 * 400 + 200 * 150, 0);
  });

  it("refuses zones on two floors, and says so", () => {
    const doc = house();
    doc.floors.push({ ...doc.floors[0], id: "f1", name: "First floor", level: 1, plans: [] });
    room(doc, "up", "Retreat", box(0, 0, 300, 300), "f1");
    expect(canJoin(doc, ["bed2", "up"])).toBe(false);
    expect(joinRefusal(doc, ["bed2", "up"])).toBe("These two are on different floors");
    expect(joinRefusal(doc, ["bed2", "bed3"])).toBeNull();
  });
});

describe("14: Place all", () => {
  it("puts a spot inside an L, in the middle across it", () => {
    const L = [{ x: 0, y: 0 }, { x: 1000, y: 0 }, { x: 1000, y: 300 }, { x: 300, y: 300 }, { x: 300, y: 600 }, { x: 0, y: 600 }];
    for (const n of [1, 2, 3]) for (const p of spotsIn(L, n)) expect(pointInPolygon(p, L)).toBe(true);
    expect(spotsIn(box(0, 0, 800, 400), 2)).toEqual([{ x: 200, y: 200 }, { x: 600, y: 200 }]);
  });

  it("places every head in its zone, two sharing one along its length, and leaves the outdoor", () => {
    const made0 = vrf(house());
    const id = made0.id;
    let doc = made0.doc;
    doc = chooseOutdoor(doc, pack, "worst-of-both", id, pack.outdoor_units.find((u) => u.system_type === "vrf")!.model);
    const d = placeAll(doc, pack, id);
    const heads = allocationsOf(d.systems.find((s) => s.id === id)!).filter((a) => a.role === "idu");
    const at = (aid: string) => d.objects.find((o) => o.id === aid);
    for (const a of heads) {
      const o = at(a.id)!;
      expect(o.type).toBe("unit");
      expect(o.props.roomId).toBe(a.roomId);
      expect(pointInPolygon((o.geometry as { at: Point }).at, pts(roomOf(d, a.roomId!)))).toBe(true);
    }
    const kf = heads.filter((a) => a.roomId === "kf").map((a) => (at(a.id)!.geometry as { at: Point }).at);
    expect(kf).toEqual([{ x: 200, y: 200 }, { x: 600, y: 200 }]);
    const odu = allocationsOf(d.systems.find((s) => s.id === id)!).find((a) => a.role === "odu")!;
    expect(at(odu.id)).toBeUndefined();
    /* a head already placed stays where it was put */
    const moved = { ...d, objects: d.objects.map((o) => (o.id === heads[2].id ? { ...o, geometry: { kind: "point" as const, at: { x: 50, y: 550 } } } : o)) };
    expect((placeAll(moved, pack, id).objects.find((o) => o.id === heads[2].id)!.geometry as { at: Point }).at).toEqual({ x: 50, y: 550 });
  });
});

describe("16: Split zone", () => {
  it("cuts an outline with a line drawn wall to wall, and refuses one that doesn't cross it", () => {
    const cut = cutOutline(box(0, 0, 800, 400), { x: 400, y: -10 }, { x: 400, y: 410 })!;
    expect(cut.map((c) => Math.abs(polygonArea(c)))).toEqual([160000, 160000]);
    /* drawn to the walls, not over them, it still cuts */
    expect(cutOutline(box(0, 0, 800, 400), { x: 400, y: 5 }, { x: 400, y: 395 })).not.toBeNull();
    expect(cutOutline(box(0, 0, 800, 400), { x: 400, y: 100 }, { x: 400, y: 200 })).toBeNull();
    expect(cutOutline(box(0, 0, 800, 400), { x: 900, y: 0 }, { x: 900, y: 400 })).toBeNull();
  });

  it("makes Kitchen/Family two zones, a head and the load to each, on the same system", () => {
    const { doc, id } = vrf(house());
    const placed = placeAll(doc, pack, id);
    const before = roomLoadKw(placed, roomOf(placed, "kf"))!;
    const made = splitZone(placed, "kf", { x: 400, y: -20 }, { x: 400, y: 420 })!;
    const d = made.doc;
    const kitchen = roomOf(d, "kf");
    const family = roomOf(d, made.newId);
    expect([kitchen.props.name, family.props.name]).toEqual(["Kitchen", "Family"]);
    expect((roomLoadKw(d, kitchen) ?? 0) + (roomLoadKw(d, family) ?? 0)).toBeCloseTo(before, 1);
    const sys = d.systems.find((s) => s.id === id)!;
    expect(zoneIdsOf(sys)).toEqual(expect.arrayContaining(["kf", made.newId]));
    const kfHeads = allocationsOf(sys).filter((a) => a.role === "idu" && (a.roomId === "kf" || a.roomId === made.newId));
    expect(kfHeads.map((a) => a.roomId).sort()).toEqual(["kf", made.newId].sort());
    for (const a of kfHeads) expect(d.objects.find((o) => o.id === a.id)!.props.roomId).toBe(a.roomId);
    /* the outside walls stay outside: its top and left were */
    expect((kitchen.props.externalWalls as number[]).length).toBe(2);
    expect((family.props.externalWalls as number[]).length).toBe(1);
  });

  it("gives heads not placed yet one to each piece, and keeps a name of one room with a 2", () => {
    const { doc, id } = vrf(house());
    const made = splitZone(doc, "kf", { x: 400, y: -20 }, { x: 400, y: 420 })!;
    const heads = allocationsOf(made.doc.systems.find((s) => s.id === id)!).filter((a) => a.roomId === "kf" || a.roomId === made.newId);
    expect(heads.map((a) => a.roomId).sort()).toEqual(["kf", made.newId].sort());
    const b = splitZone(house(), "banquet", { x: 1000, y: -20 }, { x: 1000, y: 420 })!;
    expect([roomOf(b.doc, "banquet").props.name, roomOf(b.doc, b.newId).props.name]).toEqual(["Banquet", "Banquet 2"]);
  });
});
