/* ROOMS FROM TIFF'S READING (20 October; the boards flow-rooms and
   flow-adjust at https://claude.ai/artifact/ST5TfR7UjifF9S81ZnTkFo). What the
   Rooms page offers once a floor has its scale: every space she read on it,
   placed on the floor, the ones an air conditioner usually serves ticked
   (Isaac, 20 October: "ticked"), each with its glass and where it faces.
   Nothing becomes a room until the person presses Done; then each kept one
   is a Studio room like one drawn by hand, its load the Studio's own.

   Pure. A sheet's points are its own pixels; on the floor they sit at the
   sheet's place, which is what a room drawn on that sheet uses too. */

import { newId, type DesignObject, type Floor, type Point } from "./document";
import { isAxisAlignedRect, polygonArea } from "./geometry";
import type { GlazingLevel, Orientation } from "./loads";
import type { ReadOpening, ReadSpace, SheetReading } from "./reading";
import { livedIn } from "./lived-in";

export type Suggestion = {
  key: string;
  name: string;
  kind: ReadSpace["kind"];
  /** on the floor, world units */
  points: Point[];
  keep: boolean;
  /** what the plan says that the reading doesn't account for, in words */
  notes: string[];
  /** the glass read as this room's, for its glazing and its facing: its
      windows and its glazed doors */
  windows: ReadOpening[];
  /** every outside opening read as this room's, on its sheet, for its
      outside walls */
  openings?: ReadOpening[];
};

/* The spaces an air conditioner usually serves come ticked; wet rooms,
   cupboards, halls, stairs and outside come unticked (lived-in.ts). */
export const servedByDefault = (s: Pick<ReadSpace, "kind" | "name">) => s.kind === "room" && livedIn(s.name);

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

/* An outside door this wide is a slider or a stacker: glass, as a window is.
   A garage's is a roller door, and a garage is never glass. */
const GLAZED_DOOR_MM = 1500;

/** The openings that bring sun into a space: its windows, and its outside
    doors wide enough to be glass. */
export const glassOf = (s: Pick<ReadSpace, "kind">, o: ReadOpening) =>
  o.kind === "window" || (o.kind === "door" && o.external && o.widthMm >= GLAZED_DOOR_MM && s.kind !== "garage");

/** Every space she read on a floor, placed on it, outside spaces, voids and stairs left out; a room staying as it is comes in as any room. */
export function suggestionsFor(floor: Pick<Floor, "plans">, sheets: SheetReading[]): Suggestion[] {
  const out: Suggestion[] = [];
  for (const r of sheets) {
    const sheet = floor.plans.find((p) => p.id === r.sheetId);
    if (!sheet) continue;
    const at = (p: Point) => ({ x: sheet.x + p.x, y: sheet.y + p.y });
    for (const [i, s] of r.spaces.entries()) {
      /* a room that stays as it is is still a room of the house: an alterations
         set marks its old front rooms existing, and the design lost them (3581,
         30 November 2026: Living and Dining, "didnt pick up rooms") */
      if (s.outline.length < 3 || ["void", "notch", "outdoor", "stair"].includes(s.kind)) continue;
      const notes = r.flags.filter((f) => f.kind === "label_inside" && f.room === s.name).map((f) => `"${f.text}" is written inside ${s.name}: a space of its own?`);
      out.push({
        /* its sheet and its place in her read: the same every time it's asked */
        key: `${r.sheetId}:${i}`,
        name: s.name,
        kind: s.kind,
        points: s.outline.map(at),
        keep: servedByDefault(s),
        notes,
        windows: r.openings.filter((o) => norm(o.room) === norm(s.name) && glassOf(s, o)),
        openings: r.openings.filter((o) => norm(o.room) === norm(s.name) && o.external && o.kind !== "skylight"),
      });
    }
  }
  return out;
}

/* A window's glass is its width by this height when nothing gives its
   height; the set's schedule does, by its mark (schedule.ts). A glazed
   door's is a door's height: a slider or a stacker runs from the floor to
   its head, and at a window's 1.2 m its glass came out at half or less
   (Isaac's job 3570, 24 November 2026: with its nine glazed doors and its
   windows at 1.2 m the house read 158 kW, at their scheduled heights 178). */
