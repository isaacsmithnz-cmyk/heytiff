/* ROOMS ON THE PLAN, EDITED WHERE THEY ARE (the next flow, boards 3 and 4 of
   the Studio rework mocks, https://claude.ai/artifact/Dohqw25XUuCwkHYcxLeWTU).
   A picked room shows its corners: drag one, pull a new one out of a wall's
   middle, Delete the picked one. Two rooms picked together join as one.
   What Tiff read and nobody has kept yet stays on the floor as "found", one
   press from a room, and a kept one takes its outside walls from the windows
   and doors she read on them, so the wall marks, the facing and the load all
   start from the plan.

   Pure. Points are world units on the floor, as everywhere in the Studio. */

import { subfloorFromReading } from "./floor-spaces";
import { KEPT_FIELDS, markHand, withValues } from "./building-kept";
import { releaseZones } from "./builder";
import { newId, type DesignDocument, type DesignObject, type Point } from "./document";
import { distToSegment, isAxisAlignedRect, pointInPolygon, polygonArea, polygonCentroid } from "./geometry";
import { allocationsOf, hasAllocations, roomsServed } from "./allocations";
import type { DataPack } from "./packs/schema";
import { proposedScale } from "./plan-set";
import type { ReadOpening } from "./reading";
import { joinOutlines, roomFrom, suggestionsFor, type Suggestion } from "./rooms-from-reading";
import { partsOf } from "./zone-parts";
import { claimZone, zoneIdsOf } from "./zones";

/** A new corner on the wall from corner `edge` to the next, at `at`. */
export function insertCorner(points: Point[], edge: number, at: Point): Point[] {
  const out = [...points];
  out.splice(edge + 1, 0, at);
  return out;
}

/** The outline without corner `index`; null when that would leave under three. */
export function removeCorner(points: Point[], index: number): Point[] | null {
  if (points.length <= 3) return null;
  return points.filter((_, i) => i !== index);
}

/** The outside walls once a corner goes on wall `edge`: that wall is two
    now, both outside if it was, and every wall after it moves up one. */
export function wallsAfterInsert(walls: number[], edge: number): number[] {
  const out = walls.flatMap((w) => (w < edge ? [w] : w === edge ? [w, w + 1] : [w + 1]));
  return [...new Set(out)].sort((a, b) => a - b);
}

/** The outside walls once corner `index` of `n` comes off: the walls either
    side of it are one, outside if either was, and every wall after moves
    down one. */
export function wallsAfterRemove(walls: number[], index: number, n: number): number[] {
  const merged = index === 0 ? n - 2 : index - 1;
  const out = walls.map((w) => (w === index || w === (index - 1 + n) % n ? merged : w > index ? w - 1 : w));
  return [...new Set(out)].sort((a, b) => a - b);
}

/** A changed outline's props: still a rectangle, or a shape of its own now. */
export function shapeAfterEdit(points: Point[]): "rect" | "poly" {
  return points.length === 4 && isAxisAlignedRect(points, 1) ? "rect" : "poly";
}

/** The outline's walls an outside opening sits on: the wall nearest each
    opening's middle, within `reach` world units. */
export function wallsWithOpenings(points: Point[], openings: Pick<ReadOpening, "a" | "b" | "external">[], reach: number): number[] {
  const walls = new Set<number>();
  for (const o of openings) {
    if (!o.external) continue;
    const mid = { x: (o.a.x + o.b.x) / 2, y: (o.a.y + o.b.y) / 2 };
    let best = -1;
    let bestD = reach;
    for (let i = 0; i < points.length; i++) {
      const d = distToSegment(mid, points[i], points[(i + 1) % points.length]);
      if (d <= bestD) {
        best = i;
        bestD = d;
      }
    }
    if (best >= 0) walls.add(best);
  }
  return [...walls].sort((a, b) => a - b);
}

/* An opening up to this far off the outline's line is on that wall: a
   reading traces the inside face, and a window sits in the wall's middle. */
const WALL_REACH_MM = 400;

/** Tiff's rooms on a floor that aren't on the plan: each one's key is its
    sheet and place in her read, so it stays the same from render to render
    and a kept room remembers which one it came from. */
