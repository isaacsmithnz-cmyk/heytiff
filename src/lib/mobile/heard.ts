import { meteredClient } from "@/lib/ai/client";
import { SONNET_FALLBACK } from "@/lib/tiff/sonnet-fallback";
import { UNITS } from "./used-plan";
import { ANSWERS, REASONS, WAITING, type Answer, type Reason, type Waiting } from "./visit-ending-plan";

/* WHAT TIFF HEARD IN A PERSON'S NOTES ON A JOB (Isaac, 18 December 2026: "Yes,
   build it", the notes and wrap-up mock https://claude.ai/artifact/Jb8CygWnZxu15SwQwa6LUc,
   boards S7 and S11). The wrap-up is filled from it: how the visit ended,
   what was used and what's to order, each with the words it came from.

   Tiff reads; she never writes. The person's notes stay as they wrote them
   (in HeyTiff and in ServiceM8); what she heard is shown beside them, to
   tick or change. Every quote she gives must be the person's own words,
   found in the note it names, or it's dropped: a reworded quote is never
   shown as theirs. Nothing heard is nothing chosen.

   Pure but for `hear`, the one read of the model, so the Notes screen can
   use the same reading of a single note later. */

export type HeardNote = { at: string; text: string; from: "heytiff" | "servicem8" };

export type HeardEnding = {
  answer: Answer;
  waiting?: Waiting;
  reason?: Reason;
  /** the notes it was heard in, by their time */
  at: string[];
  /** the person's words it came from, as written; empty when none could be quoted */
  words: string;
};
export type HeardUsed = { name: string; qty: number | null; unit: string | null; words: string; at: string };
/** One thing to order, or a whole list kept whole: `words` is the list as written, `items` its parts' names for the card. */
export type HeardOrder = { what: string; items: string[]; words: string; at: string };
export type Heard = { ending: HeardEnding | null; used: HeardUsed[]; toOrder: HeardOrder[] };

export const NOTHING_HEARD: Heard = { ending: null, used: [], toOrder: [] };

const MODEL = "claude-sonnet-5-5";
const NOTE_CAP = 4000;
const MOST = 30;

/* ---- finding the person's own words ---- */

const fold = (c: string) => (c === "’" || c === "‘" ? "'" : c === "“" || c === "”" ? '"' : c === "–" || c === "—" ? "-" : c.toLowerCase());

/** Where `words` sit in `text`, read loosely (case, curly quotes, dashes and runs of space don't count): its start and
    end in `text`, or null when they aren't there. */
export function findWords(text: string, words: string): { from: number; to: number } | null {
  const want = words.trim();
  if (!want) return null;
  /* the text folded, each folded character remembering where it came from */
  let hay = "";
  const at: number[] = [];
  let space = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (/\s/.test(c)) {
      if (!space && hay) {
        hay += " ";
        at.push(i);
      }
      space = true;
      continue;
    }
    space = false;
    hay += fold(c);
    at.push(i);
  }
  const needle = [...want.replace(/\s+/g, " ")].map(fold).join("");
  const k = hay.indexOf(needle);
  if (k < 0) return null;
  return { from: at[k]!, to: at[k + needle.length - 1]! + 1 };
}

/** The person's own words for `words`, cut from the note itself; null when they aren't in it. */
export function ownWords(text: string, words: string): string | null {
  const f = findWords(text, words);
  return f ? text.slice(f.from, f.to) : null;
}

/* ---- the read, checked ---- */

type RawEnding = { answer?: unknown; waiting?: unknown; reason?: unknown; notes?: unknown; words?: unknown };
type RawUsed = { note?: unknown; words?: unknown; name?: unknown; qty?: unknown; unit?: unknown };
type RawOrder = { note?: unknown; words?: unknown; what?: unknown; items?: unknown };

const ANSWER_OF: Record<string, Answer> = { finished: "finished", coming_back: "coming_back", quote_needed: "quote_first", quote_first: "quote_first", cant: "cant" };
const oneOf = <T extends string>(list: readonly T[], v: unknown): T | undefined => ((list as readonly unknown[]).includes(v) ? (v as T) : undefined);
const noteAt = (notes: readonly HeardNote[], n: unknown): HeardNote | null => (typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= notes.length ? notes[n - 1]! : null);
const text = (v: unknown, n: number) => (typeof v === "string" ? v.trim().slice(0, n) : "");

/** The model's answer, kept to what the notes say: an ending only from the four, each quote the person's own words
    cut from the note it names (a quote not found there is dropped), a list to order from one note kept as one
    stretch of it. Pure. */
