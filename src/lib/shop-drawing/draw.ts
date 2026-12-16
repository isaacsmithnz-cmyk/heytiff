/* Drawing a piece: its 3D view through a camera that can turn, and its flat views with sizes.
   Out comes a list of marks; the web writes them as an SVG string, the phone as react-native-svg
   elements, with every sized line carrying a tag so a press on it opens that size.
   Framework free: the same file is copied into the phone app. */
import { edgeOut, formEdges, formOf, fp, val, endShort, faceList, faceWants, isOpen, isTr, kindsOf, linkedD, linkedH, sideOut, sideTag, spGaps, spPos, spSize, checkTags, throat, txt } from "./rules";
import { COLLAR } from "./forms";
import type { BoxPiece, DrawnPiece, ElbowPiece, ElbowSizes, FormPiece, OwnPiece, OwnSizes, Piece, Spigot, Tag } from "./types";
import { area, bb, carry, fitAll, fromSizes, geoOf, guides, KV, legMm, lenMm, partMiddles, SHUT, shownLegs, sideAx, SIZED, TURN_MM, upWord, VAX, VIEW_NAME, type Ax, type FK, type View } from "./drawn";

export const INK = "#050505";
export const GREYQ = "#5F6A79";
export const BLUE = "#2563EB";
export const ORANGE_WORD = "#B45309";
export const RED_WORD = "#BE123C";
export const FAINT = "rgba(5,5,5,.22)";
/** A dot on a face with a size still to set: orange's bright value, beside the face's name. */
export const ORANGE = "#F97316";
/** Insulation is drawn black (Isaac, 30 November 2026: "Make the installation black"). */
export const LINING = INK;

export type Mark =
  | { k: "path"; d: string; stroke: string; width: number; fill?: string; dash?: string; round?: boolean }
  | { k: "text"; x: number; y: number; text: string; size: number; weight: number; fill: string; anchor: "start" | "middle" | "end"; rotate?: number; halo?: boolean }
  | { k: "dot"; x: number; y: number; r: number; fill: string }
  /** A picture: a drawn piece's 3D, as the drawing page took it, kept to its own shape inside the box. */
  | { k: "img"; x: number; y: number; w: number; h: number; href: string }
  /** A wide, invisible target over a line or shape; pressing it opens that size (or spigot "SP0"). */
  | { k: "hit"; d: string; tag: string; width: number; area?: boolean };
/** A spigot that can be dragged across its face: where it's drawn, and how far one mm along and up its face is on the
    scene, so a finger's move is the spigot's in mm. */
export type Grip = { i: number; hull: [number, number][]; u: [number, number]; v: [number, number]; x: number; y: number };
export type Scene = { w: number; h: number; marks: Mark[]; label: string; grips?: Grip[] };

export type ViewOpts = {
  sel?: string | null;
  warn?: string[];
  bad?: string[];
  hit?: boolean;
  thumb?: boolean;
  cam?: Cam;
  fs?: number;
  dd?: number;
  margin?: [number, number, number, number];
  /** The 3D's faces are pressed, not its lines: each named, a dot on one still to set, `face` outlined. */
  faces?: boolean;
  face?: string | null;
  /** Lines drawn blue as the one pressed is: the face being set's own. */
  sels?: string[] | null;
  /** Spigots whose gap to each edge is drawn on their face. */
  gaps?: number[];
};
export function viewOpts(pc: Piece, extra: ViewOpts = {}): ViewOpts {
  return {
    warn: checkTags(pc),
    bad: pc.spig.map((s, i) => (s.shape === "nofit" ? "SP" + i : null)).filter((x): x is string => !!x),
    ...extra,
  };
}

/* ---------- the camera ---------- */
export type Cam = { yaw: number; pitch: number };
/** 45 and 35.26 is the drawing's own isometric view. */
export const DEFCAM: Cam = { yaw: 45, pitch: 35.264 };
export const turned = (c: Cam) => Math.abs(c.yaw - DEFCAM.yaw) > 0.5 || Math.abs(c.pitch - DEFCAM.pitch) > 0.5;
/** A drag of dx, dy points turns the camera from where it was. */
export const dragCam = (from: Cam, dx: number, dy: number): Cam => ({
  yaw: from.yaw - dx * 0.6,
  pitch: Math.max(-85, Math.min(85, from.pitch + dy * 0.6)),
});
type V3 = [number, number, number];
type V2 = [number, number];
function camVecs(c: Cam) {
  const t = (c.yaw * Math.PI) / 180;
  const f = (c.pitch * Math.PI) / 180;
  const v: V3 = [Math.cos(f) * Math.sin(t), Math.sin(f), Math.cos(f) * Math.cos(t)];
  const r: V3 = [Math.cos(t), 0, -Math.sin(t)];
  const u: V3 = [-Math.sin(f) * Math.sin(t), Math.cos(f), -Math.sin(f) * Math.cos(t)];
  return { v, r, u };
}

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const add3 = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
function normal(v: V3[]): V3 {
  const n: V3 = [0, 0, 0];
  for (let i = 0; i < v.length; i++) {
    const a = v[i];
    const b = v[(i + 1) % v.length];
    n[0] += (a[1] - b[1]) * (a[2] + b[2]);
    n[1] += (a[2] - b[2]) * (a[0] + b[0]);
    n[2] += (a[0] - b[0]) * (a[1] + b[1]);
  }
  const l = Math.hypot(...n) || 1;
  return [n[0] / l, n[1] / l, n[2] / l];
}
const cent = (v: V3[]): V3 => v.reduce<V3>((s, q) => [s[0] + q[0] / v.length, s[1] + q[1] / v.length, s[2] + q[2] / v.length], [0, 0, 0]);
export function stad(w: number, h: number, n = 28): V2[] {
  /* an oval stood up is the flat one turned */
  if (h > w) return stad(h, w, n).map(([a, b]) => [b, a] as V2);
  const r = h / 2;
  const s = Math.max(0, w / 2 - r);
  return Array.from({ length: n }, (_, i) => {
    const a = (i / n) * 2 * Math.PI;
    const c = Math.cos(a);
    return [(c >= 0 ? s : -s) + r * c, r * Math.sin(a)] as V2;
  });
}
function hull(P: V2[]): V2[] {
  const p = P.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const cr = (o: V2, a: V2, b: V2) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo: V2[] = [];
  const up: V2[] = [];
  for (const q of p) {
    while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop();
    lo.push(q);
  }
  for (const q of p.slice().reverse()) {
    while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop();
    up.push(q);
  }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}
function fit(pts: V2[], w: number, h: number, m: [number, number, number, number]) {
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (const [x, y] of pts) {
    x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
  }
  const aw = w - m[1] - m[3];
  const ah = h - m[0] - m[2];
  const s = Math.min(aw / (x1 - x0 || 1), ah / (y1 - y0 || 1));
  const ox = m[3] + (aw - (x1 - x0) * s) / 2 - x0 * s;
  const oy = m[0] + (ah - (y1 - y0) * s) / 2 - y0 * s;
  return { s, f: ([x, y]: V2): V2 => [x * s + ox, y * s + oy] };
}
const P2 = (a: V2) => a[0].toFixed(1) + " " + a[1].toFixed(1);
const poly = (pts: V2[], close = true) => "M" + pts.map(P2).join("L") + (close ? "Z" : "");

const isSel = (tag: string | null | undefined, o: ViewOpts) => !!tag && (tag === o.sel || !!o.sels?.includes(tag));
function strokeFor(tag: string | null | undefined, o: ViewOpts) {
  if (isSel(tag, o)) return BLUE;
  if (tag && o.bad?.includes(tag)) return RED_WORD;
  return INK;
}
/** A size that can be pressed is press blue (Isaac, 1 December 2026: "Make it clearer that you can tap the
    measurements"); on the PDF, ink. */
function textCol(tag: string | null | undefined, o: ViewOpts) {
  if (isSel(tag, o)) return BLUE;
  if (tag && o.bad?.includes(tag)) return RED_WORD;
  if (tag && o.warn?.includes(tag as Tag)) return ORANGE_WORD;
  if (tag && o.hit) return BLUE;
  return INK;
}

/* ---------- solids ---------- */
/** A face of the solid: its corners, each edge's line, which face it is, and its way out when it's known. */
type Face3 = { v: V3[]; t: (string | null)[]; id?: string; n?: V3 };
/** Round from the heel's foot: the bottom end, the throat (up, then across), the side end, the straight, the heel.
    A line of no length is left out. */
export function elbowProfile(p: ElbowSizes) {
  const { L, H, R } = p;
  const A = p.A ?? 0, B = p.B ?? 0, E = L - A;
  const th = A > 0 || B > 0;
  const P: V2[] = [[0, 0]];
  const T: string[] = [];
  const to = (q: V2, t: string) => {
    const l = P[P.length - 1];
    if (Math.hypot(q[0] - l[0], q[1] - l[1]) < 0.5) return;
    T.push(t);
    P.push(q);
  };
  to([E, 0], th ? "E" : "L");
  to([E, B], "B");
  to([L, B], "A");
  to([L, H], th ? "F" : "H");
  to([R, H], "S");
  /* a square bend's heel is a corner, no curve */
  if (R < 0.5) {
    T.push("H");
    return { P, T };
  }
  const n = 14;
  for (let i = 1; i <= n; i++) {
    const a = Math.PI / 2 + ((Math.PI / 2) * i) / n;
    P.push([R + R * Math.cos(a), H - R + R * Math.sin(a)]);
    T.push("R");
  }
  if (H - R > 0.5) T.push("H");
  else P.pop();
  return { P, T };
}
function solidElbow(p: ElbowSizes): Face3[] {
  const { P, T } = elbowProfile(p);
  const W = p.W;
  const at = (q: V2, z: number): V3 => [q[0], q[1], z];
  const N = P.length;
  /* each face knows its way out from the way the profile runs: guessed from the piece's middle, a throat's floor
     faced up on a bend with a deep throat, and was drawn as a face outside where it's the inside seen through the end */
  const F: Face3[] = [
    { v: P.map((q) => at(q, 0)), t: T, n: [0, 0, -1] },
    { v: P.map((q) => at(q, W)), t: T, n: [0, 0, 1] },
  ];
  for (let k = 0; k < N; k++) {
    const a = P[k];
    const b = P[(k + 1) % N];
    const prevArc = T[(k - 1 + N) % N] === "R";
    const thisArc = T[k] === "R";
    const nextArc = T[(k + 1) % N] === "R";
    const [ox, oy] = edgeOut(P, k);
    F.push({ v: [at(a, 0), at(b, 0), at(b, W), at(a, W)], t: [T[k], thisArc && nextArc ? "~" : "W", T[k], thisArc && prevArc ? "~" : "W"], n: [ox, oy, 0] });
  }
  return F;
}
/** A piece drawn by hand: its side, as drawn, at the back and the front, and a flat face along each of its sides, each
    knowing its way out (a side going in can face the middle). */