export function foundOn(doc: DesignDocument, floorId: string): Suggestion[] {
  const floor = doc.floors.find((f) => f.id === floorId);
  const sheets = doc.reading?.floors[floorId];
  if (!floor || !sheets?.length) return [];
  /* a joined room holds the keys of every read room it took in */
  /* a room left out is still hers, kept: she never offers it again */
  /* a key names its sheet, so one moved to another building's floor (buildings.ts) is still kept */
  const kept = new Set(
    [...doc.objects, ...(doc.leftOut ?? [])]
      .filter((o) => o.type === "room")
      .flatMap((o) => [o.props.readKey, ...(Array.isArray(o.props.joinedKeys) ? o.props.joinedKeys : [])])
      .filter((k): k is string => typeof k === "string"),
  );
  /* a room kept before rooms remembered their key: matched by name */
  const named = new Set(
    [...doc.objects, ...(doc.leftOut ?? [])]
      .filter((o) => o.type === "room" && (o.floorId === floorId || o.props.readFloor === floorId) && o.props.fromReading === true && o.props.readKey == null)
      .map((o) => norm(String(o.props.name ?? ""))),
  );
  return suggestionsFor(floor, sheets).filter((s) => !kept.has(s.key) && !named.has(norm(s.name)));
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

/** Found rooms on the plan, as Studio rooms: their outside walls marked
    from the openings she read on them. `ids`: the id a found room takes,
    when the caller wants to pick it straight after. */
export function keepFound(doc: DesignDocument, floorId: string, keys: string[], ids: Record<string, string> = {}): DesignDocument {
  const floor = doc.floors.find((f) => f.id === floorId);
  const mm = floor?.scaleMmPerUnit;
  if (!floor || !mm) return doc;
  const want = new Set(keys);
  const sheets = doc.reading?.floors[floorId] ?? [];
  const roomAbove = doc.floors.some((f) => f.level > floor.level);
  const added: DesignObject[] = [];
  for (const s of foundOn(doc, floorId)) {
    if (!want.has(s.key)) continue;
    const room = roomFrom(s, floorId, mm, roomAbove);
    const sheet = sheets.find((r) => s.key.startsWith(`${r.sheetId}:`));
    const plan = floor.plans.find((p) => p.id === sheet?.sheetId);
    const at = (p: Point) => (plan ? { x: plan.x + p.x, y: plan.y + p.y } : p);
    const openings = (s.openings ?? []).map((o) => ({ ...o, a: at(o.a), b: at(o.b) }));
    const walls = room.geometry.kind === "polygon" ? wallsWithOpenings(room.geometry.points, openings, WALL_REACH_MM / mm) : [];
    const height = readHeightOf(doc, floorId, s.name);
    /* what a design set on the room she read, kept on the job's plan: the building's (building-kept.ts) */
    const kept = sheet?.spaces[Number(s.key.slice(sheet.sheetId.length + 1))]?.set;
    const props = {
      ...room.props,
      readKey: s.key,
      externalWalls: walls,
      hasExternalWalls: walls.length > 0 || room.props.hasExternalWalls === true,
      ...(height ? { ceilingHeightM: height.m, heightFrom: height.from } : {}),
    };
    added.push({
      ...room,
      id: ids[s.key] ?? room.id,
      props: kept ? markHand(withValues(props, kept, "the building"), KEPT_FIELDS.filter((f) => kept[f] !== undefined)) : props,
    });
  }
  return added.length ? { ...doc, objects: [...doc.objects, ...added] } : doc;
}

/** A design as it opens from a job's plans: each floor that has no scale
    takes the one its page gives (the printed one, else the one Tiff
    measured off its dimensions), and the rooms inside the house are marked
    from her read, so the rooms and their heat loads are there on open. A
    garage or a carport stays a suggestion, and so does every room of a
    floor with no scale to mark it by (Isaac, 14 November 2026: "Yes" to
    building from https://claude.ai/artifact/61nqwanqUAtQx4iG6AxoYs, where
    3465 opens with its twelve rooms marked and the carport left found). */
export function readyFromPlans(doc: DesignDocument): DesignDocument {
  /* and the subfloor she read, under its lowest floor (floor-spaces.ts) */
  return subfloorFromReading(storeysFromSections(doc.floors.reduce((d, { id }) => readyFloor(d, id), doc)));
}

/** A floor whose plan prints no levels (designFromPlan sets those) is as tall
    as the sections make it: its ceiling height and the floor zone above it
    (3570's level 1 and lower ground print none; the outside study of 22
    November 2026 took them off section A503, and so does her roof read). The
    top floor's zone is none, so it keeps its own. */
export function storeysFromSections(doc: DesignDocument): DesignDocument {
  const levels = doc.reading?.roof?.levels ?? [];
  if (!levels.length) return doc;
  let changed = false;
  const floors = doc.floors.map((f) => {
    if (typeof f.heightM === "number" && f.heightM > 0) return f;
    const l = levels.find((x) => x.floorId === f.id);
    if (!l || !(l.ceilingMm > 0) || !(l.floorZoneMm > 0)) return f;
    const h = Math.round(l.ceilingMm + l.floorZoneMm) / 1000;
    if (h < 2.2 || h > 8) return f;
    changed = true;
    return { ...f, heightM: h };
  });
  return changed ? { ...doc, floors } : doc;
}

/** One floor as a design from a job's plans opens: its scale off the plan
    where it has none, and its rooms inside the house marked. Also a floor a
    plan newly brings in through the Plans dialog (job-plan-floors.ts). */
export function readyFloor(doc: DesignDocument, id: string): DesignDocument {
  let d = doc;
  const floor = d.floors.find((f) => f.id === id);
  if (floor && !floor.scaleMmPerUnit) {
    const scale = proposedScale(d, id);
    if (scale) d = { ...d, floors: d.floors.map((f) => (f.id === id ? { ...f, scaleMmPerUnit: scale.mmPerUnit } : f)) };
  }
  return keepFound(d, id, insideOn(d, id));
}

/** The found rooms inside the house on a floor, by key: all but a garage or a carport. */
const insideOn = (doc: DesignDocument, floorId: string): string[] =>
  foundOn(doc, floorId)
    .filter((s) => s.kind !== "garage")
    .map((s) => s.key);

/** After a change: a floor of a design made from a job's plans that has
    just been given its scale gets its rooms marked, as it would have opened
    had the plan had a scale (the same mock: "The rooms stay grey outlines
    until the scale is measured, then they're marked and sized"). Only a
    floor with no room on it, so a scale measured again marks nothing twice
    and a floor somebody has started on is left to them. */
export function markOnScale(prev: DesignDocument, next: DesignDocument): DesignDocument {
  if (!next.planImport?.jobPlanId) return next;
  let d = next;
  for (const f of next.floors) {
    const was = prev.floors.find((p) => p.id === f.id);
    if (!was || was.scaleMmPerUnit != null || f.scaleMmPerUnit == null) continue;
    if (d.objects.some((o) => o.type === "room" && o.floorId === f.id)) continue;
    d = keepFound(d, f.id, insideOn(d, f.id));
  }
  return d;
}

/** The ceiling height the set gives a room, in metres, and where it says
    so: a raked ceiling read for the room by name, its middle height; else
    its floor's ceiling off the sections. */
export function readHeightOf(doc: DesignDocument, floorId: string, name: string): { m: number; from: string } | null {
  const roof = doc.reading?.roof;
  if (!roof) return null;
  /* where it says so, in a few words: her source is often a paragraph of
     working, the drawing it's off comes first */
  const short = (src: string) => {
    const head = src.split(/[:;(]/)[0].trim();
    return head.length > 40 ? `${head.slice(0, 40).replace(/\s+\S*$/, "")}…` : head;
  };
  const rake = roof.raked.find((r) => r.floorId === floorId && norm(r.room) === norm(name));
  if (rake) return { m: Math.round((rake.lowMm + rake.highMm) / 2) / 1000, from: `raked, ${rake.lowMm / 1000} to ${rake.highMm / 1000} m` };
  const level = roof.levels.find((l) => l.floorId === floorId);
  return level ? { m: level.ceilingMm / 1000, from: short(level.source) || "the sections" } : null;
}

/** Whether two outlines meet: a corner of one on, in, or within `gap` of
    the other. Rooms either side of a wall are `gap` apart, a wall's width. */
export function touches(a: Point[], b: Point[], gap: number): boolean {
  const near = (p: Point, poly: Point[]) =>
    within(p, poly) || poly.some((q, i) => distToSegment(p, q, poly[(i + 1) % poly.length]) <= gap);
  return a.some((p) => near(p, b)) || b.some((p) => near(p, a));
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

/** The rooms picked to join, if they can be: two or more on one floor.
    Rooms that meet are traced round as one across the walls between; rooms
    that don't (a robe across the hall) join too, each keeping its own shape,
    so the hall between stays a hall (the 3570 walk, 10 December 2026). */
export function canJoin(doc: DesignDocument, ids: string[]): boolean {
  const rooms = ids.map((id) => doc.objects.find((o) => o.id === id && o.type === "room"));
  return rooms.length >= 2 && !rooms.some((r) => !r || r.geometry.kind !== "polygon" || r.floorId !== rooms[0]!.floorId);
}

/** why the rooms picked can't join, in a few words, or null when they can */
export function joinRefusal(doc: DesignDocument, ids: string[]): string | null {
  if (ids.length < 2 || canJoin(doc, ids)) return null;
  const floors = new Set(ids.map((id) => doc.objects.find((o) => o.id === id)?.floorId));
  return floors.size > 1 ? (ids.length === 2 ? "These two are on different floors" : "These are on different floors") : null;
}

const signedArea = (pts: Point[]) => pts.reduce((s, p, i) => {
  const q = pts[(i + 1) % pts.length];
  return s + p.x * q.y - q.x * p.y;
}, 0);

/** Two outlines that don't meet as one, each keeping its shape: the first
    walked round to its corner nearest the second, across to the second's
    nearest corner, round the second, and back the same way. The way across
    and back has no width, so nothing between them is taken in. The plan
    draws each part's walls (partsOf), never the way across. */
export function bridgeOutlines(a: Point[], b: Point[]): Point[] {
  const bb = Math.sign(signedArea(a)) === Math.sign(signedArea(b)) ? b : [...b].reverse();
  let best = { i: 0, j: 0, d: Infinity };
  a.forEach((p, i) =>
    bb.forEach((q, j) => {
      const d = (p.x - q.x) ** 2 + (p.y - q.y) ** 2;
      if (d < best.d) best = { i, j, d };
    })
  );
  const { i, j } = best;
  const round = [...bb.slice(j), ...bb.slice(0, j)];
  return [...a.slice(0, i + 1), ...round, bb[j], a[i], ...a.slice(i + 1)];
}

/** Rooms picked together as one, under the first one's name: those that
    meet traced round across the walls between, those that don't joined
    each keeping its shape (bridgeOutlines), what sat in the others now in
    it, and the others off any system that claimed them. */
export function joinRooms(doc: DesignDocument, pack: DataPack | null, ids: string[]): DesignDocument {
  if (!canJoin(doc, ids)) return doc;
  const rooms = ids.map((id) => doc.objects.find((o) => o.id === id && o.type === "room")).filter((o): o is DesignObject => !!o);
  const [first, ...rest] = rooms;
  const floor = doc.floors.find((f) => f.id === first.floorId);
  if (!floor || rest.some((r) => r.floorId !== first.floorId)) return doc;
  const wall = floor.scaleMmPerUnit ? 300 / floor.scaleMmPerUnit : 0;
  const ptsOf = (o: DesignObject) => (o.geometry.kind === "polygon" ? o.geometry.points : []);
  /* the rooms that meet, in groups, each traced as one; the first room's
     group first. A zone joined before from parts that don't meet is taken
     back to its parts, so a room joined to one of them is traced with it */
  const left = rooms.flatMap(partsOf);
  const groups: Point[][] = [];
  while (left.length) {
    const seed = left.shift()!;
    let ring = seed;
    const met = [seed];
    for (let grew = true; grew; ) {
      grew = false;
      for (let k = 0; k < left.length; k++) {
        const p = left[k];
        if (!met.some((m) => touches(p, m, wall))) continue;
        ring = joinOutlines(ring, p, wall);
        met.push(p);
        left.splice(k, 1);
        grew = true;
        break;
      }
    }
    groups.push(ring);
  }
  const points = groups.slice(1).reduce((acc, g) => bridgeOutlines(acc, g), groups[0]);
  const gone = new Set(rest.map((r) => r.id));
  const released = releaseZones(doc, pack, gone);
  const walls = new Set<number>();
  /* the joined outline's outside walls: every wall of it that lay on an
     outside wall of one of the rooms */
  for (const r of rooms) {
    const pts = ptsOf(r);
    const marked = Array.isArray(r.props.externalWalls) ? (r.props.externalWalls as number[]) : [];
    for (const i of marked) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      if (!a || !b) continue;
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const on = wallsWithOpenings(points, [{ a: mid, b: mid, external: true }], wall || 1);
      for (const w of on) walls.add(w);
    }
  }
  return {
    ...released,
    objects: released.objects
      .filter((o) => !gone.has(o.id))
      .map((o) => {
        if (o.id === first.id)
          return {
            ...o,
            geometry: { kind: "polygon" as const, points },
            props: {
              ...o.props,
              shape: shapeAfterEdit(points),
              joinedKeys: rest.flatMap((r) => [r.props.readKey, ...(Array.isArray(r.props.joinedKeys) ? r.props.joinedKeys : [])]).concat(Array.isArray(o.props.joinedKeys) ? o.props.joinedKeys : []).filter((k) => typeof k === "string"),
              externalWalls: [...walls].sort((a, b) => a - b),
              hasExternalWalls: walls.size > 0 || rooms.some((r) => r.props.hasExternalWalls === true),
              parts: groups.length > 1 ? groups : undefined,
            },
          };
        if (typeof o.props.roomId === "string" && gone.has(o.props.roomId)) return { ...o, props: { ...o.props, roomId: first.id } };
        return o;
      }),
  };
}

/** Rooms joined from a system's own zones (Isaac, 30 November 2026: "can
    you also put that button in the system builder", then "both as long as
    they dont clash"): as joinRooms, and the zone they make is on the system
    when any of them was, whichever was ticked first. */
export function joinOnSystem(doc: DesignDocument, pack: DataPack | null, ids: string[], systemId: string): DesignDocument {
  const joined = joinRooms(doc, pack, ids);
  if (joined === doc) return doc;
  const sys = doc.systems.find((s) => s.id === systemId);
  const wasOn = !!sys && ids.some((id) => zoneIdsOf(sys).includes(id));
  return wasOn ? claimZone(joined, systemId, ids[0]) : joined;
}

/* ── a zone split in two ─────────────────────────────────────────────────── */

/** A line drawn across an outline, cutting it in two: the line is taken a
    little past both its ends, so one drawn to the walls (not over them)
    still cuts, and it must cross the outline exactly twice. Null when it
    doesn't, or a piece would be a sliver. */
export function cutOutline(poly: Point[], a: Point, b: Point): [Point[], Point[]] | null {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  if (len === 0 || poly.length < 3) return null;
  const hits: { i: number; at: Point }[] = [];
  poly.forEach((p, i) => {
    const q = poly[(i + 1) % poly.length];
    const ex = q.x - p.x;
    const ey = q.y - p.y;
    const den = dx * ey - dy * ex;
    if (den === 0) return;
    /* t along the edge [0, 1), s along the line, a tenth past each end */
    const t = ((a.x - p.x) * dy - (a.y - p.y) * dx) / -den;
    const s = ((p.x - a.x) * ey - (p.y - a.y) * ex) / den;
    if (t >= 0 && t < 1 && s >= -0.1 && s <= 1.1) hits.push({ i, at: { x: p.x + t * ex, y: p.y + t * ey } });
  });
  if (hits.length !== 2) return null;
  const [h1, h2] = hits[0].i <= hits[1].i ? hits : [hits[1], hits[0]];
  const one = [h1.at, ...poly.slice(h1.i + 1, h2.i + 1), h2.at];
  const two = [h2.at, ...poly.slice(h2.i + 1), ...poly.slice(0, h1.i + 1), h1.at];
  const clean = (pts: Point[]) => pts.filter((p, i) => {
    const q = pts[(i + 1) % pts.length];
    return Math.hypot(p.x - q.x, p.y - q.y) > 1e-6;
  });
  const [c1, c2] = [clean(one), clean(two)];
  const whole = Math.abs(polygonArea(poly));
  if (c1.length < 3 || c2.length < 3 || Math.abs(polygonArea(c1)) < whole * 0.02 || Math.abs(polygonArea(c2)) < whole * 0.02) return null;
  return [c1, c2];
}

/** the two names a zone split in two takes: a name of two rooms
    ("Kitchen/Family", "Kitchen & Family") gives one each, in the order the
    pieces read on the plan (left to right, else top to bottom); any other
    keeps its name on the first, and the second is it with a 2 */
function namesFor(name: string): [string, string] {
  const two = name.split(/\s*(?:\/|&|\band\b|\+)\s*/i).map((x) => x.trim()).filter(Boolean);
  return two.length === 2 ? [two[0], two[1]] : [name, `${name} 2`];
}

/** SPLIT ZONE (the 3570 walk, 10 December 2026: Kitchen/Family was drawn as
    one zone with no way to cut it in two). A line drawn across a zone makes
    it two zones: the first piece keeps the zone (its id, its read, its
    place on every system), the second is a new zone beside it on the same
    systems. Each has its share of the load by its area, as loads come from
    area. Its outside walls stay outside walls. Its units go with the piece
    they stand in; those not placed yet go one to each piece. A zone joined
    from rooms that don't meet isn't split: split the rooms before joining.
    Returns the new zone's id, or null when the line doesn't cut it. */
export function splitZone(
  doc: DesignDocument,
  zoneId: string,
  a: Point,
  b: Point
): { doc: DesignDocument; newId: string } | null {
  const zone = doc.objects.find((o) => o.id === zoneId && o.type === "room" && o.geometry.kind === "polygon");
  if (!zone || zone.geometry.kind !== "polygon" || partsOf(zone).length > 1) return null;
  const pts = zone.geometry.points;
  const cut = cutOutline(pts, a, b);
  if (!cut) return null;
  /* the pieces in reading order: left to right, else top to bottom */
  const [ca, cb] = cut.map(polygonCentroid);
  const across = Math.abs(ca.x - cb.x) >= Math.abs(ca.y - cb.y);
  const [first, second] = (across ? ca.x <= cb.x : ca.y <= cb.y) ? cut : [cut[1], cut[0]];
  const [name1, name2] = namesFor(String(zone.props.name ?? "Zone"));
  /* outside walls: a piece's wall lying on an outside wall of the zone */
  const marked = Array.isArray(zone.props.externalWalls) ? (zone.props.externalWalls as number[]) : [];
  const outside = marked
    .map((i) => [pts[i], pts[(i + 1) % pts.length]] as const)
    .filter(([p, q]) => !!p && !!q);
  const tol = 1e-3 * Math.max(1, ...pts.map((p) => Math.max(Math.abs(p.x), Math.abs(p.y))));
  const wallsOf = (piece: Point[]) =>
    piece
      .map((p, i) => [p, piece[(i + 1) % piece.length]] as const)
      .flatMap(([p, q], i) => (outside.some(([s, e]) => distToSegment(p, s, e) <= tol && distToSegment(q, s, e) <= tol) ? [i] : []));
  const w1 = wallsOf(first);
  const w2 = wallsOf(second);
  const id = newId("obj");
  const { readKey: _key, joinedKeys: _joined, ...kept } = zone.props;
  void _key;
  void _joined;
  const piece = (o: DesignObject, points: Point[], name: string, walls: number[]): DesignObject => ({
    ...o,
    geometry: { kind: "polygon", points },
    props: {
      ...o.props,
      name,
      shape: shapeAfterEdit(points),
      externalWalls: walls,
      hasExternalWalls: walls.length > 0 || (marked.length === 0 && zone.props.hasExternalWalls !== false),
    },
  });
  const made: DesignObject = piece({ ...zone, id, props: kept }, second, name2, w2);
  /* what stands in the second piece is its */
  const inSecond = (o: DesignObject) => o.geometry.kind === "point" && pointInPolygon(o.geometry.at, second);
  let d: DesignDocument = {
    ...doc,
    objects: doc.objects.flatMap((o) => {
      if (o.id === zoneId) return [piece(o, first, name1, w1), made];
      if (o.props.roomId === zoneId && inSecond(o)) return [{ ...o, props: { ...o.props, roomId: id } }];
      return [o];
    }),
  };
  /* on every system the zone was on, both pieces are; its heads go with the
     piece they stand in, and those not placed go one to each */
  for (const sys of doc.systems) {
    if (!zoneIdsOf(sys).includes(zoneId) && !allocationsOf(sys).some((x) => roomsServed(x).includes(zoneId))) continue;
    let loose = 0;
    const allocs = allocationsOf(sys).map((x) => {
      if (x.role !== "idu") return x;
      if (x.roomId === zoneId) {
        const obj = doc.objects.find((o) => o.id === x.id);
        const toSecond = obj ? inSecond(obj) : loose++ % 2 === 1;
        return toSecond ? { ...x, roomId: id } : x;
      }
      return x.alsoServes?.includes(zoneId) ? { ...x, alsoServes: [...x.alsoServes, id] } : x;
    });
    d = {
      ...d,
      systems: d.systems.map((s) => (s.id === sys.id && hasAllocations(s) ? { ...s, settings: { ...s.settings, allocations: allocs } } : s)),
    };
    if (zoneIdsOf(sys).includes(zoneId)) d = claimZone(d, sys.id, id);
  }
  return { doc: d, newId: id };
}
