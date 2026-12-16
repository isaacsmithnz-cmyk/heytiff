/* A PIECE DRAWN FROM ITS FACES (Isaac, 10 December 2026: "Yes, build it" to the Draw your own mock v17,
   https://claude.ai/artifact/WTi8TVDUj2CPaEsrEUs9an). You draw it the way you'd look at it: its front, its top and its
   side, each on a grid, and the piece is what all three agree on, the front pushed through front to back, the top
   pushed through top to bottom, the side pushed through side to side, and only what's inside all three kept. A face
   you haven't drawn is the whole box the others give it.

   Shape first, sizes after: corners are tapped with no numbers; once a face closes, every size it still needs shows
   as an orange ?, and a size worked out from the ones set (the drop between a 500 and a 400 end, the step of an L)
   shows in black. A slope is given by its drop or rise and how far across, never its slanted length.

   The drawing page (app/phone/draw-own) works on a Model in grid points, each face with its own mm a point (k). What's
   kept on the piece is the same in mm, each face's corners from its top left, so it opens again as it was. Framework
   free: copied into the phone app, which shows the faces flat on the sheet; the 3D on the sheet is the picture the
   page took when it was saved. */

export type V2 = [number, number];
export type View = "front" | "top" | "side";
export type FK = "px" | "nx" | "py" | "ny" | "pz" | "nz";
export type Ax = "x" | "y" | "z";

/** The grid a face is drawn on, in points, and the size of a square. */
export const GW = 343;
export const GH = 540;
export const STEP = 34;

/** How a face, a part of one or an end joins. Closed and End cap are shut; the rest are open. */
export const JOINS = ["Closed", "End cap", "Raw", "TDF", "Slide", "Turnout", "Turn-in", "Swage"] as const;
export type DJoin = (typeof JOINS)[number];
/** The insulation to pick from (Isaac, 10 December 2026: "This list is fine"). */
export const INS_LIST = ["Nude", "Rubber 6 mm", "Rubber 10 mm", "Rubber 13 mm", "Rubber 19 mm", "Rubber 25 mm", "Duct wrap R1.0", "Duct wrap R1.5"] as const;
export const SHUT = (j: string | undefined) => !j || j === "Closed" || j === "End cap";
export const SIZED = (j: string | undefined) => j === "Turnout" || j === "Turn-in";
/** A turnout's or turn-in's size when nobody has said. */
export const TURN_MM = 20;

/** The six faces by the way they face: px the right side, nz the back. Each is drawn on one of the three views, the
    ones facing away seen from behind (flip). */
export const FACE: Record<FK, { n: string; v: View; flip?: boolean }> = {
  px: { n: "Right side", v: "side" },
  nx: { n: "Left side", v: "side", flip: true },
  py: { n: "Top", v: "top" },
  ny: { n: "Underneath", v: "top", flip: true },
  pz: { n: "Front", v: "front" },
  nz: { n: "Back", v: "front", flip: true },
};
export const FKS: FK[] = ["px", "nx", "py", "ny", "pz", "nz"];
/** The 3D's face numbers, 1 to 6, as it marks each point it draws. */
export const K6: (FK | null)[] = [null, "px", "nx", "py", "ny", "pz", "nz"];
/** What each view's across and up are on the piece. */
export const VAX: Record<View, [Ax, Ax]> = { front: ["x", "y"], top: ["x", "z"], side: ["z", "y"] };
export const KV: Record<View, [FK, FK]> = { front: ["pz", "nz"], top: ["py", "ny"], side: ["px", "nx"] };
export const DIM: Record<Ax, string> = { x: "Wide", y: "High", z: "Deep" };
export const VIEW_NAME: Record<View, string> = { front: "Front", top: "From above", side: "Right side" };

export type BB = { x0: number; x1: number; y0: number; y1: number };
/** A face as drawn: its corners round the outside, how each side's end joins, lines drawn across it, the sizes set
    (s{side}_{0 across | 1 up}, l{line}), each rounded corner's radius, each turnout's size. */
export type VS = {
  pts: V2[];
  closed: boolean;
  ends: Record<number, DJoin>;
  lines: [V2, V2][];
  typed: Record<string, true>;
  k: number;
  round: Record<number, number>;
  rtyped: Record<number, true>;
  esz: Record<number, number>;
  etyped: Record<number, true>;
  /** Cleared, the box the other faces give it, to draw in. */
  ghost?: BB | null;
};
/** What's on one of the six faces: its parts, each with a point inside and how it joins, and its spigots. */
export type KS = { parts: { p: V2; join: DJoin }[]; spig: { p: V2; d: number }[] };
export type Model = { f: Record<View, VS>; fk: Record<FK, KS>; dim: Record<Ax, number | null>; typedAx: Partial<Record<Ax, true>> };

export const nf = (): VS => ({ pts: [], closed: false, ends: {}, lines: [], typed: {}, k: 2, round: {}, rtyped: {}, esz: {}, etyped: {} });
export const nk = (): KS => ({ parts: [], spig: [] });
export const freshModel = (): Model => ({
  f: { top: nf(), front: nf(), side: nf() },
  fk: { px: nk(), nx: nk(), py: nk(), ny: nk(), pz: nk(), nz: nk() },
  dim: { x: null, y: null, z: null },
  typedAx: {},
});

