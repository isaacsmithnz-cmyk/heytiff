import { piecesFromRead, readSaid, words, READ_SCHEMA, UNREADABLE } from "../read";
import { rows, toCheck, totalToCheck } from "../rules";
import { badPieces } from "../validate";
import type { BoxPiece, ElbowPiece } from "../types";

/* Tiff's reading of a sketch, believed only as far as the rules hold it up. The answers here are written as she
   would give them for the drawing pack's 24 November sketch; no model is called. */

const none = { width_mm: 0, length_mm: 0, height_mm: 0, heel_radius_mm: 0, straight_mm: 0, throat_across_mm: 0, throat_up_mm: 0 };
const nobox = { width_mm: 0, depth_left_mm: 0, depth_right_mm: 0, height_left_mm: 0, height_right_mm: 0 };
const piece = (o: Record<string, unknown>) => ({
  written: "",
  shape: "box",
  other_shape: "",
  name: "",
  qty: 1,
  elbow: none,
  box: nobox,
  ends: [],
  spigots: [],
  insulation: { mm: 0, kind: "unsaid", at: "unsaid" },
  unsure: [],
  ...o,
});
const answer = (pieces: unknown[], o: Record<string, unknown> = {}) => ({ readable: true, why_not: "", note: "", pieces, ...o });

const NOV24 = answer(
  [
    piece({
      written: "1245 x 745 TDF down, RAW 1245 x 340, R340, 10 ins",
      shape: "elbow",
      name: "wide radius elbow",
      elbow: { width_mm: 1245, length_mm: 745, height_mm: 340, heel_radius_mm: 340, straight_mm: 405 },
      ends: [
        { at: "bottom", end: "TDF", turn_mm: 0 },
        { at: "side", end: "Raw", turn_mm: 0 },
      ],
      insulation: { mm: 10, kind: "unsaid", at: "unsaid" },
    }),
    piece({
      written: "1245, 1150 / 745 deep, 500 / 530 high, 30 step, open front, TDF on 745 x 530 end, 10 ins",
      name: "Plenum box",
      box: { width_mm: 1245, depth_left_mm: 1150, depth_right_mm: 745, height_left_mm: 500, height_right_mm: 530 },
      ends: [
        { at: "front", end: "Raw", turn_mm: 0 },
        { at: "right", end: "TDF", turn_mm: 0 },
      ],
      insulation: { mm: 10, kind: "unsaid", at: "unsaid" },
      unsure: [
        { about: "Step at the TDF end", question: "What is the 30 mm at the foot of the TDF end?", answers: ["A 30 mm step up", "Part of the flange", "Leave it off"], sizes: [] },
        { about: "Shape", question: "Is it 1150 deep on the left and 745 on the right?", answers: ["Yes, as drawn", "No, 745 all along"], sizes: ["D0", "D1", "W"] },
      ],
    }),
  ],
  { note: "Unit on the slab" },
);

const ok = (raw: unknown) => {
  const r = piecesFromRead(raw);
  if (!r.ok) throw new Error(r.why);
  return r;
};

describe("the 24 November sketch, read", () => {
  const r = ok(NOV24);
  const [el, bx] = r.pieces as [ElbowPiece, BoxPiece];
  it("is the two pieces drawn by hand, sizes and ends as written", () => {
    expect(el).toMatchObject({ n: 1, kind: "elbow", name: "Wide radius elbow", p: { W: 1245, L: 745, H: 340, R: 340 }, ends: { bottom: "TDF", side: "Raw" }, unset: [] });
    expect(bx).toMatchObject({ n: 2, kind: "box", name: "Plenum box", p: { W: 1245, D0: 1150, D1: 745, H0: 500, H1: 530 }, ends: { front: "Raw", right: "TDF" }, unset: [] });
    expect(r.note).toBe("Unit on the slab");
  });
  it("asks what the sketch left open, on the piece, and only of sizes it has", () => {
    expect(Object.keys(bx.checks)).toEqual(["q1", "q2", "insul"]);
    expect(bx.checks.q2).toMatchObject({ row: "Shape", tags: ["D0", "D1", "W"], a: null, opts: [["Yes, as drawn", "a1"], ["No, 745 all along", "a2"]] });
    expect(el.checks.insul.q).toBe("The sketch says 10 mm insulation. Is it inside the metal, with the sizes outside?");
    expect(totalToCheck(r.pieces)).toBe(4);
  });
  it("lists each question as a row to check, and the answer once it's given", () => {
    expect(rows(bx).filter((x) => x.w === "To check").map((x) => x.t)).toEqual(["Step at the TDF end", "Shape", "Insulation"]);
    bx.checks.q1.a = "a2";
    expect(rows(bx).find((x) => x.k === "check:q1")).toMatchObject({ s: "Part of the flange", w: null });
  });
  it("saves as any drawing does", () => expect(badPieces(r.pieces)).toBeNull());
  it("says what it read", () => expect(readSaid(r)).toBe("2 pieces read off the sketch."));
});

