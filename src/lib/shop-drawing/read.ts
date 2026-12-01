/* READING A SKETCH (Isaac, 30 November 2026: "Build sketch to drawings"): what Tiff is asked of a photo of a sketch on
   site, and how her answer becomes pieces. The drawing pack's pipeline: photo, vision, the piece schema, the rules,
   then the same drawing and PDF as a piece added by hand.

   She copies; she never guesses. A size not written on the sketch comes back 0 and the piece keeps its kind's
   size for it, orange until a person sets it, as a piece added by hand does. What she wasn't sure of comes back as
   a question with its answers, asked on the piece as the 24 November sketch's were. A heel she read past the height
   is brought to the height and asked, never refused. A shape the drawing can't make yet (a wedge, a transition, a
   boot) is named and left off, for the person to add by hand.

   Framework free and with no model in it: read-server.ts makes the call, this file is the part the tests hold. */
import { END_NAMES, INCH, endName, addSpig, endCheck, heelRoom, newPiece, renumber } from "./rules";
import { INSUL_OPTS } from "./sample";
import { MAX_PIECES, badPieces } from "./validate";
import type { BoxPiece, Check, End, EndKey, Face, Piece, Tag } from "./types";

const END_LIST: End[] = ["TDF", "Raw", "Turnout", "Turn-in", "Slide", "Swage", "Closed"];
const END_KEYS: EndKey[] = ["bottom", "side", "front", "back", "left", "right", "top"];
const FACE_LIST: Face[] = ["back", "front", "top", "left", "right"];
const TAGS: Tag[] = ["W", "L", "H", "R", "S", "A", "B", "E", "F", "D0", "D1", "H0", "H1"];
const ELBOW_TAGS: Tag[] = ["W", "L", "H", "R", "S", "A", "B", "E", "F"];
const MAX_CHECKS = 10;

/* ── what she is asked ── */
type Json = Record<string, unknown>;
const S = (o: Json, d?: string): Json => ({ type: "object", additionalProperties: false, required: Object.keys(o), properties: o, ...(d ? { description: d } : {}) });
const str = (d: string): Json => ({ type: "string", description: d });
const num = (d: string): Json => ({ type: "number", description: d });
const en = (v: readonly string[], d?: string): Json => ({ type: "string", enum: [...v], ...(d ? { description: d } : {}) });
const arr = (i: Json, d: string): Json => ({ type: "array", items: i, description: d });
const mm = (d: string) => num(`${d}, mm, as written; 0 when it isn't written`);

