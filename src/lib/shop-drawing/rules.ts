/* The rules a piece keeps: what each line is called, what moves when one changes,
   how a spigot fits its face, and the words for ends and insulation.
   Framework free: the same file is copied into the phone app. */
import type { BoxPiece, Check, ElbowPiece, ElbowSizes, End, EndKey, Face, Follow, Join, Piece, Spigot, Tag } from "./types";

export const LINES: Record<Piece["kind"], Partial<Record<Tag, [string, string]>>> = {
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
  },
};

export const MAX_MM = 4000;
export const CLEAR = 25;

export const linkedD = (pc: Piece) => pc.kind === "box" && pc.p.D0 === pc.p.D1;
export const linkedH = (pc: Piece) => pc.kind === "box" && pc.p.H0 === pc.p.H1;

/* ---------- an elbow's throat: the square corner between its two ends ---------- */
export const throat = (pc: Piece) => pc.kind === "elbow" && (pc.p.A > 0 || pc.p.B > 0);
/** The bottom end's opening, along; the side end's, up. */
export const bEnd = (p: ElbowSizes) => p.L - p.A;
export const sEnd = (p: ElbowSizes) => p.H - p.B;
/** The biggest heel the throat leaves room for: past both openings it would cut into the corner. */
export const heelRoom = (p: ElbowSizes) => Math.min(p.H, p.L, Math.max(bEnd(p), sEnd(p)));

export function lineName(pc: Piece, t: Tag): [string, string] {
  const own = pc.names?.[t];
  if (own) return own;
  if (throat(pc) && t === "L") return ["Length, overall", "Heel to the side end"];
  if (throat(pc) && t === "H") return ["Height, overall", "Bottom to the top"];
  if (pc.kind === "box" && (t === "D0" || t === "D1") && linkedD(pc)) return ["Depth", "Front to back, both ends"];
  if (pc.kind === "box" && (t === "H0" || t === "H1") && linkedH(pc)) return ["Height", "Bottom to top, both ends"];
  return LINES[pc.kind][t] ?? [t, ""];
}

export function val(pc: Piece, t: Tag): number {
  if (pc.kind === "elbow") return t === "S" ? pc.p.L - pc.p.R : t === "E" ? bEnd(pc.p) : t === "F" ? sEnd(pc.p) : (pc.p as Record<string, number>)[t];
  return (pc.p as Record<string, number>)[t];
}
export const txt = (pc: Piece, t: Tag) => (t === "R" && pc.kind === "elbow" ? "R" + pc.p.R : String(val(pc, t)));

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
export const END_NAMES: Record<EndKey, string> = {
  bottom: "Bottom end",
  side: "Side end",
  front: "Front",
  back: "Back",
  left: "Left end",
  right: "Right end",
  top: "Top",
};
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
export const faceName = (f: Face) => FACES.find((x) => x[0] === f)![1];

/** The face's two sides: [along the spigot's width, along its height]. */
export function faceUV(pc: BoxPiece, face: Face): [number, number] {
  const { W, D0, D1, H0, H1 } = pc.p;
  const Hm = Math.min(H0, H1);
  const Dm = Math.min(D0, D1);
  if (face === "top") return [W, Dm];
  if (face === "left") return [D0, H0];
  if (face === "right") return [D1, H1];
  return [W, Hm];
}