function solidOwn(p: OwnSizes): Face3[] {
  const n = p.pts.length;
  const D = p.D;
  /* a side across or up is pressed for its length; an angled one, and one worked out, isn't */
  const K = kindsOf(p);
  const tag = (i: number) => (K[i] === "h" || K[i] === "v" ? sideTag(i) : null);
  const F: Face3[] = [
    { id: "back", v: p.pts.map(([x, y]) => [x, y, 0] as V3), t: p.pts.map((_, i) => tag(i)), n: [0, 0, -1] },
    { id: "front", v: p.pts.map(([x, y]) => [x, y, D] as V3), t: p.pts.map((_, i) => tag(i)), n: [0, 0, 1] },
  ];
  for (let i = 0; i < n; i++) {
    const a = p.pts[i], b = p.pts[(i + 1) % n];
    const [ox, oy] = sideOut(p, i);
    F.push({ id: sideTag(i), v: [[a[0], a[1], 0], [b[0], b[1], 0], [b[0], b[1], D], [a[0], a[1], D]], t: [tag(i), "D", tag(i), "D"], n: [ox, oy, 0] });
  }
  return F;
}
/** A standard shape: its outline at the back and the front, and a face along each of its lines, a curve's faces
    running into each other; an open end is the face along its line. The rectangular to round is its own solid. */
function solidForm(pc: FormPiece): Face3[] {
  const def = formOf(pc);
  if (def.round) return solidRound(pc);
  const E = formEdges(pc);
  const n = E.length;
  const D = val(pc, def.depth);
  const pts = E.map((e) => e.p);
  const tag = (i: number) => E[i].t ?? null;
  const spig = pc.shape === "round-spigot";
  const F: Face3[] = [
    { id: spig ? "back" : "front", v: pts.map(([x, y]) => [x, y, 0] as V3), t: E.map((e, i) => (e.smooth ? (spig ? "~" : null) : tag(i))), n: [0, 0, -1] },
    { id: "front", v: pts.map(([x, y]) => [x, y, D] as V3), t: E.map((e, i) => (e.smooth ? (spig ? "~" : null) : tag(i))), n: [0, 0, 1] },
  ];
  /* a round's ends are rings, drawn whole */
  if (spig) for (const f of F) f.t = f.t.map(() => null);
  for (let i = 0; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % n];
    const [ox, oy] = edgeOut(pts, i);
    const sm = !!E[i].smooth, prev = !!E[(i - 1 + n) % n].smooth, next = !!E[(i + 1) % n].smooth;
    const along = sm ? null : tag(i);
    F.push({ id: E[i].end ?? "skin", v: [[a[0], a[1], 0], [b[0], b[1], 0], [b[0], b[1], D], [a[0], a[1], D]], t: [along, sm && next ? "~" : def.depth, along, sm && prev ? "~" : def.depth], n: [ox, oy, 0] });
  }
  return F;
}
/** A rectangular to round: its square end, four flat sides in to the round, the corners rolled between them, and the
    collar. Along x; the square end high (E) by deep (W), the round on its middle. */
function solidRound(pc: FormPiece): Face3[] {
  const p = fp(pc);
  const r = p.R / 2, N = 6;
  const ring = (x: number, a: number): V3 => [x, p.E / 2 + r * Math.cos(a), p.W / 2 + r * Math.sin(a)];
  const C: V3[] = [[0, p.E, p.W], [0, 0, p.W], [0, 0, 0], [0, p.E, 0]];
  const F: Face3[] = [{ id: "left", v: [C[2], C[1], C[0], C[3]], t: ["W", "E", "W", "E"], n: [-1, 0, 0] }];
  for (let k = 0; k < 4; k++) {
    const a0 = (k * Math.PI) / 2;
    /* the flat side before this corner, to the round's point square to it */
    F.push({ id: "skin", v: [C[(k + 3) % 4], C[k], ring(p.L, a0)], t: [k % 2 ? "E" : "W", null, null] });
    for (let j = 0; j < N; j++) {
      const a = a0 + ((Math.PI / 2) * j) / N, b = a0 + ((Math.PI / 2) * (j + 1)) / N;
      F.push({ id: "skin", v: [C[k], ring(p.L, a), ring(p.L, b)], t: [j ? "~" : null, null, j < N - 1 ? "~" : null] });
    }
  }
  const M = 4 * N;
  for (let j = 0; j < M; j++) {
    const a = (2 * Math.PI * j) / M, b = (2 * Math.PI * (j + 1)) / M, m = (a + b) / 2;
    F.push({ id: "skin", v: [ring(p.L, a), ring(p.L, b), ring(p.L + COLLAR, b), ring(p.L + COLLAR, a)], t: [null, "~", null, "~"], n: [0, Math.cos(m), Math.sin(m)] });
  }
  F.push({ id: "right", v: Array.from({ length: M }, (_, j) => ring(p.L + COLLAR, (2 * Math.PI * j) / M)), t: Array.from({ length: M }, () => null), n: [1, 0, 0] });
  return F;
}
/** Which of the piece's faces each polygon is: an elbow's by the line its profile runs along, a box's in order. */
function faceIds(pc: Piece, F: Face3[]): void {
  if (pc.kind !== "elbow") return;
  const L = pc.p.L;
  F[0].id = F[1].id = "cheek";
  for (let k = 2; k < F.length; k++) {
    const fc = F[k];
    const t = fc.t[0];
    const onSide = Math.abs(fc.v[0][0] - L) < 0.5 && Math.abs(fc.v[1][0] - L) < 0.5;
    fc.id = t === "L" || t === "E" ? "bottom" : t === "A" || t === "B" ? "throat" : t === "F" ? "side" : t === "H" && onSide ? "side" : "heel";
  }
}
const area2 = (P: V2[]) => { let a = 0; for (let i = 0; i < P.length; i++) { const p = P[i], q = P[(i + 1) % P.length]; a += p[0] * q[1] - q[0] * p[1]; } return Math.abs(a) / 2; };
/** The face's outline moved d out (or in) in its own plane: a frame round an opening, or the lining inside it. */
function band(v: V3[], _n: V3, d: number, out: boolean): V3[] {
  const N = v.length;
  /* each edge's way out of the face, from the way its corners run round it: right where the face goes in too */
  const w = normal(v);
  const en = v.map((a, i) => {
    const e = sub(v[(i + 1) % N], a);
    const m: V3 = [e[1] * w[2] - e[2] * w[1], e[2] * w[0] - e[0] * w[2], e[0] * w[1] - e[1] * w[0]];
    const l = Math.hypot(...m) || 1;
    return [m[0] / l, m[1] / l, m[2] / l] as V3;
  });
  return v.map((q, i) => {
    const a = en[(i - 1 + N) % N], b = en[i];
    const k = (out ? d : -d) / (1 + dot(a, b));
    return add3(q, mul(add3(a, b), k));
  });
}
/** A box, or a transition in its three runs: the left straight, the taper, the right straight, the right end placed
    Y up and Z in. Each side face is a flat quad in each run. */
function solidBox(p: BoxPiece["p"]): Face3[] {
  const { W, D0, D1, H0, H1 } = p;
  const C0 = p.C0 ?? 0, C1 = p.C1 ?? 0, Y = p.Y ?? 0, Z = p.Z ?? 0;
  const tr = p.C0 !== undefined;
  type End = { y0: number; y1: number; z0: number; z1: number; D: string; H: string };
  const r0: End = { y0: 0, y1: H0, z0: 0, z1: D0, D: "D0", H: "H0" };
  const r1: End = { y0: Y, y1: Y + H1, z0: Z, z1: Z + D1, D: "D1", H: "H1" };
  const secs: [number, number, End, End, string][] = [];
  if (C0 > 0.5) secs.push([0, C0, r0, r0, "C0"]);
  secs.push([C0, W - C1, r0, r1, tr ? "T" : "W"]);
  if (C1 > 0.5) secs.push([W - C1, W, r1, r1, "C1"]);
  const F: Face3[] = [];
  for (const [xa, xb, a, b, t] of secs) {
    F.push({ id: "bottom", v: [[xa, a.y0, a.z0], [xb, b.y0, b.z0], [xb, b.y0, b.z1], [xa, a.y0, a.z1]], t: [t, b.D, t, a.D] });
    F.push({ id: "top", v: [[xa, a.y1, a.z0], [xa, a.y1, a.z1], [xb, b.y1, b.z1], [xb, b.y1, b.z0]], t: [a.D, t, b.D, t] });
    F.push({ id: "back", v: [[xa, a.y0, a.z0], [xa, a.y1, a.z0], [xb, b.y1, b.z0], [xb, b.y0, b.z0]], t: [a.H, t, b.H, t] });
    F.push({ id: "front", v: [[xa, a.y0, a.z1], [xb, b.y0, b.z1], [xb, b.y1, b.z1], [xa, a.y1, a.z1]], t: [t, b.H, t, a.H] });
  }
  F.push({ id: "left", v: [[0, 0, 0], [0, 0, D0], [0, H0, D0], [0, H0, 0]], t: ["D0", "H0", "D0", "H0"] });
  F.push({ id: "right", v: [[W, Y, Z], [W, Y + H1, Z], [W, Y + H1, Z + D1], [W, Y, Z + D1]], t: ["H1", "D1", "H1", "D1"] });
  return F;
}

/* ---------- the piece in 3D ---------- */
/* A duct is hollow (Isaac, 30 November 2026: "its not showing internal. looks like a solid piece"): an open end is
   no face but a way in, the far walls inside seen through it, darker, its frame round it (TDF's 35 and a turnout
   fold out, a turn-in folds in) and its lining inside it ("insulation not showing"). */
