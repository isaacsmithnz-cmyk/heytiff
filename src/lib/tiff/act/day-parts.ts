/* THE PARTS OF A DAY — pure. What "morning", "afternoon" and "tonight" mean
   when no time is said, the same every time, in code rather than left to
   the model (Isaac, 7 December 2026, "1" to the rule book: morning is 7 am,
   tonight is 7 pm, and an afternoon blocked out is 1 pm to 5 pm).

   A reminder rings at the part's start. Time blocked out runs the part's
   length (tonight has none: she asks how long). Said for today once the
   part has begun, it starts at the next quarter hour instead, and keeps its
   end: "block out this afternoon" at 2:10 is 2:15 till 5. */

export type DayPart = "morning" | "afternoon" | "tonight";
export const DAY_PARTS: DayPart[] = ["morning", "afternoon", "tonight"];

const PARTS: Record<DayPart, { start: string; end: string | null }> = {
  morning: { start: "07:00", end: "12:00" },
  afternoon: { start: "13:00", end: "17:00" },
  tonight: { start: "19:00", end: null },
};

const mins = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

export const isDayPart = (v: unknown): v is DayPart => typeof v === "string" && (DAY_PARTS as string[]).includes(v);

/** The minutes from a time said to the end of the part said with it ("Friday afternoon from 2" is 2 till 5), when it has one. */
export function untilPartEnds(part: DayPart, start: string): number | undefined {
  const end = PARTS[part].end;
  return end && mins(end) > mins(start) ? mins(end) - mins(start) : undefined;
}

/** The start, and the minutes when the part has an end, of a part of a day: today's from the next quarter hour once it's begun. */
export function partOfDay(part: DayPart, { day, today, now }: { day: string; today: string; now: string }): { start: string; minutes?: number } {
  const p = PARTS[part];
  let start = mins(p.start);
  if (day === today) start = Math.max(start, Math.ceil((mins(now) + 1) / 15) * 15);
  const end = p.end ? mins(p.end) : null;
  if (start >= 24 * 60) start = 24 * 60 - 15;
  return { start: hhmm(start), ...(end !== null && end > start ? { minutes: end - start } : {}) };
}
