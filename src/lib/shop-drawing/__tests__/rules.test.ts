import { KINDS, fitSpig, addJoined, canJoin, canPress, endSize, newOwn, ownCorners, blankOf, centreTr, txt, trPlace, addSpig, centreSpig, change, removePiece, syncJoins, faceList, faceOf, faceSub, isOpen, lineName, newPiece, nextFace, placeSpig, rows, spGaps, summary, val, shareState, spArea, spTooFlat, toCheck, totalToCheck } from "../rules";
import { told, NOT_UNDERSTOOD } from "../told";
import { badPieces } from "../validate";
import { iso, flat, views, viewOpts, svgString, DEFCAM, dragCam, turned } from "../draw";
import { SAMPLE } from "../sample";
import type { BoxPiece, ElbowPiece, FormPiece, OwnPiece, Piece } from "../types";

const fresh = (): Piece[] => JSON.parse(JSON.stringify(SAMPLE));
const elbow = () => fresh()[0] as ElbowPiece;
const box = () => fresh()[1] as BoxPiece;
const okFollow = (r: ReturnType<typeof change>) => {
  if ("err" in r) throw new Error(r.err);
  return r.follow;
};

const pyrl = (): ElbowPiece => {
  const pc = newPiece("Radius heel elbow", 1) as ElbowPiece;
  pc.p = { W: 915, L: 1090, H: 400, R: 400, A: 360, B: 70 };
  pc.unset = [];
  return pc;
};
/** A bend with no straights past its ends: its openings are its overall. */
const plainBend = (): ElbowPiece => {
  const pc = newPiece("Square throat radius bend", 1) as ElbowPiece;
  pc.p = { ...pc.p, L: 400, H: 400, A: 0, B: 0 };
  return pc;
};
const moved = (f: ReturnType<typeof okFollow>) => f.map((x) => `${x.name} ${x.from}→${x.to}`);

describe("an elbow with a square throat (the Pyrl Rd elbow, as mocked 30 November)", () => {
  it("the throat moved: the openings stay, the overall grows", () => {
    const pc = pyrl();
    expect(moved(okFollow(change(pc, "A", 400)))).toEqual(["Length, overall 1090→1130", "Straight 690→730"]);
    expect([val(pc, "E"), pc.p.L]).toEqual([730, 1130]);
  });
  it("an opening moved: the overall stays, the throat takes it up", () => {
    const pc = pyrl();
    expect(moved(okFollow(change(pc, "E", 800)))).toEqual(["Throat across 360→290"]);
    okFollow(change(pc, "E", 1090));
    expect(pc.p.A).toBe(0);
    const up = pyrl();
    expect(moved(okFollow(change(up, "F", 450)))).toEqual(["Height, overall 400→450", "Throat up 70→0"]);
  });
  it("the overall moved: the openings stay, the throat comes in, the heel to fit", () => {
    const pc = pyrl();
    expect(moved(okFollow(change(pc, "H", 350)))).toEqual(["Heel R400→R350", "Throat up 70→20", "Straight 690→740"]);
    expect(val(pc, "F")).toBe(330);
  });
  it("a heel pressed into the throat is refused and nothing moves; moved there by another line, it comes in", () => {
    const pc = pyrl();
    pc.p.B = 500;
    pc.p.H = 830;
    const was = JSON.stringify(pc.p);
    expect(change(pc, "R", 800)).toEqual({ err: "A heel of R800 would cut into the throat. R730 at most here." });
    expect(JSON.stringify(pc.p)).toBe(was);
    const pc2 = pyrl();
    const f = okFollow(change(pc2, "E", 300));
    expect(pc2.p.R).toBe(330);
    expect(f.find((x) => x.name === "Heel")).toMatchObject({ to: "R330", why: "To clear the throat" });
  });
  it("only a throat may be 0, and a plain elbow's length is still its bottom end", () => {
    expect(change(pyrl(), "E", 0)).toEqual({ err: "Give it a size in mm." });
    const pc = pyrl();
    okFollow(change(pc, "A", 0));
    expect(pc.p).toMatchObject({ A: 0, L: 730 });
    const plain = elbow();
    okFollow(change(plain, "L", 900));
    expect(plain.p).toMatchObject({ L: 900, A: 0 });
  });
  it("names, rows, the summary and a save hold the throat", () => {
    const pc = pyrl();
    expect(lineName(pc, "L")[0]).toBe("Length, overall");
    expect(summary(pc)).toBe("915 × 730 tdf to 915 × 330 tdf, 1090 × 400 overall");
    expect(rows(pc).map((r) => r.k)).toEqual(expect.arrayContaining(["line:A", "line:L"]));
    expect(badPieces([pc])).toBeNull();
    expect(badPieces([{ ...pc, p: { ...pc.p, A: 1090 } }])).toMatch(/throat/);
    expect(badPieces([{ ...pc, p: { ...pc.p, B: 500, H: 830, R: 800 } }])).toMatch(/cut into the throat/);
  });
  it("draws every opening, throat and overall to be pressed", () => {
    const pc = pyrl();
    const o = viewOpts(pc, { hit: true });
    const tags = new Set<string>();
    for (const m of iso(pc, 340, 190, o).marks) if (m.k === "hit") tags.add(m.tag);
    for (const v of views(pc)) for (const m of flat(v, 340, 230, o).marks) if (m.k === "hit") tags.add(m.tag);
    for (const t of ["W", "L", "H", "R", "S", "A", "B", "E", "F"]) expect(tags).toContain(t);
  });
});

