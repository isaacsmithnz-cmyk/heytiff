/* The standard pieces that are a shape of their own: bends on a radius or at an angle, offsets, tees, branches, a
   shoe, a round spigot, a rectangular to round. Each is its outline as you look at it from the side, drawn from a few
   sizes, and how deep it is; the names and the usual sizes are the Australian duct spec's (BIM-MEPAUS 2020, plates
   201 to 210). Framework free: the same file is copied into the phone app. */
import type { End, EndKey, FormShape, FormSizes, Tag } from "./types";

type V2 = [number, number];
/** One line of the outline, from its point to the next: an open end, part of a curve, or a wall. */
export type Edge = { p: V2; end?: EndKey; smooth?: boolean; t?: Tag };
export type FormDim = { a: V2; b: V2; off: V2; t: Tag };
export type FormDef = {
  name: string;
  g: string;
  /** Its sizes as a new one is drawn. */
  p: FormSizes;
  /** The sizes blank on a new one, to give. */
  ask: Tag[];
  lines: Partial<Record<Tag, [string, string]>>;
  ends: Partial<Record<EndKey, End>>;
  /** Each end's own size across; the other way it is the depth. */
  across: Partial<Record<EndKey, Tag>>;
  /** The size that is how deep it is, front to back. */
  depth: Tag;
  /** The end it meets another piece with. */
  first?: EndKey;
  /** A size in degrees, not mm. */
  deg?: Tag;
  /** The width its inside radius is half of, 150 at least, till the radius is given its own. */
  rOf?: Tag;
  /** Why no shape can take these sizes, in words; null when one can. */
  bad(p: Req): string | null;
  outline(p: Req): Edge[];
  dims(p: Req): FormDim[];
  radius?(p: Req): { c: V2; p: V2; t: Tag };
  /** Drawn as its own solid, not its outline pushed back: the rectangular to round. */
  round?: boolean;
};
type Req = Required<FormSizes>;

const EXT = 25;
const rad = (deg: number) => (deg * Math.PI) / 180;
/** A curve's points from angle a0 to a1 about c, the last left for the next line to start. */
function arc(c: V2, r: number, a0: number, a1: number, n = 12): Edge[] {
  return Array.from({ length: n }, (_, i) => {
    const a = a0 + ((a1 - a0) * i) / n;
    return { p: [c[0] + r * Math.cos(a), c[1] + r * Math.sin(a)] as V2, smooth: true };
  });
}
const at = (c: V2, r: number, a: number): V2 => [c[0] + r * Math.cos(a), c[1] + r * Math.sin(a)];
/** Half the width, 150 at least: the spec's inside radius. */
export const autoR = (w: number) => Math.max(150, Math.round(w / 2));
const small = (p: Req, ts: Tag[], lines: FormDef["lines"]) => {
  const t = ts.find((x) => !((p as Record<string, number>)[x] >= 10));
  return t ? `${lines[t]?.[0] ?? t} needs 10 at least.` : null;
};

const radiusBend: FormDef = {
  name: "Radius bend", g: "Bends",
  p: { W: 300, E: 400, R: 200, T: 90 }, ask: ["E", "W"],
  lines: { E: ["Across", "The way it turns"], W: ["Deep", "Front to back"], R: ["Inside radius", "Half the width unless given"], T: ["Angle", "How far it turns"] },
  ends: { bottom: "TDF", side: "TDF" }, across: { bottom: "E", side: "E" }, depth: "W", first: "bottom", deg: "T", rOf: "E",
  bad: (p) => small(p, ["E", "W"], radiusBend.lines) ?? (p.R < 0 ? "Give the inside radius 0 or more." : p.T < 15 || p.T > 135 ? "A radius bend turns 15 to 135 degrees." : null),
  outline(p) {
    const o: V2 = [p.E + p.R, EXT], th = rad(p.T), end = Math.PI - th;
    const d: V2 = [Math.sin(end), -Math.cos(end)];
    const pt = at(o, p.R, end), ph = at(o, p.R + p.E, end);
    return [
      { p: [0, 0], end: "bottom", t: "E" }, { p: [p.E, 0] },
      ...(p.R > 0.5 ? arc(o, p.R, Math.PI, end) : [{ p: [p.E, EXT] as V2 }]),
      { p: pt }, { p: [pt[0] + d[0] * EXT, pt[1] + d[1] * EXT], end: "side", t: "E" }, { p: [ph[0] + d[0] * EXT, ph[1] + d[1] * EXT] },
      ...arc(o, p.R + p.E, end, Math.PI), { p: [0, EXT] },
    ];
  },
  dims: (p) => [{ a: [0, 0], b: [p.E, 0], off: [0, 1], t: "E" }],
  radius: (p) => ({ c: [p.E + p.R, -EXT], p: at([p.E + p.R, -EXT], p.R, -(Math.PI - rad(p.T) / 2)), t: "R" }),
};

