/* The note router — server only.

   A note is not a notepad entry. Someone says "tell Lyle he needs to order
   the grilles for Smith St, and the middle rooftop unit tripped again on
   Tuesday", and three different things should happen: a task assigned to
   Lyle, an issue-log entry against that unit, and nothing else invented.
   This module turns the sentence into a PROPOSAL of those things.

   THREE LANES, ONE CALL:
     ACTION  tasks · visits to book (note-visit) · costs (note-cost)
             · variations (note-variation) · bring-items · board flags
     DATA    progress bullets · commissioning entries · recurring-issue log
             · plain_note, because a note is allowed to just be a note
     ASK     clarify, when intent or assignee is genuinely ambiguous —
             the model asks rather than guessing

   NOTHING HERE APPLIES ANYTHING. It returns a proposal, and only the
   server's writer turns one into rows (`fileNote`, actions/workboard-notes).

   THE TIFF MODAL FILES WITHOUT A CARD (Isaac, 2026-09-25), so the safety
   model moved: the proposal is still only a proposal here, but `fileNote`
   files it the moment nothing is left to ask, and Undo is the net. Which is
   why a modal read (`askWho`) turns a task with nobody on it into a question
   here rather than leaving it for a dropdown the modal doesn't have, and
   asks for a line Tiff says back (`speak`). Both are off unless the caller
   turns them on: the review card read without them, with the prompt, schema
   and words it always had, until it went with the old capture UI
   (2026-09-27). Every read the app makes now turns both on.

   TWO LAYERS OF VALIDATION, ON PURPOSE. `output_config.format` guarantees
   the SHAPE — valid JSON matching the schema, no parsing roulette. It cannot
   guarantee the SEMANTICS: that "Lyle" is a real person in this org, that a
   severity is one we render, that an unresolvable name becomes a question
   instead of a guess. `shapeProposal` does that, and it is pure so the rules
   are tested without a network call. */

import { SONNET_FALLBACK } from "@/lib/tiff/sonnet-fallback";
import Anthropic from "@anthropic-ai/sdk";
import { HHMM, isRemindKind, type RemindKind } from "@/lib/dashboard/reminders";
import { taskWords } from "@/lib/dashboard/task-words";
import { RECORD_IN_ENGLISH, RECORD_LANGUAGE } from "@/lib/lang/policy";
import { englishProposal } from "./note-english";
import { planRows, type PlanRow } from "./note-draft";
import {
  VISITS_MAX,
  VISIT_PARTS,
  isVisitPart,
  visitDay,
  visitMinutes,
  visitStart,
  type ProposedVisit,
} from "./note-visit";
import { COSTS_MAX, COST_CATEGORIES, GST_BASES, costFields, costRowLine, type ProposedCost } from "./note-cost";
import { PAID_WITH } from "@/lib/expenses/claim";
import { VARIATIONS_MAX, variationFields, variationRowLine, type ProposedVariation } from "./note-variation";
import { MOVES_MAX, moveFields, type ProposedMove } from "./note-move";
import { LINES_SCHEMA, SKILL_KINDS, SKILL_RULES, SKILL_TOOLS, skillWho, skillsOf, type ProposedSkill } from "./note-skills";
import { ANYONE, type EarlierTurn, type TiffRoom, type Turn, type WhoAsk } from "./note-turns";
import { looksLikeName } from "@/lib/staff/aliases";
import { jobNamedOf, type JobNamed } from "./note-job";
import { logUsage } from "@/lib/tiff/usage";

/* Opus 5.5: the routing decision is the whole product. A cheaper model that
   mis-assigns "tell Lyle" to the wrong Lyle, or reads an urgent flag as a
   bullet point, costs more in trust than the tokens save. Thinking is always
   on here and shares the max_tokens budget with the response, which is why
   the budget is generous for such a small output; effort is the only lever
   (DEFAULT_EFFORT). Exported for the reader of ServiceM8 asks
   (./mention-brain), which is the same router reading the same kind of words.

   From Opus 5 on 2026-10-15 (Isaac): the same tokenizer at $4/$20 a million
   against $5/$25, and cache reads at $0.20 against $0.50, so the same note
   costs about a fifth less. Whether a Sonnet or a Haiku could take the chair
   is P4's question (src/lib/tiff/probes), answered on real notes before the
   line moves again. */
export const MODEL = "claude-opus-5-5";
/* WHO READS A NOTE FIRST: Haiku 5.5 (Isaac, 29 November 2026: "wed go broke
   on api", then "use haiku if its good enough"). On the fourteen notes of
   that morning's prod walk it filed what Opus filed on twelve, the same lane
   and the same job, at 0.06c a note against Opus's 1.6c and no slower; on
   one it kept a job line only as a site note. A read Haiku can't finish
   (refused, out of room, an error) is read again by Opus, so the words are
   never kept as said for want of the cheap model. */
export const NOTE_MODEL = "claude-haiku-5-5";

/* The same refusal fallback as brain/ask.ts. Opus 5.5 adds a biology screen
   to the classifiers, and site notes talk about legionella, mould and dead
   possums in the ceiling; a false decline would otherwise lose the routing
   and keep only the words. */
export const FALLBACK_BETA = "server-side-fallback-2026-06-01";
export const FALLBACKS = [{ model: "claude-opus-4-8" }];
const MAX_TOKENS = 16_000;

/* MEASURED, NOT ASSUMED. At `high` — the API default, and what this shipped
   with — routing took 6.0–9.0 s on production while the transcript it works
   from took 0.86 s. Nine seconds to sort two sentences into a task and a
   flag is most of a ten-second wait, and Isaac has now reported it twice.

   `medium` because Anthropic's own guidance for this model is to start at
   `high` and SWEEP DOWN: low and medium are unusually strong on Opus 5,
   giving strong quality "at a fraction of the tokens and latency". This is
   the second rung, not the bottom.

   `low` since 2026-09-27, measured again. The universal-Tiff probes read
   the real notes in the diary through this router at medium and at low
   (src/lib/tiff/probes, `TIFF_PROBE=p0effort`): the same rows on 14 of 15,
   where medium agrees with ITSELF on about 42 of 47, and nobody given the
   wrong work. Low was 1.3 s faster at the median (3.5 s against 4.8 s),
   2.6 s faster at p90, and about 8% cheaper. Isaac decided the split the
   same day: low for filing notes and moving the screen, medium for answering
   questions and the Library.

   The file's original argument still stands: the routing decision IS the
   product, and a mis-assigned "tell Lyle" costs more trust than the tokens
   save. Watch the Tiff modal's plans — if assignees or dates start coming
   back wrong, this is the line to move back, to `medium` first. */
const DEFAULT_EFFORT = "low" as const;

/* ── what a proposal is ───────────────────────────────────────────────── */

export const SEVERITIES = ["info", "warn", "urgent"] as const;
export type Severity = (typeof SEVERITIES)[number];

/** The house guard convention (cf. `isProjectStage`, `isReadinessKey`): the
    list and the test that narrows to it live together, so adding a severity is
    one edit rather than three. */
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export const isSeverity = (v: unknown): v is Severity =>
  (SEVERITIES as readonly unknown[]).includes(v);

export type ProposedTask = {
  title: string;
  detail: string;
  /** Resolved staff_profile id, or null when nobody could be matched. */
  assigneeId: string | null;
  /** What the note actually said — shown on the card when unresolved. */
  assigneeHint: string;
  dueHint: string;
  /** The day the hint resolves to, as an ISO date, or "" when the note named
      no day it could pin down. Isaac, 2026-08-02: told that "Dane's supposed
      to pick them up tomorrow", the card should have tomorrow's date in the
      box. This used to say "the person confirming picks the real date" and
      left it empty — which is a fine principle for "before the next visit"
      and a silly one for "tomorrow". Still shown in an editable date field:
      the model proposes, the person confirming sees it and can change it. */
  dueDate: string;
  /** The time of day to be nudged at, "HH:MM" on the workspace's clock, or ""
      when the note asked for no particular time.

      THIS IS WHAT MAKES A REMINDER A REMINDER. "Remind me to do that on Monday
      morning" used to arrive here as a Monday and nothing else — `dueDate` is a
      day, and the word "morning" had nowhere to go. A task with a day and a
      time is a reminder; a task with only a day is an ordinary task, as it has
      always been. */
  remindTime: string;
  /** How to read `remindTime`: be doing it THEN, or be finished BY then.

      "Get the crane truck back in the yard by four" and "service the Hilux at
      half seven" are the same shape of sentence and the opposite instruction,
      and until this field existed both arrived as a moment with no way to
      tell them apart. Only meaningful alongside a `remindTime`; `at` when
      there is none, which is what every reminder written before this meant. */
  remindKind: RemindKind;
};

export type ProposedFlag = { message: string; severity: Severity };
export type ProposedEntry = { body: string; equipmentHint: string };
/** A LEARN row — technique worth teaching the whole org, offered for the
    knowledge base. Title is what the library card will say; body is the
    method itself, written to be read by someone who wasn't there. */
export type ProposedKbEntry = { title: string; body: string };

export type NoteProposal = {
  tasks: ProposedTask[];
  /** A visit to book on the job (v2 step 6, slice B): "book commissioning
      for Friday arvo". Booked through Book in's gate when it has a clear
      time, asked first when it hasn't (note-visit). Empty on every proposal
      stored before the lane. */
  visits: ProposedVisit[];
  /** A booking already made, moved to another time (Isaac, 2 November
      2026: "Move ... my booking this afternoon to Friday, seven AM"):
      found among the person's bookings and moved through the Schedule's
      own change once they say so (note-move). Never a visit, a task or a
      job note. Absent on every proposal stored before the lane. */
  moves?: ProposedMove[];
  /** A cost spent for the job (v2 step 6, slice C): "$85 at Reece for
      fittings". Filed through the expense form's own action, or asked
      first when it has no amount (note-cost). Empty on every proposal
      stored before the lane. */
  costs: ProposedCost[];
  /** A change the client wants to the accepted quote (v2 step 6, slice
      D): "the client wants a return grille added in Bed 2". Started as a
      variation's draft through the quote page's own `startVariation`, never
      priced or sent (note-variation). Empty on every proposal stored before
      the lane. */
  variations: ProposedVariation[];
  bringItems: string[];
  flags: ProposedFlag[];
  progressBullets: string[];
  commissioningEntries: ProposedEntry[];
  issueEntries: ProposedEntry[];
  /** The fourth lane (Isaac, 2026-08-06): reusable know-how, published to
      the KB on tick — never automatically. "Got the E6 clear by powering
      the outdoor board separately" is a kb_entry; "cleared the E6" is not. */
  kbEntries: ProposedKbEntry[];
  /** Tiff's skills (note-skills, Isaac, 17 November 2026): materials used,
      time on the job, a status, a new job, a block, a photo, leave, fuel, a
      vehicle problem, a site note, a contact, stock, quote lines, a swap.
      Absent on every proposal stored before them. */
  skills?: ProposedSkill[];
  plainNote: string;
  /** THE NOTE ITSELF, tidied (Isaac, 26 October 2026): the whole of what was
      said, as the job's diary keeps it and ServiceM8 gets it, one note for
      both. The ums and false starts go; every figure, name and model stays;
      a person it asks something of is their ServiceM8 handle. Filed on a job
      only through note-tidy's `jobNoteWords`, which keeps the words as said
      when a figure went missing. "" on every proposal stored before it. */
  jobNote: string;
  /** What Tiff tells the person, in one or two short sentences, in the
      language they spoke (the Tiff modal, 2026-09-25). The ONE field that is
      not a record: nobody else reads it, so it is not written in English, and
      `englishProposal` leaves it alone. It says what she will file and ends
      with the question when `clarify` is set. It never says anything is done
      — nothing is, until `fileNote` runs and says "Done." itself. "" when the
      model said nothing, on every read without `speak` (the old review
      card's), and on every proposal stored before the field. */
  say: string;
  /** Set when the note can't be routed without a human answering something.
      `who` when the answer is a person (bug 88, Isaac, 24 November 2026: "It
      should be a dropdown. With... The label, anyone, and then specific staff
      underneath"): the options are then everyone who can be given work, by
      their full name, the speaker among them rather than a "Me" beside
      them, and, for a person to GO somewhere, "Anyone" first. The apps draw
      them as one dropdown under `WHO_LABEL[who]`. */
  clarify: { question: string; options: string[]; who?: WhoAsk } | null;
  /** The job the words name, when the note was said on none (note-job):
      found among the business's ServiceM8 jobs by `fileNote`, never by the
      model. Absent when the words name none, and on every proposal stored
      before it. */
  jobNamed?: JobNamed;
};

