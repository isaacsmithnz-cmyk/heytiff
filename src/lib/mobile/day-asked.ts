/* WHICH DAY A READ IS FOR (Isaac, 30 November 2026: "My day wrap-ups on the
   app just keep saying I had 3 days ... it just says nothing to wrap up, no
   jobs. And then it says 7 o'clock to 9:28, nothing logged ... But that was
   for this morning, not for last week").

   A day still on is the day, whatever date the phone's on: a night shift
   that began yesterday is today's. But a wrap-up of a day already over asks
   for that day by its date, and the day on is another: it read this
   morning's, its jobs (none yet) and its gap (7:00 to 9:28), for Thursday's
   and Friday's. Pure, so it's tested (__tests__/day-asked.test.ts). */

/** Whether the day on is the one to read: always for today, and for an earlier day only when it is that day. */
export function onDayServes(onDate: string, asked: string, today: string): boolean {
  return asked === today || onDate === asked;
}