const mitreBend: FormDef = {
  name: "Mitre bend", g: "Bends",
  p: { W: 300, E: 400, A: 150, B: 150, T: 45 }, ask: ["E", "W"],
  lines: { E: ["Across", "The way it turns"], W: ["Deep", "Front to back"], A: ["Straight in", "Bottom end to the corner, inside"], B: ["Straight out", "The corner to the side end, inside"], T: ["Angle", "How far it turns"] },
  ends: { bottom: "TDF", side: "TDF" }, across: { bottom: "E", side: "E" }, depth: "W", first: "bottom", deg: "T",
  bad: (p) => small(p, ["E", "W", "A", "B"], mitreBend.lines) ?? (p.T < 15 || p.T > 90 ? "A mitre bend turns 15 to 90 degrees." : null),
  outline(p) {
    const th = rad(p.T), d: V2 = [Math.sin(th), Math.cos(th)], k = p.E * Math.tan(th / 2);
    const tc: V2 = [p.E, p.A], hc: V2 = [0, p.A + k];
    return [
      { p: [0, 0], end: "bottom", t: "E" }, { p: [p.E, 0], t: "A" }, { p: tc, t: "B" },
      { p: [tc[0] + d[0] * p.B, tc[1] + d[1] * p.B], end: "side", t: "E" }, { p: [hc[0] + d[0] * (p.B + k), hc[1] + d[1] * (p.B + k)] }, { p: hc },
    ];
  },
  dims(p) {
    const th = rad(p.T), d: V2 = [Math.sin(th), Math.cos(th)];
    return [
      { a: [0, 0], b: [p.E, 0], off: [0, 1], t: "E" },
      { a: [p.E, 0], b: [p.E, -p.A], off: [1, 0], t: "A" },
      { a: [p.E, -p.A], b: [p.E + d[0] * p.B, -(p.A + d[1] * p.B)], off: [Math.cos(th), Math.sin(th)], t: "B" },
    ];
  },
};

/** An S of two equal curves: how far each turns, and its radius on the middle line. */
const ess = (p: Req) => {
  const phi = 2 * Math.atan(p.Y / p.L);
  return { phi, rho: p.L / (2 * Math.sin(phi)) };
};
const radiusOffset: FormDef = {
  name: "Radius offset", g: "Offsets and changes of size",
  p: { W: 300, E: 300, Y: 300, L: 900 }, ask: ["E", "W", "Y", "L"],
  lines: { E: ["Across", "The way it moves over"], W: ["Deep", "Front to back"], Y: ["Offset", "How far it moves over"], L: ["Length", "End to end, three times the offset as a rule"] },
  ends: { left: "TDF", right: "TDF" }, across: { left: "E", right: "E" }, depth: "W", first: "left",
  bad(p) {
    const s = small(p, ["E", "W", "Y", "L"], radiusOffset.lines);
    if (s) return s;
    const { phi, rho } = ess(p);
    if (phi > Math.PI / 2 - 0.01) return "Too short for the offset. Make it longer.";
    return rho - p.E / 2 < 10 ? "Too sharp for its width. Make it longer, or the offset smaller." : null;
  },
  outline(p) {
    const { phi, rho } = ess(p), h = p.E / 2;
    const c1: V2 = [0, h + rho], c2: V2 = [p.L, h + p.Y - rho];
    return [
      ...arc(c1, rho + h, -Math.PI / 2, -Math.PI / 2 + phi, 8), ...arc(c2, rho - h, Math.PI / 2 + phi, Math.PI / 2, 8),
      { p: [p.L, p.Y], end: "right", t: "E" },
      ...arc(c2, rho + h, Math.PI / 2, Math.PI / 2 + phi, 8), ...arc(c1, rho - h, -Math.PI / 2 + phi, -Math.PI / 2, 8),
      { p: [0, p.E], end: "left", t: "E" },
    ];
  },
  dims: (p) => [
    { a: [0, 0], b: [0, -p.E], off: [-1, 0], t: "E" },
    { a: [0, 0], b: [p.L, 0], off: [0, 1], t: "L" },
    { a: [p.L, 0], b: [p.L, -p.Y], off: [1, 0], t: "Y" },
  ],
};