describe("a change to one line moves the lines it joins", () => {
  it("a heel bigger than the height takes the height, and the straight follows", () => {
    const pc = elbow();
    const f = okFollow(change(pc, "R", 400));
    expect(pc.p).toMatchObject({ R: 400, H: 400, L: 745 });
    expect(f.map((x) => `${x.name} ${x.from}→${x.to}`)).toEqual(["Height 340→400", "Straight 405→345"]);
  });
  it("a height under the heel brings the heel down", () => {
    const pc = elbow();
    const f = okFollow(change(pc, "H", 300));
    expect(pc.p.R).toBe(300);
    expect(f[0]).toMatchObject({ name: "Heel", from: "R340", to: "R300" });
  });
  it("a length under the heel brings the heel down and the straight goes to 0", () => {
    const pc = elbow();
    const f = okFollow(change(pc, "L", 200));
    expect(pc.p).toMatchObject({ L: 200, R: 200 });
    expect(f.find((x) => x.name === "Straight")).toMatchObject({ to: "0", why: "The heel runs to the end" });
  });
  it("the straight sets the length, the heel staying put", () => {
    const pc = elbow();
    okFollow(change(pc, "S", 100));
    expect(pc.p).toMatchObject({ L: 440, R: 340 });
  });
  it("refuses only what no shape can take", () => {
    expect(change(elbow(), "W", 0)).toEqual({ err: "Give it a size in mm." });
    expect(change(elbow(), "W", 4001)).toEqual({ err: "That is longer than a sheet. 4000 at most." });
    expect(change(elbow(), "W", NaN)).toHaveProperty("err");
  });
  it("a box's depth is one line while both ends match", () => {
    const pc = box();
    pc.p.D0 = 745;
    okFollow(change(pc, "D1", 800));
    expect(pc.p).toMatchObject({ D0: 800, D1: 800 });
  });
  it("a tapered box keeps its ends apart", () => {
    const pc = box();
    okFollow(change(pc, "D0", 1000));
    expect(pc.p).toMatchObject({ D0: 1000, D1: 745 });
  });
  it("a box with nothing left to taper settles its shape question", () => {
    const pc = box();
    okFollow(change(pc, "D0", 745));
    expect(pc.checks.shape.a).toBeNull();
    okFollow(change(pc, "H0", 530));
    expect(pc.checks.shape.a).toBe("no");
  });
});

describe("spigots", () => {
  const ret = () => {
    const pc = newPiece("Return box", 3) as BoxPiece;
    pc.unset = [];
    return pc;
  };
  it("a 14 in on a 210 high face becomes an oval of the same perimeter", () => {
    const pc = ret();
    addSpig(pc, "back", 14);
    expect(pc.spig[0]).toMatchObject({ shape: "oval", w: 458, h: 160, d: 350 });
    expect(spArea(pc.spig[0])).toBe(70);
    expect(spTooFlat(pc.spig[0])).toBe(true);
  });
  it("goes round again when the box grows, and says so", () => {
    const pc = ret();
    addSpig(pc, "back", 14);
    const f = okFollow(change(pc, "H0", 400));
    expect(pc.spig[0].shape).toBe("round");
    expect(f[0]).toMatchObject({ name: "Spigot, back", from: "oval 458 × 160", to: "14 in round" });
  });
  it("too big for any face is flagged, not dropped", () => {
    const pc = ret();
    addSpig(pc, "left", 16);
    expect(pc.spig[0].shape).toBe("nofit");
    expect(toCheck(pc)).toBe(1);
  });
});

describe("telling Tiff", () => {
  it("reads a heel and moves the height with it", () => {
    const r = told(fresh(), "make the heel 400", 0);
    expect(r.said).toBe("Heel radius R340 → R400, height 340 → 400, straight 405 → 345.");
    expect((r.pieces[0] as ElbowPiece).p.H).toBe(400);
  });
  it("finds the piece by number", () => {
    const r = told(fresh(), "piece 2 745 deep", 0);
    expect(r.piece).toBe(1);
    expect((r.pieces[1] as BoxPiece).p).toMatchObject({ D0: 745, D1: 745 });
  });
  it("puts a spigot on, oval when it must be", () => {
    const ps = fresh();
    ps.push(newPiece("Return box", 3)!);
    const r = told(ps, "14 inch spigot on the back", 2);
    expect(r.said).toBe("14 in spigot on the back, made oval 458 × 160 to fit 210 high.");
  });
  it("sets an end, with its turnout size", () => {
    const r = told(fresh(), "bottom end turnout 25", 0);
    expect(r.pieces[0].ends.bottom).toBe("Turnout");
    expect(r.pieces[0].turn.bottom).toBe(25);
  });
  it("insulation by kind and place", () => {
    const r = told(fresh(), "25 fibreglass insulation inside", 0);
    expect(r.pieces[0].ins).toMatchObject({ mm: 25, type: "Fibreglass", at: "in" });
    expect(r.pieces[0].checks.insul.a).toBe("in");
  });
  it("adds a piece", () => {
    const r = told(fresh(), "add a straight duct", 0);
    expect(r.pieces).toHaveLength(3);
    expect(r.piece).toBe(2);
  });
  it("names and notes", () => {
    expect(told(fresh(), "call it supply plenum", 1).pieces[1].name).toBe("Supply plenum");
    expect(told(fresh(), "note sits on the elbow", 1).pieces[1].note).toBe("Sits on the elbow");
  });
  it("a size already drawn still sets an orange size", () => {
    const ps = fresh();
    ps.push(newPiece("Return box", 3)!);
    const r = told(ps, "200 deep and 210 high", 2);
    expect(r.pieces[2].unset).toEqual(["W"]);
  });
  it("says nothing it didn't understand, and changes nothing", () => {
    const ps = fresh();
    const r = told(ps, "hello there", 0);
    expect(r).toMatchObject({ said: "", changed: false });
    expect(r.pieces).toBe(ps);
    expect(NOT_UNDERSTOOD).toMatch(/which line/);
  });
});

describe("shared, then changed", () => {
  it("the same drawing is the same state whatever order its keys come back in", () => {
    const a = fresh();
    const b = JSON.parse(JSON.stringify(a, (k, v) => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).reverse()) : v)));
    expect(shareState(a, "x")).toBe(shareState(b, "x"));
    (b[0] as ElbowPiece).p.W = 1200;
    expect(shareState(a, "x")).not.toBe(shareState(b, "x"));
  });
});

describe("rows and counts", () => {
  it("counts what is still to check", () => {
    expect(totalToCheck(fresh())).toBe(4);
  });
  it("lists the make-up in the terms page's words", () => {
    const r = rows(elbow());
    expect(r.map((x) => x.t)).toEqual(["Piece", "Bottom end", "Side end", "Heel", "Insulation", "Quantity", "Metal", "Note"]);
    expect(r.find((x) => x.t === "Insulation")!.w).toBe("To check");
  });
});