export function iso(pc: Piece, w: number, h: number, o: ViewOpts): Scene {
  /* a piece drawn from its faces is the picture its drawing page took; with none, the box it fills */
  if (pc.kind === "drawn") {
    const m = o.thumb ? 4 : 14;
    if (pc.pic) return { w, h, marks: [{ k: "img", x: m, y: m, w: w - 2 * m, h: h - 2 * m, href: pc.pic }], label: "3D" };
    return iso({ ...pc, kind: "box", p: { W: pc.p.X, D0: pc.p.Z, D1: pc.p.Z, H0: pc.p.Y, H1: pc.p.Y }, spig: [], ends: {} }, w, h, { ...o, hit: false });
  }
  const CV = camVecs(o.cam ?? DEFCAM);
  const pj = (q: V3): V2 => [dot(q, CV.r) * 1.2247, -dot(q, CV.u) * 1.2247];
  const F = pc.kind === "elbow" ? solidElbow(pc.p) : pc.kind === "own" ? solidOwn(pc.p) : pc.kind === "form" ? solidForm(pc) : solidBox(pc.p);
  faceIds(pc, F);
  const S = pc.kind === "box" || pc.kind === "own" ? pc.spig.map((sp, i) => { const g = spig3(pc, sp); return { i, sp, ...g, vis: dot(g.n, CV.v) > 0 }; }) : [];
  const all = F.flatMap((f) => f.v);
  const bc = cent(all);
  const Lt = ((): V3 => { const l: V3 = [0.35, 1, 0.62]; const n = Math.hypot(...l); return [l[0] / n, l[1] / n, l[2] / n]; })();
  const { s: scale, f } = fit(all.concat(S.flatMap((s) => s.out)).map(pj), w, h, o.thumb ? [4, 4, 4, 4] : [14, 14, 14, 14]);
  const P = (q: V3) => f(pj(q));
  const sw = o.thumb ? 1 : 1.4;
  const marks: Mark[] = [];
  const hits: Mark[] = [];
  const grips: Grip[] = [];
  const spig = (s: (typeof S)[number]) => {
    const t = "SP" + s.i;
    const c = strokeFor(t, o);
    const H = hull(s.ring.concat(s.out).map(P));
    const R = s.out.map(P);
    marks.push({ k: "path", d: poly(H), stroke: c, width: sw, fill: "#EDEDEE" });
    marks.push({ k: "path", d: poly(R), stroke: c, width: sw, fill: "rgba(5,5,5,.28)" });
    if (o.hit) hits.push({ k: "hit", d: poly(H), tag: t, width: 10, area: true });
    if (o.hit && s.vis) {
      const z = P(s.O), pu = P(add3(s.O, s.u)), pv = P(add3(s.O, s.v));
      grips.push({ i: s.i, hull: H, u: [pu[0] - z[0], pu[1] - z[1]], v: [pv[0] - z[0], pv[1] - z[1]], x: s.q.x, y: s.q.y });
    }
  };
  S.filter((s) => !s.vis).forEach(spig);
  const open = new Set(Object.entries(pc.ends).filter(([, e]) => e && e !== "Closed").map(([k]) => k));
  const shown: { fc: Face3; n: V3 }[] = [];
  const inside: { fc: Face3; n: V3; hole?: boolean }[] = [];
  for (const fc of F) {
    let n = fc.n ?? normal(fc.v);
    if (!fc.n && dot(n, sub(cent(fc.v), bc)) < 0) n = [-n[0], -n[1], -n[2]];
    if (dot(n, CV.v) > 1e-6) shown.push({ fc, n });
    else inside.push({ fc, n, hole: open.has(fc.id ?? "") });
  }
  /* farthest faces first, each with its own edges, so a throat's faces sit behind the end that's nearer */
  const far = (a: { fc: Face3 }, b: { fc: Face3 }) => dot(cent(a.fc.v), CV.v) - dot(cent(b.fc.v), CV.v);
  shown.sort(far);
  inside.sort(far);
  /* An open end facing away still has its frame: a TDF's or a turnout's stands out past the piece, so it's drawn
     first and the piece covers what's behind it (Isaac, 1 December 2026: "tdf connections arent showing on some
     sides"). */
  for (const { fc, n } of inside.filter((x) => x.hole).sort(far)) {
    const id = fc.id ?? "";
    const e = pc.ends[id as keyof typeof pc.ends];
    const d = e === "TDF" ? 35 : e === "Turnout" ? (pc.turn[id as keyof typeof pc.turn] ?? 20) : 0;
    if (!d) continue;
    const B = band(fc.v, n, d, true);
    const g = Math.round((255 - 250 * (0.03 + (1 - Math.max(0, dot(mul(n, -1) as V3, Lt))) * 0.2)) * 0.92);
    marks.push({ k: "path", d: poly(B.map(P)), stroke: INK, width: o.thumb ? 0.8 : 1, fill: `rgb(${g},${g},${g})` });
  }
  /* the inside, in sight only through an open end */
  const ways = shown.filter((x) => open.has(x.fc.id ?? ""));
  const drawIn = ({ fc, n, hole }: (typeof inside)[number]) => {
      /* the other open end, seen through this one: its outline, the daylight left in it */
      if (hole) {
        marks.push({ k: "path", d: poly(fc.v.map(P)), stroke: INK, width: o.thumb ? 0.6 : 0.9 });
        return;
      }
      /* well darker than any face outside, so a way in never reads as a face (Isaac, 1 December 2026: "the 3ds,
         seems to get confused about whats open and whats closed") */
      const g = Math.round(112 + Math.max(0, dot(mul(n, -1) as V3, Lt)) * 46);
      marks.push({ k: "path", d: poly(fc.v.map(P)), stroke: "none", width: 0, fill: `rgb(${g},${g},${g})` });
      fc.v.forEach((q, i) => { if (fc.t[i] !== "~") marks.push({ k: "path", d: `M${P2(P(q))}L${P2(P(fc.v[(i + 1) % fc.v.length]))}`, stroke: "rgba(5,5,5,.5)", width: o.thumb ? 0.6 : 0.9, round: true }); });
      /* a spigot on this wall, seen from inside: its hole, dark through to the tube (Isaac, 30 November 2026: "it
         looked like a blank plate from the inside") */
      for (const sv of S) if (sv.sp.face === fc.id) marks.push({ k: "path", d: poly(sv.ring.map(P)), stroke: strokeFor("SP" + sv.i, o), width: o.thumb ? 0.8 : 1.2, fill: "rgba(5,5,5,.62)" });
  };
  const key = (q: V3, r: V3) => [q, r].map((x) => x.map((y) => y.toFixed(1)).join(",")).sort().join("|");
  /* a seam between two curved faces both in sight is no edge */
  const smooth = new Map<string, number>();
  for (const { fc } of shown) fc.v.forEach((q, i) => { if (fc.t[i] === "~") { const k = key(q, fc.v[(i + 1) % fc.v.length]); smooth.set(k, (smooth.get(k) ?? 0) + 1); } });
  /* never thinner than 2.5 points, however long the piece */
  const ins = pc.ins.at !== "none" && pc.ins.mm ? Math.max(pc.ins.mm, 2.5 / (scale * 1.2247)) : 0;
  const drawOut = ({ fc, n }: (typeof shown)[number]) => {
    const lum = Math.max(0, dot(n, Lt));
    const a = 0.03 + (1 - lum) * 0.2;
    const g = Math.round(255 - 250 * a);
    const fill = `rgb(${g},${g},${g})`;
    const id = fc.id ?? "";
    if (open.has(id)) {
      const e = pc.ends[id as keyof typeof pc.ends];
      const t = pc.turn[id as keyof typeof pc.turn];
      const d = e === "TDF" ? 35 : e === "Turnout" ? (t ?? 20) : e === "Turn-in" ? (t ?? 15) : 0;
      if (d) {
        const B = band(fc.v, n, d, e !== "Turn-in");
        const [outer, inner] = e === "Turn-in" ? [fc.v, B] : [B, fc.v];
        /* a shade darker than a face, so a frame on top reads against the page and against the piece */
        const fg = Math.round(g * 0.92);
        marks.push({ k: "path", d: poly(outer.map(P)) + poly(inner.slice().reverse().map(P)), stroke: "none", width: 0, fill: `rgb(${fg},${fg},${fg})` });
        marks.push({ k: "path", d: poly((e === "Turn-in" ? B : outer).map(P)), stroke: INK, width: o.thumb ? 0.8 : 1 });
      }
      if (ins) {
        const out = pc.ins.at === "out";
        const I = band(fc.v, n, ins, out);
        const [x, y] = out ? [I, fc.v] : [fc.v, I];
        marks.push({ k: "path", d: poly(x.map(P)) + poly(y.slice().reverse().map(P)), stroke: "none", width: 0, fill: LINING });
        marks.push({ k: "path", d: poly(I.map(P)), stroke: INK, width: 0.8 });
      }
    } else marks.push({ k: "path", d: poly(fc.v.map(P)), stroke: "none", width: 0, fill });
    fc.v.forEach((q, i) => {
      const r = fc.v[(i + 1) % fc.v.length];
      let t = fc.t[i];
      if (t === "~") {
        if ((smooth.get(key(q, r)) ?? 0) > 1) return;
        /* a curve's edge is its radius to press, where the shape has one */
        t = pc.kind === "form" && !formOf(pc).lines.R ? null : "R";
      }
      const a2 = P(q), b2 = P(r);
      const on = !!t && t === o.sel;
      marks.push({ k: "path", d: `M${P2(a2)}L${P2(b2)}`, stroke: strokeFor(o.faces ? null : t, o), width: on ? 2.6 : sw, round: true });
      /* a square bend's top is its length again, given at the bottom: no press */
      if (o.hit && t && !o.faces && !(t === "S" && pc.kind === "elbow" && pc.vanes)) hits.push({ k: "hit", d: `M${P2(a2)}L${P2(b2)}`, tag: t, width: 18 });
    });
    if (o.hit && o.faces && id) hits.push({ k: "hit", d: poly(fc.v.map(P)), tag: "face:" + id, width: 0, area: true });
  };
  /* A face outside that sits behind an open end, where that end is on the page: what's inside is nearer, so it's
     drawn among the inside's walls, farthest first, and they cover it (a throat's wall under the floor seen through
     the side end stood in front of that floor). */
  const in2 = (q: V2, Q: V2[]) => {
    let c = false;
    for (let i = 0, j = Q.length - 1; i < Q.length; j = i++)
      if (Q[i][1] > q[1] !== Q[j][1] > q[1] && q[0] < ((Q[j][0] - Q[i][0]) * (q[1] - Q[i][1])) / (Q[j][1] - Q[i][1]) + Q[i][0]) c = !c;
    return c;
  };
  const side2 = (a: V2, b: V2, q: V2) => (b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0]);
  const cross2 = (a: V2, b: V2, c: V2, d: V2) => side2(a, b, c) * side2(a, b, d) < 0 && side2(c, d, a) * side2(c, d, b) < 0;
  const through = (x: (typeof shown)[number]) => {
    if (open.has(x.fc.id ?? "")) return false;
    /* drawn a little small, so a face that only shares an edge with the end isn't taken for one behind it */
    const small = (Q: V2[]): V2[] => {
      const c: V2 = [Q.reduce((a, q) => a + q[0], 0) / Q.length, Q.reduce((a, q) => a + q[1], 0) / Q.length];
      return Q.map((q) => [q[0] + (c[0] - q[0]) * 0.04, q[1] + (c[1] - q[1]) * 0.04]);
    };
    const Q = small(x.fc.v.map(P));
    return ways.some((O) => {
      if (!x.fc.v.every((v) => dot(sub(v, O.fc.v[0]), O.n) < 0.5)) return false;
      const R = small(O.fc.v.map(P));
      if (Q.some((q) => in2(q, R)) || R.some((q) => in2(q, Q))) return true;
      return Q.some((a, i) => R.some((c, j) => cross2(a, Q[(i + 1) % Q.length], c, R[(j + 1) % R.length])));
    });
  };
  /* An open end with nothing of the piece out past it is drawn last: its frame stands out in its own plane, in front
     of the faces beside it, which a face nearer by its middle covered (a shoe's and a side branch's top frame showed
     on the far sides only). */
  const last = shown.filter((x) => open.has(x.fc.id ?? "") && all.every((v) => dot(sub(v, x.fc.v[0]), x.n) < 0.5));
  if (ways.length) {
    const back = shown.filter(through);
    /* by each face's farthest corner: a cheek's middle can sit nearer than a wall that stands in front of it */
    const deep = (x: { fc: Face3 }) => Math.min(...x.fc.v.map((v) => dot(v, CV.v)));
    const first = [...inside.map((x) => ({ ...x, in: true })), ...back.map((x) => ({ ...x, in: false, hole: false }))].sort((a, b) => deep(a) - deep(b) || far(a, b));
    for (const x of first) (x.in ? drawIn : drawOut)(x);
    for (const x of shown) if (!back.includes(x) && !last.includes(x)) drawOut(x);
  } else for (const x of shown) if (!last.includes(x)) drawOut(x);
  for (const x of last) drawOut(x);
  S.filter((s) => s.vis).forEach(spig);
  /* a transition's side being set: the left end's outline carried to the right, dashed, so the gaps read against it */
  if (pc.kind === "box" && isTr(pc) && o.faces && ["front", "back", "top", "bottom"].includes(o.face ?? "")) {
    const { W, H0, D0 } = pc.p;
    marks.push({ k: "path", d: poly(([[W, 0, 0], [W, H0, 0], [W, H0, D0], [W, 0, D0]] as V3[]).map(P)), stroke: GREYQ, width: 1.1, dash: "4 3" });
  }
  /* the gaps from a spigot to each edge of its face */
  for (const s of S) {
    if (!s.vis || !o.gaps?.includes(s.i)) continue;
    const { O, u, v, q } = s;
    const at = (x: number, y: number) => P(add3(O, add3(mul(u, x), mul(v, y))));
    const G: [V2, V2][] = [
      [at(0, q.y), at(q.x - q.w / 2, q.y)],
      [at(q.x + q.w / 2, q.y), at(q.U, q.y)],
      [at(q.x, 0), at(q.x, q.y - q.h / 2)],
      [at(q.x, q.y + q.h / 2), at(q.x, q.V)],
    ];
    spGaps(pc as BoxPiece | OwnPiece, s.sp).forEach(([, mm], k) => {
      const [a2, b2] = G[k];
      marks.push({ k: "path", d: `M${P2(a2)}L${P2(b2)}`, stroke: INK, width: 1 });
      marks.push({ k: "dot", x: a2[0], y: a2[1], r: 1.8, fill: INK });
      marks.push({ k: "dot", x: b2[0], y: b2[1], r: 1.8, fill: INK });
      marks.push({ k: "text", x: (a2[0] + b2[0]) / 2, y: (a2[1] + b2[1]) / 2, text: String(mm), size: 10, weight: 700, fill: INK, anchor: "middle", halo: true });
    });
  }
  /* each face in sight named, a dot on one still to set; the one being set outlined */
  if (o.faces) {
    const by: Record<string, { P: V2[]; ar: number }[]> = {};
    for (const { fc } of shown) {
      const Q = fc.v.map(P);
      (by[fc.id ?? ""] ??= []).push({ P: Q, ar: area2(Q) });
    }
    const E = new Map<string, { a: V2; b: V2; n: number }>();
    for (const { P: Q } of by[o.face ?? ""] ?? [])
      Q.forEach((a2, i) => {
        const b2 = Q[(i + 1) % Q.length];
        const k = [P2(a2), P2(b2)].sort().join("|");
        const e = E.get(k);
        if (e) e.n++;
        else E.set(k, { a: a2, b: b2, n: 1 });
      });
    let d = "";
    for (const e of E.values()) if (e.n === 1) d += `M${P2(e.a)}L${P2(e.b)}`;
    if (d) marks.push({ k: "path", d, stroke: BLUE, width: 2.4, round: true });
    for (const fd of faceList(pc)) {
      const g = by[fd.id];
      if (!g || g.reduce((a2, x) => a2 + x.ar, 0) < 700) continue;
      const big = g.reduce((a2, x) => (x.ar > a2.ar ? x : a2));
      const c: V2 = [big.P.reduce((a2, q) => a2 + q[0], 0) / big.P.length, big.P.reduce((a2, q) => a2 + q[1], 0) / big.P.length];
      const want = faceWants(pc, fd);
      const on = fd.id === o.face;
      const x = c[0] + (want ? 5 : 0);
      marks.push({ k: "text", x, y: c[1], text: fd.name, size: 11, weight: on ? 700 : 600, fill: on ? INK : GREYQ, anchor: "middle", halo: true });
      if (want) marks.push({ k: "dot", x: x - (fd.name.length * 6.1) / 2 - 6, y: c[1], r: 3.5, fill: ORANGE });
    }
  }
  return { w, h, marks: marks.concat(hits), label: `${pc.name} in 3D`, grips };
}
/** A spigot in 3D: its ring on the face where it sits, and the same ring its length out. */
function spig3(pc: BoxPiece | OwnPiece, sp: Spigot) {
  const ring3 = (F: { u: V3; v: V3; n: V3 }, O: V3) => {
    const q = spPos(pc, sp);
    const C = add3(O, add3(mul(F.u, q.x), mul(F.v, q.y)));
    const ring = stad(sp.w ?? sp.d, sp.h ?? sp.d).map(([a, b]) => add3(C, add3(mul(F.u, a), mul(F.v, b))));
    return { ring, out: ring.map((r) => add3(r, mul(F.n, sp.len))), n: F.n, O, u: F.u, v: F.v, q };
  };
  /* on a drawn piece's side: along the side from its first corner, then front to back */
  if (pc.kind === "own") {
    const n = pc.p.pts.length;
    const i = Math.min(n - 1, Math.max(0, Number(String(sp.face).slice(1)) || 0));
    const a = pc.p.pts[i], b = pc.p.pts[(i + 1) % n];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const [ox, oy] = sideOut(pc.p, i);
    return ring3({ u: [(b[0] - a[0]) / l, (b[1] - a[1]) / l, 0], v: [0, 0, 1], n: [ox, oy, 0] }, [a[0], a[1], 0]);
  }
  const { W, D0, D1, H0, H1 } = pc.p;
  const Hm = Math.min(H0, H1), Dm = (D0 + D1) / 2, Hc = (H0 + H1) / 2;
  const F = {
    front: { c: [W / 2, Hm / 2, Dm] as V3, u: [1, 0, 0] as V3, v: [0, 1, 0] as V3, n: [0, 0, 1] as V3 },
    back: { c: [W / 2, Hm / 2, 0] as V3, u: [1, 0, 0] as V3, v: [0, 1, 0] as V3, n: [0, 0, -1] as V3 },
    top: { c: [W / 2, Hc, Dm / 2] as V3, u: [1, 0, 0] as V3, v: [0, 0, 1] as V3, n: [0, 1, 0] as V3 },
    left: { c: [0, H0 / 2, D0 / 2] as V3, u: [0, 0, 1] as V3, v: [0, 1, 0] as V3, n: [-1, 0, 0] as V3 },
    right: { c: [W, (pc.p.Y ?? 0) + H1 / 2, (pc.p.Z ?? 0) + D1 / 2] as V3, u: [0, 0, 1] as V3, v: [0, 1, 0] as V3, n: [1, 0, 0] as V3 },
  }[sp.face as "front" | "back" | "top" | "left" | "right"];
  const q = spPos(pc, sp);
  /* the face's corner, and the spigot's centre where it's been put */
  return ring3(F, add3(F.c, add3(mul(F.u, -q.U / 2), mul(F.v, -q.V / 2))));
}