const radiusTee: FormDef = {
  name: "Radius tee", g: "Branches",
  p: { W: 300, E: 500, F: 300, R: 150 }, ask: ["E", "F", "W"],
  lines: { E: ["In, across", "The bottom end"], F: ["Out, across", "Each of the two ends"], W: ["Deep", "Front to back"], R: ["Inside radius", "Half the out end unless given"] },
  ends: { bottom: "TDF", left: "TDF", right: "TDF" }, across: { bottom: "E", left: "F", right: "F" }, depth: "W", first: "bottom", rOf: "F",
  bad: (p) => small(p, ["E", "F", "W", "R"], radiusTee.lines),
  outline(p) {
    const a = p.E / 2, x = a + p.R + EXT, y = EXT + p.R;
    return [
      { p: [-a, 0], end: "bottom", t: "E" }, { p: [a, 0] }, ...arc([a + p.R, EXT], p.R, Math.PI, Math.PI / 2), { p: [a + p.R, y] },
      { p: [x, y], end: "right", t: "F" }, { p: [x, y + p.F] }, { p: [-x, y + p.F], end: "left", t: "F" }, { p: [-x, y] },
      ...arc([-a - p.R, EXT], p.R, Math.PI / 2, 0), { p: [-a, EXT] },
    ];
  },
  dims(p) {
    const a = p.E / 2, x = a + p.R + EXT, y = EXT + p.R;
    return [{ a: [-a, 0], b: [a, 0], off: [0, 1], t: "E" }, { a: [x, -y], b: [x, -(y + p.F)], off: [1, 0], t: "F" }];
  },
  radius: (p) => ({ c: [p.E / 2 + p.R, -EXT], p: at([p.E / 2 + p.R, -EXT], p.R, -Math.PI * 0.75), t: "R" }),
};

const squareTee: FormDef = {
  name: "Square tee", g: "Branches",
  p: { W: 300, E: 500, F: 300, A: 150 }, ask: ["E", "F", "W"],
  lines: { E: ["In, across", "The bottom end"], F: ["Out, across", "Each of the two ends"], W: ["Deep", "Front to back"], A: ["Straights", "Past each corner"] },
  ends: { bottom: "TDF", left: "TDF", right: "TDF" }, across: { bottom: "E", left: "F", right: "F" }, depth: "W", first: "bottom",
  bad: (p) => small(p, ["E", "F", "W", "A"], squareTee.lines),
  outline(p) {
    const a = p.E / 2, x = a + p.A;
    return [
      { p: [-a, 0], end: "bottom", t: "E" }, { p: [a, 0], t: "A" }, { p: [a, p.A], t: "A" }, { p: [x, p.A], end: "right", t: "F" },
      { p: [x, p.A + p.F] }, { p: [-x, p.A + p.F], end: "left", t: "F" }, { p: [-x, p.A] }, { p: [-a, p.A] },
    ];
  },
  dims(p) {
    const a = p.E / 2, x = a + p.A;
    return [{ a: [-a, 0], b: [a, 0], off: [0, 1], t: "E" }, { a: [x, -p.A], b: [x, -(p.A + p.F)], off: [1, 0], t: "F" }, { a: [a, -p.A], b: [x, -p.A], off: [0, 1], t: "A" }];
  },
};