/* ---------- plane geometry ---------- */
export const bb = (P: V2[]): BB => ({
  x0: Math.min(...P.map((p) => p[0])),
  x1: Math.max(...P.map((p) => p[0])),
  y0: Math.min(...P.map((p) => p[1])),
  y1: Math.max(...P.map((p) => p[1])),
});
export function pip(x: number, y: number, P: V2[]): boolean {
  let c = false;
  for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
    const a = P[i], b = P[j];
    if (a[1] > y !== b[1] > y && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) c = !c;
  }
  return c;
}
export function dseg(p: V2, a: V2, b: V2): { d: number; q: V2 } {
  const vx = b[0] - a[0], vy = b[1] - a[1];
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * vx + (p[1] - a[1]) * vy) / (vx * vx + vy * vy || 1)));
  const q: V2 = [a[0] + vx * t, a[1] + vy * t];
  return { d: Math.hypot(p[0] - q[0], p[1] - q[1]), q };
}
export const area = (P: V2[]) => P.reduce((s, p, i) => { const q = P[(i + 1) % P.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) / 2;
export function crosses(P: V2[]): boolean {
  const n = P.length;
  const sd = (a: V2, b: V2, c: V2) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  for (let i = 0; i < n; i++)
    for (let j = i + 1; j < n; j++) {
      if ((j + 1) % n === i || (i + 1) % n === j) continue;
      const a = P[i], b = P[(i + 1) % n], c = P[j], d = P[(j + 1) % n];
      if (sd(a, b, c) * sd(a, b, d) < 0 && sd(c, d, a) * sd(c, d, b) < 0) return true;
    }
  return false;
}

/* ---------- rounded corners ---------- */
export type Corner = { p1: V2; p2: V2; arc: V2[]; c: V2; r: number; mid: V2 };
/** A rounded corner: where the arc meets its two sides, and the arc itself, r in the face's own units. */
export function cornerGeo(P: V2[], i: number, r0: number): Corner | null {
  const n = P.length, v = P[i], a = P[(i + n - 1) % n], b = P[(i + 1) % n];
  const l1 = Math.hypot(a[0] - v[0], a[1] - v[1]), l2 = Math.hypot(b[0] - v[0], b[1] - v[1]);
  if (!r0 || !l1 || !l2) return null;
  const u1: V2 = [(a[0] - v[0]) / l1, (a[1] - v[1]) / l1], u2: V2 = [(b[0] - v[0]) / l2, (b[1] - v[1]) / l2];
  const ph = Math.acos(Math.max(-1, Math.min(1, u1[0] * u2[0] + u1[1] * u2[1]))) / 2;
  if (ph < 0.05 || ph > 1.52) return null;
  let t = r0 / Math.tan(ph);
  const tm = Math.min(l1, l2) * 0.98;
  if (t > tm) t = tm;
  const r = t * Math.tan(ph), bs: V2 = [u1[0] + u2[0], u1[1] + u2[1]], bl = Math.hypot(...bs);
  const c: V2 = [v[0] + ((bs[0] / bl) * r) / Math.sin(ph), v[1] + ((bs[1] / bl) * r) / Math.sin(ph)];
  const p1: V2 = [v[0] + u1[0] * t, v[1] + u1[1] * t], p2: V2 = [v[0] + u2[0] * t, v[1] + u2[1] * t];
  const a1 = Math.atan2(p1[1] - c[1], p1[0] - c[0]), a2 = Math.atan2(p2[1] - c[1], p2[0] - c[0]);
  let d = a2 - a1;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  const arc: V2[] = [];
  for (let k = 0; k <= 10; k++) { const an = a1 + (d * k) / 10; arc.push([c[0] + r * Math.cos(an), c[1] + r * Math.sin(an)]); }
  return { p1, p2, arc, c, r, mid: arc[5] };
}
export const geoOf = (f: VS) => f.pts.map((_, i) => (f.round[i] ? cornerGeo(f.pts, i, f.round[i] / f.k) : null));
/** The face's outline with its rounded corners as arcs. */
export function outline(f: VS): V2[] {
  if (!Object.keys(f.round).length) return f.pts;
  const G = geoOf(f), o: V2[] = [];
  f.pts.forEach((p, i) => { const g = G[i]; if (g) o.push(...g.arc); else o.push(p); });
  return o;
}

/* ---------- a face's parts, worked out on its grid ---------- */
/** The face's outline and lines as walls, a point each: a part is what a flood from its point reaches. */
export function walls(f: VS): Uint8Array {
  const w = new Uint8Array(GW * GH);
  const seg = (a: V2, b: V2) => {
    const x0 = Math.max(0, Math.floor(Math.min(a[0], b[0]) - 2)), x1 = Math.min(GW - 1, Math.ceil(Math.max(a[0], b[0]) + 2));
    const y0 = Math.max(0, Math.floor(Math.min(a[1], b[1]) - 2)), y1 = Math.min(GH - 1, Math.ceil(Math.max(a[1], b[1]) + 2));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (dseg([x + 0.5, y + 0.5], a, b).d <= 1.3) w[y * GW + x] = 1;
  };
  const O = outline(f);
  O.forEach((p, i) => seg(p, O[(i + 1) % O.length]));
  for (const [a, b] of f.lines) seg(a, b);
  return w;
}
export function flood(w: Uint8Array, seed: V2, m: Uint8Array): Uint8Array {
  const s: number[] = [Math.round(seed[0]), Math.round(seed[1])];
  while (s.length) {
    const y = s.pop()!, x = s.pop()!;
    if (x < 0 || y < 0 || x >= GW || y >= GH) continue;
    const i = y * GW + x;
    if (w[i] || m[i]) continue;
    m[i] = 1;
    s.push(x + 1, y, x - 1, y, x, y + 1, x, y - 1);
  }
  return m;
}
/** A face's walls with the lines the other faces carry onto it as well: where the piece steps, what faces one way is
    two faces, one behind the other, and each is a part of its own (piece 24, 16 December 2026: an L seen from the
    side, its two back ends both made Raw when only the lower one was). */
export function wallsFor(m: Model, key: FK): Uint8Array {
  const v = FACE[key].v, f = m.f[v], w = walls(f);
  if (!f.closed) return w;
  const B = bb(f.pts), G = guides(m, key);
  const mark = (x: number, y: number) => { const X = Math.round(x), Y = Math.round(y); if (X >= 0 && Y >= 0 && X < GW && Y < GH) w[Y * GW + X] = 1; };
  for (const c of G[0]) for (let y = Math.floor(B.y0) - 1; y <= Math.ceil(B.y1) + 1; y++) { mark(c, y); mark(c + 0.6, y); }
  for (const c of G[1]) for (let x = Math.floor(B.x0) - 1; x <= Math.ceil(B.x1) + 1; x++) { mark(x, c); mark(x, c + 0.6); }
  return w;
}
/** Each part a face falls into, by its walls and the lines carried onto it: a point well inside each, and its size. */
export function regions(m: Model, key: FK): { p: V2; n: number }[] {
  const f = m.f[FACE[key].v];
  if (!f.closed) return [];
  const w = wallsFor(m, key), seen = new Uint8Array(GW * GH), B = bb(f.pts), out: { p: V2; n: number }[] = [];
  for (let y = Math.max(0, Math.ceil(B.y0)); y <= Math.min(GH - 1, Math.floor(B.y1)); y++)
    for (let x = Math.max(0, Math.ceil(B.x0)); x <= Math.min(GW - 1, Math.floor(B.x1)); x++) {
      const i = y * GW + x;
      if (w[i] || seen[i] || !pip(x, y, f.pts)) continue;
      const mk = flood(w, [x, y], new Uint8Array(GW * GH));
      let n = 0, sx = 0, sy = 0;
      for (let q = 0; q < GW * GH; q++) if (mk[q]) { seen[q] = 1; n++; sx += q % GW; sy += (q / GW) | 0; }
      if (n < 30) continue;
      out.push({ p: centreIn(mk, [sx / n, sy / n]), n });
    }
  return out;
}
/** The point of a part nearest its middle, so a word put there sits inside it (an L's middle is outside it). */
function centreIn(mk: Uint8Array, c: V2): V2 {
  const X = Math.round(c[0]), Y = Math.round(c[1]);
  if (X >= 0 && Y >= 0 && X < GW && Y < GH && mk[Y * GW + X]) return [X, Y];
  let best: V2 = [X, Y], bd = 1e18;
  for (let q = 0; q < GW * GH; q++) if (mk[q]) { const x = q % GW, y = (q / GW) | 0, d = (x - c[0]) ** 2 + (y - c[1]) ** 2; if (d < bd) { bd = d; best = [x, y]; } }
  return best;
}
/** Where each of a face's parts says how it joins: the middle of the part, not the point it was tapped or seeded. */
export function partMiddles(m: Model, key: FK): V2[] {
  const w = wallsFor(m, key);
  return m.fk[key].parts.map((pt) => {
    const mk = flood(w, pt.p, new Uint8Array(GW * GH));
    let n = 0, sx = 0, sy = 0;
    for (let q = 0; q < GW * GH; q++) if (mk[q]) { n++; sx += q % GW; sy += (q / GW) | 0; }
    return n ? centreIn(mk, [sx / n, sy / n]) : pt.p;
  });
}
export function partAt(m: Model, key: FK, x: number, y: number): number {
  const w = wallsFor(m, key);
  const at = Math.round(y) * GW + Math.round(x);
  return m.fk[key].parts.findIndex((p) => flood(w, p.p, new Uint8Array(GW * GH))[at]);
}
export type Masks = Partial<Record<FK, Uint8Array | null>>;
/** Where each face is open, on its view's grid. */
export function masksOf(m: Model): Masks {
  const out: Masks = {};
  for (const key of FKS) {
    const f = m.f[FACE[key].v], op = m.fk[key].parts.filter((p) => !SHUT(p.join));
    if (!f.closed || !op.length) { out[key] = null; continue; }
    const w = wallsFor(m, key), mk = new Uint8Array(GW * GH);
    for (const p of op) flood(w, p.p, mk);
    out[key] = mk;
  }
  return out;
}
export const faceJoin = (m: Model, key: FK): DJoin => (m.fk[key].parts.length ? m.fk[key].parts[0].join : "Closed");
/** How a face joins, said: its open joins, or its first part's; "Raw" on one end of an L's back is still said. */
export function faceJoins(m: Model, key: FK): string {
  const js = [...new Set(m.fk[key].parts.map((p) => p.join).filter((j) => !SHUT(j) || j === "End cap"))];
  return js.join(", ");
}

/* ---------- sizes ---------- */
/** Every point a view's drawing holds, so a size can move them together. */
function ptsOf(m: Model, v: View): V2[] {
  const f = m.f[v];
  let a: V2[] = [...f.pts, ...f.lines.flat()];
  for (const k of KV[v]) a = a.concat(m.fk[k].parts.map((p) => p.p), m.fk[k].spig.map((s) => s.p));
  return a;
}
const extMm = (m: Model, v: View, i: number) => { const f = m.f[v], b = bb(f.pts); return (i ? b.y1 - b.y0 : b.x1 - b.x0) * f.k; };
function scaleAxis(m: Model, v: View, i: number, fac: number) {
  if (!isFinite(fac) || Math.abs(fac - 1) < 1e-6) return;
  const b = bb(m.f[v].pts), o = i ? b.y0 : b.x0;
  for (const q of ptsOf(m, v)) q[i] = o + (q[i] - o) * fac;
}
/** A slope on the face: room kept beside it for its drop and its across. */
export const sideAx = (P: V2[], i: number) => { const a = P[i], b = P[(i + 1) % P.length]; return Math.abs(b[1] - a[1]) < 0.5 ? 0 : Math.abs(b[0] - a[0]) < 0.5 ? 1 : -1; };
/** The drawing keeps room round it for its measurements, and fills the grid. */
export function refit(m: Model, v: View) {
  const f = m.f[v];
  if (!f.closed) return;
  const b = bb(f.pts), w = b.x1 - b.x0, h = b.y1 - b.y0, sl = f.pts.some((_, i, P) => sideAx(P, i) < 0);
  const fit = Math.min((GW - (sl ? 200 : 130)) / (w || 1), (GH - 170) / (h || 1));
  if (Math.abs(fit - 1) < 0.01 && Math.abs((b.x0 + b.x1) / 2 - GW / 2) < 1 && Math.abs((b.y0 + b.y1) / 2 - GH / 2) < 1) return;
  const cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2;
  for (const q of ptsOf(m, v)) { q[0] = GW / 2 + (q[0] - cx) * fit; q[1] = GH / 2 + (q[1] - cy) * fit; }
  f.k /= fit;
}
/** The faces agree: a size given on one face is the same size on the others. */
function agree(m: Model, v: View) {
  for (let i = 0; i < 2; i++) {
    const a = VAX[v][i], mm = extMm(m, v, i);
    for (const o of Object.keys(m.f) as View[]) {
      if (o === v || !m.f[o].closed) continue;
      const j = VAX[o].indexOf(a);
      if (j < 0) continue;
      scaleAxis(m, o, j, mm / extMm(m, o, j));
      refit(m, o);
    }
  }
}
/** A face just closed takes the sizes the others already give it. */
export function closedNow(m: Model, v: View) {
  for (let i = 0; i < 2; i++) {
    const a = VAX[v][i];
    let mm: number | null = null;
    for (const o of Object.keys(m.f) as View[]) {
      if (o === v || !m.f[o].closed) continue;
      const j = VAX[o].indexOf(a);
      if (j >= 0) mm = extMm(m, o, j);
    }
    if (mm === null) mm = m.dim[a];
    if (mm) scaleAxis(m, v, i, mm / extMm(m, v, i));
  }
  refit(m, v);
}
export const leg = (f: VS, i: number, ax: number) => f.pts[(i + 1) % f.pts.length][ax] - f.pts[i][ax];
export const legMm = (f: VS, i: number, ax: number) => Math.round(Math.abs(leg(f, i, ax)) * f.k);
const legsOn = (f: VS, ax: number) => f.pts.map((_, i) => i).filter((i) => Math.abs(leg(f, i, ax)) >= 0.5);
/** A size of the whole piece is known: typed, or given by a face whose sizes that way are all set but one. */
export function axSet(m: Model, a: Ax): boolean {
  if (m.typedAx[a]) return true;
  for (const v of Object.keys(m.f) as View[]) {
    const f = m.f[v], j = VAX[v].indexOf(a);
    if (!f.closed || j < 0) continue;
    const L = legsOn(f, j), ty = L.filter((i) => f.typed["s" + i + "_" + j]).length;
    if (ty && L.length - ty <= 1) return true;
  }
  return false;
}
/** This side's way across (0) or up (1) is known: set, or the last one left that way, or the whole size another
    face gives. */
export function knownLeg(m: Model, v: View, i: number, ax: number): boolean {
  const f = m.f[v];
  if (f.typed["s" + i + "_" + ax]) return true;
  const L = legsOn(f, ax), ty = L.filter((k) => f.typed["s" + k + "_" + ax]).length;
  if (ty && L.length - ty <= 1) return true;
  const b = bb(f.pts);
  return Math.abs(Math.abs(leg(f, i, ax)) - (ax ? b.y1 - b.y0 : b.x1 - b.x0)) < 0.5 && axSet(m, VAX[v][ax]);
}
/** Each size a face still needs: a straight side's length, a slope's drop or rise, a slope's across only if nothing
    else gives it. */
export function asksOf(m: Model, v: View): { i: number; ax: number }[] {
  const f = m.f[v];
  if (!f.closed) return [];
  const out: { i: number; ax: number }[] = [];
  const n = f.pts.length;
  for (let i = 0; i < n; i++) {
    const ax = sideAx(f.pts, i);
    if (ax >= 0) { if (!knownLeg(m, v, i, ax)) out.push({ i, ax }); }
    else if (!knownLeg(m, v, i, 1)) out.push({ i, ax: 1 });
  }
  for (let i = 0; i < n; i++) if (sideAx(f.pts, i) < 0 && !knownLeg(m, v, i, 0)) out.push({ i, ax: 0 });
  return out;
}
export const firstFace = (m: Model, v: View) => (Object.keys(m.f) as View[]).every((o) => o === v || !m.f[o].closed);
/** Everything still to set on the piece: its sizes (each way across a face, one fewer than the sides not known that
    way, as the last is what the rest leave: a box's depth is one size, though both its sides ask it), a size no face
    drawn gives and none set on the 3D (a top alone gives no height), a rounded corner's radius, a turnout's size. */
export function todoOf(m: Model): number {
  let n = 0;
  const on = (Object.keys(m.f) as View[]).filter((v) => m.f[v].closed);
  if (on.length) for (const a of ["x", "y", "z"] as Ax[]) if (!m.typedAx[a] && !on.some((v) => VAX[v].includes(a))) n++;
  for (const v of Object.keys(m.f) as View[]) {
    const f = m.f[v];
    if (!f.closed) continue;
    for (const ax of [0, 1]) n += Math.max(0, legsOn(f, ax).filter((i) => !knownLeg(m, v, i, ax)).length - 1);
    n += Object.keys(f.round).filter((i) => !f.rtyped[+i]).length;
    n += Object.keys(f.ends).filter((i) => SIZED(f.ends[+i]) && !f.etyped[+i]).length;
  }
  return n;
}
/** A slope's up and down is a drop if it falls left to right as you look at it, a rise if it climbs; on the top it's
    an offset. */
export function upWord(m: Model, key: FK, i: number): string {
  const f = m.f[FACE[key].v], a = f.pts[i], b = f.pts[(i + 1) % f.pts.length], fl = FACE[key].flip;
  const l = (fl ? -1 : 1) * (b[0] - a[0]) > 0 ? a : b, r = l === a ? b : a;
  return FACE[key].v === "top" ? "Offset" : r[1] > l[1] ? "Drop" : "Rise";
}
export const lenMm = (f: VS, a: V2, b: V2) => Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) * f.k);
function typedLens(f: VS): Record<string, number> {
  const o: Record<string, number> = {};
  for (const k in f.typed) {
    if (k[0] === "s") { const [i, ax] = k.slice(1).split("_").map(Number); o[k] = Math.abs(leg(f, i, ax)) * f.k; continue; }
    const [a, b] = f.lines[+k.slice(1)] ?? [[0, 0], [0, 0]];
    o[k] = Math.hypot(b[0] - a[0], b[1] - a[1]) * f.k;
  }
  return o;
}
/** A size typed on a side: that side's leg on that axis takes it, and the nearest side further round that nobody has
    typed gives way, so the shape still closes; corners between the two move, and anything drawn on the face moves
    with the side it's nearest. Returns why it can't, or "". */
