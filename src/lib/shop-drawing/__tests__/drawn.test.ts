/* A piece drawn from its faces (drawn.ts), the way the drawing page works it: corners tapped on a grid, sizes set,
   the next face carried from the first, and what's kept on the piece. */
import * as fs from "fs";
import * as path from "path";
import { asksOf, carry, closedNow, ext, faceJoins, freshModel, fromSizes, fitAll, insOf, joinsTxt, knownLeg, masksOf, partAt, regions, render, setDim, setFaceJoin, setLeg, shownLegs, toSizes, todoOf, HOME_CAM, type Model, type V2 } from "../drawn";
import { iso, flat, svgString, views } from "../draw";
import { rows, summary, toCheck, change, insTxt } from "../rules";
import { badPieces } from "../validate";
import type { DrawnPiece } from "../types";

/** A face drawn as tapped: its corners on the grid, closed. */
function tapped(m: Model, v: "front" | "top" | "side", pts: V2[]) {
  m.f[v].pts = pts.map((q) => [q[0], q[1]]);
  m.f[v].closed = true;
  closedNow(m, v);
}
/** His case from 10 December: a front 600 across the top, 500 at the left, 300 at the right; the bottom slopes. */
function sloped(): Model {
  const m = freshModel();
  tapped(m, "front", [[68, 136], [306, 136], [306, 272], [68, 374]]);
  expect(setLeg(m, "front", 0, 0, 600)).toBe("");
  expect(setLeg(m, "front", 3, 1, 500)).toBe("");
  expect(setLeg(m, "front", 1, 1, 300)).toBe("");
  return m;
}
const piece = (m: Model, extra: Partial<DrawnPiece> = {}): DrawnPiece => ({
  n: 1, name: "Own piece", kind: "drawn", p: toSizes(m, "Nude"), ends: {}, turn: {}, ins: { mm: 0, type: null, at: "none" }, qty: 1, gauge: null, note: "", spig: [], unset: [], checks: {}, ...extra,
});

describe("a face's sizes", () => {
  it("asks every size a fresh face needs: each straight side, the slope's rise and its across", () => {
    const m = freshModel();
    tapped(m, "front", [[68, 136], [306, 136], [306, 272], [68, 374]]);
    expect(asksOf(m, "front")).toEqual([{ i: 0, ax: 0 }, { i: 1, ax: 1 }, { i: 2, ax: 1 }, { i: 3, ax: 1 }, { i: 2, ax: 0 }]);
  });
  it("works out the rise between a 500 and a 300 end and shows it, black (his screenshot, 10 December)", () => {
    const m = sloped();
    expect(asksOf(m, "front")).toEqual([]);
    expect(knownLeg(m, "front", 2, 1)).toBe(true);
    const f = m.f.front;
    expect(Math.round(Math.abs(f.pts[2][1] - f.pts[3][1]) * f.k)).toBe(200);
    const shown = shownLegs(m, "front");
    /* the rise shows; the slope's across is the top's 600 again, so it doesn't */
    expect(shown.some((d) => d.i === 2 && d.ax === 1 && d.known)).toBe(true);
    expect(shown.some((d) => d.i === 2 && d.ax === 0)).toBe(false);
  });
  it("still shows a drop that equals a side set on the face", () => {
    const m = freshModel();
    tapped(m, "front", [[68, 136], [306, 136], [306, 238], [68, 374]]);
    setLeg(m, "front", 0, 0, 500);
    setLeg(m, "front", 3, 1, 600);
    setLeg(m, "front", 1, 1, 300);
    /* 600 down the left, 300 down the right: the slope drops 300, the same as the right side, and still shows */
    expect(shownLegs(m, "front").some((d) => d.i === 2 && d.ax === 1)).toBe(true);
  });
});