const WINDOW_HEIGHT_M = 1.2;
const GLAZED_DOOR_HEIGHT_M = 2.1;

/** A room's glass as read, and its outside openings: its kind, for a garage's doors. */
type Glass = Pick<Suggestion, "windows"> & Partial<Pick<Suggestion, "openings" | "kind">>;

/* a width is read only where the plan or its schedule writes one: 0 is none read */
const unread = (o: ReadOpening) => !(o.widthMm > 0);

/** The openings whose glass isn't known: a window of no width read, and an
    outside door of none, which may be a slider (a garage's is a roller door). */
const glassUnread = (s: Glass) => [...s.windows.filter(unread), ...(s.kind === "garage" ? [] : (s.openings ?? []).filter((o) => o.kind === "door" && unread(o)))];

/** The glass read for a room, in m²: each window's width by its scheduled
    height, else 1.2 m, and a glazed door's by its own, else 2.1 m. Null
    where a window's width, or an outside door's, isn't read: how much glass
    it has isn't known. */
export const glassM2 = (s: Glass): number | null =>
  glassUnread(s).length
    ? null
    : s.windows.reduce((t, w) => t + (w.widthMm / 1000) * (w.heightMm && w.heightMm > 0 ? w.heightMm / 1000 : w.kind === "door" ? GLAZED_DOOR_HEIGHT_M : WINDOW_HEIGHT_M), 0);

/** The glazing level from glass over floor area, by the fixed cut-offs
    (Isaac left it to the most reliable answer, 20 October): under 15% low,
    15 to 30% moderate, over 30% high. Undefined when there's no floor area
    to judge by, or the glass isn't known. */
export function glazingFor(areaM2: number, glass: number | null): GlazingLevel | undefined {
  if (!(areaM2 > 0) || glass == null) return undefined;
  const r = glass / areaM2;
  return r < 0.15 ? "low" : r <= 0.3 ? "moderate" : "high";
}

const FACES = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"] as const;

/** The way the room faces: the external wall with the most glass. Where a
    width isn't read, which way has the most isn't known: it faces a way
    only when all its glass, and every outside door that may be, faces it. */
export function orientationFor(s: Glass): Orientation | undefined {
  const face = (o: ReadOpening) => {
    const f = o.facing.toUpperCase().trim();
    return o.external && (FACES as readonly string[]).includes(f) ? f : null;
  };
  const glass = s.windows.filter(face);
  const unsure = glassUnread(s).filter(face);
  if (unsure.length) {
    const ways = new Set([...glass, ...unsure].map(face));
    return glass.length && ways.size === 1 ? (face(glass[0]) as Orientation) : undefined;
  }
  const by = new Map<string, number>();
  for (const w of glass) {
    const f = face(w)!;
    by.set(f, (by.get(f) ?? 0) + w.widthMm);
  }
  let best: string | undefined;
  for (const [f, mm] of by) if (!best || mm > by.get(best)!) best = f;
  return best as Orientation | undefined;
}

/* ── Join with: a room and its robe as one zone ── */

/** Two outlines as one, across the wall between them: the shared walls'
    gap (up to `wall` units) is closed and the outline traced round both.
    Rooms that don't touch, or have a slanted wall, come back as the hull
    round both, which still contains them. */
