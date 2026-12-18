/* HOW A VISIT ENDED, IN WORDS (the mock https://claude.ai/artifact/ESTib5qakLMfgTXmUW9vCy,
   approved 11 November 2026: "Build from mocks approved"). The answer as the
   phone sends it, checked; and as it reads in the job note's first line,
   where the office and ServiceM8 see it before anything else:
   "Isaac, 8:45 to 2:45 · Coming back, waiting on parts". Pure. */

export const ANSWERS = ["finished", "coming_back", "quote_first", "cant"] as const;
export type Answer = (typeof ANSWERS)[number];
export const WAITING = ["more_time", "parts", "access", "someone_else"] as const;
export type Waiting = (typeof WAITING)[number];
export const REASONS = ["cancelled", "not_ours", "unsafe", "said_no"] as const;
export type Reason = (typeof REASONS)[number];
export const FREE = ["site_meeting", "quote_visit", "goodwill", "warranty", "callback"] as const;
export type Free = (typeof FREE)[number];

export type Detail = {
  quoteToo?: boolean;
  quoteWords?: string;
  quoteWho?: string;
  waiting?: Waiting;
  needed?: string;
  howLong?: string;
  booked?: string;
  reason?: Reason;
  /** Quote needed first, the quote already gone: when, as the note says it ("8:55 am"; bug 185) */
  quoteSent?: string;
  /** what's to order, heard in each person's notes and kept whole at their wrap-up (wrapup-day-plan): the office's
      Parts on order list reads it */
  toOrder?: ToOrderKept[];
};
/** One person's thing, or whole list, to order: `words` as they wrote it. */
export type ToOrderKept = { staff: string | null; by: string | null; what: string; words: string; items: string[] };
export type Charge = { kind: "job" } | { kind: "none"; reason: Free; words?: string };
export type Ending = { answer: Answer; detail: Detail; charge: Charge };

const ANSWER_WORDS: Record<Answer, string> = {
  finished: "Finished",
  coming_back: "Coming back",
  quote_first: "Quote needed first",
  cant: "Can’t go ahead",
};
const WAITING_WORDS: Record<Waiting, string> = {
  more_time: "more time needed",
  parts: "waiting on parts",
  access: "no access",
  someone_else: "needs someone else",
};
const REASON_WORDS: Record<Reason, string> = {
  cancelled: "customer cancelled",
  not_ours: "not our work",
  unsafe: "unsafe",
  said_no: "said no to the price",
};
export const FREE_WORDS: Record<Free, string> = {
  site_meeting: "site meeting",
  quote_visit: "quote visit",
  goodwill: "goodwill",
  warranty: "warranty",
  callback: "our callback",
};

const clip = (v: unknown, n: number): string | undefined => (typeof v === "string" && v.trim() ? v.trim().slice(0, n) : undefined);
const oneOf = <T extends string>(list: readonly T[], v: unknown): T | undefined => (list as readonly unknown[]).includes(v) ? (v as T) : undefined;

/** The phone's answer, kept to what it may say; null when it isn't one. */
export function endingOf(raw: unknown): Ending | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const answer = oneOf(ANSWERS, r.answer);
  if (!answer) return null;
  const d = (r.detail && typeof r.detail === "object" ? r.detail : {}) as Record<string, unknown>;
  const detail: Detail = {};
  if (answer === "finished") {
    detail.quoteToo = d.quoteToo === true;
    if (detail.quoteToo) detail.quoteWords = clip(d.quoteWords, 2000);
  } else if (answer === "coming_back") {
    detail.booked = clip(d.booked, 40);
    if (!detail.booked) {
      detail.waiting = oneOf(WAITING, d.waiting);
      if (!detail.waiting) return null;
      if (detail.waiting === "parts") detail.needed = clip(d.needed, 300);
      detail.howLong = clip(d.howLong, 60);
    }
  } else if (answer === "quote_first") {
    detail.quoteWords = clip(d.quoteWords, 2000);
    detail.quoteWho = clip(d.quoteWho, 120);
    detail.quoteSent = clip(d.quoteSent, 40);
  } else {
    detail.reason = oneOf(REASONS, d.reason);
    if (!detail.reason) return null;
  }
  const c = (r.charge && typeof r.charge === "object" ? r.charge : {}) as Record<string, unknown>;
  const free = c.kind === "none" ? oneOf(FREE, c.reason) : undefined;
  const charge: Charge = free ? { kind: "none", reason: free, words: clip(c.words, 300) } : { kind: "job" };
  for (const k of Object.keys(detail) as (keyof Detail)[]) if (detail[k] === undefined) delete detail[k];
  return { answer, detail, charge };
}