describe("the next face", () => {
  it("comes drawn from the first: its box, its high carried, only its deep to set", () => {
    const m = sloped();
    expect(carry(m, "px")).toBe(true);
    const f = m.f.side;
    expect(f.closed).toBe(true);
    expect(Math.round((Math.max(...f.pts.map((p) => p[1])) - Math.min(...f.pts.map((p) => p[1]))) * f.k)).toBe(500);
    /* both its sides across ask the depth; it's one size */
    expect(asksOf(m, "side").length).toBe(2);
    expect(todoOf(m)).toBe(1);
    setLeg(m, "side", 0, 0, 400);
    const E = ext(m);
    expect([E.X * 2, E.Y * 2, E.Z * 2].map(Math.round)).toEqual([600, 500, 400]);
    expect(todoOf(m)).toBe(0);
  });
});

describe("what's kept", () => {
  it("keeps each face in mm from its top left, and opens again as it was", () => {
    const m = sloped();
    carry(m, "px");
    setLeg(m, "side", 0, 0, 400);
    setFaceJoin(m, "pz", "TDF");
    const p = toSizes(m, "Rubber 10 mm");
    expect(p.v.front!.pts).toEqual([[0, 0], [600, 0], [600, 300], [0, 500]]);
    expect(p.v.side!.pts).toEqual([[0, 0], [400, 0], [400, 500], [0, 500]]);
    expect([p.X, p.Y, p.Z, p.todo]).toEqual([600, 500, 400, 0]);
    expect(p.fk.pz!.parts[0].join).toBe("TDF");
    const back = fromSizes(JSON.parse(JSON.stringify(p)));
    fitAll(back);
    expect(toSizes(back, "Rubber 10 mm")).toEqual(p);
  });
  it("is said in the make-up: its size, what's open, the insulation, nothing to check", () => {
    const m = sloped();
    carry(m, "px");
    setLeg(m, "side", 0, 0, 400);
    setFaceJoin(m, "pz", "TDF");
    setFaceJoin(m, "nz", "TDF");
    const pc = piece(m);
    pc.p.ins = "Duct wrap R1.0";
    expect(summary(pc)).toBe("600 wide, 500 high, 400 deep, Front TDF, Back TDF");
    expect(joinsTxt(pc.p)).toBe("Front TDF, Back TDF");
    expect(insTxt(pc)).toBe("Duct wrap R1.0");
    expect(insOf("Duct wrap R1.0")).toEqual({ mm: 36, type: "Fibreglass", at: "out" });
    expect(insOf("Rubber 13 mm")).toEqual({ mm: 13, type: "Rubber", at: null });
    expect(toCheck(pc)).toBe(0);
    expect(rows(pc).map((r) => r.t)).toEqual(["Piece", "Overall", "Open", "Insulation", "Quantity", "Metal", "Note"]);
    expect("err" in change(pc, "W", 100)).toBe(true);
  });
  it("counts what's still to set as to check", () => {
    const m = freshModel();
    tapped(m, "front", [[68, 136], [306, 136], [306, 272], [68, 374]]);
    const pc = piece(m);
    /* across: the top or the slope's across; up: two of the three; and how deep, which a front doesn't give */
    expect(pc.p.todo).toBe(4);
    expect(toCheck(pc)).toBe(4);
    expect(rows(pc).find((r) => r.k === "drawn:todo")?.w).toBe("To check");
  });
  it("counts a height no face gives as to set, and says it as a ? (piece 10, drawn from above alone, 16 December)", () => {
    const m = freshModel();
    tapped(m, "top", [[68, 136], [306, 102], [306, 238], [68, 272]]);
    setLeg(m, "top", 0, 0, 200);
    setLeg(m, "top", 0, 1, 75);
    setLeg(m, "top", 3, 1, 250);
    setLeg(m, "top", 1, 1, 250);
    expect(asksOf(m, "top")).toEqual([]);
    /* the top's sides are all set; how high it is, nothing gives */
    expect(todoOf(m)).toBe(1);
    const pc = piece(m);
    expect(summary(pc)).toBe("200 wide, ? high, 325 deep, closed all round");
    expect(rows(pc).find((r) => r.k === "drawn:size")?.s).toBe("200 wide, ? high, 325 deep");
    expect(toCheck(pc)).toBe(1);
    setDim(m, "y", 110);
    expect(todoOf(m)).toBe(0);
    expect(summary(piece(m))).toBe("200 wide, 110 high, 325 deep, closed all round");
  });
  it("passes the save's checks, and a broken one doesn't", () => {
    const m = sloped();
    const pc = piece(m, { pic: "data:image/png;base64,AAAA" });
    expect(badPieces([pc])).toBeNull();
    expect(badPieces([{ ...pc, pic: "javascript:alert(1)" }])).toMatch(/picture/);
    expect(badPieces([{ ...pc, p: { ...pc.p, v: {} } }])).toMatch(/no face/);
    const crossed = JSON.parse(JSON.stringify(pc)) as DrawnPiece;
    crossed.p.v.front!.pts = [[0, 0], [100, 100], [100, 0], [0, 100]];
    expect(badPieces([crossed])).toMatch(/cross/);
    const bad = JSON.parse(JSON.stringify(pc)) as DrawnPiece;
    bad.p.v.front!.ends = { 0: "Glue" as never };
    expect(badPieces([bad])).toMatch(/join/);
    expect(badPieces([{ ...pc, p: { ...pc.p, ins: "Foam" } }])).toMatch(/insulation/);
  });
});

