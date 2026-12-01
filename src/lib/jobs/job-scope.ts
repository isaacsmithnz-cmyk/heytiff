/* A JOB'S SCOPE, AS A WRITTEN BRIEF (Isaac, 28 October 2026: "a common point
   where a quote can get built from"; he picked layout B, the written brief,
   of https://claude.ai/artifact/SJBwjp8GmvKAFYuV6ufryT). Pure: the shape,
   what Tiff is told, and how her answer is read back, so the writer, the
   Overview and the tests read one definition.

   ONE BRIEF A JOB, FROM EVERYTHING ON IT. The writer is handed the job's own
   words and its story, the same merge the Activity feed draws (notes, Tiff's
   reads of its drawings, emails filed on it, files, visits), and nothing
   else, so a sentence in the brief can always be traced to something on the
   job. Each system says the sheets or notes it came from.

   NO MONEY, as the Summary: the brief says what's going in, never what it
   costs. Money-shaped story entries never reach the writer, and neither does
   a priced line of the quote's scope.

   KEPT UP TO DATE (slice 2). A new note on the job moves `scopeStamp`, and
   Tiff is handed the brief as it stands and changes only what the note
   changes. A booking, a visit, a photo or a payment doesn't move it: none of
   them says what's going in.

   TOLD BY THE QUOTE, AND TELLING IT (slice 3). What a person says on the quote
   and the proposal's words reach the brief, with their money taken out, and
   go in the system they belong to: the quote has them already. What a note
   adds while the quote has lines goes on the quote's rail, until it's priced
   or left out.

   AFTER IT'S SENT (slice 4). Once ServiceM8 has sent the quote (its quote
   sent stamp: every quote goes out from ServiceM8) or the job is accepted,
   the brief is the scope as quoted, and what's waiting on the quote is Since
   the quote: on the Overview and the rail alike, Update quote takes it into
   the next version, or a variation once it's accepted, and Tiff prices the
   difference. An item taken into a version stays on the list with that
   version's number: "In version 2" until ServiceM8 sends it, then it's in
   Added as "Version 2, from …". */

import { suppliedWords, wholeSentences, type SuppliedScope } from "./supplied-scope";
import type { StoryEntry } from "@/lib/workboard/job-story";
import type { JobAsk } from "./job-asks";
import type { Cover } from "@/lib/quotes/review-covers";

/** One system, area by area: "First floor, front: ducted, a zone per room". */
export type ScopeSystem = {
  area: string;
  kind: string;
  /** A short paragraph: the rooms, where the indoor and outdoor units go,
      the air side, and any catch. */
  text: string;
  /** Where it came from: drawing sheets ("A201"), a note ("Sam, 27 Oct"). */
  from: string[];
  /** It departs from the supplied scope's system for the same area (supplied-scope.ts). */
  differs?: boolean;
};

export type ScopeAdded = {
  text: string;
  from: string;
  /** Taken into this version of the quote by Update quote. */
  version?: number;
};
/** A question the record leaves open: who can answer it, and the sheet or
    note it rests on ("A102"), "" where none is given (a brief written
    before it said has none). */
export type ScopeQuestion = { q: string; who: string; from?: string };
/** What came in lately and what it did to the scope. */
export type ScopeUpdate = { on: string; from: string; said: string };
/** What someone took out with Undo: Tiff leaves it out until the record asks again. */
export type ScopeSetAside = { on: string; said: string };

export type JobScope = {
  /** What the job is, in one plain sentence: the lede's first, word for
      word. It stands under the job's name on every tab (Isaac, 14 November
      2026, call 22: "the line under the name = a description of the job").
      Written in the same read as the rest, so nothing has to guess where a
      sentence ends. A brief written before it existed has none (""). */
  description: string;
  lede: string;
  systems: ScopeSystem[];
  added: ScopeAdded[];
  notOurs: string[];
  clarify: ScopeQuestion[];
  updates: ScopeUpdate[];
  /** What taking the newest change back would do, in the past tense: the
      line Undo leaves, written with the change so Undo needs no read. */
  undoSaid: string;
};