/** What the office and HeyTiff wrote onto an answer after it was said (the
    office's lists: Parts are in, Checked, Claimed; the quote job it opened)
    that a later save of the same day keeps, as long as it still fits the
    answer: an edit of the wrap-up must never put a checked job back on
    Ready to invoice, or lose the quote job ServiceM8 already has. */
export function keptFromBefore(before: unknown, next: Ending): Record<string, string> {
  const b = (before && typeof before === "object" ? before : {}) as Record<string, unknown>;
  const day = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : undefined);
  const kept: Record<string, string> = {};
  if (typeof b.quoteJob === "string" && /^[0-9a-f-]{36}$/i.test(b.quoteJob)) kept.quoteJob = b.quoteJob;
  /* told ServiceM8 no quote was needed: kept while it still isn't */
  if (b.quoteDropped === "noted" && !(next.answer === "finished" && next.detail.quoteToo)) kept.quoteDropped = "noted";
  if (next.answer === "finished" && day(b.checked)) kept.checked = day(b.checked)!;
  if (((next.answer === "coming_back" && next.detail.waiting === "parts") || next.detail.toOrder?.length) && day(b.partsIn)) kept.partsIn = day(b.partsIn)!;
  if (next.charge.kind === "none" && next.charge.reason === "warranty" && day(b.claimed)) kept.claimed = day(b.claimed)!;
  return kept;
}

/** WHAT AN EDIT DOES TO THE QUOTE JOB (found in review, 12 November 2026):
    the answer said again with a quote to build opens it (the same job, a job
    a day, lib/mobile/quote-job); taken off, it's stopped if it hasn't gone,
    or ServiceM8 is told it isn't needed; its words changed once it's open,
    ServiceM8 is told the new ones. `revive` when ServiceM8 was told it isn't
    needed, and now it is. Null when the quote job has nothing to do. */
export type QuoteMove =
  | { kind: "open"; revive: boolean }
  | { kind: "drop" }
  | { kind: "words"; quoteJob: string; words: string }
  | null;

export function quoteMove(before: { answer: string; detail: unknown } | null, next: Ending): QuoteMove {
  const b = (before?.detail && typeof before.detail === "object" ? before.detail : {}) as Record<string, unknown>;
  const was = before?.answer === "finished" && b.quoteToo === true;
  const now = next.answer === "finished" && next.detail.quoteToo === true;
  if (!now) return was ? { kind: "drop" } : null;
  const quoteJob = typeof b.quoteJob === "string" && /^[0-9a-f-]{36}$/i.test(b.quoteJob) ? b.quoteJob : null;
  const wordsBefore = typeof b.quoteWords === "string" ? b.quoteWords.trim() : "";
  const words = next.detail.quoteWords?.trim() ?? "";
  if (was && quoteJob && words !== wordsBefore) return { kind: "words", quoteJob, words };
  return { kind: "open", revive: !was && b.quoteDropped === "noted" };
}

/** Words for the note's first line: one line, and never the " · " its parts are split by. */
const oneLine = (v: string | undefined): string => (v ?? "").replace(/\s*·\s*/g, ", ").replace(/\s+/g, " ").trim();

