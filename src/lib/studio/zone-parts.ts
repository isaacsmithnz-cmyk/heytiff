/* A ZONE'S PARTS. A zone joined from rooms that don't meet (a robe across the
   hall, the 3570 walk of 10 December 2026) is one outline, walked round each
   room and across between them with no width (room-edit.ts bridgeOutlines),
   and keeps the rooms' own outlines as its parts: the plan draws their walls,
   never the way across, and Place all puts heads in the biggest. */

import type { DesignObject, Point } from "./document";

const signedArea = (pts: Point[]) =>
  pts.reduce((s, p, i) => {
    const q = pts[(i + 1) % pts.length];
    return s + p.x * q.y - q.x * p.y;
  }, 0);

/** the outlines a zone is made of: its parts when it was joined from rooms
    that don't meet and hasn't been redrawn since (their areas still add up
    to its own), else its one outline */
export function partsOf(o: DesignObject): Point[][] {
  const pts = o.geometry.kind === "polygon" ? o.geometry.points : [];
  const v = o.props.parts;
  if (!Array.isArray(v) || v.length < 2) return [pts];
  const parts = v.filter((x): x is Point[] => Array.isArray(x) && x.length >= 3);
  const sum = parts.reduce((t, q) => t + Math.abs(signedArea(q)), 0);
  const whole = Math.abs(signedArea(pts));
  return parts.length === v.length && whole > 0 && Math.abs(sum - whole) <= whole * 0.01 ? parts : [pts];
}