export function setLeg(m: Model, v: View, i: number, ax: number, mm: number): string {
  const f = m.f[v], P = f.pts, n = P.length, old = leg(f, i, ax), c = (Math.sign(old) * mm) / f.k - old;
  if (Math.abs(c) < 1e-6) { f.typed["s" + i + "_" + ax] = true; return ""; }
  const order = [...Array(n - 1)].map((_, s) => (i + s + 1) % n).filter((j) => Math.abs(leg(f, j, ax)) >= 0.5);
  const free = order.filter((j) => !f.typed["s" + j + "_" + ax]), opp = (j: number) => Math.sign(leg(f, j, ax)) !== Math.sign(old);
  const g = free.find(opp) ?? free[0] ?? order.find(opp) ?? order[0];
  if (g === undefined) return "That side can't change on its own.";
  const mv = new Set<number>();
  for (let j = (i + 1) % n; ; j = (j + 1) % n) { mv.add(j); if (j === g) break; }
  const O = P.map((p) => [...p] as V2), others = ptsOf(m, v).filter((q) => !P.includes(q));
  const wt = others.map((q) => {
    let best: { d: number; w: number } | null = null;
    O.forEach((a, k) => {
      const b = O[(k + 1) % n], d = dseg(q, a, b), L2 = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2 || 1;
      const t = Math.max(0, Math.min(1, ((q[0] - a[0]) * (b[0] - a[0]) + (q[1] - a[1]) * (b[1] - a[1])) / L2));
      if (!best || d.d < best.d) best = { d: d.d, w: (mv.has(k) ? 1 - t : 0) + (mv.has((k + 1) % n) ? t : 0) };
    });
    return best ? (best as { d: number; w: number }).w : 0;
  });
  const was = typedLens(f);
  P.forEach((p, k) => { if (mv.has(k)) p[ax] += c; });
  others.forEach((q, k) => { q[ax] += c * wt[k]; });
  if (crosses(P) || Math.abs(area(P)) < 1 || P.some((p, k) => Math.hypot(p[0] - P[(k + 1) % n][0], p[1] - P[(k + 1) % n][1]) < 0.5)) return "That's too short for the shape.";
  const now = typedLens(f);
  for (const k in was) if (Math.abs(was[k] - now[k]) > 0.5) delete f.typed[k];
  f.typed["s" + i + "_" + ax] = true;
  refit(m, v);
  agree(m, v);
  return "";
}
/** A line drawn across a face, given its length: what's past its far end moves. */
export function setLen(m: Model, v: View, i: number, mm: number): string {
  const f = m.f[v], [a, b] = f.lines[i];
  const dx = b[0] - a[0], dy = b[1] - a[1], ax = Math.abs(dx) >= Math.abs(dy) ? 0 : 1, L = mm / f.k, minor = ax ? dx : dy;
  if (L <= Math.abs(minor) + 0.5) return "That's too short for its slope.";
  const dl = Math.sqrt(L * L - minor * minor) - Math.abs(ax ? dy : dx), far = Math.max(a[ax], b[ax]) - 0.01;
  const was = typedLens(f);
  for (const q of ptsOf(m, v)) if (q[ax] >= far) q[ax] += dl;
  if (crosses(f.pts) || Math.abs(area(f.pts)) < 1) return "That's too short for the shape.";
  const now = typedLens(f);
  for (const k in was) if (Math.abs(was[k] - now[k]) > 0.5) delete f.typed[k];
  f.typed["l" + i] = true;
  refit(m, v);
  agree(m, v);
  return "";
}
/** A size of the whole piece, given on the 3D or as a face's overall. */
export function setDim(m: Model, a: Ax, mm: number) {
  m.dim[a] = mm;
  m.typedAx[a] = true;
  for (const v of Object.keys(m.f) as View[]) {
    const j = VAX[v].indexOf(a);
    if (!m.f[v].closed || j < 0) continue;
    scaleAxis(m, v, j, mm / extMm(m, v, j));
    refit(m, v);
  }
}