describe("copying, never guessing", () => {
  it("a size not written keeps its kind's, orange", () => {
    const [pc] = ok(answer([piece({ shape: "elbow", elbow: { ...none, width_mm: 600, height_mm: 400 }, ends: [{ at: "bottom", end: "TDF", turn_mm: 0 }, { at: "side", end: "TDF", turn_mm: 0 }] })])).pieces as ElbowPiece[];
    expect(pc.unset).toEqual(["L", "R"]);
    expect(pc.p).toMatchObject({ W: 600, H: 400 });
    expect(toCheck(pc)).toBe(2);
  });
  it("one depth or height is the same at both ends", () => {
    const [pc] = ok(answer([piece({ box: { ...nobox, width_mm: 1058, depth_left_mm: 200, height_right_mm: 210 } })])).pieces as BoxPiece[];
    expect(pc.p).toMatchObject({ W: 1058, D0: 200, D1: 200, H0: 210, H1: 210 });
    expect(pc.unset).toEqual([]);
  });
  it("a box's ends are only those written, not its kind's", () => {
    const [pc] = ok(answer([piece({ name: "Plenum box", box: { ...nobox, width_mm: 900, depth_left_mm: 400, height_left_mm: 200 } })])).pieces;
    expect(pc.ends).toEqual({});
  });
  it("a heel past the height is brought to it and left orange", () => {
    const [pc] = ok(answer([piece({ shape: "elbow", elbow: { width_mm: 915, length_mm: 730, height_mm: 330, heel_radius_mm: 400, straight_mm: 0 } })])).pieces as ElbowPiece[];
    expect(pc.p.R).toBe(330);
    expect(pc.unset).toContain("R");
  });
  it("the length from the heel and the straight when only those are written", () => {
    const [pc] = ok(answer([piece({ shape: "elbow", elbow: { width_mm: 1245, length_mm: 0, height_mm: 340, heel_radius_mm: 340, straight_mm: 405 } })])).pieces as ElbowPiece[];
    expect(pc.p.L).toBe(745);
    expect(pc.unset).toEqual([]);
  });
  it("an elbow end the sketch didn't say is asked, on its own row", () => {
    const [pc] = ok(answer([piece({ shape: "elbow", elbow: { width_mm: 600, length_mm: 400, height_mm: 400, heel_radius_mm: 300, straight_mm: 0 }, ends: [{ at: "bottom", end: "Raw", turn_mm: 0 }] })])).pieces as ElbowPiece[];
    expect(pc.ends).toEqual({ bottom: "Raw", side: "TDF" });
    expect(pc.checks.end_side.q).toBe("The sketch doesn't say how the side end joins. It's drawn TDF.");
    expect(rows(pc).find((x) => x.k === "end:side")!.w).toBe("To check");
    expect(rows(pc).some((x) => x.k === "check:end_side")).toBe(false);
    expect(toCheck(pc)).toBe(1);
  });
  it("a turnout takes its written size, or what a turnout or turn-in picked by hand starts at", () => {
    const [pc] = ok(answer([piece({ box: { ...nobox, width_mm: 900, depth_left_mm: 400, height_left_mm: 200 }, ends: [{ at: "front", end: "Turnout", turn_mm: 20 }, { at: "back", end: "Turn-in", turn_mm: 0 }] })])).pieces;
    expect(pc.turn).toEqual({ front: 20, back: 15 });
  });
  it("a 14 in spigot on a 210 face goes oval, as by hand", () => {
    const [pc] = ok(answer([piece({ name: "Return box", box: { ...nobox, width_mm: 1058, depth_left_mm: 200, height_left_mm: 210 }, spigots: [{ face: "back", inches: 14, diameter_mm: 0, length_mm: 0 }] })])).pieces as BoxPiece[];
    expect(pc.spig[0]).toMatchObject({ face: "back", inch: 14, d: 350, shape: "oval", w: 458, h: 160, len: 100 });
  });
  it("insulation said inside asks nothing", () => {
    const [pc] = ok(answer([piece({ box: { ...nobox, width_mm: 1150, depth_left_mm: 300, height_left_mm: 300 }, insulation: { mm: 25, kind: "Rubber", at: "in" } })])).pieces;
    expect(pc.ins).toEqual({ mm: 25, type: "Rubber", at: "in" });
    expect(pc.checks.insul).toBeUndefined();
  });
});

describe("asked once", () => {
  it("her question on what the rules ask already is let go, the rest kept (Pyrl Rd, 30 November)", () => {
    const [pc] = ok(
      answer([
        piece({
          shape: "elbow",
          elbow: { width_mm: 915, length_mm: 730, height_mm: 330, heel_radius_mm: 0, straight_mm: 0 },
          ends: [{ at: "bottom", end: "TDF", turn_mm: 0 }],
          insulation: { mm: 25, kind: "Fibreglass", at: "unsaid" },
          unsure: [
            { about: "Width", question: "Is the side end 1165 wide?", answers: ["Yes", "No, 915"], sizes: ["W"] },
            { about: "Side end", question: "The side end (330) has no end written. How does it join?", answers: ["TDF", "Raw"], sizes: [] },
            { about: "Insulation", question: "25mm Fibreglass is written but not inside or outside. Which is it?", answers: ["Inside", "Outside"], sizes: [] },
          ],
        }),
      ]),
    ).pieces;
    expect(Object.values(pc.checks).map((c) => c.row)).toEqual(["Width", "Side end", "Insulation"]);
    expect(Object.keys(pc.checks)).toEqual(["q1", "end_side", "insul"]);
  });
});