/** Round while it fits the face with 25 clear each side; else an oval of the same perimeter. */
export function fitSpig(pc: BoxPiece, sp: Spigot): void {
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
  const h = Math.max(5, Math.floor(ah / 5) * 5);
  const w = Math.round((Math.PI * d - Math.PI * h) / 2 + h);
  if (ah < 20 || w > aw) {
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
  const w = sp.w ?? sp.d;
  const h = sp.h ?? sp.d;
  return Math.round((100 * ((Math.PI * h * h) / 4 + (w - h) * h)) / ((Math.PI * sp.d * sp.d) / 4));
}
/** The templates keep an oval at least two thirds of the round's diameter high. */
export const spTooFlat = (sp: Spigot) => sp.shape === "oval" && (sp.h ?? 0) < (sp.d * 2) / 3;

export function addSpig(pc: BoxPiece, face: Face, inch: number | null, d?: number): number {
  const sp: Spigot = { face, inch: inch && INCH[inch] ? inch : null, d: d ?? (inch ? INCH[inch] : 250), len: 100 };
  fitSpig(pc, sp);
  pc.spig.push(sp);
  return pc.spig.length - 1;
}

/** Where a spigot sits on its face: its centre, kept 25 clear of every edge; centred when it hasn't been put. */
export function spPos(pc: BoxPiece, sp: Spigot) {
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
export function spGaps(pc: BoxPiece, sp: Spigot): [string, number][] {
  const q = spPos(pc, sp);
  const n = GAP_NAMES[sp.face];
  return [
    [n[0], Math.round(q.x - q.w / 2)],
    [n[1], Math.round(q.U - q.x - q.w / 2)],
    [n[2], Math.round(q.y - q.h / 2)],
    [n[3], Math.round(q.V - q.y - q.h / 2)],
  ];
}
/** A spigot put at x, y on its face: the gap to its first edge each way in 5s, never closer than 25. */
export function placeSpig(pc: BoxPiece, sp: Spigot, x: number, y: number): void {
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
export type FaceId = "bottom" | "side" | "heel" | "cheek" | "throat" | "front" | "back" | "top" | "left" | "right";
export type FaceDef = { id: FaceId; name: string; tags: Tag[]; end?: EndKey; spig?: Face; cam: { yaw: number; pitch: number } };
export function faceList(pc: Piece): FaceDef[] {
  if (pc.kind === "elbow") {
    const th = throat(pc);
    return [
      { id: "bottom", name: "Bottom end", tags: ["W", th ? "E" : "L"], end: "bottom", cam: { yaw: 28, pitch: -38 } },
      { id: "side", name: "Side end", tags: ["W", th ? "F" : "H"], end: "side", cam: { yaw: 72, pitch: 14 } },
      { id: "heel", name: "Heel", tags: ["R", "S"], cam: { yaw: -38, pitch: 30 } },
      { id: "cheek", name: "Cheek", tags: ["L", "H", "A", "B"], cam: { yaw: 18, pitch: 16 } },
      ...(th ? [{ id: "throat" as const, name: "Throat", tags: ["A", "B"] as Tag[], cam: { yaw: 62, pitch: -30 } }] : []),
    ];
  }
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
  const j = (k: EndKey) => (pc.ends[k] ? endTxt(pc, k) : "Closed");
  if (pc.kind === "elbow") {
    const p = pc.p;
    if (f.id === "bottom") return `${p.W} × ${bEnd(p)}, ${j("bottom")}`;
    if (f.id === "side") return `${p.W} × ${sEnd(p)}, ${j("side")}`;
    if (f.id === "heel") return `R${p.R}, then ${p.L - p.R} straight`;
    if (f.id === "throat") return `Square, ${p.A} across, ${p.B} up`;
    return `${p.L} long, ${p.H} high${throat(pc) ? `, a throat ${p.A} × ${p.B}` : ""}`;
  }
  const p = pc.p;
  const h = p.H0 === p.H1 ? `${p.H0}` : `${p.H0} to ${p.H1}`;
  const d = p.D0 === p.D1 ? `${p.D0}` : `${p.D0} to ${p.D1}`;
  const sz = f.id === "left" ? `${p.D0} × ${p.H0}` : f.id === "right" ? `${p.D1} × ${p.H1}` : f.id === "top" || f.id === "bottom" ? `${p.W} × ${d}` : `${p.W} × ${h}`;
  const end = f.end ? (isOpen(pc, f.end) ? (pc.ends[f.end] === "Raw" ? "open, raw edge" : endTxt(pc, f.end)) : "closed") : null;
  const sp = pc.spig.filter((x) => x.face === f.spig).map((x) => `a ${spSize(x)} spigot`);
  return [sz, end, ...sp].filter(Boolean).join(", ");
}

/* ---------- what is still to check ---------- */
export const openChecks = (pc: Piece) => Object.values(pc.checks).filter((c) => !c.a);
export const checkTags = (pc: Piece): Tag[] => [...openChecks(pc).flatMap((c) => c.tags), ...pc.unset];
export const toCheck = (pc: Piece) =>
  openChecks(pc).length + pc.unset.length + pc.spig.filter((s) => s.shape === "nofit").length;
export const totalToCheck = (pieces: Piece[]) => pieces.reduce((a, pc) => a + toCheck(pc), 0);

export function summary(pc: Piece): string {
  if (pc.kind === "elbow") {
    const p = pc.p;
    return `${p.W} × ${bEnd(p)} ${endShort(pc, "bottom").toLowerCase()} to ${p.W} × ${sEnd(p)} ${endShort(pc, "side").toLowerCase()}${throat(pc) ? `, ${p.L} × ${p.H} overall` : ""}`;
  }
  const p = pc.p;
  const d = p.D0 === p.D1 ? `${p.D0}` : `${p.D0} to ${p.D1}`;
  const h = p.H0 === p.H1 ? `${p.H0}` : `${p.H0} to ${p.H1}`;
  return `${p.W} ${pc.names?.W ? "long" : "wide"}, ${d} deep, ${h} high`;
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
            ? `${spSize(sp)} is too tall for ${faceUV(pc, sp.face)[1]}, same perimeter as the round`
            : sp.shape === "round"
              ? "It fits round again"
              : "The face is too small for it",
      });
  }
  return { follow };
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
  const keepA = () => { if (was.A > 0) p.A = Math.max(0, p.L - E0); };
  const keepB = () => { if (was.B > 0) p.B = Math.max(0, p.H - F0); };
  if (t === "W") p.W = v;
  if (t === "L") { p.L = v; keepA(); }
  if (t === "H") { p.H = v; keepB(); }
  if (t === "E") { if (v > p.L) { p.L = v; p.A = 0; } else p.A = p.L - v; }
  if (t === "F") { if (v > p.H) { p.H = v; p.B = 0; } else p.B = p.H - v; }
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
  pc.unset = pc.unset.filter((x) => x !== t && !(t === "S" && x === "L"));
  return { follow };
}
export const followWords = (f: Follow[]) => f.map((x) => `${x.name.toLowerCase()} ${x.from} → ${x.to}`).join(", ");