/* ---------- the faces together ---------- */
/** The piece's three sizes, halved (the 3D works in half mm), and where each view sits. */
export type Ext = { b: Partial<Record<View, BB>>; s: Partial<Record<View, number>>; X: number; Y: number; Z: number };
export function ext(m: Model): Ext {
  const F = m.f, b: Partial<Record<View, BB>> = {}, s: Partial<Record<View, number>> = {};
  for (const k of Object.keys(F) as View[]) if (F[k].closed) { b[k] = bb(F[k].pts); s[k] = F[k].k / 2; }
  const w = (k: View, i: number) => { const q = b[k]; return q ? (i ? q.y1 - q.y0 : q.x1 - q.x0) * s[k]! : null; };
  const X = w("front", 0) ?? w("top", 0), Y = w("front", 1) ?? w("side", 1), Z = w("top", 1) ?? w("side", 0);
  const d = (v: number | null, a: Ax) => v ?? (m.dim[a] ? m.dim[a]! / 2 : 150);
  return { b, s, X: d(X, "x"), Y: d(Y, "y"), Z: d(Z, "z") };
}
export const toFace = (k: View, b: BB, s: number, x: number, y: number, z: number): V2 =>
  k === "front" ? [b.x0 + x / s, b.y1 - y / s] : k === "top" ? [b.x0 + x / s, b.y0 + z / s] : [b.x1 - z / s, b.y1 - y / s];