export type { WhoAsk } from "./note-turns";

/** `aliases`: the other names they go by — the preferred name on their card
    and the nicknames Tiff has learned (lib/staff/aliases.ts). */
export type NoteStaff = { id: string; fullName: string; aliases?: string[] };

export type NoteContext = {
  /** The model that reads it; Opus 5.5 unless said (the comparison runs). */
  model?: string;
  /** People this note could name. First names are how they'll be referred to. */
  staff: NoteStaff[];
  /** "Smith St — ducted change-over", so the model can ground a reference. */
  targetLabel?: string;
  /** Equipment already known at this site, for grounding "the middle one". */
  equipment?: string[];
  /** The account's ServiceM8 people and their handles, for a job note's
      mentions (sm8Roster): "David Hann" is @davidhann. */
  handles?: { name: string; handle: string }[];
  /** What the org already knows about this job — the router's MEMORY
      (2026-08-06, the brain tool layer). Before this, the model met every
      note as a stranger: "tripped again" carried no again, and a repeat
      issue came back worded slightly differently so the occurrence counter
      never bumped. Fetched by the caller through lib/brain/tools. */
  history?: {
    issues: { summary: string; occurrences: number; lastSeen: string }[];
    flags: string[];
    recentNotes: string[];
  };
  /** The day the note was dictated, so "Tuesday" resolves to a real date. */
  todayISO: string;
  /** WHO IS SPEAKING. The router met every note anonymously, so "remind me"
      resolved to nobody, the task came back unassigned, and the card refused to
      save the one task a person is most certain about — their own. The author
      is not merely another name in `staff`: `me` has to beat every name in the
      workspace, and only this field knows which one it is. */
  author?: NoteStaff;
  /** The author's normal working day on the workspace's clock ("06:30",
      "15:00"), so vague times land where their day actually starts and ends
      rather than on somebody's idea of morning. Their own hours where they
      keep them, the workspace's otherwise. */
  dayStart?: string;
  dayEnd?: string;
  /** Where the words were said, when the Tiff modal or an entry box sent
      them: a hint about what a bare instruction most likely is. */
  room?: TiffRoom;
  /** ASK WHO rather than leave a task with nobody on it. The Tiff modal has
      no assign dropdown — it asks — so for its notes a task nobody can be
      matched to becomes a question, the way two Lyles already do. The old
      review card had the dropdown and read without it: this is off unless
      the caller turns it on, and every read the app makes now does. */
  askWho?: boolean;
  /** TIFF SPEAKS BACK. The Tiff modal shows her own line above the plan, so
      for its notes the router is told about `say` (`sayBlock`) and given a
      tool for it (`noteTools`). The old review card showed no
      line, and a prompt that asks for one changes what it routes: with it,
      the card asked questions it never used to and asked them in the
      speaker's language (a real-notes check, 2026-09-26). So its notes were
      read with the prompt and schema they always had: this is off unless
      the caller turns it on, and every read the app makes now does. */
  speak?: boolean;
  /** THE CONVERSATION BEFORE THIS NOTE, when the Tiff modal sends a new note
      after Tiff has already answered or filed something: context to read the
      note by ("and the same for Smith St"), never more to file. Shaped and
      capped by `earlierTurns` before it gets here. */
  earlier?: readonly EarlierTurn[];
  /** A receipt photo came with the note (v2 step 6, slice C): it is a cost,
      and its figures are read off the photo by the receipt reader, not by
      the router. Said after the cache mark, only when it is true. */
  receipt?: boolean;
};

export type NoteBrainResult =
  | { ok: true; proposal: NoteProposal }
  | { ok: false; error: string };

/* ── the lanes' schema: each lane's tool holds its part (`noteTools`) ── */

/* Structured outputs forbid recursion and length/numeric constraints, and
   require additionalProperties:false plus every property listed in
   `required`. So absence is expressed as an empty string or empty array
   rather than an optional field — one less shape to defend against. */
const str = { type: "string" } as const;
const strArray = { type: "array", items: { type: "string" } } as const;

/** Exported for the test that reads it: every lane the model is allowed to
    fill must reach the proposal, or what it put there reaches nobody. */
export const NOTE_SCHEMA = {
  type: "object",
  properties: {
    tasks: {
      type: "array",
      items: {
        type: "object",
        properties: {
          title: str,
          detail: str,
          assignee_hint: str,
          due_hint: str,
          due_date: str,
          remind_time: str,
          remind_kind: { type: "string", enum: ["at", "by"] },
        },
        required: [
          "title",
          "detail",
          "assignee_hint",
          "due_hint",
          "due_date",
          "remind_time",
          "remind_kind",
        ],
        additionalProperties: false,
      },
    },
    /* No nullable field: "" and 0 say not-said, as everywhere here (a
       schema may carry at most 16 nullable fields). */
    visits: {
      type: "array",
      items: {
        type: "object",
        properties: {
          work: str,
          assignee_hint: str,
          day: str,
          start: str,
          part: { type: "string", enum: [...VISIT_PARTS] },
          minutes: { type: "integer" },
        },
        required: ["work", "assignee_hint", "day", "start", "part", "minutes"],
        additionalProperties: false,
      },
    },
    /* None nullable: "" is not said. */
    moves: {
      type: "array",
      items: {
        type: "object",
        properties: {
          who_hint: str,
          booking: str,
          from_day: str,
          from_start: str,
          from_part: { type: "string", enum: [...VISIT_PARTS] },
          to_day: str,
          to_start: str,
        },
        required: ["who_hint", "booking", "from_day", "from_start", "from_part", "to_day", "to_start"],
        additionalProperties: false,
      },
    },
    /* None nullable either: 0 is no amount and no GST said, "" no day. */
    costs: {
      type: "array",
      items: {
        type: "object",
        properties: {
          amount: { type: "number" },
          gst: { type: "number" },
          gst_basis: { type: "string", enum: [...GST_BASES] },
          supplier: str,
          what_for: str,
          category: { type: "string", enum: [...COST_CATEGORIES] },
          day: str,
          paid_with: { type: "string", enum: [...PAID_WITH] },
          payer_hint: str,
        },
        required: ["amount", "gst", "gst_basis", "supplier", "what_for", "category", "day", "paid_with", "payer_hint"],
        additionalProperties: false,
      },
    },
    variations: {
      type: "array",
      items: {
        type: "object",
        properties: { what: str, lines: LINES_SCHEMA },
        required: ["what", "lines"],
        additionalProperties: false,
      },
    },
    bring_items: strArray,
    flags: {
      type: "array",
      items: {
        type: "object",
        properties: {
          message: str,
          severity: { type: "string", enum: [...SEVERITIES] },
        },
        required: ["message", "severity"],
        additionalProperties: false,
      },
    },
    progress_bullets: strArray,
    commissioning_entries: {
      type: "array",
      items: {
        type: "object",
        properties: { body: str, equipment_hint: str },
        required: ["body", "equipment_hint"],
        additionalProperties: false,
      },
    },
    issue_entries: {
      type: "array",
      items: {
        type: "object",
        properties: { summary: str, equipment_hint: str },
        required: ["summary", "equipment_hint"],
        additionalProperties: false,
      },
    },
    kb_entries: {
      type: "array",
      items: {
        type: "object",
        properties: { title: str, body: str },
        required: ["title", "body"],
        additionalProperties: false,
      },
    },
    plain_note: str,
    job_note: str,
    clarify_needed: { type: "boolean" },
    clarify_question: str,
    clarify_options: strArray,
  },
  required: [
    "tasks",
    "visits",
    "moves",
    "costs",
    "variations",
    "bring_items",
    "flags",
    "progress_bullets",
    "commissioning_entries",
    "issue_entries",
    "kb_entries",
    "plain_note",
    "job_note",
    "clarify_needed",
    "clarify_question",
    "clarify_options",
  ],
  additionalProperties: false,
} as const;

/* The Tiff modal's schema is the plain one with `say` in it, after the
   lanes and ahead of the question, and every property still required. */
const { clarify_needed, clarify_question, clarify_options, ...LANES } = NOTE_SCHEMA.properties;
const TIFF_PROPERTIES = { ...LANES, say: str, clarify_needed, clarify_question, clarify_options };

/** The schema a note is read with when Tiff speaks back (`speak`): the
    plain one, plus the one field she says. `NOTE_SCHEMA` is what a read
    without `speak` is held to — the old review card's, as it always was. */
export const TIFF_NOTE_SCHEMA = {
  ...NOTE_SCHEMA,
  properties: TIFF_PROPERTIES,
  required: Object.keys(TIFF_PROPERTIES) as (keyof typeof TIFF_PROPERTIES)[],
};

/* ── THE LANES AS TOOLS ───────────────────────────────────────────────────

   ONE SMALL TOOL PER LANE (Isaac, 17 November 2026: "Do option 1"). The
   note used to come back as one form, every lane required on every note,
   and the form grew with each lane until Opus 5.5 refused to compile it
   (bug 9, the moves lane of 13 November). Now each lane is a tool of the
   same name, called once with all its items, and a lane a note doesn't need
   is a call not made: "pipes are done" calls job_note and progress_bullets,
   and nothing pays for the other dozen.

   THE SCHEMA STAYS THE ONE TRUTH: every tool's items are the lane's own
   schema from NOTE_SCHEMA, and the calls are put back together into the
   form's shape (`rawFromCalls`) for `shapeProposal`, which has read every
   note since the router began and is not touched.

   NOT STRICT. Strict tools compile into one grammar between them, the same
   limit the form hit, and `shapeProposal` already reads every field as
   untrusted: a title it can't use drops the task, a severity it doesn't
   know is `info`, a date that isn't one is "". */