export const READ_SCHEMA: Json = S({
  readable: { type: "boolean", description: "false only when no piece's sizes can be read at all: blurred, too dark, not a sketch" },
  why_not: str('when not readable, what is wrong in a few plain words ("too blurred to read the numbers"); else ""'),
  note: str('words on the sketch for the whole job, not one piece (a site, a unit, "supply side"), as written; else ""'),
  pieces: arr(
    S({
      written: str("every word and number written for this piece, copied exactly as on the sketch, before anything is read into it"),
      shape: en(["elbow", "box", "other"]),
      other_shape: str('for shape "other", what it is in a word or two ("wedge", "transition", "boot", "roof sleeve"); else ""'),
      name: str('its name as written, or the kind of piece in plain words ("Plenum box", "Wide radius elbow")'),
      qty: num("how many to make, 1 unless the sketch says more"),
      elbow: S(
        {
          width_mm: mm("W, across both ends: the duct's width, the same at both ends"),
          length_mm: mm("the bottom end's opening, its long size along the floor or the unit; with a throat, the opening only, not the throat"),
          height_mm: mm("the side end's opening, the height it rises to; with a throat, the opening only, not the throat"),
          throat_across_mm: mm("a square throat's size along the bottom, past the bottom end's opening"),
          throat_up_mm: mm("a square throat's size up the side, under the side end's opening"),
          heel_radius_mm: mm("R, the curve at the heel (inside corner), often written R340"),
          straight_mm: mm("the straight run along the top after the heel ends, when written"),
        },
        "for an elbow; all 0 for a box or other",
      ),
      box: S(
        {
          width_mm: mm("W, left to right, the longest run as drawn"),
          depth_left_mm: mm("front to back at the left end"),
          depth_right_mm: mm("front to back at the right end; the same as the left when one depth is written"),
          height_left_mm: mm("bottom to top at the left end"),
          height_right_mm: mm("bottom to top at the right end; the same as the left when one height is written"),
        },
        "for a box, straight duct or plenum; all 0 for an elbow or other",
      ),
      ends: arr(
        S({
          at: en(END_KEYS, "an elbow's ends are bottom and side; a box's are left, right, front, back, top"),
          end: en(END_LIST),
          turn_mm: num("for a Turnout or Turn-in, its size as written; else 0"),
        }),
        "each open end and how it joins, only as written on the sketch",
      ),
      spigots: arr(
        S({
          face: en(FACE_LIST),
          inches: num('the size in inches when written so ("14 in", 14"), else 0'),
          diameter_mm: num("the size in mm when written in mm, else 0"),
          length_mm: mm("how far it stands out"),
        }),
        "round spigots on a box, only as written",
      ),
      insulation: S({
        mm: num("its thickness as written, 0 when the sketch says nothing of insulation"),
        kind: en(["Rubber", "Fibreglass", "unsaid"]),
        at: en(["in", "out", "unsaid"], "inside or outside the metal, only when the sketch says"),
      }),
      unsure: arr(
        S({
          about: str('a few words, what it is about ("Shape", "Step at the TDF end", "Which end is open")'),
          question: str("the question to ask, in plain words, naming the numbers on the sketch"),
          answers: arr(str("an answer a person can press"), "two or three answers, the likeliest first"),
          sizes: arr(en(TAGS), "the sizes the question is about: elbow W L H R S, A B the throat, E F its openings; box W D0 D1 H0 H1; [] when none"),
        }),
        "what the sketch leaves open about this piece; [] when nothing",
      ),
    }),
    "every piece on the sketch, in the order they are numbered or drawn",
  ),
});

export const READ_PROMPT = `This is a photo of a sheetmetal sketch drawn on site by an air conditioning installer in Australia: ductwork pieces for the shop to make, often on cardboard. Read every piece on it.

The terms:
- Sizes are mm, outside the metal. "mil" is mm. Inches are only ever a round spigot's size (6, 8, 10, 12, 14, 16 in).
- An elbow turns the air 90 degrees: the bottom end is W by L, the side end is W by H, and the heel is the curve on the inside, radius R. A wide radius elbow has R the full height. Some elbows have a square throat: the corner where the two ends would meet is cut square, so a size along the bottom is written as the opening then the throat ("730 | 360") and up the side the same ("330 + 70"). Give each end's opening as its length or height, and the throat's two sizes on their own; 0 when the ends meet at the corner.
- A box (a plenum, a return box, a straight duct) is W left to right, D front to back, H bottom to top. When it is deeper or taller at one end, give each end's size; when only one is written, give it for both ends.
- Ends: TDF is a 35 flanged frame. Raw is a plain cut edge, also written RAW or "open". Turnout is folded out to fix to a unit or floor, Turn-in folded in for a grille. Slide is a slide connection (hemmed, a cleat slid on). Swage slides into the next piece. Closed is no opening.
- Insulation is often "10 ins", "25 rubber", "25 FG": a thickness and kind. Say inside or outside only when the sketch does.

Copy, never guess. A size not written for a piece is 0, even when it is easy to work out from another piece. When a number could belong to two lines, or a mark on the sketch could mean two things, give your best reading and ask in unsure, with the sketch's own numbers in the question. Do not ask about the metal gauge, seams or cross-breaking: those are the shop's. Do not ask whether insulation is inside or outside, or how an end with nothing written on it joins: those are asked for you.

A piece that is not an elbow or a box (a wedge, a transition, an offset, a boot, a roof sleeve, a canvas connection) is shape "other": name it, give its written words, and leave its sizes 0.`;