export const fromFace = (k: View, b: BB, s: number, p: V2): [number | null, number | null, number | null] =>
  k === "front" ? [(p[0] - b.x0) * s, (b.y1 - p[1]) * s, null] : k === "top" ? [(p[0] - b.x0) * s, null, (p[1] - b.y0) * s] : [null, (b.y1 - p[1]) * s, (b.x1 - p[0]) * s];
/** Where this view sits on its grid: its outline once drawn, or the box it came in as. */
export const placeOf = (m: Model, v: View): BB | null => { const f = m.f[v]; return f.closed ? bb(f.pts) : f.ghost ?? null; };
/* A corner of another face is a line on this one only where it's an edge you'd see looking at this face: where that
   face's outline, seen from this side, steps or bends there. */
const SG: Record<View, [number, number]> = { front: [1, -1], top: [1, 1], side: [-1, -1] };
function seen(m: Model, o: View, ia: number, c: number, d: number): boolean {
  const P = m.f[o].pts, ib = 1 - ia;
  const ex = (t: number) => {
    let best: number | null = null;
    P.forEach((a, i) => {
      const b = P[(i + 1) % P.length];
      if (a[ia] === b[ia] || (a[ia] - t) * (b[ia] - t) > 0) return;
      const w = a[ib] + ((t - a[ia]) / (b[ia] - a[ia])) * (b[ib] - a[ib]);
      if (best === null || (d > 0 ? w > best : w < best)) best = w;
    });
    return best as number | null;
  };
  const L1 = ex(c - 1), R1 = ex(c + 1), L3 = ex(c - 3), R3 = ex(c + 3);
  if (L1 === null || R1 === null || L3 === null || R3 === null) return false;
  return Math.abs(R1 - (2 * L1 - L3)) > 0.5 || Math.abs(L1 - (2 * R1 - R3)) > 0.5;
}
/** The lines other faces carry onto this one: their corners where they'd show from here, and lines drawn across
    them level on the size they share. [across, up], in this view's grid. */
export function guides(m: Model, key: FK): [number[], number[]] {
  const v = FACE[key].v, f = m.f[v], b = placeOf(m, v), out: [number[], number[]] = [[], []];
  if (!b) return out;
  const s = f.k / 2, ns = key[0] === "p" ? 1 : -1;
  for (const o of Object.keys(m.f) as View[]) {
    const g = m.f[o];
    if (o === v || !g.closed) continue;
    const bo = bb(g.pts), so = g.k / 2;
    const room = (i: number, c: number) => { const lo = i ? b.y0 : b.x0, hi = i ? b.y1 : b.x1; return !(c < lo + 1 || c > hi - 1 || out[i].some((u) => Math.abs(u - c) < 1)); };
    for (const p of g.pts) {
      const w = fromFace(o, bo, so, p), q = toFace(v, b, s, w[0] ?? 0, w[1] ?? 0, w[2] ?? 0);
      VAX[v].forEach((a, i) => {
        const ia = VAX[o].indexOf(a);
        if (ia < 0 || VAX[o][1 - ia] !== key[1]) return;
        if (room(i, q[i]) && seen(m, o, ia, p[ia], ns * SG[o][1 - ia])) out[i].push(q[i]);
      });
    }
    for (const [la, lb] of g.lines)
      VAX[v].forEach((a, i) => {
        const ia = VAX[o].indexOf(a);
        if (ia < 0 || VAX[o][1 - ia] !== key[1] || Math.abs(la[ia] - lb[ia]) > 1) return;
        const w = fromFace(o, bo, so, la), q = toFace(v, b, s, w[0] ?? 0, w[1] ?? 0, w[2] ?? 0);
        if (room(i, q[i])) out[i].push(q[i]);
      });
  }
  return out;
}
/** A face opened after another comes already drawn: the box the others give it. */
export function carry(m: Model, key: FK): boolean {
  const v = FACE[key].v, f = m.f[v];
  if (f.closed || f.pts.length) return false;
  const o = (Object.keys(m.f) as View[]).find((o) => o !== v && m.f[o].closed && VAX[o].some((a) => VAX[v].includes(a)));
  if (!o) return false;
  const E = ext(m), W: Record<Ax, number> = { x: E.X, y: E.Y, z: E.Z };
  f.k = m.f[o].k;
  const s = f.k / 2, w = W[VAX[v][0]] / s, h = W[VAX[v][1]] / s, x0 = GW / 2 - w / 2, y0 = GH / 2 - h / 2;
  f.pts = [[x0, y0], [x0 + w, y0], [x0 + w, y0 + h], [x0, y0 + h]];
  f.closed = true;
  f.ghost = null;
  closedNow(m, v);
  return true;
}
/** A face's join, for the whole face: every part of it, or the face as one part. */
export function setFaceJoin(m: Model, key: FK, j: DJoin) {
  const v = FACE[key].v, f = m.f[v];
  if (!f.closed) carry(m, key);
  if (!f.closed) return;
  refit(m, v);
  /* every part of it, each by a point in its middle, so the word for it sits there and not in a corner */
  const R = regions(m, key);
  if (R.length) m.fk[key].parts = R.map((r) => ({ p: r.p, join: j }));
  else m.fk[key].parts.forEach((p) => (p.join = j));
}