describe("what may be saved", () => {
  it("takes the sample", () => expect(badPieces(fresh())).toBeNull());
  it("refuses a heel past the height", () => {
    const ps = fresh();
    (ps[0] as ElbowPiece).p.R = 900;
    expect(badPieces(ps)).toMatch(/heel/);
  });
  it("refuses an end outside the terms", () => {
    const ps = fresh();
    (ps[0].ends as Record<string, string>).bottom = "Glued";
    expect(badPieces(ps)).toMatch(/terms/);
  });
  it("refuses too many pieces and non-lists", () => {
    expect(badPieces({})).toMatch(/list/);
    expect(badPieces(Array.from({ length: 61 }, () => fresh()[0]))).toMatch(/60/);
  });
});

describe("drawing", () => {
  it("every sized line on every view can be pressed", () => {
    for (const pc of fresh()) {
      const o = viewOpts(pc, { hit: true });
      const tags = new Set<string>();
      for (const m of iso(pc, 340, 190, o).marks) if (m.k === "hit") tags.add(m.tag);
      for (const v of views(pc)) for (const m of flat(v, 170, 160, o).marks) if (m.k === "hit") tags.add(m.tag);
      const want = pc.kind === "elbow" ? ["W", "L", "H", "R", "S"] : ["W", "D0", "D1", "H0", "H1"];
      for (const t of want) expect(tags).toContain(t);
    }
  });
  it("draws a spigot that can be pressed", () => {
    const pc = newPiece("Return box", 1) as BoxPiece;
    addSpig(pc, "back", 14);
    const o = viewOpts(pc, { hit: true });
    expect(iso(pc, 340, 190, o).marks.some((m) => m.k === "hit" && m.tag === "SP0")).toBe(true);
  });
  it("turns, and knows when it has", () => {
    const c = dragCam(DEFCAM, 50, -20);
    expect(turned(c)).toBe(true);
    expect(turned(DEFCAM)).toBe(false);
    expect(c.pitch).toBeLessThan(DEFCAM.pitch);
  });
  it("writes clean SVG at any angle", () => {
    for (const cam of [DEFCAM, { yaw: -120, pitch: 70 }, { yaw: 200, pitch: -60 }]) {
      for (const pc of fresh()) {
        const s = svgString(iso(pc, 340, 190, viewOpts(pc, { cam })));
        expect(s).not.toMatch(/NaN|undefined|Infinity/);
        expect(s.startsWith("<svg")).toBe(true);
      }
    }
  });
});

describe("a piece set by its faces (Isaac, 30 November 2026: \"pick a side from a 3d shape then adjust size\")", () => {
  it("an elbow's faces carry their own sizes, and Next goes to the first still to set", () => {
    const pc = plainBend();
    expect(faceList(pc).map((f) => f.id)).toEqual(["bottom", "side", "heel", "cheek"]);
    expect(nextFace(pc, "side")).toBe("bottom");
    okFollow(change(pc, "W", 915));
    okFollow(change(pc, "L", 730));
    okFollow(change(pc, "H", 330));
    okFollow(change(pc, "R", 330));
    expect(nextFace(pc, null)).toBeNull();
    okFollow(change(pc, "A", 360));
    expect(faceList(pc).map((f) => f.id)).toContain("throat");
    expect(faceSub(pc, faceOf(pc, "bottom")!)).toBe("915 × 730, TDF");
    expect(faceOf(pc, "bottom")!.tags).toEqual(["W", "E"]);
  });
  it("a box's open face takes no spigot; a closed one says what's on it", () => {
    const pc = newPiece("Plenum box", 1) as BoxPiece;
    expect(isOpen(pc, "front")).toBe(true);
    addSpig(pc, "back", 14);
    expect(faceSub(pc, faceOf(pc, "back")!)).toBe("— × —, closed, a 14 in spigot");
    pc.unset = [];
    expect(faceSub(pc, faceOf(pc, "back")!)).toBe("1150 × 300, closed, a 14 in spigot");
  });
  it("a spigot is put where it's dragged, in 5s, never nearer an edge than 25, and centred again", () => {
    const pc = newPiece("Plenum box", 1) as BoxPiece;
    const i = addSpig(pc, "back", 14);
    const sp = pc.spig[i];
    expect(spGaps(pc, sp).map((g) => g[1])).toEqual([372, 372, 25, 25]);
    placeSpig(pc, sp, 300, 999);
    expect(spGaps(pc, sp)).toEqual([["left end", 95], ["right end", 648], ["bottom", 25], ["top", 25]]);
    placeSpig(pc, sp, -500, 0);
    expect(spGaps(pc, sp)[0]).toEqual(["left end", 25]);
    centreSpig(sp);
    expect(spGaps(pc, sp)[0][1]).toBe(372);
    expect(badPieces([pc])).toBeNull();
    expect(badPieces([{ ...pc, spig: [{ ...sp, x: -4 }] }])).toMatch(/where a spigot sits/);
  });
  it("the 3D is hollow: an open end shows the inside, with its frame and its lining; its faces are pressed by name", () => {
    const pc = elbow();
    pc.ins = { mm: 25, type: "Fibreglass", at: "in" };
    const sc = iso(pc, 340, 190, viewOpts(pc, { hit: true, faces: true, cam: { yaw: 72, pitch: 14 } }));
    const fills = sc.marks.filter((m) => m.k === "path").map((m) => (m as { fill?: string }).fill);
    expect(fills).toContain("#050505");
    expect(sc.marks.some((m) => m.k === "hit" && m.tag === "face:side")).toBe(true);
    expect(sc.marks.some((m) => m.k === "text" && m.text === "Side end")).toBe(true);
    expect(sc.marks.some((m) => m.k === "hit" && m.tag === "W")).toBe(false);
  });
  it("a spigot on its face can be gripped, and its gaps drawn", () => {
    const pc = newPiece("Plenum box", 1) as BoxPiece;
    addSpig(pc, "front", 10);
    pc.ends = {};
    const sc = iso(pc, 340, 190, viewOpts(pc, { hit: true, faces: true, gaps: [0] }));
    expect(sc.grips?.[0]).toMatchObject({ i: 0, x: 575 });
    expect(sc.marks.filter((m) => m.k === "text" && /^\d+$/.test(m.text)).map((m) => (m as { text: string }).text)).toEqual(["450", "450", "25", "25"]);
  });
});

