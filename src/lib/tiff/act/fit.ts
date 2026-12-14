/* FITTING VISITS INTO FREE TIME — pure. "Put these on me today" with no
   times: each visit goes in the person's next free time that day, after
   what's booked and after the visits drafted before it, in the order said
   (Isaac, 7 December 2026, "1. As long as they can be moved easily": a
   card's Change sets another time before Approve, and a move after).

   The day runs 7 am to 5 pm. A visit is an hour unless a length was said,
   with half an hour to get between jobs, and starts on a quarter hour;
   today it starts no sooner than the next quarter hour. */

export const DAY_STARTS = "07:00";
export const DAY_ENDS = "17:00";
/** Minutes left between one visit and the next, to get there. */
export const TRAVEL = 30;

const mins = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const quarter = (m: number) => Math.ceil(m / 15) * 15;

/** The first free start for `minutes` among the times taken, from `from`, or null when the day has no room. */
export function firstFree(taken: readonly { start: string; end: string }[], minutes: number, from: string): string | null {
  const busy = taken.map((t) => [mins(t.start), mins(t.end)] as const).sort((a, b) => a[0] - b[0]);
  const free = (t: number) => busy.every(([s, e]) => t >= e + TRAVEL || t + minutes + TRAVEL <= s);
  const tries = [quarter(Math.max(mins(from), mins(DAY_STARTS))), ...busy.map(([, e]) => quarter(e + TRAVEL))].sort((a, b) => a - b);
  for (const t of tries) if (t >= mins(from) && t + minutes <= mins(DAY_ENDS) && free(t)) return hhmm(t);
  return null;
}

/** Where a day's fitting starts: 7 am, or today the next quarter hour. */
export function fitFrom(day: string, today: string, now: string): string {
  return day === today ? hhmm(Math.max(mins(DAY_STARTS), quarter(mins(now) + 1))) : DAY_STARTS;
}