/** The stored brief, as the Overview reads it. */
export type JobScopeRead = JobScope & {
  /** The story stamp it was written at: a newer story asks for a rewrite. */
  stamp: string;
  writtenAt: string;
  /** There is an earlier brief to go back to. */
  canUndo: boolean;
  /** What a note added since the quote was priced, for the quote's rail. */
  sincePriced?: ScopeAdded[];
  /** Something's been said on the quote that the brief hasn't read yet. */
  quoteDue?: boolean;
  /** ServiceM8 sent the quote: the day, and which version went. */
  quoted?: ScopeQuoted | null;
  /** The job is past Quote in ServiceM8. */
  accepted?: boolean;
  /** What the plans, the specification and the builder's emails asked for, kept as read. */
  supplied?: SuppliedScope | null;
  /** When the supplied scope was last written. */
  suppliedAt?: string | null;
  /** The job's To ask (job-asks.ts): the supplied scope's questions and the brief's, as one list, each with its answer. */
  asks?: JobAsk[];
  /** An answer's been saved that the brief hasn't read yet. */
  asksDue?: boolean;
  /** The supplied fine print as the quote's last check traced it, and when (Asked for, review-covers.ts). */
  checked?: { at: string; covers: Cover[] } | null;
  /** An email's been filed on the job since Tiff last read them for the asks they answer, and one's open (Take the answer). */
  repliesDue?: boolean;
};

export type ScopeQuoted = { on: string; version: number };

/* Clamped on our side as well as asked of the model: a rule the schema
   can't state is a rule that will eventually be broken. */
const MAX = { description: 300, lede: 700, text: 1200, short: 120, line: 240, systems: 12, added: 12, notOurs: 8, clarify: 12, updates: 4, from: 6 };

/* No nullable fields: an empty string or an empty list says "none"
   (structured outputs take few nullable fields). */
export const SCOPE_SCHEMA = {
  type: "object",
  properties: {
    description: { type: "string" },
    lede: { type: "string" },
    systems: {
      type: "array",
      items: {
        type: "object",
        properties: {
          area: { type: "string" },
          kind: { type: "string" },
          text: { type: "string" },
          from: { type: "array", items: { type: "string" } },
          differs: { type: "boolean" },
        },
        required: ["area", "kind", "text", "from", "differs"],
        additionalProperties: false,
      },
    },
    added: {
      type: "array",
      items: {
        type: "object",
        properties: { text: { type: "string" }, from: { type: "string" } },
        required: ["text", "from"],
        additionalProperties: false,
      },
    },
    notOurs: { type: "array", items: { type: "string" } },
    clarify: {
      type: "array",
      items: {
        type: "object",
        properties: { q: { type: "string" }, who: { type: "string" }, from: { type: "string" } },
        required: ["q", "who", "from"],
        additionalProperties: false,
      },
    },
    updates: {
      type: "array",
      items: {
        type: "object",
        properties: { on: { type: "string" }, from: { type: "string" }, said: { type: "string" } },
        required: ["on", "from", "said"],
        additionalProperties: false,
      },
    },
    undoSaid: { type: "string" },
  },
  required: ["description", "lede", "systems", "added", "notOurs", "clarify", "updates", "undoSaid"],
  additionalProperties: false,
} as const;

