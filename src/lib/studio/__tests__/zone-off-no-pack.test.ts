import { createDesign, type DesignDocument, type DesignObject } from "../document";
import { unclaimWithoutPack } from "../builder";
import { claimZone, newSystem, zoneIdsOf } from "../zones";

/* A ZONE SWITCHED OFF BEFORE A BRAND IS CHOSEN (3581, 30 November 2026:
   System 1 claimed five rooms with no brand, so no pack was loaded, and
   switching one off did nothing; Isaac: "cant untick system zones"). */

const room = (id: string, floorId: string): DesignObject =>
  ({ id, type: "room", systemId: null, floorId, plane: "room", geometry: { kind: "polygon", points: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }] }, props: { name: id } }) as DesignObject;

function design(): { doc: DesignDocument; sys: string } {
  const base = createDesign({ name: "17 Example St", mode: "blank" });
  const f = base.floors[0]!.id;
  base.objects.push(room("living", f), room("bed1", f));
  const made = newSystem(base, "2026.1");
  let doc = claimZone(made.doc, made.systemId, "living");
  doc = claimZone(doc, made.systemId, "bed1");
  return { doc, sys: made.systemId };
}

it("lets the claim go, a claim being all a system without a brand is", () => {
  const { doc, sys } = design();
  const off = unclaimWithoutPack(doc, sys, "living")!;
  expect(zoneIdsOf(off.systems.find((s) => s.id === sys)!)).toEqual(["bed1"]);
});

it("leaves a zone a unit serves to its pack, and a system that isn't there", () => {
  const { doc, sys } = design();
  const served = { ...doc, systems: doc.systems.map((s) => (s.id === sys ? { ...s, settings: { ...s.settings, allocations: [{ id: "a1", role: "idu", model: "X", roomId: "living" }] } } : s)) } as DesignDocument;
  expect(unclaimWithoutPack(served, sys, "living")).toBeNull();
  expect(unclaimWithoutPack(doc, "nope", "living")).toBeNull();
});