/* ── what is believed of her answer ── */
export type Read = { ok: true; pieces: Piece[]; note: string; skipped: string[] } | { ok: false; why: string };

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const text = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
/** A size she read, or null: 1 to 4000, to the whole mm. */
const size = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v >= 1 && v <= 4000 ? Math.round(v) : null);
const first = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

export const UNREADABLE = "Tiff couldn't read the sketch.";

function check(row: string, q: string, opts: [string, string][], tags: Tag[]): Check {
  return { row: text(row, 80) || "To check", q: text(q, 400), opts: opts.slice(0, 5), a: null, tags };
}

/** Her questions on a piece, as its checks; the sizes named only where the piece has them. */
function asked(raw: unknown, has: Tag[]): Record<string, Check> {
  const out: Record<string, Check> = {};
  for (const [i, u] of list(raw).entries()) {
    if (!isObj(u)) continue;
    const q = text(u.question, 400);
    const answers = list(u.answers).map((a) => text(a, 60)).filter(Boolean).slice(0, 4);
    if (!q || answers.length < 2) continue;
    const tags = [...new Set(list(u.sizes).filter((t): t is Tag => has.includes(t as Tag)))];
    out[`q${i + 1}`] = check(text(u.about, 80), q, answers.map((a, j) => [a, `a${j + 1}`]), tags);
  }
  return out;
}

/** Puts on the ends she read; says which. */
function ends(pc: Piece, raw: unknown, may: EndKey[]): Set<EndKey> {
  const said = new Set<EndKey>();
  for (const e of list(raw)) {
    if (!isObj(e) || !may.includes(e.at as EndKey) || !END_LIST.includes(e.end as End)) continue;
    const at = e.at as EndKey;
    pc.ends[at] = e.end as End;
    delete pc.turn[at];
    if (e.end === "Turnout" || e.end === "Turn-in") {
      const t = typeof e.turn_mm === "number" && e.turn_mm >= 1 && e.turn_mm <= 100 ? Math.round(e.turn_mm) : e.end === "Turnout" ? 20 : 15;
      pc.turn[at] = t;
    }
    said.add(at);
  }
  return said;
}

function insulation(pc: Piece, raw: unknown): void {
  const ins = isObj(raw) ? raw : {};
  const t = typeof ins.mm === "number" && ins.mm >= 1 && ins.mm <= 100 ? Math.round(ins.mm) : 0;
  if (!t) {
    pc.ins = { mm: 0, type: null, at: "none" };
    return;
  }
  const type = ins.kind === "Rubber" || ins.kind === "Fibreglass" ? ins.kind : null;
  const at = ins.at === "in" || ins.at === "out" ? ins.at : null;
  pc.ins = { mm: t, type, at };
  if (!at) pc.checks.insul = check("Insulation", `The sketch says ${t} mm insulation. Is it inside the metal, with the sizes outside?`, INSUL_OPTS, []);
}

/** Her own question on what the rules already ask (insulation in or out, how an unsaid end joins) is let go:
    asked twice on the 30 November sketch from Pyrl Rd. */
function unasked(pc: Piece): void {
  const ends = (Object.keys(pc.checks).filter((k) => k.startsWith("end_")) as string[]).map((k) => endName(k.slice(4) as EndKey).toLowerCase());
  for (const [k, c] of Object.entries(pc.checks)) {
    if (!/^q\d+$/.test(k)) continue;
    const q = `${c.row} ${c.q}`.toLowerCase();
    if (pc.checks.insul && /insulat|fibre ?glass|rubber/.test(q)) delete pc.checks[k];
    else if (ends.some((e) => q.includes(e)) && /\bjoin|\bend (is )?(written|type)|how (does|is) it/.test(q)) delete pc.checks[k];
  }
}