describe("on the sheet", () => {
  it("draws each drawn face flat, with the sizes its drawing showed, the rise among them", () => {
    const m = sloped();
    carry(m, "px");
    setLeg(m, "side", 0, 0, 400);
    const pc = piece(m);
    const V = views(pc);
    expect(V.map((v) => v.name)).toEqual(["Front", "Right side"]);
    expect(V[0].dims.map((d) => d.text).sort()).toEqual(["300", "500", "600", "Rise 200"].sort());
    const svg = svgString(flat(V[0], 320, 240, {}));
    expect(svg).toContain("Rise 200");
    /* written out to look at, when asked */
    if (process.env.DRAWN_OUT) fs.writeFileSync(path.join(process.env.DRAWN_OUT, "front.svg"), svg);
  });
  it("shows its 3D as the picture the page took, and as its box with none", () => {
    const pc = piece(sloped(), { pic: "data:image/png;base64,AAAA" });
    expect(svgString(iso(pc, 200, 160, {}))).toContain('href="data:image/png;base64,AAAA"');
    const none = svgString(iso({ ...pc, pic: undefined }, 200, 160, {}));
    expect(none).not.toContain("<image");
    expect(none).toContain("<path");
  });
});

describe("the 3D", () => {
  it("finds the piece, each point by the face it's on, and leaves the rest clear", () => {
    const m = sloped();
    carry(m, "px");
    setLeg(m, "side", 0, 0, 400);
    setFaceJoin(m, "pz", "Raw");
    const sh = render(m, HOME_CAM, masksOf(m), 0.5, 343, 380);
    const faces = new Set<number>();
    let on = 0, dark = 0;
    for (let i = 0; i < sh.cw * sh.ch; i++) if (sh.base[i * 4 + 3]) { on++; faces.add(sh.fid[i]); if (sh.base[i * 4] === 112) dark++; }
    expect(on).toBeGreaterThan(sh.cw * sh.ch * 0.1);
    expect(on).toBeLessThan(sh.cw * sh.ch * 0.9);
    /* the front, the top and the right side toward you; the front open, so you see in, dark */
    expect([...faces].filter(Boolean).length).toBeGreaterThanOrEqual(3);
    expect(dark).toBeGreaterThan(0);
    expect(sh.lb.map((l) => l.k).sort()).toEqual(["px", "py", "pz"]);
  });
});