export function joinOutlines(a: Point[], b: Point[], wall: number): Point[] {
  const all = [...a, ...b];
  const slanted = (poly: Point[]) => poly.some((p, i) => {
    const q = poly[(i + 1) % poly.length];
    return Math.abs(p.x - q.x) > 1 && Math.abs(p.y - q.y) > 1;
  });
  if (slanted(a) || slanted(b)) return hull(all);
  /* one value per wall line: coordinates within a wall's width are the same line */
  const snap = (vals: number[]) => {
    const sorted = [...new Set(vals)].sort((x, y) => x - y);
    const groups: number[][] = [];
    for (const v of sorted) {
      const g = groups[groups.length - 1];
      if (g && v - g[g.length - 1] <= wall) g.push(v);
      else groups.push([v]);
    }
    const to = new Map<number, number>();
    for (const g of groups) for (const v of g) to.set(v, g.reduce((s, x) => s + x, 0) / g.length);
    return to;
  };
  const sx = snap(all.map((p) => p.x));
  const sy = snap(all.map((p) => p.y));
  const fit = (poly: Point[]) => poly.map((p) => ({ x: sx.get(p.x)!, y: sy.get(p.y)! }));
  const pa = fit(a);
  const pb = fit(b);
  const xs = [...new Set([...sx.values()])].sort((x, y) => x - y);
  const ys = [...new Set([...sy.values()])].sort((x, y) => x - y);
  const filled = (i: number, j: number) => {
    const c = { x: (xs[i] + xs[i + 1]) / 2, y: (ys[j] + ys[j + 1]) / 2 };
    return within(c, pa) || within(c, pb);
  };
  /* the outline: every cell edge with a filled cell on one side only, chained */
  const edges = new Map<string, Point>();
  const key = (p: Point) => `${p.x},${p.y}`;
  const add = (from: Point, to: Point) => edges.set(key(from), to);
  for (let i = 0; i < xs.length - 1; i++) {
    for (let j = 0; j < ys.length - 1; j++) {
      if (!filled(i, j)) continue;
      const [x0, x1, y0, y1] = [xs[i], xs[i + 1], ys[j], ys[j + 1]];
      if (j === 0 || !filled(i, j - 1)) add({ x: x0, y: y0 }, { x: x1, y: y0 });
      if (i === xs.length - 2 || !filled(i + 1, j)) add({ x: x1, y: y0 }, { x: x1, y: y1 });
      if (j === ys.length - 2 || !filled(i, j + 1)) add({ x: x1, y: y1 }, { x: x0, y: y1 });
      if (i === 0 || !filled(i - 1, j)) add({ x: x0, y: y1 }, { x: x0, y: y0 });
    }
  }
  if (edges.size === 0) return hull(all);
  const start = edges.keys().next().value!;
  const ring: Point[] = [];
  let at = start;
  for (let n = 0; n <= edges.size; n++) {
    const [x, y] = at.split(",").map(Number);
    ring.push({ x, y });
    const next = edges.get(at);
    if (!next) return hull(all);
    at = key(next);
    if (at === start) break;
  }
  /* two rooms that don't meet trace two rings: the first ring isn't all of it */
  if (ring.length < edges.size) return hull(all);
  return dropStraight(ring);
}

function within(p: Point, poly: Point[]): boolean {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) c = !c;
  }
  return c;
}

function dropStraight(ring: Point[]): Point[] {
  return ring.filter((p, i) => {
    const a = ring[(i - 1 + ring.length) % ring.length];
    const b = ring[(i + 1) % ring.length];
    return !((a.x === p.x && p.x === b.x) || (a.y === p.y && p.y === b.y));
  });
}

function hull(points: Point[]): Point[] {
  const p = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  const cross = (o: Point, a: Point, b: Point) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lower: Point[] = [];
  for (const q of p) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop();
    lower.push(q);
  }
  const upper: Point[] = [];
  for (const q of [...p].reverse()) {
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop();
    upper.push(q);
  }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

/** One kept suggestion as a Studio room: named as she read it (or as it was
    renamed), its load inputs from what she read, numbered like the rest.
    `roomAbove`: another floor sits over this one, so no roof takes heat. */
export function roomFrom(s: Suggestion, floorId: string, mmPerUnit: number, roomAbove: boolean): DesignObject {
  const areaM2 = (polygonArea(s.points) * mmPerUnit * mmPerUnit) / 1e6;
  const glazing = glazingFor(areaM2, glassM2(s));
  const orientation = orientationFor(s);
  const external = s.windows.some((w) => w.external);
  return {
    id: newId("obj"),
    type: "room",
    systemId: null,
    floorId,
    geometry: { kind: "polygon", points: s.points.map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) })) },
    plane: "room",
    props: {
      name: s.name,
      externalWalls: [],
      hasExternalWalls: external,
      ...(glazing ? { glazing } : {}),
      ...(orientation ? { orientation } : {}),
      ...(roomAbove ? { roomAbove: true } : {}),
      ...(isAxisAlignedRect(s.points, 1) ? { shape: "rect" } : {}),
      fromReading: true,
    },
  };
}