const LEG = 100;
const trouser: FormDef = {
  name: "Trouser", g: "Branches",
  p: { W: 300, E: 600, F: 300, Z: 200, L: 625 }, ask: ["E", "F", "W"],
  lines: { E: ["In, across", "The bottom end"], F: ["Out, across", "Each of the two ends"], W: ["Deep", "Front to back"], Z: ["Between the outs", "The gap"], L: ["Length", "End to end"] },
  ends: { bottom: "TDF", left: "TDF", right: "TDF" }, across: { bottom: "E", left: "F", right: "F" }, depth: "W", first: "bottom",
  bad: (p) => small(p, ["E", "F", "W", "Z"], trouser.lines) ?? (p.L < 2 * LEG + 100 ? `Give it ${2 * LEG + 100} long at least.` : null),
  outline(p) {
    const a = p.E / 2, i = p.Z / 2, o = i + p.F, top = p.L - LEG;
    /* the inside of each leg runs with its outside, down to where the two meet */
    const vx = o - a, vy = top - LEG;
    const cy = Math.min(top - 50, Math.max(LEG + 50, vx > 1 ? top - (i * vy) / vx : top - i));
    return [
      { p: [-a, 0], end: "bottom", t: "E" }, { p: [a, 0] }, { p: [a, LEG] }, { p: [o, top] }, { p: [o, p.L], end: "right", t: "F" }, { p: [i, p.L] }, { p: [i, top] },
      { p: [0, cy] }, { p: [-i, top] }, { p: [-i, p.L], end: "left", t: "F" }, { p: [-o, p.L] }, { p: [-o, top] }, { p: [-a, LEG] },
    ];
  },
  dims(p) {
    const a = p.E / 2, i = p.Z / 2, o = i + p.F;
    return [
      { a: [-a, 0], b: [a, 0], off: [0, 1], t: "E" }, { a: [i, -p.L], b: [o, -p.L], off: [0, -1], t: "F" }, { a: [-i, -p.L], b: [i, -p.L], off: [0, -1], t: "Z" },
      { a: [-Math.max(a, o), 0], b: [-Math.max(a, o), -p.L], off: [-1, 0], t: "L" },
    ];
  },
};

/** Where a curved branch's outside meets the duct's top, along it. */
const heelAt = (p: Req) => p.Z + Math.sqrt((p.R + p.F) ** 2 - p.R ** 2);
const radiusBranch: FormDef = {
  name: "Radius side branch", g: "Branches",
  p: { W: 300, E: 400, L: 800, F: 300, R: 150, Z: 200 }, ask: ["E", "F", "W", "L"],
  lines: { E: ["Duct, across", "Both its ends"], L: ["Length", "The duct, end to end"], F: ["Branch, across", "Its end"], W: ["Deep", "Front to back"], R: ["Inside radius", "Half the branch unless given"], Z: ["To the branch", "From the left end"] },
  ends: { left: "TDF", right: "TDF", top: "TDF" }, across: { left: "E", right: "E", top: "F" }, depth: "W", first: "left", rOf: "F",
  bad: (p) => small(p, ["E", "F", "W", "R", "Z"], radiusBranch.lines) ?? (p.L < heelAt(p) + EXT ? `The branch needs ${Math.ceil((heelAt(p) + EXT) / 5) * 5} of duct. Make it longer.` : null),
  outline(p) {
    const c: V2 = [p.Z, p.E + p.R], y = p.E + p.R;
    return [
      { p: [0, 0] }, { p: [p.L, 0], end: "right", t: "E" }, { p: [p.L, p.E] },
      ...arc(c, p.R + p.F, Math.asin(-p.R / (p.R + p.F)), 0), { p: [p.Z + p.R + p.F, y] }, { p: [p.Z + p.R + p.F, y + EXT], end: "top", t: "F" }, { p: [p.Z + p.R, y + EXT] },
      ...arc(c, p.R, 0, -Math.PI / 2), { p: [p.Z, p.E] }, { p: [0, p.E], end: "left", t: "E" },
    ];
  },
  dims(p) {
    const y = p.E + p.R + EXT;
    return [
      { a: [0, 0], b: [0, -p.E], off: [-1, 0], t: "E" }, { a: [0, 0], b: [p.L, 0], off: [0, 1], t: "L" },
      { a: [p.Z + p.R, -y], b: [p.Z + p.R + p.F, -y], off: [0, -1], t: "F" }, { a: [0, -p.E], b: [p.Z, -p.E], off: [0, -1], t: "Z" },
    ];
  },
  radius: (p) => ({ c: [p.Z, -(p.E + p.R)], p: at([p.Z, -(p.E + p.R)], p.R, Math.PI / 4), t: "R" }),
};