/* ---------- flat views ---------- */
type Seg = { a: V2; b: V2; t: string | null };
/** auto: worked out, not given: grey, and no press. */
/** on: drawn on the line it measures, its number beside it, with no line carried out to it. */
type Dim = { a: V2; b: V2; off: V2; t: string; text: string; auto?: boolean; on?: boolean };
type Lab = { p: V2; text: string; dx?: number; dy?: number; anchor?: "start" | "middle" | "end"; fitW?: number; col?: string };
/** A shape on the view: a spigot to press (t), or a line drawn in for what it shows (no t), open when it doesn't close. */
type Shp = { pts: V2[]; t: string; dash?: boolean; open?: boolean; col?: string };
export type Flat = {
  name: string;
  pts: V2[];
  segs: Seg[];
  dims: Dim[];
  labels: Lab[];
  flanges: { a: V2; dir: V2 }[];
  shapes?: Shp[];
  light?: [V2, V2][];
  /** auto: it follows another size till it's given its own, so blank it's faint, not asked for. */
  radius?: { c: V2; p: V2; t: string; text: string; auto?: boolean } | null;
  dashed?: ((s: number) => V2[]) | null;
  /** Room the view needs round it at a dimension spacing of 15, when more than the default. */
  margin?: [number, number, number, number] | null;
};
const rect = (x0: number, y0: number, x1: number, y1: number): V2[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const oval = (cx: number, cy: number, w: number, h: number): V2[] => stad(w, h).map(([a, b]) => [cx + a, cy + b]);

export function views(pc: Piece): Flat[] {
  const V: Flat[] = [];
  if (pc.kind === "elbow") {
    const { W, L, H, R, A, B } = pc.p;
    const E = L - A;
    const th = throat(pc);
    const { P, T } = elbowProfile(pc.p);
    const S = P.map((q) => [q[0], -q[1]] as V2);
    const segs = S.map((a, i) => ({ a, b: S[(i + 1) % S.length], t: pc.vanes && T[i] === "S" ? null : T[i] }));
    /* with a throat: each opening, the throat's two sides, and the overall outside them */
    const dims: Dim[] = th
      ? [
          { a: [0, 0], b: [E, 0], off: [0, 1], t: "E", text: txt(pc, "E") },
          { a: [L, -B], b: [L, -H], off: [1, 0], t: "F", text: txt(pc, "F") },
          { a: [0, 0], b: [L, 0], off: [0, 2.3], t: "L", text: txt(pc, "L") },
          { a: [L, 0], b: [L, -H], off: [2.6, 0], t: "H", text: txt(pc, "H") },
        ]
      : [
          { a: [0, 0], b: [L, 0], off: [0, 1], t: "L", text: txt(pc, "L") },
          { a: [L, 0], b: [L, -H], off: [1, 0], t: "H", text: txt(pc, "H") },
        ];
    if (B > 0) dims.push({ a: [E, 0], b: [E, -B], off: [1, 0], t: "B", text: txt(pc, "B") });
    if (A > 0) dims.push({ a: [E, 0], b: [L, 0], off: [0, 1], t: "A", text: txt(pc, "A") });
    if (L - R > 1 && R > 0.5) dims.push({ a: [R, -H], b: [L, -H], off: [0, -1], t: "S", text: txt(pc, "S") });
    const ang = Math.PI * 0.75;
    const ins = pc.ins.at === "none" ? 0 : pc.ins.mm;
    const fl: Flat["flanges"] = [];
    if (pc.ends.bottom === "TDF") fl.push({ a: [0, 0], dir: [-1, 0] }, { a: [E, 0], dir: [1, 0] });
    if (pc.ends.side === "TDF") fl.push({ a: [L, -B], dir: [0, 1] }, { a: [L, -H], dir: [0, -1] });
    const lab: Lab[] = [];
    if (pc.ends.bottom !== "Closed") lab.push({ p: [E, 0], dx: -8, dy: -9, anchor: "end", text: endShort(pc, "bottom") });
    if (pc.ends.side !== "Closed") lab.push({ p: [L, -(B + (H - B) * 0.55)], dx: -6, anchor: "end", text: endShort(pc, "side") });
    V.push({
      name: "Side", pts: th ? S.concat([[L, 0]]) : S, segs, dims, flanges: fl, labels: lab, shapes: vaneLines(pc),
      /* the corner the throat leaves, faint, so the overall reads to it */
      light: th ? [[[E, 0], [L, 0]], [[L, 0], [L, -B]]] : [],
      margin: th ? [34, 64, 58, 34] : null,
      radius: R > 1 ? { c: [R, -(H - R)], p: [R + R * Math.cos(ang), -(H - R + R * Math.sin(ang))], t: "R", text: txt(pc, "R") } : null,
      dashed: ins && pc.ins.at !== "out"
        ? (s) => {
            const t = Math.max(ins, 3 / s);
            const out: V2[] = [[L, -(H - t)], [R, -(H - t)]];
            const rr = Math.max(R - t, 0);
            for (let i = 0; i <= 14; i++) {
              const a = Math.PI / 2 + ((Math.PI / 2) * i) / 14;
              out.push([R + rr * Math.cos(a), -(H - R + rr * Math.sin(a))]);
            }
            out.push([t, 0]);
            return out;
          }
        : null,
    });
    const top: V2[] = [[0, 0], [L, 0], [L, W], [0, W]];
    V.push({
      name: "From above", pts: top,
      segs: [{ a: top[0], b: top[1], t: "L" }, { a: top[1], b: top[2], t: "W" }, { a: top[2], b: top[3], t: "L" }, { a: top[3], b: top[0], t: "W" }],
      light: ([[[R, 0], [R, W]], [[E, 0], [E, W]]] as [V2, V2][]).filter((l, i) => (i === 0 ? R > 0.5 : A > 0)),
      dims: [
        { a: [0, W], b: [L, W], off: [0, 1], t: "L", text: txt(pc, "L") },
        { a: [L, 0], b: [L, W], off: [1, 0], t: "W", text: txt(pc, "W") },
        ...(A > 0 ? [{ a: [0, 0] as V2, b: [E, 0] as V2, off: [0, -1] as V2, t: "E", text: txt(pc, "E") }] : []),
      ],
      labels: pc.ends.bottom === "Closed" ? [] : [{ p: [E / 2, W / 2], fitW: E, text: endShort(pc, "bottom") + " underneath" }],
      flanges: [],
    });
    return V;
  }
  if (pc.kind === "own") return ownViews(pc);
  if (pc.kind === "drawn") return drawnViews(pc);
  if (pc.kind === "form") return formViews(pc);
  if (isTr(pc)) return trViews(pc);
  const { W, D0, D1, H0, H1 } = pc.p;
  const fr: V2[] = [[0, 0], [W, 0], [W, -H1], [0, -H0]];
  const Hm = Math.min(H0, H1), Dm = (D0 + D1) / 2, Hc = (H0 + H1) / 2;
  const fsh: Shp[] = [], tsh: Shp[] = [], flab: Lab[] = [], tlab: Lab[] = [];
  const o = viewOpts(pc);
  pc.spig.forEach((sp, i) => {
    const t = "SP" + i, Lg = sp.len, sw = sp.w ?? sp.d, sh = sp.h ?? sp.d;
    const { x, y } = spPos(pc, sp);
    if (sp.face === "front" || sp.face === "back") {
      fsh.push({ pts: oval(x, -y, sw, sh), t, dash: sp.face === "back" });
      tsh.push({ pts: rect(x - sw / 2, sp.face === "back" ? -Lg : Dm, x + sw / 2, sp.face === "back" ? 0 : Dm + Lg), t });
      flab.push({ p: [x, -y], fitW: sw, text: sp.shape === "oval" ? `${sw} × ${sh}` : spSize(sp), col: textCol(t, o) });
    }
    if (sp.face === "top") {
      fsh.push({ pts: rect(x - sw / 2, -Hc - Lg, x + sw / 2, -Hc), t });
      tsh.push({ pts: oval(x, y, sw, sh), t });
    }
    if (sp.face === "left") {
      fsh.push({ pts: rect(-Lg, -y - sh / 2, 0, -y + sh / 2), t });
      tsh.push({ pts: rect(-Lg, x - sw / 2, 0, x + sw / 2), t });
    }
    if (sp.face === "right") {
      fsh.push({ pts: rect(W, -y - sh / 2, W + Lg, -y + sh / 2), t });
      tsh.push({ pts: rect(W, x - sw / 2, W + Lg, x + sw / 2), t });
    }
  });
  if (pc.ends.front && pc.ends.front !== "Closed" && !pc.spig.some((s) => s.face === "front" || s.face === "back"))
    flab.push({ p: [W / 2, -Hm / 2], fitW: W, text: "Open, " + endShort(pc, "front").toLowerCase() });
  if (pc.ends.back && pc.ends.back !== "Closed") tlab.push({ p: [W / 2, 0], dy: 9, fitW: W, text: "Back, " + endShort(pc, "back").toLowerCase() });
  for (const k of ["left", "right"] as const)
    if (pc.ends[k] && pc.ends[k] !== "Closed")
      tlab.push(k === "right" ? { p: [W, Dm / 2], dx: -8, anchor: "end", text: endShort(pc, k) + " end" } : { p: [0, Dm / 2], dx: 8, anchor: "start", text: endShort(pc, k) + " end" });
  V.push({
    name: "Front", pts: fr,
    segs: [{ a: fr[0], b: fr[1], t: "W" }, { a: fr[1], b: fr[2], t: "H1" }, { a: fr[2], b: fr[3], t: "W" }, { a: fr[3], b: fr[0], t: "H0" }],
    shapes: fsh,
    dims: [
      { a: [0, 0], b: [W, 0], off: [0, 1], t: "W", text: txt(pc, "W") },
      { a: [0, 0], b: [0, -H0], off: [-1, 0], t: "H0", text: txt(pc, "H0") },
      ...(linkedH(pc) ? [] : [{ a: [W, 0] as V2, b: [W, -H1] as V2, off: [1, 0] as V2, t: "H1", text: txt(pc, "H1") }]),
    ],
    labels: flab, flanges: [],
  });
  const tp: V2[] = [[0, 0], [W, 0], [W, D1], [0, D0]];
  const fl: Flat["flanges"] = [];
  for (const k of ["left", "right"] as const)
    if (pc.ends[k] === "TDF") {
      const x = k === "right" ? W : 0;
      fl.push({ a: [x, 0], dir: [0, -1] }, { a: [x, k === "right" ? D1 : D0], dir: [0, 1] });
    }
  V.push({
    name: "From above", pts: tp,
    segs: [{ a: tp[0], b: tp[1], t: "W" }, { a: tp[1], b: tp[2], t: "D1" }, { a: tp[2], b: tp[3], t: "W" }, { a: tp[3], b: tp[0], t: "D0" }],
    shapes: tsh,
    dims: [
      /* the width goes to the front edge when a back spigot stands where it would be */
      pc.spig.some((s) => s.face === "back")
        ? { a: [0, D0] as V2, b: [W, D1] as V2, off: [0, 1] as V2, t: "W", text: txt(pc, "W") }
        : { a: [0, 0] as V2, b: [W, 0] as V2, off: [0, -1] as V2, t: "W", text: txt(pc, "W") },
      { a: [0, 0], b: [0, D0], off: [-1, 0], t: "D0", text: txt(pc, "D0") },
      ...(linkedD(pc) ? [] : [{ a: [W, 0] as V2, b: [W, D1] as V2, off: [1, 0] as V2, t: "D1", text: txt(pc, "D1") }]),
    ],
    labels: tlab, flanges: fl,
  });
  return V;
}

/* A square bend's turning vanes, dashed as they're inside: blades along its corner from the throat to the heel, each a
   quarter turn from up to across; a double blade drawn twice. */
function vaneLines(pc: ElbowPiece): Shp[] {
  if (!pc.vanes || pc.vanes === "None") return [];
  const { L, H, A, B } = pc.p;
  const E = L - A, F = H - B;
  const r = Math.min(E, F) * 0.2;
  const out: Shp[] = [];
  const arc = (cx: number, cy: number, rr: number): V2[] =>
    Array.from({ length: 11 }, (_, i) => {
      const a = Math.PI - (Math.PI / 2) * (i / 10);
      return [cx + rr * Math.cos(a), -(cy + rr * Math.sin(a))] as V2;
    });
  for (let i = 0; i < 3; i++) {
    const t = (i + 1) / 4;
    /* a point on the line from the throat's corner to the heel's, the blade's middle on it */
    const px = E * (1 - t), py = B * (1 - t) + H * t;
    const cx = px + r / Math.SQRT2, cy = py - r / Math.SQRT2;
    out.push({ pts: arc(cx, cy, r), t: "", open: true, dash: true, col: GREYQ });
    if (pc.vanes === "Double blade") out.push({ pts: arc(cx, cy, r * 0.8), t: "", open: true, dash: true, col: GREYQ });
  }
  return out;
}

/* A standard shape, flat: its outline with its own sizes on it, a curve's radius from its centre, each open end's join
   just inside it; and from above, how deep it is across the whole of it. A round spigot is its end, then its side. */
function formViews(pc: FormPiece): Flat[] {
  const def = formOf(pc);
  const p = fp(pc);
  const E = formEdges(pc);
  const n = E.length;
  const S = E.map((e) => [e.p[0], -e.p[1]] as V2);
  const pts = E.map((e) => e.p);
  const segs: Seg[] = S.map((a, i) => ({ a, b: S[(i + 1) % n], t: E[i].smooth ? (def.radius ? "R" : null) : (E[i].t ?? null) }));
  const dims: Dim[] = def.dims(p).map((d) => ({ ...d, text: txt(pc, d.t) }));
  const rd = def.radius?.(p);
  const fl: Flat["flanges"] = [];
  const lab: Lab[] = [];
  E.forEach((e, i) => {
    if (!e.end || !isOpen(pc, e.end) || pc.shape === "round-spigot") return;
    const a = S[i], b = S[(i + 1) % n];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const u: V2 = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
    if (pc.ends[e.end] === "TDF") fl.push({ a, dir: [-u[0], -u[1]] }, { a: b, dir: u });
    const [ox, oy] = edgeOut(pts, i);
    lab.push({ p: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], dx: -ox * 16, dy: oy * 16, fitW: l * 1.6, text: endShort(pc, e.end) });
  });
  const xs = S.map((q) => q[0]), ys = S.map((q) => q[1]);
  const x0 = Math.min(...xs), X = Math.max(...xs) - x0;
  if (def.deg) lab.push({ p: [x0 + X / 2, (Math.min(...ys) + Math.max(...ys)) / 2], text: txt(pc, def.deg), col: INK });
  const spig = pc.shape === "round-spigot";
  /* a damper: its blade across the round, dashed */
  const shapes: Shp[] = spig && !pc.plain ? [{ pts: [[p.E * 0.15, -p.E * 0.15], [p.E * 0.85, -p.E * 0.85]], t: "", open: true, dash: true, col: GREYQ }] : [];
  const side: Flat = { name: spig ? "End" : "Side", pts: S.concat(rd ? [rd.c] : []), segs, dims, flanges: fl, labels: lab, shapes, radius: rd ? { ...rd, text: txt(pc, rd.t), auto: !pc.unset.includes(rd.t) } : null, margin: [46, 58, 46, 58] };
  const D = val(pc, def.depth);
  let top: V2[] = [[0, 0], [X, 0], [X, D], [0, D]];
  let topDims: Dim[] = [{ a: [X, 0], b: [X, D], off: [1, 0], t: def.depth, text: txt(pc, def.depth) }];
  if (def.round) {
    /* from above it runs in from how deep the square end is to the round */
    const z0 = (p.W - p.R) / 2;
    top = [[0, 0], [p.L, z0], [p.L + COLLAR, z0], [p.L + COLLAR, z0 + p.R], [p.L, z0 + p.R], [0, p.W]];
    topDims = [{ a: [0, 0], b: [0, p.W], off: [-1, 0], t: "W", text: txt(pc, "W") }];
  }
  const above: Flat = {
    name: spig ? "Side" : "From above", pts: top,
    segs: top.map((a, i) => ({ a, b: top[(i + 1) % top.length], t: null })),
    dims: topDims, labels: [], flanges: [],
  };
  return [side, above];
}