export const SCOPE_SYSTEM_PROMPT =
  "You keep the scope of works for one job at a small Australian air conditioning and " +
  "HVAC company: a short written brief at the top of the job, which everyone on the job " +
  "reads and the quote is built from. You are handed the job's own words and its record, " +
  "newest first: notes from the office and the techs, your own earlier reads of its " +
  "drawings and documents, emails filed on it, files and visits. Plain Australian trade " +
  "English, short sentences.\n\n" +
  "`lede`: one or two sentences: what the job is and where its scope comes from (whose " +
  "drawings or brief, their date, a site visit), and anything missing from them that " +
  "matters, such as no mechanical drawings. On a small service job, say the fault as it was " +
  "reported and stop: never list what a small job hasn't got.\n\n" +
  "`description`: the lede's first sentence, word for word: what the job is, in one plain " +
  "sentence. It stands alone under the job's name, so it must read whole without the rest. " +
  "When you're handed a brief whose lede opens with the same sentence, keep it as it is.\n\n" +
  "`systems`: one per system, area by area, in the order of the building. `area` is where " +
  "(\"Ground floor\", \"First floor, front\", \"Studio\"); `kind` is the system in a few " +
  "words (\"ducted, under the floor\", \"VRV heads\", \"split system\"). `text` is three to " +
  "six short plain sentences, one fact to each, as each is shown as a point of its own: the rooms it serves, where the indoor unit goes, where the outdoor unit goes, " +
  "the air side (grilles, registers, ducts) and any catch worth checking. Name a model only " +
  "when the record names one. `from` is where it came from, each a short label: a drawing " +
  "sheet as the record names it (\"A201\"), or who said it and when (\"Sam, 27 Oct\", " +
  "\"Tangent's email, 8 Oct\").\n\n" +
  "`added`: what was asked for on top of the original brief or drawings (a builder's or " +
  "client's call, a note), each with where it came from. An option in our own quote isn't " +
  "added: say it in the system it belongs to. Leave it empty when nothing was.\n\n" +
  "`notOurs`: work the record puts with others (the builder, another trade), each short.\n\n" +
  "`clarify`: questions the record leaves open that change what goes in or what it costs, " +
  "each with `who` can answer it (\"Architect\", \"Builder\", \"Client\"), or \"\" when " +
  "the record doesn't say, and `from` the sheet or note it rests on, as a system's `from` " +
  "names one (\"A102\"), or \"\". Drop a question the record has since answered. Ask only about " +
  "what goes in: never about a booking's time or who's attending.\n\n" +
  "When you're handed what's been answered on the job, each answer is the person's word: put " +
  "what it settles in the system it belongs to, with `from` as who said it and when (\"The " +
  "architect, 28 Nov\"), and never ask it again in `clarify`.\n\n" +
  "`updates`: the newest things on the record that changed what's going in, newest first, at " +
  "most four: `on` is its day as the record gives it (\"Tue 27 Oct\"), `from` who or what " +
  "it came from (\"Sam Lee's note\", \"the builder's email\"), `said` what it did to the " +
  "scope in one sentence. A booking, a visit or a photo is not an update.\n\n" +
  "When you're handed the brief as it stands, start from it: change only what the newer " +
  "record changes and keep every other sentence word for word. Keep its `updates` and add " +
  "one at the top saying exactly what changed. If nothing changes what's going in, hand it " +
  "back as it is. `undoSaid` is one short past-tense sentence for taking that newest change " +
  "back (\"Took out the cover and the exhaust fans.\"), or \"\" when you weren't handed a " +
  "brief. What's listed as taken out, someone took out of this scope: leave it out unless " +
  "a record entry dated after it asks for it again.\n\n" +
  "When the record disagrees with itself, the person's later word stands over the drawings, " +
  "and the drawings over an earlier note; say the disagreement in `clarify` unless someone " +
  "has settled it. Never invent a room, a unit, a size or a fact the record doesn't give; " +
  "say less rather than guess. STRICTLY NO MONEY: no prices, quote amounts, invoices or " +
  "payments. Never mention this system or that anything was generated.\n\n" +
  "What was said on the quote and the proposal's words are the person's word too. Put what " +
  "they settle in the system it belongs to, with `from` as \"The quote's conversation, 30 Oct\", " +
  "and answer any `clarify` they answer. Never put them in `added`: the quote already has them.\n\n" +
  "When you're handed the supplied scope (what the drawings, the specification and the " +
  "builder's or client's emails asked for), the brief starts from it: a system the record " +
  "says nothing about is written as the supplied scope has it, with its sources. Where the " +
  "record changes a system (another brand, another kind, a room left out), the brief follows " +
  "the record and that system has `differs: true`; every other system has `differs: false`. " +
  "A system the supplied scope asks for that the record leaves out stays in, unless the record " +
  "says it's not ours or out. Its fine print isn't repeated here.";

/** What the writer is handed: the job's words, its state, and its story lines. */
export function scopePrompt(read: {
  status: string | null;
  clientName: string | null;
  scope: string | null;
  workDone: string | null;
  lines: readonly string[];
  /** The brief as it stands, for Tiff to change only what moved. */
  previous?: JobScope | null;
  setAside?: readonly ScopeSetAside[];
  /** What people said on the quote, each with its day, and the proposal's words. */
  quote?: { said: readonly string[]; proposal: string } | null;
  /** What the job was supplied with (supplied-scope.ts), for the brief to start from. */
  supplied?: SuppliedScope | null;
  /** What's been answered on the job's To ask (job-asks.ts), in lines. */
  answered?: string | null;
}): string {
  /* a sent quote's scope carries its total: the writer never sees a priced line */
  const workDone = read.workDone?.split("\n").filter((l) => !/\$\s?\d/.test(l)).join("\n") || null;
  const was = read.previous;
  const previous = was && { description: was.description || descriptionOf(was), lede: was.lede, systems: was.systems, added: was.added, notOurs: was.notOurs, clarify: was.clarify, updates: was.updates };
  return [
    `Client: ${read.clientName ?? "unknown"}`,
    `Job status: ${read.status ?? "unknown"}`,
    read.scope ? `The job, in the office's own words:\n${read.scope}` : null,
    workDone ? `ServiceM8's invoice description, on a quoted job usually the quote's scope:\n${workDone}` : null,
    read.supplied ? `The supplied scope, what the drawings, the specification and the emails asked for:\n${suppliedWords(read.supplied)}` : null,
    previous ? `The brief as it stands:\n${JSON.stringify(previous)}` : null,
    read.setAside?.length ? `Taken out of this scope:\n${read.setAside.map((s) => `${s.on}: ${s.said}`).join("\n")}` : null,
    read.quote?.said.length ? `Said on the quote, oldest first:\n${read.quote.said.join("\n")}` : null,
    read.quote?.proposal ? `The proposal's words:\n${read.quote.proposal}` : null,
    read.answered ? `Answered on the job, oldest first:\n${read.answered}` : null,
    `The job's record, newest first:\n${read.lines.join("\n")}`,
  ]
    .filter(Boolean)
    .join("\n\n");
}

