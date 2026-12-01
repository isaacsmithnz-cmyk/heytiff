import { plusDays } from "@/lib/workboard/dates";

/* SOMEONE'S LEAVE ON THE SCHEDULE'S NOT BOOKED LIST, in words the phone can say (bug 162, Isaac, 1 December 2026: "Sick
   leave times are weird", on "SICK Leave, 12:00 to 11:59"). ServiceM8 keeps a whole day's leave as 00:00 to 23:59, and
   only a span running to midnight was taken as all day, so the phone said its times. A span ending in the day's last
   minute is to the end of the day. The leave type's name stays as typed (RDO, TOIL). */

/** Where a span ends, a minute short of midnight taken as midnight: "2026-12-01 23:59:00" → "2026-12-02 00:00:00". */
function endOf(end: string): string {
  return /^\d{4}-\d{2}-\d{2} 23:59(:\d{2})?$/.test(end) ? `${plusDays(end.slice(0, 10), 1)} 00:00:00` : end;
}

/** A leave's span on `dayISO` (wall times "YYYY-MM-DD HH:MM:SS"): all day, running on to a later day, or its hours. */
export function leaveOn(a: { name: string | null; start: string; end: string }, dayISO: string): { word: string | null; until: string | null; from: string | null; to: string | null } {
  const next = `${plusDays(dayISO, 1)} 00:00:00`;
  const end = endOf(a.end);
  const allDay = a.start <= `${dayISO} 00:00:00` && end >= next;
  const runsOn = end > next;
  /* an end at midnight is the day before's last moment */
  const lastDay = end.slice(11) === "00:00:00" ? plusDays(end.slice(0, 10), -1) : end.slice(0, 10);
  return {
    word: a.name?.trim() || null,
    until: runsOn && lastDay > dayISO ? lastDay : null,
    from: allDay || runsOn ? null : a.start,
    to: allDay || runsOn ? null : a.end,
  };
}
