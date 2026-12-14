/* What a saved drawing may hold. The phone sends the whole list of pieces on each save;
   anything outside these bounds is refused rather than stored. Framework free (copied to the phone). */
import { FORMS, formP } from "./forms";
import { crosses, MAX_SIDES, sideKinds } from "./rules";
import type { Piece } from "./types";
import { crosses as crossesV, FKS, JOINS, INS_LIST } from "./drawn";

export const MAX_PIECES = 60;
/** A drawn piece's picture of itself in 3D: a PNG, at most this long as a data URL. */
export const MAX_PIC = 600_000;
const JOIN_SET = new Set<string>(JOINS);
const num = (v: unknown, lo: number, hi: number) => typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi;
const pt = (q: unknown) => Array.isArray(q) && q.length === 2 && q.every((x) => num(x, -10, 4010));
/** A piece drawn from its faces (drawn.ts): each face 3 to 120 corners within a sheet, its sides not crossing, what's
    on each face within it; null when it's fine. */
function badDrawn(p: Record<string, unknown>, pic: unknown): string | null {
  if (!isObj(p.v) || !isObj(p.fk) || !isObj(p.dim)) return "its faces.";
  const views = Object.entries(p.v);
  if (!views.length) return "no face drawn.";
  for (const [k, d] of views) {
    if (!["front", "top", "side"].includes(k) || !isObj(d)) return "a face.";
    const pts = d.pts;
    if (!Array.isArray(pts) || pts.length < 3 || pts.length > 120 || !pts.every(pt)) return "a face's corners.";
    if (crossesV(pts as [number, number][])) return "a face's sides cross.";
    if (!isObj(d.ends) || !Object.entries(d.ends).every(([i, j]) => /^\d{1,3}$/.test(i) && JOIN_SET.has(j as string))) return "how a face's ends join.";
    if (!Array.isArray(d.lines) || d.lines.length > 40 || !d.lines.every((l) => Array.isArray(l) && l.length === 2 && l.every(pt))) return "a face's lines.";
    if (!Array.isArray(d.typed) || d.typed.length > 400 || !d.typed.every((t) => typeof t === "string" && /^(s\d{1,3}_[01]|l\d{1,2})$/.test(t))) return "a face's sizes.";
    for (const key of ["round", "esz"]) if (!isObj(d[key]) || !Object.entries(d[key] as object).every(([i, r]) => /^\d{1,3}$/.test(i) && num(r, 1, 4000))) return "a face's corners and ends.";
    for (const key of ["rtyped", "etyped"]) if (!Array.isArray(d[key]) || !(d[key] as unknown[]).every((i) => Number.isInteger(i) && (i as number) >= 0 && (i as number) < 120)) return "a face's corners and ends.";
  }
  for (const [k, K] of Object.entries(p.fk)) {
    if (!FKS.includes(k as (typeof FKS)[number]) || !isObj(K) || !Array.isArray(K.parts) || !Array.isArray(K.spig) || K.parts.length > 40 || K.spig.length > 12) return "what's on a face.";
    if (!K.parts.every((x) => isObj(x) && pt(x.p) && JOIN_SET.has(x.join as string))) return "how a face joins.";
    if (!K.spig.every((x) => isObj(x) && pt(x.p) && num(x.d, 20, 2000))) return "a spigot.";
  }
  for (const a of ["x", "y", "z"]) if (!(p.dim[a] === null || num(p.dim[a], 1, 4000))) return "its sizes.";
  if (!Array.isArray(p.typedAx) || !p.typedAx.every((a) => a === "x" || a === "y" || a === "z")) return "its sizes.";
  for (const a of ["X", "Y", "Z"]) if (!num(p[a], 1, 4000)) return `${a} must be 1 to 4000 mm.`;
  if (!(Number.isInteger(p.todo) && (p.todo as number) >= 0 && (p.todo as number) <= 999)) return "what's to set.";
  if (!INS_LIST.includes(p.ins as (typeof INS_LIST)[number])) return "insulation kind.";
  if (pic !== undefined && !(typeof pic === "string" && pic.startsWith("data:image/png;base64,") && pic.length <= MAX_PIC)) return "its picture.";
  return null;
}
const ENDS = new Set(["TDF", "Raw", "Turnout", "Turn-in", "Slide", "Swage", "Closed"]);
const END_KEYS = new Set(["bottom", "side", "front", "back", "left", "right", "top"]);
const FACES = new Set(["back", "front", "top", "left", "right"]);
const TAGS = new Set(["W", "L", "H", "R", "S", "A", "B", "E", "F", "D0", "D1", "H0", "H1", "C0", "C1", "T", "Y", "YU", "Z", "ZU", "D"]);
const VANES = new Set(["Single blade", "Double blade", "None"]);
/** A side of a piece drawn by hand, e0 to e23. */
const SIDE = /^e(\d{1,2})$/;
/** A size given on one: its length, or an angled side's across or up. */
const SIDE_TAG = /^e(\d{1,2})[xy]?$/;