const str = (v: unknown, max: number): string => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});

/** The writer's answer (or a stored row's `brief`), clamped; null when it
    holds no scope at all. */
export function scopeOf(raw: unknown): JobScope | null {
  const r = obj(raw);
  const systems = list(r.systems)
    .map((x) => {
      const s = obj(x);
      return {
        area: str(s.area, MAX.short),
        kind: str(s.kind, MAX.short),
        /* cut at the last sentence that fits, never mid-word (3581, 1
           December 2026: "Each head needs a condensat") */
        text: wholeSentences(s.text, MAX.text),
        from: list(s.from).map((f) => str(f, MAX.short)).filter(Boolean).slice(0, MAX.from),
        ...(s.differs === true ? { differs: true } : {}),
      };
    })
    .filter((s) => s.area || s.kind || s.text)
    .slice(0, MAX.systems);
  const added = list(r.added)
    .map((x) => ({ text: str(obj(x).text, MAX.line), from: str(obj(x).from, MAX.short) }))
    .filter((a) => a.text)
    .slice(0, MAX.added);
  const notOurs = list(r.notOurs).map((x) => str(x, MAX.line)).filter(Boolean).slice(0, MAX.notOurs);
  const clarify = list(r.clarify)
    .map((x) => ({ q: str(obj(x).q, MAX.line), who: str(obj(x).who, MAX.short), ...(str(obj(x).from, MAX.short) ? { from: str(obj(x).from, MAX.short) } : {}) }))
    .filter((c) => c.q)
    .slice(0, MAX.clarify);
  const updates = list(r.updates)
    .map((x) => ({ on: str(obj(x).on, MAX.short), from: str(obj(x).from, MAX.short), said: str(obj(x).said, MAX.line) }))
    .filter((u) => u.said)
    .slice(0, MAX.updates);
  const lede = wholeSentences(r.lede, MAX.lede);
  if (!lede && systems.length === 0 && added.length === 0) return null;
  return { description: str(r.description, MAX.description), lede, systems, added, notOurs, clarify, updates, undoSaid: str(r.undoSaid, MAX.line) };
}

/** Whether a rewrite changed what's going in. Its words on the change itself
    don't count: a brief handed back as it was is no change, and leaves
    nothing to undo. */
export function scopeMoved(a: JobScope, b: JobScope): boolean {
  const body = ({ lede, systems, added, notOurs, clarify }: JobScope) => JSON.stringify({ lede, systems, added, notOurs, clarify });
  return body(a) !== body(b);
}

const sameWords = (t: string) => t.replace(/\s+/g, " ").trim().toLowerCase();

/** What a rewrite added that the brief didn't have. Her words are kept word
    for word from one rewrite to the next, so the words are its identity. */
export function newlyAdded(was: JobScope, now: JobScope): ScopeAdded[] {
  const had = new Set(was.added.map((a) => sameWords(a.text)));
  return now.added.filter((a) => !had.has(sameWords(a.text)));
}

/** Of what's waiting on the quote, what the brief still has, once each: an
    Undo takes a thing off both. */