/* ---------- the make-up rows ---------- */
export type Row = { k: string; t: string; s: string; w?: string | null; red?: boolean; add?: boolean };
export function insTxt(pc: Piece): string {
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
  R.push({ k: "name", t: "Piece", s: pc.name });
  for (const k of Object.keys(pc.ends) as EndKey[]) {
    let sz: string;
    if (pc.kind === "elbow") sz = k === "bottom" ? `${pc.p.W} × ${bEnd(pc.p)}` : `${pc.p.W} × ${sEnd(pc.p)}`;
    else {
      const p = pc.p;
      sz = k === "right" ? `${p.D1} × ${p.H1}` : k === "left" ? `${p.D0} × ${p.H0}` : `${p.W} × ${Math.min(p.H0, p.H1)}`;
    }
    const open = ck[endCheck(k)] && !ck[endCheck(k)].a;
    const j = joinOf(pc, k);
    R.push({ k: "end:" + k, t: END_NAMES[k], s: (pc.ends[k] === "Closed" ? "Closed" : `${endTxt(pc, k)}, ${sz}`) + (j ? `, joins piece ${j.to}` : ""), w: open ? "To check" : null });
  }
  if (pc.kind === "elbow" && throat(pc)) {
    R.push({ k: "line:A", t: "Throat", s: `Square, ${pc.p.A} across, ${pc.p.B} up` });
    R.push({ k: "line:L", t: "Overall", s: `${pc.p.L} long, ${pc.p.H} high` });
  }
  if (pc.kind === "elbow") R.push({ k: "line:R", t: "Heel", s: `R${pc.p.R}, then ${pc.p.L - pc.p.R} straight` });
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
  if (pc.kind === "box") R.push({ k: "spig:new", t: "Add a spigot", s: "", add: true });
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
  off?: boolean;
};
export const KINDS: KindDef[] = [
  { g: "Boxes", name: "Straight duct", kind: "box", p: { W: 1200, D0: 600, D1: 600, H0: 300, H1: 300 }, ends: { left: "TDF", right: "TDF" }, names: { W: ["Length", "End to end"] } },
  { g: "Boxes", name: "Plenum box", kind: "box", p: { W: 1150, D0: 300, D1: 300, H0: 300, H1: 300 }, ends: { front: "Raw" } },
  { g: "Boxes", name: "Return box", kind: "box", p: { W: 1058, D0: 200, D1: 200, H0: 210, H1: 210 }, ends: { front: "Turnout" }, turn: { front: 20 } },
  { g: "Elbows", name: "Radius heel elbow", kind: "elbow", p: { W: 600, L: 400, H: 400, R: 300, A: 0, B: 0 }, ends: { bottom: "TDF", side: "TDF" } },
  { g: "Elbows", name: "Square bend", off: true },
  { g: "Changes of size", name: "Transition", off: true },
  { g: "Changes of size", name: "Offset", off: true },
  { g: "Round", name: "Boot", off: true },
  { g: "Own pieces", name: "Roof sleeve", off: true },
  { g: "Own pieces", name: "Slope box", off: true },
  { g: "Own pieces", name: "Canvas connection", off: true },
];

