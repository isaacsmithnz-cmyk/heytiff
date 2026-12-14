/* The rules a piece keeps: what each line is called, what moves when one changes,
   how a spigot fits its face, and the words for ends and insulation.
   Framework free: the same file is copied into the phone app. */
import { FORMS, autoR, formP } from "./forms";
import type { FormPiece, FormShape } from "./types";
import { joinsTxt } from "./drawn";
import type { BoxPiece, BoxSizes, Check, ElbowPiece, ElbowSizes, End, EndKey, Face, Follow, Join, OwnPiece, OwnSizes, Piece, Side, SideWay, Spigot, Tag, Vanes } from "./types";

export const LINES: Record<Piece["kind"], Partial<Record<Tag, [string, string]>>> = {
  /* a piece drawn from its faces has its sizes on its drawing, none by a letter */
  drawn: {},
  elbow: {
    W: ["Width", "Across both ends"],
    L: ["Length", "Along the bottom end"],
    H: ["Height", "The side end"],
    R: ["Heel radius", "The curve at the heel"],
    S: ["Straight", "Top, after the heel"],
    A: ["Throat across", "The corner, past the bottom end"],
    B: ["Throat up", "The corner, under the side end"],
    E: ["Bottom end", "The opening, along"],
    F: ["Side end", "The opening, up"],
  },
  box: {
    W: ["Width", "Left to right"],
    D0: ["Depth, left end", "Front to back"],
    D1: ["Depth, right end", "Front to back"],
    H0: ["Height, left end", "Bottom to top"],
    H1: ["Height, right end", "Bottom to top"],
    C0: ["Straight, left", "Before the taper"],
    C1: ["Straight, right", "After the taper"],
    T: ["Taper", "Between the straights"],
    Y: ["Below", "Under the right end, from the left end’s bottom"],
    YU: ["Above", "Over the right end, to the left end’s top"],
    Z: ["Behind", "Behind the right end, from the left end’s back"],
    ZU: ["In front", "In front of the right end, to the left end’s front"],
  },
  /* its sides are named by their number (lineName) */
  own: {
    D: ["How deep", "Front to back"],
  },
  /* each shape names its own (forms.ts) */
  form: {},
};

export const MAX_MM = 4000;
export const CLEAR = 25;

/* ---------- a transition: a box whose two ends are each their own size, the right end placed against the left by Y
   and Z, a straight at either end (Isaac, 1 December 2026: "Yes, build it" to the transition mock) ---------- */
export const isTr = (pc: Piece): boolean => pc.kind === "box" && pc.p.C0 !== undefined;
/** The taper, and the gaps above and in front of the right end; below 0, it stands past the left end's edge. */
export const tT = (p: BoxSizes) => p.W - (p.C0 ?? 0) - (p.C1 ?? 0);
export const tYU = (p: BoxSizes) => p.H0 - (p.Y ?? 0) - p.H1;
export const tZU = (p: BoxSizes) => p.D0 - (p.Z ?? 0) - p.D1;
/** The right end centred on the left, up and down and front to back. */
export const cenY = (p: BoxSizes) => Math.abs(2 * (p.Y ?? 0) - (p.H0 - p.H1)) < 1;
export const cenZ = (p: BoxSizes) => Math.abs(2 * (p.Z ?? 0) - (p.D0 - p.D1)) < 1;
const GAPW: Record<string, [string, string]> = { Y: ["below", "bottom"], YU: ["above", "top"], Z: ["behind", "back"], ZU: ["in front", "front"] };
const gapV = (p: BoxSizes, t: Tag) => (t === "Y" ? (p.Y ?? 0) : t === "YU" ? tYU(p) : t === "Z" ? (p.Z ?? 0) : tZU(p));
/** A gap in words: "75 below", or "50 past the front". */
export const gapTxt = (p: BoxSizes, t: Tag) => {
  const v = gapV(p, t);
  return v < 0 ? `${-v} past the ${GAPW[t][1]}` : `${v} ${GAPW[t][0]}`;
};
/** A gap on the drawing: its size, or how far past. */
export const gapDim = (p: BoxSizes, t: Tag) => {
  const v = gapV(p, t);
  return v < 0 ? `${-v} past` : String(v);
};
export const GAP_TAGS: Tag[] = ["Y", "YU", "Z", "ZU"];
/** Where the right end sits on the left. */
export function trPlace(pc: BoxPiece): string {
  const p = pc.p;
  if (blankOf(pc, "Y") || blankOf(pc, "Z")) return "—";
  const y = cenY(p), z = cenZ(p);
  if (y && z) return "Centred";
  return [y ? "centred up and down" : `${gapTxt(p, "Y")}, ${gapTxt(p, "YU")}`, z ? "centred front to back" : `${gapTxt(p, "Z")}, ${gapTxt(p, "ZU")}`].join("; ");
}
/** A transition's end in a summary: TDF stays as it is, the rest said small. */
const trEndW = (pc: Piece, k: EndKey) => {
  const e = pc.ends[k] ? endShort(pc, k) : "Closed";
  return e === "TDF" ? e : e.toLowerCase();
};
/** The end a transition's spigot goes on: a closed one; none when both are open. */
export const trSpigFace = (pc: Piece): Face | undefined => (["left", "right"] as const).find((k) => !isOpen(pc, k));

export const linkedD = (pc: Piece) => pc.kind === "box" && !isTr(pc) && pc.p.D0 === pc.p.D1;
export const linkedH = (pc: Piece) => pc.kind === "box" && !isTr(pc) && pc.p.H0 === pc.p.H1;

/* ---------- an elbow's throat: the square corner between its two ends ---------- */
export const throat = (pc: Piece) => pc.kind === "elbow" && (pc.p.A > 0 || pc.p.B > 0);
/** The bottom end's opening, along; the side end's, up. */
export const bEnd = (p: ElbowSizes) => p.L - p.A;
export const sEnd = (p: ElbowSizes) => p.H - p.B;
/** The biggest heel the throat leaves room for: past both openings it would cut into the corner. */
export const heelRoom = (p: ElbowSizes) => Math.min(p.H, p.L, Math.max(bEnd(p), sEnd(p)));
/** A square bend: an elbow with no heel radius, its turning vanes said. */
export const isSq = (pc: Piece): boolean => pc.kind === "elbow" && pc.vanes !== undefined;
export const VANES: Vanes[] = ["Single blade", "Double blade", "None"];
export const vanesTxt = (v: Vanes | undefined) => (v === "None" || !v ? "No turning vanes" : `${v} turning vanes`);

/* ---------- a piece drawn by hand (Isaac, 1 December 2026: "have ability to draw custom shape", then "Build these
   pieces out carefully"): its side's corners in the order they were tapped, and how deep it is. What's given is what's
   known on site: each side across or up by its length, an angled side by how far across and up it goes. The angled
   side that closes the shape is worked out from those, never asked ("I don't know the length of the angled pieces") ---------- */
export const sideTag = (i: number) => `e${i}` as Side;
export const isSide = (t: string): t is Side => /^e\d{1,2}$/.test(t);
export const sideNo = (t: Side) => Number(t.slice(1));
/** A side's tag in parts: which side, and for an angled one's across or up, which way. */
export function sidePart(t: string): { i: number; way: "x" | "y" | null } | null {
  const m = /^e(\d{1,2})([xy])?$/.exec(t);
  return m ? { i: Number(m[1]), way: (m[2] as "x" | "y" | undefined) ?? null } : null;
}
const wayTag = (i: number, way: "x" | "y") => `e${i}${way}` as SideWay;
/** What each side is, from the corners as drawn: across, up or angled; then what's worked out, the last angled side,
    or with none the last across and the last up. */
export function sideKinds(pts: [number, number][]): string {
  const n = pts.length;
  const k: string[] = pts.map((a, i) => {
    const b = pts[(i + 1) % n];
    return Math.abs(b[1] - a[1]) < 0.5 ? "h" : Math.abs(b[0] - a[0]) < 0.5 ? "v" : "a";
  });
  const c = k.lastIndexOf("a");
  if (c >= 0) k[c] = "c";
  else {
    k[k.lastIndexOf("h")] = "H";
    k[k.lastIndexOf("v")] = "V";
  }
  return k.join("");
}
export const kindsOf = (p: OwnSizes) => (p.k && p.k.length === p.pts.length ? p.k : sideKinds(p.pts));
/** A side worked out from the others. */
export const freeKind = (k: string) => k === "c" || k === "H" || k === "V";
export const freeSides = (p: OwnSizes) => [...kindsOf(p)].flatMap((k, i) => (freeKind(k) ? [i] : []));
/** The sizes given for a side: its length when it runs across or up, how far across and up when it's angled, none
    when it's worked out. */