/* A piece drawn by hand, flat: its side as drawn. A side across or up is sized along its outside. An angled side is
   sized by how far across and how far up it goes, each against a faint line carried out from its ends, never by its
   own length; what's worked out from the rest is grey. From above, how deep it is across the whole of it. */
function ownViews(pc: OwnPiece): Flat[] {
  const p = pc.p;
  const n = p.pts.length;
  const K = kindsOf(p);
  const S = p.pts.map(([x, y]) => [x, -y] as V2);
  const segs: Seg[] = S.map((a, i) => ({ a, b: S[(i + 1) % n], t: K[i] === "h" || K[i] === "v" ? sideTag(i) : null }));
  const dims: Dim[] = [];
  const light: [V2, V2][] = [];
  const extra: V2[] = [];
  /* where the outline turns in, two sides' sizes would cross in the pocket: the shorter side's goes inside the shape
     (seen on a notched piece on the simulator, 1 December 2026) */
  const sgn = S.reduce((s, a, i) => { const b = S[(i + 1) % n]; return s + a[0] * b[1] - b[0] * a[1]; }, 0) >= 0 ? 1 : -1;
  const len = (i: number) => Math.hypot(S[(i + 1) % n][0] - S[i][0], S[(i + 1) % n][1] - S[i][1]);
  const inside = new Set<number>();
  for (let j = 0; j < n; j++) {
    const i = (j - 1 + n) % n;
    const a = S[i], v = S[j], b = S[(j + 1) % n];
    const turn = (v[0] - a[0]) * (b[1] - v[1]) - (v[1] - a[1]) * (b[0] - v[0]);
    if (turn * sgn >= -1e-6 || K[i] === "a" || K[j] === "a" || inside.has(i) || inside.has(j)) continue;
    inside.add(len(i) <= len(j) ? i : j);
  }
  S.forEach((a, i) => {
    const b = S[(i + 1) % n];
    const [ox, oy] = sideOut(p, i);
    const out: V2 = [ox, -oy];
    const t = sideTag(i);
    if (K[i] !== "a") {
      dims.push({ a, b, off: inside.has(i) ? [-out[0], -out[1]] : out, t, text: txt(pc, t), auto: K[i] !== "h" && K[i] !== "v" });
      return;
    }
    /* the corner outside the side, square to both its ends: across along one arm, up along the other */
    const mid: V2 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const c1: V2 = [a[0], b[1]], c2: V2 = [b[0], a[1]];
    const c = (c1[0] - mid[0]) * out[0] + (c1[1] - mid[1]) * out[1] > 0 ? c1 : c2;
    const sx = out[0] < 0 ? -1 : 1, sy = out[1] < 0 ? -1 : 1;
    const ex = c === c1 ? b : a, ey = c === c1 ? a : b;
    light.push([a, c], [c, b]);
    extra.push(c);
    /* each on its own arm of the corner, clear of the sizes of the sides beside it */
    dims.push({ a: c, b: ex, off: [0, sy], t: `e${i}x`, text: txt(pc, `e${i}x`), on: true });
    dims.push({ a: c, b: ey, off: [sx, 0], t: `e${i}y`, text: txt(pc, `e${i}y`), on: true });
  });
  const fl: Flat["flanges"] = [];
  const lab: Lab[] = [];
  S.forEach((a, i) => {
    const k = sideTag(i);
    if (!isOpen(pc, k)) return;
    const b = S[(i + 1) % n];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const u: V2 = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
    if (pc.ends[k] === "TDF") fl.push({ a, dir: [-u[0], -u[1]] }, { a: b, dir: u });
    const [ox, oy] = sideOut(p, i);
    /* its join, just inside it */
    lab.push({ p: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], dx: -ox * 14, dy: oy * 14, fitW: l, text: endShort(pc, k) });
  });
  /* a spigot on a side, seen from the side: where it sits along it, standing its length out */
  const shapes: Shp[] = [];
  pc.spig.forEach((sp, si) => {
    const i = Number(String(sp.face).slice(1));
    if (!(i >= 0 && i < n)) return;
    const a = S[i], b = S[(i + 1) % n];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const u: V2 = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
    const [ox, oy] = sideOut(p, i);
    const q = spPos(pc, sp);
    const at = (d: number, o: number): V2 => [a[0] + u[0] * d + ox * o, a[1] + u[1] * d - oy * o];
    shapes.push({ pts: [at(q.x - q.w / 2, 0), at(q.x - q.w / 2, sp.len), at(q.x + q.w / 2, sp.len), at(q.x + q.w / 2, 0)], t: "SP" + si });
  });
  const xs = p.pts.map((q) => q[0]);
  const X = Math.max(...xs) - Math.min(...xs);
  const c: V2 = [S.reduce((a, q) => a + q[0], 0) / n, S.reduce((a, q) => a + q[1], 0) / n];
  const face = (k: "front" | "back") => (isOpen(pc, k) ? `${k === "front" ? "Front" : "Back"} open, ${endShort(pc, k).toLowerCase()}` : null);
  const fb = [face("front"), face("back")].filter((x): x is string => !!x).join("; ");
  if (fb) lab.push({ p: c, fitW: X, text: fb });
  const top: V2[] = [[0, 0], [X, 0], [X, p.D], [0, p.D]];
  const allSet = !pc.unset.some((t) => t !== "D");
  return [
    { name: "Side", pts: S.concat(extra), segs, dims, light, shapes, flanges: fl, labels: lab, margin: [46, 58, 46, 58] },
    {
      name: "From above", pts: top,
      segs: [{ a: top[0], b: top[1], t: null }, { a: top[1], b: top[2], t: "D" }, { a: top[2], b: top[3], t: null }, { a: top[3], b: top[0], t: "D" }],
      dims: [
        { a: [0, p.D], b: [X, p.D], off: [0, 1], t: "X", text: allSet ? String(Math.round(X)) : "", auto: true },
        { a: [X, 0], b: [X, p.D], off: [1, 0], t: "D", text: txt(pc, "D") },
      ],
      labels: [], flanges: [],
    },
  ];
}

