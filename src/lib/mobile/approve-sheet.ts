import { dayClass, derive, dowOf, seedBreakMinutes, splitDay, type Settings, type StaffWeek, type WeekCtx, type WeekDay } from "@/components/timepay/logic";
import { dayWord } from "@/components/timepay/sheet-line";
import { checksByDay } from "@/lib/timepay/day-checks";
import { dateOfDay } from "@/lib/timepay/period";
import type { SheetState } from "@/lib/timepay/query";

/* SOMEONE'S TIMESHEET, OPENED TO APPROVE (Isaac, 28 November 2026, "Yes,
   build it" to https://claude.ai/artifact/8yn1TWAa6Tna6DUZxXpSg9): their
   days as their own phone shows them, what there is to check said on its
   day (lib/timepay/day-checks, from derive's own reasons), each day's
   payroll split for when it's opened, and the totals that go to payroll.
   Worked out from the Team screen's own loader (loadTimepay), so it reads
   what the web's review card reads. A pure shape: the route reads. */

export type ApproveSheetDay = {
  date: string;
  entry: StaffWeek["days"][number];
  cls: ReturnType<typeof dayClass>;
  word: string;
  /** what to check on the day, each one short; empty for a day with nothing */
  checks: string[];
  breakMin: number;
  /** the payroll lines, where the day is worth more than its hours */
  split: { n: number; o15: number; o2: number; forPayroll: number } | null;
};

export type ApproveSheet = {
  staffId: string;
  name: string;
  period: { start: string; range: string };
  status: SheetState["status"];
  /** derive's own verdict: nothing to look at */
  ready: boolean;
  /** how many days have something to check */
  toCheck: number;
  days: ApproveSheetDay[];
  totals: { worked: number; normal: number; ot: number; ot2: number; paidAbsence: number };
};

export function approveSheet(
  t: { settings: Settings; week: WeekDay[]; today: number; through?: number },
  s: StaffWeek,
  period: { start: string; range: string },
  status: SheetState["status"],
): ApproveSheet {
  const week: WeekCtx = { week: t.week, today: t.today, through: t.through, workDays: s.workDays, dayHours: s.dayHours, holidays: s.holidayDays, certMissing: s.certMissing };
  const d = derive(s, t.settings, week);
  const on = checksByDay(d.checks);
  return {
    staffId: s.id,
    name: s.name,
    period,
    status,
    ready: d.status === "ready",
    toCheck: on.size,
    days: s.days.map((entry, i) => {
      const cls = dayClass(entry, i, t.settings, week);
      const dow = dowOf(t.week[i]);
      const sp = entry.t === "work" ? splitDay(entry.h, dow, t.settings, { publicHoliday: (s.holidayDays ?? []).includes(i), in: entry.in, out: entry.out }) : null;
      return {
        date: dateOfDay(period.start, i),
        entry,
        cls,
        word: dayWord(entry, cls, dow, t.settings),
        checks: on.get(i) ?? [],
        breakMin: seedBreakMinutes(entry, t.settings),
        split: sp && (sp.o15 || sp.o2) ? { n: sp.n, o15: sp.o15, o2: sp.o2, forPayroll: sp.n + sp.o15 * 1.5 + sp.o2 * 2 } : null,
      };
    }),
    totals: { worked: d.worked, normal: d.normal, ot: d.ot, ot2: d.ot2, paidAbsence: d.leave + d.sick + d.ph },
  };
}