/** "Coming back, waiting on parts: 2 WiFi modules", "Finished, and a quote to build", "Quote needed first: Swap the pump, Luke to quote", "Can’t go ahead, unsafe"; then "No charge, site meeting". */
export function endingWords(e: Ending): string {
  let words = ANSWER_WORDS[e.answer];
  if (e.answer === "finished" && e.detail.quoteToo) words += ", and a quote to build";
  if (e.answer === "coming_back") words += e.detail.booked ? `, booked ${e.detail.booked}` : e.detail.waiting ? `, ${WAITING_WORDS[e.detail.waiting]}` : "";
  /* WHICH PARTS (Isaac, 30 November 2026, after Alex's "Quote needed first" lost its quote): "waiting on parts" said
     nothing of the parts typed, which only the office's Parts list showed; ServiceM8 and the diary read them too now */
  if (e.answer === "coming_back" && !e.detail.booked && e.detail.waiting === "parts") words += oneLine(e.detail.needed) ? `: ${oneLine(e.detail.needed)}` : "";
  if (e.answer === "cant" && e.detail.reason) words += `, ${REASON_WORDS[e.detail.reason]}`;
  /* WHAT TO QUOTE, AND WHO (Alex, job 3580, 30 November 2026): "Quote needed first" alone left ServiceM8 and the
     job's diary without the quote he typed or the person he picked; both are said, as the office's Quotes list says
     them. Finished's quote words go on the quote job it opens, so its line stays as it was. */
  if (e.answer === "quote_first") {
    const what = oneLine(e.detail.quoteWords);
    const sent = oneLine(e.detail.quoteSent);
    words += [sent ? `, quote sent ${sent}` : "", what ? `: ${what}` : "", e.detail.quoteWho ? `, ${e.detail.quoteWho} to quote` : ""].join("");
  }
  return e.charge.kind === "none" ? `${words} · No charge, ${FREE_WORDS[e.charge.reason]}` : words;
}

/* THE QUOTE ALREADY SENT (bug 185, Isaac, 11 December 2026, on 3637's wrap-up minutes after he sent its quote: "I've
   already sent the quote off"; then "Show Quote sent" to https://claude.ai/artifact/BRZWEhujpJmtXJicTiZAyC). Quote
   needed first asked What's to quote? and Who quotes it of a quote that had gone. Now it shows when it went, as Next
   visit shows a booking. The time is the account's wall clock ("2026-12-11 08:55:30"): the row says the day as the
   phone's today has it, the note's line only the time when it went the day being wrapped up. */
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const dayBefore = (d: string) => new Date(Date.parse(`${d}T12:00:00Z`) - 86_400_000).toISOString().slice(0, 10);

export type QuoteSent = { title: string; line: string; sameDay: boolean };

/** When the quote went, for the wrap-up's row ("Today, 8:55 am") and the note's line ("8:55 am"); null for a stamp that isn't one. */
export function quoteSentWords(stamp: string, day: string, today: string): QuoteSent | null {
  const m = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}):(\d{2})/.exec(stamp.trim());
  if (!m) return null;
  const date = m[1]!, hh = m[2]!, mm = m[3]!;
  const h = Number(hh);
  if (h > 23 || Number(mm) > 59) return null;
  const time = `${h % 12 || 12}:${mm} ${h < 12 ? "am" : "pm"}`;
  const [y, mo, d] = date.split("-").map(Number) as [number, number, number];
  const dated = `${d} ${MONTHS[mo - 1]}`;
  const weekday = WEEKDAYS[new Date(Date.UTC(y, mo - 1, d)).getUTCDay()];
  const title = date === today ? `Today, ${time}` : date === dayBefore(today) ? `Yesterday, ${time}` : `${weekday} ${dated}, ${time}`;
  return { title, line: date === day ? time : `${dated}, ${time}`, sameDay: date === day };
}

const ENDING_START = /^(Finished|Coming back|Quote needed first|Can’t go ahead|Can't go ahead|No charge)\b/;

/** The note with the ending in its first line, any ending it had before taken out:
    "Isaac, 8:45 to 2:45 · 4 photos" and Finished is "Isaac, 8:45 to 2:45 · 4 photos · Finished". */
export function withEnding(note: string, words: string): string {
  const at = note.indexOf("\n");
  const first = (at < 0 ? note : note.slice(0, at)).trim();
  const rest = at < 0 ? "" : note.slice(at);
  const kept = first.split(" · ").filter((part, i) => i === 0 || !ENDING_START.test(part.trim()));
  return `${[...kept, ...words.split(" · ")].join(" · ")}${rest}`;
}