const items = (schema: unknown) => ({
  type: "object" as const,
  properties: { items: schema },
  required: ["items"],
  additionalProperties: false,
});
const words = { type: "object" as const, properties: { text: str }, required: ["text"], additionalProperties: false };

/** What each lane's tool says it is: a line, the rules say the rest. */
const LANE_TOOLS = [
  ["tasks", "Tasks someone must do later, all of them in one call."],
  ["visits", "Visits to book on the job."],
  ["moves", "Bookings already made, moved to another time."],
  ["costs", "Money spent for the job."],
  ["variations", "Changes the client wants to the accepted quote."],
  ["bring_items", "Things to physically bring next visit."],
  ["flags", "Problems to keep visible on the board until handled."],
  ["progress_bullets", "What was done or found today."],
  ["commissioning_entries", "Readings and settings a commissioning sheet would record."],
  ["issue_entries", "Faults still there, or that keep coming back."],
  ["kb_entries", "Know-how worth teaching the whole team. Sparingly."],
] as const;

/** The tools a note is read with: the lanes, the two notes, the question,
    and Tiff's own line when she speaks back. The same bytes for every note
    of a kind, since tools are the front of the cached prefix. Exported for
    the test that holds every lane of the schema to a tool. */
export function noteTools(speak: boolean): Anthropic.Beta.BetaTool[] {
  return [
    ...LANE_TOOLS.map(([name, description]) => ({
      name,
      description,
      input_schema: items(NOTE_SCHEMA.properties[name]),
    })),
    ...SKILL_KINDS.map((name) => ({
      name,
      description: SKILL_TOOLS[name].description,
      input_schema: items({ type: "array", items: SKILL_TOOLS[name].item }),
    })),
    { name: "plain_note", description: "A remark that is genuinely just a remark.", input_schema: words },
    { name: "job_note", description: "The whole note again, tidied into the note the job keeps.", input_schema: words },
    {
      name: "clarify",
      description: "The one question you must ask before the note can be routed, with its concrete options.",
      input_schema: {
        type: "object",
        properties: { question: str, options: strArray },
        required: ["question", "options"],
        additionalProperties: false,
      },
    },
    {
      name: "job_named",
      description: "The job the note is about, as the words name it: its client or builder, its address or suburb, its job number, or what the work is.",
      input_schema: {
        type: "object",
        properties: { client: str, place: str, number: str, latest: { type: "boolean" }, work: str, open: { type: "boolean" } },
        required: ["client", "place", "number", "latest", "work", "open"],
        additionalProperties: false,
      },
    },
    ...(speak ? [{ name: "say", description: "What you tell the person, in one or two short sentences.", input_schema: words }] : []),
  ];
}

/** The calls put back into the form's shape for `shapeProposal`: a lane
    called twice keeps both lots, a note or a line called twice keeps the
    last, and a question is `clarify_needed`. A call to no tool here is
    dropped. */
export function rawFromCalls(calls: readonly { name: string; input: unknown }[]): Record<string, unknown> {
  const raw: Record<string, unknown> = {};
  const lanes = new Set<string>(LANE_TOOLS.map(([name]) => name));
  const skills = new Set<string>(SKILL_KINDS);
  for (const { name, input } of calls) {
    const i = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
    if (skills.has(name)) {
      /* a skill is one lane of its own, each item marked with its kind */
      const got = (Array.isArray(i.items) ? i.items : []).map((x) => ({ ...(x && typeof x === "object" ? x : {}), kind: name }));
      raw.skills = [...((raw.skills as unknown[]) ?? []), ...got];
    } else if (lanes.has(name)) {
      const got = Array.isArray(i.items) ? i.items : [];
      raw[name] = [...((raw[name] as unknown[]) ?? []), ...got];
    } else if (name === "plain_note" || name === "job_note" || name === "say") {
      if (typeof i.text === "string" && i.text.trim()) raw[name] = i.text;
    } else if (name === "job_named") {
      raw.job_named = i;
    } else if (name === "clarify") {
      raw.clarify_needed = true;
      raw.clarify_question = i.question;
      raw.clarify_options = i.options;
    }
  }
  return raw;
}

/* ── the instruction ──────────────────────────────────────────────────── */

/** The ServiceM8 handles a job note may mention, one line; "" with none,
    so a read without them is the prompt it always was. */
export function handlesBlock(ctx: NoteContext): string {
  const people = (ctx.handles ?? []).filter((h) => h.name.trim() && h.handle.trim()).slice(0, 80);
  if (!people.length) return "";
  return `ServiceM8 handles: ${people.map((h) => `${h.name} @${h.handle}`).join(", ")}.`;
}

/** The "what's already known" block — pure and exported so the tests can pin
    its exact wording without a network call.

    THE ISSUE WORDING RULE IS THE LOAD-BEARING PART. The writer
    (`applyConfirmed`) dedupes issues by EXACT summary match
    (`in("summary", ...)`) — a repeat worded "RTU-2 tripping again" against a
    recorded "Middle rooftop unit tripping" makes a second row, and two rows
    is exactly how a pattern stops being visible. Telling the model the
    recorded wording, and to reuse it verbatim for repeats, is what makes the
    occurrence counter actually count. */
export function historyBlock(ctx: NoteContext): string {
  const h = ctx.history;
  const lines: string[] = [];

  if (h?.issues.length) {
    lines.push("Issues already on record for this job:");
    for (const i of h.issues.slice(0, 10)) {
      lines.push(
        `- "${i.summary}" — ${i.occurrences} ${i.occurrences === 1 ? "time" : "times"}, last ${i.lastSeen}`
      );
    }
    lines.push(
      "If the note describes one of these happening again, write the",
      "issue_entry summary EXACTLY as recorded above — matching wording is",
      "how the log counts a repeat instead of splitting it in two."
    );
  }
  if (h?.flags.length) {
    lines.push(
      "",
      `Flags already active on the board: ${h.flags.slice(0, 8).map((f) => `"${f}"`).join(", ")}.`,
      "Do not raise a flag that repeats one of these."
    );
  }
  if (h?.recentNotes.length) {
    lines.push("", "Recent notes on this job, newest first:");
    for (const n of h.recentNotes.slice(0, 5)) lines.push(`- ${n}`);
  }

  return lines.length ? `\nWhat the workspace already knows:\n${lines.join("\n")}` : "";
}

/** WHEN, AND WHO "ME" IS.

    Exported and kept apart from the prompt for the reason `historyBlock` is:
    the day a note was dictated and the person who dictated it are facts about
    the workspace, not about the ask. There were two prompts once, the site
    note's and the Debrief's, and a copy of this in each drifted within two
    edits; the Debrief's went on 2026-09-25, and this stays one function.

    THE VAGUE-TIME TABLE IS THE POINT. "Monday morning" is the ordinary way to
    say when, and a model left to guess renders it as 9am — an hour and a half
    after an installer's day has already started. The workspace already knows
    when this person starts and finishes, so morning means their morning. */
export function whenBlock(ctx: NoteContext): string {
  const start = ctx.dayStart || "07:00";
  const end = ctx.dayEnd || "15:00";
  return [
    `Today is ${ctx.todayISO}. Resolve relative days against it.`,
    "Write `due_hint` in the note's own plain words, in English ('tomorrow',",
    "'before the next visit'), AND when those words name a day you can work out,",
    "put it in `due_date` as YYYY-MM-DD. 'Tomorrow', 'Monday' and '3 August'",
    "all resolve; 'before the next visit' and 'when the part lands' do not —",
    "leave `due_date` empty for those rather than inventing a day. The person",
    "confirming sees the date and can change it.",
    "",
    "`remind_time` is the time of day to nudge them at, as 24-hour HH:MM on a",
    `working day that runs ${start} to ${end}. Set it when the note asks to be`,
    "reminded, or names a time of day:",
    `  first thing, early, start of the day, ${'"'}morning${'"'} -> ${start}`,
    "  midday, lunch, lunchtime -> 12:00",
    "  afternoon, this arvo, after lunch -> 13:00",
    `  end of the day, before knock-off, close of play -> ${end}`,
    "  tonight, this evening, after work -> 18:00",
    "  a time said outright ('half seven', '2pm') -> that time",
    "When the note asks to be reminded but names no time at all, use",
    `${start} — they asked for a nudge, so a day with no time is a nudge that`,
    "never comes. When the note is not asking to be reminded, leave",
    "`remind_time` empty: an ordinary task has a due date and no alarm.",
    "",
    "`remind_kind` says how to READ that time, and the two are opposites:",
    "  'at' -> be doing it then. A booking, a call, an appointment, and the",
    "     plain nudge someone asked for. 'service at half seven', 'ring him",
    "     at two', 'remind me Monday morning'.",
    "  'by' -> be FINISHED by then. A deadline, a cut-off, a handback.",
    "     'crane truck back in the yard by four', 'off site before three',",
    "     'needs to be done by close of play', 'no later than midday'.",
    "The words to watch are by, before, no later than, until, deadline, and",
    "anything naming a moment the work must already be OVER. If the note just",
    "names when to do the thing, or asks for a nudge, it is 'at'. Use 'at'",
    "when you are unsure: a deadline drawn as an appointment is late advice,",
    "and an appointment drawn as a deadline is a false alarm, but the second",
    "is the one that teaches people to ignore the rail.",
  ].join("\n");
}

/** WHO CAN BE GIVEN WORK, and who is doing the giving.

    Its own function for the same reason as `whenBlock`. The author line
    is the fix for the note that started this: "remind me to check with Lyle"
    produced a perfectly good task with nobody on it, because the router had
    never been told that a "me" was in the room. */
export function whoBlock(ctx: NoteContext): string {
  const names =
    ctx.staff
      .map((s) => (s.aliases?.length ? `${s.fullName} (also called ${s.aliases.join(", ")})` : s.fullName))
      .join(", ") || "nobody on record";
  return [
    `People who can be assigned work: ${names}.`,
    "Put the name exactly as the note said it in `assignee_hint` — do not",
    "correct it to someone on the list. The application resolves names, and",
    "an unresolvable name becomes a question to the author.",
    ctx.author
      ? [
          `The person speaking is ${ctx.author.fullName}. When the note gives a`,
          "job to themselves — 'remind me', 'I need to', 'I'll', 'chase it up",
          "myself' — put `me` in `assignee_hint` rather than their name, and",
          "leave it in whatever language they said it. A task somebody set for",
          "themselves is still a task and still needs a person on it.",
        ].join("\n")
      : "",
    /* Only for the modal's notes: see `askWho`. The shaper asks anyway when
       the model does not, so this line is what lets the model ask in the
       person's own words rather than leave it to the app's. */
    ctx.askWho
      ? [
          "Every task is filed the moment nothing is left to ask, so a task with",
          "nobody on it cannot wait for a dropdown. When the note gives a task or",
          "a visit to nobody and nothing in it says who, call clarify and ask",
          "who, once, with no options: the app offers everyone above. When it",
          "gives a task to a name that is none of the people above, call",
          "clarify and ask who they meant. An answer of 'Anyone' to who goes",
          "means nobody in particular: put `anyone` in that visit's",
          "`assignee_hint`.",
        ].join("\n")
      : "",
  ]
    .filter(Boolean)
    .join("\n");
}