/* ---------- the 3D ---------- */
export type Cam3 = { yaw: number; pitch: number; pan: V2; zoom: number };
export const HOME_CAM: Cam3 = { yaw: 45, pitch: 35.264, pan: [0, 0], zoom: 1 };
type V3 = [number, number, number];
const dt = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export function basis(cam: Cam3) {
  const y = (cam.yaw * Math.PI) / 180, p = (cam.pitch * Math.PI) / 180;
  return {
    c: [Math.cos(p) * Math.sin(y), Math.sin(p), Math.cos(p) * Math.cos(y)] as V3,
    r: [Math.cos(y), 0, -Math.sin(y)] as V3,
    u: [-Math.sin(p) * Math.sin(y), Math.cos(p), -Math.sin(p) * Math.cos(y)] as V3,
  };
}
export const NM: Record<FK, V3> = { px: [1, 0, 0], nx: [-1, 0, 0], py: [0, 1, 0], ny: [0, -1, 0], pz: [0, 0, 1], nz: [0, 0, -1] };
/** Square on to a face: its yaw and pitch (null, keep the yaw). */
export const ON: Record<FK, [number | null, number]> = { px: [90, 0], nx: [-90, 0], pz: [0, 0], nz: [180, 0], py: [null, 90], ny: [null, -90] };
/** The face turned most toward you, once it's clearly the one you're turning to. */
export function facing(cam: Cam3): FK | null {
  const { c } = basis(cam), d = FKS.map((k) => [k, dt(NM[k], c)] as const).sort((a, b) => b[1] - a[1]);
  return d[0][1] - d[1][1] > 0.18 ? d[0][0] : null;
}
type Sp = { k: FK; a: number; sg: number; c: V3; o: number[]; rad: number; len: number };
function spigs(m: Model, E: Ext): Sp[] {
  const D = [E.X, E.Y, E.Z], out: Sp[] = [];
  for (const k of FKS) {
    const v = FACE[k].v, b = E.b[v];
    if (!b) continue;
    const a = k[1] === "x" ? 0 : k[1] === "y" ? 1 : 2, sg = k[0] === "p" ? 1 : -1, o = [0, 1, 2].filter((i) => i !== a);
    for (const sp of m.fk[k].spig) {
      const w = fromFace(v, b, E.s[v]!, sp.p), c: V3 = [w[0] ?? 0, w[1] ?? 0, w[2] ?? 0];
      c[a] = sg > 0 ? D[a] : 0;
      out.push({ k, a, sg, c, o, rad: sp.d / 4, len: 50 });
    }
  }
  return out;
}
export type Shot = {
  K: number; cw: number; ch: number;
  /** RGBA, grey where the piece is, clear round it. */
  base: Uint8ClampedArray;
  /** Which face (1 to 6, K6) each point of the picture is, 0 for none. */
  fid: Uint8Array;
  /** Each face toward you: where its name sits, % across and down. */
  lb: { k: FK; at: V2 }[];
  E: Ext;
  /** The piece's three sizes as measurements on its box, in points. */
  dims: { a: Ax; pa: V2; pb: V2; n: V2 }[];
};
/** The piece in 3D, each point of the picture found by running a ray in until it's inside all three views (and the
    spigots): its face, its shade, a dark edge where faces meet, darker still where a face is open and you see in. */
