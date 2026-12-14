/* Tiff, told what to change: "make the heel 400", "piece 2 745 deep", "14 inch spigot on the back".
   Read with fixed rules, no model call. Framework free: the same file is copied into the phone app. */
import {
  endName,
  INCH,
  KIND_WORDS,
  addSpig,
  change,
  endTxt,
  faceUV,
  isTr,
  followWords,
  formOf,
  lineName,
  linkedD,
  linkedH,
  newPiece,
  renumber,
  sideTag,
  spSize,
  vanesTxt,
  txt,
  val,
} from "./rules";
import type { End, EndKey, Face, Piece, Tag, Vanes } from "./types";

export type Told = {
  pieces: Piece[];
  /** The piece the words were about. */
  piece: number;
  /** What was done, in words, for the toast. Empty when nothing was understood. */
  said: string;
  changed: boolean;
};

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
export const NOT_UNDERSTOOD = "Tell me which line and the size, as you would on the sketch.";

export function told(input: Piece[], text: string, current: number): Told {
  const pieces: Piece[] = JSON.parse(JSON.stringify(input));
  const before = JSON.stringify(pieces);
  const t = text.toLowerCase();
  const said: string[] = [];
  let pi = Math.min(Math.max(current, 0), Math.max(pieces.length - 1, 0));

  const am = t.match(new RegExp(`add (?:a |an )?(${KIND_WORDS.join("|")})`));
  if (am) {
    const pc = newPiece(am[1], pieces.length + 1);
    if (pc) {
      pieces.push(pc);
      renumber(pieces);
      return { pieces, piece: pieces.length - 1, said: `Piece ${pieces.length}, ${pc.name}, added.`, changed: true };
    }
  }

  /* A note or a new name is taken as said: words inside it don't pick the piece. */
  const noteM = text.match(/^\s*(?:piece \d+\s+)?note[:,]?\s+(.+)$/i);
  const nameM = t.match(/(?:call (?:it|this)|name (?:it|this)|call piece \d+)\s+(?:a |an |the )?(.+)$/);
  const pick = noteM || nameM ? t.slice(0, t.search(/note|call|name/)) : t;
  const pm = t.match(/piece\s*(\d+)/);
  if (pm && pieces[Number(pm[1]) - 1]) pi = Number(pm[1]) - 1;
  else if (noteM || nameM) {
    /* the piece on screen */
  } else if (/elbow|\bbend\b/.test(pick)) {
    const i = pieces.findIndex((p) => p.kind === "elbow");
    if (i >= 0) pi = i;
  } else if (/return/.test(pick)) {
    const i = pieces.findIndex((p) => /return/i.test(p.name));
    if (i >= 0) pi = i;
  } else if (/\bbox\b|plenum/.test(pick) && !(pieces[pi] && pieces[pi].kind === "box")) {
    const i = pieces.findIndex((p) => p.kind === "box");
    if (i >= 0) pi = i;
  }
  const pc = pieces[pi];
  if (!pc) return { pieces: input, piece: current, said: "Add a piece first.", changed: false };

  const num = (re: RegExp) => {
    const m = t.match(re);
    if (!m) return null;
    const v = Number(m[1] ?? m[2]);
    return Number.isFinite(v) ? v : null;
  };
  const set = (tag: Tag, v: number | null) => {
    if (v == null) return;
    const name = lineName(pc, tag)[0].toLowerCase();
    if (val(pc, tag) === v) {
      const was = pc.unset.length;
      change(pc, tag, v);
      if (pc.unset.length < was) said.push(`${name} ${v} set`);
      return;
    }
    const old = txt(pc, tag);
    /* a size not given before is set, not changed from anything */
    if (!old) {
      const r = change(pc, tag, v);
      if ("err" in r) said.push(r.err);
      else said.push(`${name} ${tag === "R" ? "R" : ""}${v} set`);
      return;
    }
    const r = change(pc, tag, v);
    if ("err" in r) {
      said.push(r.err);
      return;
    }
    said.push(`${name} ${old} → ${tag === "R" ? "R" : ""}${v}`);
    if (r.follow.length) said.push(followWords(r.follow));
  };

  const nm = nameM;
  if (nm) {
    const name = cap(nm[1].trim());
    said.push(`name ${pc.name} → ${name}`);
    pc.name = name;
  }
  const note = noteM;
  if (note) {
    pc.note = cap(note[1].trim());
    said.push("note added");
  }

  const sm = t.match(
    /(\d{1,2})\s*(?:in|inch|inches|")\s*(?:round\s*)?spigot|spigot\D{0,12}(\d{1,2})\s*(?:in|inch|")|(?:ø|dia\w*\s*)(\d{3})\s*(?:mm\s*)?spigot|spigot\D{0,12}ø?(\d{3})\b/,
  );
  if (sm && pc.kind === "box") {
    const inch = Number(sm[1] || sm[2]) || null;
    const d = Number(sm[3] || sm[4]) || null;
    const face = ((t.match(/\b(back|front|top|left|right)\b/) || [])[1] || "back") as Face;
    const ex = pc.spig.findIndex((s) => s.face === face);
    if (ex >= 0) pc.spig.splice(ex, 1);
    const ok = inch && INCH[inch];
    const i = addSpig(pc, face, ok ? inch : null, ok ? INCH[inch!] : (d ?? 250));
    const sp = pc.spig[i];
    said.push(
      `${spSize(sp)} spigot on the ${face}` +
        (sp.shape === "oval"
          ? `, made oval ${sp.w} × ${sp.h} to fit ${faceUV(pc, face)[1]} high`
          : sp.shape === "nofit"
            ? ", too big for the face"
            : ""),
    );
  } else if (!nm && !note && pc.kind !== "drawn") {
    if (pc.kind === "own") {
      set("D", num(/(\d{2,4})\s*(?:mm)?\s*deep|(?:deep|depth)\D{0,12}(\d{2,4})/));
      /* "side 2 450", and for an angled side "side 3 across 300", "side 3 up 200"; one worked out isn't given */
      for (const m of t.matchAll(/side\s*(\d{1,2})\s*(across|up)?\D{0,8}?(\d{2,4})\b(?!\s*(?:deep|high))/g)) {
        const i = Number(m[1]) - 1;
        if (i >= 0 && i < pc.p.pts.length) set((m[2] ? `e${i}${m[2] === "across" ? "x" : "y"}` : sideTag(i)) as Tag, Number(m[3]));
      }
    } else if (pc.kind === "elbow") {
      if (pc.vanes) {
        const vm = t.match(/\b(single|double)[- ]?blade|\bno (?:turning )?vanes|\bvanes?\W{0,3}(single|double|none)/);
        if (vm) {
          const w = vm[1] || vm[2];
          const nv: Vanes = w === "single" ? "Single blade" : w === "double" ? "Double blade" : "None";
          if (nv !== pc.vanes) said.push(`${vanesTxt(pc.vanes).toLowerCase()} → ${vanesTxt(nv).toLowerCase()}`);
          pc.vanes = nv;
        }
      }
      set("R", num(/(?:heel|radius)\D{0,12}(\d{2,4})/));
      set("W", num(/wid(?:th|e)\D{0,12}(\d{2,4})/));
      set("L", num(/(?:length|long)\D{0,12}(\d{2,4})/));
      set("H", num(/(?:height|high)\D{0,12}(\d{2,4})/));
      set("S", num(/straight\D{0,12}(\d{1,4})/));
    } else if (pc.kind === "form") {
      /* a standard shape's sizes by their plain words: across, deep, radius, angle, length, offset, branch, out, high */
      const def = formOf(pc);
      const has = (x: Tag) => !!def.lines[x];
      set(def.depth, num(def.depth === "L" ? /(?:length|long)\D{0,8}(\d{2,4})/ : /(\d{2,4})\s*(?:mm)?\s*deep|(?:deep|depth)\D{0,8}(\d{2,4})/));
      if (has("R") && def.rOf) set("R", num(/radius\D{0,8}(\d{1,4})/));
      if (def.deg) set(def.deg, num(/(\d{1,3})\s*(?:deg|°)|angle\D{0,8}(\d{1,3})/));
      if (has("L") && def.depth !== "L") set("L", num(/(?:length|long)\D{0,8}(\d{2,4})|(\d{2,4})\s*(?:mm)?\s*long/));
      if (has("Y")) set("Y", num(/offset\D{0,8}(\d{2,4})/));
      if (has("H")) set("H", num(/(\d{2,4})\s*(?:mm)?\s*high|(?:height|high)\D{0,8}(\d{2,4})/));
      if (has("F") && has("E")) set("F", num(/(?:branch|out)\D{0,12}(\d{2,4})/));
      const main = has("E") ? "E" : "F";
      set(main, num(/(?:across|wid(?:th|e)|diameter|round)\D{0,8}(\d{2,4})/));
    } else {
      set("W", num(/(?:wid(?:th|e)|length|long)\D{0,12}(\d{2,4})/));
      const dv = num(/(\d{2,4})\s*(?:mm)?\s*deep|(?:deep|depth)\D{0,12}(\d{2,4})/);
      if (dv != null) {
        if (/left/.test(t)) set("D0", dv);
        else if (/right/.test(t)) set("D1", dv);
        else {
          if (!linkedD(pc) && !isTr(pc)) pc.p.D1 = pc.p.D0;
          set("D0", dv);
        }
      }
      const hv = num(/(\d{2,4})\s*(?:mm)?\s*(?:high|tall)|(?:height|high|tall)\D{0,12}(\d{2,4})/);
      if (hv != null) {
        if (/left/.test(t)) set("H0", hv);
        else if (/right/.test(t)) set("H1", hv);
        else {
          if (!linkedH(pc) && !isTr(pc)) pc.p.H1 = pc.p.H0;
          set("H0", hv);
        }
      }
    }
  }

  const q = num(/(?:make|qty|quantity)\D{0,6}(\d{1,3})\b(?!\s*(?:mm|deep|high|wide))/);
  if (q != null && q > 0 && q < 100) {
    said.push(`quantity ${pc.qty} → ${q}`);
    pc.qty = q;
  }

  if (/no insulation|without insulation/.test(t)) {
    if (pc.checks.insul) pc.checks.insul.a = "none";
    pc.ins.at = "none";
    said.push("insulation off");
  } else {
    const ins = num(/(\d{1,2})\s*(?:mm)?\s*(?:rubber|fibreglass|fiberglass)?\s*insul|insulation\D{0,10}(\d{1,2})/);
    if (ins != null) {
      said.push(`insulation ${pc.ins.mm || 0} → ${ins} mm`);
      pc.ins.mm = ins;
      if (pc.ins.at === "none") pc.ins.at = null;
    }
    const ty = (t.match(/\b(rubber|fibreglass|fiberglass)\b/) || [])[1];
    if (ty) {
      pc.ins.type = ty === "rubber" ? "Rubber" : "Fibreglass";
      said.push(`insulation ${pc.ins.type.toLowerCase()}`);
    }
    const wh = t.match(/insul\w*\D{0,20}\b(inside|internal|outside|external)\b|\b(inside|internal|outside|external)\b\D{0,10}insul/) || [];
    const w = wh[1] || wh[2];
    if (w) {
      const a = w.startsWith("in") ? "in" : "out";
      pc.ins.at = a;
      if (pc.checks.insul) pc.checks.insul.a = a;
      said.push(`insulation ${a === "in" ? "inside" : "outside"}`);
    }
  }

  const g = num(/(\d\.\d{1,2})\s*(?:mm)?\s*(?:gauge|galv)?/);
  if (g != null && /gauge|galv|metal/.test(t)) {
    said.push(`gauge ${g} mm`);
    pc.gauge = String(g);
  }

  const em = t.match(
    /\b(bottom|side|right|left|front|back|top)(?: end)?\s*(?:is |to |as |a |an |with )*(tdf|raw|closed|turnout|turn[- ]?in|slide(?: connection)?|swage)(?:\D{0,4}(\d{2}))?/,
  );
  if (em) {
    const k = em[1] as EndKey;
    const w = em[2];
    const nv: End =
      w === "tdf" ? "TDF" : w === "raw" ? "Raw" : w === "closed" ? "Closed" : w.startsWith("turnout") ? "Turnout" : w.startsWith("turn") ? "Turn-in" : w.startsWith("slide") ? "Slide" : "Swage";
    /* a drawn piece's faces and ends are said on its drawing */
    if (pc.kind !== "drawn" && !(pc.kind === "elbow" && !(k in pc.ends)) && !(pc.kind === "own" && k !== "front" && k !== "back")) {
      const was = pc.ends[k] ? endTxt(pc, k) : "Closed";
      pc.ends[k] = nv;
      if (nv === "Turnout" || nv === "Turn-in") pc.turn[k] = Number(em[3]) || pc.turn[k] || (nv === "Turnout" ? 20 : 15);
      said.push(`${endName(k).toLowerCase()} ${was.toLowerCase()} → ${endTxt(pc, k).toLowerCase()}`);
    }
  }

  if (!said.length) return { pieces: input, piece: current, said: "", changed: false };
  const changed = JSON.stringify(pieces) !== before;
  return { pieces: changed ? pieces : input, piece: pi, said: cap(said.join(", ")) + ".", changed };
}
