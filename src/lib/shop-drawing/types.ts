/* A shop drawing: the pieces of sheetmetal drawn from a site sketch, kept on a job.
   Plain data, framework free: the same file is copied into the phone app. */

import type { DrawnSizes } from "./drawn";

export type Kind = "elbow" | "box" | "own" | "form" | "drawn";
/** The standard pieces that are a shape of their own (forms.ts). */
export type FormShape = "radius-bend" | "mitre-bend" | "radius-offset" | "rect-round" | "radius-tee" | "square-tee" | "trouser" | "radius-branch" | "square-branch" | "shoe" | "round-spigot";
/** A shape's sizes, each named by the shape: W is how deep it is on all but the round spigot; T is an angle. */
export type FormSizes = { W: number; E?: number; F?: number; R?: number; L?: number; H?: number; A?: number; B?: number; T?: number; Y?: number; Z?: number };

/** How an open end joins, in the terms page's words. */
export type End = "TDF" | "Raw" | "Turnout" | "Turn-in" | "Slide" | "Swage" | "Closed";
/** An own piece's sides are e0, e1, … in the order they were drawn, side n from corner n to the next. */
export type Side = `e${number}`;
/** How far across (x) or up (y) an angled side goes: what's given for it, never its own length. */
export type SideWay = `e${number}x` | `e${number}y`;
export type EndKey = "bottom" | "side" | "front" | "back" | "left" | "right" | "top" | Side;
export type Face = "back" | "front" | "top" | "left" | "right";

/** Elbow: W across both ends, L along the bottom, H up the side, R the heel. A and B are its square throat, the
    corner between the two ends, across and up: the bottom end's opening is L − A, the side end's H − B. A throat
    of 0 both ways is the ends meeting at the corner (Isaac, 30 November 2026, the Pyrl Rd elbow). */
export type ElbowSizes = { W: number; L: number; H: number; R: number; A: number; B: number };
/** A square bend's turning vanes, across its corner (Isaac, 1 December 2026: "Build these pieces out carefully" to the
    starters mock). */
export type Vanes = "Single blade" | "Double blade" | "None";
/** Box: W left to right, D0/D1 depth at the left/right end, H0/H1 height at each end. A transition is a box with C0
    set: the right end placed against the left by Y (its bottom above the left end's bottom) and Z (its back in from
    the left end's back), each of which may be below 0, with a straight C0 at the left end and C1 at the right; the
    taper is what the straights leave (Isaac, 1 December 2026: "Yes, build it" to the transition mock). */
export type BoxSizes = { W: number; D0: number; D1: number; H0: number; H1: number; Y?: number; Z?: number; C0?: number; C1?: number };
/** A piece drawn by hand: the corners of its side as you look at it, mm, x to the right and y up, round the outside
    in the order they were tapped; D how deep it is, front to back. k says what each side is, a letter a side: "h"
    across and "v" up, each given by its length; "a" angled, given by how far across and how far up it goes, never by
    its own length; and what those leave, worked out: "c" the angled side that closes the shape, or, with no angled
    side, "H" and "V", the last across and the last up (Isaac, 1 December 2026: "have ability to draw custom shape";
    "it shouldn't be giving me the length of the angled piece. It should be giving me the height at which point that
    meets the width. I don't know the length of the angled pieces"). */
export type OwnSizes = { D: number; pts: [number, number][]; k?: string };
/** S, E and F are worked out: the straight after the heel, the bottom end's opening, the side end's. On a transition
    T, YU and ZU are: the taper, the gap above the right end and in front of it. */
export type Tag = "W" | "L" | "H" | "R" | "S" | "A" | "B" | "E" | "F" | "D0" | "D1" | "H0" | "H1" | "C0" | "C1" | "T" | "Y" | "YU" | "Z" | "ZU" | "D" | Side | SideWay;

export type Spigot = {
  /** A box's face, or a side of a piece drawn by hand. */
  face: Face | Side;
  /** Inches when given in inches; null when given in mm. */
  inch: number | null;
  /** The round's diameter, mm. */
  d: number;
  len: number;
  /** Worked out from the face: round while it fits with 25 clear each side, else an oval of the same perimeter. */
  shape?: "round" | "oval" | "nofit";
  w?: number;
  h?: number;
  /** Where its centre sits on its face, mm: x along the face, y up it (front to back on the top). Absent, centred;
      kept 25 clear of every edge (Isaac, 30 November 2026: "drag spigot across face its on to postion"). */
  x?: number;
  y?: number;
};

export type Insulation = { mm: number; type: "Rubber" | "Fibreglass" | null; at: "in" | "out" | "none" | null };

/** Something the sketch didn't settle, for Tiff to ask. */
export type Check = { row: string; q: string; opts: [string, string][]; a: string | null; tags: Tag[] };

type Common = {
  n: number;
  name: string;
  ends: Partial<Record<EndKey, End>>;
  /** Turnout / turn-in size per end, mm. */
  turn: Partial<Record<EndKey, number>>;
  ins: Insulation;
  qty: number;
  gauge: string | null;
  note: string;
  spig: Spigot[];
  /** Sizes not yet given: blank, their line orange, until each is pressed or told; what's worked out from one is
      blank too (Isaac, 1 December 2026: "leave measurements blank. Then tap line to add number"). */
  unset: Tag[];
  checks: Record<string, Check>;
  /** A line's own name on this piece, e.g. a straight duct's W is its Length. */
  names?: Partial<Record<Tag, [string, string]>>;
  /** The pieces this one's open ends meet: kept on both, so a change to one end moves the other. */
  joins?: Join[];
};
/** One of this piece's ends meeting another piece's end, by that piece's number. */
export type Join = { end: EndKey; to: number; toEnd: EndKey };
/** A square bend is an elbow with no heel radius, its vanes said. */
export type ElbowPiece = Common & { kind: "elbow"; p: ElbowSizes; vanes?: Vanes };
export type BoxPiece = Common & { kind: "box"; p: BoxSizes };
export type OwnPiece = Common & { kind: "own"; p: OwnSizes };
/** A round spigot's damper is on unless it's said plain. */
export type FormPiece = Common & { kind: "form"; shape: FormShape; p: FormSizes; plain?: boolean };
/** A piece drawn from its faces (drawn.ts): its faces as drawn, and the picture of it in 3D the drawing page took
    when it was kept, a PNG as a data URL. Its ends, turnouts and spigots are on its faces, so the piece's own lists
    are empty. */
export type DrawnPiece = Common & { kind: "drawn"; p: DrawnSizes; pic?: string };
export type Piece = ElbowPiece | BoxPiece | OwnPiece | FormPiece | DrawnPiece;

export type Drawing = {
  pieces: Piece[];
  note: string;
  /** Storage path of the sketch photo, when there is one. */
  sketchPath: string | null;
  /** When it was last shared, and the drawing as it was then. */
  sharedAt: string | null;
  sharedState: string | null;
};

/** One line that moved because another did. */
export type Follow = { name: string; from: string; to: string; why: string };
