/* QUOTES WON, the plan (Isaac, 11 December 2026: "I want to have a quotes
   WON tab that shows jobs that we've just won. They must have been a quote
   first to have won it. Work orders don't really count."; "Build" to
   https://claude.ai/artifact/15zHb2otVwSo133xSYmigE).

   Won is ServiceM8 making the job a Work Order, its work_order_date; a job
   since finished (Completed) was still won. It was a quote first where
   ServiceM8 says a quote was sent or dated, or where Tiff wrote one for it.
   A job that went straight to a Work Order isn't a quote won. A pure plan:
   lib/dashboard/quotes-won reads. */

export type WonCandidate = {
  uuid: string;
  status: string | null;
  work_order_date: string | null;
  quote_date: string | null;
  quote_sent_stamp: string | null;
};

export type WonQuote = {
  jobUuid: string;
  /** YYYY-MM-DD, the day it became a Work Order */
  wonOn: string;
  /** YYYY-MM-DD, the day the quote was sent, or dated where ServiceM8 has no sent stamp */
  sentOn: string | null;
  done: boolean;
};

/** ServiceM8 writes "0000-00-00 00:00:00" for a date it doesn't have. */
export const isStamp = (v: string | null | undefined): v is string => !!v && /^\d{4}-\d{2}-\d{2}/.test(v) && !v.startsWith("0000");

export function quotesWon(rows: readonly WonCandidate[], tiffQuoted: ReadonlySet<string>, since: string): WonQuote[] {
  return rows
    .filter((r) => (r.status === "Work Order" || r.status === "Completed") && isStamp(r.work_order_date) && r.work_order_date.slice(0, 10) >= since)
    .filter((r) => isStamp(r.quote_sent_stamp) || isStamp(r.quote_date) || tiffQuoted.has(r.uuid.toLowerCase()))
    .map((r) => {
      const sent = isStamp(r.quote_sent_stamp) ? r.quote_sent_stamp : isStamp(r.quote_date) ? r.quote_date : null;
      return { jobUuid: r.uuid, wonOn: r.work_order_date!.slice(0, 10), sentOn: sent ? sent.slice(0, 10) : null, done: r.status === "Completed" };
    })
    .sort((a, b) => (a.wonOn < b.wonOn ? 1 : a.wonOn > b.wonOn ? -1 : 0));
}
