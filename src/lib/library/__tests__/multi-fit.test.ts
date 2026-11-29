import path from "node:path";
import { installedPacks, loadInstalledPack } from "@/lib/studio/packs/server";
import type { DataPack } from "@/lib/studio/packs/schema";
import { multiFit } from "../multi-fit";
import { matchUnits } from "../unit-specs";

/* Against the real packs: Isaac's talk of 29 November 2026, a PUMY 140 with
   three 3.6 kW and four 2.8 kW heads. */
const BASE = path.join(process.cwd(), "data/packs");
let packs: DataPack[];
beforeAll(async () => {
  const refs = await installedPacks(BASE);
  packs = await Promise.all(refs.map((r) => loadInstalledPack(r.brand, r.version, BASE).then((p) => p.pack)));
});

describe("will these heads go on that outdoor", () => {
  it("finds a PUMY 140 said that way", () => {
    expect(matchUnits(packs, "PUMY 140").map((u) => u.model)).toContain("PUMY-SP140VKMD2-A");
  });

  it("says no to three 3.6 kW and four 2.8 kW on a PUMY 140: 22 kW, over its 130%", () => {
    const r = multiFit(packs, "PUMY 140", [{ kw: 3.6, count: 3 }, { kw: 2.8, count: 4 }]);
    if ("found" in r) throw new Error(r.found);
    expect(r.fits).toBe(false);
    expect(r.connected).toMatch(/^22 kW, 142% of 15.5 kW$/);
    expect(r.findings.join(" ")).toMatch(/over its 130%/);
    expect(r.limits[0]).toBe("12 heads at most");
  });

  it("says yes to three 3.6 kW and two 2.8 kW: 16.4 kW, 106%", () => {
    const r = multiFit(packs, "PUMY 140", [{ kw: 3.6, count: 3 }, { kw: 2.8, count: 2 }]);
    if ("found" in r) throw new Error(r.found);
    expect(r.fits).toBe(true);
    expect(r.connected).toMatch(/^16.4 kW, 106%/);
  });

  it("says no to thirteen heads, past its twelve", () => {
    const r = multiFit(packs, "PUMY 140", [{ kw: 1.2, count: 13 }]);
    if ("found" in r) throw new Error(r.found);
    expect(r.fits).toBe(false);
    expect(r.findings.join(" ")).toMatch(/13 heads/);
  });

  it("asks for models on a multi-split, whose table is by model, and never guesses from kW", () => {
    const multi = packs.flatMap((p) => p.outdoor_units).find((u) => u.system_type === "multi")!;
    const r = multiFit(packs, multi.model, [{ kw: 2.5, count: 2 }]);
    if ("found" in r) throw new Error(r.found);
    expect(r.fits).toBeNull();
  });

  it("offers the sizes either side of a kW the book has no head for, each checked", () => {
    const r = multiFit(packs, "PUMY 125", [{ kw: 3.5, count: 4 }]);
    if ("found" in r) throw new Error(r.found);
    expect(r.fits).toBeNull();
    expect(r.heads[0]).toMatch(/no VRF head in the book is rated that/);
    expect(r.alternatives).toEqual([
      { instead: "4 x 2.8 kW", fits: true, connected: "11.2 kW, 80% of 14 kW", findings: [] },
      { instead: "4 x 3.6 kW", fits: true, connected: "14.4 kW, 103% of 14 kW", findings: [] },
    ]);
  });

  it("offers nothing when every kW is a size", () => {
    const r = multiFit(packs, "PUMY 140", [{ kw: 3.6, count: 3 }]);
    if ("found" in r) throw new Error(r.found);
    expect(r.alternatives).toBeUndefined();
  });

  it("says when the outdoor isn't in the books", () => {
    expect(multiFit(packs, "ZZZ 999", [])).toEqual({ found: "No outdoor in the data books matches ZZZ 999." });
  });
});