describe("pieces joined end to end (Isaac, 30 November 2026: \"add a function to start new connecting piece\")", () => {
  const pyrlElbow = () => {
    const el = plainBend();
    for (const [t, v] of [["W", 915], ["L", 730], ["H", 330], ["R", 330]] as const) okFollow(change(el, t, v));
    el.ins = { mm: 25, type: "Rubber", at: "in" };
    return el;
  };
  it("a straight duct on the side end takes its size, join and lining; both keep the join", () => {
    const out = addJoined([pyrlElbow()], "Straight duct", 0, "side")!;
    const duct = out[1] as BoxPiece;
    expect(duct.p).toMatchObject({ D0: 915, D1: 915, H0: 330, H1: 330 });
    expect(duct.ends.left).toBe("TDF");
    expect(duct.ins).toEqual({ mm: 25, type: "Rubber", at: "in" });
    expect(duct.unset).toEqual(["W"]);
    expect(duct.joins).toEqual([{ end: "left", to: 1, toEnd: "side" }]);
    expect(out[0].joins).toEqual([{ end: "side", to: 2, toEnd: "left" }]);
    expect(rows(duct).find((r) => r.k === "end:left")?.s).toBe("TDF, 915 × 330, joins piece 1");
    expect(badPieces(out)).toBeNull();
  });
  it("a joined end that changes moves the other, and says so", () => {
    const out = addJoined([pyrlElbow()], "Straight duct", 0, "side")!;
    okFollow(change(out[0], "W", 1000));
    const r = syncJoins(out, 0);
    expect(r.follow).toEqual([{ name: "Piece 2, left end", from: "915 × 330", to: "1000 × 330", why: "Joined to this side end" }]);
    expect((r.pieces[1] as BoxPiece).p).toMatchObject({ D0: 1000, H0: 330 });
    expect((out[1] as BoxPiece).p.D0).toBe(915);
  });
  it("only an open end takes a piece; a piece taken off takes its joins", () => {
    const pc = newPiece("Plenum box", 1)!;
    expect(addJoined([pc], "Straight duct", 0, "back")).toBeNull();
    const out = addJoined([pyrlElbow()], "Straight duct", 0, "side")!;
    const off = removePiece(out, 1);
    expect(off[0].joins).toEqual([]);
    expect(badPieces([{ ...out[1], joins: [{ end: "left", to: 0, toEnd: "side" }] }])).toMatch(/a join/);
  });
  it("a spigot seen from inside is a hole, and the lining shows however long the piece", () => {
    const pc = newPiece("Return box", 1) as BoxPiece;
    Object.assign(pc.p, { W: 2000, D0: 300, D1: 300, H0: 300, H1: 300 });
    pc.ins = { mm: 10, type: "Rubber", at: "in" };
    addSpig(pc, "back", 10);
    const sc = iso(pc, 340, 190, viewOpts(pc, { cam: { yaw: 15, pitch: 12 } }));
    expect(sc.marks.some((m) => m.k === "path" && (m as { fill?: string }).fill === "rgba(5,5,5,.62)")).toBe(true);
    expect(sc.marks.some((m) => m.k === "path" && (m as { fill?: string }).fill === "#050505")).toBe(true);
  });
});

describe('a transition, and sizes blank till given (Isaac, 1 December 2026: "Yes, build it")', () => {
  const given = () => {
    const pc = newPiece("Transition", 1) as BoxPiece;
    pc.unset = [];
    return pc;
  };
  it("a new piece's sizes are blank, and so is what's worked out from them", () => {
    const pc = newPiece("Transition", 1) as BoxPiece;
    for (const t of ["W", "C0", "T", "D0", "H1", "Y", "YU", "Z", "ZU"] as const) expect(txt(pc, t)).toBe("");
    expect(summary(pc)).toBe("— × — TDF to — × — TDF, — long");
    expect(trPlace(pc)).toBe("—");
    const el = plainBend();
    expect(txt(el, "S")).toBe("");
    expect(summary(el)).toBe("— × — tdf to — × — tdf");
    change(el, "L", 500);
    expect(txt(el, "L")).toBe("500");
    expect(txt(el, "S")).toBe("");
    change(el, "R", 300);
    expect(txt(el, "S")).toBe("200");
  });
  it("a blank line draws orange with no number, and a pressable one blue", () => {
    const pc = newPiece("Straight duct", 1) as BoxPiece;
    const front = flat(views(pc)[0], 340, 190, viewOpts(pc, { hit: true }));
    expect(front.marks.some((m) => m.k === "text" && m.text === "1200")).toBe(false);
    expect(front.marks.some((m) => m.k === "path" && m.stroke === "#F97316")).toBe(true);
    change(pc, "W", 1200);
    const again = flat(views(pc)[0], 340, 190, viewOpts(pc, { hit: true }));
    expect(again.marks.find((m) => m.k === "text" && m.text === "1200")).toMatchObject({ fill: "#2563EB" });
    const pdf = flat(views(pc)[0], 340, 190, viewOpts(pc));
    expect(pdf.marks.find((m) => m.k === "text" && m.text === "1200")).toMatchObject({ fill: "#050505" });
  });
  it("a box's right end is blank till its left is given", () => {
    const pc = newPiece("Plenum box", 1) as BoxPiece;
    expect(blankOf(pc, "D1")).toBe(true);
    change(pc, "D0", 400);
    expect(blankOf(pc, "D1")).toBe(false);
    expect(pc.p.D1).toBe(400);
  });
  it("the taper is what the straights leave, and a straight can't take all of it", () => {
    const pc = given();
    expect(val(pc, "T")).toBe(500);
    const r = change(pc, "W", 800);
    expect("follow" in r && r.follow.map((f) => f.name)).toEqual(["Taper"]);
    expect(val(pc, "T")).toBe(700);
    expect(change(pc, "C0", 800)).toEqual({ err: "That leaves no taper. 740 at most, or make it longer." });
    change(pc, "T", 300);
    expect(pc.p.W).toBe(400);
  });
  it("a centred right end stays centred; one put off-centre keeps its bottom", () => {
    const pc = given();
    change(pc, "H1", 300);
    expect(pc.p.Y).toBe(50);
    expect(val(pc, "YU")).toBe(50);
    change(pc, "Y", 0);
    expect(val(pc, "YU")).toBe(100);
    change(pc, "H1", 350);
    expect(pc.p.Y).toBe(0);
    expect(val(pc, "YU")).toBe(50);
    centreTr(pc, "Y");
    expect(pc.p.Y).toBe(25);
  });
  it("a gap may be past the edge", () => {
    const pc = given();
    change(pc, "ZU", -50);
    expect(pc.p.Z).toBe(250);
    expect(txt(pc, "ZU")).toBe("50 past");
    expect(trPlace(pc)).toBe("centred up and down; 250 behind, 50 past the front");
  });
  it("its faces, rows and spigots", () => {
    const pc = given();
    expect(faceList(pc).map((f) => f.id)).toEqual(["left", "right", "front", "top", "back", "bottom"]);
    expect(faceSub(pc, faceOf(pc, "front")!)).toBe("600 long, 500 of it taper, centred up and down");
    expect(rows(pc).find((r) => r.k === "line:W")?.s).toBe("600: 50 straight, 500 taper, 50 straight");
    expect(rows(pc).some((r) => r.k === "spig:new")).toBe(false);
    pc.ends.left = "Closed";
    expect(rows(pc).some((r) => r.k === "spig:new")).toBe(true);
    expect(badPieces([pc])).toBeNull();
    expect(badPieces([{ ...pc, p: { ...pc.p, C0: 300, C1: 300 } }])).toBe("Piece 1: the straights leave no taper.");
  });
  it("drawn in 3D, front and from above", () => {
    const pc = given();
    const sc = iso(pc, 300, 220, viewOpts(pc, { hit: true }));
    expect(sc.marks.length).toBeGreaterThan(20);
    const v = views(pc);
    expect(v.map((x) => x.name)).toEqual(["Front", "From above"]);
    expect(v[0].dims.map((d) => d.t)).toEqual(["C0", "T", "C1", "W", "H0", "H1", "Y", "YU"]);
  });
  it("is added and said by words", () => {
    const r = told([], "add a transition", 0);
    expect(r.pieces[0].name).toBe("Transition");
    const s = told(r.pieces, "length 900", 0);
    expect(s.said).toBe("Length 900 set.");
  });
});