export function render(m: Model, cam: Cam3, masks: Masks, K: number, CW: number, CH: number): Shot {
  const E = ext(m), F = m.f, ks = Object.keys(E.b) as View[], OL: Partial<Record<View, V2[]>> = {};
  for (const k of ks) OL[k] = outline(F[k]);
  const { X, Y, Z } = E, { c, r, u } = basis(cam), SP = spigs(m, E);
  const cw = Math.round(CW * K), ch = Math.round(CH * K), C: V3 = [X / 2, Y / 2, Z / 2], R0 = Math.hypot(X, Y, Z) / 2, G = Math.max(1, R0 / 130);
  const s = (Math.min(cw, ch) / (2 * R0 * 1.3 + (SP.length ? 100 : 0))) * (cam.zoom || 1), PX = cam.pan[0] * K, PY = cam.pan[1] * K;
  const solid = (x: number, y: number, z: number) => {
    if (x < 0 || y < 0 || z < 0 || x > X || y > Y || z > Z) return 0;
    for (const k of ks) { const p = toFace(k, E.b[k]!, E.s[k]!, x, y, z); if (!pip(p[0], p[1], OL[k]!)) return 0; }
    return 1;
  };
  const cyl = (x: number, y: number, z: number) => {
    const p = [x, y, z];
    for (let i = 0; i < SP.length; i++) {
      const q = SP[i], h = (p[q.a] - q.c[q.a]) * q.sg;
      if (h < -1 || h > q.len) continue;
      if (Math.hypot(p[q.o[0]] - q.c[q.o[0]], p[q.o[1]] - q.c[q.o[1]]) <= q.rad) return i + 1;
    }
    return 0;
  };
  const ins = (x: number, y: number, z: number) => solid(x, y, z) || (SP.length && cyl(x, y, z) ? 1 : 0);
  const R = R0 + (SP.length ? 55 : 2), base = new Uint8ClampedArray(cw * ch * 4), id = new Int32Array(cw * ch), dep = new Float32Array(cw * ch), fid = new Uint8Array(cw * ch);
  const step = (K > 1 ? 1.5 : 3) * G;
  for (let j = 0; j < ch; j++)
    for (let i = 0; i < cw; i++) {
      const sx = (i - cw / 2 - PX) / s, sy = (ch / 2 + PY - j) / s;
      if (Math.hypot(sx, sy) > R) continue;
      const o: V3 = [C[0] + r[0] * sx + u[0] * sy, C[1] + r[1] * sx + u[1] * sy, C[2] + r[2] * sx + u[2] * sy];
      let hit: number | null = null, pt = R;
      for (let t = R; t >= -R; t -= step) {
        if (ins(o[0] + c[0] * t, o[1] + c[1] * t, o[2] + c[2] * t)) {
          let lo = t, hi = pt;
          for (let k = 0; k < 7; k++) { const mm = (lo + hi) / 2; if (ins(o[0] + c[0] * mm, o[1] + c[1] * mm, o[2] + c[2] * mm)) lo = mm; else hi = mm; }
          hit = lo;
          break;
        }
        pt = t;
      }
      if (hit === null) continue;
      const p: V3 = [o[0] + c[0] * (hit - 0.25), o[1] + c[1] * (hit - 0.25), o[2] + c[2] * (hit - 0.25)], e = 0.7 * G;
      let n: V3 = [ins(p[0] - e, p[1], p[2]) - ins(p[0] + e, p[1], p[2]), ins(p[0], p[1] - e, p[2]) - ins(p[0], p[1] + e, p[2]), ins(p[0], p[1], p[2] - e) - ins(p[0], p[1], p[2] + e)];
      const l = Math.hypot(...n) || 1;
      n = [n[0] / l, n[1] / l, n[2] / l];
      const a = Math.abs(n[0]) >= Math.abs(n[1]) && Math.abs(n[0]) >= Math.abs(n[2]) ? 0 : Math.abs(n[1]) >= Math.abs(n[2]) ? 1 : 2;
      let f6 = a * 2 + (n[a] > 0 ? 1 : 2), open = false, extra = 0;
      const ci = solid(p[0], p[1], p[2]) ? 0 : cyl(p[0], p[1], p[2]);
      if (ci) {
        const q = SP[ci - 1];
        f6 = K6.indexOf(q.k);
        extra = 5000 + ci * 10;
        if (n[q.a] * q.sg > 0.9 && Math.hypot(p[q.o[0]] - q.c[q.o[0]], p[q.o[1]] - q.c[q.o[1]]) < q.rad - 2.5 * G) { open = true; extra += 5; }
      } else {
        const key = K6[f6]!, fk = FACE[key].v, mk = masks[key], fb = E.b[fk];
        if (Math.abs(n[a]) > 0.9 && fb && mk) {
          const q = toFace(fk, fb, E.s[fk]!, p[0], p[1], p[2]), mx = Math.round(q[0]), my = Math.round(q[1]);
          if (mx >= 0 && my >= 0 && mx < GW && my < GH && mk[my * GW + mx]) open = true;
        }
        if (!open)
          for (const k of ks) {
            const q = toFace(k, E.b[k]!, E.s[k]!, p[0], p[1], p[2]);
            for (const ei of Object.keys(F[k].ends)) {
              if (SHUT(F[k].ends[+ei])) continue;
              const A = F[k].pts[+ei], B = F[k].pts[(+ei + 1) % F[k].pts.length];
              if (A && B && dseg(q, A, B).d < 1.4) { open = true; break; }
            }
            if (open) break;
          }
      }
      const lum = Math.max(0, n[0] * 0.29 + n[1] * 0.82 + n[2] * 0.5);
      const g = open ? 112 : Math.round(255 - 250 * (0.03 + (1 - lum) * 0.2));
      const ix = j * cw + i;
      base[ix * 4] = base[ix * 4 + 1] = base[ix * 4 + 2] = g;
      base[ix * 4 + 3] = 255;
      id[ix] = 1 + (Math.round(n[0] * 3) + 4) * 100 + (Math.round(n[1] * 3) + 4) * 10 + (Math.round(n[2] * 3) + 4) + (open ? 1000 : 0) + extra;
      dep[ix] = hit;
      fid[ix] = f6;
    }
  /* an edge where the face changes, or where one face stands in front of another facing the same way: a jump in depth
     beyond what the face's own slant gives (a face seen nearly edge on, a transition's underside from level, deepens
     fast across the picture and came out solid black, 16 December 2026) */
  const sig = new Uint8Array(cw * ch);
  for (let j = 0; j < ch - 1; j++)
    for (let i = 0; i < cw - 1; i++) {
      const ix = j * cw + i;
      for (const o2 of [1, cw]) {
        const b = ix + o2, a = ix - o2, back = a >= 0 && (o2 === cw || i > 0) && id[a] === id[ix];
        const slant = back ? dep[ix] - dep[a] : 0;
        if (id[ix] !== id[b] || (id[ix] && Math.abs(dep[b] - dep[ix] - slant) > 3 * G && Math.abs(dep[b] - dep[ix]) > 3 * G)) { sig[ix] = 1; sig[b] = 1; }
      }
    }
  for (let ix = 0; ix < cw * ch; ix++) if (sig[ix]) { base[ix * 4] = base[ix * 4 + 1] = base[ix * 4 + 2] = 5; base[ix * 4 + 3] = 255; }
  const at = (q: V3): V2 => {
    const d: V3 = [q[0] - C[0], q[1] - C[1], q[2] - C[2]];
    return [((dt(d, r) * s + cw / 2 + PX) / cw) * 100, ((ch / 2 + PY - dt(d, u) * s) / ch) * 100];
  };
  const fc: Record<FK, V3> = { px: [X, Y / 2, Z / 2], nx: [0, Y / 2, Z / 2], py: [X / 2, Y, Z / 2], ny: [X / 2, 0, Z / 2], pz: [X / 2, Y / 2, Z], nz: [X / 2, Y / 2, 0] };
  const lb: Shot["lb"] = [];
  for (const k of FKS) if (dt(NM[k], c) > 0.2) lb.push({ k, at: at(fc[k]) });
  const px = (q: V3): V2 => { const a = at(q); return [(a[0] / 100) * CW, (a[1] / 100) * CH]; };
  const mid = px(C), dims: Shot["dims"] = [];
  for (const a of [0, 1, 2]) {
    const o = [0, 1, 2].filter((i) => i !== a), L = [X, Y, Z];
    let best: { sc: number; pa: V2; pb: V2; m: V2 } | null = null;
    for (const v0 of [0, L[o[0]]])
      for (const v1 of [0, L[o[1]]]) {
        const A: V3 = [0, 0, 0];
        A[o[0]] = v0;
        A[o[1]] = v1;
        const B: V3 = [A[0], A[1], A[2]];
        B[a] = L[a];
        const pa = px(A), pb = px(B), mm: V2 = [(pa[0] + pb[0]) / 2, (pa[1] + pb[1]) / 2], sc = a === 1 ? -mm[0] : mm[1];
        if (!best || sc > best.sc) best = { sc, pa, pb, m: mm };
      }
    const d = [best!.m[0] - mid[0], best!.m[1] - mid[1]], dl = Math.hypot(d[0], d[1]) || 1;
    dims.push({ a: (["x", "y", "z"] as Ax[])[a], pa: best!.pa, pb: best!.pb, n: [d[0] / dl, d[1] / dl] });
  }
  return { K, cw, ch, base, fid, lb, E, dims };
}

/* ---------- which sizes a face shows ---------- */
/** Each size to draw on a face: every one it still needs (?), the ones set, and the ones worked out from them (a
    drop, a step); a straight repeat of one set isn't shown again, but a slope's drop or rise always is. */
export function shownLegs(m: Model, v: View, keep?: (i: number, ax: number) => boolean): { i: number; ax: number; known: boolean }[] {
  const f = m.f[v], out: { i: number; ax: number; known: boolean }[] = [];
  const same = (i: number, j: number, x: number) => Math.abs(Math.abs(leg(f, j, x)) - Math.abs(leg(f, i, x))) < 0.5;
  /* a size known but not set, the same as one already shown that way, is a repeat: a face drawn from the others showed
     its 220 on every side (16 December 2026) */
  const shw = (i: number, x: number) =>
    f.typed["s" + i + "_" + x] ||
    !knownLeg(m, v, i, x) ||
    !!keep?.(i, x) ||
    (sideAx(f.pts, i) < 0 && x === 1) ||
    !(f.pts.some((_, j) => j !== i && f.typed["s" + j + "_" + x] && same(i, j, x)) || out.some((o) => o.ax === x && o.known && same(i, o.i, x)));
  f.pts.forEach((_, i) => {
    const ax = sideAx(f.pts, i);
    const xs = ax >= 0 ? [ax] : [1, 0];
    for (const x of xs) if (shw(i, x)) out.push({ i, ax: x, known: knownLeg(m, v, i, x) });
  });
  return out;
}

