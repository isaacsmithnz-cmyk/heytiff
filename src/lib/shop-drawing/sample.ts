/* The two pieces of the 24 November sketch in the drawing pack, as Tiff would read them.
   Used by the tests, and as the shape a read will hand back once reading a photo is switched on. */
import type { Check, Piece } from "./types";

export const INSUL_Q = "The sketch says 10 mm insulation. Is it inside the metal, with the sizes outside?";
export const INSUL_OPTS: [string, string][] = [
  ["Inside", "in"],
  ["Outside", "out"],
  ["No insulation", "none"],
];
export const insulCheck = (): Check => ({ row: "Insulation", q: INSUL_Q, opts: INSUL_OPTS, a: null, tags: [] });

export const SAMPLE: Piece[] = [
  {
    n: 1,
    kind: "elbow",
    name: "Wide radius elbow",
    p: { W: 1245, L: 745, H: 340, R: 340, A: 0, B: 0 },
    ends: { bottom: "TDF", side: "Raw" },
    turn: {},
    ins: { mm: 10, type: null, at: null },
    qty: 1,
    gauge: null,
    note: "",
    spig: [],
    unset: [],
    checks: { insul: insulCheck() },
  },
  {
    n: 2,
    kind: "box",
    name: "Plenum box",
    p: { W: 1245, D0: 1150, D1: 745, H0: 500, H1: 530 },
    ends: { front: "Raw", right: "TDF" },
    turn: {},
    ins: { mm: 10, type: null, at: null },
    qty: 1,
    gauge: null,
    note: "",
    spig: [],
    unset: [],
    checks: {
      shape: {
        row: "Shape",
        q: "Is it deeper and taller at one end? It has 1150 deep on the left and 745 on the right, and 500 high on the left and 530 on the right.",
        opts: [
          ["Yes, as drawn", "yes"],
          ["No, 745 deep and 530 high all along", "no"],
        ],
        a: null,
        tags: ["D0", "D1", "H0", "H1"],
      },
      step: {
        row: "Step at the TDF end",
        q: "What is the 30 mm at the foot of the TDF end?",
        opts: [
          ["A 30 mm step up", "step"],
          ["Part of the flange", "flange"],
          ["Leave it off", "off"],
        ],
        a: null,
        tags: [],
      },
      insul: insulCheck(),
    },
  },
];