/** An elbow from her reading: what she read, and its kind's size orange where she read none. */
function elbowOf(raw: Record<string, unknown>, n: number): Piece {
  const pc = newPiece("Square throat radius bend", n)!;
  if (pc.kind !== "elbow") throw new Error("unreachable");
  /* she reads the openings and the throat past them: the kind's own straights aren't the sketch's */
  pc.p.L -= pc.p.A;
  pc.p.H -= pc.p.B;
  pc.p.A = 0;
  pc.p.B = 0;
  const e = isObj(raw.elbow) ? raw.elbow : {};
  const got = { W: size(e.width_mm), L: size(e.length_mm), H: size(e.height_mm), R: size(e.heel_radius_mm) };
  const A = size(e.throat_across_mm) ?? 0;
  const B = size(e.throat_up_mm) ?? 0;
  const th = A > 0 || B > 0;
  const straight = size(e.straight_mm);
  /* the length from the heel and the straight after it, when only those are written */
  if (!th && !got.L && got.R && straight) got.L = Math.min(4000, got.R + straight);
  const unset: Tag[] = [];
  for (const t of ["W", "L", "H", "R"] as const) {
    if (got[t]) pc.p[t] = got[t]!;
    /* with a throat, what she read is the opening: one not read is the opening's, orange */
    else unset.push(th && t === "L" ? "E" : th && t === "H" ? "F" : t);
  }
  /* the overall is each opening and the throat past it */
  pc.p.A = A;
  pc.p.B = B;
  pc.p.L = Math.min(4000, pc.p.L + A);
  pc.p.H = Math.min(4000, pc.p.H + B);
  if (pc.p.A >= pc.p.L) pc.p.A = 0;
  if (pc.p.B >= pc.p.H) pc.p.B = 0;
  /* a heel no shape can take is brought to what it can be, and left orange: she may have read the wrong line */
  const most = heelRoom(pc.p);
  if (pc.p.R > most) {
    pc.p.R = most;
    if (!unset.includes("R")) unset.push("R");
  }
  pc.unset = unset;
  pc.checks = { ...pc.checks, ...asked(raw.unsure, ELBOW_TAGS) };
  const said = ends(pc, raw.ends, ["bottom", "side"]);
  /* an elbow has both its ends whatever is written: one the sketch didn't say stays its kind's, and is asked */
  for (const k of ["bottom", "side"] as const)
    if (!said.has(k)) pc.checks[endCheck(k)] = check(END_NAMES[k], `The sketch doesn't say how the ${END_NAMES[k].toLowerCase()} joins. It's drawn ${pc.ends[k]}.`, [], []);
  return pc;
}

/** A box: one depth or height written is the same at both ends. */
function boxOf(raw: Record<string, unknown>, n: number): Piece {
  const named = text(raw.name, 80).toLowerCase();
  const kind = /straight|duct/.test(named) && !/plenum|box/.test(named) ? "Straight duct" : /return/.test(named) ? "Return air box" : "Plenum box";
  const pc = newPiece(kind, n) as BoxPiece;
  const b = isObj(raw.box) ? raw.box : {};
  let D0 = size(b.depth_left_mm);
  let D1 = size(b.depth_right_mm);
  let H0 = size(b.height_left_mm);
  let H1 = size(b.height_right_mm);
  D0 ??= D1;
  D1 ??= D0;
  H0 ??= H1;
  H1 ??= H0;
  const W = size(b.width_mm);
  const unset: Tag[] = [];
  if (W) pc.p.W = W;
  else unset.push("W");
  if (D0 && D1) Object.assign(pc.p, { D0, D1 });
  else unset.push("D0");
  if (H0 && H1) Object.assign(pc.p, { H0, H1 });
  else unset.push("H0");
  pc.unset = unset;
  /* a box's open ends are only those she read: its kind's are for a piece added by hand */
  pc.ends = {};
  pc.turn = {};
  ends(pc, raw.ends, ["left", "right", "front", "back", "top"]);
  const spig = list(raw.spigots).slice(0, 12);
  for (const s of spig) {
    if (!isObj(s) || !FACE_LIST.includes(s.face as Face)) continue;
    const inch = typeof s.inches === "number" && INCH[Math.round(s.inches)] ? Math.round(s.inches) : null;
    const d = inch ? undefined : (size(s.diameter_mm) ?? undefined);
    if (!inch && !d) continue;
    const at = addSpig(pc, s.face as Face, inch, d);
    const len = size(s.length_mm);
    if (len) pc.spig[at].len = len;
  }
  pc.checks = { ...pc.checks, ...asked(raw.unsure, ["W", "D0", "D1", "H0", "H1"]) };
  return pc;
}