/* ---------- kept on the piece ---------- */
/** A face as kept: mm from its top left. */
export type DrawnView = {
  pts: V2[];
  ends: Record<string, DJoin>;
  lines: [V2, V2][];
  typed: string[];
  round: Record<string, number>;
  rtyped: number[];
  esz: Record<string, number>;
  etyped: number[];
};
export type DrawnSizes = {
  v: Partial<Record<View, DrawnView>>;
  fk: Partial<Record<FK, KS>>;
  dim: Record<Ax, number | null>;
  typedAx: Ax[];
  /** The piece's size each way, mm. */
  X: number;
  Y: number;
  Z: number;
  /** What's still to set. */
  todo: number;
  /** The insulation as picked from the list. */
  ins: string;
};
/** This way's size is given: a face drawn across it, or set on the 3D. Else it's only the stand-in the 3D drew. */
export const axGiven = (p: DrawnSizes, a: Ax) => p.typedAx.includes(a) || (Object.keys(p.v) as View[]).some((v) => VAX[v].includes(a));
/** The piece's size each way as said: a size not given is a ?. */
export function sizeTxt(p: DrawnSizes): string {
  const g = (a: Ax, mm: number) => (axGiven(p, a) ? String(mm) : "?");
  return `${g("x", p.X)} wide, ${g("y", p.Y)} high, ${g("z", p.Z)} deep`;
}
const r1 = (x: number) => Math.round(x * 10) / 10;
/** The drawing as it's kept: each drawn face in mm from its top left. */
export function toSizes(m: Model, ins: string): DrawnSizes {
  const E = ext(m), v: DrawnSizes["v"] = {}, fk: DrawnSizes["fk"] = {};
  const o: Partial<Record<View, (q: V2) => V2>> = {};
  for (const key of Object.keys(m.f) as View[]) {
    const f = m.f[key];
    if (!f.closed) continue;
    const b = bb(f.pts), mm = (q: V2): V2 => [r1((q[0] - b.x0) * f.k), r1((q[1] - b.y0) * f.k)];
    o[key] = mm;
    v[key] = {
      pts: f.pts.map(mm),
      ends: Object.fromEntries(Object.entries(f.ends).filter(([i]) => +i < f.pts.length)),
      lines: f.lines.map(([a, c]) => [mm(a), mm(c)]),
      typed: Object.keys(f.typed),
      round: Object.fromEntries(Object.entries(f.round)),
      rtyped: Object.keys(f.rtyped).map(Number),
      esz: Object.fromEntries(Object.entries(f.esz)),
      etyped: Object.keys(f.etyped).map(Number),
    };
  }
  for (const k of FKS) {
    const mm = o[FACE[k].v], K = m.fk[k];
    if (!mm || (!K.parts.length && !K.spig.length)) continue;
    fk[k] = { parts: K.parts.map((p) => ({ p: mm(p.p), join: p.join })), spig: K.spig.map((s) => ({ p: mm(s.p), d: s.d })) };
  }
  return {
    v,
    fk,
    dim: { ...m.dim },
    typedAx: (Object.keys(m.typedAx) as Ax[]).filter((a) => m.typedAx[a]),
    X: Math.round(E.X * 2),
    Y: Math.round(E.Y * 2),
    Z: Math.round(E.Z * 2),
    todo: todoOf(m),
    ins,
  };
}
/** The drawing as it was kept, in mm (k 1, not yet fitted to the grid: refit each face for that). */
export function fromSizes(p: DrawnSizes): Model {
  const m = freshModel();
  const cp = (q: V2): V2 => [q[0], q[1]];
  for (const key of Object.keys(p.v) as View[]) {
    const d = p.v[key];
    if (!d) continue;
    m.f[key] = {
      pts: d.pts.map(cp),
      closed: true,
      ends: Object.fromEntries(Object.entries(d.ends).map(([i, j]) => [+i, j])),
      lines: d.lines.map(([a, b]) => [cp(a), cp(b)]),
      typed: Object.fromEntries(d.typed.map((t) => [t, true as const])),
      k: 1,
      round: Object.fromEntries(Object.entries(d.round).map(([i, r]) => [+i, r])),
      rtyped: Object.fromEntries(d.rtyped.map((i) => [i, true as const])),
      esz: Object.fromEntries(Object.entries(d.esz).map(([i, r]) => [+i, r])),
      etyped: Object.fromEntries(d.etyped.map((i) => [i, true as const])),
    };
  }
  for (const k of FKS) {
    const K = p.fk[k];
    if (K) m.fk[k] = { parts: K.parts.map((x) => ({ p: cp(x.p), join: x.join })), spig: K.spig.map((x) => ({ p: cp(x.p), d: x.d })) };
  }
  m.dim = { ...p.dim };
  for (const a of p.typedAx) m.typedAx[a] = true;
  return m;
}
/** Every face fitted to its grid, for drawing on. */
export function fitAll(m: Model) {
  for (const v of Object.keys(m.f) as View[]) if (m.f[v].closed) refit(m, v);
}
/** The insulation as the make-up says it, from the list: rubber's thickness, a wrap's R. */
export function insOf(name: string): { mm: number; type: "Rubber" | "Fibreglass" | null; at: "in" | "out" | "none" | null } {
  const rub = /^Rubber (\d+) mm$/.exec(name);
  if (rub) return { mm: +rub[1], type: "Rubber", at: null };
  const wrap = /^Duct wrap R(\d(?:\.\d)?)$/.exec(name);
  if (wrap) return { mm: Math.round(+wrap[1] * 36), type: "Fibreglass", at: "out" };
  return { mm: 0, type: null, at: "none" };
}
/** How the piece's open faces and ends join, in a line: "Front TDF, Back TDF". */
export function joinsTxt(p: DrawnSizes): string {
  const out: string[] = [];
  for (const k of FKS) {
    const K = p.fk[k];
    const js = [...new Set((K?.parts ?? []).map((x) => x.join).filter((j) => !SHUT(j) || j === "End cap"))];
    if (js.length) out.push(`${FACE[k].n} ${js.join(" and ")}`);
  }
  for (const v of Object.keys(p.v) as View[]) {
    const d = p.v[v]!;
    for (const [i, j] of Object.entries(d.ends)) if (!SHUT(j) || j === "End cap") out.push(`${VIEW_NAME[v]}, side ${+i + 1} ${j}${SIZED(j) ? " " + (d.esz[i] ?? TURN_MM) : ""}`);
  }
  return out.join(", ");
}
