/* THE HICCUPS OF A BIG VRF DRAWN IN THE STUDIO (10 December 2026: three
   City Multi systems, 17 ducted heads, three floors, every hiccup listed and
   fixed). The engine's half: a shortfall judged on the figures as shown, and
   every short zone said, not the first. A made-up house over the real
   Mitsubishi pack. */

import { readFileSync, existsSync } from "fs";
import { join } from "path";
import { PACK_SECTIONS, type DataPack, type PackMeta } from "../packs/schema";
import { assemblePack, type PackSource } from "../packs/loader";
import { createDesign, type DesignDocument, type DesignObject } from "../document";
import { addHead } from "../builder";
import { claimZone, newSystem, retypeSystem } from "../zones";
import { coversLoad, shortKw } from "../fit";
import { cardStatus, systemProblems, zonesShortWord } from "../status";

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
const basis = "worst-of-both" as const;

/** a VRF of three zones: Living on a big ducted head, Bed 1 and Bed 2 each
    on a P20 that can't hold them */
function twoShort(): { doc: DesignDocument; id: string } {
  const doc = createDesign({ name: "house", mode: "blank" });
  const floorId = doc.floors[0].id;
  for (const [id, name, x, w] of [
    ["living", "Living", 0, 600],
    ["bed1", "Bed 1", 600, 450],
    ["bed2", "Bed 2", 1050, 450],
  ] as const) {
    doc.objects.push({
      id,
      type: "room",
      systemId: null,
      floorId,
      plane: "room",
      geometry: { kind: "polygon", points: [{ x, y: 0 }, { x: x + w, y: 0 }, { x: x + w, y: 450 }, { x, y: 450 }] },
      props: { name },
    } as DesignObject);
  }
  const made = newSystem(doc, pack.meta.version, "mitsubishi-electric");
  let d: DesignDocument = {
    ...made.doc,
    systems: made.doc.systems.map((s) => (s.id === made.systemId ? { ...s, settings: { ...s.settings, family: "vrf" as const } } : s)),
  };
  for (const z of ["living", "bed1", "bed2"]) d = claimZone(d, made.systemId, z);
  d = retypeSystem(d, pack, made.systemId);
  d = addHead(d, pack, { systemId: made.systemId, zoneId: "living", iduModel: "PEFY-P100VMA-E4" });
  d = addHead(d, pack, { systemId: made.systemId, zoneId: "bed1", iduModel: "PEFY-P20VMA-E4" });
  d = addHead(d, pack, { systemId: made.systemId, zoneId: "bed2", iduModel: "PEFY-P20VMA-E4" });
  return { doc: d, id: made.systemId };
}

describe("a shortfall, judged on the figures as shown", () => {
  it("never says a 4.0 kW load is 4.1 kW short", () => {
    // 4050 W shows as 4.0 (toFixed's rounding); Math.round made it 4.1
    expect((4.05).toFixed(1)).toBe("4.0");
    expect(shortKw(4.05, 0)).toBe(4);
    expect(shortKw(2.15, 0).toFixed(1)).toBe((2.15).toFixed(1));
    for (let w = 1000; w < 20000; w += 10) {
      const load = w / 1000;
      expect(shortKw(load, 0).toFixed(1)).toBe(load.toFixed(1));
    }
  });

  it("measures the shortfall as the shown load less the shown capacity", () => {
    expect(shortKw(3.393, 2.8)).toBe(0.6);
    expect(shortKw(4.53, 4.5)).toBe(0);
    expect(coversLoad(4.5, 4.53)).toBe(true);
    expect(shortKw(2.0, 2.2)).toBe(0);
  });
});

describe("every short zone is said", () => {
  it("names one or two zones short, and counts more", () => {
    expect(zonesShortWord([])).toBe("");
    expect(zonesShortWord(["Bed 1"])).toBe("Bed 1 short");
    expect(zonesShortWord(["Bed 1", "Bed 2"])).toBe("Bed 1 and Bed 2 short");
    expect(zonesShortWord(["Bed 1", "Bed 2", "Study"])).toBe("3 zones short");
  });

  it("says both short zones on the card, not the first", () => {
    const { doc, id } = twoShort();
    const sys = doc.systems.find((s) => s.id === id)!;
    const status = cardStatus(doc, pack, basis, sys);
    expect(status.tone).toBe("bad");
    expect(status.text).toMatch(/Bed 1 and Bed 2 short$/);
  });

  it("lists every red thing on the system, one each", () => {
    const { doc, id } = twoShort();
    const sys = doc.systems.find((s) => s.id === id)!;
    const shorts = systemProblems(doc, pack, basis, sys).filter((p) => / short, \d+%$/.test(p.text));
    expect(shorts.map((p) => p.text.replace(/, \d+%$/, ""))).toEqual(["Bed 1 short", "Bed 2 short"]);
  });

  it("keeps one short zone's percent", () => {
    const { doc, id } = twoShort();
    const d = addHead(doc, pack, { systemId: id, zoneId: "bed2", iduModel: "PEFY-P20VMA-E4" });
    const status = cardStatus(d, pack, basis, d.systems.find((s) => s.id === id)!);
    expect(status.text).toMatch(/Bed 1 short, \d+%$/);
  });
});