const squareBranch: FormDef = {
  name: "Square side branch", g: "Branches",
  p: { W: 300, E: 400, L: 800, F: 300, B: 200, A: 150, Z: 200 }, ask: ["E", "F", "W", "L"],
  lines: { E: ["Duct, across", "Both its ends"], L: ["Length", "The duct, end to end"], F: ["Branch, across", "Its end"], W: ["Deep", "Front to back"], B: ["Branch, high", "Off the duct"], A: ["Corner cut", "At 45, on the side the air comes from"], Z: ["To the branch", "From the left end"] },
  ends: { left: "TDF", right: "TDF", top: "TDF" }, across: { left: "E", right: "E", top: "F" }, depth: "W", first: "left",
  bad: (p) => small(p, ["E", "F", "W", "B", "Z"], squareBranch.lines) ?? (p.A < 0 ? "Give the corner cut 0 or more." : p.A > p.B ? "The corner cut is more than the branch is high." : p.L < p.Z + p.A + p.F + EXT ? `The branch needs ${p.Z + p.A + p.F + EXT} of duct. Make it longer.` : null),
  outline(p) {
    const x0 = p.Z + p.A, x1 = x0 + p.F;
    const e: Edge[] = [
      { p: [0, 0] }, { p: [p.L, 0], end: "right", t: "E" }, { p: [p.L, p.E] }, { p: [x1, p.E], t: "B" }, { p: [x1, p.E + p.B], end: "top", t: "F" }, { p: [x0, p.E + p.B] },
      { p: [x0, p.E + p.A] }, { p: [p.Z, p.E] }, { p: [0, p.E], end: "left", t: "E" },
    ];
    /* no straight above a cut as high as the branch, no cut at 0 */
    return e.filter((q, i) => { const n = e[(i + 1) % e.length]; return Math.hypot(n.p[0] - q.p[0], n.p[1] - q.p[1]) > 0.5; });
  },
  dims(p) {
    const x0 = p.Z + p.A, x1 = x0 + p.F;
    return [
      { a: [0, 0], b: [0, -p.E], off: [-1, 0], t: "E" }, { a: [0, 0], b: [p.L, 0], off: [0, 1], t: "L" }, { a: [x0, -(p.E + p.B)], b: [x1, -(p.E + p.B)], off: [0, -1], t: "F" },
      { a: [x1, -p.E], b: [x1, -(p.E + p.B)], off: [1, 0], t: "B" }, { a: [0, -p.E], b: [p.Z, -p.E], off: [0, -1], t: "Z" },
    ];
  },
};