const size = (v: unknown) => typeof v === "number" && Number.isFinite(v) && v > 0 && v <= 4000;
const str = (v: unknown, max: number) => typeof v === "string" && v.length <= max;
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** Returns the reason in words, or null when the pieces are fine to keep. */
export function badPieces(v: unknown): string | null {
  if (!Array.isArray(v)) return "Pieces must be a list.";
  if (v.length > MAX_PIECES) return `At most ${MAX_PIECES} pieces.`;
  for (const [i, raw] of v.entries()) {
    const at = `Piece ${i + 1}: `;
    if (!isObj(raw)) return at + "not a piece.";
    const pc = raw as Record<string, unknown>;
    if (pc.kind !== "elbow" && pc.kind !== "box" && pc.kind !== "own" && pc.kind !== "form" && pc.kind !== "drawn") return at + "unknown kind.";
    const def = pc.kind === "form" && typeof pc.shape === "string" ? (FORMS as Record<string, (typeof FORMS)[keyof typeof FORMS] | undefined>)[pc.shape] : undefined;
    if (pc.kind === "form" && !def) return at + "unknown shape.";
    if (!str(pc.name, 80) || !(pc.name as string).trim()) return at + "needs a name.";
    if (!isObj(pc.p)) return at + "no sizes.";
    const p = pc.p as Record<string, unknown>;
    /* a standard shape: only its own sizes, each a number, and a shape they can make */
    if (def) {
      for (const [k, x] of Object.entries(p)) if (!(k === "W" || def.lines[k as keyof typeof def.lines]) || !(typeof x === "number" && Number.isFinite(x) && x >= 0 && x <= 4000)) return at + `${k} isn't one of its sizes.`;
      const why = def.bad(formP(pc.shape as keyof typeof FORMS, p as { W: number }));
      if (why) return at + why;
      if (pc.plain !== undefined && typeof pc.plain !== "boolean") return at + "its damper.";
    }
    if (pc.kind === "drawn") {
      const why = badDrawn(p, pc.pic);
      if (why) return at + why;
      if (pc.vanes !== undefined) return at + "only a square bend has vanes.";
    }
    const keys = pc.kind === "drawn" ? [] : pc.kind === "form" ? ["W"] : pc.kind === "own" ? ["D"] : pc.kind === "elbow" ? ["W", "L", "H"] : ["W", "D0", "D1", "H0", "H1"];
    for (const k of keys) if (!size(p[k])) return at + `${k} must be 1 to 4000 mm.`;
    /* a piece drawn by hand: 3 to 24 corners within a sheet, every side some length, none crossing another */
    const sides = pc.kind === "own" && Array.isArray(p.pts) ? p.pts.length : 0;
    if (pc.kind === "own") {
      const pts = p.pts;
      if (!Array.isArray(pts) || pts.length < 3 || pts.length > MAX_SIDES) return at + `3 to ${MAX_SIDES} corners.`;
      for (const q of pts) if (!(Array.isArray(q) && q.length === 2 && q.every((x) => typeof x === "number" && Number.isFinite(x) && x >= 0 && x <= 4000))) return at + "a corner must be within 4000 mm.";
      const P = pts as [number, number][];
      if (P.some((q, i) => Math.hypot(P[(i + 1) % P.length][0] - q[0], P[(i + 1) % P.length][1] - q[1]) < 1)) return at + "every side needs a length.";
      if (crosses(P)) return at + "the sides cross.";
      /* what each side is: as drawn when it isn't said; said, a side across is across and one up is up, and what's
         worked out is one angled side, or one across and one up */
      if (p.k !== undefined) {
        const k = p.k;
        if (typeof k !== "string" || k.length !== P.length || !/^[hvacHV]+$/.test(k)) return at + "what its sides are.";
        const count = (c: string) => [...k].filter((x) => x === c).length;
        if (!((count("c") === 1 && count("H") + count("V") === 0) || (count("c") === 0 && count("H") === 1 && count("V") === 1 && count("a") === 0))) return at + "what's worked out.";
        const drawn = sideKinds(P);
        if ([...k].some((x, j) => ("hH".includes(x) && !"hH".includes(drawn[j])) || ("vV".includes(x) && !"vV".includes(drawn[j])))) return at + "a side isn't as it's said.";
      }
      if (pc.vanes !== undefined) return at + "only a square bend has vanes.";
    }
    if (pc.kind === "box" && pc.vanes !== undefined) return at + "only a square bend has vanes.";
    if (pc.kind === "elbow") {
      if (!(typeof p.R === "number" && Number.isInteger(p.R) && p.R >= 0 && p.R <= 4000)) return at + "R must be 0 to 4000 mm.";
      if (pc.vanes !== undefined && (!VANES.has(pc.vanes as string) || p.R !== 0)) return at + "a square bend's vanes, with no heel radius.";
      const [L, H, R, A, B] = [p.L, p.H, p.R, p.A, p.B] as number[];
      for (const [k, t] of [["A", A], ["B", B]] as const) if (!(typeof t === "number" && Number.isInteger(t) && t >= 0)) return at + `${k} must be 0 or more mm.`;
      if (A >= L || B >= H) return at + "the throat can't be the whole length or height.";
      if (R > H || R > L) return at + "the heel can't be more than the height or length.";
      if (R > Math.max(L - A, H - B)) return at + "the heel can't cut into the throat.";
    }
    /* a transition: its straights 0 or more and a taper left between them, the right end placed within a sheet */
    if (pc.kind === "box" && p.C0 !== undefined) {
      const int = (x: unknown, lo: number) => typeof x === "number" && Number.isInteger(x) && x >= lo && x <= 4000;
      for (const k of ["C0", "C1"]) if (!int(p[k], 0)) return at + `${k} must be 0 to 4000 mm.`;
      for (const k of ["Y", "Z"]) if (!int(p[k], -4000)) return at + `${k} must be within 4000 mm.`;
      if ((p.W as number) - (p.C0 as number) - (p.C1 as number) < 10) return at + "the straights leave no taper.";
    }
    if (!isObj(pc.ends)) return at + "no ends.";
    /* an end is one of a piece's own: a side of a piece drawn by hand by its number, else none */
    const endKey = (k: unknown) => typeof k === "string" && pc.kind !== "drawn" && (def ? k in def.ends : pc.kind === "own" ? k === "front" || k === "back" || (SIDE.test(k) && Number(k.slice(1)) < sides) : END_KEYS.has(k));
    for (const [k, e] of Object.entries(pc.ends)) if (!endKey(k) || !ENDS.has(e as string)) return at + "an end isn't one of the terms.";
    if (!isObj(pc.turn)) return at + "no turnouts.";
    for (const [k, t] of Object.entries(pc.turn)) if (!endKey(k) || !(typeof t === "number" && t > 0 && t <= 100)) return at + "a turnout must be 1 to 100 mm.";
    if (!isObj(pc.ins)) return at + "no insulation.";
    const ins = pc.ins as Record<string, unknown>;
    if (!(typeof ins.mm === "number" && ins.mm >= 0 && ins.mm <= 100)) return at + "insulation must be 0 to 100 mm.";
    if (!(ins.type === null || ins.type === "Rubber" || ins.type === "Fibreglass")) return at + "insulation kind.";
    if (!(ins.at === null || ins.at === "in" || ins.at === "out" || ins.at === "none")) return at + "insulation place.";
    if (!(Number.isInteger(pc.qty) && (pc.qty as number) >= 1 && (pc.qty as number) <= 999)) return at + "quantity must be 1 to 999.";
    if (!(pc.gauge === null || (str(pc.gauge, 8) && /^\d(\.\d{1,2})?$/.test(pc.gauge as string)))) return at + "gauge.";
    if (!str(pc.note, 1000)) return at + "note too long.";
    if (!Array.isArray(pc.spig) || pc.spig.length > 12) return at + "spigots.";
    if (pc.kind !== "box" && pc.kind !== "own" && pc.spig.length) return at + "only a box or a drawn piece has spigots.";
    /* a spigot sits on a box's face, or on a side of a piece drawn by hand */
    const spigFace = (f: unknown) => typeof f === "string" && (pc.kind === "own" ? SIDE.test(f) && Number(f.slice(1)) < sides : FACES.has(f));
    for (const s of pc.spig) {
      if (!isObj(s) || !spigFace(s.face) || !size(s.d) || !size(s.len)) return at + "a spigot.";
      if (!(s.inch === null || (Number.isInteger(s.inch) && (s.inch as number) > 0 && (s.inch as number) <= 40))) return at + "a spigot's inches.";
      for (const k of ["x", "y"]) if (s[k] !== undefined && !(typeof s[k] === "number" && Number.isFinite(s[k]) && (s[k] as number) >= 0 && (s[k] as number) <= 4000)) return at + "where a spigot sits.";
    }
    if (!Array.isArray(pc.unset) || !pc.unset.every((t) => TAGS.has(t as string) || (typeof t === "string" && SIDE_TAG.test(t) && Number(SIDE_TAG.exec(t)![1]) < sides))) return at + "unset sizes.";
    if (!isObj(pc.checks) || Object.keys(pc.checks).length > 10) return at + "checks.";
    for (const c of Object.values(pc.checks)) {
      if (!isObj(c) || !str(c.row, 80) || !str(c.q, 400) || !(c.a === null || str(c.a, 20)) || !Array.isArray(c.opts) || c.opts.length > 5) return at + "a check.";
    }
    if (pc.names !== undefined && !isObj(pc.names)) return at + "names.";
    if (pc.joins !== undefined) {
      if (!Array.isArray(pc.joins) || pc.joins.length > 8) return at + "joins.";
      for (const j of pc.joins) if (!isObj(j) || !endKey(j.end) || !(END_KEYS.has(j.toEnd as string) || SIDE.test(j.toEnd as string)) || !(Number.isInteger(j.to) && (j.to as number) >= 1 && (j.to as number) <= MAX_PIECES)) return at + "a join.";
    }
  }
  return null;
}
export const asPieces = (v: unknown) => v as Piece[];
