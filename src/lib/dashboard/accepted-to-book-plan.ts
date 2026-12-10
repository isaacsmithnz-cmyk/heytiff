import { sm8LocalStamp } from "@/lib/integrations/sm8-sync-plan";

/* ACCEPTED TO BOOK, decided (lib/dashboard/accepted-to-book reads). Home's
   list of quotes the customer said yes to that nobody has booked yet.

   ONLY HEYTIFF'S OWN YES PUTS A JOB HERE: a quote marked Customer accepted,
   or Manually accept, on the quote. Never ServiceM8's statuses (Isaac, 1
   December 2026: "only take information from tiff regarding
   booking/rebooking sm8 info will be inaacurate", "it will say like 500
   jobs to book"): its Work Orders are never closed, so a list built on them
   is hundreds of rows nobody acts on. ServiceM8's mirror only takes a job
   OFF: Completed or Unsuccessful there, deleted there, or a visit booked
   that starts at or after the yes.

   WHEN THE YES WAS SAID: the mark kept with it (byHand.acceptedMark). A yes
   marked before that mark was kept has its "Option N accepted" in Tiff's
   thread on the quote instead. Failing both, the draft's last save, which
   is never before the yes: a visit booked between the two is missed, so the
   job can show when it needn't, never the other way. With none of the three
   there is no moment to measure from, and no telling the install from the
   measure-up booked before the yes, so the job is left out, not guessed at.

   BOOKED SINCE is by the minute, not the day. ServiceM8 keeps a visit's
   start as the account's wall clock ("2026-12-16 11:30:00"), so the yes is
   turned into the same clock and the two compare as text. A quote accepted
   on the spot at the measure-up has that morning's visit before the yes,
   and that visit is not the install.

   Days waited run from the yes's day to today, both in the account's zone.
   Oldest first: the longest wait heads the list. Pure. */

export type AcceptedRow = {
  jobUuid: string;
  /** YYYY-MM-DD, in the account's zone */
  acceptedOn: string;
  /** since the yes, to today */
  days: number;
  /** the accepted option ex GST, as the quote prices it today; null when it can't be priced */
  valueCents: number | null;
  /** the accepted option's labour lines, in hours; null when it has none */
  labourHours: number | null;
};

/** One quote with an option accepted in HeyTiff, as the reader found it. */
export type AcceptedQuote = {
  jobUuid: string;
  /** byHand.acceptedMark.at: when Customer accepted / Manually accept was pressed */
  markAt: string | null;
  /** the latest "Option N accepted" for that option in Tiff's thread on the quote */
  milestoneAt: string | null;
  /** quote_drafts.updated_at */
  savedAt: string | null;
  /** the job in ServiceM8's mirror; null when it isn't there */
  job: { status: string | null; active: boolean } | null;
  /** the starts of the job's booked visits, the account's wall clock */
  visits: readonly string[];
  valueCents: number | null;
  labourHours: number | null;
};

/** ServiceM8 statuses that end a job: nothing is left to book. */
const ENDED = new Set(["Completed", "Unsuccessful"]);
/** Whether the job is still there to book in ServiceM8. */
export const jobOpen = (job: AcceptedQuote["job"]): boolean => !!job && job.active && !(job.status && ENDED.has(job.status));
const WALL = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/;

/** An instant as Postgres or JavaScript wrote it, in ms; null when unreadable. */
function instant(s: string | null): number | null {
  if (!s) return null;
  const t = Date.parse(s.includes("T") ? s : s.replace(" ", "T").replace(/\+00$/, "Z"));
  return Number.isFinite(t) ? t : null;
}

/** When the yes was said, on the account's wall clock; null when nothing says. */
export function acceptedStamp(q: Pick<AcceptedQuote, "markAt" | "milestoneAt" | "savedAt">, zone: string | null): string | null {
  const t = instant(q.markAt) ?? instant(q.milestoneAt) ?? instant(q.savedAt);
  if (t === null) return null;
  /* no zone synced: UTC, as todayOf falls back to */
  return (zone ? sm8LocalStamp(t, zone) : null) ?? new Date(t).toISOString().slice(0, 19).replace("T", " ");
}

/** The latest "Option N accepted" for option `option` (0-based) in a quote's thread. */
export function acceptedMilestoneAt(events: readonly { text: string | null; at: string }[], option: number): string | null {
  const said = `Option ${option + 1} accepted`;
  let last: string | null = null;
  let lastMs = -Infinity;
  for (const e of events) {
    const t = e.text === said ? instant(e.at) : null;
    if (t !== null && t > lastMs) {
      last = e.at;
      lastMs = t;
    }
  }
  return last;
}

const daysBetween = (from: string, to: string) => Math.max(0, Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000));

/** The quotes still to book, oldest yes first. `today` is YYYY-MM-DD in `zone`. */
export function acceptedToBook(quotes: readonly AcceptedQuote[], today: string, zone: string | null): AcceptedRow[] {
  const kept: { stamp: string; row: AcceptedRow }[] = [];
  for (const q of quotes) {
    if (!jobOpen(q.job)) continue;
    const stamp = acceptedStamp(q, zone);
    if (!stamp) continue;
    if (q.visits.some((v) => WALL.test(v) && v >= stamp)) continue;
    const acceptedOn = stamp.slice(0, 10);
    kept.push({ stamp, row: { jobUuid: q.jobUuid, acceptedOn, days: daysBetween(acceptedOn, today), valueCents: q.valueCents, labourHours: q.labourHours } });
  }
  return kept.sort((a, b) => a.stamp.localeCompare(b.stamp) || a.row.jobUuid.localeCompare(b.row.jobUuid)).map((k) => k.row);
}