/** WHAT TIFF SAYS BACK. The modal shows the person Tiff's own line above the
    plan, and this is the only instruction about it.

    THE ONE EXCEPTION TO RECORDING IN ENGLISH, and written out rather than
    borrowed: the reply-in-kind rule the answering prompts carry is a whole
    prompt's posture, and this prompt's posture is the opposite (a test in
    lang/policy pins that it never carries both). One field, read once, by the
    person who said the note, is answered in their language; everything else
    stays a record.

    THE QUESTION IS A RECORD TOO, and the block says so in as many words. A
    German note once came back with its `clarify_question` and options in
    German (2026-09-26): told that one field follows the speaker, the model
    let the question follow it as well, and `checkEnglish` passed it. The
    question is stored on the note and its options are answers read back
    against the plan, so they stay in the record language; `say` carries the
    question to the person in theirs. Only in the modal's prompt (`speak`). */
export function sayBlock(): string {
  return [
    "`say` is the one field that is NOT a record: it is what you tell the",
    "person, and only they read it, once. Write it in the language the note",
    `was spoken in — ${RECORD_LANGUAGE} unless the note itself is clearly in`,
    "another language; a note of codes, model numbers and names is English.",
    "One or two short sentences, first names only, plain words: what you are",
    "about to file, for whom and when. When you call clarify, end it",
    "with the question, asked in their language. Never say anything is done,",
    "saved or sent — nothing is, until they have seen it.",
    "",
    "clarify's question and options are records like every other field:",
    `write them in ${RECORD_LANGUAGE}, whatever language the note was spoken`,
    "in. Only `say` follows the language they spoke.",
  ].join("\n");
}

/** What came before this note in the same conversation with Tiff. Already
    dealt with — filed, answered or taken back — so the router is told to use
    it only to understand what the note refers to. Empty on a first note. */
export function earlierBlock(earlier: readonly EarlierTurn[] | undefined): string {
  if (!earlier?.length) return "";
  return [
    "",
    "Earlier in this conversation, before this note. It has been dealt with",
    "already: route nothing from it again. Use it only to understand what the",
    "note refers to (\"the same for Smith St\", \"him\", \"that job\"), and",
    "whether the note carries on something they asked you (A REPLY TO A",
    "LOOKUP IS NOT A NOTE EITHER).",
    ...earlier.map((t) => `${t.who === "tiff" ? "You" : "They"}: ${t.text}`),
  ].join("\n");
}

/** WHERE THEY WERE when they said it. A bare instruction means different
    things typed into a diary and into a task list, and the box knows which
    it was. Home says nothing: it is the door for everything. */
export function roomLine(room: TiffRoom | undefined): string {
  switch (room) {
    case "diary":
      return "They wrote this in their diary. A remark about their day is a plain_note; make a task only when the note asks for something to be done.";
    case "tasks":
      return "They wrote this in their task list, so it is most likely a task. An instruction that names nobody is a task for the person speaking (`me`).";
    case "calendar":
      return "They wrote this in the calendar. A day or a time in it is when the thing happens: put it in due_date and remind_time, as 'at'.";
    default:
      return "";
  }
}

/** What the router is told it is. Exported for the same reason
    `systemPromptFor` is in the KB answerer: the language rule it carries is a
    fact about the workspace rather than about a call, and a test pins it.

    ONE PROMPT. The Debrief had its own, a morning braindump sorted into tasks,
    knowledge and "note lines" with every job-bound lane closed; it went with
    the Debrief (Isaac, 2026-09-24: "the diary, tasks and HeyTiff chat window
    should assist with that"), and its lane went out of the schema with it, so
    the model has nowhere to put words that no card shows. */
export function systemPrompt(ctx: NoteContext): string {
  return systemBlocks(ctx)
    .map((b) => b.text)
    .join("");
}

/** THE SAME PROMPT IN TWO BLOCKS, and the split is for the bill. The rules
    ahead of the roster are the same bytes for every note from every person
    (777 tokens, counted 2026-09-29; the visits rule of 2026-10-18 added 329
    characters, about 110 tokens by the same count's ratio, the costs rule
    of the same day 266 more, about 90, and the variations rule 133 more,
    about 45, so about 1,025 until it is counted again), so the first
    block is marked for the
    prompt cache and a second note inside the hour reads it back at a
    twentieth of the price. Everything from `whoBlock` on names people, days and
    jobs and changes per note, so it rides after the mark.

    The two blocks join to `systemPrompt(ctx)` byte for byte: the first ends
    on the newline the old join would have put there. Nothing in the static
    head may ever interpolate `ctx`; a name or a date in it makes every note
    write the cache and none read it. */
export function systemBlocks(ctx: NoteContext): { type: "text"; text: string; cache_control?: typeof EPHEMERAL }[] {
  return [
    { type: "text", text: `${ROUTER_RULES}\n`, cache_control: EPHEMERAL },
    { type: "text", text: noteFacts(ctx) },
  ];
}

/* An hour, not the default five minutes. A five-minute entry only pays when
   the next note lands inside five minutes, and a small team's notes are often
   further apart than that, so a note could pay the 1.25 times write and read
   nothing back. An hour's write costs twice the input and pays for itself
   from the third note in that hour; the head is the same bytes for every
   HeyTiff workspace on this API key. The log's `cache(r=... w=...)` says
   whether it is paying. */
const EPHEMERAL = { type: "ephemeral", ttl: "1h" } as const;

/** A visit the model made of a booking being moved: its work starts with the move. */
const MOVE_WORK = /^(?:move|moving|reschedul\w*|re-schedul\w*|push|shift|bring (?:forward|back)|change (?:the |my )?(?:booking|time|visit))\b/i;
export const isMoveWork = (work: string) => MOVE_WORK.test(work.trim());
/** A move's words that say it's a booking moved: "booking", "visit", "my 3pm". */
const BOOKING_WORDS_RE = /\b(?:booking|visit|appointment|job|\d{1,2}(?::\d{2})?\s*(?:am|pm))\b/i;
/** What Tiff says when the words ask for a booking moved and she couldn't
    read which one or where to. She can move one (note-move), so never "I
    can't" (the gap audit after bug 112). */
export const MOVE_SAY = "I couldn't tell which booking to move or where to: say its day or time and where it goes, or change it on Schedule.";

const ROUTER_RULES = [
  "You route a tradesperson's site note into structured outcomes for an",
  "Australian HVAC business. The note was spoken aloud or typed quickly, so",
  "expect fragments, trade slang and transcription slips.",
  "",
  RECORD_IN_ENGLISH,
  "",
  "Route each part of the note into exactly one place:",
  "- tasks: someone must DO something later. 'Tell Lyle to order the",
  "  grilles' is a task for Lyle, not a note. Put the job's own details in",
  "  `detail` so the task stands alone when read next week.",
  "- visits: a visit to book, 'book commissioning for Friday arvo'. `work`",
  "  is what they'll do there; the person in `assignee_hint` as for a task;",
  "  `day` as YYYY-MM-DD; `start` HH:MM only when a clock time is said,",
  "  else empty, with the part of the day in `part`; `minutes` the length",
  "  said, else 0. A visit is not also a task. Putting, sending or",
  "  booking someone onto a job ('put Alex onto the Sampleco service call",
  "  at 2pm', 'send Luke to 3239 tomorrow at 7') is a visit for them, with",
  "  the job in job_named. Moving a booking already made ('move my 3pm to",
  "  Friday') is never a visit: it is a move.",
  "- moves: a booking already made, moved to another time: 'move my 3pm",
  "  to Friday 7am', 'push Leo's Sampleton job to tomorrow'. `who_hint` the",
  "  person whose booking it is, empty for the speaker's own; `booking`",
  "  the words that name which one (a place, a client, a job number: 'Lisa",
  "  in Sampleton'), never the when; `from_day`, `from_start` and `from_part`",
  "  when it is now, as said; `to_day` and `to_start` where it goes, each",
  "  empty when it stays the same. A move is not also a task, and is left",
  "  out of the job_note and the plain_note.",
  "- costs: money spent for the job, '$85 at Reece for fittings'. `amount`",
  "  in dollars as said, else 0; `gst` only a GST figure said, else 0;",
  "  `gst_basis` plus for 'plus GST'; `day` only if said; `payer_hint`",
  "  only when someone else paid. A cost is not also a task.",
  "- variations: the client wants the accepted quote changed, 'add a",
  "  return grille in Bed 2'. `what` in a few words, `lines` any labour or",
  "  materials said for it. Not also a task.",
  "- bring_items: something to physically bring next visit.",
  "- flags: a problem that should be visible on the board until handled.",
  "  urgent = someone is blocked or it is unsafe; warn = needs attention;",
  "  info = worth seeing.",
  "- progress_bullets: what was done or found today. Statements of fact.",
  "- commissioning_entries: readings and settings — pressures, superheat,",
  "  airflow, charge. Anything a commissioning sheet would record.",
  "- issue_entries: a fault that is still there, or keeps coming back.",
  "  Say what happened. A fault they found AND fixed or cleared on the day",
  "  ('the E603 cleared once the indoor count was set') is not an issue:",
  "  it is said in the job_note, and how it was cleared is a kb_entry when",
  "  it is know-how. Log a fixed fault only when they say it may come back",
  "  or has before.",
  "- kb_entries: reusable know-how worth teaching the whole team — a fix",
  "  or method that isn't in the manuals, a gotcha specific to a unit or",
  "  site type, anything that would help a DIFFERENT person on a DIFFERENT",
  "  day. Title it like a library card; write the body for someone who",
  "  wasn't there. Propose these SPARINGLY — a technique is knowledge,",
  "  'fixed the unit' is not, and most notes contain none. If they",
  "  explicitly say to remember something or add it to the knowledge base,",
  "  that is always a kb_entry.",
  "- job_named: when the words name the job the note is about, a client",
  "  or builder, an address or a suburb, or a job number ('the job at 12",
  "  Sample Rd', 'Sampleco's job in Exampleton', '3239A'), say each part",
  "  as said, '' for a part not said, and `latest` true when they said the",
  "  last or latest one. HeyTiff finds the job, finished ones included; a",
  "  builder named is the job's client, so never also a new contact. A job",
  "  named by its work ('the split system that is outstanding', 'the",
  "  ducted quote we haven't done') is job_named too: `work` what it is",
  "  ('split system'), `open` true when they said it's outstanding, still",
  "  to quote or not done. HeyTiff finds which job; never ask which in",
  "  clarify, and never leave a task about it on no job.",
  "- plain_note: anything that is genuinely just a remark. A note is",
  "  allowed to be a note — do not manufacture tasks to seem useful.",
  "- A LOOKUP IS NOT A NOTE. Words that want an answer rather than say",
  "  something about the job — a figure, a spec or a how-to, with or",
  "  without a question mark: 'feet spacing for PUMY 140', 'clearance for",
  "  an SP140', 'breaker size for a 7.1', 'E6 on a Mitsubishi' — and a",
  "  model code given back because Tiff asked for it while looking",
  "  something up, are answered from the Library, never filed. Call no",
  "  tool, not plain_note or job_note either.",
  "- A REPLY TO A LOOKUP IS NOT A NOTE EITHER. When the conversation",
  "  before this is them asking you something and you answering, words",
  "  that carry that asking on are part of it: what they see after your",
  "  answer ('switch only goes from 5 to 8'), what they meant ('I mean the",
  "  settings in the list I just changed'), 'that didn't work', 'and on",
  "  heating?'. Call no tool, and they get your answer. File only words",
  "  that tell the job something on their own, which the office would want",
  "  on it without the conversation: a fault found, work done, something",
  "  to do, a part to order.",
  "- job_note: ALWAYS the whole note again, tidied into the note the job",
  "  keeps, the one the office and ServiceM8 read. A first line of who and",
  "  when ('Isaac, 8:45 to 2:45 · 4 photos') stays exactly as it is, on its",
  "  own line. Keep every fact exactly",
  "  as said: every number and unit, measurement, model, name, place and",
  "  day ('about 14 metres' stays 'about 14 m'). Drop the ums, repeats,",
  "  false starts and anything said to you rather than about the job: a",
  "  reminder they ask you to set for themselves is its task, not said",
  "  again in the job_note. Short",
  "  plain sentences, a paragraph per topic. Write a person it asks",
  "  something of as their ServiceM8 handle from the list, when they have",
  "  one (@davidhann); anyone else by name. Add nothing that wasn't said:",
  "  no greeting, no sign-off, no summary of what you filed.",
  "",
  "Tiff's skills, each a tool of its own, called only when the note asks",
  "for it; one is never also a task, a cost or a progress bullet:",
  SKILL_RULES,
  "",
  "Each of these is a tool of the same name. Call a lane's tool once, with",
  "every item for it, and call none for a lane the note doesn't need: no",
  "call is correct. One note can call several at once; make all the calls",
  "together in one turn, since nothing comes back from them that you need.",
  "Write no other text.",
  "",
].join("\n");