/** A new piece from the list; its sizes start unset (orange) until each is set. */
export function newPiece(name: string, n: number): Piece | null {
  const k = KINDS.find((x) => x.name.toLowerCase() === name.toLowerCase() && !x.off);
  if (!k || !k.kind || !k.p) return null;
  const common = {
    n,
    name: k.name,
    ends: { ...(k.ends ?? {}) },
    turn: { ...(k.turn ?? {}) },
    ins: { mm: 0, type: null, at: "none" as const },
    qty: 1,
    gauge: null,
    note: "",
    spig: [],
    checks: {} as Record<string, Check>,
    ...(k.names ? { names: k.names } : {}),
  };
  if (k.kind === "elbow")
    return { ...common, kind: "elbow", p: { W: k.p.W, L: k.p.L, H: k.p.H, R: k.p.R, A: 0, B: 0 }, unset: ["W", "L", "H", "R"] };
  return { ...common, kind: "box", p: { W: k.p.W, D0: k.p.D0, D1: k.p.D1, H0: k.p.H0, H1: k.p.H1 }, unset: ["W", "D0", "H0"] };
}
export const renumber = (pieces: Piece[]) => pieces.forEach((pc, i) => (pc.n = i + 1));

/* ---------- pieces joined end to end (Isaac, 30 November 2026: "add a function to start new connecting piece"):
   a piece started on another's open end takes that end's size, join and insulation; both keep the join, and a
   change to one end moves the other ---------- */
/** An end's opening: across, then up (or front to back on the top). */
export function endSize(pc: Piece, k: EndKey): [number, number] {
  if (pc.kind === "elbow") return k === "bottom" ? [pc.p.W, bEnd(pc.p)] : [pc.p.W, sEnd(pc.p)];
  const b = pc.p;
  const Hm = Math.min(b.H0, b.H1), Dm = Math.min(b.D0, b.D1);
  return k === "left" ? [b.D0, b.H0] : k === "right" ? [b.D1, b.H1] : k === "top" ? [b.W, Dm] : [b.W, Hm];
}
/** The sizes that make an end's opening, in the same order. */
export function endTags(pc: Piece, k: EndKey): [Tag, Tag] {
  if (pc.kind === "elbow") return k === "bottom" ? ["W", throat(pc) ? "E" : "L"] : ["W", throat(pc) ? "F" : "H"];
  return k === "left" ? ["D0", "H0"] : k === "right" ? ["D1", "H1"] : k === "top" ? ["W", "D0"] : ["W", "H0"];
}
/** The end each kind meets another piece with. */
export const FIRST_END: Record<string, EndKey> = { "Straight duct": "left", "Radius heel elbow": "bottom", "Plenum box": "front", "Return box": "front" };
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
    follow.push({ name: `Piece ${other.n}, ${END_NAMES[j.toEnd].toLowerCase()}`, from: `${had[0]} × ${had[1]}`, to: `${want[0]} × ${want[1]}`, why: `Joined to this ${END_NAMES[j.end].toLowerCase()}` });
  }
  return { pieces: out, follow };
}
/** A piece of a kind started on pieces[at]'s open end: its meeting end that size, with that join and turnout, and
    the same insulation; the join kept on both. Returns the new list, or null for a kind that can't be drawn. */
export function addJoined(pieces: Piece[], name: string, at: number, end: EndKey): Piece[] | null {
  const src = pieces[at];
  const k = FIRST_END[name];
  const made = newPiece(name, pieces.length + 1);
  if (!src || !k || !made || !isOpen(src, end)) return null;
  made.ends = { ...made.ends, [k]: src.ends[end]! };
  made.turn = { ...made.turn };
  if (src.turn[end]) made.turn[k] = src.turn[end];
  else delete made.turn[k];
  setEnd(made, k, endSize(src, end));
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