export function sideTags(p: OwnSizes, i: number): Tag[] {
  const k = kindsOf(p)[i];
  return k === "h" || k === "v" ? [sideTag(i)] : k === "a" ? [wayTag(i, "x"), wayTag(i, "y")] : [];
}
export function sideLen(p: OwnSizes, i: number): number {
  const a = p.pts[i], b = p.pts[(i + 1) % p.pts.length];
  return Math.hypot(b[0] - a[0], b[1] - a[1]);
}
const shoelace = (pts: [number, number][]) => pts.reduce((s, a, i) => { const b = pts[(i + 1) % pts.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0) / 2;
/** Each side's way out of the shape, x to the right and y up. */
export function sideOut(p: OwnSizes, i: number): [number, number] {
  const a = p.pts[i], b = p.pts[(i + 1) % p.pts.length];
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const sg = shoelace(p.pts) >= 0 ? 1 : -1;
  return [(sg * (b[1] - a[1])) / l, (-sg * (b[0] - a[0])) / l];
}
/** A standard shape's outline, with no line of no length. */
export function formEdges(pc: FormPiece) {
  const e = formOf(pc).outline(fp(pc));
  return e.filter((q, i) => { const n = e[(i + 1) % e.length]; return Math.hypot(n.p[0] - q.p[0], n.p[1] - q.p[1]) > 0.5; });
}
/** A line's way out of an outline, x to the right and y up. */
export function edgeOut(pts: [number, number][], i: number): [number, number] {
  const a = pts[i], b = pts[(i + 1) % pts.length];
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const sg = shoelace(pts) >= 0 ? 1 : -1;
  return [(sg * (b[1] - a[1])) / l, (-sg * (b[0] - a[0])) / l];
}
/** Two sides that aren't next to each other meet: the shape crosses itself. */
export function crosses(pts: [number, number][]): boolean {
  const n = pts.length;
  const cr = (o: number[], a: number[], b: number[]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const on = (a: number[], b: number[], q: number[]) => Math.min(a[0], b[0]) - 1e-6 <= q[0] && q[0] <= Math.max(a[0], b[0]) + 1e-6 && Math.min(a[1], b[1]) - 1e-6 <= q[1] && q[1] <= Math.max(a[1], b[1]) + 1e-6;
  const meet = (a: number[], b: number[], c: number[], d: number[]) => {
    const d1 = cr(c, d, a), d2 = cr(c, d, b), d3 = cr(a, b, c), d4 = cr(a, b, d);
    if (((d1 > 1e-9 && d2 < -1e-9) || (d1 < -1e-9 && d2 > 1e-9)) && ((d3 > 1e-9 && d4 < -1e-9) || (d3 < -1e-9 && d4 > 1e-9))) return true;
    return (Math.abs(d1) <= 1e-9 && on(c, d, a)) || (Math.abs(d2) <= 1e-9 && on(c, d, b)) || (Math.abs(d3) <= 1e-9 && on(a, b, c)) || (Math.abs(d4) <= 1e-9 && on(a, b, d));
  };
  for (let i = 0; i < n; i++)
    for (let j = i + 1; j < n; j++) {
      if (j === i + 1 || (i === 0 && j === n - 1)) continue;
      if (meet(pts[i], pts[(i + 1) % n], pts[j], pts[(j + 1) % n])) return true;
    }
  return false;
}
/** The corners moved so the shape starts at 0 both ways, to the hundredth of a mm. */
const settlePts = (pts: [number, number][]): [number, number][] => {
  const mx = Math.min(...pts.map((q) => q[0])), my = Math.min(...pts.map((q) => q[1]));
  return pts.map(([x, y]) => [Math.round((x - mx) * 100) / 100, Math.round((y - my) * 100) / 100]);
};
/** Corners tapped as a shape: none twice running, at least three, no side crossing another; null when they aren't. */
export function ownCorners(raw: [number, number][]): [number, number][] | null {
  const pts: [number, number][] = [];
  for (const q of raw) {
    const l = pts[pts.length - 1];
    if (!l || Math.hypot(q[0] - l[0], q[1] - l[1]) >= 1) pts.push([q[0], q[1]]);
  }
  while (pts.length > 1 && Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) < 1) pts.pop();
  if (pts.length < 3 || pts.length > MAX_SIDES || Math.abs(shoelace(pts)) < 1 || crosses(pts)) return null;
  return settlePts(pts);
}
export const MAX_SIDES = 24;

/** A standard shape's sizes, each as it draws from: its own given ones over the kind's. */
export const fp = (pc: FormPiece) => formP(pc.shape, pc.p);
export const formOf = (pc: FormPiece) => FORMS[pc.shape];
/** A size in degrees, not mm: a bend's angle. */
export const isDeg = (pc: Piece, t: string) => pc.kind === "form" && formOf(pc).deg === t;
export function lineName(pc: Piece, t: Tag): [string, string] {
  const own = pc.names?.[t];
  if (own) return own;
  if (pc.kind === "form") return formOf(pc).lines[t] ?? [t, ""];
  const sp = pc.kind === "own" ? sidePart(t) : null;
  if (pc.kind === "own" && sp) {
    const k = kindsOf(pc.p)[sp.i];
    if (sp.way) return sp.way === "x" ? [`Side ${sp.i + 1} across`, "How far across it goes"] : [`Side ${sp.i + 1} up`, "How far up it goes"];
    return [`Side ${sp.i + 1}`, freeKind(k) ? "Worked out from the others" : k === "h" ? "Across" : k === "v" ? "Up" : "Its length, worked out"];
  }
  if (isTr(pc) && t === "W") return ["Length", "End to end"];
  if (throat(pc) && t === "L") return ["Length, overall", "Heel to the side end"];
  if (throat(pc) && t === "H") return ["Height, overall", "Bottom to the top"];
  if (pc.kind === "box" && (t === "D0" || t === "D1") && linkedD(pc)) return ["Depth", "Front to back, both ends"];
  if (pc.kind === "box" && (t === "H0" || t === "H1") && linkedH(pc)) return ["Height", "Bottom to top, both ends"];
  return LINES[pc.kind][t] ?? [t, ""];
}

export function val(pc: Piece, t: Tag): number {
  if (pc.kind === "drawn") return 0;
  if (pc.kind === "own") {
    if (t === "D") return pc.p.D;
    const sp = sidePart(t), n = pc.p.pts.length;
    if (!sp || sp.i >= n) return 0;
    const a = pc.p.pts[sp.i], b = pc.p.pts[(sp.i + 1) % n];
    return Math.round(sp.way === "x" ? Math.abs(b[0] - a[0]) : sp.way === "y" ? Math.abs(b[1] - a[1]) : sideLen(pc.p, sp.i));
  }
  if (pc.kind === "elbow") return t === "S" ? pc.p.L - pc.p.R : t === "E" ? bEnd(pc.p) : t === "F" ? sEnd(pc.p) : (pc.p as Record<string, number>)[t];
  if (pc.kind === "form") return (fp(pc) as Record<string, number>)[t] ?? 0;
  if (t === "T") return tT(pc.p);
  if (t === "YU") return tYU(pc.p);
  if (t === "ZU") return tZU(pc.p);
  return (pc.p as Record<string, number>)[t] ?? 0;
}
/* ---------- a measurement no one has given yet: blank wherever it would be said, and what's worked out from it
   too (Isaac, 1 December 2026: "leave measurements blank. Then tap line to add number") ---------- */
const DEP: Partial<Record<Tag, Tag[]>> = { S: ["L", "R"], E: ["L"], F: ["H"], T: ["W", "C0", "C1"], YU: ["H0", "H1"], ZU: ["D0", "D1"] };
export function blankOf(pc: Piece, t: Tag): boolean {
  if (pc.kind === "drawn") return false;
  const u = pc.unset;
  /* a radius that follows a width is blank till the width is given */
  if (pc.kind === "form") return u.includes(t) || (t === "R" && !!formOf(pc).rOf && u.includes(formOf(pc).rOf!) && pc.p.R === autoR(val(pc, formOf(pc).rOf!)));
  /* a side worked out from the others is blank till they're all given; an angled side's own length till its across
     and up are */
  if (pc.kind === "own") {
    const sp = sidePart(t);
    if (!sp || sp.way) return u.includes(t);
    const k = kindsOf(pc.p)[sp.i];
    if (freeKind(k)) return u.some((x) => x !== "D");
    return k === "a" ? sideTags(pc.p, sp.i).some((x) => u.includes(x)) : u.includes(t);
  }
  if (u.includes(t) || DEP[t]?.some((x) => u.includes(x))) return true;
  if (isTr(pc)) {
    if ((t === "Y" || t === "YU") && (u.includes("H0") || u.includes("H1"))) return true;
    if ((t === "Z" || t === "ZU") && (u.includes("D0") || u.includes("D1"))) return true;
    return false;
  }
  /* a box's right end is its left's till it's given its own */
  const pr = ({ D1: "D0", H1: "H0" } as Partial<Record<Tag, Tag>>)[t];
  return pc.kind === "box" && !!pr && u.includes(pr) && val(pc, t) === val(pc, pr);
}
/** A size as the drawing says it: blank when not given. */
export const txt = (pc: Piece, t: Tag) =>
  blankOf(pc, t) ? "" : t === "R" && pc.kind === "elbow" ? "R" + pc.p.R : pc.kind === "form" ? (isDeg(pc, t) ? val(pc, t) + "°" : t === "R" && formOf(pc).radius ? "R" + val(pc, t) : String(val(pc, t))) : GAP_TAGS.includes(t) && pc.kind === "box" ? gapDim(pc.p, t) : String(val(pc, t));
/** A size in words: a dash when not given. */
export const fig = (pc: Piece, t: Tag) => (blankOf(pc, t) ? "—" : String(val(pc, t)));
/** A line that can be pressed to give its size: on a piece drawn by hand, a side across or up, and an angled side's
    across and up; never a side worked out, nor an angled side's own length. */
export function canPress(pc: Piece, t: string): t is Tag {
  if (pc.kind === "own") {
    const sp = sidePart(t);
    return t === "D" || (!!sp && sp.i < pc.p.pts.length && sideTags(pc.p, sp.i).includes(t as Tag));
  }
  if (pc.kind === "form") return !!formOf(pc).lines[t as Tag];
  if (isSq(pc) && (t === "R" || t === "S")) return false;
  return !!(LINES[pc.kind] as Record<string, unknown>)[t];
}
/** Any size on the piece still blank. */
export const anyBlank = (pc: Piece) => pc.unset.length > 0;

/* ---------- ends, in the terms page's words ---------- */
export const ENDS: [End, string, string][] = [
  ["TDF", "TDF", "35 frame, corners bolted"],
  ["Raw", "Raw edge", "Cut edge, nothing formed"],
  ["Turnout", "Turnout", "Folded out, to fix to a unit or a floor"],
  ["Turn-in", "Turn-in", "Folded in, for a grille or a rim"],
  ["Slide", "Slide connection", "Hemmed, a cleat slid on"],
  ["Swage", "Swage", "Slides into the next piece"],
  ["Closed", "Closed", "No opening"],
];
export const END_NAMES: Record<Exclude<EndKey, Side>, string> = {
  bottom: "Bottom end",
  side: "Side end",
  front: "Front",
  back: "Back",
  left: "Left end",
  right: "Right end",
  top: "Top",
};
/** An end or a face by its name: a piece drawn by hand has its sides by number. */
export const endName = (k: EndKey): string => (isSide(k) ? `Side ${sideNo(k) + 1}` : END_NAMES[k]);
export function endTxt(pc: Piece, k: EndKey): string {
  const e = pc.ends[k];
  const t = pc.turn?.[k];
  if (e === "TDF") return "TDF";
  if (e === "Raw") return "Raw edge";
  if (e === "Turnout") return `Turnout ${t || 20}`;
  if (e === "Turn-in") return `Turn-in ${t || 15}`;
  if (e === "Slide") return "Slide connection";
  if (e === "Swage") return "Swage";
  return "Closed";
}
export function endShort(pc: Piece, k: EndKey): string {
  const s = endTxt(pc, k);
  return s === "Raw edge" ? "Raw" : s === "Slide connection" ? "Slide" : s;
}

/* ---------- spigots ---------- */
export const INCH: Record<number, number> = { 6: 150, 8: 200, 10: 250, 12: 300, 14: 350, 16: 400 };
export const FACES: [Face, string][] = [
  ["back", "Back"],
  ["front", "Front"],
  ["top", "Top"],
  ["left", "Left end"],
  ["right", "Right end"],
];
export const faceName = (f: Face | Side) => (isSide(f) ? `Side ${sideNo(f) + 1}` : FACES.find((x) => x[0] === f)![1]);
/** A piece that can carry a spigot: a box on a face, a piece drawn by hand on a side. */
export type SpigPiece = BoxPiece | OwnPiece;

/** The face's two sides: [along the spigot's width, along its height]. */
export function faceUV(pc: SpigPiece, face: Face | Side): [number, number] {
  /* a drawn piece's side: along it, then front to back */
  if (pc.kind === "own") return isSide(face) && sideNo(face) < pc.p.pts.length ? [Math.round(sideLen(pc.p, sideNo(face))), pc.p.D] : [0, 0];
  const { W, D0, D1, H0, H1 } = pc.p;
  const Hm = Math.min(H0, H1);
  const Dm = Math.min(D0, D1);
  if (face === "top") return [W, Dm];
  if (face === "left") return [D0, H0];
  if (face === "right") return [D1, H1];
  return [W, Hm];
}

/** Round while it fits the face with 25 clear each side; else an oval of the same perimeter, flat where the face is
    low, or stood up where the face is narrow (a boot's leg). */
export function fitSpig(pc: SpigPiece, sp: Spigot): void {
  const [u, v] = faceUV(pc, sp.face);
  const aw = u - 2 * CLEAR;
  const ah = v - 2 * CLEAR;
  const d = sp.d;
  if (d <= ah && d <= aw) {
    sp.shape = "round";
    sp.w = d;
    sp.h = d;
    return;
  }
  /* too wide for the face but not too tall: the oval stands up */
  if (d <= ah && d > aw && aw >= 20) {
    const w2 = Math.floor(aw / 5) * 5;
    const h2 = Math.round((Math.PI * d - Math.PI * w2) / 2 + w2);
    if (h2 <= ah) {
      sp.shape = "oval";
      sp.w = w2;
      sp.h = h2;
      return;
    }
  }
  const h = Math.max(5, Math.floor(ah / 5) * 5);
  const w = Math.round((Math.PI * d - Math.PI * h) / 2 + h);
  if (ah < 20 || w > aw || d <= ah) {
    sp.shape = "nofit";
    sp.w = d;
    sp.h = d;
    return;
  }
  sp.shape = "oval";
  sp.w = w;
  sp.h = h;
}
export const spSize = (sp: Spigot) => (sp.inch ? `${sp.inch} in` : `Ø${sp.d}`);
export function spDesc(sp: Spigot): string {
  if (sp.shape === "round") return `${spSize(sp)} round`;
  if (sp.shape === "oval") return `oval ${sp.w} × ${sp.h}`;
  return "too big for the face";
}
/** An oval's area as a share of the round it stands for. */
export function spArea(sp: Spigot): number {
  const w = Math.max(sp.w ?? sp.d, sp.h ?? sp.d);
  const h = Math.min(sp.w ?? sp.d, sp.h ?? sp.d);
  return Math.round((100 * ((Math.PI * h * h) / 4 + (w - h) * h)) / ((Math.PI * sp.d * sp.d) / 4));
}
/** The templates keep an oval at least two thirds of the round's diameter high. */
export const spTooFlat = (sp: Spigot) => sp.shape === "oval" && Math.min(sp.w ?? 0, sp.h ?? 0) < (sp.d * 2) / 3;

export function addSpig(pc: SpigPiece, face: Face | Side, inch: number | null, d?: number): number {
  const sp: Spigot = { face, inch: inch && INCH[inch] ? inch : null, d: d ?? (inch ? INCH[inch] : 250), len: 100 };
  fitSpig(pc, sp);
  pc.spig.push(sp);
  return pc.spig.length - 1;
}

/** Where a spigot sits on its face: its centre, kept 25 clear of every edge; centred when it hasn't been put. */
export function spPos(pc: SpigPiece, sp: Spigot) {
  const [U, V] = faceUV(pc, sp.face);
  const w = sp.w ?? sp.d;
  const h = sp.h ?? sp.d;
  const cl = (v: number, lo: number, hi: number) => (lo > hi ? (lo + hi) / 2 : Math.min(hi, Math.max(lo, v)));
  return { U, V, w, h, x: cl(sp.x ?? U / 2, CLEAR + w / 2, U - CLEAR - w / 2), y: cl(sp.y ?? V / 2, CLEAR + h / 2, V - CLEAR - h / 2) };
}
/** The edges each way across a face, as they're called: along it, then up it. */
const GAP_NAMES: Record<Face, [string, string, string, string]> = {
  front: ["left end", "right end", "bottom", "top"],
  back: ["left end", "right end", "bottom", "top"],
  top: ["left end", "right end", "back", "front"],
  left: ["back", "front", "bottom", "top"],
  right: ["back", "front", "bottom", "top"],
};
/** A spigot's gap to each edge of its face, mm, named by the edge. */
export function spGaps(pc: SpigPiece, sp: Spigot): [string, number][] {
  const q = spPos(pc, sp);
  const f = sp.face;
  const n: [string, string, string, string] = isSide(f) ? [`corner ${sideNo(f) + 1}`, `corner ${pc.kind === "own" ? ((sideNo(f) + 1) % pc.p.pts.length) + 1 : sideNo(f) + 2}`, "back", "front"] : GAP_NAMES[f];
  return [
    [n[0], Math.round(q.x - q.w / 2)],
    [n[1], Math.round(q.U - q.x - q.w / 2)],
    [n[2], Math.round(q.y - q.h / 2)],
    [n[3], Math.round(q.V - q.y - q.h / 2)],
  ];
}
/** A spigot put at x, y on its face: the gap to its first edge each way in 5s, never closer than 25. */
export function placeSpig(pc: SpigPiece, sp: Spigot, x: number, y: number): void {
  sp.x = x;
  sp.y = y;
  const q = spPos(pc, sp);
  sp.x = Math.round((q.x - q.w / 2) / 5) * 5 + q.w / 2;
  sp.y = Math.round((q.y - q.h / 2) / 5) * 5 + q.h / 2;
  const r = spPos(pc, sp);
  sp.x = r.x;
  sp.y = r.y;
}
/** Back to the middle of its face. */
export function centreSpig(sp: Spigot): void {
  delete sp.x;
  delete sp.y;
}

/* ---------- a piece's faces (Isaac, 30 November 2026: "pick a side from a 3d shape then adjust size"): each with its
   own sizes, how it joins, the spigots it carries, and where the 3D looks from to show it ---------- */
export type FaceId = "bottom" | "side" | "heel" | "cheek" | "throat" | "front" | "back" | "top" | "left" | "right" | Side;
export type FaceDef = { id: FaceId; name: string; tags: Tag[]; end?: EndKey; spig?: Face | Side; cam: { yaw: number; pitch: number } };
/** Where the 3D looks from to see a face whose way out is n: a little from the front. */
function camFor(nx: number, ny: number): { yaw: number; pitch: number } {
  const l = Math.hypot(nx, ny, 0.75);
  const v = [nx / l, ny / l, 0.75 / l];
  return { yaw: Math.round((Math.atan2(v[0], v[2]) * 180) / Math.PI), pitch: Math.max(-70, Math.min(70, Math.round((Math.asin(v[1]) * 180) / Math.PI))) };
}
export function faceList(pc: Piece): FaceDef[] {
  /* a drawn piece's faces are set on its drawing */
  if (pc.kind === "drawn") return [];
  if (pc.kind === "form") {
    /* each open end, by its size and join, then the body with the rest of its sizes */
    const def = formOf(pc);
    const out = formEdges(pc);
    const ends = (Object.keys(def.ends) as EndKey[]).map((k): FaceDef => {
      const i = out.findIndex((e) => e.end === k);
      const n = i < 0 ? ([0, 0] as [number, number]) : edgeOut(out.map((e) => e.p), i);
      const t = def.across[k];
      return { id: k as FaceId, name: endName(k), tags: [...(t ? [t] : []), ...(def.round && k === "right" ? [] : [def.depth])], end: k, cam: k === "front" ? { yaw: 18, pitch: 14 } : k === "back" ? { yaw: 198, pitch: 14 } : camFor(n[0], n[1]) };
    });
    const used = new Set(ends.flatMap((e) => e.tags));
    const rest = (Object.keys(def.lines) as Tag[]).filter((t) => !used.has(t));
    return def.ends.front ? ends : [...ends, { id: "front", name: "Body", tags: rest, cam: { yaw: 18, pitch: 14 } }];
  }
  if (pc.kind === "own") {
    const n = pc.p.pts.length;
    const sides = Array.from({ length: n }, (_, i) => sideTag(i));
    return [
      ...sides.map((id, i): FaceDef => ({ id, name: `Side ${i + 1}`, tags: [...sideTags(pc.p, i), "D"], end: id, spig: id, cam: camFor(...sideOut(pc.p, i)) })),
      { id: "front", name: "Front", tags: sides.flatMap((_, i) => sideTags(pc.p, i)), end: "front", cam: { yaw: 18, pitch: 14 } },
      { id: "back", name: "Back", tags: ["D"], end: "back", cam: { yaw: 198, pitch: 14 } },
    ];
  }
  if (pc.kind === "elbow") {
    const th = throat(pc);
    return [
      { id: "bottom", name: "Bottom end", tags: ["W", th ? "E" : "L"], end: "bottom", cam: { yaw: 28, pitch: -38 } },
      { id: "side", name: "Side end", tags: ["W", th ? "F" : "H"], end: "side", cam: { yaw: 72, pitch: 14 } },
      { id: "heel", name: "Heel", tags: isSq(pc) ? [] : ["R", "S"], cam: { yaw: -38, pitch: 30 } },
      { id: "cheek", name: "Cheek", tags: ["L", "H", "A", "B"], cam: { yaw: 18, pitch: 16 } },
      ...(th ? [{ id: "throat" as const, name: "Throat", tags: ["A", "B"] as Tag[], cam: { yaw: 62, pitch: -30 } }] : []),
    ];
  }
  if (isTr(pc))
    return [
      { id: "left", name: "Left end", tags: ["D0", "H0"], end: "left", spig: "left", cam: { yaw: -62, pitch: 18 } },
      { id: "right", name: "Right end", tags: ["D1", "H1"], end: "right", spig: "right", cam: { yaw: 68, pitch: 18 } },
      { id: "front", name: "Front", tags: ["W", "C0", "C1", "Y", "YU"], cam: { yaw: 18, pitch: 12 } },
      { id: "top", name: "Top", tags: ["W", "Z", "ZU"], cam: { yaw: 35, pitch: 52 } },
      { id: "back", name: "Back", tags: ["W", "Y", "YU"], cam: { yaw: 195, pitch: 10 } },
      { id: "bottom", name: "Bottom", tags: ["W", "Z", "ZU"], cam: { yaw: 35, pitch: -52 } },
    ];
  const lD = pc.p.D0 === pc.p.D1;
  const lH = pc.p.H0 === pc.p.H1;
  const across: Tag[] = lH ? ["W", "H0"] : ["W", "H0", "H1"];
  const flat: Tag[] = lD ? ["W", "D0"] : ["W", "D0", "D1"];
  return [
    { id: "front", name: "Front", tags: across, end: "front", spig: "front", cam: { yaw: 22, pitch: 18 } },
    { id: "left", name: "Left end", tags: ["D0", "H0"], end: "left", spig: "left", cam: { yaw: -62, pitch: 18 } },
    { id: "right", name: "Right end", tags: ["D1", "H1"], end: "right", spig: "right", cam: { yaw: 68, pitch: 18 } },
    { id: "top", name: "Top", tags: flat, end: "top", spig: "top", cam: { yaw: 30, pitch: 62 } },
    { id: "back", name: "Back", tags: across, end: "back", spig: "back", cam: { yaw: 205, pitch: 18 } },
    { id: "bottom", name: "Bottom", tags: flat, cam: { yaw: 30, pitch: -55 } },
  ];
}
export const faceOf = (pc: Piece, id: string) => faceList(pc).find((f) => f.id === id) ?? null;
/** An end that's open, by its key. */
export const isOpen = (pc: Piece, k: EndKey | undefined) => !!k && !!pc.ends[k] && pc.ends[k] !== "Closed";
/** Something on the face still wants a person: a size not set, how its end joins still asked, a spigot that doesn't fit. */
export function faceWants(pc: Piece, f: FaceDef): boolean {
  const w = checkTags(pc);
  if (f.tags.some((t) => w.includes(t))) return true;
  if (f.end && pc.checks[endCheck(f.end)] && !pc.checks[endCheck(f.end)].a) return true;
  return !!f.spig && pc.spig.some((sp) => sp.face === f.spig && sp.shape === "nofit");
}
/** The next face still to set, in the piece's own order; null when every face is set. */
export function nextFace(pc: Piece, id: string | null): FaceId | null {
  return faceList(pc).find((f) => f.id !== id && faceWants(pc, f))?.id ?? null;
}
/** A face in a line: its size and how it joins. */
export function faceSub(pc: Piece, f: FaceDef): string {
  if (pc.kind === "drawn") return summary(pc);
  const j = (k: EndKey) => (pc.ends[k] ? endTxt(pc, k) : "Closed");
  const g = (t: Tag) => fig(pc, t);
  if (pc.kind === "form") {
    if (!f.end) return summary(pc);
    const t = formOf(pc).across[f.end];
    const sz = formOf(pc).round && f.end === "right" ? `Ø${g("R")}` : `${t ? g(t) : "—"} × ${g(formOf(pc).depth)}`;
    return `${sz}, ${isOpen(pc, f.end) ? (pc.ends[f.end] === "Raw" ? "open, raw edge" : endTxt(pc, f.end)) : "closed"}`;
  }
  if (pc.kind === "own") {
    const o = (k: EndKey) => (isOpen(pc, k) ? (pc.ends[k] === "Raw" ? "open, raw edge" : endTxt(pc, k)) : "closed");
    if (isSide(f.id)) return [`${g(f.id)} × ${g("D")}`, o(f.id), ...pc.spig.filter((x) => x.face === f.id).map((x) => `a ${spSize(x)} spigot`)].join(", ");
    return `${pc.p.pts.length} sides, ${o(f.id as EndKey)}`;
  }
  if (pc.kind === "elbow") {
    const p = pc.p;
    if (f.id === "bottom") return `${g("W")} × ${g("E")}, ${j("bottom")}`;
    if (f.id === "side") return `${g("W")} × ${g("F")}, ${j("side")}`;
    if (f.id === "heel") return pc.vanes ? `Square, ${vanesTxt(pc.vanes).toLowerCase()}` : `R${g("R")}, then ${g("S")} straight`;
    if (f.id === "throat") return `Square, ${p.A} across, ${p.B} up`;
    return `${g("L")} long, ${g("H")} high${throat(pc) ? `, a throat ${p.A} × ${p.B}` : ""}`;
  }
  const p = pc.p;
  const sp = pc.spig.filter((x) => x.face === f.spig).map((x) => `a ${spSize(x)} spigot`);
  if (isTr(pc)) {
    if (f.id === "left" || f.id === "right") {
      const k = f.id;
      return [k === "left" ? `${g("D0")} × ${g("H0")}` : `${g("D1")} × ${g("H1")}`, isOpen(pc, k) ? (pc.ends[k] === "Raw" ? "open, raw edge" : endTxt(pc, k)) : "closed", ...sp].join(", ");
    }
    const run = `${g("W")} long${p.C0 || p.C1 ? `, ${g("T")} of it taper` : ""}`;
    if (f.id === "front" || f.id === "back") return `${run}, ${blankOf(pc, "Y") ? "—" : cenY(p) ? "centred up and down" : `${gapTxt(p, "Y")}, ${gapTxt(p, "YU")}`}`;
    return blankOf(pc, "Z") ? "—" : cenZ(p) ? "Centred front to back" : `${gapTxt(p, "Z")}, ${gapTxt(p, "ZU")}`;
  }
  const h = p.H0 === p.H1 ? g("H0") : `${g("H0")} to ${g("H1")}`;
  const d = p.D0 === p.D1 ? g("D0") : `${g("D0")} to ${g("D1")}`;
  const sz = f.id === "left" ? `${g("D0")} × ${g("H0")}` : f.id === "right" ? `${g("D1")} × ${g("H1")}` : f.id === "top" || f.id === "bottom" ? `${g("W")} × ${d}` : `${g("W")} × ${h}`;
  const end = f.end ? (isOpen(pc, f.end) ? (pc.ends[f.end] === "Raw" ? "open, raw edge" : endTxt(pc, f.end)) : "closed") : null;
  return [sz, end, ...sp].filter(Boolean).join(", ");
}

/* ---------- what is still to check ---------- */
export const openChecks = (pc: Piece) => Object.values(pc.checks).filter((c) => !c.a);
export const checkTags = (pc: Piece): Tag[] => [...openChecks(pc).flatMap((c) => c.tags), ...pc.unset];
export const toCheck = (pc: Piece) =>
  openChecks(pc).length + pc.unset.length + (pc.kind === "drawn" ? pc.p.todo : 0) + pc.spig.filter((s) => s.shape === "nofit").length;
export const totalToCheck = (pieces: Piece[]) => pieces.reduce((a, pc) => a + toCheck(pc), 0);

export function summary(pc: Piece): string {
  const g = (t: Tag) => fig(pc, t);
  /* drawn from its faces: its size each way, then how its open faces join */
  if (pc.kind === "drawn") {
    const j = joinsTxt(pc.p);
    return `${pc.p.X} wide, ${pc.p.Y} high, ${pc.p.Z} deep${j ? ", " + j : ", closed all round"}`;
  }
  if (pc.kind === "own") {
    const xs = pc.p.pts.map((q) => q[0]), ys = pc.p.pts.map((q) => q[1]);
    const all = pc.unset.some((t) => t !== "D") ? "" : `, ${Math.round(Math.max(...xs) - Math.min(...xs))} × ${Math.round(Math.max(...ys) - Math.min(...ys))} overall`;
    return `${pc.p.pts.length} sides, ${g("D")} deep${all}`;
  }
  if (pc.kind === "form") {
    const def = formOf(pc);
    if (pc.shape === "round-spigot") return `Ø${g("E")}, ${g("L")} long, ${pc.plain ? "plain" : "with a damper"}`;
    if (def.round) return `${g("W")} × ${g("E")} to Ø${g("R")}, ${g("L")} long`;
    const main = def.across[def.first ?? "bottom"] ?? "E";
    const other = (["F", "E"] as Tag[]).find((t) => t !== main && def.lines[t]);
    return [`${g(main)} × ${g(def.depth)}`, other ? `${g(other)} × ${g(def.depth)} out` : null, def.deg ? txt(pc, def.deg) || "—" : null, def.lines.L ? `${g("L")} long` : null, def.lines.Y ? `${g("Y")} offset` : null].filter(Boolean).join(", ");
  }
  if (pc.kind === "elbow")
    return `${g("W")} × ${g("E")} ${endShort(pc, "bottom").toLowerCase()} to ${g("W")} × ${g("F")} ${endShort(pc, "side").toLowerCase()}${throat(pc) ? `, ${g("L")} × ${g("H")} overall` : ""}`;
  if (isTr(pc)) return `${g("D0")} × ${g("H0")} ${trEndW(pc, "left")} to ${g("D1")} × ${g("H1")} ${trEndW(pc, "right")}, ${g("W")} long`;
  const p = pc.p;
  const d = p.D0 === p.D1 ? g("D0") : `${g("D0")} to ${g("D1")}`;
  const h = p.H0 === p.H1 ? g("H0") : `${g("H0")} to ${g("H1")}`;
  return `${g("W")} ${pc.names?.W ? "long" : "wide"}, ${d} deep, ${h} high`;
}

/** The box's taper question follows its sizes as they are now. */
export function shapeQ(pc: BoxPiece): string {
  const p = pc.p;
  const b: string[] = [];
  if (p.D0 !== p.D1) b.push(`${p.D0} deep on the left and ${p.D1} on the right`);
  if (p.H0 !== p.H1) b.push(`${p.H0} high on the left and ${p.H1} on the right`);
  const what = p.D0 !== p.D1 && p.H0 !== p.H1 ? "deeper and taller" : p.D0 !== p.D1 ? "deeper" : "taller";
  return `Is it ${what} at one end? It has ${b.join(", and ")}.`;
}
/** Once nothing differs end to end there is no taper to ask about. */
export function settle(pc: BoxPiece): void {
  const c = pc.checks.shape;
  if (!c) return;
  const p = pc.p;
  if (!c.a && p.D0 === p.D1 && p.H0 === p.H1) c.a = "no";
  c.tags = [...(p.D0 !== p.D1 ? (["D0", "D1"] as Tag[]) : []), ...(p.H0 !== p.H1 ? (["H0", "H1"] as Tag[]) : [])];
  c.opts = [
    ["Yes, as drawn", "yes"],
    [`No, ${p.D1} deep and ${p.H1} high all along`, "no"],
  ];
  c.q = shapeQ(pc);
}

/* ---------- a change to one line, and everything it moves ----------
   Returns an error in words when no shape can take the size; otherwise the lines that moved with it. */
export function change(pc: Piece, t: Tag, v: number): { err: string } | { follow: Follow[] } {
  const follow: Follow[] = [];
  if (pc.kind === "drawn") return { err: "A drawn piece's sizes are changed on its drawing." };
  if (pc.kind === "own") return changeOwn(pc, t, v);
  if (pc.kind === "form") return changeForm(pc, t, v);
  if (pc.kind === "box" && isTr(pc)) return changeTr(pc, t, v);
  /* a throat of 0 is a size: the ends meet at the corner */
  if (!Number.isFinite(v) || v < 0 || (v === 0 && t !== "A" && t !== "B")) return { err: "Give it a size in mm." };
  if (v > MAX_MM) return { err: `That is longer than a sheet. ${MAX_MM} at most.` };
  if (pc.kind === "elbow") return changeElbow(pc, t, v);
  const p = pc.p;
  if (t === "W") p.W = v;
  if (t === "D0" || t === "D1") {
    if (linkedD(pc)) {
      p.D0 = v;
      p.D1 = v;
    } else p[t] = v;
  }
  if (t === "H0" || t === "H1") {
    if (linkedH(pc)) {
      p.H0 = v;
      p.H1 = v;
    } else p[t] = v;
  }
  const pair = ({ D0: "D1", D1: "D0", H0: "H1", H1: "H0" } as Partial<Record<Tag, Tag>>)[t];
  pc.unset = pc.unset.filter((x) => x !== t && !(pair && x === pair && val(pc, t) === val(pc, pair)));
  settle(pc);
  refit(pc, follow);
  return { follow };
}
/** Each spigot fitted to its face again, saying any that changed. */
function refit(pc: SpigPiece, follow: Follow[]): void {
  for (const sp of pc.spig) {
    const b = spDesc(sp);
    fitSpig(pc, sp);
    const a = spDesc(sp);
    if (a !== b)
      follow.push({
        name: "Spigot, " + faceName(sp.face).toLowerCase(),
        from: b,
        to: a,
        why:
          sp.shape === "oval"
            ? (sp.h ?? 0) > (sp.w ?? 0)
              ? `${spSize(sp)} is too wide for ${faceUV(pc, sp.face)[0]}, same perimeter as the round`
              : `${spSize(sp)} is too tall for ${faceUV(pc, sp.face)[1]}, same perimeter as the round`
            : sp.shape === "round"
              ? "It fits round again"
              : "The face is too small for it",
      });
  }
}
/* A standard shape. A size given is kept where the shape can take it, and said why in its own words where it
   can't; an inside radius that was half its width follows the width till it's given its own. */
function changeForm(pc: FormPiece, t: Tag, v: number): { err: string } | { follow: Follow[] } {
  const def = formOf(pc);
  if (!def.lines[t]) return { err: "That isn't a line on this piece." };
  const deg = def.deg === t;
  if (!Number.isFinite(v) || v < 0) return { err: deg ? "Give it an angle in degrees." : "Give it a size in mm." };
  if (!deg && v > MAX_MM) return { err: `That is longer than a sheet. ${MAX_MM} at most.` };
  const was = { ...pc.p };
  const follow: Follow[] = [];
  const before = fp(pc);
  (pc.p as Record<string, number>)[t] = v;
  if (def.rOf === t && before.R === autoR((before as Record<string, number>)[t])) {
    pc.p.R = autoR(v);
    if (pc.p.R !== before.R && !pc.unset.includes(t)) follow.push({ name: "Inside radius", from: "R" + before.R, to: "R" + pc.p.R, why: "Half the width, 150 at least" });
  }
  const bad = def.bad(fp(pc));
  if (bad) {
    pc.p = was;
    return { err: bad };
  }
  pc.unset = pc.unset.filter((x) => x !== t);
  return { follow };
}
/* A piece drawn by hand. A side across or up given its length keeps its way; an angled side is given how far across
   and how far up it goes. What's worked out takes up the difference: the angled side that closes the shape, or with
   no angled side the last across and the last up. Refused where that leaves one of those no room, or makes the
   sides cross. */
function changeOwn(pc: OwnPiece, t: Tag, v: number): { err: string } | { follow: Follow[] } {
  if (!Number.isFinite(v) || v <= 0) return { err: "Give it a size in mm." };
  if (v > MAX_MM) return { err: `That is longer than a sheet. ${MAX_MM} at most.` };
  const p = pc.p;
  const n = p.pts.length;
  if (t === "D") {
    p.D = v;
    pc.unset = pc.unset.filter((x) => x !== t);
    const moved: Follow[] = [];
    refit(pc, moved);
    return { follow: moved };
  }
  const sp = sidePart(t);
  if (!sp || sp.i >= n) return { err: "That isn't a line on this piece." };
  const K = kindsOf(p);
  const k = K[sp.i];
  if (freeKind(k)) return { err: `Side ${sp.i + 1} is worked out from the others. Give those and it follows.` };
  if (k === "a" && !sp.way) return { err: `Side ${sp.i + 1} is angled: give how far across and how far up it goes.` };
  if (k !== "a" && sp.way) return { err: "That isn't a line on this piece." };
  const vec = p.pts.map((a, j): [number, number] => { const b = p.pts[(j + 1) % n]; return [b[0] - a[0], b[1] - a[1]]; });
  const was0 = vec.map((q): [number, number] => [q[0], q[1]]);
  const sg = (x: number) => (x < 0 ? -1 : 1);
  const me = vec[sp.i];
  if (sp.way === "x") me[0] = sg(me[0]) * v;
  else if (sp.way === "y") me[1] = sg(me[1]) * v;
  else if (k === "h") me[0] = sg(me[0]) * v;
  else me[1] = sg(me[1]) * v;
  /* what's worked out closes it */
  const free = freeSides(p);
  const sum = (axis: 0 | 1, but: number) => vec.reduce((a, q, j) => (j === but ? a : a + q[axis]), 0);
  for (const j of free) {
    if (K[j] === "c") vec[j] = [-sum(0, j), -sum(1, j)];
    if (K[j] === "H") vec[j] = [-sum(0, j), 0];
    if (K[j] === "V") vec[j] = [0, -sum(1, j)];
  }
  for (const j of free) {
    const l = Math.hypot(vec[j][0], vec[j][1]);
    const turned = (K[j] === "H" && sg(vec[j][0]) !== sg(was0[j][0])) || (K[j] === "V" && sg(vec[j][1]) !== sg(was0[j][1]));
    if (l < 10 || turned) return { err: `That leaves no room for side ${j + 1}. Try another size.` };
    if (l > MAX_MM) return { err: `That makes side ${j + 1} longer than a sheet. ${MAX_MM} at most.` };
  }
  const np: [number, number][] = [[p.pts[0][0], p.pts[0][1]]];
  for (let j = 0; j < n - 1; j++) np.push([np[j][0] + vec[j][0], np[j][1] + vec[j][1]]);
  if (crosses(np) || Math.abs(shoelace(np)) < 1 || sg(shoelace(np)) !== sg(shoelace(p.pts))) return { err: "The sides would cross. Try another size, or draw it again." };
  const was = free.map((j) => (blankOf(pc, sideTag(j)) ? null : val(pc, sideTag(j))));
  p.pts = settlePts(np);
  p.k = K;
  pc.unset = pc.unset.filter((x) => x !== t);
  const follow: Follow[] = [];
  free.forEach((j, q) => {
    const now = val(pc, sideTag(j));
    if (was[q] !== null && was[q] !== now && !blankOf(pc, sideTag(j))) follow.push({ name: `Side ${j + 1}`, from: String(was[q]), to: String(now), why: K[j] === "c" ? "It closes the shape" : "Worked out from the others" });
  });
  refit(pc, follow);
  return { follow };
}
/* A transition's lines. The length keeps the straights and the taper takes the difference; a straight takes from the
   taper, never all of it. An end's size keeps the right end centred where it was centred; where it wasn't, the right
   end's bottom and back stay put. A gap moves the right end; below 0 it stands past the left end's edge. */
function changeTr(pc: BoxPiece, t: Tag, v: number): { err: string } | { follow: Follow[] } {
  const p = pc.p as BoxSizes & { Y: number; Z: number; C0: number; C1: number };
  p.Y = p.Y ?? 0;
  p.Z = p.Z ?? 0;
  p.C0 = p.C0 ?? 0;
  p.C1 = p.C1 ?? 0;
  const was = { ...p };
  const T0 = tT(p), YU0 = tYU(p), ZU0 = tZU(p);
  const cy = cenY(p), cz = cenZ(p);
  const gap = GAP_TAGS.includes(t);
  if (!Number.isFinite(v) || (!gap && v < 0) || (v === 0 && !gap && t !== "C0" && t !== "C1")) return { err: "Give it a size in mm." };
  if (Math.abs(v) > MAX_MM) return { err: `That is longer than a sheet. ${MAX_MM} at most.` };
  if (t === "W") {
    if (v - p.C0 - p.C1 < 10) return { err: `The straights take ${p.C0 + p.C1}. ${p.C0 + p.C1 + 10} at least.` };
    p.W = v;
  }
  if (t === "C0" || t === "C1") {
    const o = t === "C0" ? p.C1 : p.C0;
    if (p.W - o - v < 10) return { err: `That leaves no taper. ${Math.max(0, p.W - o - 10)} at most, or make it longer.` };
    p[t] = v;
  }
  if (t === "T") {
    if (v < 10) return { err: "Give the taper 10 at least." };
    if (p.C0 + p.C1 + v > MAX_MM) return { err: `That is longer than a sheet. ${MAX_MM} at most.` };
    p.W = p.C0 + p.C1 + v;
  }
  const end = t === "D0" || t === "D1" || t === "H0" || t === "H1";
  if (end) {
    p[t] = v;
    if (cy) p.Y = Math.round((p.H0 - p.H1) / 2);
    if (cz) p.Z = Math.round((p.D0 - p.D1) / 2);
  }
  if (t === "Y") p.Y = v;
  if (t === "YU") p.Y = p.H0 - p.H1 - v;
  if (t === "Z") p.Z = v;
  if (t === "ZU") p.Z = p.D0 - p.D1 - v;
  const follow: Follow[] = [];
  const say = (k: Tag, name: string, from: string | number, to: string | number, why: string) => {
    if (k !== t && String(from) !== String(to) && !blankOf(pc, k)) follow.push({ name, from: String(from), to: String(to), why });
  };
  const gw = (x: number) => (x < 0 ? `${-x} past` : String(x));
  say("W", "Length", was.W, p.W, `The straights stay ${p.C0} and ${p.C1}`);
  say("T", "Taper", T0, tT(p), "What the straights leave");
  say("Y", "Below", gw(was.Y), gw(p.Y), end && cy ? "It stays centred" : "What the right end leaves");
  say("YU", "Above", gw(YU0), gw(tYU(p)), end && cy ? "It stays centred" : end ? "The right end’s bottom stays" : "What the right end leaves");
  say("Z", "Behind", gw(was.Z), gw(p.Z), end && cz ? "It stays centred" : "What the right end leaves");
  say("ZU", "In front", gw(ZU0), gw(tZU(p)), end && cz ? "It stays centred" : end ? "The right end’s back stays" : "What the right end leaves");
  refit(pc, follow);
  pc.unset = pc.unset.filter((x) => x !== t && !(t === "T" && x === "W"));
  return { follow };
}
/** The right end back in the middle of the left, up and down or front to back. */
export function centreTr(pc: BoxPiece, way: "Y" | "Z"): { err: string } | { follow: Follow[] } {
  const p = pc.p;
  return change(pc, way, way === "Y" ? Math.round((p.H0 - p.H1) / 2) : Math.round((p.D0 - p.D1) / 2));
}
/* An elbow's lines. The overall moved, the openings stay and the throat takes the difference, where there is a
   throat that way; where there isn't, the opening is the overall and moves with it. An opening moved, the overall
   stays and the throat takes the difference, the overall growing when the opening passes it. The throat moved, the
   openings stay and the overall grows or shrinks. A heel is never past what it turns in, nor into the throat:
   pressed, that is refused; moved by another line, it comes in. */
function changeElbow(pc: ElbowPiece, t: Tag, v: number): { err: string } | { follow: Follow[] } {
  const p = pc.p;
  const was = { ...p };
  const E0 = bEnd(p), F0 = sEnd(p), S0 = p.L - p.R;
  const long = `That is longer than a sheet. ${MAX_MM} at most.`;
  if (isSq(pc) && (t === "R" || t === "S")) return { err: "A square bend has a square heel, no radius." };
  const keepA = () => { if (was.A > 0) p.A = Math.max(0, p.L - E0); };
  const keepB = () => { if (was.B > 0) p.B = Math.max(0, p.H - F0); };
  if (t === "W") p.W = v;
  /* an overall or an opening given for the first time: the straight past the opening stays, the other follows */
  const noL = pc.unset.includes("L"), noH = pc.unset.includes("H");
  if (t === "L") { if (noL && v <= p.A) return { err: `The straight past the bottom end is ${p.A}. Make it longer than that.` }; p.L = v; if (!noL) keepA(); }
  if (t === "H") { if (noH && v <= p.B) return { err: `The straight under the side end is ${p.B}. Make it taller than that.` }; p.H = v; if (!noH) keepB(); }
  if (t === "E") { if (noL) p.L = v + p.A; else if (v > p.L) { p.L = v; p.A = 0; } else p.A = p.L - v; }
  if (t === "F") { if (noH) p.H = v + p.B; else if (v > p.H) { p.H = v; p.B = 0; } else p.B = p.H - v; }
  if (t === "A") { if (E0 + v > MAX_MM) return { err: long }; p.A = v; p.L = E0 + v; }
  if (t === "B") { if (F0 + v > MAX_MM) return { err: long }; p.B = v; p.H = F0 + v; }
  if (t === "R") {
    p.R = v;
    if (v > p.H) { p.H = v; keepB(); }
    if (v > p.L) { p.L = v; keepA(); }
  }
  if (t === "S") { if (p.R + v > MAX_MM) return { err: long }; p.L = p.R + v; keepA(); }
  const room = heelRoom(p);
  if (p.R > room) {
    if (t === "R") {
      Object.assign(p, was);
      return { err: `A heel of R${v} would cut into the throat. R${room} at most here.` };
    }
    p.R = room;
  }
  const th = throat(pc);
  const follow: Follow[] = [];
  const say = (k: Tag, name: string, from: number, to: number, why: string, pre = "") => {
    if (k !== t && from !== to) follow.push({ name, from: pre + from, to: pre + to, why });
  };
  say("L", th ? "Length, overall" : "Length", was.L, p.L, t === "A" ? `The bottom end stays ${E0}` : t === "E" ? "To fit the bottom end" : t === "S" ? "The heel stays R" + p.R : "To fit the heel");
  say("H", th ? "Height, overall" : "Height", was.H, p.H, t === "B" ? `The side end stays ${F0}` : t === "F" ? "To fit the side end" : "To fit the heel");
  say("R", "Heel", was.R, p.R, p.R < Math.min(p.H, p.L) ? "To clear the throat" : p.H <= p.L ? "To fit the height" : "To fit the length", "R");
  if (was.A > 0 || p.A > 0) {
    say("E", "Bottom end", E0, bEnd(p), bEnd(p) < E0 ? "To fit the length" : "What the throat leaves");
    say("A", "Throat across", was.A, p.A, p.A === 0 ? "The bottom end runs to the side end" : "What the bottom end leaves");
  }
  if (was.B > 0 || p.B > 0) {
    say("F", "Side end", F0, sEnd(p), sEnd(p) < F0 ? "To fit the height" : "What the throat leaves");
    say("B", "Throat up", was.B, p.B, p.B === 0 ? "The side end runs to the bottom" : "What the side end leaves");
  }
  say("S", "Straight", S0, p.L - p.R, p.L - p.R === 0 ? "The heel runs to the end" : "What is left after the heel");
  pc.unset = pc.unset.filter((x) => x !== t && !(t === "S" && x === "L") && !(t === "E" && x === "L") && !(t === "F" && x === "H"));
  return { follow };
}
export const followWords = (f: Follow[]) => f.map((x) => `${x.name.toLowerCase()} ${x.from} → ${x.to}`).join(", ");

/* ---------- the make-up rows ---------- */
export type Row = { k: string; t: string; s: string; w?: string | null; red?: boolean; add?: boolean };
export function insTxt(pc: Piece): string {
  if (pc.kind === "drawn") return pc.p.ins === "Nude" || !pc.p.ins ? "None" : pc.p.ins;
  const c = pc.checks.insul;
  const i = pc.ins;
  const at = c ? c.a : i.at;
  if (at === "none" || !i.mm) return "None";
  return `${i.mm} mm${i.type ? " " + i.type.toLowerCase() : ""}${at === "in" ? ", inside" : at === "out" ? ", outside" : ""}`;
}
/** About R per mm for duct rubber and fibreglass (k ≈ 0.036). */
export const rValue = (mm: number) => mm / 36;
/** The question on how an end joins, when the sketch didn't say: answered by picking the end. */
export const endCheck = (k: EndKey) => `end_${k}`;
/** Checks with a row of their own in the make-up; any other is listed by its own words. */
const OWN_ROW = new Set(["shape", "step", "insul"]);
export function rows(pc: Piece): Row[] {
  const R: Row[] = [];
  const ck = pc.checks;
  const g = (t: Tag) => fig(pc, t);
  R.push({ k: "name", t: "Piece", s: pc.name });
  if (pc.kind === "drawn") {
    const p = pc.p;
    const sp = Object.values(p.fk).flatMap((K) => K?.spig ?? []);
    R.push({ k: "drawn:size", t: "Overall", s: `${p.X} wide, ${p.Y} high, ${p.Z} deep` });
    R.push({ k: "drawn:joins", t: "Open", s: joinsTxt(p) || "Closed all round" });
    sp.forEach((x, i) => R.push({ k: "drawn:spig:" + i, t: "Spigot", s: `Ø${x.d} round` }));
    if (p.todo) R.push({ k: "drawn:todo", t: "Sizes", s: `${p.todo} still to set`, w: "To check" });
  }
  if (pc.kind === "own") {
    /* every face, how it joins: a side by its size */
    const fs: EndKey[] = [...pc.p.pts.map((_, i) => sideTag(i)), "front", "back"];
    for (const k of fs) {
      const j = joinOf(pc, k);
      const sz = isSide(k) ? `, ${g(k)} × ${g("D")}` : "";
      R.push({ k: "end:" + k, t: endName(k), s: (isOpen(pc, k) ? endTxt(pc, k) : "Closed") + sz + (j ? `, joins piece ${j.to}` : "") });
    }
    R.push({ k: "line:D", t: "How deep", s: g("D") });
  }
  for (const k of pc.kind === "own" ? [] : (Object.keys(pc.ends) as EndKey[])) {
    let sz: string;
    if (pc.kind === "form") {
      const t = formOf(pc).across[k];
      sz = formOf(pc).round && k === "right" ? `Ø${g("R")}` : pc.shape === "round-spigot" ? `Ø${g("E")}` : t ? `${g(t)} × ${g(formOf(pc).depth)}` : "onto the duct";
    } else if (pc.kind === "elbow") sz = k === "bottom" ? `${g("W")} × ${g("E")}` : `${g("W")} × ${g("F")}`;
    else sz = pc.kind === "box" ? (k === "right" ? `${g("D1")} × ${g("H1")}` : k === "left" ? `${g("D0")} × ${g("H0")}` : `${g("W")} × ${blankOf(pc, "H0") ? "—" : Math.min(pc.p.H0, pc.p.H1)}`) : "";
    const open = ck[endCheck(k)] && !ck[endCheck(k)].a;
    const j = joinOf(pc, k);
    R.push({ k: "end:" + k, t: endName(k), s: (pc.ends[k] === "Closed" ? "Closed" : `${endTxt(pc, k)}, ${sz}`) + (j ? `, joins piece ${j.to}` : ""), w: open ? "To check" : null });
  }
  if (pc.kind === "form") {
    const def = formOf(pc);
    const shown = new Set<Tag>([def.depth, ...(Object.values(def.across) as Tag[])]);
    for (const t of Object.keys(def.lines) as Tag[]) if (!shown.has(t)) R.push({ k: "line:" + t, t: def.lines[t]![0], s: blankOf(pc, t) ? "—" : txt(pc, t) });
    if (pc.shape === "round-spigot") R.push({ k: "plain", t: "Damper", s: pc.plain ? "None, plain" : "Butterfly" });
  }
  if (pc.kind === "box" && isTr(pc)) {
    const p = pc.p;
    R.push({ k: "line:W", t: "Length", s: `${g("W")}${p.C0 || p.C1 ? `: ${[p.C0 ? g("C0") + " straight" : null, g("T") + " taper", p.C1 ? g("C1") + " straight" : null].filter(Boolean).join(", ")}` : ""}` });
    R.push({ k: "line:Y", t: "Right end sits", s: trPlace(pc) });
  }
  if (pc.kind === "elbow" && throat(pc)) {
    R.push({ k: "line:A", t: "Throat", s: `Square, ${pc.p.A} across, ${pc.p.B} up` });
    R.push({ k: "line:L", t: "Overall", s: `${g("L")} long, ${g("H")} high` });
  }
  if (pc.kind === "elbow" && isSq(pc)) R.push({ k: "vanes", t: "Turning vanes", s: pc.vanes ?? "None" });
  else if (pc.kind === "elbow") R.push({ k: "line:R", t: "Heel", s: `R${g("R")}, then ${g("S")} straight` });
  if (ck.shape) R.push({ k: "check:shape", t: "Shape", s: summary(pc), w: ck.shape.a ? null : "To check" });
  if (ck.step)
    R.push({
      k: "check:step",
      t: "Step at the TDF end",
      s: ck.step.a ? ({ step: "30 mm step up", flange: "Part of the flange", off: "None" } as Record<string, string>)[ck.step.a] : "30 mm",
      w: ck.step.a ? null : "To check",
    });
  /* what else Tiff asked of the sketch, each on its own row */
  for (const [key, c] of Object.entries(ck)) {
    if (OWN_ROW.has(key) || key.startsWith("end_")) continue;
    R.push({ k: "check:" + key, t: c.row, s: c.a ? (c.opts.find((o) => o[1] === c.a)?.[0] ?? "") : "", w: c.a ? null : "To check" });
  }
  pc.spig.forEach((sp, i) =>
    R.push({
      k: "spig:" + i,
      t: "Spigot, " + faceName(sp.face).toLowerCase(),
      s:
        sp.shape === "oval"
          ? `${spSize(sp)}, made oval ${sp.w} × ${sp.h}`
          : sp.shape === "round"
            ? `${spSize(sp)} round, ${sp.len} long`
            : `${spSize(sp)}, too big for the face`,
      w: sp.shape === "nofit" ? "Doesn’t fit" : null,
      red: sp.shape === "nofit",
    }),
  );
  if (pc.kind === "box" && (!isTr(pc) || trSpigFace(pc))) R.push({ k: "spig:new", t: "Add a spigot", s: "", add: true });
  const insOpen = !!(ck.insul && !ck.insul.a);
  R.push({ k: insOpen ? "check:insul" : "ins", t: "Insulation", s: insTxt(pc), w: insOpen ? "To check" : null });
  R.push({ k: "qty", t: "Quantity", s: String(pc.qty) });
  R.push({ k: "gauge", t: "Metal", s: `Galv, ${pc.gauge ? pc.gauge + " mm" : "gauge not set"}` });
  R.push({ k: "note", t: "Note", s: pc.note || "None" });
  return R;
}

/* ---------- pieces added by hand ---------- */
export type KindDef = {
  g: string;
  name: string;
  kind?: Piece["kind"];
  p?: Record<string, number>;
  ends?: Piece["ends"];
  turn?: Piece["turn"];
  names?: Piece["names"];
  vanes?: Vanes;
  /** The spigots it comes with: a boot's. */
  spig?: { face: Face | Side; inch: number }[];
  /** Sizes blank on a new one, when not the kind's usual: a spigot's 100 deep is known. */
  unset?: Tag[];
  /** A drawn shape kept as a kind: its side's corners, what each side is, and how deep. */
  own?: { pts: [number, number][]; k: string; D: number };
  /** A standard shape of its own (forms.ts). */
  shape?: FormShape;
  off?: boolean;
};
/* The standard pieces, by their trade names in the Australian duct spec (BIM-MEPAUS 2020, plates 201 to 210) and the
   boots suppliers sell, then his own two (Isaac, 1 December 2026: "bang on" to the standard pieces mock,
   https://claude.ai/artifact/GJJGQ47ePy7NWR6TpCcdvv; "through boot is uni boot"; "only keep slope box and right angle
   boot", "from my ones"). A bend has a 150 straight each end unless it's said. */
const BOTH: Piece["ends"] = { left: "TDF", right: "TDF" };
const form = (shape: FormShape): KindDef => ({ g: FORMS[shape].g, name: FORMS[shape].name, kind: "form", shape });
export const KINDS: KindDef[] = [
  { g: "Straights and boxes", name: "Straight duct", kind: "box", p: { W: 1200, D0: 600, D1: 600, H0: 300, H1: 300 }, ends: BOTH, names: { W: ["Length", "End to end"] } },
  { g: "Straights and boxes", name: "Plenum box", kind: "box", p: { W: 1150, D0: 300, D1: 300, H0: 300, H1: 300 }, ends: { front: "Raw" } },
  { g: "Straights and boxes", name: "Return air box", kind: "box", p: { W: 1058, D0: 200, D1: 200, H0: 210, H1: 210 }, ends: { front: "Turnout" }, turn: { front: 20 } },
  form("radius-bend"),
  { g: "Bends", name: "Square throat radius bend", kind: "elbow", p: { W: 600, L: 550, H: 550, R: 400, A: 150, B: 150 }, ends: { bottom: "TDF", side: "TDF" } },
  { g: "Bends", name: "Square bend", kind: "elbow", p: { W: 600, L: 550, H: 550, R: 0, A: 150, B: 150 }, ends: { bottom: "TDF", side: "TDF" }, vanes: "Single blade" },
  form("mitre-bend"),
  { g: "Offsets and changes of size", name: "Mitred offset", kind: "box", p: { W: 600, D0: 400, H0: 300, D1: 400, H1: 300, Y: 150, Z: 0, C0: 50, C1: 50 }, ends: BOTH },
  form("radius-offset"),
  { g: "Offsets and changes of size", name: "Transition", kind: "box", p: { W: 600, D0: 600, H0: 400, D1: 400, H1: 250, Y: 75, Z: 100, C0: 50, C1: 50 }, ends: BOTH },
  form("rect-round"),
  form("radius-tee"),
  form("square-tee"),
  form("trouser"),
  form("radius-branch"),
  form("square-branch"),
  form("shoe"),
  { g: "Ends and spigots", name: "Rectangular spigot", kind: "box", p: { W: 600, D0: 100, D1: 100, H0: 300, H1: 300 }, ends: { front: "Turn-in", back: "Raw" }, turn: { front: 25 }, unset: ["W", "H0"] },
  { g: "Ends and spigots", name: "Blank end", kind: "box", p: { W: 600, D0: 25, D1: 25, H0: 300, H1: 300 }, ends: { front: "Raw" }, unset: ["W", "H0"] },
  form("round-spigot"),
  { g: "Boots", name: "Through boot", kind: "box", p: { W: 600, D0: 150, D1: 150, H0: 150, H1: 150 }, ends: { front: "Raw" }, spig: [{ face: "back", inch: 8 }] },
  { g: "Boots", name: "Side boot", kind: "box", p: { W: 600, D0: 150, D1: 150, H0: 150, H1: 150 }, ends: { front: "Raw" }, spig: [{ face: "top", inch: 8 }] },
  { g: "Boots", name: "End boot", kind: "box", p: { W: 600, D0: 200, D1: 200, H0: 200, H1: 200 }, ends: { front: "Raw" }, spig: [{ face: "right", inch: 6 }] },
  {
    g: "Your own", name: "Right angle boot", kind: "own",
    own: { pts: [[0, 0], [150, 0], [150, 100], [300, 100], [300, 200], [0, 200]], k: "hVHvhv", D: 350 },
    ends: { e3: "Raw" }, spig: [{ face: "e0", inch: 8 }],
    names: { e0: ["Leg", "Underneath, where the spigot is"], e3: ["Out end", "The opening"], e4: ["Length", "Along the top"], e5: ["High", "Up the back"] },
  },
  {
    g: "Your own", name: "Slope box", kind: "own",
    own: { pts: [[0, 0], [800, 0], [800, 20], [0, 400]], k: "hvcv", D: 400 },
    ends: { e0: "Turn-in" }, turn: { e0: 15 }, spig: [{ face: "e3", inch: 10 }],
    names: { e0: ["Length", "Along the bottom"], e1: ["Short end", "Up"], e3: ["Tall end", "Up"], D: ["Width", "Front to back"] },
  },
];
/** What a kind was called before it took its trade name: a drawing kept, or words said, may still use it. */
const WAS: Record<string, string> = { "radius heel elbow": "Square throat radius bend", offset: "Mitred offset", "return box": "Return air box" };
export const kindNamed = (name: string) => KINDS.find((x) => x.name.toLowerCase() === (WAS[name.toLowerCase()] ?? name).toLowerCase() && !x.off);
/** Every name a kind can be added by, longest first, for words said. */
export const KIND_WORDS = [...KINDS.map((k) => k.name.toLowerCase()), ...Object.keys(WAS)].sort((x, y) => y.length - x.length);
/* A roof sleeve, a canvas connection and any other one-off are drawn by hand (Isaac, 1 December 2026: "Alot of
   those pieces are just ones I made up in drawing, we should be able to make them but they definitely aren't standard
   pieces"). */
export const OWN_NAME = "Own piece";

/** A new piece from the list; its sizes start unset (orange) until each is set. */
export function newPiece(name: string, n: number): Piece | null {
  const k = kindNamed(name);
  if (!k || !k.kind) return null;
  const common = {
    n,
    name: k.name,
    ends: { ...(k.ends ?? {}) },
    turn: { ...(k.turn ?? {}) },
    ins: { mm: 0, type: null, at: "none" as const },
    qty: 1,
    gauge: null,
    note: "",
    spig: [] as Spigot[],
    checks: {} as Record<string, Check>,
    ...(k.names ? { names: k.names } : {}),
  };
  let pc: Piece;
  if (k.kind === "form") {
    if (!k.shape) return null;
    const def = FORMS[k.shape];
    pc = { ...common, kind: "form", shape: k.shape, p: { ...def.p }, ends: { ...def.ends }, unset: [...def.ask] };
  } else if (k.kind === "own") {
    if (!k.own) return null;
    const p: OwnSizes = { D: k.own.D, pts: k.own.pts.map((q): [number, number] => [q[0], q[1]]), k: k.own.k };
    pc = { ...common, kind: "own", p, unset: [...p.pts.flatMap((_, i) => sideTags(p, i)), "D"] };
  } else if (!k.p) return null;
  else if (k.kind === "elbow")
    pc = k.vanes
      ? { ...common, kind: "elbow", p: { W: k.p.W, L: k.p.L, H: k.p.H, R: 0, A: k.p.A ?? 0, B: k.p.B ?? 0 }, vanes: k.vanes, unset: ["W", "L", "H"] }
      : { ...common, kind: "elbow", p: { W: k.p.W, L: k.p.L, H: k.p.H, R: k.p.R, A: k.p.A ?? 0, B: k.p.B ?? 0 }, unset: ["W", "L", "H", "R"] };
  else if (k.p.C0 !== undefined)
    pc = { ...common, kind: "box", p: { W: k.p.W, D0: k.p.D0, D1: k.p.D1, H0: k.p.H0, H1: k.p.H1, Y: k.p.Y ?? 0, Z: k.p.Z ?? 0, C0: k.p.C0, C1: k.p.C1 ?? 0 }, unset: ["W", "C0", "C1", "D0", "H0", "D1", "H1"] };
  else pc = { ...common, kind: "box", p: { W: k.p.W, D0: k.p.D0, D1: k.p.D1, H0: k.p.H0, H1: k.p.H1 }, unset: k.unset ? [...k.unset] : ["W", "D0", "H0"] };
  if (pc.kind === "box" || pc.kind === "own") for (const sp of k.spig ?? []) addSpig(pc, sp.face, sp.inch);
  return pc;
}
/** A piece drawn by hand from the corners tapped: each side across or up blank till its length is given, an angled
    side till its across and up are, and how deep; the side that closes it is worked out. Every face closed till it's
    said how it joins. Null when the corners make no shape. */
export function newOwn(corners: [number, number][], n: number): OwnPiece | null {
  const pts = ownCorners(corners);
  if (!pts) return null;
  return {
    n,
    name: OWN_NAME,
    kind: "own",
    p: { D: 300, pts, k: sideKinds(pts) },
    ends: {},
    turn: {},
    ins: { mm: 0, type: null, at: "none" },
    qty: 1,
    gauge: null,
    note: "",
    spig: [],
    checks: {},
    unset: [...pts.flatMap((_, i) => sideTags({ D: 0, pts }, i)), "D"],
  };
}
export const renumber = (pieces: Piece[]) => pieces.forEach((pc, i) => (pc.n = i + 1));

/* ---------- pieces joined end to end (Isaac, 30 November 2026: "add a function to start new connecting piece"):
   a piece started on another's open end takes that end's size, join and insulation; both keep the join, and a
   change to one end moves the other ---------- */
/** An end's opening: across, then up (or front to back on the top). */
export function endSize(pc: Piece, k: EndKey): [number, number] {
  if (pc.kind === "drawn") return [0, 0];
  if (pc.kind === "form") return [val(pc, formOf(pc).depth), val(pc, formOf(pc).across[k] ?? formOf(pc).depth)];
  if (pc.kind === "own") return isSide(k) ? [pc.p.D, val(pc, k)] : [pc.p.D, pc.p.D];
  if (pc.kind === "elbow") return k === "bottom" ? [pc.p.W, bEnd(pc.p)] : [pc.p.W, sEnd(pc.p)];
  const b = pc.p;
  const Hm = Math.min(b.H0, b.H1), Dm = Math.min(b.D0, b.D1);
  return k === "left" ? [b.D0, b.H0] : k === "right" ? [b.D1, b.H1] : k === "top" ? [b.W, Dm] : [b.W, Hm];
}
/** The sizes that make an end's opening, in the same order. */
export function endTags(pc: Piece, k: EndKey): [Tag, Tag] {
  if (pc.kind === "drawn") return ["D", "D"];
  if (pc.kind === "form") return [formOf(pc).depth, formOf(pc).across[k] ?? formOf(pc).depth];
  if (pc.kind === "own") return ["D", isSide(k) ? k : "D"];
  if (pc.kind === "elbow") return k === "bottom" ? ["W", throat(pc) ? "E" : "L"] : ["W", throat(pc) ? "F" : "H"];
  return k === "left" ? ["D0", "H0"] : k === "right" ? ["D1", "H1"] : k === "top" ? ["W", "D0"] : ["W", "H0"];
}
/** The end each kind meets another piece with. */
export const FIRST_END: Record<string, EndKey> = { ...Object.fromEntries(Object.values(FORMS).flatMap((d) => (d.first && d.across[d.first] && !d.round ? [[d.name, d.first]] : []))), Transition: "left", "Mitred offset": "left", "Straight duct": "left", "Square throat radius bend": "bottom", "Square bend": "bottom", "Plenum box": "front", "Return air box": "front" };
/** An open end another piece can start on: a side of a piece drawn by hand is a rectangle, its front and back aren't. */
export const canJoin = (pc: Piece, k: EndKey) => pc.kind !== "drawn" && isOpen(pc, k) && !(pc.kind === "own" && !isSide(k)) && !(pc.kind === "form" && (!formOf(pc).across[k] || formOf(pc).round || pc.shape === "round-spigot"));
export const joinOf = (pc: Piece, k: EndKey): Join | undefined => pc.joins?.find((j) => j.end === k);
/** An end made the size of the one it meets: what moved with it, and its sizes no longer to set. */
export function setEnd(pc: Piece, k: EndKey, [a, b]: [number, number]): Follow[] {
  const out: Follow[] = [];
  for (const [t, v] of [[endTags(pc, k)[0], a], [endTags(pc, k)[1], b]] as [Tag, number][]) {
    if (val(pc, t) !== v) {
      const r = change(pc, t, v);
      if (!("err" in r)) out.push(...r.follow);
    }
    pc.unset = pc.unset.filter((x) => x !== t);
  }
  return out;
}
/** After a piece changes, every piece joined to it has its end made to match, said as what moved.
    Returns a new list; the one changed is pieces[at]. */
export function syncJoins(pieces: Piece[], at: number): { pieces: Piece[]; follow: Follow[] } {
  const out = pieces.map((x) => x);
  const pc = out[at];
  const follow: Follow[] = [];
  if (!pc?.joins?.length) return { pieces: out, follow };
  for (const j of pc.joins) {
    const oi = out.findIndex((x) => x.n === j.to);
    if (oi < 0) continue;
    const want = endSize(pc, j.end);
    const had = endSize(out[oi], j.toEnd);
    if (want[0] === had[0] && want[1] === had[1]) continue;
    const other = JSON.parse(JSON.stringify(out[oi])) as Piece;
    setEnd(other, j.toEnd, want);
    out[oi] = other;
    follow.push({ name: `Piece ${other.n}, ${endName(j.toEnd).toLowerCase()}`, from: `${had[0]} × ${had[1]}`, to: `${want[0]} × ${want[1]}`, why: `Joined to this ${endName(j.end).toLowerCase()}` });
  }
  return { pieces: out, follow };
}
/** A piece of a kind started on pieces[at]'s open end: its meeting end that size, with that join and turnout, and
    the same insulation; the join kept on both. Returns the new list, or null for a kind that can't be drawn. */
export function addJoined(pieces: Piece[], name: string, at: number, end: EndKey): Piece[] | null {
  const src = pieces[at];
  const k = FIRST_END[kindNamed(name)?.name ?? name];
  const made = newPiece(name, pieces.length + 1);
  if (!src || !k || !made || !canJoin(src, end)) return null;
  made.ends = { ...made.ends, [k]: src.ends[end]! };
  made.turn = { ...made.turn };
  if (src.turn[end]) made.turn[k] = src.turn[end];
  else delete made.turn[k];
  setEnd(made, k, endSize(src, end));
  /* a size blank on the end it meets is blank on this one too */
  const theirs = endTags(src, end), mine = endTags(made, k);
  theirs.forEach((t, i) => { if (blankOf(src, t) && !made.unset.includes(mine[i])) made.unset.push(mine[i]); });
  made.ins = { ...src.ins };
  made.joins = [{ end: k, to: src.n, toEnd: end }];
  const s2 = { ...src, joins: [...(src.joins ?? []).filter((j) => j.end !== end), { end, to: made.n, toEnd: k }] };
  return [...pieces.map((x, i) => (i === at ? s2 : x)), made];
}
/** A piece taken off takes its joins with it, and the numbers after it move up. */
export function removePiece(pieces: Piece[], at: number): Piece[] {
  const gone = pieces[at]?.n;
  const out = pieces.filter((_, i) => i !== at).map((x) => (x.joins ? { ...x, joins: x.joins.filter((j) => j.to !== gone).map((j) => ({ ...j, to: gone !== undefined && j.to > gone ? j.to - 1 : j.to })) } : x));
  renumber(out);
  return out;
}

/** Keys sorted all the way down: the database hands jsonb back with its keys in its own order. */
export function canonical(v: unknown): string {
  if (Array.isArray(v)) return "[" + v.map(canonical).join(",") + "]";
  if (v && typeof v === "object")
    return "{" + Object.keys(v as Record<string, unknown>).sort().filter((k) => (v as Record<string, unknown>)[k] !== undefined).map((k) => JSON.stringify(k) + ":" + canonical((v as Record<string, unknown>)[k])).join(",") + "}";
  return JSON.stringify(v ?? null);
}
/** The drawing as it is now, to compare with the state at its last share. Same pieces, same state, whatever the key order. */
export const shareState = (pieces: Piece[], note: string) => canonical(pieces) + note;