/** Everything after the cache mark: who, when, where, and what came before. */
function noteFacts(ctx: NoteContext): string {
  const room = roomLine(ctx.room);
  const earlier = earlierBlock(ctx.earlier);
  return [
    whoBlock(ctx),
    "",
    /* Alex, job 3586, 30 November 2026: "Gyprocker or Dave have to redo gyprock" was asked back as "Who redoes the
       gyprock: the gyprocker, or Dave?", and the note waited on a choice he had left for later. */
    "A choice the note leaves open itself (\"the gyprocker or Dave\", \"repair",
    "the coil or swap the unit\") is part of what was said: file it as said",
    "and never ask it back.",
    "Call clarify only when you genuinely cannot route the note without",
    "an answer — an ambiguous person, an unclear target, or a sentence that",
    "could be a task or a remark. Ask ONE short question and offer the",
    "concrete options. When you call clarify, still file whatever",
    "you are confident about; do not blank the rest.",
    "",
    /* The modal's lines, each only when its caller sent it: a line that is
       absent is not even an empty one, so a read without them is the old
       review card's prompt, to the byte. */
    ...(ctx.speak ? [sayBlock(), ""] : []),
    whenBlock(ctx),
    ...(room ? [`\n${room}`] : []),
    ...(ctx.receipt ? ["\nA receipt photo came with this note: it is a cost, and its figures are read off the photo."] : []),
    ...(earlier ? [earlier] : []),
    ctx.targetLabel ? `\nThis note is about: ${ctx.targetLabel}.` : "",
    ctx.equipment?.length ? `Equipment on site: ${ctx.equipment.join(", ")}.` : "",
    handlesBlock(ctx),
    historyBlock(ctx),
  ].join("\n");
}

/* ── name resolution (pure) ───────────────────────────────────────────── */

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");

export type AssigneeMatch =
  | { kind: "none" }
  | { kind: "one"; id: string }
  | { kind: "ambiguous"; names: string[] };

/* WHAT A PERSON CALLS THEMSELVES.

   Kept here rather than in `lib/notes/sniff-cues`, whose own rule is not to
   copy entries between consumers on the assumption that a cue is a cue: the
   sieve is spending a routing call and can afford to be generous, while this
   list assigns real work to a real person and cannot. Every entry has to mean
   the speaker and nothing else.

   The other languages are here because the model is told to put the hint in
   the note's own words and NOT to correct it — so a note dictated in Vietnamese
   arrives with "tôi" in `assignee_hint`, and an English-only list quietly gives
   that person the one failure this whole feature exists to remove. Matched
   whole, never as substrings: "me" inside "Mehmet" is somebody else. */
const SELF: readonly string[] = [
  "me",
  "i",
  "myself",
  "my self",
  "self",
  // Spanish
  "yo",
  "mí",
  "mi",
  "a mí",
  // Vietnamese
  "tôi",
  "toi",
  "mình",
  "minh",
  // Tagalog
  "ako",
  "sa akin",
  // Mandarin
  "我",
  "我自己",
  // Arabic
  "أنا",
  "لي",
];

/** Whether `said` is a first name and the start of the rest of `fullName`
    ("alex l", "alex lom", "alex l." for Alex Lomond). */
function startsLike(said: string, fullName: string): boolean {
  const words = norm(said).replace(/\./g, "").split(" ").filter(Boolean);
  const name = norm(fullName).split(" ");
  if (words.length < 2 || name.length < 2 || words[0] !== name[0]) return false;
  const rest = words.slice(1).join(" ");
  return /^\p{L}/u.test(rest) && name.slice(1).join(" ").startsWith(rest);
}

/** THE SHORTEST WAY TO TELL PEOPLE APART: each full name as its first name
    and just enough of the rest to be unique among them — "Alex L" and
    "Alex B"; "Alex Lo" and "Alex Le" when both surnames start with L; the
    whole name where nothing shorter will do. What a "which Alex?" offers,
    and each resolves back through `startsLike`. */
export function shortWhoLabels(fullNames: readonly string[]): string[] {
  const parts = fullNames.map((n) => n.trim().split(/\s+/));
  return parts.map((p, i) => {
    if (p.length < 2) return fullNames[i].trim();
    const rest = p.slice(1).join(" ");
    for (let len = 1; len < rest.length; len++) {
      const label = `${p[0]} ${rest.slice(0, len)}`;
      if (/\s$/.test(label)) continue;
      const clash = parts.some((q, j) => j !== i && startsLike(label, q.join(" ")));
      if (!clash) return label;
    }
    return fullNames[i].trim();
  });
}

/** Match what the note said against the people who can be assigned work.

    First names are how a site note refers to people ("tell Lyle"), so a
    first-name match counts — but ONLY when it is unique. Two Lyles is the
    case that matters: guessing picks a person at random and assigns real
    work to them, so it returns `ambiguous` and the caller turns that into a
    question instead.

    "ME" IS CHECKED LAST, AFTER EVERY REAL NAME, and the order is the whole of
    the rule: a workspace is entitled to a member called Mi or Ako, and a person
    who is on the list beats a pronoun that merely looks like them. It resolves
    only when an author was supplied — a surface that routes notes without one
    gets the old behaviour rather than a wrong person. */
export function resolveAssignee(
  hint: string,
  staff: readonly NoteStaff[],
  authorId?: string | null,
): AssigneeMatch {
  const h = norm(hint);
  if (!h) return { kind: "none" };

  /* TWO CARDS WITH ONE NAME, ONE OF THEM THE SPEAKER'S (bug 99, Isaac, 25
     November 2026: "Which Isaac Smith did you mean?" offered Isaac Smith
     twice, and either answer asked again): no answer could tell them apart,
     so the speaker's own card is the one meant */
  const pick = (list: readonly NoteStaff[]): AssigneeMatch | null => {
    if (list.length === 1) return { kind: "one", id: list[0].id };
    if (list.length === 0) return null;
    if (authorId && list.some((s) => s.id === authorId) && new Set(list.map((s) => norm(s.fullName))).size === 1) return { kind: "one", id: authorId };
    return { kind: "ambiguous", names: list.map((s) => s.fullName) };
  };

  const full = pick(staff.filter((s) => norm(s.fullName) === h));
  if (full) return full;

  const first = pick(staff.filter((s) => norm(s.fullName).split(" ")[0] === h));
  if (first) return first;

  /* A FIRST NAME AND THE START OF THE LAST: "Alex L" is Alex Lomond when
     he is the only Alex whose surname starts with L — how a crew with two
     Alexes tells them apart, and the label the "which Alex?" options wear. */
  const initial = pick(staff.filter((s) => startsLike(h, s.fullName)));
  if (initial) return initial;

  /* A NAME THEY GO BY, after every real name: "Bobo" is Leonardo because
     somebody told Tiff so once, and a person actually called Bobo would
     still be read first. */
  const called = staff.filter((s) => (s.aliases ?? []).some((a) => norm(a) === h));
  if (called.length === 1) return { kind: "one", id: called[0].id };
  if (called.length > 1) return { kind: "ambiguous", names: called.map((s) => s.fullName) };

  if (authorId && SELF.includes(h)) return { kind: "one", id: authorId };

  return { kind: "none" };
}

/* ── shaping (pure) ───────────────────────────────────────────────────── */

const TITLE_MAX = 200;
const BODY_MAX = 1000;
/** Tiff's line: one or two short sentences, and a question at most. */
export const SAY_MAX = 280;
/** How many of the people a note names are offered beside "Me". */
const WHO_NAMES = 2;

/** Trim to a length, and treat anything that isn't a string as absent. Both
    ends of this feature need it — the shaper on the model's output, the action
    on the browser's — and it must behave identically on both, so it is one
    exported function rather than two identical private ones. */
export const clean = (v: unknown, max: number): string =>
  typeof v === "string" ? v.trim().slice(0, max) : "";

const cleanList = (v: unknown, max: number): string[] =>
  Array.isArray(v) ? v.map((x) => clean(x, max)).filter(Boolean) : [];

/** The people a note names, as the answers to "who should do this?".

    Matched against the ROSTER, never taken from the model: an option is only
    worth offering if picking it resolves to somebody, so a name the note said
    that nobody here answers to ("Dave") is not one. In the order the note
    said them, the speaker left out ("Me" is theirs), and a first name two
    people share is offered whole, so picking it can't ask the same question
    again. */
