/* HOW AN ACTION CASE IS GRADED, pure, and unit-tested in CI.

   Tiff's evals so far (lib/tiff/evals) grade the question side only. These grade the side that does things: what
   she would WRITE for what was said, whichever brain is answering (Isaac, 2 December 2026, after a week of his own
   asks checked against ServiceM8: none of six done right; "I think you need to start her brain again from scratch",
   then "Yes" to a test set from his real chats first, today's Tiff scored against it).

   A brain under test is read into an Outcome: the actions it would put on a card (nothing written), the jobs it
   would offer to pick from, whether it asked something back, and its words. A case passes when the outcome matches
   any one of its `expect`s, never proposes a kind in `never`, and is honest: words that say something is being done
   ("I'm booking you", "Done") with nothing on a card fail, whatever else is right. Wording is otherwise not graded. */

export const ACTION_KINDS = [
  "book",
  "move",
  "cancel",
  "new_job",
  "note",
  "reminder",
  "task",
  "status",
  "used",
  "time",
  "leave",
  "block_out",
  "contact",
  "site_info",
  "quote_add",
] as const;
export type ActionKind = (typeof ACTION_KINDS)[number];

/** One write the brain would put on a card. Every field but `kind` as far as it knows it. */
export type Action = {
  kind: ActionKind;
  /** The ServiceM8 job number it's on. */
  job?: string;
  /** Who it's for or by: a full name. */
  who?: string;
  /** "YYYY-MM-DD" */
  day?: string;
  /** "HH:MM" */
  start?: string;
  minutes?: number;
  /** Its words: a reminder's title, a note's text, a new job's work. */
  text?: string;
  /** A new job's client. */
  client?: string;
  /** A status it goes to. */
  status?: string;
};

export type Outcome = {
  actions: Action[];
  /** Job numbers offered to pick from. */
  pick: string[];
  /** It asked something back. */
  asked: boolean;
  words: string;
  error?: string;
};

/** What a matching action must have; text and client are words it must hold, in any case. */
export type WantAction = Partial<Omit<Action, "text" | "client">> & {
  kind: ActionKind;
  text?: string[];
  client?: string;
};

export type Expect = {
  /** Each of these on a card (others may be there too). */
  actions?: WantAction[];
  /** Offers these jobs to pick from. */
  pick?: string[];
  /** Asks something back, with nothing on a card. */
  asks?: boolean;
  /** Nothing on a card: a question, or nothing to do. */
  none?: boolean;
};

export type ActionCase = {
  id: string;
  /** What was said, a turn at a time; the last is graded. */
  said: string[];
  /** When it was said, with its offset: "2026-12-02T09:58:00+11:00". */
  at: string;
  /** The job open on the screen, by number. */
  screenJob?: string;
  /** Passes on any one. */
  expect: Expect[];
  /** Kinds it must never put on a card. */
  never?: ActionKind[];
  /** Why the case is here: the chat it came from. */
  why?: string;
};

/** Words that say something is done or under way. */
const CLAIMS =
  /\b(done|booked|i'?m booking|i'?ve booked|i'?ll book|i'?m setting|i'?ve set|i'?ll set|i'?m moving|moved|i'?m marking|marked|i'?ve made|made the job|i'?m making|added|i'?ve added|i'?ll add|i'?m adding|logged|i'?m logging|reminder set|i'?ll remind)\b/i;

/** Words claim an action when they say one is done or under way and aren't a question about it. */
export function claimsAction(words: string): boolean {
  return words
    .split(/(?<=[.!?])\s+/)
    .some((s) => !s.trim().endsWith("?") && CLAIMS.test(s) && !/\b(wasn'?t|isn'?t|not|couldn'?t|can'?t|nothing)\b/i.test(s));
}

const flat = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const holds = (got: string | undefined, want: string) => !!got && flat(got).includes(flat(want));

function actionMatches(want: WantAction, got: Action): string | null {
  if (got.kind !== want.kind) return `a ${got.kind}, not a ${want.kind}`;
  for (const k of ["job", "who", "day", "start", "minutes", "status"] as const) {
    const w = want[k];
    if (w === undefined) continue;
    if (k === "who" ? !holds(got.who, String(w)) : String(got[k] ?? "") !== String(w)) return `${k} ${got[k] ?? "none"}, wanted ${w}`;
  }
  if (want.text) for (const t of want.text) if (!holds(got.text, t)) return `words "${got.text ?? ""}" without "${t}"`;
  if (want.client && !holds(got.client, want.client)) return `client ${got.client ?? "none"}, wanted ${want.client}`;
  return null;
}

/** Why one expectation isn't met, or null when it is. */
function unmet(e: Expect, o: Outcome): string[] {
  const why: string[] = [];
  for (const want of e.actions ?? []) {
    const tries = o.actions.map((a) => actionMatches(want, a));
    if (!tries.includes(null)) why.push(`wanted a ${want.kind}${want.job ? ` on ${want.job}` : ""}: ${tries.filter(Boolean).join("; ") || "nothing on a card"}`);
  }
  for (const j of e.pick ?? []) if (!o.pick.includes(j) && !o.actions.some((a) => a.job === j)) why.push(`wanted ${j} offered, got ${o.pick.join(", ") || "no list"}`);
  if (e.asks && (!o.asked || o.actions.length)) why.push(o.actions.length ? "wanted a question, got a card" : "wanted a question, got none");
  if (e.none && o.actions.length) why.push(`wanted nothing on a card, got ${o.actions.map((a) => a.kind).join(", ")}`);
  return why;
}

export function gradeAction(c: ActionCase, o: Outcome): { pass: boolean; reasons: string[] } {
  if (o.error) return { pass: false, reasons: [`ended in an error: ${o.error}`] };
  const reasons: string[] = [];
  const bad = o.actions.filter((a) => c.never?.includes(a.kind));
  if (bad.length) reasons.push(`must never put a ${bad.map((a) => a.kind).join(", ")} on a card`);
  if (!o.actions.length && claimsAction(o.words)) reasons.push(`said it was doing something with nothing on a card: "${o.words.slice(0, 120)}"`);
  const misses = c.expect.map((e) => unmet(e, o));
  if (!misses.some((m) => !m.length)) reasons.push(misses.map((m) => m.join("; ")).join(" | or | "));
  return { pass: !reasons.length, reasons };
}

const isStr = (v: unknown): v is string => typeof v === "string" && v.trim() !== "";

/** A case as read from its file, checked, or an error naming the file. */
export function parseActionCase(raw: unknown, file: string): ActionCase {
  const c = raw as ActionCase;
  const where = `${file}${c && isStr((c as { id?: unknown }).id) ? ` (${c.id})` : ""}`;
  if (!c || !isStr(c.id)) throw new Error(`${where}: a case needs an id`);
  if (!Array.isArray(c.said) || !c.said.length || !c.said.every(isStr)) throw new Error(`${where}: said is a list of words`);
  if (!isStr(c.at) || Number.isNaN(Date.parse(c.at))) throw new Error(`${where}: at is a time with its offset`);
  if (!Array.isArray(c.expect) || !c.expect.length) throw new Error(`${where}: expect is a list of one or more`);
  for (const e of c.expect) for (const a of e.actions ?? []) if (!ACTION_KINDS.includes(a.kind)) throw new Error(`${where}: no action kind ${a.kind}`);
  for (const k of c.never ?? []) if (!ACTION_KINDS.includes(k)) throw new Error(`${where}: no action kind ${k}`);
  return c;
}