/** Her answer, believed as far as the rules hold it up: pieces every save will take, or why there are none. */
export function piecesFromRead(raw: unknown): Read {
  if (!isObj(raw)) return { ok: false, why: UNREADABLE };
  const why = text(raw.why_not, 200);
  if (raw.readable === false) return { ok: false, why: why ? `${UNREADABLE} ${first(why.replace(/\.$/, ""))}.` : UNREADABLE };
  const pieces: Piece[] = [];
  const skipped: string[] = [];
  for (const p of list(raw.pieces)) {
    if (!isObj(p)) continue;
    if (p.shape !== "elbow" && p.shape !== "box") {
      const what = text(p.other_shape, 40) || text(p.name, 40) || "a piece";
      skipped.push(what.toLowerCase());
      continue;
    }
    if (pieces.length >= MAX_PIECES) break;
    const pc = p.shape === "elbow" ? elbowOf(p, pieces.length + 1) : boxOf(p, pieces.length + 1);
    const name = text(p.name, 80);
    if (name) pc.name = first(name);
    const qty = typeof p.qty === "number" && Number.isFinite(p.qty) ? Math.round(p.qty) : 1;
    pc.qty = Math.min(999, Math.max(1, qty));
    insulation(pc, p.insulation);
    unasked(pc);
    /* the most questions a piece is asked, the sketch's own first */
    const keys = Object.keys(pc.checks);
    if (keys.length > MAX_CHECKS) for (const k of keys.slice(MAX_CHECKS)) delete pc.checks[k];
    pieces.push(pc);
  }
  if (!pieces.length) {
    if (skipped.length) return { ok: false, why: `Tiff can't draw ${words(skipped)} yet. Add the pieces by hand.` };
    return { ok: false, why: why ? `${UNREADABLE} ${first(why.replace(/\.$/, ""))}.` : `${UNREADABLE} She found no pieces on it.` };
  }
  renumber(pieces);
  /* what every save checks, checked here too: a reading that wouldn't save is no reading */
  const bad = badPieces(pieces);
  if (bad) return { ok: false, why: UNREADABLE };
  return { ok: true, pieces, note: text(raw.note, 1000), skipped };
}

const COUNT = ["", "", "two", "three", "four", "five", "six"];
/** "a wedge", "a wedge and a boot", "two transitions and a canvas connection" */
export function words(things: string[]): string {
  const n = new Map<string, number>();
  for (const t of things) n.set(t, (n.get(t) ?? 0) + 1);
  const a = [...n].map(([t, k]) => (k > 1 ? `${COUNT[k] ?? k} ${t}s` : /^(a|an|the|\d)\b/.test(t) ? t : `${/^[aeiou]/.test(t) ? "an" : "a"} ${t}`));
  return a.length <= 1 ? (a[0] ?? "") : `${a.slice(0, -1).join(", ")} and ${a[a.length - 1]}`;
}

/** What she says once the pieces are in. */
export function readSaid(r: Extract<Read, { ok: true }>): string {
  const n = r.pieces.length;
  const out = [`${n === 1 ? "One piece" : `${n} pieces`} read off the sketch.`];
  if (r.skipped.length) out.push(`${first(words(r.skipped))} ${r.skipped.length === 1 ? "isn't" : "aren't"} drawn yet: add ${r.skipped.length === 1 ? "it" : "them"} by hand.`);
  return out.join(" ");
}