export function heardOf(raw: unknown, notes: readonly HeardNote[]): Heard {
  if (!raw || typeof raw !== "object" || !notes.length) return NOTHING_HEARD;
  const r = raw as { ending?: RawEnding; used?: unknown; toOrder?: unknown };

  let ending: HeardEnding | null = null;
  const e = r.ending;
  const answer = e && typeof e.answer === "string" ? ANSWER_OF[e.answer] : undefined;
  if (e && answer) {
    const from = (Array.isArray(e.notes) ? e.notes : []).map((n) => noteAt(notes, n)).filter((n): n is HeardNote => !!n);
    const said = text(e.words, 400);
    const quoted = said ? from.map((n) => ownWords(n.text, said)).find((w): w is string => !!w) ?? notes.map((n) => ownWords(n.text, said)).find((w): w is string => !!w) ?? "" : "";
    const home = from.length ? from : quoted ? notes.filter((n) => findWords(n.text, quoted)) : [];
    ending = { answer, at: [...new Set(home.map((n) => n.at))], words: quoted };
    const waiting = answer === "coming_back" ? oneOf(WAITING, e.waiting) : undefined;
    const reason = answer === "cant" ? oneOf(REASONS, e.reason) : undefined;
    if (waiting) ending.waiting = waiting;
    if (reason) ending.reason = reason;
  }

  const used: HeardUsed[] = [];
  for (const u of (Array.isArray(r.used) ? r.used : []).slice(0, MOST) as RawUsed[]) {
    const note = noteAt(notes, u?.note);
    const words = note ? ownWords(note.text, text(u.words, 300)) : null;
    const name = text(u?.name, 200);
    if (!note || !words || !name) continue;
    const qty = typeof u.qty === "number" && Number.isFinite(u.qty) && u.qty > 0 ? Math.round(u.qty * 1000) / 1000 : null;
    const unit = typeof u.unit === "string" ? ((UNITS as readonly string[]).find((x) => x.toLowerCase() === (u.unit as string).trim().toLowerCase()) ?? null) : null;
    used.push({ name, qty, unit, words, at: note.at });
  }

  /* A LIST KEPT WHOLE (row 3 of the mock: "A list stays whole"): what's to order from one note is one stretch of it,
     from the first thing to the last, however the read split it, so nothing between is ever lost */
  const byNote = new Map<HeardNote, { from: number; to: number; what: string[]; items: string[] }>();
  for (const o of (Array.isArray(r.toOrder) ? r.toOrder : []).slice(0, MOST) as RawOrder[]) {
    const note = noteAt(notes, o?.note);
    const f = note ? findWords(note.text, text(o.words, NOTE_CAP)) : null;
    if (!note || !f) continue;
    const items = (Array.isArray(o.items) ? o.items : []).map((i) => text(i, 120)).filter(Boolean);
    const what = text(o.what, 200);
    const had = byNote.get(note);
    if (had) {
      had.from = Math.min(had.from, f.from);
      had.to = Math.max(had.to, f.to);
      if (what) had.what.push(what);
      had.items.push(...items);
    } else byNote.set(note, { ...f, what: what ? [what] : [], items });
  }
  const toOrder: HeardOrder[] = [...byNote.entries()].map(([note, o]) => {
    const words = note.text.slice(o.from, o.to);
    const items = o.items.length ? o.items : o.what;
    return { what: items.length > 1 ? `${items.length} parts` : (o.what[0] ?? items[0] ?? words), items, words, at: note.at };
  });

  return { ending, used, toOrder };
}

/* ---- the read ---- */

const SYSTEM = [
  "A tradesperson left notes on a job during one day. Read them and say what",
  "they tell the office. Never reword: every 'words' you give must be copied",
  "exactly, letter for letter, from the note you name.",
  "",
  "ending: how the visit ended, only when a note says it.",
  "- finished: the work is done ('all done', 'tested and running', 'handed over')",
  "- coming_back: someone has to come back. waiting is why: parts (something to",
  "  get or order first), access (couldn't get in), more_time (ran out of time,",
  "  more to do), someone_else (another trade or person needed); none if not said",
  "- quote_needed: more work needs pricing before going on",
  "- cant: the job can't go ahead. reason: cancelled (the customer cancelled),",
  "  not_ours (not our work), unsafe, said_no (said no to the price); none if not said",
  "- none: nothing says how it ended. That is a correct answer",
  "notes: the numbers of the notes it's heard in. words: the shortest words that",
  "say it, copied exactly ('Back Thursday to run the new duct').",
  "",
  "used: each material they say they used or fitted today, once. words: their",
  "words for it, copied exactly ('2 kg of R32'). name: a plain product name, sizes",
  `as said. qty: the amount said, 0 when none was said. unit: one of ${UNITS.map((u) => `'${u}'`).join(", ")}, or ''.`,
  "No labour, no tools, nothing they only plan to use.",
  "",
  "toOrder: what they say must be ordered or got for the job. A list of things",
  "to order is ONE entry: words is the whole list, copied exactly from its first",
  "thing to its last, never shortened or split; items is each thing's short name",
  "in order ('Drain traps', 'Cable ties'). A single thing: words copied exactly",
  "('needs a new one'), what its short name ('Compressor contactor').",
  "Something used today is not to order.",
].join("\n");

