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

/** The day a read is for: `on`, a day already over, for its wrap-up the morning after or any day after that it's
    still owed; else today. It was a week back at most, and an older day owed was read as TODAY: the wrap-up asked
    after today's jobs under that day's name and kept the answers there, so the old day was never wrapped up and came
    round again after today's Done (Isaac, 4 December 2026: "the wrap up is a shit show. Its bringin me around in
    circles and mixing days up", 24 November owed, 10 days back, wrapped with today's jobs). A day with no clock on
    reads as nothing, which wraps it up. */
export function dayAsked(on: string | null | undefined, realToday: string): string {
  return on && /^\d{4}-\d{2}-\d{2}$/.test(on) && !Number.isNaN(Date.parse(`${on}T12:00:00Z`)) && on <= realToday ? on : realToday;
}