const shoe: FormDef = {
  name: "Shoe", g: "Branches",
  p: { W: 300, F: 300, H: 300, A: 150 }, ask: ["F", "W", "H"],
  lines: { F: ["Across", "Its end"], W: ["Deep", "Front to back"], H: ["High", "Off the duct"], A: ["Splay", "At 45, on the side the air comes from"] },
  ends: { bottom: "Raw", top: "TDF" }, across: { top: "F" }, depth: "W", first: "top",
  bad: (p) => small(p, ["F", "W", "H"], shoe.lines) ?? (p.A < 0 ? "Give the splay 0 or more." : p.A > p.H ? "The splay is more than it is high." : null),
  outline(p) {
    const e: Edge[] = [{ p: [0, 0], end: "bottom" }, { p: [p.F + p.A, 0] }, { p: [p.F, p.A] }, { p: [p.F, p.H], end: "top", t: "F" }, { p: [0, p.H], t: "H" }];
    return e.filter((q, i) => { const n = e[(i + 1) % e.length]; return Math.hypot(n.p[0] - q.p[0], n.p[1] - q.p[1]) > 0.5; });
  },
  dims: (p) => [
    { a: [0, -p.H], b: [p.F, -p.H], off: [0, -1], t: "F" }, { a: [0, 0], b: [0, -p.H], off: [-1, 0], t: "H" },
    ...(p.A > 0.5 ? [{ a: [p.F, 0] as V2, b: [p.F + p.A, 0] as V2, off: [0, 1] as V2, t: "A" as Tag }] : []),
  ],
};

const roundSpigot: FormDef = {
  name: "Round spigot with damper", g: "Ends and spigots",
  p: { W: 300, E: 250, L: 150 }, ask: ["E"],
  lines: { E: ["Across", "Its diameter"], L: ["Length", "End to end"] },
  ends: { front: "Raw", back: "Raw" }, across: { front: "E", back: "E" }, depth: "L",
  bad: (p) => small(p, ["E", "L"], roundSpigot.lines),
  outline: (p) => arc([p.E / 2, p.E / 2], p.E / 2, 0, 2 * Math.PI, 28),
  dims: (p) => [{ a: [0, 0], b: [p.E, 0], off: [0, 1], t: "E" }],
};

export const COLLAR = 60;
const rectRound: FormDef = {
  name: "Rectangular to round", g: "Offsets and changes of size",
  p: { W: 400, E: 300, R: 250, L: 350 }, ask: ["W", "E", "R"],
  lines: { W: ["Deep", "The square end, front to back"], E: ["High", "The square end"], R: ["Round", "Its diameter"], L: ["Length", "The square end to the collar"] },
  ends: { left: "TDF", right: "Raw" }, across: { left: "E", right: "R" }, depth: "W", first: "left", round: true,
  bad: (p) => small(p, ["W", "E", "R", "L"], rectRound.lines),
  /* its side: the square end, in to the round, and the collar */
  outline(p) {
    const y0 = (p.E - p.R) / 2;
    return [{ p: [0, 0] }, { p: [p.L, y0] }, { p: [p.L + COLLAR, y0], end: "right", t: "R" }, { p: [p.L + COLLAR, y0 + p.R] }, { p: [p.L, y0 + p.R] }, { p: [0, p.E], end: "left", t: "E" }];
  },
  dims(p) {
    const y0 = (p.E - p.R) / 2;
    return [{ a: [0, 0], b: [0, -p.E], off: [-1, 0], t: "E" }, { a: [0, Math.min(0, -y0)], b: [p.L, Math.min(0, -y0)], off: [0, 1], t: "L" }, { a: [p.L + COLLAR, -y0], b: [p.L + COLLAR, -(y0 + p.R)], off: [1, 0], t: "R" }];
  },
};

export const FORMS: Record<FormShape, FormDef> = {
  "radius-bend": radiusBend,
  "mitre-bend": mitreBend,
  "radius-offset": radiusOffset,
  "rect-round": rectRound,
  "radius-tee": radiusTee,
  "square-tee": squareTee,
  trouser,
  "radius-branch": radiusBranch,
  "square-branch": squareBranch,
  shoe,
  "round-spigot": roundSpigot,
};
/** Every size a shape draws from, its own given ones over the kind's. */
export const formP = (shape: FormShape, p: FormSizes): Req => ({ E: 0, F: 0, R: 0, L: 0, H: 0, A: 0, B: 0, T: 0, Y: 0, Z: 0, ...FORMS[shape].p, ...p }) as Req;