const SCHEMA = {
  type: "object",
  properties: {
    ending: {
      type: "object",
      properties: {
        answer: { type: "string", enum: ["none", "finished", "coming_back", "quote_needed", "cant"] },
        waiting: { type: "string", enum: ["none", ...WAITING] },
        reason: { type: "string", enum: ["none", ...REASONS] },
        notes: { type: "array", items: { type: "integer" } },
        words: { type: "string" },
      },
      required: ["answer", "waiting", "reason", "notes", "words"],
      additionalProperties: false,
    },
    used: {
      type: "array",
      items: {
        type: "object",
        properties: { note: { type: "integer" }, words: { type: "string" }, name: { type: "string" }, qty: { type: "number" }, unit: { type: "string" } },
        required: ["note", "words", "name", "qty", "unit"],
        additionalProperties: false,
      },
    },
    toOrder: {
      type: "array",
      items: {
        type: "object",
        properties: { note: { type: "integer" }, words: { type: "string" }, what: { type: "string" }, items: { type: "array", items: { type: "string" } } },
        required: ["note", "words", "what", "items"],
        additionalProperties: false,
      },
    },
  },
  required: ["ending", "used", "toOrder"],
  additionalProperties: false,
} as const;

/** The notes as the model reads them, numbered from 1, each with where it was written. Pure. */
export function promptOf(notes: readonly HeardNote[], job?: string): string {
  const head = job ? `Job: ${job}\n\n` : "";
  return head + notes.map((n, i) => `Note ${i + 1} (${n.from === "servicem8" ? "in ServiceM8" : "in HeyTiff"}):\n${n.text.slice(0, NOTE_CAP)}`).join("\n\n");
}

/** What Tiff hears in a person's notes on one job. Never throws: a read that fails, or no notes, hears nothing. */
export async function hear(notes: readonly HeardNote[], job?: string): Promise<Heard> {
  const said = notes.filter((n) => n.text.trim());
  if (!said.length || !process.env.ANTHROPIC_API_KEY) return NOTHING_HEARD;
  try {
    const response = await meteredClient("wrapup-heard", { cheapFirst: true }).beta.messages.create({
      model: MODEL,
      max_tokens: 4000,
      ...SONNET_FALLBACK,
      output_config: { effort: "low", format: { type: "json_schema", schema: SCHEMA } },
      system: SYSTEM,
      messages: [{ role: "user", content: promptOf(said, job) }],
    });
    if (response.stop_reason === "refusal" || response.stop_reason === "max_tokens") return NOTHING_HEARD;
    const block = [...response.content].reverse().find((b) => b.type === "text");
    if (!block || block.type !== "text") return NOTHING_HEARD;
    return heardOf(JSON.parse(block.text), said);
  } catch (err) {
    console.error(`[mobile] couldn't read the notes for the wrap-up: ${err instanceof Error ? err.message : String(err)}`);
    return NOTHING_HEARD;
  }
}

/** A kept read, as it came back from the table: checked again, so an old or broken one is nothing heard. Pure. */
export function keptHeard(v: unknown): Heard {
  if (!v || typeof v !== "object") return NOTHING_HEARD;
  const h = v as Partial<Heard>;
  const ending = h.ending && typeof h.ending === "object" && oneOf(ANSWERS, (h.ending as HeardEnding).answer) ? (h.ending as HeardEnding) : null;
  return {
    ending,
    used: Array.isArray(h.used) ? h.used.filter((u) => u && typeof u.name === "string" && typeof u.words === "string") : [],
    toOrder: Array.isArray(h.toOrder) ? h.toOrder.filter((o) => o && typeof o.words === "string" && Array.isArray(o.items)) : [],
  };
}