/* Found drawing his sketches in the simulator, 16 December 2026. */
/** An L seen from the side: 90 along the top, down 100, a 50 step, down 120, 140 along the bottom, 220 up the front. */
function stepped(): Model {
  const m = freshModel();
  tapped(m, "side", [[68, 102], [170, 102], [170, 204], [238, 204], [238, 340], [68, 340]]);
  expect(setLeg(m, "side", 0, 0, 90)).toBe("");
  expect(setLeg(m, "side", 1, 1, 100)).toBe("");
  expect(setLeg(m, "side", 2, 0, 50)).toBe("");
  expect(setLeg(m, "side", 5, 1, 220)).toBe("");
  setDim(m, "x", 220);
  return m;
}
describe("16 December: his sketches", () => {
  it("takes an L's two back ends as two parts, so one can be Raw on its own (piece 24)", () => {
    const m = stepped();
    carry(m, "nz");
    expect(regions(m, "nz")).toHaveLength(2);
    setFaceJoin(m, "nz", "Closed");
    expect(m.fk.nz.parts).toHaveLength(2);
    /* the lower one, made Raw on its own */
    const low = m.fk.nz.parts.reduce((a, b) => (b.p[1] > a.p[1] ? b : a));
    low.join = "Raw";
    expect(faceJoins(m, "nz")).toBe("Raw");
    const mk = masksOf(m).nz!;
    const R = regions(m, "nz"), on = R.map((r) => mk[Math.round(r.p[1]) * 343 + Math.round(r.p[0])]);
    expect(on.filter(Boolean)).toHaveLength(1);
    expect(partAt(m, "nz", low.p[0], low.p[1])).toBe(m.fk.nz.parts.indexOf(low));
  });
  it("says the whole face's join for each of its parts, and in the middle of each, not a corner (piece 18)", () => {
    const m = sloped();
    setFaceJoin(m, "pz", "End cap");
    setFaceJoin(m, "nz", "Slide");
    const svg = svgString(flat(views(piece(m))[0], 343, 300, {}));
    const at = (t: string) => { const r = new RegExp(`<text x="([\\d.]+)" y="([\\d.]+)"[^>]*>${t}<`).exec(svg)!; return [+r[1], +r[2]]; };
    const a = at("End cap"), b = at("Slide at the back");
    /* one under the other, clear */
    expect(Math.abs(a[1] - b[1])).toBeGreaterThan(10);
    /* well inside, not by the top left corner */
    expect(a[0]).toBeGreaterThan(120);
  });
  it("puts a length set only on the 3D on a view, as the box the others give (piece 18's 1160)", () => {
    const m = freshModel();
    tapped(m, "front", [[68, 136], [306, 136], [306, 374], [68, 374]]);
    setLeg(m, "front", 0, 0, 250);
    setLeg(m, "front", 3, 1, 230);
    setDim(m, "z", 1160);
    const V = views(piece(m));
    expect(V.map((v) => v.name)).toEqual(["Front", "Right side"]);
    expect(V[1].dims.map((d) => d.text)).toContain("1160");
  });
  it("shows a face drawn from the others with each size once (a top showed 220 three times)", () => {
    const m = stepped();
    carry(m, "py");
    const L = shownLegs(m, "top");
    expect(L.filter((d) => d.ax === 0)).toHaveLength(1);
    expect(L.filter((d) => d.ax === 1)).toHaveLength(1);
  });
  it("keeps a size's number off the one beside it on the sheet", () => {
    const m = sloped();
    const svg = svgString(flat(views(piece(m))[0], 343, 300, {}));
    const T = [...svg.matchAll(/<text x="([\d.]+)" y="([\d.]+)"[^>]*>([^<]+)</g)].map((r) => ({ x: +r[1], y: +r[2], t: r[3] }))
      /* a number with a halo is written twice, in the same place */
      .filter((a, i, A) => A.findIndex((b) => b.x === a.x && b.y === a.y && b.t === a.t) === i);
    expect(T.length).toBeGreaterThan(3);
    for (const a of T) for (const b of T) if (a !== b) expect(Math.abs(a.x - b.x) > 8 || Math.abs(a.y - b.y) > 8).toBe(true);
  });
  it("draws a slanted underside seen from level as a face, not solid black (piece 13)", () => {
    const m = sloped();
    carry(m, "px");
    setLeg(m, "side", 0, 0, 500);
    for (const pitch of [0, -20]) {
      const s = render(m, { ...HOME_CAM, pitch, pan: [0, 0] }, masksOf(m), 1, 343, 380);
      let on = 0, blk = 0;
      for (let i = 0; i < s.cw * s.ch; i++) if (s.base[i * 4 + 3]) { on++; if (s.base[i * 4] === 5) blk++; }
      expect(blk / on).toBeLessThan(0.25);
    }
  });
});