describe("a square throat", () => {
  it("each end read as its opening, the throat past it, the overall the two (Pyrl Rd, 30 November)", () => {
    const [pc] = ok(
      answer([
        piece({
          shape: "elbow",
          elbow: { ...none, width_mm: 915, length_mm: 730, height_mm: 330, throat_across_mm: 360, throat_up_mm: 70 },
          ends: [{ at: "bottom", end: "TDF", turn_mm: 0 }],
        }),
      ]),
    ).pieces as ElbowPiece[];
    expect(pc.p).toMatchObject({ W: 915, L: 1090, H: 400, A: 360, B: 70 });
    expect(pc.unset).toEqual(["R"]);
    expect(rows(pc).find((r) => r.k === "end:bottom")?.s).toBe("TDF, 915 × 730");
    expect(rows(pc).find((r) => r.k === "line:A")?.s).toBe("Square, 360 across, 70 up");
  });
  it("an opening not read is the opening's, orange; a heel into the throat comes in, orange", () => {
    const [pc] = ok(answer([piece({ shape: "elbow", elbow: { ...none, width_mm: 600, height_mm: 300, heel_radius_mm: 900, throat_across_mm: 500, throat_up_mm: 600 } })])).pieces as ElbowPiece[];
    expect(pc.p).toMatchObject({ L: 900, H: 900, A: 500, B: 600, R: 400 });
    expect(pc.unset).toEqual(["E", "R"]);
  });
});

describe("what isn't drawn", () => {
  it("a shape the drawing can't make yet is named and left off", () => {
    const r = ok(answer([piece({ shape: "other", other_shape: "Wedge" }), piece({ box: { ...nobox, width_mm: 900, depth_left_mm: 400, height_left_mm: 200 } }), piece({ shape: "other", other_shape: "transition" })]));
    expect(r.pieces).toHaveLength(1);
    expect(r.pieces[0].n).toBe(1);
    expect(r.skipped).toEqual(["wedge", "transition"]);
    expect(readSaid(r)).toBe("One piece read off the sketch. A wedge and a transition aren't drawn yet: add them by hand.");
  });
  it("only shapes it can't draw: no reading, and why", () => {
    expect(piecesFromRead(answer([piece({ shape: "other", other_shape: "air deflector" })]))).toEqual({ ok: false, why: "Tiff can't draw an air deflector yet. Add the pieces by hand." });
  });
  it("a photo she can't read says why", () => {
    expect(piecesFromRead({ readable: false, why_not: "too blurred to read the numbers", note: "", pieces: [] })).toEqual({ ok: false, why: "Tiff couldn't read the sketch. Too blurred to read the numbers." });
  });
  it("nothing found, or nonsense, is no reading and never throws", () => {
    expect(piecesFromRead(answer([]))).toEqual({ ok: false, why: `${UNREADABLE} She found no pieces on it.` });
    for (const junk of [null, 7, "x", [], { pieces: "no" }, { pieces: [null, 3, { shape: "box", box: "x", ends: "y", qty: -4 }] }]) {
      const r = piecesFromRead(junk);
      if (r.ok) expect(badPieces(r.pieces)).toBeNull();
      else expect(r.why).toMatch(/^Tiff/);
    }
  });
  it("sizes out of reach are not believed", () => {
    const [pc] = ok(answer([piece({ box: { width_mm: 99999, depth_left_mm: -3, depth_right_mm: 0, height_left_mm: Number.NaN, height_right_mm: 300 }, qty: 0 })])).pieces;
    expect(pc.unset).toEqual(["W", "D0"]);
    expect(pc.qty).toBe(1);
    expect(badPieces([pc])).toBeNull();
  });
});

describe("asking", () => {
  it("the schema asks for every field it reads, strict", () => {
    const pieceSchema = (READ_SCHEMA.properties as Record<string, { items: Record<string, unknown> }>).pieces.items;
    expect(READ_SCHEMA.additionalProperties).toBe(false);
    expect(pieceSchema.required).toEqual(["written", "shape", "other_shape", "name", "qty", "elbow", "box", "ends", "spigots", "insulation", "unsure"]);
  });
  it("lists in words", () => {
    expect(words(["boot"])).toBe("a boot");
    expect(words(["offset", "boot", "roof sleeve"])).toBe("an offset, a boot and a roof sleeve");
    expect(words(["transition", "transition", "canvas connection"])).toBe("two transitions and a canvas connection");
  });
});