export function namesMentioned(
  said: string,
  staff: readonly NoteStaff[],
  authorId?: string | null,
): string[] {
  const firstOf = (s: NoteStaff) => norm(s.fullName).split(" ")[0];
  return mentionsIn(said, staff, authorId)
    .map(({ person }) => {
      const sharers = staff.filter((o) => firstOf(o) === firstOf(person));
      if (sharers.length < 2) return person.fullName.split(" ")[0];
      return shortWhoLabels(sharers.map((o) => o.fullName))[sharers.indexOf(person)];
    })
    .filter((label, i, all) => all.indexOf(label) === i)
    .slice(0, WHO_NAMES);
}

/** The people a reply names, by id, the speaker left out: what an answer to
    "Who's Bobo?" says Bobo is (lib/staff/aliases.ts's aliasFromAnswer). */
export function peopleNamed(said: string, staff: readonly NoteStaff[], authorId?: string | null): string[] {
  return [...new Set(mentionsIn(said, staff, authorId).map(({ person }) => person.id))];
}

/** Everyone the words name — by first name, or by a name they go by — in
    the order said, the speaker left out. A name of several words ("Big
    Mick") is found as those words in a row. */
function mentionsIn(
  said: string,
  staff: readonly NoteStaff[],
  authorId?: string | null,
): { at: number; person: NoteStaff }[] {
  const words = said.toLowerCase().split(/[^\p{L}\p{N}'’-]+/u).filter(Boolean);
  const at = (name: string) => {
    const parts = norm(name).split(" ").filter(Boolean);
    if (parts.length === 0) return -1;
    for (let i = 0; i + parts.length <= words.length; i++) {
      if (parts.every((p, j) => words[i + j] === p)) return i;
    }
    return -1;
  };
  const found: { at: number; person: NoteStaff }[] = [];
  /* "Alex L": a first name followed by the start of a surname names the one
     whose surname it is, where one of the people sharing that first name
     has it — and not the other Alex. */
  const narrowedOut = (s: NoteStaff, i: number) => {
    const next = (words[i + 1] ?? "").replace(/\./g, "");
    const first = norm(s.fullName).split(" ")[0];
    /* in running words only an initial or a whole surname narrows it: "tell
       Alex and Bob" is not Alex Anderson */
    const surnames = staff.map((o) => norm(o.fullName).split(" ")[1]).filter(Boolean);
    if (!next || !(next.length === 1 || surnames.includes(next))) return false;
    const sharers = staff.filter((o) => norm(o.fullName).split(" ")[0] === first);
    const said = `${first} ${next}`;
    return sharers.length > 1 && sharers.some((o) => startsLike(said, o.fullName)) && !startsLike(said, s.fullName);
  };
  for (const s of staff) {
    if (s.id === authorId) continue;
    const firstAt = at(norm(s.fullName).split(" ")[0]);
    const hits = [firstAt >= 0 && !narrowedOut(s, firstAt) ? firstAt : -1, ...(s.aliases ?? []).map(at)].filter((i) => i >= 0);
    if (hits.length) found.push({ at: Math.min(...hits), person: s });
  }
  return found.sort((a, b) => a.at - b.at);
}

/* ── who-questions as a dropdown (bug 88) ────────────────────────────── */

/** Words that answer "who goes?" with nobody in particular. Matched whole. */
const ANYONE_WORDS = new Set(["anyone", "anybody", "any", "whoever", "whoever's free", "whoevers free", "whoever is free", "someone", "somebody", "no one in particular", "nobody in particular"]);

/** Whether a person said is nobody in particular ("anyone", "whoever"). */
export const isAnyone = (hint: string): boolean => ANYONE_WORDS.has(norm(hint).replace(/[.!?]+$/, "").replace(/’/g, "'"));

/** The answers a who-question offers, as its dropdown lists them: "Anyone"
    first when someone is to go somewhere, then everyone who can be given
    work by their full name, in order, the speaker among them. No "Me": the
    speaker is on the list by their own name, and a "Me" beside it said the
    same person twice (Isaac, 24 November 2026). */
export function whoOptions(staff: readonly NoteStaff[], who: WhoAsk): string[] {
  const names = [...new Set(staff.map((s) => s.fullName.trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  return [...(who === "go" ? [ANYONE] : []), ...names];
}

/** Going somewhere, in a who-question: "Who should go to Exampleton?", "Who's going: commissioning?". */
const GOING_RE = /\b(?:go|goes|going|head|heads|attend|attends|visit|out there|book(?:ed|s)? in)\b/i;
/** A who-question about somebody who isn't on the team. */
const NOT_STAFF_RE = /\b(?:client|customer|builder|contact|supplier|owner|tenant|company|rang|called)\b/i;

/** Whether the model's question asks for a person on the team, and which
    kind: a question starting "Who" whose answers are people (or none),
    never one about a client or a contact. Null when it is any other. */
export function whoAskOf(question: string, options: readonly string[], staff: readonly NoteStaff[]): WhoAsk | null {
  if (!staff.length || !/^\s*who\b/i.test(question) || NOT_STAFF_RE.test(question)) return null;
  const people = options.every((o) => SELF.includes(norm(o)) || isAnyone(o) || resolveAssignee(o, staff).kind !== "none");
  if (!people) return null;
  return GOING_RE.test(question) ? "go" : "do";
}

/** A who-question, with the team as its answers. */
const whoClarify = (question: string, who: WhoAsk, staff: readonly NoteStaff[]): NonNullable<NoteProposal["clarify"]> => ({
  question,
  options: whoOptions(staff, who),
  who,
});

/** Model output → a proposal the app will act on.

    Everything is re-derived from a whitelist rather than trusted: severities
    that aren't ours become `warn`, empty titles drop the task entirely, and
    an ambiguous assignee is escalated into a clarify question even when the
    model didn't ask one — because assigning work to the wrong person is the
    failure this feature must not have.

    `_said` is every word the person said on this note (the note, then
    their replies). It offered the names it mentioned when a task had nobody
    on it, until a who-question offered the whole team (bug 88); kept so the
    callers' words still reach the shaper. */
export function shapeProposal(raw: unknown, ctx: NoteContext, _said = ""): NoteProposal {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;

  let clarify: NoteProposal["clarify"] =
    r.clarify_needed === true && clean(r.clarify_question, TITLE_MAX)
      ? {
          question: clean(r.clarify_question, TITLE_MAX),
          options: cleanList(r.clarify_options, TITLE_MAX),
        }
      : null;
  /* Whether the shaper asked, rather than the model: the model's own `say`
     knows nothing of a question it did not ask. */
  let escalated = false;

  const tasks: ProposedTask[] = [];
  for (const t of Array.isArray(r.tasks) ? r.tasks : []) {
    const row = (t && typeof t === "object" ? t : {}) as Record<string, unknown>;
    /* every word kept: a title too long for one gets a short one, the whole going into the detail (row 3's trip 9,
       "A long list is cut at 200 letters and the rest is gone") */
    const words = taskWords(typeof row.title === "string" ? row.title : "", typeof row.detail === "string" ? row.detail : null);
    const title = words.title;
    if (!title) continue; // a task with no title is not a task

    const assigneeHint = clean(row.assignee_hint, TITLE_MAX);
    const match = resolveAssignee(assigneeHint, ctx.staff, ctx.author?.id);

    // Two people answer to that name — ask rather than pick one.
    if (match.kind === "ambiguous" && !clarify) {
      clarify = {
        question: `Which ${assigneeHint} did you mean?`,
        options: shortWhoLabels(match.names),
      };
      escalated = true;
    }

    /* Nobody on it at all — ask who, the same way (the modal's notes only;
       see `askWho`). "Me" leads because a task with no name on it is most
       often the speaker's own, and it resolves only when there IS a speaker. */
    if (match.kind === "none" && ctx.askWho && !clarify) {
      /* A name nobody here has is asked about BY NAME: the answer to
         "Who's Bobo?" is what Tiff keeps, so next time she knows
         (continueNote, lib/staff/aliases.ts). */
      clarify = whoClarify(
        assigneeHint && looksLikeName(assigneeHint) ? `Who's ${assigneeHint}?` : `Who should do this: ${title}?`,
        "do",
        ctx.staff,
      );
      escalated = true;
    }

    tasks.push({
      title,
      detail: words.detail ?? "",
      assigneeId: match.kind === "one" ? match.id : null,
      assigneeHint,
      dueHint: clean(row.due_hint, TITLE_MAX),
      /* Validated, not trusted: the model is asked for an ISO date and a
         malformed one becomes no date rather than a bad one. */
      dueDate: ISO_DATE.test(String(row.due_date ?? "")) ? String(row.due_date) : "",
      /* Same posture as the date beside it, and it matters more: a time is
         composed into a real instant server-side, so "9pm-ish" reaching the
         database as a nudge is worse than no nudge at all. Anything that is not
         a 24-hour clock becomes no time, and the task is simply a task. */
      remindTime: HHMM.test(String(row.remind_time ?? "")) ? String(row.remind_time) : "",
      /* Validated like the two beside it. `at` is the safe default in both
         directions: it is what an unreadable answer should mean, and it is
         what the field means when there is no time for it to qualify. */
      remindKind: isRemindKind(row.remind_kind) ? row.remind_kind : "at",
    });
  }

  /* VISITS, re-derived like tasks: the person resolved against the roster
     and asked about the same way (two Lyles, or nobody here), the day a
     real one, the start on Book in's grid, the length one it offers. A
     visit with no work named is not a visit. */
  const visits: ProposedVisit[] = [];
  /* A MOVE IS NEVER A NEW VISIT (Isaac, 2 November 2026: "Move ... my booking
     this afternoon to Friday, seven AM" booked a second visit on the job the
     chip was on, and the real one stayed put). A visit whose work is a move
     is read as the move it is: where it goes is the visit's day and start,
     and which one is its words (note-move). */
  let moveAsked = false;
  const movesSaid: Record<string, unknown>[] = Array.isArray(r.moves)
    ? r.moves.filter((m): m is Record<string, unknown> => !!m && typeof m === "object")
    : [];
  for (const v of Array.isArray(r.visits) ? r.visits : []) {
    if (visits.length >= VISITS_MAX) break;
    const row = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
    const work = clean(row.work, TITLE_MAX);
    if (!work) continue;
    if (isMoveWork(work)) {
      moveAsked = true;
      /* a booking being moved, not a thing: "move the outdoor unit" stays out */
      if (movesSaid.length === 0 && BOOKING_WORDS_RE.test(work)) {
        movesSaid.push({
          who_hint: row.assignee_hint,
          booking: work.replace(MOVE_WORK, "").replace(/\b(?:to|until)\b.*$/i, "").trim(),
          from_day: "",
          from_start: "",
          from_part: "day",
          to_day: row.day,
          to_start: row.start,
        });
      }
      continue;
    }
    const assigneeHint = clean(row.assignee_hint, TITLE_MAX);
    const match = resolveAssignee(assigneeHint, ctx.staff, ctx.author?.id);
    if (match.kind === "ambiguous" && !clarify) {
      clarify = { question: `Which ${assigneeHint} did you mean?`, options: shortWhoLabels(match.names) };
      escalated = true;
    }
    /* "Anyone" is an answer: the visit goes to nobody in particular */
    if (match.kind === "none" && ctx.askWho && !clarify && !isAnyone(assigneeHint)) {
      clarify = assigneeHint && looksLikeName(assigneeHint)
        ? whoClarify(`Who's ${assigneeHint}?`, "do", ctx.staff)
        : whoClarify(`Who's going: ${work}?`, "go", ctx.staff);
      escalated = true;
    }
    visits.push({
      work,
      assigneeId: match.kind === "one" ? match.id : null,
      assigneeHint,
      day: visitDay(row.day),
      start: visitStart(row.start),
      /* the part of the day is read only when no clock time was said */
      part: isVisitPart(row.part) ? row.part : "day",
      minutes: visitMinutes(row.minutes),
    });
  }

  /* MOVES, re-derived like visits: the day and start on the grid, the
     person whose booking it is resolved against the roster and asked about
     the same way. One with nowhere to go is not a move. */
  const moves: ProposedMove[] = [];
  for (const row of movesSaid) {
    if (moves.length >= MOVES_MAX) break;
    const f = moveFields(row);
    if (!f) continue;
    const match = f.whoHint ? resolveAssignee(f.whoHint, ctx.staff, ctx.author?.id) : null;
    if (match?.kind === "ambiguous" && !clarify) {
      clarify = { question: `Which ${f.whoHint} did you mean?`, options: shortWhoLabels(match.names) };
      escalated = true;
    }
    moves.push({ ...f, whoId: match?.kind === "one" && match.id !== ctx.author?.id ? match.id : null });
  }

  /* COSTS, re-derived field by field (note-cost): an amount a claim can
     hold, GST only as said, a real day. The payer is the speaker unless
     someone else is named, resolved and asked about as a task's person is. */
  const costs: ProposedCost[] = [];
  for (const c of Array.isArray(r.costs) ? r.costs : []) {
    if (costs.length >= COSTS_MAX) break;
    const row = (c && typeof c === "object" ? c : {}) as Record<string, unknown>;
    const fields = costFields({
      amount: row.amount,
      gst: row.gst,
      gstBasis: row.gst_basis,
      supplier: row.supplier,
      whatFor: row.what_for,
      category: row.category,
      day: row.day,
      paidWith: row.paid_with,
      payerHint: row.payer_hint,
    });
    if (!fields) continue;
    const match = fields.payerHint ? resolveAssignee(fields.payerHint, ctx.staff, ctx.author?.id) : null;
    if (match?.kind === "ambiguous" && !clarify) {
      clarify = { question: `Which ${fields.payerHint} did you mean?`, options: shortWhoLabels(match.names) };
      escalated = true;
    }
    /* a payer nobody here goes by is asked about only where it matters: a
       company card owes nobody */
    if (match?.kind === "none" && fields.paidWith === "own" && ctx.askWho && !clarify) {
      clarify = whoClarify(`Who paid: ${fields.payerHint}?`, "do", ctx.staff);
      escalated = true;
    }
    costs.push({
      ...fields,
      payerId: match?.kind === "one" && match.id !== ctx.author?.id ? match.id : null,
      /* the speaker named as themselves is the speaker */
      payerHint: match?.kind === "one" && match.id === ctx.author?.id ? "" : fields.payerHint,
    });
  }

  /* VARIATIONS (note-variation): what the client wants changed, in a few
     words; one a note. Whether the job has an accepted quote to vary, and
     whether the speaker may start one, is the filer's to say. */
  const variations: ProposedVariation[] = [];
  for (const v of Array.isArray(r.variations) ? r.variations : []) {
    if (variations.length >= VARIATIONS_MAX) break;
    const fields = variationFields((v && typeof v === "object" ? v : {}) as { what: unknown });
    if (fields) variations.push(fields);
  }

  const flags: ProposedFlag[] = [];
  for (const f of Array.isArray(r.flags) ? r.flags : []) {
    const row = (f && typeof f === "object" ? f : {}) as Record<string, unknown>;
    const message = clean(row.message, TITLE_MAX);
    if (!message) continue;
    const sev = row.severity;
    flags.push({
      message,
      // Unknown severity degrades to `warn`: visible, but never escalated to
      // urgent by a value we don't recognise.
      severity: isSeverity(sev) ? sev : "warn",
    });
  }

  const entries = (key: "commissioning_entries" | "issue_entries", body: "body" | "summary") => {
    const out: ProposedEntry[] = [];
    for (const e of Array.isArray(r[key]) ? (r[key] as unknown[]) : []) {
      const row = (e && typeof e === "object" ? e : {}) as Record<string, unknown>;
      const text = clean(row[body], BODY_MAX);
      if (!text) continue;
      out.push({ body: text, equipmentHint: clean(row.equipment_hint, TITLE_MAX) });
    }
    return out;
  };

  const kbEntries: ProposedKbEntry[] = [];
  for (const k of Array.isArray(r.kb_entries) ? r.kb_entries : []) {
    const row = (k && typeof k === "object" ? k : {}) as Record<string, unknown>;
    const body = clean(row.body, 4000);
    if (!body) continue; // knowledge with no method in it is not knowledge
    /* A missing title falls back to the body's opening words — the library
       card needs SOMETHING to say, and dropping real know-how over a blank
       heading would be the wrong economy. */
    kbEntries.push({ title: clean(row.title, TITLE_MAX) || body.slice(0, 80), body });
  }

  /* SKILLS (note-skills), each checked by its own rules; the person one is
     for resolved like a task's, the speaker when none is named, and two
     people by one name asked about the same way. */
  const skills: ProposedSkill[] = [];
  for (const sk of skillsOf(r.skills)) {
    const hint = skillWho(sk);
    const match = hint ? resolveAssignee(hint, ctx.staff, ctx.author?.id) : null;
    if (match?.kind === "ambiguous" && !clarify) {
      clarify = { question: `Which ${hint} did you mean?`, options: shortWhoLabels(match.names) };
      escalated = true;
    }
    const whoId = match ? (match.kind === "one" ? match.id : null) : (ctx.author?.id ?? null);
    /* A BOOKING HANDED OVER is someone's now: the speaker's when nobody is
       named, else that person's, asked about when two share the name */
    if (sk.kind === "swap_visit") {
      const from = sk.fromHint && !/^(?:me|my|mine|myself|i)$/i.test(sk.fromHint) ? resolveAssignee(sk.fromHint, ctx.staff, ctx.author?.id) : null;
      if (from?.kind === "ambiguous" && !clarify) {
        clarify = { question: `Which ${sk.fromHint} did you mean?`, options: shortWhoLabels(from.names) };
        escalated = true;
      }
      skills.push({ ...sk, whoId, fromId: from ? (from.kind === "one" ? from.id : null) : (ctx.author?.id ?? null) });
      continue;
    }
    skills.push({ ...sk, whoId });
  }

  /* Tiff's line ends with the question when she has one to ask. When the
     shaper asked it, the model's line was written for a plan the app has just
     stopped ("I'll make a task for Leo" over a Leo nobody is), and in the
     speaker's language, so the question tacked on after it read as a second
     voice (a real-notes check, 2026-09-26). The line is set aside and the
     question is all she says. `whoBlock` asks the model to raise these itself,
     in their words, so this is the fallback. Only when she speaks: a read
     without `speak` never asks for a line, so its proposals carry none. */
  /* THE MODEL'S OWN WHO-QUESTION, answered from the team (bug 88): it
     offered "Me" and every name beside it, the speaker twice, as chips. */
  if (clarify && !clarify.who) {
    const who = whoAskOf(clarify.question, clarify.options, ctx.staff);
    if (who) clarify = whoClarify(clarify.question, who, ctx.staff);
  }

  let say = clean(r.say, SAY_MAX);
  if (ctx.speak && escalated && clarify) say = clarify.question;
  if (moveAsked && moves.length === 0 && ctx.speak) say = [say, MOVE_SAY].filter(Boolean).join(" ").slice(0, SAY_MAX + MOVE_SAY.length + 1);

  const jobNamed = jobNamedOf(r.job_named);

  /* NO COERCION BY MODE. The Debrief's closed every job-bound lane and
     rewrote what landed in one into a "note line"; with the Debrief gone
     there is one ask, every lane is open, and the shaper passes each through
     as it came. */
  return {
    tasks,
    visits,
    moves,
    costs,
    variations,
    /* what to bring, each item whole: never cut */
    bringItems: Array.isArray(r.bring_items) ? r.bring_items.map((x) => (typeof x === "string" ? x.trim() : "")).filter(Boolean) : [],
    flags,
    progressBullets: cleanList(r.progress_bullets, BODY_MAX),
    commissioningEntries: entries("commissioning_entries", "body"),
    issueEntries: entries("issue_entries", "summary"),
    kbEntries,
    ...(skills.length ? { skills } : {}),
    plainNote: clean(r.plain_note, BODY_MAX),
    jobNote: clean(r.job_note, 4000),
    say,
    clarify,
    ...(jobNamed ? { jobNamed } : {}),
  };
}

/** True when the model found nothing to do with the note — the caller keeps
    the transcript as a plain note rather than showing an empty review card. */
export function isEmptyProposal(p: NoteProposal): boolean {
  return (
    p.tasks.length === 0 &&
    p.visits.length === 0 &&
    (p.moves ?? []).length === 0 &&
    p.costs.length === 0 &&
    p.variations.length === 0 &&
    p.bringItems.length === 0 &&
    p.flags.length === 0 &&
    p.progressBullets.length === 0 &&
    p.commissioningEntries.length === 0 &&
    p.issueEntries.length === 0 &&
    p.kbEntries.length === 0 &&
    (p.skills ?? []).length === 0 &&
    !p.clarify
  );
}

/* ── the call ─────────────────────────────────────────────────────────── */

const NO_KEY = "Note routing isn't switched on yet — the note was saved as written.";
const FAILED = "That note couldn't be read just now — it was saved as written.";

/* The same four-branch ladder as fleet-ai.ts and expense-ai.ts, worded for
   notes. The APIError branch matters: without it every 4xx and 5xx that isn't
   auth or rate-limit lands on the generic sentence, which is the one that
   tells you least. */
function reasonFor(err: unknown): string {
  if (err instanceof Anthropic.AuthenticationError) return NO_KEY;
  if (err instanceof Anthropic.RateLimitError) return "Too busy right now — the note was saved as written.";
  if (err instanceof Anthropic.APIConnectionError) return "Couldn't reach the note reader — it was saved as written.";
  if (err instanceof Anthropic.APIError) return "The note reader errored — it was saved as written.";
  return FAILED;
}

/** The API's refusal of a schema too big to compile, before any reading. */
const tooBigAGrammar = (err: unknown) => err instanceof Anthropic.BadRequestError && /grammar is too large/i.test(err.message);

/* ── A REPLY ROUTES THE WHOLE NOTE AGAIN ─────────────────────────────────

   The old clarify box sent one answer to one question and told the model
   not to ask again; it went with the old capture UI (2026-09-27). The
   modal is a conversation: a reply can answer, but it can also say "no,
   Callum's doing that", "leave the flag off" or "and order the filters too".
   So the modal's second read sees the note, the plan as it stands, the
   conversation since, and the rows they took off the plan, and routes the
   whole note again from there. */

export type NoteFollow = {
  /** The plan as it stands: the proposal stored last. */
  plan: NoteProposal;
  /** The conversation so far, the note's own turn first, the reply last. */
  turns: readonly Turn[];
  /** The rows they took off the plan, as `planRows` keys of `plan`. A key
      that names no row is ignored. */
  leftOut: readonly string[];
};

/** One plan row, as the router is told it. The person's name comes off the
    roster by id; a hint that matched nobody is quoted as said. */
export function rowLine(row: PlanRow, p: NoteProposal, staff: readonly NoteStaff[]): string {
  switch (row.lane) {
    case "tasks": {
      const t = p.tasks[row.index];
      const who = t.assigneeId
        ? (staff.find((s) => s.id === t.assigneeId)?.fullName ?? t.assigneeHint) || "someone"
        : t.assigneeHint
          ? `"${t.assigneeHint}" (matched to nobody)`
          : "nobody yet";
      const when = [
        t.dueDate && `due ${t.dueDate}`,
        t.dueDate && t.remindTime && `${t.remindKind === "by" ? "by" : "at"} ${t.remindTime}`,
      ]
        .filter(Boolean)
        .join(" ");
      return `Task for ${who}: ${t.title}${when ? `, ${when}` : ""}`;
    }
    case "visits": {
      const v = p.visits[row.index];
      const who = v.assigneeId
        ? (staff.find((s) => s.id === v.assigneeId)?.fullName ?? v.assigneeHint) || "someone"
        : v.assigneeHint
          ? `"${v.assigneeHint}" (matched to nobody)`
          : "nobody yet";
      const when = [
        v.day || "no day",
        v.start || `${v.part === "day" ? "" : `${v.part}, `}no clear time`,
        v.minutes ? `${v.minutes} min` : "",
      ]
        .filter(Boolean)
        .join(" ");
      return `Visit for ${who}: ${v.work}, ${when}`;
    }
    case "costs": {
      const c = p.costs[row.index];
      const payer = c.payerId
        ? (staff.find((s) => s.id === c.payerId)?.fullName ?? c.payerHint) || "someone"
        : c.payerHint
          ? `"${c.payerHint}" (matched to nobody)`
          : "the speaker";
      return costRowLine(c, payer);
    }
    case "variations":
      return variationRowLine(p.variations[row.index]);
    case "flags":
      return `Flag (${p.flags[row.index].severity}): ${row.text}`;
    case "issueEntries":
      return `Issue: ${row.text}`;
    case "bringItems":
      return `Bring: ${row.text}`;
    case "progressBullets":
      return `Progress: ${row.text}`;
    case "commissioningEntries":
      return `Commissioning: ${row.text}`;
    case "kbEntries":
      return `For the library: ${row.text}`;
    case "skills": {
      const sk = p.skills?.[row.index];
      const who = sk?.whoId ? staff.find((s) => s.id === sk.whoId)?.fullName : "";
      return `${row.text}${who ? ` (for ${who})` : ""}`;
    }
  }
}

const same = (a: string, b: string) => norm(a) === norm(b);

/** A reply that is exactly one of the answers offered: nothing else in it to
    route, so the question is settled. */
export function isPlainAnswer(plan: NoteProposal, reply: string): boolean {
  return !!plan.clarify?.options.some((o) => same(o, reply));
}

/** What the router is sent: the note, and on a reply everything since.
    Pure and exported so the wording is pinned without a network call. */
export function noteContent(
  transcript: string,
  follow?: NoteFollow,
  staff: readonly NoteStaff[] = [],
): string {
  const text = transcript.trim();
  if (!follow) return `Note:\n${text}`;

  const rows = planRows(follow.plan);
  const plan = [
    ...rows.map((row) => `- ${rowLine(row, follow.plan, staff)}`),
    follow.plan.plainNote && `- Kept as a remark: ${follow.plan.plainNote}`,
    follow.plan.clarify && `- Your question: ${follow.plan.clarify.question}`,
  ].filter(Boolean);
  const gone = rows
    .filter((row) => follow.leftOut.includes(row.key))
    .map((row) => rowLine(row, follow.plan, staff));

  /* "Since" is everything after the note's own turn, which IS the note. */
  const first = follow.turns.findIndex((t) => t.who === "you");
  const since = follow.turns.slice(first + 1);
  const reply = [...since].reverse().find((t) => t.who === "you")?.text ?? "";
  const plain = isPlainAnswer(follow.plan, reply);

  return [
    `Note:\n${text}`,
    `Your plan so far:\n${plan.length ? plan.join("\n") : "- nothing yet"}`,
    since.length
      ? `The conversation since:\n${since.map((t) => `${t.who === "tiff" ? "You" : "They"}: ${t.text}`).join("\n")}`
      : "",
    gone.length
      ? `They took these off the plan, so leave them off:\n${gone.map((l) => `- ${l}`).join("\n")}`
      : "",
    [
      "Route the whole note again with what they said. They may answer, change",
      "who does something, drop or add a row.",
      plain ? "They answered your question. Do not ask again." : "Ask again only if something is still unclear.",
    ].join(" "),
  ]
    .filter(Boolean)
    .join("\n\n");
}

/** Read one note. `follow` carries what came after the first read — the
    plan, the conversation since and the rows taken off — so a reply routes
    the whole note again with what it said.

    Never throws, and every failure keeps the note: the transcript is already
    the valuable thing, and routing is an enhancement on top of it. */
export async function readNote(
  transcript: string,
  ctx: NoteContext,
  follow?: NoteFollow
): Promise<NoteBrainResult> {
  if (!process.env.ANTHROPIC_API_KEY) return { ok: false, error: NO_KEY };
  const text = transcript.trim();
  if (!text) return { ok: false, error: "There was nothing in that note." };

  const client = new Anthropic();
  const content = noteContent(text, follow, ctx.staff);
  /* Every word they said, for the names a "who should do this?" offers. */
  const said = [
    text,
    ...(follow?.turns ?? [])
      .filter((t) => t.who === "you")
      .slice(1)
      .map((t) => t.text),
  ].join("\n");

  /* WHY A READ FAILED IS WRITTEN DOWN, AND A FAILED READ IS TRIED ONCE MORE
     (Isaac, 17 November 2026, bug 9: "She didn't sort out my note. What's
     going on there?" — a wrap-up note on 3054 came back filed as said, and
     nothing anywhere said why). Every way this can fail now leaves a
     `[note-read]` line in the logs, and the first failure gets a second
     go before the note is filed as said. A refusal isn't tried again, and
     the API's own errors were already tried again by the SDK. */
  let last: NoteBrainResult = { ok: false, error: FAILED };
  /* THE SCHEMA OPUS 5.5 WOULDN'T TAKE (bug 9, 17 November 2026): the old
     form compiled to a grammar past Opus 5.5's limit, and every note was
     filed as said. The lanes are tools now (`noteTools`), not strict, so
     nothing compiles; should the API ever say it again, the read goes to
     the refusal fallback's model, as it did while the form was the way. */
  let model: string = ctx.model ?? NOTE_MODEL;
  /* the cheap read failed: Opus reads it once more */
  const rescue = (): boolean => {
    if (model === MODEL || attemptAt >= 2) return false;
    model = MODEL;
    return true;
  };
  let attemptAt = 0;
  const tools = noteTools(!!ctx.speak);
  for (let attempt = 1; attempt <= 2; attempt++) {
    attemptAt = attempt;
    const started = Date.now();
    const failed = (why: string, error: string): NoteBrainResult => {
      console.error(`[note-read] attempt ${attempt} failed after ${Date.now() - started} ms: ${why} (${text.length} chars${follow ? ", a reply" : ""})`);
      return { ok: false, error };
    };
    try {
      const response = await client.beta.messages.create({
        model,
        max_tokens: MAX_TOKENS,
        ...(model === MODEL ? { betas: [FALLBACK_BETA], fallbacks: FALLBACKS } : model === "claude-sonnet-5-5" ? SONNET_FALLBACK : {}),
        // A real cost/quality/LATENCY lever here — see DEFAULT_EFFORT.
        output_config: { effort: DEFAULT_EFFORT },
        system: systemBlocks(ctx),
        tools,
        messages: [{ role: "user", content }],
      });
      /* `cache(r=...)` on this line is the proof the split above is paying. */
      logUsage("note", model, response.usage);

      /* A refusal is a content outcome, not an error: check it before reading
         content. For this feature the right answer is simply to keep the note
         as written. */
      if (response.stop_reason === "refusal") {
        last = failed(`refused (${response.model})`, FAILED);
        if (rescue()) continue;
        return last;
      }
      if (response.stop_reason === "max_tokens") {
        last = failed(`it ran out of room before it finished (${response.model})`, FAILED);
        rescue();
        continue;
      }

      /* ONE TURN. The rules ask for every call at once, and it makes them at
         once: read on Opus 5.5 (17 November 2026), a wrap-up's six lanes all
         came in the first turn, and the turn after they were answered was a
         sentence and nothing else, a second and a cent on every note for words
         nobody reads. So the calls are answered by nobody and the read ends
         here. A lookup calls nothing, and is an empty plan. */
      const calls = response.content.flatMap((b) => (b.type === "tool_use" ? [{ name: b.name, input: b.input }] : []));

      /* THE LAST READING BEFORE THE CARD. The prompt above tells the router to
         write every record in English, and it does — but an instruction is not
         an enforced check, and the failure it guards against is silent and
         weeks late. `englishProposal` re-reads what came back, repairs what
         isn't, and returns the proposal untouched on any failure of its own. */
      return {
        ok: true,
        proposal: await englishProposal(shapeProposal(rawFromCalls(calls), ctx, said)),
      };
    } catch (err) {
      const status = err instanceof Anthropic.APIError ? ` ${err.status ?? "no status"}` : "";
      const name = err instanceof Error ? err.name : typeof err;
      last = failed(`${name}${status}: ${err instanceof Error ? err.message.slice(0, 300) : String(err).slice(0, 300)}`, reasonFor(err));
      /* the API's own errors were already tried again by the SDK */
      if (model === MODEL && tooBigAGrammar(err)) {
        model = FALLBACKS[0]!.model;
        continue;
      }
      if (rescue()) continue;
      if (err instanceof Anthropic.APIError) return last;
    }
  }
  return last;
}
