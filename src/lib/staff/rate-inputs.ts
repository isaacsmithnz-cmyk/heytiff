import type { StaffMember, TimesheetEntry, VehicleRecord } from "@/components/rate-calculator/engine";

/* WHAT THE RATE CALCULATOR READS, FROM WHERE IT ALREADY LIVES (Isaac, 29
   November 2026, "Yes, build it" to the original calculator's layout in
   today's look, https://claude.ai/artifact/QSzeKMEAnqs6v3Mkvvpfeh).

   The original priced each person from timesheets that tagged every day
   Install, Service, Admin or Non-Billable. HeyTiff's timesheets say only the
   hours paid, so the tag comes from where the work was done instead: each
   person's ServiceM8 job time, by the job's category. A week's paid hours,
   from Time & Pay, split into the hours on install jobs, on service jobs,
   and the rest; job time beyond the hours paid is a check-in left open, and
   is cut back to what was paid. Pure; the reads are rate-inputs-server.ts. */

/** How far back the calculator looks. */
export const JOB_TIME_WEEKS = 12;
/** One check-in longer than this is a check-in left open, not a day's work. */
export const MAX_ACTIVITY_HOURS = 14;

export type JobRole = "install" | "service" | "warranty" | "other" | "not_job";

/** A stretch of job time: who, which kind of job, when. */
export type JobStretch = { staffId: string; role: JobRole; start: string; end: string };
/** A day's paid hours from Time & Pay. */
export type PaidDay = { staffId: string; date: string; hours: number };

export type JobTime = {
  /** hours paid, in the weeks counted */
  paid: number;
  install: number;
  service: number;
  /** hours on warranty jobs: unpaid by the customer, the install buffer's evidence */
  warranty: number;
};

export type RateInputs = {
  staff: StaffMember[];
  timesheets: Record<string, TimesheetEntry[]>;
  jobTime: JobTime;
};

const DAY = 86_400_000;
const isoDay = (t: number) => new Date(t).toISOString().slice(0, 10);
const dayOf = (s: string) => Date.parse(`${s.slice(0, 10)}T00:00:00Z`);

/** The Sunday a day's week ends on, as YYYY-MM-DD. */
export function weekEnding(date: string): string {
  const t = dayOf(date);
  const dow = new Date(t).getUTCDay(); // 0 Sunday
  return isoDay(t + ((7 - dow) % 7) * DAY);
}

/** The weeks the calculator counts: the last JOB_TIME_WEEKS whole weeks before today. */
export function jobTimeWindow(today: string): { from: string; to: string } {
  const thisSunday = dayOf(weekEnding(today));
  const to = thisSunday - 7 * DAY; // last whole week's Sunday
  return { from: isoDay(to - (JOB_TIME_WEEKS * 7 - 1) * DAY), to: isoDay(to) };
}

/** A stretch's hours, a check-in left open cut to a long day. */
export function stretchHours(start: string, end: string): number {
  const a = Date.parse(start.replace(" ", "T") + "Z");
  const b = Date.parse(end.replace(" ", "T") + "Z");
  if (!Number.isFinite(a) || !Number.isFinite(b) || b <= a) return 0;
  return Math.min(MAX_ACTIVITY_HOURS, (b - a) / 3_600_000);
}

type Week = { paid: number; install: number; service: number; other: number; warranty: number };
const blank = (): Week => ({ paid: 0, install: 0, service: 0, other: 0, warranty: 0 });
const r1 = (n: number) => Math.round(n * 100) / 100;

export function buildRateInputs(roster: StaffMember[], paidDays: PaidDay[], stretches: JobStretch[]): RateInputs {
  const weeks = new Map<string, Map<string, Week>>();
  const at = (id: string, wk: string) => {
    let byWeek = weeks.get(id);
    if (!byWeek) weeks.set(id, (byWeek = new Map()));
    let w = byWeek.get(wk);
    if (!w) byWeek.set(wk, (w = blank()));
    return w;
  };
  for (const d of paidDays) if (d.hours > 0) at(d.staffId, weekEnding(d.date)).paid += d.hours;
  for (const s of stretches) {
    if (s.role === "not_job") continue;
    const h = stretchHours(s.start, s.end);
    if (h <= 0) continue;
    at(s.staffId, weekEnding(s.start))[s.role] += h;
  }

  const jobTime: JobTime = { paid: 0, install: 0, service: 0, warranty: 0 };
  const timesheets: Record<string, TimesheetEntry[]> = {};
  const staff = roster.map((p): StaffMember => {
    const id = String(p.id);
    const byWeek = weeks.get(id);
    if (!byWeek) return p;
    let inst = 0, svc = 0;
    for (const w of byWeek.values()) { inst += w.install; svc += w.service; }
    /* job time on a job with no install or service category goes the way
       the person's own job time goes, else their card's, else half each */
    const cardIS = (p.install_pct || 0) + (p.service_pct || 0);
    const lean = inst + svc > 0 ? inst / (inst + svc) : cardIS > 0 ? (p.install_pct || 0) / cardIS : 0.5;

    const entries: TimesheetEntry[] = [];
    for (const [wk, w] of [...byWeek.entries()].sort(([a], [b]) => a.localeCompare(b))) {
      if (w.paid <= 0) continue; // no hours paid that week: nothing to measure against
      let i = w.install + w.other * lean;
      let s = w.service + w.other * (1 - lean);
      const onJobs = i + s;
      if (onJobs > w.paid) { const k = w.paid / onJobs; i *= k; s *= k; }
      entries.push(
        { week_ending_date: wk, standard_hours: r1(i), job_type: "Install" },
        { week_ending_date: wk, standard_hours: r1(s), job_type: "Service" },
        { week_ending_date: wk, standard_hours: r1(Math.max(0, w.paid - i - s)), job_type: "Non-Billable" },
      );
      jobTime.paid += w.paid; jobTime.install += i; jobTime.service += s;
      jobTime.warranty += Math.min(w.warranty, w.paid);
    }
    if (entries.length) timesheets[id] = entries;

    /* THE SPLIT, from where they worked. An office share on the card stays
       (no job says it); the rest divides as their job time does. No job
       time, and the card's split stands. */
    if (inst + svc <= 0) return p;
    const cardTotal = cardIS + (p.admin_pct || 0);
    const office = Math.round(cardTotal === 100 ? p.admin_pct || 0 : 0);
    const install_pct = Math.round(((100 - office) * inst) / (inst + svc));
    const next = { ...p, install_pct, service_pct: 100 - office - install_pct, admin_pct: office, split_from: "servicem8" as const };
    return { ...next, payroll_complete: next.hourly_wage > 0 && !!next.employment_type };
  });
  return {
    staff,
    timesheets,
    jobTime: { paid: r1(jobTime.paid), install: r1(jobTime.install), service: r1(jobTime.service), warranty: r1(jobTime.warranty) },
  };
}

/** A van in Fleet, as the calculator splits the fleet's cost: by who drives it. */
export function fleetVehicle(r: { id: string; name: string | null; plate: string | null; make: string | null; model: string | null; assigned_to: string | null }): VehicleRecord {
  const name = (r.name ?? "").trim() || [r.make, r.model].filter(Boolean).join(" ") || "Van";
  return { vehicle_id: String(r.id), vehicle_name: name, rego_number: r.plate ?? undefined, assigned_driver_id: r.assigned_to ?? null };
}
