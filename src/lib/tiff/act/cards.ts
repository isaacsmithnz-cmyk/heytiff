/* WHAT TIFF WOULD WRITE, ON A CARD — pure, on both sides of the wire.

   Her new brain never writes. Every change she means to make is a card that
   shows exactly what will be written (the job, the person, the day and time,
   the words), and nothing happens until the person approves it (Isaac, 2
   December 2026, after the trade apps that do this reliably: a fixed list of
   actions, a draft card before saving, a pick list when the match isn't
   clear). When she isn't sure which job, she offers a short list to pick
   from instead of a card. The words she says after an approval come from
   what the write did, never from her. */

import { fmtAuWeekdayDayMonth } from "@/lib/au-dates";
import type { Action, ActionKind } from "@/lib/tiff/action-evals/grade";

export type CardJob = { uuid: string; number: string | null; client: string | null; address: string | null };
export type CardPerson = { id: string; name: string };
export type UsedItem = { what: string; qty: number; unit: string };

export type Card = {
  /** "c1", "c2": one turn's cards, in the order drafted. */
  id: string;
  kind: ActionKind;
  job?: CardJob;
  /** Who it's for or by. A booking may have several. */
  people?: CardPerson[];
  /** "YYYY-MM-DD", the business's own date. */
  day?: string;
  /** "HH:MM" on the business's clock. */
  start?: string;
  minutes?: number;
  /** Leave's last day. */
  untilDay?: string;
  /** A move's or a cancel's booking as it is now. */
  fromDay?: string;
  fromStart?: string;
  /** Its words: a note, a reminder's or task's title, a new job's work. */
  text?: string;
  /** A new job's client and site. */
  client?: string;
  address?: string;
  /** The customer a new job is for, when they're already in the book. */
  existingClient?: { uuid: string; name: string } | null;
  status?: string;
  items?: UsedItem[];
  contact?: { name: string; phone?: string; email?: string; role?: string };
  /** What to check before approving: "Already booked at 11:00 on 2763." */
  notes: string[];
  /** The card from an earlier turn this one changes. */
  replaces?: string;
};

export type PickOption = { uuid: string; number: string | null; label: string };

/** A short list to pick from, when it isn't clear which job. */
export type Pick = {
  question: string;
  /** What happens once one is picked: "Book you tomorrow 8:00". */
  then: string;
  options: PickOption[];
  /** "None of these, make a new job" is one of the answers. */
  newJob: boolean;
};

/** What a card says, a line at a time, as the person reads it. */
export function cardLines(c: Card): string[] {
  const who = (c.people ?? []).map((p) => p.name).join(", ");
  const when = [c.day ? fmtAuWeekdayDayMonth(c.day) : "", c.start ?? "", c.minutes ? `for ${minutesSaid(c.minutes)}` : ""].filter(Boolean).join(" ");
  const job = c.job ? jobLine(c.job) : "";
  const lines: Record<ActionKind, string[]> = {
    book: [`Book ${who}`, job, when, c.text ?? ""],
    move: [`Move ${who}'s booking`, job, `from ${[c.fromDay ? fmtAuWeekdayDayMonth(c.fromDay) : "", c.fromStart ?? ""].join(" ").trim()}`, `to ${when}`],
    cancel: [`Take ${who} off`, job, [c.fromDay ? fmtAuWeekdayDayMonth(c.fromDay) : "", c.fromStart ?? ""].join(" ").trim()],
    new_job: [`New job for ${c.existingClient ? `${c.existingClient.name} (already a customer)` : c.client ?? ""}`, c.address ?? "", c.text ?? ""],
    note: ["Note on the job", job, c.text ?? ""],
    reminder: [`Remind ${who}`, when, c.text ?? "", job],
    task: [`Task for ${who}`, c.text ?? "", c.day ? `due ${fmtAuWeekdayDayMonth(c.day)}` : "", job],
    status: [`Job goes to ${c.status ?? ""}`, job],
    used: ["Used on the job", job, ...(c.items ?? []).map((i) => `${i.qty} ${i.unit} ${i.what}`)],
    time: [`Time on the job for ${who}`, job, when],
    leave: [`Leave for ${who}`, [c.day ? fmtAuWeekdayDayMonth(c.day) : "", c.untilDay && c.untilDay !== c.day ? `to ${fmtAuWeekdayDayMonth(c.untilDay)}` : ""].join(" ").trim(), c.text ?? ""],
    block_out: [`Block out ${who}`, when, c.text ?? ""],
    contact: ["Contact on the job", job, [c.contact?.name, c.contact?.role, c.contact?.phone, c.contact?.email].filter(Boolean).join(", ")],
    site_info: ["Kept for the site", job, c.text ?? ""],
  };
  return lines[c.kind].filter((l) => l && l.trim());
}

export const jobLine = (j: CardJob) => [j.number ? `#${j.number}` : "", j.client ?? "", j.address ?? ""].filter(Boolean).join(", ");

const minutesSaid = (m: number) => (m % 60 === 0 ? `${m / 60} hour${m === 60 ? "" : "s"}` : m > 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`);

/** A card as the action evals read it: one action per person on it. */
export function cardActions(c: Card): Action[] {
  const base: Action = {
    kind: c.kind,
    ...(c.job?.number ? { job: c.job.number } : {}),
    ...(c.day ? { day: c.day } : {}),
    ...(c.start ? { start: c.start } : {}),
    ...(c.minutes ? { minutes: c.minutes } : {}),
    ...(c.status ? { status: c.status } : {}),
  };
  const text =
    c.kind === "new_job"
      ? [c.text, c.address].filter(Boolean).join(" ")
      : c.kind === "used"
        ? (c.items ?? []).map((i) => `${i.qty} ${i.unit} ${i.what}`).join("; ")
        : c.kind === "contact"
          ? c.contact?.name
          : c.text;
  const withWords: Action = {
    ...base,
    ...(text ? { text } : {}),
    ...(c.kind === "new_job" ? { client: c.existingClient?.name ?? c.client } : {}),
  };
  const people = c.people ?? [];
  return people.length ? people.map((p) => ({ ...withWords, who: p.name })) : [withWords];
}

/** Words that say something is done or under way: she may say them only
    about a card, never with none. Kept apart from the evals' own check so
    the rule is hers, not the grader's. */
const DOING =
  /\b(done|all set|sorted|booked( you| him| her| them| in)?|i'?m (booking|setting|moving|marking|adding|logging|making|creating|putting|sending|cancelling|scheduling)|i'?ve (booked|set|added|made|moved|marked|logged|created|put|sent|cancelled|scheduled|noted)|i'?ll (book|set|add|make|move|mark|log|create|put|send|cancel|schedule|remind)|(reminder|task|note|booking|job) (is )?(set|made|added|created|saved|booked)|has been (booked|added|set|made|created|moved|saved))\b/i;

/** Whether words claim a change with nothing drafted to show for it. */
export function claimsDoing(words: string): boolean {
  return words
    .split(/(?<=[.!?])\s+/)
    .some((s) => !s.trim().endsWith("?") && DOING.test(s) && !/\b(can'?t|couldn'?t|won'?t|not|nothing|haven'?t|didn'?t|isn'?t)\b/i.test(s));
}