/* A transition, flat: its outline with the bends dashed, the left end's edges carried on to the right end, the run
   along one edge (each straight, the taper, the whole) and the right end's size and gaps up the other. */
function trViews(pc: BoxPiece): Flat[] {
  const p = pc.p;
  const { W, D0, D1, H0, H1 } = p;
  const C0 = p.C0 ?? 0, C1 = p.C1 ?? 0, Y = p.Y ?? 0, Z = p.Z ?? 0;
  const x0 = C0, x1 = W - C1;
  const long = (a: V2, b: V2) => Math.hypot(a[0] - b[0], a[1] - b[1]) > 0.5;
  const side = (name: string, A0: number, A1: number, G: number, ta: Tag, tb: Tag, gu: Tag, gd: Tag, up: boolean): Flat => {
    const s = up ? -1 : 1;
    const pts: V2[] = [[0, 0], [x0, 0], [x1, s * G], [W, s * G], [W, s * (G + A1)], [x1, s * (G + A1)], [x0, s * A0], [0, s * A0]];
    const segT: Tag[] = ["C0", "T", "C1", tb, "C1", "T", "C0", ta];
    const segs: Seg[] = pts.map((a, i) => ({ a, b: pts[(i + 1) % 8], t: segT[i] as string })).filter((g) => long(g.a, g.b));
    const light = ([[[x0, 0], [x0, s * A0]], [[x1, s * G], [x1, s * (G + A1)]], [[x0, 0], [W, 0]], [[x0, s * A0], [W, s * A0]]] as [V2, V2][]).filter((L) => long(L[0], L[1]));
    /* the run along the edge on the outside: the bottom in front, the back from above */
    const yb = up ? Math.max(0, s * G, s * (G + A1), s * A0) : Math.min(0, s * G);
    const o = up ? 1 : -1;
    const dims: Dim[] = [];
    const dm = (a: V2, b: V2, off: V2, t: Tag, text: string) => {
      if (long(a, b)) dims.push({ a, b, off, t, text });
    };
    if (C0 || C1) {
      dm([0, yb], [x0, yb], [0, o], "C0", txt(pc, "C0"));
      dm([x0, yb], [x1, yb], [0, o], "T", txt(pc, "T"));
      dm([x1, yb], [W, yb], [0, o], "C1", txt(pc, "C1"));
      dm([0, yb], [W, yb], [0, o * 2.3], "W", txt(pc, "W"));
    } else dm([0, yb], [W, yb], [0, o], "W", txt(pc, "W"));
    dm([0, 0], [0, s * A0], [-1, 0], ta, txt(pc, ta));
    dm([W, s * G], [W, s * (G + A1)], [1, 0], tb, txt(pc, tb));
    dm([W, 0], [W, s * G], [2.4, 0], gd, txt(pc, gd));
    dm([W, s * (G + A1)], [W, s * A0], [2.4, 0], gu, txt(pc, gu));
    const fl: Flat["flanges"] = [];
    for (const k of ["left", "right"] as const)
      if (pc.ends[k] === "TDF") {
        const x = k === "right" ? W : 0, a = k === "right" ? s * G : 0, b = k === "right" ? s * (G + A1) : s * A0;
        fl.push({ a: [x, a], dir: [0, -s] }, { a: [x, b], dir: [0, s] });
      }
    const shapes: Shp[] = [];
    pc.spig.forEach((sp, i) => {
      const q = spPos(pc, sp);
      const c = up ? q.y : q.x, w2 = (up ? q.h : q.w) / 2;
      if (sp.face === "left") shapes.push({ pts: rect(-sp.len, s * c - w2, 0, s * c + w2), t: "SP" + i });
      if (sp.face === "right") shapes.push({ pts: rect(W, s * (G + c) - w2, W + sp.len, s * (G + c) + w2), t: "SP" + i });
    });
    return { name, pts, segs, light, dims, flanges: fl, labels: [], shapes, margin: [up ? 40 : 62, 84, up ? 62 : 40, 40] };
  };
  return [side("Front", H0, H1, Y, "H0", "H1", "YU", "Y", true), side("From above", D0, D1, Z, "D0", "D1", "ZU", "Z", false)];
}

