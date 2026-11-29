/* WHO WORKS, FROM ONE SETTING (Isaac, 29 November 2026, on the Schedule's
   columns: "there are staff here that are in active or contractors/part
   time", then "fix it so one setting fixes all, including timesheets. its
   telling me i need to pay all the contractors on the books full time").

   A person's page says what they are, and everything else follows it: their
   Status, their Employment type, and their Normal week's days. Timesheets
   already read the employment type (lib/staff/employment: a subcontractor
   has no timesheet, a casual has nothing presumed); this is the same answer
   for the Schedule and for how much the team can take on a day.

   - Inactive: nowhere, unless something is booked on them.
   - Full-time, Part-time, Apprentice: the team. A column on the days of
     their Normal week, and counted toward the day's capacity on those days.
   - Casual and Subcontractor: on the Schedule only on a day they're booked
     or off, and never counted: no one expects them on a day nothing is
     booked.

   Someone in ServiceM8 with no HeyTiff person linked has no page to say
   what they are, so they keep the Schedule's own switch (Counts toward the
   schedule, schedule_capacity_staff), as before. */

import { classifyEmployment } from "@/lib/staff/employment";

/** What a person is to the Schedule. `days` are their working days, Monday 0. */
export type WorksAs = { kind: "team" | "booked" | "gone"; days: number[] };

/** Monday 0 to Sunday 6, the Normal week's numbering. */
export const dowOfISO = (iso: string): number => (new Date(`${iso}T00:00:00Z`).getUTCDay() + 6) % 7;

/** What a person's page makes them, given the business's working days. */
export function worksAs(p: { status?: string | null; employment_type?: string | null; work_days?: unknown }, businessDays: readonly number[]): WorksAs {
  if ((p.status ?? "Active") === "Inactive") return { kind: "gone", days: [] };
  if (classifyEmployment(p.employment_type) !== "permanent") return { kind: "booked", days: [] };
  /* an empty set of own days is a real answer, "no set days", as the timesheet reads it */
  const own = Array.isArray(p.work_days) ? (p.work_days as unknown[]).map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n <= 6) : null;
  return { kind: "team", days: own ?? [...businessDays] };
}

/** Whether they're expected on this day: the team, on one of their days. */
export const expectedOn = (w: WorksAs, dayISO: string): boolean => w.kind === "team" && w.days.includes(dowOfISO(dayISO));

/** The Schedule's people for these days, given who works and the switch for
    the unlinked: each ServiceM8 person expected on any of them, or, with no
    HeyTiff person, switched on to count. Anyone booked or off on the day is
    added by the day's own read, whatever this says. */
export function scheduledPeople<T extends { uuid: string }>(
  everyone: readonly T[],
  days: readonly string[],
  who: ReadonlyMap<string, WorksAs>,
  counted: ReadonlySet<string>,
): T[] {
  return everyone.filter((s) => {
    const w = who.get(s.uuid.toLowerCase());
    return w ? days.some((d) => expectedOn(w, d)) : counted.has(s.uuid.toLowerCase());
  });
}