describe('a square bend, and a piece drawn by hand (Isaac, 1 December 2026: "Build these pieces out carefully")', () => {
  const sq = () => {
    const pc = newPiece("Square bend", 1) as ElbowPiece;
    for (const [t, v] of [["W", 600], ["L", 400], ["H", 400]] as const) okFollow(change(pc, t, v));
    return pc;
  };
  it("only the standard pieces are on the list: the made-up ones are drawn by hand", () => {
    expect(KINDS.map((k) => k.name)).toEqual(["Straight duct", "Plenum box", "Return air box", "Radius bend", "Square throat radius bend", "Square bend", "Mitre bend", "Mitred offset", "Radius offset", "Transition", "Rectangular to round", "Radius tee", "Square tee", "Trouser", "Radius side branch", "Square side branch", "Shoe", "Rectangular spigot", "Blank end", "Round spigot with damper", "Through boot", "Side boot", "End boot", "Right angle boot", "Slope box"]);
    expect(KINDS.some((k) => k.off)).toBe(false);
  });
  it("a square bend has a square heel and single blade vanes, its sizes blank till given", () => {
    const pc = newPiece("Square bend", 1) as ElbowPiece;
    expect([pc.p.R, pc.vanes, pc.unset]).toEqual([0, "Single blade", ["W", "L", "H"]]);
    const s = sq();
    expect(rows(s).find((r) => r.k === "vanes")?.s).toBe("Single blade");
    expect(rows(s).some((r) => r.k === "line:R")).toBe(false);
    expect(faceSub(s, faceOf(s, "heel")!)).toBe("Square, single blade turning vanes");
    expect(change(s, "R", 200)).toEqual({ err: "A square bend has a square heel, no radius." });
    expect([canPress(s, "R"), canPress(s, "L"), canPress(s, "A")]).toEqual([false, true, true]);
  });
  it("a square bend's vanes are drawn dashed in its side, double blade twice", () => {
    const s = sq();
    const side = () => svgString(flat(views(s)[0], 340, 240, viewOpts(s)));
    expect((side().match(/stroke-dasharray="4 3"/g) ?? []).length).toBe(3);
    s.vanes = "Double blade";
    expect((side().match(/stroke-dasharray="4 3"/g) ?? []).length).toBe(6);
    s.vanes = "None";
    expect((side().match(/stroke-dasharray="4 3"/g) ?? []).length).toBe(0);
    expect(svgString(iso(s, 300, 200, viewOpts(s)))).toContain("<path");
  });
  it("a square bend is said and kept", () => {
    const r = told([sq()], "double blade vanes", 0);
    expect(r.said).toBe("Single blade turning vanes → double blade turning vanes.");
    expect((r.pieces[0] as ElbowPiece).vanes).toBe("Double blade");
    expect(told([], "add a square bend", 0).pieces[0].name).toBe("Square bend");
    expect(badPieces([sq()])).toBeNull();
    expect(badPieces([{ ...sq(), vanes: "Triple" }])).toMatch(/vanes/);
    expect(badPieces([{ ...sq(), p: { ...sq().p, R: 100 } }])).toMatch(/vanes/);
  });

  const drawn = () => newOwn([[0, 0], [600, 0], [600, 250], [300, 450], [0, 450]], 1)!;
  it("corners tapped make a shape: none twice, three at least, never crossing", () => {
    expect(ownCorners([[10, 10], [10, 10], [110, 10], [110, 110]])).toEqual([[0, 0], [100, 0], [100, 100]]);
    expect(ownCorners([[0, 0], [100, 0]])).toBeNull();
    expect(ownCorners([[0, 0], [100, 100], [100, 0], [0, 100]])).toBeNull();
    expect(ownCorners([[0, 0], [100, 0], [200, 0]])).toBeNull();
  });
  it("what's asked is what's known on site: the sides across and up; the angled side is worked out, never asked", () => {
    const pc = drawn();
    expect([pc.p.k, pc.unset]).toEqual(["hvchv", ["e0", "e1", "e3", "e4", "D"]]);
    expect([blankOf(pc, "e2"), txt(pc, "e2"), canPress(pc, "e2"), canPress(pc, "e4"), canPress(pc, "D")]).toEqual([true, "", false, true, true]);
    expect(lineName(pc, "e2")).toEqual(["Side 3", "Worked out from the others"]);
    expect(change(pc, "e2", 500)).toEqual({ err: "Side 3 is worked out from the others. Give those and it follows." });
    for (const [t, v] of [["e0", 1200], ["e1", 500], ["e3", 700], ["e4", 900], ["D", 300]] as const) okFollow(change(pc, t, v));
    expect([pc.unset, txt(pc, "e2"), summary(pc)]).toEqual([[], "640", "5 sides, 300 deep, 1200 × 900 overall"]);
    expect(pc.p.pts).toEqual([[0, 0], [1200, 0], [1200, 500], [700, 900], [0, 900]]);
  });
  it("a side given keeps its way; the angled side takes up the difference, and says so", () => {
    const pc = drawn();
    pc.unset = ["D"];
    expect(moved(okFollow(change(pc, "e0", 800)))).toEqual(["Side 3 361→539"]);
    expect([val(pc, "e1"), val(pc, "e3"), val(pc, "e4")]).toEqual([250, 300, 450]);
  });
  it("with no angled side, the last across and the last up are worked out", () => {
    const l = newOwn([[0, 0], [600, 0], [600, 200], [200, 200], [200, 500], [0, 500]], 1)!;
    expect([l.p.k, l.unset]).toEqual(["hvhvHV", ["e0", "e1", "e2", "e3", "D"]]);
    for (const [t, v] of [["e0", 800], ["e1", 250], ["e2", 500], ["e3", 300]] as const) okFollow(change(l, t, v));
    expect([txt(l, "e4"), txt(l, "e5")]).toEqual(["300", "550"]);
    expect(change(l, "e2", 900)).toEqual({ err: "That leaves no room for side 5. Try another size." });
    expect(change(l, "e5", 100)).toEqual({ err: "Side 6 is worked out from the others. Give those and it follows." });
  });
  it("a second angled side is given by how far across and up it goes, not its length", () => {
    const hop = newOwn([[250, 0], [550, 0], [800, 400], [0, 400]], 1)!;
    expect([hop.p.k, hop.unset]).toEqual(["hahc", ["e0", "e1x", "e1y", "e2", "D"]]);
    expect(lineName(hop, "e1x")).toEqual(["Side 2 across", "How far across it goes"]);
    expect(change(hop, "e1", 400)).toEqual({ err: "Side 2 is angled: give how far across and how far up it goes." });
    for (const [t, v] of [["e0", 300], ["e1x", 200], ["e1y", 500], ["e2", 800]] as const) okFollow(change(hop, t, v));
    expect([val(hop, "e1x"), val(hop, "e1y"), txt(hop, "e3")]).toEqual([200, 500, "583"]);
  });
  it("refuses a size that isn't one, and one that crosses the shape", () => {
    const tri = newOwn([[0, 0], [400, 0], [0, 300]], 1)!;
    expect(change(tri, "e0", 0)).toEqual({ err: "Give it a size in mm." });
    expect(tri.p.k).toBe("hcv");
    const z = newOwn([[0, 0], [600, 0], [600, 200], [300, 200], [300, 400], [500, 600], [0, 600]], 1)!;
    expect("err" in change(z, "e2", 2000)).toBe(true);
    expect(z.p.pts[3]).toEqual([300, 200]);
  });
  it("its faces, each side's join on its row, and only its sides take a joined piece", () => {
    const pc = drawn();
    expect(faceList(pc).map((f) => f.id)).toEqual(["e0", "e1", "e2", "e3", "e4", "front", "back"]);
    expect([faceList(pc)[2].tags, faceList(pc)[4].tags]).toEqual([["D"], ["e4", "D"]]);
    pc.ends = { e0: "TDF", front: "Raw" };
    okFollow(change(pc, "e0", 600));
    okFollow(change(pc, "D", 300));
    const r = rows(pc);
    expect(r.find((x) => x.k === "end:e0")?.s).toBe("TDF, 600 × 300");
    expect(r.find((x) => x.k === "end:front")?.s).toBe("Raw edge");
    expect(r.find((x) => x.k === "line:D")?.s).toBe("300");
    expect([canJoin(pc, "e0"), canJoin(pc, "front"), canJoin(pc, "e1")]).toEqual([true, false, false]);
    expect(endSize(pc, "e0")).toEqual([300, 600]);
    const out = addJoined([pc], "Straight duct", 0, "e0")!;
    expect(out[1].ends.left).toBe("TDF");
    expect(endSize(out[1], "left")).toEqual([300, 600]);
    expect(addJoined([pc], "Straight duct", 0, "front")).toBeNull();
  });
  it("drawn in 3D and flat: its sides sized round the outside, the last grey with no press", () => {
    const pc = drawn();
    pc.ends = { e0: "TDF" };
    const sc = iso(pc, 340, 240, viewOpts(pc, { hit: true }));
    expect(sc.marks.some((m) => m.k === "hit" && m.tag === "e0")).toBe(true);
    expect(sc.marks.some((m) => m.k === "hit" && m.tag === "e2")).toBe(false);
    const v = views(pc);
    expect(v.map((x) => x.name)).toEqual(["Side", "From above"]);
    const side = flat(v[0], 340, 240, viewOpts(pc, { hit: true }));
    expect(side.marks.filter((m) => m.k === "hit").map((m) => (m as { tag: string }).tag).sort()).toEqual(["e0", "e0", "e1", "e1", "e3", "e3", "e4", "e4"]);
    /* an angled side that's given: its across and its up to press, never its own length */
    const hop = newOwn([[250, 0], [550, 0], [800, 400], [0, 400]], 1)!;
    const tags = flat(views(hop)[0], 340, 240, viewOpts(hop, { hit: true })).marks.filter((m) => m.k === "hit").map((m) => (m as { tag: string }).tag);
    expect([tags.includes("e1x"), tags.includes("e1y"), tags.includes("e1"), tags.includes("e3")]).toEqual([true, true, false, false]);
  });
  it("is kept by the server as drawn, and nothing else", () => {
    const pc = drawn();
    pc.ends = { e2: "Turnout", back: "Raw" };
    pc.turn = { e2: 20 };
    expect(badPieces([pc])).toBeNull();
    expect(badPieces([{ ...pc, ends: { e9: "Raw" } }])).toMatch(/terms/);
    expect(badPieces([{ ...pc, ends: { left: "Raw" } }])).toMatch(/terms/);
    expect(badPieces([{ ...pc, p: { D: 300, pts: [[0, 0], [100, 100], [100, 0], [0, 100]] } }])).toMatch(/cross/);
    expect(badPieces([{ ...pc, p: { D: 300, pts: [[0, 0], [100, 0]] } }])).toMatch(/corners/);
    expect(badPieces([{ ...pc, unset: ["e7"] }])).toMatch(/unset/);
    expect(badPieces([{ ...pc, p: { ...pc.p, k: "hvaHV" } }])).toMatch(/worked out/);
    expect(badPieces([{ ...pc, p: { ...pc.p, k: "vhchv" } }])).toMatch(/as it's said/);
    expect(badPieces([{ ...pc, spig: [{ face: "back", inch: 10, d: 250, len: 100 }] }])).toMatch(/a spigot/);
    expect(badPieces([{ ...pc, spig: [{ face: "e1", inch: 6, d: 150, len: 100 }] }])).toBeNull();
  });
  it("is said by words: how deep, and a side by its number", () => {
    const r = told([drawn()], "300 deep, side 2 250", 0);
    const pc = r.pieces[0] as OwnPiece;
    expect([pc.p.D, val(pc, "e1"), pc.unset]).toEqual([300, 250, ["e0", "e3", "e4"]]);
    const hop = told([newOwn([[250, 0], [550, 0], [800, 400], [0, 400]], 1)!], "side 2 across 200, side 2 up 500", 0).pieces[0] as OwnPiece;
    expect([val(hop, "e1x"), val(hop, "e1y")]).toEqual([200, 500]);
    expect(told([drawn()], "front raw", 0).pieces[0].ends.front).toBe("Raw");
    expect(told([drawn()], "left raw", 0).changed).toBe(false);
  });
});

describe('the standard pieces, by their trade names (Isaac, 1 December 2026: "bang on" to the standard pieces mock)', () => {
  it("a piece's old name still adds it, under its trade name", () => {
    expect([newPiece("Radius heel elbow", 1)!.name, newPiece("Offset", 1)!.name, newPiece("Return box", 1)!.name]).toEqual(["Square throat radius bend", "Mitred offset", "Return air box"]);
    expect(told([], "add an offset", 0).said).toBe("Piece 1, Mitred offset, added.");
    expect(told([], "add a through boot", 0).pieces[0].name).toBe("Through boot");
    expect(addJoined([newPiece("Straight duct", 1)!], "Offset", 0, "right")![1].name).toBe("Mitred offset");
  });
  it("a bend comes with a 150 straight each end; its opening given, the overall is the two", () => {
    const pc = newPiece("Square throat radius bend", 1) as ElbowPiece;
    expect([pc.p.A, pc.p.B, pc.unset]).toEqual([150, 150, ["W", "L", "H", "R"]]);
    expect([txt(pc, "E"), txt(pc, "L")]).toEqual(["", ""]);
    okFollow(change(pc, "E", 500));
    okFollow(change(pc, "H", 600));
    expect([pc.p.L, pc.p.A, val(pc, "E"), pc.p.H, pc.p.B, val(pc, "F"), pc.unset]).toEqual([650, 150, 500, 600, 150, 450, ["W", "R"]]);
    const sq = newPiece("Square bend", 1) as ElbowPiece;
    expect(change(sq, "L", 100)).toEqual({ err: "The straight past the bottom end is 150. Make it longer than that." });
    expect(badPieces([pc, sq])).toBeNull();
  });
  it("the boots are boxes open at the grille, each with its spigot where it's named for", () => {
    const faces = ["Through boot", "Side boot", "End boot"].map((n) => {
      const b = newPiece(n, 1) as BoxPiece;
      return [b.ends.front, b.spig[0].face, b.spig[0].inch, b.spig[0].shape];
    });
    expect(faces).toEqual([["Raw", "back", 8, "oval"], ["Raw", "top", 8, "oval"], ["Raw", "right", 6, "round"]]);
    const b = newPiece("Through boot", 1) as BoxPiece;
    okFollow(change(b, "H0", 300));
    expect(b.spig[0].shape).toBe("round");
    expect(svgString(iso(b, 300, 200, viewOpts(b)))).toContain("<path");
    expect(badPieces([b])).toBeNull();
  });
  it("a rectangular spigot is 100 deep with 25 turned in, a blank end a shallow tray: only across and high to give", () => {
    const sp = newPiece("Rectangular spigot", 1) as BoxPiece;
    expect([sp.p.D0, sp.ends, sp.turn, sp.unset]).toEqual([100, { front: "Turn-in", back: "Raw" }, { front: 25 }, ["W", "H0"]]);
    expect((newPiece("Blank end", 1) as BoxPiece).unset).toEqual(["W", "H0"]);
    expect(badPieces([sp, newPiece("Blank end", 2)!])).toBeNull();
  });
});

describe('his own two pieces, kept (Isaac, 1 December 2026: "only keep slope box and right angle boot", "from my ones")', () => {
  it("a right angle boot: its leg, out end, length and high are given, the two inside lines worked out", () => {
    const pc = newPiece("Right angle boot", 1) as OwnPiece;
    expect([pc.p.k, pc.unset, pc.ends]).toEqual(["hVHvhv", ["e0", "e3", "e4", "e5", "D"], { e3: "Raw" }]);
    expect([lineName(pc, "e0")[0], lineName(pc, "e4")[0], lineName(pc, "e5")[0]]).toEqual(["Leg", "Length", "High"]);
    for (const [t, v] of [["e0", 150], ["e3", 100], ["e4", 400], ["e5", 250], ["D", 300]] as const) okFollow(change(pc, t, v));
    expect([txt(pc, "e1"), txt(pc, "e2"), pc.unset]).toEqual(["150", "250", []]);
    expect(change(pc, "e0", 400)).toEqual({ err: "That leaves no room for side 3. Try another size." });
    expect(badPieces([pc])).toBeNull();
  });
  it("its spigot is under the leg, stood up oval where the leg is narrow, and follows the leg", () => {
    const pc = newPiece("Right angle boot", 1) as OwnPiece;
    const sp = pc.spig[0];
    expect([sp.face, sp.inch, sp.shape, sp.w, sp.h]).toEqual(["e0", 8, "oval", 100, 257]);
    expect(rows(pc).find((r) => r.k === "spig:0")?.t).toBe("Spigot, side 1");
    expect(moved(okFollow(change(pc, "e0", 250)))).toContain("Spigot, side 1 oval 100 × 257→8 in round");
    const sc = iso(pc, 340, 240, viewOpts(pc, { hit: true }));
    expect(sc.marks.some((m) => m.k === "hit" && m.tag === "SP0")).toBe(true);
    expect(flat(views(pc)[0], 340, 240, viewOpts(pc, { hit: true })).marks.some((m) => m.k === "hit" && m.tag === "SP0")).toBe(true);
    expect(faceSub(pc, faceOf(pc, "e0")!)).toBe("250 × —, closed, a 8 in spigot");
  });
  it("a slope box: its length and two ends are given, the slope worked out; a flange under, a spigot on the tall end", () => {
    const pc = newPiece("Slope box", 1) as OwnPiece;
    expect([pc.p.k, pc.unset, pc.ends, pc.turn, pc.spig[0].face, pc.spig[0].shape]).toEqual(["hvcv", ["e0", "e1", "e3", "D"], { e0: "Turn-in" }, { e0: 15 }, "e3", "round"]);
    for (const [t, v] of [["e0", 800], ["e1", 20], ["e3", 400], ["D", 400]] as const) okFollow(change(pc, t, v));
    expect(txt(pc, "e2")).toBe("886");
    expect(badPieces([pc])).toBeNull();
  });
  it("on a box too, a spigot wider than a narrow face stands up", () => {
    const b = newPiece("Plenum box", 1) as BoxPiece;
    b.p = { W: 400, D0: 150, D1: 150, H0: 400, H1: 400 };
    b.spig = [{ face: "left", inch: 8, d: 200, len: 100 }];
    fitSpig(b, b.spig[0]);
    expect([b.spig[0].shape, b.spig[0].w, b.spig[0].h]).toEqual(["oval", 100, 257]);
  });
});

describe('the standard shapes of their own: bends, offsets, tees, branches (Isaac, 1 December 2026: "Yes, carry on")', () => {
  const forms = () => KINDS.filter((k) => k.kind === "form").map((k) => newPiece(k.name, 1) as FormPiece);
  it("all 23 standard pieces and his own two are on the list, by their groups", () => {
    expect(KINDS.length).toBe(25);
    expect([...new Set(KINDS.map((k) => k.g))]).toEqual(["Straights and boxes", "Bends", "Offsets and changes of size", "Branches", "Ends and spigots", "Boots", "Your own"]);
    expect(forms().length).toBe(11);
  });
  it("each draws in 3D and flat with every size to give pressable, and the server keeps it", () => {
    for (const pc of forms()) {
      const o = viewOpts(pc, { hit: true });
      const marks = [iso(pc, 340, 240, o), ...views(pc).map((v) => flat(v, 340, 240, o))].flatMap((x) => x.marks);
      for (const m of marks) if (m.k === "path") expect(m.d).not.toMatch(/NaN/);
      const tags = new Set(marks.flatMap((m) => (m.k === "hit" ? [m.tag] : [])));
      for (const t of pc.unset) expect([pc.name, t, tags.has(t)]).toEqual([pc.name, t, true]);
      for (const t of tags) if (!t.startsWith("face:")) expect([pc.name, t, canPress(pc, t)]).toEqual([pc.name, t, true]);
      for (const f of faceList(pc)) for (const t of f.tags) expect(canPress(pc, t)).toBe(true);
      expect(badPieces([pc])).toBeNull();
      expect(summary(pc)).toContain("—");
    }
  });
  it("a radius bend's inside radius is half its width, 150 at least, till it's given its own", () => {
    const pc = newPiece("Radius bend", 1) as FormPiece;
    expect([pc.unset, txt(pc, "R"), txt(pc, "T")]).toEqual([["E", "W"], "", "90°"]);
    okFollow(change(pc, "E", 600));
    expect([pc.p.R, txt(pc, "R")]).toEqual([300, "R300"]);
    expect(moved(okFollow(change(pc, "E", 200)))).toEqual(["Inside radius R300→R150"]);
    okFollow(change(pc, "R", 250));
    okFollow(change(pc, "E", 800));
    expect(pc.p.R).toBe(250);
    expect(change(pc, "T", 150)).toEqual({ err: "A radius bend turns 15 to 135 degrees." });
    okFollow(change(pc, "T", 45));
    expect(rows(pc).find((r) => r.k === "line:T")?.s).toBe("45°");
  });
  it("a size no shape can take is refused in the shape's own words, and nothing moves", () => {
    const off = newPiece("Radius offset", 1) as FormPiece;
    expect(change(off, "L", 200)).toEqual({ err: "Too short for the offset. Make it longer." });
    expect(off.p.L).toBe(900);
    const br = newPiece("Radius side branch", 1) as FormPiece;
    expect(change(br, "L", 400)).toEqual({ err: "The branch needs 650 of duct. Make it longer." });
    const sh = newPiece("Shoe", 1) as FormPiece;
    expect(change(sh, "A", 400)).toEqual({ err: "The splay is more than it is high." });
    expect(change(sh, "E", 100)).toEqual({ err: "That isn't a line on this piece." });
    expect(badPieces([{ ...sh, p: { ...sh.p, D0: 100 } }])).toMatch(/isn't one of its sizes/);
    expect(badPieces([{ ...sh, shape: "wedge" }])).toMatch(/unknown shape/);
    expect(badPieces([{ ...sh, ends: { left: "TDF" } }])).toMatch(/terms/);
  });
  it("its ends join other pieces by their own size, and a round end doesn't", () => {
    const tee = newPiece("Square tee", 1) as FormPiece;
    for (const [t, v] of [["E", 500], ["F", 300], ["W", 250]] as const) okFollow(change(tee, t, v));
    expect([endSize(tee, "bottom"), endSize(tee, "left"), canJoin(tee, "right")]).toEqual([[250, 500], [250, 300], true]);
    const out = addJoined([tee], "Straight duct", 0, "left")!;
    expect(endSize(out[1], "left")).toEqual([250, 300]);
    expect(addJoined([newPiece("Straight duct", 1)!], "Radius bend", 0, "right")![1].name).toBe("Radius bend");
    const rr = newPiece("Rectangular to round", 1) as FormPiece;
    expect([canJoin(rr, "right"), canJoin(newPiece("Round spigot with damper", 1)!, "front")]).toEqual([false, false]);
  });
  it("is said by words", () => {
    const r = told([newPiece("Mitre bend", 1)!], "across 500, 300 deep, angle 60", 0);
    const pc = r.pieces[0] as FormPiece;
    expect([pc.p.E, pc.p.W, pc.p.T, pc.unset]).toEqual([500, 300, 60, []]);
    expect(told([], "add a radius tee", 0).pieces[0].name).toBe("Radius tee");
  });
});