/** A piece drawn from its faces: each face drawn, flat, with the sizes its drawing showed (the ones set and the ones
    worked out from them; one still to set an orange line), how each open end joins beside it, a rounded corner's
    radius inside it, and its spigots. Seen as drawn: the front, from above (the back at the top), the right side. */
function drawnViews(pc: DrawnPiece): Flat[] {
  const m = fromSizes(pc.p);
  /* on its grid, so each part's middle can be found */
  fitAll(m);
  /* A size set only on the 3D is on a view too: the view that shows it, drawn as the box the others give (piece 18, 16
     December 2026: its 1160 long was on no view, only the front was drawn). */
  for (const a of pc.p.typedAx as Ax[]) {
    if ((["front", "top", "side"] as View[]).some((v) => m.f[v].closed && VAX[v].includes(a))) continue;
    const v = (["side", "front", "top"] as View[]).find((o) => !m.f[o].closed && VAX[o].includes(a));
    if (v) carry(m, KV[v][0]);
  }
  const out: Flat[] = [];
  for (const v of ["front", "top", "side"] as View[]) {
    const f = m.f[v];
    if (!f.closed) continue;
    const P = f.pts as V2[], n = P.length, G = geoOf(f), sg = area(f.pts) > 0 ? 1 : -1;
    const segs: Seg[] = [];
    P.forEach((a, i) => {
      const b = P[(i + 1) % n], g0 = G[i], g1 = G[(i + 1) % n];
      segs.push({ a: g0 ? (g0.p2 as V2) : a, b: g1 ? (g1.p1 as V2) : b, t: null });
      if (g0) g0.arc.forEach((q, k) => { if (k) segs.push({ a: g0.arc[k - 1] as V2, b: q as V2, t: null }); });
    });
    for (const [a, b] of f.lines) segs.push({ a: a as V2, b: b as V2, t: null });
    const dims: Dim[] = [];
    const placed: { off: V2; lo: number; hi: number }[] = [];
    /* sizes on the same side of the face that would overlap step out, one past the other */
    const put = (a: V2, b: V2, off: V2, t: string, text: string) => {
      const along = Math.abs(off[0]) > 0.5 ? 1 : 0, lo = Math.min(a[along], b[along]), hi = Math.max(a[along], b[along]);
      const lvl = 1 + placed.filter((x) => x.off[0] === off[0] && x.off[1] === off[1] && x.lo < hi - 0.5 && lo < x.hi - 0.5).length;
      placed.push({ off, lo, hi });
      dims.push({ a, b, off: [off[0] * (1 + (lvl - 1) * 1.6), off[1] * (1 + (lvl - 1) * 1.6)], t, text });
    };
    for (const { i, ax, known } of shownLegs(m, v)) {
      const a = P[i], b = P[(i + 1) % n], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const nx = (sg * (b[1] - a[1])) / l, ny = (-sg * (b[0] - a[0])) / l;
      const t = `d:${v}:${i}:${ax}`, mm = known ? String(legMm(f, i, ax)) : "";
      if (sideAx(f.pts, i) >= 0) {
        put(a, b, Math.abs(nx) > Math.abs(ny) ? [Math.sign(nx), 0] : [0, Math.sign(ny)], t, mm);
      } else if (ax === 1) {
        const sx = nx > 0 ? Math.max(a[0], b[0]) : Math.min(a[0], b[0]);
        put([sx, a[1]], [sx, b[1]], [nx > 0 ? 1 : -1, 0], t, mm && `${upWord(m, KV[v][0], i)} ${mm}`);
      } else {
        const sy = ny > 0 ? Math.max(a[1], b[1]) : Math.min(a[1], b[1]);
        put([a[0], sy], [b[0], sy], [0, ny > 0 ? 1 : -1], t, mm && `Across ${mm}`);
      }
    }
    const labels: Lab[] = [];
    P.forEach((a, i) => {
      const j = f.ends[i];
      if (!j || (SHUT(j) && j !== "End cap")) return;
      const b = P[(i + 1) % n], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const nx = (sg * (b[1] - a[1])) / l, ny = (-sg * (b[0] - a[0])) / l;
      /* inside the face beside its side, moved in on the page, not on the side's line (16 December 2026) */
      labels.push({ p: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], text: SIZED(j) ? `${j} ${f.esz[i] ?? TURN_MM}` : j, col: INK, dx: -nx * 8, dy: -ny * 12, anchor: nx > 0.5 ? "end" : nx < -0.5 ? "start" : "middle" });
    });
    G.forEach((g, i) => { if (g) labels.push({ p: [g.c[0] + (g.mid[0] - g.c[0]) * 0.45, g.c[1] + (g.mid[1] - g.c[1]) * 0.45], text: `R${f.round[i]}`, col: f.rtyped[i] ? INK : ORANGE_WORD }); });
    const shapes: Shp[] = [];
    for (const key of KV[v] as FK[]) {
      const K = m.fk[key];
      /* what's on the face away from you is drawn from this side: its parts' joins and its spigots, dashed; each join in
         the middle of its part, where flat() keeps it clear of the others */
      const back = key[0] === "n", mid = partMiddles(m, key);
      K.parts.forEach((pt, i) => { if (!SHUT(pt.join) || pt.join === "End cap") labels.push({ p: mid[i], text: back ? `${pt.join} at the back` : pt.join, col: INK }); });
      /* where the face is two faces, one behind the other, and they join differently, the line between them, dashed, so
         it's plain which one a join is on */
      if (new Set(K.parts.map((pt) => pt.join)).size > 1 || (K.parts.some((pt) => !SHUT(pt.join)) && K.parts.length === 1)) {
        const [gx, gy] = guides(m, key), B = bb(P);
        for (const x of gx) shapes.push({ pts: [[x, B.y0], [x, B.y1]], t: "", dash: true, open: true, col: GREYQ });
        for (const y of gy) shapes.push({ pts: [[B.x0, y], [B.x1, y]], t: "", dash: true, open: true, col: GREYQ });
      }
      for (const sp of K.spig) {
        shapes.push({ pts: oval(sp.p[0], sp.p[1], sp.d, sp.d), t: "", dash: back, col: INK });
        labels.push({ p: sp.p as V2, text: `Ø${sp.d}`, col: INK, fitW: sp.d });
      }
    }
    for (let i = 0; i < f.lines.length; i++) if (f.typed["l" + i]) {
      const [a, b] = f.lines[i];
      labels.push({ p: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], dy: -8, text: String(lenMm(f, a as V2, b as V2)), col: INK });
    }
    const sl = P.some((_, i) => sideAx(f.pts, i) < 0);
    out.push({ name: VIEW_NAME[v], pts: P, segs, dims, labels, flanges: [], shapes, margin: sl ? [40, 70, 40, 70] : null });
  }
  return out;
}