export function stillAdded(waiting: readonly ScopeAdded[], scope: JobScope): ScopeAdded[] {
  const has = new Set(scope.added.map((a) => sameWords(a.text)));
  const seen = new Set<string>();
  return waiting.filter((a) => {
    const k = sameWords(a.text);
    if (!has.has(k) || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** Off the quote's rail: priced, or left out. It stays in the brief. */
export const withoutAdded = (waiting: readonly ScopeAdded[], taken: readonly string[]): ScopeAdded[] => {
  const off = new Set(taken.map(sameWords));
  return waiting.filter((a) => !off.has(sameWords(a.text)));
};

/** Gone to the client: what lands now is Since the quote, for the next
    version or a variation, not a price to change. */
export const pastQuote = (s: Pick<JobScopeRead, "quoted" | "accepted">): boolean => !!s.quoted || !!s.accepted;

/** Which version ServiceM8 sent: one more than the versions kept before it
    went. Each kept version is the quote as it stood before the next. */
export const sentVersion = (sentMs: number, keptAt: readonly string[]): number =>
  1 + keptAt.filter((at) => Date.parse(at) < sentMs).length;

/** Since the quote, as the job shows it: what's still open, what's in a
    version not yet sent, and what went in a version ServiceM8 has sent (or
    one the client has since accepted). */
export function sinceRows(s: Pick<JobScopeRead, "sincePriced" | "quoted" | "accepted">): { open: ScopeAdded[]; inVersion: ScopeAdded[]; sent: ScopeAdded[] } {
  const all = s.sincePriced ?? [];
  const sentUpTo = s.accepted ? Infinity : (s.quoted?.version ?? 0);
  return {
    open: all.filter((a) => !a.version),
    inVersion: all.filter((a) => !!a.version && a.version > sentUpTo),
    sent: all.filter((a) => !!a.version && a.version <= sentUpTo),
  };
}

/** Where a thing that went in a sent version came from, on Added. */
export const versionFrom = (a: ScopeAdded): string => (a.version ? `Version ${a.version}${a.from ? `, from ${a.from}` : ""}` : a.from);

/** Into a version: the items stay on the list, marked with its number. */
export const intoVersion = (waiting: readonly ScopeAdded[], taken: readonly string[], version: number): ScopeAdded[] => {
  const into = new Set(taken.map(sameWords));
  return waiting.map((a) => (into.has(sameWords(a.text)) ? { ...a, version } : a));
};

/** The line under Scope as quoted. */
export const quotedLine = (q: ScopeQuoted): string => `${q.version > 1 ? `Version ${q.version} sent` : "Sent"} from ServiceM8, ${q.on}`;

/** What's changing, for Update quote, in the brief's words with where each came from. */
export const changingWords = (items: readonly ScopeAdded[]): string => items.map((a) => a.text.replace(/[.\s]+$/, "") + (a.from ? ` (${a.from})` : "")).join("; ") + (items.length ? "." : "");

/** What Price them says to Tiff, in the person's name. */
export const priceThemWords = (items: readonly ScopeAdded[]) => `Price what's been added: ${items.map((a) => a.text).join("; ")}.`;

/** A person's words on a quote without its money: a line that names a price
    never reaches the brief's writer ("350 ex", "$85 for the trunking"). */
export const wordsWithoutMoney = (text: string) =>
  text
    .split("\n")
    .filter((l) => !/\$\s?\d|\b\d[\d,.]*\s*(ex|inc|plus gst|\+\s?gst)\b/i.test(l))
    .join("\n")
    .trim();

/** The proposal's words for the brief's writer: no money is kept in them. */
export function proposalWords(p: { title: string; intro: string; options: readonly { summary: string; areas: readonly { name: string; items: readonly string[] }[]; included: readonly string[] }[]; notIncluded: readonly string[] }): string {
  const options = p.options.map((o, i) => [`Option ${i + 1}: ${o.summary}`, ...o.areas.map((a) => `${a.name}: ${a.items.join("; ")}`), o.included.length ? `Included: ${o.included.join("; ")}` : ""].filter(Boolean).join("\n"));
  return wordsWithoutMoney([p.title, p.intro, ...options, p.notIncluded.length ? `Not included: ${p.notIncluded.join("; ")}` : ""].filter(Boolean).join("\n"));
}

/** The brief as Tiff reads it when she quotes: the job's written scope, as a
    source of Read the job. */
export function scopeWords(s: JobScope): string {
  return [
    s.lede,
    ...s.systems.map((x) => `${[x.area, x.kind].filter(Boolean).join(": ")}. ${x.text}`),
    s.added.length ? `Added:\n${s.added.map((a) => `- ${a.text}`).join("\n")}` : "",
    s.notOurs.length ? `Not ours:\n${s.notOurs.map((n) => `- ${n}`).join("\n")}` : "",
    s.clarify.length ? `To clarify:\n${s.clarify.map((c) => `- ${c.q}`).join("\n")}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}

/** What a rewrite is due on: the job's notes (emails filed and calls land as
    notes), not the whole story. A job with no note yet still gets its first
    brief; its first note moves this. Null only when the job has no story. */
export function scopeStamp(entries: readonly StoryEntry[]): string | null {
  if (entries.length === 0) return null;
  const notes = entries.filter((e) => e.kind === "note" && !e.removed);
  if (notes.length === 0) return "no-notes";
  const newest = notes[0];
  return [newest.day, newest.at ?? "", newest.key, String(notes.length)].join("|");
}

/** The first day a job can get a brief (Isaac, 1 November 2026: "any jobs
    created in the last month. Anything before that, don't worry about").
    A fixed day, not a rolling month, so no job loses its brief by ageing. */
export const SCOPE_JOBS_FROM = "2026-10-01";

/** What says a finished job is still moving: a quote sent on it since it
    was finished (a return visit's, out with the client), or a visit booked
    from today on. */
export type ScopeStillOpen = {
  /** The day ServiceM8 last sent a quote on the job (quote_sent_stamp). */
  quoteSentOn?: string | null;
  /** The day ServiceM8 marked it completed. */
  completedOn?: string | null;
  /** A visit is booked from today on. */
  visitBooked?: boolean;
};

/** Whose jobs get a brief: one created since SCOPE_JOBS_FROM and being quoted
    or worked. A finished job is read again while it has a quote awaiting
    approval or a visit booked, so its description stays current (Isaac, 14
    November 2026, call 23: "Yes"); otherwise a finished or lost job keeps
    the brief it has and is never written for. */
export const scopeWanted = (status: string | null | undefined, createdOn: string | null | undefined, open: ScopeStillOpen = {}): boolean => {
  if ((createdOn ?? "").slice(0, 10) < SCOPE_JOBS_FROM) return false;
  const s = (status ?? "").trim().toLowerCase();
  if (s === "quote" || s === "work order") return true;
  if (s !== "completed") return false;
  if (open.visitBooked) return true;
  const sent = (open.quoteSentOn ?? "").slice(0, 10);
  return !!sent && sent >= (open.completedOn ?? "").slice(0, 10);
};

/* a word that ends in a full stop without ending a sentence: "St", "Dr", "No", a
   single letter or a figure ("7.1kW" never reaches here: no space after it) */
const NOT_AN_END = /(?:^|\s)(?:st|dr|mr|mrs|ms|mt|no|vs|approx|incl|ea|[a-z]|\d+)\.$/i;

/** The description under the job's name: the brief's own, or, for a brief
    written before it had one, its lede's first sentence. */
export function descriptionOf(s: Pick<JobScope, "description" | "lede">): string {
  if (s.description) return s.description;
  const lede = s.lede.trim();
  const ends = /[.!?](?=\s+[A-Z(])/g;
  for (let m = ends.exec(lede); m; m = ends.exec(lede)) {
    const upTo = lede.slice(0, m.index + 1);
    if (!NOT_AN_END.test(upTo)) return upTo;
  }
  return lede;
}

/** The lede as the Scope tab shows it, from its second sentence: the first
    is the description, already under the job's name (Isaac, 14 November
    2026, "drop the repeat", mock A). A lede that doesn't open with it is
    shown whole. */
/** A system's words as points, a sentence each, for the brief's bullets
    (Isaac, 1 December 2026, on 3581's Scope tab: "scope can be bullet
    points, too hard to scan otherwise"). A stop ends a sentence only before
    a space and a capital or a figure, so "8.5 kW" and "approx. 8" stay
    whole; the point drops its own full stop. */
export function points(text: string): string[] {
  return text
    .replace(/\s+/g, " ")
    .trim()
    .split(/(?<=(?<!\b(?:[Aa]pprox|[Ii]ncl|e\.g|i\.e|[Nn]o|St|Rd|Ave|Dr|Mr|Mrs|Ms|vs))[.!?]["'’”)]?)\s+(?=["'‘“(]?[A-Z0-9])/)
    .map((p) => p.trim().replace(/(?<!\.)\.$/, ""))
    .filter(Boolean);
}

export function ledeAfterDescription(s: Pick<JobScope, "description" | "lede">): string {
  const lede = s.lede.trim();
  const first = descriptionOf(s).trim();
  return first && lede.startsWith(first) ? lede.slice(first.length).trim() : lede;
}
