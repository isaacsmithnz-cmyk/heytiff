/* What a saved drawing may hold. The phone sends the whole list of pieces on each save;
   anything outside these bounds is refused rather than stored. Framework free (copied to the phone). */
import type { Piece } from "./types";

export const MAX_PIECES = 60;
const ENDS = new Set(["TDF", "Raw", "Turnout", "Turn-in", "Slide", "Swage", "Closed"]);
const END_KEYS = new Set(["bottom", "side", "front", "back", "left", "right", "top"]);
const FACES = new Set(["back", "front", "top", "left", "right"]);
const TAGS = new Set(["W", "L", "H", "R", "S", "A", "B", "E", "F", "D0", "D1", "H0", "H1", "C0", "C1", "T", "Y", "YU", "Z", "ZU"]);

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
    if (pc.kind !== "elbow" && pc.kind !== "box") return at + "unknown kind.";
    if (!str(pc.name, 80) || !(pc.name as string).trim()) return at + "needs a name.";
    if (!isObj(pc.p)) return at + "no sizes.";
    const p = pc.p as Record<string, unknown>;
    const keys = pc.kind === "elbow" ? ["W", "L", "H", "R"] : ["W", "D0", "D1", "H0", "H1"];
    for (const k of keys) if (!size(p[k])) return at + `${k} must be 1 to 4000 mm.`;
    if (pc.kind === "elbow") {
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
    for (const [k, e] of Object.entries(pc.ends)) if (!END_KEYS.has(k) || !ENDS.has(e as string)) return at + "an end isn't one of the terms.";
    if (!isObj(pc.turn)) return at + "no turnouts.";
    for (const [k, t] of Object.entries(pc.turn)) if (!END_KEYS.has(k) || !(typeof t === "number" && t > 0 && t <= 100)) return at + "a turnout must be 1 to 100 mm.";
    if (!isObj(pc.ins)) return at + "no insulation.";
    const ins = pc.ins as Record<string, unknown>;
    if (!(typeof ins.mm === "number" && ins.mm >= 0 && ins.mm <= 100)) return at + "insulation must be 0 to 100 mm.";
    if (!(ins.type === null || ins.type === "Rubber" || ins.type === "Fibreglass")) return at + "insulation kind.";
    if (!(ins.at === null || ins.at === "in" || ins.at === "out" || ins.at === "none")) return at + "insulation place.";
    if (!(Number.isInteger(pc.qty) && (pc.qty as number) >= 1 && (pc.qty as number) <= 999)) return at + "quantity must be 1 to 999.";
    if (!(pc.gauge === null || (str(pc.gauge, 8) && /^\d(\.\d{1,2})?$/.test(pc.gauge as string)))) return at + "gauge.";
    if (!str(pc.note, 1000)) return at + "note too long.";
    if (!Array.isArray(pc.spig) || pc.spig.length > 12) return at + "spigots.";
    if (pc.kind === "elbow" && pc.spig.length) return at + "an elbow has no spigots.";
    for (const s of pc.spig) {
      if (!isObj(s) || !FACES.has(s.face as string) || !size(s.d) || !size(s.len)) return at + "a spigot.";
      if (!(s.inch === null || (Number.isInteger(s.inch) && (s.inch as number) > 0 && (s.inch as number) <= 40))) return at + "a spigot's inches.";
      for (const k of ["x", "y"]) if (s[k] !== undefined && !(typeof s[k] === "number" && Number.isFinite(s[k]) && (s[k] as number) >= 0 && (s[k] as number) <= 4000)) return at + "where a spigot sits.";
    }
    if (!Array.isArray(pc.unset) || !pc.unset.every((t) => TAGS.has(t as string))) return at + "unset sizes.";
    if (!isObj(pc.checks) || Object.keys(pc.checks).length > 10) return at + "checks.";
    for (const c of Object.values(pc.checks)) {
      if (!isObj(c) || !str(c.row, 80) || !str(c.q, 400) || !(c.a === null || str(c.a, 20)) || !Array.isArray(c.opts) || c.opts.length > 5) return at + "a check.";
    }
    if (pc.names !== undefined && !isObj(pc.names)) return at + "names.";
    if (pc.joins !== undefined) {
      if (!Array.isArray(pc.joins) || pc.joins.length > 8) return at + "joins.";
      for (const j of pc.joins) if (!isObj(j) || !END_KEYS.has(j.end as string) || !END_KEYS.has(j.toEnd as string) || !(Number.isInteger(j.to) && (j.to as number) >= 1 && (j.to as number) <= MAX_PIECES)) return at + "a join.";
    }
  }
  return null;
}
export const asPieces = (v: unknown) => v as Piece[];