export function flat(spec: Flat, w: number, h: number, o: ViewOpts): Scene {
  /* room for the sizes round it grows with how far out they sit, so a bigger figure isn't cut off at the edge */
  const mk = Math.max(1, (o.dd ?? 15) / 15);
  const m0 = o.margin ?? [30 * mk, 34 * mk, 30 * mk, 34 * mk];
  const m = spec.margin ? (m0.map((x, i) => Math.max(x, (spec.margin![i] * (o.dd ?? 15)) / 15)) as [number, number, number, number]) : m0;
  const { s, f } = fit(spec.pts.concat((spec.shapes ?? []).flatMap((x) => x.pts)), w, h, m);
  const fs = o.fs ?? 11, d = o.dd ?? 15;
  const marks: Mark[] = [];
  const hits: Mark[] = [];
  for (const L of spec.light ?? []) marks.push({ k: "path", d: `M${P2(f(L[0]))}L${P2(f(L[1]))}`, stroke: FAINT, width: 1, dash: "3 3" });
  if (spec.dashed) {
    const pts = spec.dashed(s);
    if (pts.length) marks.push({ k: "path", d: "M" + pts.map((q) => P2(f(q))).join("L"), stroke: GREYQ, width: 1.1, dash: "4 3" });
  }
  for (const g of spec.segs) {
    const a = f(g.a), b = f(g.b);
    const on = !!g.t && g.t === o.sel;
    marks.push({ k: "path", d: `M${P2(a)}L${P2(b)}`, stroke: strokeFor(g.t, o), width: on ? 2.8 : 1.6, round: true });
    if (o.hit && g.t) hits.push({ k: "hit", d: `M${P2(a)}L${P2(b)}`, tag: g.t, width: 20 });
  }
  for (const x of spec.shapes ?? []) {
    const pts = x.pts.map(f);
    marks.push({ k: "path", d: poly(pts, !x.open), stroke: x.col ?? strokeFor(x.t, o), width: x.t && x.t === o.sel ? 2.6 : x.col ? 1.1 : 1.4, dash: x.dash ? "4 3" : undefined });
    if (o.hit && x.t) hits.push({ k: "hit", d: poly(pts), tag: x.t, width: 14, area: true });
  }
  for (const fl of spec.flanges) {
    const a = f(fl.a);
    marks.push({ k: "path", d: `M${P2(a)}L${P2([a[0] + fl.dir[0] * 7, a[1] + fl.dir[1] * 7])}`, stroke: INK, width: 3.2 });
  }
  /* Each number's box on the page, so a size or a word that would print over another steps clear of it: "Rise 30" over
     the 80 beside it, "End cap" and "Slide at the back" on top of each other (16 December 2026). */
  const taken: [number, number, number, number][] = [];
  const hits2 = (x: number, y: number, hw: number, hh: number) => taken.some(([X, Y, W, H]) => Math.abs(X - x) < W + hw && Math.abs(Y - y) < H + hh);
  const textW = (t: string, size: number) => t.length * size * 0.58;
  for (const dm of spec.dims) {
    const a = f(dm.a), b = f(dm.b), off = dm.off;
    const vert = Math.abs(off[0]) > 0.5;
    const at = (k: number) => {
      const A: V2 = dm.on ? a : [a[0] + off[0] * d * k, a[1] + off[1] * d * k];
      const B: V2 = dm.on ? b : [b[0] + off[0] * d * k, b[1] + off[1] * d * k];
      const M: V2 = [(A[0] + B[0]) / 2 + off[0] * (fs * 0.75), (A[1] + B[1]) / 2 + off[1] * (fs * 0.75)];
      return { A, B, M };
    };
    const hw = vert ? fs * 0.6 : textW(dm.text, fs) / 2 + 2, hh = vert ? textW(dm.text, fs) / 2 + 2 : fs * 0.6;
    let k = 1, g = at(1);
    if (dm.text && !dm.on) for (let n = 0; n < 3 && hits2(g.M[0], g.M[1], hw, hh); n++) g = at((k += 1.6));
    const { A, B, M } = g;
    if (dm.text) taken.push([M[0], M[1], hw, hh]);
    /* a size not given yet: its line orange and no number, till it's pressed (Isaac, 1 December 2026: "just have
       orange line") */
    const blank = !dm.text;
    /* what's worked out from the rest: grey, a faint line till the rest are given */
    const c = dm.auto ? GREYQ : blank && !isSel(dm.t, o) ? ORANGE : textCol(dm.t, o);
    const ux = B[0] - A[0], uy = B[1] - A[1], ul = Math.hypot(ux, uy) || 1;
    const u: V2 = [ux / ul, uy / ul];
    const tk: V2 = [(u[0] + off[0]) * 3.2, (u[1] + off[1]) * 3.2];
    if (!dm.on) marks.push({ k: "path", d: `M${P2([a[0] + off[0] * 3, a[1] + off[1] * 3])}L${P2([A[0] + off[0] * 4, A[1] + off[1] * 4])}M${P2([b[0] + off[0] * 3, b[1] + off[1] * 3])}L${P2([B[0] + off[0] * 4, B[1] + off[1] * 4])}`, stroke: FAINT, width: 1 });
    marks.push({ k: "path", d: `M${P2(A)}L${P2(B)}M${P2([A[0] - tk[0], A[1] - tk[1]])}L${P2([A[0] + tk[0], A[1] + tk[1]])}M${P2([B[0] - tk[0], B[1] - tk[1]])}L${P2([B[0] + tk[0], B[1] + tk[1]])}`, stroke: dm.auto ? FAINT : c === INK ? "rgba(5,5,5,.55)" : c, width: !dm.auto && (blank || isSel(dm.t, o)) ? 2 : 1, round: blank });
    if (!blank) marks.push({ k: "text", x: M[0], y: M[1], text: dm.text, size: fs, weight: isSel(dm.t, o) ? 800 : 700, fill: c, anchor: "middle", rotate: vert ? -90 : undefined, halo: true });
    if (o.hit && !dm.auto) hits.push({ k: "hit", d: `M${P2(A)}L${P2(B)}`, tag: dm.t, width: 22 });
  }
  if (spec.radius) {
    const r = spec.radius;
    const c = f(r.c), p = f(r.p);
    const blank = !r.text;
    const col = blank && r.auto && !isSel(r.t, o) ? FAINT : blank && !isSel(r.t, o) ? ORANGE : textCol(r.t, o);
    const M: V2 = [c[0] + (p[0] - c[0]) * 0.5, c[1] + (p[1] - c[1]) * 0.5];
    marks.push({ k: "path", d: `M${P2(c)}L${P2(p)}`, stroke: col === INK ? "rgba(5,5,5,.55)" : col, width: blank && !r.auto ? 2 : 1, round: blank });
    marks.push({ k: "dot", x: c[0], y: c[1], r: 1.6, fill: GREYQ });
    if (!blank) marks.push({ k: "text", x: M[0] + 4, y: M[1] + fs * 0.2, text: r.text, size: fs, weight: 700, fill: col, anchor: "start", halo: true });
    if (o.hit) hits.push({ k: "hit", d: `M${P2(c)}L${P2(p)}`, tag: r.t, width: 20 });
  }
  for (const l of spec.labels) {
    if (l.fitW && l.fitW * s < l.text.length * (fs - 1) * 0.6 + 8) continue;
    const p = f(l.p), hw = textW(l.text, fs - 1) / 2 + 2, hh = fs * 0.55, an = l.anchor ?? "middle";
    const x = p[0] + (l.dx ?? 0), cx = an === "start" ? x + hw : an === "end" ? x - hw : x;
    let y = p[1] + (l.dy ?? 0);
    /* a word over another goes under it, or over it, a line at a time */
    for (const dy of [0, 1, -1, 2, -2, 3]) if (!hits2(cx, y + dy * (fs + 2), hw, hh)) { y += dy * (fs + 2); break; }
    taken.push([cx, y, hw, hh]);
    marks.push({ k: "text", x, y, text: l.text, size: fs - 1, weight: 600, fill: l.col ?? GREYQ, anchor: an });
  }
  return { w, h, marks: marks.concat(hits), label: spec.name };
}

/* ---------- as an SVG string, for the web and the PDF ---------- */
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
/** Text is centred on its y: the phone has no dominant-baseline, so both place the baseline at y + 0.35 × size. */
export function svgString(sc: Scene, font = "Plus Jakarta Sans, sans-serif"): string {
  let out = "";
  for (const m of sc.marks) {
    if (m.k === "path")
      out += `<path d="${m.d}" stroke="${m.stroke}" stroke-width="${m.width}" fill="${m.fill ?? "none"}"${m.dash ? ` stroke-dasharray="${m.dash}"` : ""}${m.round ? ' stroke-linecap="round"' : ""} stroke-linejoin="round"/>`;
    else if (m.k === "img") out += `<image x="${m.x.toFixed(1)}" y="${m.y.toFixed(1)}" width="${m.w.toFixed(1)}" height="${m.h.toFixed(1)}" href="${esc(m.href)}"/>`;
    else if (m.k === "dot") out += `<circle cx="${m.x.toFixed(1)}" cy="${m.y.toFixed(1)}" r="${m.r}" fill="${m.fill}"/>`;
    else if (m.k === "text") {
      const y = m.y + m.size * 0.35;
      const tr = m.rotate ? ` transform="rotate(${m.rotate} ${m.x.toFixed(1)} ${m.y.toFixed(1)})"` : "";
      const base = `x="${m.x.toFixed(1)}" y="${y.toFixed(1)}" text-anchor="${m.anchor}" font-family="${font}" font-size="${m.size}" font-weight="${m.weight}"${tr}`;
      if (m.halo) out += `<text ${base} fill="#fff" stroke="#fff" stroke-width="3">${esc(m.text)}</text>`;
      out += `<text ${base} fill="${m.fill}">${esc(m.text)}</text>`;
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${sc.w} ${sc.h}" width="${sc.w}" height="${sc.h}" role="img" aria-label="${esc(sc.label)}">${out}</svg>`;
}
