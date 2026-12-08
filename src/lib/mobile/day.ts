import "server-only";

import { supabaseAdmin } from "@/lib/supabase-server";
import { mainJobsOnly } from "@/lib/mobile/main-jobs";
import type { Sm8Press } from "@/lib/integrations/sm8-press";
import { readSm8WriteState } from "@/lib/integrations/sm8-writes";
import { bookingZone } from "@/lib/integrations/sm8-booking-zone";
import { wallInstant } from "@/lib/integrations/sm8-booking-plan";
import { getPaySettings, shiftDefaultsFor } from "@/lib/timepay/query";
import { loadTimesheetFor } from "@/lib/timepay/page-data";
import { addDays, periodConfig, periodStartFor } from "@/lib/timepay/period";
import { approvedInSpan, holidaysInSpan, stateFor } from "@/lib/timepay/leave-query";
import { classifyEmployment, presumesDays } from "@/lib/staff/employment";
import { staffIdFor } from "@/lib/workboard/projects-query";
import { streetLine } from "@/lib/studio/job-link";
import { derivedDayHours, dowOf, expectedDay, expectsWork, normalHours, paidTimeOf, parseClock, type PaidTime, type WeekCtx } from "@/components/timepay/logic";
import { saveDay } from "@/app/actions/timepay";
import { endCheckIn, jobOf, openCheckIn, startCheckIn, type CheckIn } from "@/lib/workboard/check-in-rules";
import { AHEAD_MS, jobsOf, sendTime, sendTimeAgain, staffUuidOf, wallMinute, type ClockJob } from "./clock";
import { actAsPhoneUser, type MobileCtx } from "./auth";
import { readCheckInFixes, withFix } from "@/lib/workboard/check-in-fixes";
import { joinDay, type Away } from "./day-join";
import { forgetPosition } from "./where";
import { blockOf, BLOCK_WORDS, gapsOf, offThePay, type DayBlock, type DayGap } from "./day-blocks";
import { HOLD_MS, isLeftOn, lastSeen, mayRestart, settlesNow, shiftEnd, SHIFT_AFTER_MS, SHIFT_BEFORE_MS, sm8Wall, stopHoursOf, stopsAt, type Seen } from "./day-stop";
import { dayAsked, onDayServes } from "./day-asked";

export { AWAY_KEPT_MS, joinDay, type Away } from "./day-join";

/* YOUR DAY ON THE PHONE (Isaac, 28 October 2026): "GPS tracking only starts
   when you clock on for the day, or when you get to the first job… Clocking
   out will turn off the GPS… rounded to every 15 minutes… if it's open and
   I'm nearby, it could pop up saying add time to this job". Built as mocked
   (https://claude.ai/artifact/3X2UhCCjikQDDRDPghDcYg).

   THE DAY is staff_days: Clock on to Clock off, and the stops at the office.
   THE JOBS in it are job_check_ins, on the rules every screen shares
   (check-in-rules): arriving somewhere ends the last stint. The phone tells
   this file when you arrive and leave; it never sends where you are.

   NOTHING GOES TO SERVICEM8 UNTIL CLOCK OFF, and then once a job: each
   stint's time, to the quarter hour, unless ServiceM8 already has the
   person on that job from its own check-in, which wins.

   YOUR NORMAL DAY IS PROTECTED (Isaac: "I don't want the guys getting marked
   down hours when they just didn't clock on till later"). Clock off writes
   the timesheet only when the day it confirms is longer than the person's
   normal day, or isn't a rostered day, or they're casual; otherwise the
   normal day stands, as if they hadn't clocked at all. The clock only ever
   adds hours, and only the ones the person confirmed. */

export type DayStop = { from: string; until: string | null };

export type DayJob = ClockJob & {
  from: string;
  until: string | null;
  /** the phone's stint, or ServiceM8's own check-in */
  how: "phone" | "servicem8";
  /** the phone's stint it is, to send once */
  stintId?: string;
  /** why you were there (site_meeting, helping, warranty), or plain labour */
  reason?: string | null;
  /** later stints of the same job joined onto this one (joinDay) */
  joined?: string[];
  /** a long time away before coming back to this job, left off it unless kept
      (joinDay): keeping it stretches the stint before it, `stintId` from
      `stintFrom`, to `until` */
  away?: Away | null;
};

/** A stint of the phone's, with why you were there. */
type Stint = CheckIn & { reason?: string | null };

/** The reasons the phone's buttons give, as kept. */
export const REASONS = ["site_meeting", "helping", "warranty"] as const;

export type DaySummary = {
  from: string;
  until: string;
  minutes: number;
  jobs: (ClockJob & { from: string; until: string; minutes: number; how: DayJob["how"]; stintId?: string; reason?: string | null; joined?: string[]; away?: Away | null })[];
  office: { minutes: number; spans: { from: string; until: string }[]; /** of it, before paid time began */ unpaid: number };
  travel: number;
  /** when pay began, and how much of the day is paid (paidFromOf) */
  paid: { from: string; minutes: number };
};

export type DayPlace = ClockJob & { address: string; lat: number | null; lng: number | null };

export type DayState = {
  day: {
    id: string;
    workDate: string;
    onAt: string;
    offAt: string | null;
    /** the shift's end, for the reminders (day-stop): its bookings', or eight hours on, moved on by Still here */
    end?: string;
    /** when the clock stops itself, if nobody answers */
    stopsAt?: string;
    /** three hours past the end and still on: its time stands at `seen` */
    leftOn?: boolean;
    /** the last thing the phone saw: getting home, the last job or office left, or the end */
    seen?: Seen;
    /** the times to finish at a day left on: when you got home, and your last check-out */
    home?: string | null;
    checkout?: string | null;
    /** today's day clocked off by a press under two hours ago: Clocked off by mistake? carries it on, and the job
        it carries on at, from when */
    carryOn?: { job: string | null; since: string | null };
  } | null;
  /** a day the clock stopped by itself that you haven't looked at yet (Today says so, with Change) */
  stopped?: StoppedDay | null;
  /** where you are now: a job's stint, or the office */
  at: { kind: "job"; job: ClockJob; since: string; stintId: string; reason: string | null } | { kind: "office"; since: string } | null;
  jobs: DayJob[];
  summary: DaySummary | null;
  /** your normal day ("7:00 AM", "3:00 PM"): the morning ask starts an hour before it */
  normal: { start: string; end: string } | null;
  /** getting to the office clocks you on (the workspace's paid time rules) */
  officeClocksOn: boolean;
  /** the day's stops at the office, to the minute, as the phone saw them (bug 89) */
  office?: DayStop[];
  /** time in the day said to be admin, travel, lunch and the rest (Add missing time, ./day-blocks) */
  blocks?: DayBlock[];
  /** stretches over half an hour with nothing logged, to the finish or now */
  gaps?: DayGap[];
};

export const DAY_WORDS = {
  on: "Your day is on.",
  already: "Your day is already on.",
  undone: "Your day is off again.",
  tooLateToUndo: "Your day has been on too long to undo. Clock off and change its times.",
  notOn: "Your day isn't on. Clock on first.",
  noJob: "That job isn't in HeyTiff.",
  future: "That time hasn't come yet.",
  afterOff: "That's after you clocked off.",
  noTime: "Pick the time.",
  beforeOn: "That's before you clocked on.",
  backwards: "It has to finish after it starts.",
  noStint: "That time isn't in your day.",
  restarted: "Your clock is back on.",
  tooLateToRestart: "It stopped too long ago to restart. Change its time instead.",
  carriedOn: "Your day is back on.",
  tooLateToCarryOn: "You clocked off too long ago to carry on. Change its times instead.",
  noneToCarryOn: "There's no day clocked off today to carry on.",
  finished: "Finished at {at}.",
  changed: "Changed.",
  removed: "Taken off your day.",
  overlaps: "That's over another job's time in your day.",
  off: "Clocked off at {at}.",
} as const;

const fill = (s: string, v: Record<string, string>) => s.replace(/\{(\w+)\}/g, (_, k: string) => v[k] ?? "");

const QUARTER = 15 * 60_000;
/** An instant to the nearest quarter hour: 7:27 is 7:30, 10:51 is 10:45. */
export const toQuarter = (iso: string): string => new Date(Math.round(Date.parse(iso) / QUARTER) * QUARTER).toISOString();
const mins = (a: string, b: string) => Math.max(0, Math.round((Date.parse(b) - Date.parse(a)) / 60_000));

/* WHEN PAY BEGINS (the workspace's paid time rules, lib components/timepay
   logic). A day that began at the office, where time there before the normal
   start isn't paid, is paid from the normal start, or from leaving the office
   for a job before it when the drive out is paid from leaving (else from
   getting to the first job). Any other day is paid from Clock on: a booking
   at 5:00 am is paid from 5:00. Quarter hours, as the day's own. */
export function paidFromOf(p: {
  from: string;
  office: readonly DayStop[];
  jobs: readonly { from: string }[];
  normalStart: string | null;
  rules: PaidTime;
}): string {
  if (!p.normalStart || p.rules.officeBeforeStartPaid) return p.from;
  const first = p.office[0];
  if (!first || toQuarter(first.from) > p.from) return p.from;
  const normal = toQuarter(p.normalStart);
  const firstJob = p.jobs.map((j) => toQuarter(j.from)).sort()[0] ?? null;
  const cutoff = p.rules.driveFromLeaving ? (first.until ? toQuarter(first.until) : null) : firstJob;
  const paid = cutoff && cutoff < normal ? cutoff : normal;
  return paid < p.from ? p.from : paid;
}

/** The instant a wall clock time ("7:00 AM") falls at on a day, in the zone. */
export function normalStartOn(workDate: string, start: string | null | undefined, zone: string): string | null {
  const m = start ? parseClock(start) : null;
  if (m === null || m === undefined) return null;
  const t = wallInstant(`${workDate} ${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}:00`, zone, "earliest");
  return t === null ? null : new Date(t).toISOString();
}

/* WHERE THE DAY WENT, to the quarter hour: each job, the office, and the
   rest as travel, adding up to the day. A stop that rounds to nothing is
   left out. One function, so the Clock off sheet, the timesheet and
   ServiceM8 all read the same day. `pay` is when the workspace's paid time
   rules start the pay (paidFromOf); without it the whole day is paid. */
export function summarise(
  day: { onAt: string; until: string },
  jobs: DayJob[],
  office: DayStop[],
  pay?: { normalStart: string | null; rules: PaidTime }
): DaySummary {
  const from = toQuarter(day.onAt);
  const until = toQuarter(day.until) < from ? from : toQuarter(day.until);
  const clamp = (iso: string) => (iso < from ? from : iso > until ? until : iso);
  const span = (a: string, b: string | null) => {
    const f = clamp(toQuarter(a));
    const u = clamp(toQuarter(b ?? day.until));
    return { from: f, until: u, minutes: mins(f, u) };
  };
  const jobRows = jobs.map((j) => ({ ...j, ...span(j.from, j.until) })).filter((j) => j.minutes > 0);
  const spans = office.map((o) => span(o.from, o.until)).filter((o) => o.minutes > 0);
  const total = mins(from, until);
  const onJobs = jobRows.reduce((n, j) => n + j.minutes, 0);
  const atOffice = spans.reduce((n, o) => n + o.minutes, 0);
  const paidFrom = pay ? paidFromOf({ from, office, jobs, normalStart: pay.normalStart, rules: pay.rules }) : from;
  /* the office's time before pay began; the drive and the jobs are always after it */
  const unpaid = spans.reduce((n, o) => n + mins(o.from, o.until < paidFrom ? o.until : paidFrom), 0);
  return {
    from,
    until,
    minutes: total,
    jobs: jobRows,
    office: { minutes: atOffice, spans: spans.map(({ from: f, until: u }) => ({ from: f, until: u })), unpaid },
    travel: Math.max(0, total - onJobs - atOffice),
    paid: { from: paidFrom, minutes: paidFrom > until ? 0 : mins(paidFrom, until) },
  };
}

type DayRow = {
  id: string;
  work_date: string;
  on_at: string;
  off_at: string | null;
  office: DayStop[] | null;
  home_at?: string | null;
  held_until?: string | null;
  ended_by?: string | null;
  stopped_at?: string | null;
  settled_at?: string | null;
  seen_at?: string | null;
  off_pressed_at?: string | null;
  carried_at?: string | null;
};
const DAY_COLUMNS = "id, work_date, on_at, off_at, office, home_at, held_until, ended_by, stopped_at, settled_at, seen_at, off_pressed_at, carried_at";

/** A day the clock stopped by itself, as Today shows it until it's looked at. */
export type StoppedDay = {
  id: string;
  workDate: string;
  onAt: string;
  offAt: string;
  /** what it stopped at: when you got home, your last check-out, or the shift's end */
  what: Seen["what"];
  home: string | null;
  checkout: string | null;
  /** Restart is still open (two hours, before it's sent on) */
  restartable: boolean;
};

async function zoneOf(orgId: string): Promise<string> {
  return (await bookingZone(orgId)).zone ?? "Australia/Sydney";
}

/** The day that's on, or else today's that ended. A day on past its stop stops first (day-stop). */
/* `realToday`: the date it is now, where `today` may be a day already over, asked for by its wrap-up; the day on is
   that day's only when it is that day (lib/mobile/day-asked) */
async function dayRow(ctx: MobileCtx, today: string, now: number = Date.now(), realToday?: string): Promise<DayRow | null> {
  const open = await openDay(ctx, now);
  if (open && (realToday === undefined || onDayServes(open.work_date, today, realToday))) return open;
  const { data } = await supabaseAdmin
    .from("staff_days")
    .select(DAY_COLUMNS)
    .eq("org_id", ctx.orgId)
    .eq("user_id", ctx.userId)
    .eq("work_date", today)
    .order("on_at", { ascending: false })
    .limit(1);
  return ((data ?? []) as DayRow[])[0] ?? null;
}

/** The person's stints in the day. */
async function stintsIn(ctx: MobileCtx, from: string, until: string | null): Promise<Stint[]> {
  let q = supabaseAdmin
    .from("job_check_ins")
    .select("id, sm8_job_uuid, checked_in_at, checked_out_at, reason")
    .eq("org_id", ctx.orgId)
    .eq("user_id", ctx.userId)
    .gte("checked_in_at", from)
    .order("checked_in_at", { ascending: true });
  if (until) q = q.lte("checked_in_at", until);
  const { data } = await q;
  return ((data ?? []) as { id: string; sm8_job_uuid: string; checked_in_at: string; checked_out_at: string | null; reason: string | null }[]).map((r) => ({
    id: r.id,
    jobUuid: r.sm8_job_uuid,
    inAt: r.checked_in_at,
    outAt: r.checked_out_at,
    reason: r.reason,
  }));
}

/** ServiceM8's own check-ins for the person in the day (recorded time), as instants. */
async function sm8CheckIns(ctx: MobileCtx, staffUuid: string | null, zone: string, from: string, until: string): Promise<{ jobUuid: string; from: string; until: string }[]> {
  if (!staffUuid) return [];
  const a = wallMinute(new Date(Date.parse(from) - 12 * 3_600_000).toISOString(), zone);
  const b = wallMinute(until, zone);
  if (!a || !b) return [];
  const spell = [...new Set([staffUuid, staffUuid.toLowerCase(), staffUuid.toUpperCase()])];
  const { data } = await supabaseAdmin
    .from("sm8_job_activities")
    .select("uuid, job_uuid, start_date, end_date")
    .eq("org_id", ctx.orgId)
    .eq("active", 1)
    .eq("activity_was_scheduled", 0)
    .in("staff_uuid", spell)
    .gte("start_date", a)
    .lte("start_date", b);
  type Act = { uuid: string; job_uuid: string; start_date: string | null; end_date: string | null };
  const all = (data ?? []) as Act[];
  /* the phone's own time, sent at Clock off and read back, is the phone's
     stint still: it stays yours to change, and a copy whose take-out is on
     its way after a change isn't counted twice */
  const ours = await ownTimeIn(ctx.orgId, all.map((r) => r.uuid));
  const acts = all.filter((r) => !ours.has(r.uuid.toLowerCase()));
  /* a check-in left on and fixed counts to its fixed end (check_in_fixes), as the job card and the schedule count it */
  const fixes = await readCheckInFixes(ctx.orgId, acts.map((r) => r.uuid)).catch(() => new Map<string, string>());
  const out: { jobUuid: string; from: string; until: string }[] = [];
  for (const r of acts.map((x) => withFix(x, fixes))) {
    const s = wallInstant(r.start_date, zone, "earliest");
    const e = wallInstant(r.end_date, zone, "latest");
    /* an SM8 check-in left open has no end yet: it isn't a stretch of time */
    if (s === null || e === null || e <= s) continue;
    const fromIso = new Date(s).toISOString();
    const untilIso = new Date(e).toISOString();
    if (untilIso <= from || fromIso >= until) continue;
    out.push({ jobUuid: r.job_uuid, from: fromIso, until: untilIso });
  }
  return out;
}

/** Of these ServiceM8 activities, the ones the phone's time on a job made (a `time:` row's uuid). */
async function ownTimeIn(orgId: string, uuids: string[]): Promise<Set<string>> {
  const out = new Set<string>();
  if (uuids.length === 0) return out;
  const spell = [...new Set(uuids.flatMap((u) => [u, u.toLowerCase(), u.toUpperCase()]))];
  const { data } = await supabaseAdmin
    .from("sm8_writes")
    .select("remote_uuid, replaced_uuids")
    .eq("org_id", orgId)
    .eq("kind", "booking")
    .eq("op", "create")
    .like("subject", "time:%")
    .in("remote_uuid", spell);
  for (const r of (data ?? []) as { remote_uuid: string | null; replaced_uuids: string[] | null }[]) {
    for (const u of [r.remote_uuid, ...(r.replaced_uuids ?? [])]) if (u) out.add(u.toLowerCase());
  }
  return out;
}

const overlaps = (a: { from: string; until: string | null }, b: { from: string; until: string | null }, now: string) =>
  a.from < (b.until ?? now) && b.from < (a.until ?? now);

/* THE DAY'S JOBS, one list: ServiceM8's own check-ins win where they cover
   the same job at the same time as the phone's stint; the phone's stints
   fill everything else, and are the ones that still need sending. */
export function mergeJobs(
  stints: Stint[],
  theirs: { jobUuid: string; from: string; until: string }[],
  name: (jobUuid: string) => ClockJob,
  now: string
): { jobs: DayJob[]; toSend: Stint[] } {
  const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
  const mine = stints.filter((s) => !theirs.some((t) => same(t.jobUuid, s.jobUuid) && overlaps({ from: s.inAt, until: s.outAt }, t, now)));
  const jobs: DayJob[] = [
    ...theirs.map((t) => ({ ...name(t.jobUuid), from: t.from, until: t.until, how: "servicem8" as const })),
    ...mine.map((s) => ({ ...name(s.jobUuid), from: s.inAt, until: s.outAt, how: "phone" as const, stintId: s.id, reason: s.reason ?? null })),
  ].sort((a, b) => (a.from < b.from ? -1 : 1));
  return { jobs, toSend: mine };
}

/* WHETHER A CLOCKED DAY GOES ON THE TIMESHEET. The normal day is a floor: a
   rostered day that comes to no more than the person's normal day leaves the
   normal day standing; a longer one, a day they aren't rostered on, or any
   casual's day is written; a day they entered by hand is never touched. */
export function sheetCall(p: { entered: boolean; rostered: boolean; casual: boolean; hours: number; normalDay: number }): "write" | "normal" | "kept" {
  if (p.entered) return "kept";
  if (p.rostered && !p.casual && p.hours <= p.normalDay) return "normal";
  return "write";
}

/** The day's jobs, read: the phone's stints and ServiceM8's own check-ins, merged. */
async function jobsIn(ctx: MobileCtx, day: DayRow, now: string): Promise<{ jobs: DayJob[]; toSend: Stint[] }> {
  const until = day.off_at ?? now;
  const zone = await zoneOf(ctx.orgId);
  const state = await readSm8WriteState(ctx.orgId).catch(() => null);
  const staffUuid = state ? await staffUuidOf(ctx, state.tenantId).catch(() => null) : null;
  const [stints, theirs] = await Promise.all([stintsIn(ctx, day.on_at, day.off_at), sm8CheckIns(ctx, staffUuid, zone, day.on_at, until)]);
  const names = await jobsOf(ctx.orgId, [...stints.map((s) => s.jobUuid), ...theirs.map((t) => t.jobUuid)]);
  const name = (u: string): ClockJob => names.get(u.toLowerCase()) ?? { jobUuid: u, number: null, where: "" };
  const merged = mergeJobs(stints, theirs, name, now);
  return { jobs: joinDay(merged.jobs, day.office ?? []), toSend: merged.toSend };
}

/** The person's own normal day, or the workspace's. */
async function normalOf(ctx: MobileCtx): Promise<{ start: string; end: string } | null> {
  const staffId = await staffIdFor(ctx.orgId, ctx.userId).catch(() => null);
  if (!staffId) return null;
  const [{ settings }, own] = await Promise.all([getPaySettings(ctx.orgId), shiftDefaultsFor(ctx.orgId, [staffId]).catch(() => null)]);
  const h = normalHours(settings, own?.hours.get(staffId) ?? null);
  return { start: h.start, end: h.end };
}

/** The workspace's paid time rules, and when pay would start on the day by them. */
async function payOf(ctx: MobileCtx, normal: { start: string } | null, workDate: string, zone: string): Promise<{ normalStart: string | null; rules: PaidTime }> {
  const { settings } = await getPaySettings(ctx.orgId);
  return { normalStart: normal ? normalStartOn(workDate, normal.start, zone) : null, rules: paidTimeOf(settings.paidTime) };
}

/** Monday 0 … Sunday 6, the roster's own convention, of an ISO date. */
const weekdayOf = (iso: string) => (new Date(`${iso}T00:00:00Z`).getUTCDay() + 6) % 7;

/* THE DAYS YOU'RE ROSTERED ON, from today for `count` days: the phone puts
   its "Clock on for the day?" reminder on these mornings and no others
   (Isaac, 28 October 2026: "do the 7:15 reminder"). Your work days, less
   the public holidays where you are and your approved leave. A casual has
   no roster, so none. */
export async function rosteredDays(ctx: MobileCtx, from: string, count = 8): Promise<string[]> {
  const staffId = await staffIdFor(ctx.orgId, ctx.userId).catch(() => null);
  if (!staffId) return [];
  const until = addDays(from, count - 1);
  const [{ settings }, own, profile, state] = await Promise.all([
    getPaySettings(ctx.orgId),
    shiftDefaultsFor(ctx.orgId, [staffId]).catch(() => null),
    supabaseAdmin.from("staff_profiles").select("employment_type").eq("org_id", ctx.orgId).eq("id", staffId).maybeSingle(),
    stateFor(ctx.orgId, staffId).catch(() => null),
  ]);
  const employment = (profile.data as { employment_type: string | null } | null)?.employment_type ?? null;
  if (!presumesDays(classifyEmployment(employment))) return [];
  const workDays = own?.workDays.get(staffId) ?? settings.workDays;
  const [holidays, leave] = await Promise.all([holidaysInSpan(ctx.orgId, state, from, until).catch(() => []), approvedInSpan(ctx.orgId, from, until).catch(() => [])]);
  const off = new Set(holidays.map((h) => h.date));
  for (const l of leave.filter((x) => x.staffId === staffId)) for (let d = l.startDate; d <= l.endDate; d = addDays(d, 1)) off.add(d);
  const out: string[] = [];
  for (let d = from; d <= until; d = addDays(d, 1)) if (workDays.includes(weekdayOf(d)) && !off.has(d)) out.push(d);
  return out;
}

/** Where the day stands: on since when, where you are now, and where it's
    gone, to now or to the finish the person is thinking of (`until`). */
export async function readDay(ctx: MobileCtx, now: number = Date.now(), until?: string | null, on?: string | null): Promise<DayState> {
  const zone = await zoneOf(ctx.orgId);
  const nowIso = new Date(now).toISOString();
  const thinking = until && !Number.isNaN(Date.parse(until)) && Date.parse(until) <= now ? new Date(Date.parse(until)).toISOString() : null;
  const realToday = wallMinute(nowIso, zone)?.slice(0, 10) ?? nowIso.slice(0, 10);
  const today = dayAsked(on, realToday);
  const [row, normal, { settings }] = await Promise.all([dayRow(ctx, today, now, realToday), normalOf(ctx), getPaySettings(ctx.orgId)]);
  const officeClocksOn = paidTimeOf(settings.paidTime).officeClocksOn;
  const stopped = await stoppedDay(ctx, now).catch(() => null);
  if (!row) return { day: null, stopped, at: null, jobs: [], summary: null, normal, officeClocksOn };
  const { jobs } = await jobsIn(ctx, row, nowIso);
  const office = row.office ?? [];
  let at: DayState["at"] = null;
  if (!row.off_at) {
    const open = await openCheckIn(ctx.orgId, ctx.userId);
    const stop = office[office.length - 1];
    if (open && open.inAt >= row.on_at) {
      /* since you first got there, when the day's pieces joined onto it */
      const piece = jobs.find((j) => j.stintId === open.id || (j.joined ?? []).includes(open.id));
      const reason = piece?.reason ?? null;
      at = { kind: "job", job: (await jobsOf(ctx.orgId, [open.jobUuid])).get(open.jobUuid.toLowerCase()) ?? { jobUuid: open.jobUuid, number: null, where: "" }, since: piece?.from ?? open.inAt, stintId: open.id, reason };
    }
    else if (stop && !stop.until) at = { kind: "office", since: stop.from };
  }
  /* on: the shift's end and stop, and a day left on stands at the last thing seen, never running on to 30 h */
  const shift = row.off_at ? null : await shiftOf(ctx, row, now);
  const standing = shift?.leftOn ? shift.seen.at : nowIso;
  /* YOUR REAL DAY (bug 89): the office to the minute, the time you've said, and what's left with nothing on it */
  const blocks = await blocksIn(ctx, row).catch(() => [] as DayBlock[]);
  const end = row.off_at ?? standing;
  const gaps = gapsOf({ from: row.on_at, until: end, spans: [...jobs, ...office, ...blocks] });
  const carry = row.work_date === realToday && mayCarryOn(row, now) ? await carryOnOf(ctx, row, jobs) : null;
  return {
    day: {
      id: row.id,
      workDate: row.work_date,
      onAt: row.on_at,
      offAt: row.off_at,
      ...(carry ? { carryOn: carry } : {}),
      ...(shift ? { end: shift.end, stopsAt: shift.stopsAt, leftOn: shift.leftOn, seen: shift.seen, home: shift.home, checkout: shift.checkout } : {}),
    },
    stopped,
    at,
    jobs,
    summary: summarise({ onAt: row.on_at, until: row.off_at ?? (thinking && thinking >= row.on_at ? thinking : standing) }, jobs, office, await payOf(ctx, normal, row.work_date, zone)),
    normal,
    officeClocksOn,
    office,
    blocks,
    gaps,
  };
}


/** The time a press is for: the phone's, not before `floor`, never after now; a phone a little ahead is now (AHEAD_MS). */
export function timeOf(at: unknown, now: number, floor?: string): string | { error: string } {
  if (at === undefined || at === null) return new Date(now).toISOString();
  const t = typeof at === "string" ? Date.parse(at) : NaN;
  if (Number.isNaN(t)) return { error: DAY_WORDS.noTime };
  if (t > now + AHEAD_MS) return { error: DAY_WORDS.future };
  const iso = new Date(Math.min(t, now)).toISOString();
  if (floor && iso < floor) return { error: DAY_WORDS.beforeOn };
  return iso;
}

export type DayAnswer = { ok: true; state: DayState; said: string } | { ok: false; error: string; status: number };

/** The day that's on. One on past its stop stops here, at the last thing seen, and isn't on any more. */
async function openDay(ctx: MobileCtx, now: number = Date.now()): Promise<DayRow | null> {
  const { data } = await supabaseAdmin.from("staff_days").select(DAY_COLUMNS).eq("org_id", ctx.orgId).eq("user_id", ctx.userId).is("off_at", null).maybeSingle();
  const row = (data as DayRow | null) ?? null;
  if (!row) return null;
  /* no team stops sooner than ten hours: a younger day needs no reading of its shift */
  if (now - Date.parse(row.on_at) < 10 * 3_600_000) return row;
  const shift = await shiftOf(ctx, row, now);
  if (now < Date.parse(shift.stopsAt)) return row;
  await stopDay(ctx, row, shift.seen.at, now);
  return null;
}

/* ── THE SHIFT, AND THE CLOCK STOPPING ITSELF (lib/mobile/day-stop) ── */

/** The ends of the person's bookings that started in the shift, wherever their date falls (a night shift's too). */
async function bookingEndsIn(ctx: MobileCtx, onAt: string, zone: string): Promise<string[]> {
  const state = await readSm8WriteState(ctx.orgId).catch(() => null);
  const staffUuid = state ? await staffUuidOf(ctx, state.tenantId).catch(() => null) : null;
  if (!staffUuid) return [];
  const on = Date.parse(onAt);
  const from = wallMinute(new Date(on - SHIFT_BEFORE_MS).toISOString(), zone);
  const until = wallMinute(new Date(on + SHIFT_AFTER_MS).toISOString(), zone);
  if (!from || !until) return [];
  const spell = [...new Set([staffUuid, staffUuid.toLowerCase(), staffUuid.toUpperCase()])];
  const { data } = await supabaseAdmin
    .from("sm8_job_activities")
    .select("end_date")
    .eq("org_id", ctx.orgId)
    .eq("active", 1)
    .eq("activity_was_scheduled", 1)
    .in("staff_uuid", spell)
    .gte("start_date", sm8Wall(from))
    .lte("start_date", sm8Wall(until));
  return ((data ?? []) as { end_date: string | null }[]).flatMap((r) => {
    const e = r.end_date ? wallInstant(r.end_date, zone, "latest") : null;
    return e === null ? [] : [new Date(e).toISOString()];
  });
}

type Shift = { end: string; stopsAt: string; leftOn: boolean; seen: Seen; home: string | null; checkout: string | null };

/** Where an open day stands against its end and its stop. */
async function shiftOf(ctx: MobileCtx, row: DayRow, now: number): Promise<Shift> {
  const zone = await zoneOf(ctx.orgId);
  const [ends, { settings }, stints] = await Promise.all([bookingEndsIn(ctx, row.on_at, zone).catch(() => []), getPaySettings(ctx.orgId), stintsIn(ctx, row.on_at, null)]);
  const end = shiftEnd({ onAt: row.on_at, bookingEnds: ends, heldUntil: row.held_until ?? null });
  const stop = stopsAt({ onAt: row.on_at, hours: stopHoursOf(paidTimeOf(settings.paidTime).stopAfterHours), heldUntil: row.held_until ?? null });
  const office = row.office ?? [];
  const seen = lastSeen({ onAt: row.on_at, end, stop, now, homeAt: row.home_at ?? null, stints, office });
  const left = [...stints.map((s) => s.outAt), ...office.map((o) => o.until)].filter((x): x is string => !!x && x >= row.on_at).sort();
  const home = row.home_at && row.home_at >= row.on_at ? row.home_at : null;
  return { end, stopsAt: stop, leftOn: isLeftOn(end, now), seen, home, checkout: left[left.length - 1] ?? null };
}

/** THE CLOCK STOPS ITSELF: the day ends at the last thing seen, whatever was open ends there, and it's marked as
    stopped. Nothing is sent yet: Restart is open for two hours, and a stop the server makes has no press to send
    with, so the person's phone sends it on (settleStopped). */
async function stopDay(ctx: MobileCtx, row: DayRow, at: string, now: number): Promise<void> {
  const t = at < row.on_at ? row.on_at : at;
  await endCheckIn(ctx.orgId, ctx.userId, t).catch(async () => {
    const open = await openCheckIn(ctx.orgId, ctx.userId).catch(() => null);
    if (open) await endCheckIn(ctx.orgId, ctx.userId, open.inAt).catch(() => null);
  });
  const office = leaveOffice(row.office ?? [], t);
  await supabaseAdmin
    .from("staff_days")
    .update({ off_at: t, office, ended_by: "stop", stopped_at: new Date(now).toISOString() })
    .eq("org_id", ctx.orgId)
    .eq("id", row.id)
    .is("off_at", null);
  await forgetPosition(ctx.orgId, ctx.userId).catch(() => undefined);
}

/** Every day on past its stop, stopped: the morning's sweep, for a phone that's flat, off or out of signal. */
export async function stopOverdueDays(now: number = Date.now()): Promise<number> {
  const { data } = await supabaseAdmin
    .from("staff_days")
    .select(`org_id, user_id, ${DAY_COLUMNS}`)
    .is("off_at", null)
    .lte("on_at", new Date(now - 10 * 3_600_000).toISOString())
    .limit(500);
  let stopped = 0;
  for (const r of (data ?? []) as (DayRow & { org_id: string; user_id: string })[]) {
    const ctx: MobileCtx = { orgId: r.org_id, userId: r.user_id, role: null, caps: new Set(), orgIds: [r.org_id] };
    try {
      const shift = await shiftOf(ctx, r, now);
      if (now < Date.parse(shift.stopsAt)) continue;
      await stopDay(ctx, r, shift.seen.at, now);
      stopped++;
    } catch (err) {
      console.error(`[day-stop] day ${r.id} for org ${r.org_id} didn't stop: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  return stopped;
}

/** The latest day the clock stopped by itself, a week back at most, that hasn't been looked at. */
async function stoppedDay(ctx: MobileCtx, now: number): Promise<StoppedDay | null> {
  const { data } = await supabaseAdmin
    .from("staff_days")
    .select(DAY_COLUMNS)
    .eq("org_id", ctx.orgId)
    .eq("user_id", ctx.userId)
    .eq("ended_by", "stop")
    .is("seen_at", null)
    .gte("on_at", new Date(now - 7 * 86_400_000).toISOString())
    .order("on_at", { ascending: false })
    .limit(1);
  const row = ((data ?? []) as DayRow[])[0];
  if (!row?.off_at) return null;
  const stints = await stintsIn(ctx, row.on_at, row.off_at);
  const office = row.office ?? [];
  const left = [...stints.map((s) => s.outAt), ...office.map((o) => o.until)].filter((x): x is string => !!x && x >= row.on_at && x <= row.off_at!).sort();
  const checkout = left[left.length - 1] ?? null;
  const home = row.home_at && row.home_at >= row.on_at && row.home_at <= row.off_at ? row.home_at : null;
  return {
    id: row.id,
    workDate: row.work_date,
    onAt: row.on_at,
    offAt: row.off_at,
    what: home === row.off_at ? "home" : checkout === row.off_at ? "checkout" : "end",
    home,
    checkout,
    restartable: mayRestart(row.stopped_at ?? null, row.settled_at ?? null, now),
  };
}

/** A stopped day's time, sent on once: each job to ServiceM8 and the day to the timesheet, as Clock off does. */
async function sendDay(ctx: MobileCtx, press: Sm8Press | null, closed: DayRow, now: number, over = false): Promise<DaySummary> {
  const nowIso = new Date(now).toISOString();
  const zone = await zoneOf(ctx.orgId);
  const { jobs, toSend } = await jobsIn(ctx, closed, nowIso);
  const summary = summarise({ onAt: closed.on_at, until: closed.off_at ?? nowIso }, jobs, closed.office ?? [], await payOf(ctx, await normalOf(ctx), closed.work_date, zone));
  /* each job's time, once, to the quarter hour as the sheet showed it: queued here, sent after the answer (sendTime) */
  for (const s of toSend) {
    const row = summary.jobs.find((j) => j.stintId === s.id);
    if (row) await sendTime(ctx, press, { ...s, inAt: row.from, outAt: row.until });
  }
  await onTheTimesheet(ctx, summary, closed.work_date, zone, over).catch((err) => {
    console.error(`[mobile] day ${closed.id} for org ${ctx.orgId} couldn't reach the timesheet: ${err instanceof Error ? err.message : String(err)}`);
  });
  return summary;
}

/** Stopped days whose Restart has had its two hours, or that have been looked at, sent on, with the phone's press. */
export async function settleStopped(ctx: MobileCtx, press: Sm8Press | null, now: number = Date.now()): Promise<void> {
  if (!press) return;
  const { data } = await supabaseAdmin
    .from("staff_days")
    .select(DAY_COLUMNS)
    .eq("org_id", ctx.orgId)
    .eq("user_id", ctx.userId)
    .eq("ended_by", "stop")
    .is("settled_at", null)
    .not("off_at", "is", null)
    .gte("on_at", new Date(now - 14 * 86_400_000).toISOString())
    .limit(5);
  for (const row of (data ?? []) as DayRow[]) {
    if (!settlesNow({ stoppedAt: row.stopped_at ?? null, settledAt: null, seenAt: row.seen_at ?? null, now })) continue;
    /* claimed first, so two phones' reads never send it twice */
    const { data: claimed } = await supabaseAdmin
      .from("staff_days")
      .update({ settled_at: new Date(now).toISOString() })
      .eq("org_id", ctx.orgId)
      .eq("id", row.id)
      .is("settled_at", null)
      .select("id");
    if (!(claimed ?? []).length) continue;
    await sendDay(ctx, press, row, now);
  }
}

/** The stopped day being looked at: yours, a week back at most. */
async function stoppedRow(ctx: MobileCtx, id: unknown, now: number): Promise<DayRow | null> {
  if (typeof id !== "string" || !/^[0-9a-f-]{36}$/i.test(id)) return null;
  const { data } = await supabaseAdmin
    .from("staff_days")
    .select(DAY_COLUMNS)
    .eq("org_id", ctx.orgId)
    .eq("user_id", ctx.userId)
    .eq("id", id)
    .eq("ended_by", "stop")
    .gte("on_at", new Date(now - 7 * 86_400_000).toISOString())
    .maybeSingle();
  const row = (data as DayRow | null) ?? null;
  return row?.off_at ? row : null;
}

/** RESTART: the day back on as if it never stopped, held two hours. Within two hours of the stop, before it's sent
    on. A day the phone says has stopped that HeyTiff hasn't stopped yet is simply held. */
export async function restartDay(ctx: MobileCtx, id: unknown, now: number = Date.now()): Promise<DayAnswer> {
  const hold = new Date(now + HOLD_MS).toISOString();
  const { data: on } = await supabaseAdmin.from("staff_days").select("id").eq("org_id", ctx.orgId).eq("user_id", ctx.userId).is("off_at", null).maybeSingle();
  if (on) {
    await supabaseAdmin.from("staff_days").update({ held_until: hold }).eq("org_id", ctx.orgId).eq("id", (on as { id: string }).id);
    return { ok: true, state: await readDay(ctx, now), said: DAY_WORDS.restarted };
  }
  const row = await stoppedRow(ctx, id, now);
  if (!row) return { ok: false, error: DAY_WORDS.notOn, status: 409 };
  if (!mayRestart(row.stopped_at ?? null, row.settled_at ?? null, now)) return { ok: false, error: DAY_WORDS.tooLateToRestart, status: 409 };
  const { error } = await supabaseAdmin
    .from("staff_days")
    .update({ off_at: null, ended_by: null, stopped_at: null, seen_at: null, held_until: hold })
    .eq("org_id", ctx.orgId)
    .eq("id", row.id)
    .is("settled_at", null);
  if (error) return { ok: false, error: DAY_WORDS.already, status: 409 };
  return { ok: true, state: await readDay(ctx, now), said: DAY_WORDS.restarted };
}

/** STILL HERE: the day's end moves two hours on, and the stop waits for it. */
export async function holdDay(ctx: MobileCtx, now: number = Date.now()): Promise<DayAnswer> {
  const day = await openDay(ctx, now);
  if (!day) return { ok: false, error: DAY_WORDS.notOn, status: 409 };
  await supabaseAdmin.from("staff_days").update({ held_until: new Date(now + HOLD_MS).toISOString() }).eq("org_id", ctx.orgId).eq("id", day.id);
  return { ok: true, state: await readDay(ctx, now), said: "" };
}

/** HOME: the phone saw you get home, after being away since Clock on. Kept on the day, for the time it stands at. */
export async function homeAt(ctx: MobileCtx, at: unknown, now: number = Date.now()): Promise<DayAnswer> {
  const day = await openDay(ctx, now);
  if (!day) return { ok: false, error: DAY_WORDS.notOn, status: 409 };
  const t = timeOf(at, now, day.on_at);
  if (typeof t !== "string") return { ok: false, error: t.error, status: 400 };
  await supabaseAdmin.from("staff_days").update({ home_at: t }).eq("org_id", ctx.orgId).eq("id", day.id);
  return { ok: true, state: await readDay(ctx, now), said: "" };
}

/** A STOPPED DAY LOOKED AT: kept as it stopped, or finished at another time, then sent on. Before it's been sent,
    the finish just moves; after, each job's time past it comes back off and ServiceM8 is told again, and the
    timesheet is written over, as only HeyTiff's own stop wrote it. */
export async function finishStopped(ctx: MobileCtx, press: Sm8Press | null, id: unknown, at: unknown, now: number = Date.now()): Promise<DayAnswer> {
  const row = await stoppedRow(ctx, id, now);
  if (!row) return { ok: false, error: DAY_WORDS.notOn, status: 409 };
  const t = at === undefined || at === null ? row.off_at! : timeOf(at, now, row.on_at);
  if (typeof t !== "string") return { ok: false, error: t.error, status: 400 };
  const settled = !!row.settled_at;
  const moved = t !== row.off_at;
  if (moved) {
    const stints = await stintsIn(ctx, row.on_at, null);
    for (const s of stints) {
      if (s.inAt >= t) {
        await supabaseAdmin.from("job_check_ins").delete().eq("org_id", ctx.orgId).eq("user_id", ctx.userId).eq("id", s.id);
        if (settled) await sendTimeAgain(ctx, press, { id: s.id, jobUuid: s.jobUuid }, null);
      } else if (s.outAt && s.outAt > t) {
        await supabaseAdmin.from("job_check_ins").update({ checked_out_at: t }).eq("org_id", ctx.orgId).eq("user_id", ctx.userId).eq("id", s.id);
        if (settled) await sendTimeAgain(ctx, press, { id: s.id, jobUuid: s.jobUuid }, { ...s, outAt: toQuarter(t) });
      }
    }
  }
  const office = cutOffice(row.office ?? [], t, "9999-12-31T00:00:00.000Z");
  const seenAt = new Date(now).toISOString();
  await supabaseAdmin
    .from("staff_days")
    .update({ off_at: t, office, seen_at: seenAt, ...(settled ? {} : { settled_at: seenAt }) })
    .eq("org_id", ctx.orgId)
    .eq("id", row.id);
  const closed: DayRow = { ...row, off_at: t, office, seen_at: seenAt };
  const zone = await zoneOf(ctx.orgId);
  if (!settled) await sendDay(ctx, press, closed, now);
  else if (moved) await sendDay(ctx, null, closed, now, true);
  return { ok: true, state: await readDay(ctx, now), said: fill(DAY_WORDS.finished, { at: sheetTime(toQuarter(t), zone)?.toLowerCase() ?? "" }) };
}

/** NOT THIS JOB: never asked about again, on any phone, and off your day if it was on it. */
export async function skipJob(ctx: MobileCtx, jobUuid: unknown, at: unknown, now: number = Date.now()): Promise<DayAnswer> {
  const j = jobOf(jobUuid);
  if (!j) return { ok: false, error: DAY_WORDS.noJob, status: 404 };
  await supabaseAdmin.from("staff_job_skips").upsert({ org_id: ctx.orgId, user_id: ctx.userId, job_uuid: j.toLowerCase() }, { onConflict: "org_id,user_id,job_uuid" });
  const day = await openDay(ctx, now);
  if (day) {
    const t = timeOf(at, now, day.on_at);
    if (typeof t === "string") await endCheckIn(ctx.orgId, ctx.userId, t, j).catch(() => null);
  }
  return { ok: true, state: await readDay(ctx, now), said: "" };
}

/* WHERE THE MORNING WATCH SAW YOU ARRIVE, before you clocked on: the office
   or your first booking, when, and when you left it again if you did. Only
   a time already past and from this morning counts. */
export type Arrived = { place: "office" | string; at: string; left: string | null };
const MORNING_MS = 12 * 3_600_000;

export function arrivedOf(raw: unknown, now: number): Arrived | null {
  const r = (raw && typeof raw === "object" ? raw : null) as { jobUuid?: unknown; at?: unknown; left?: unknown } | null;
  if (!r) return null;
  const at = typeof r.at === "string" ? Date.parse(r.at) : NaN;
  if (!Number.isFinite(at) || at > now || now - at > MORNING_MS) return null;
  const left = typeof r.left === "string" ? Date.parse(r.left) : NaN;
  const place = r.jobUuid === "office" ? "office" : jobOf(r.jobUuid);
  if (!place) return null;
  return { place, at: new Date(at).toISOString(), left: Number.isFinite(left) && left > at && left <= now ? new Date(left).toISOString() : null };
}

/** Clock on for the day: from the office, the first job, or a press. Your
    time where the morning watch saw you arrive starts from that arrival
    (Isaac, 29 October 2026: at 1352 at 7:15, clocked on from up the road at
    7:28, and his time there started at 7:45), and the day no later. */
export async function clockOnDay(ctx: MobileCtx, at: unknown, where: unknown, now: number = Date.now(), arrivedRaw?: unknown, press: Sm8Press | null = null): Promise<DayAnswer> {
  const pressed = timeOf(at, now);
  if (typeof pressed !== "string") return { ok: false, error: pressed.error, status: 400 };
  const still = await openDay(ctx, now);
  if (still) {
    /* a day left on (three hours past its end) never keeps the next one from starting: it stops where it was last
       seen, and Today asks about it (day-stop) */
    const shift = await shiftOf(ctx, still, now);
    if (!shift.leftOn) return { ok: false, error: DAY_WORDS.already, status: 409 };
    await stopDay(ctx, still, shift.seen.at, now);
  } else {
    /* CLOCK OFF, THEN STRAIGHT BACK ON (Isaac, 30 November 2026: "a safe guard if someone pressed clock off then back
       on again quickly"): within a quarter of an hour of the press, today's day carries on, never a second day beside
       it. Longer is a break, a split shift's two days, and is never paid as worked */
    const ended = await endedToday(ctx, now);
    if (ended && mayCarryOn(ended, now, QUICK_BACK_ON_MS)) return carryOnDay(ctx, press, now);
  }
  const zone = await zoneOf(ctx.orgId);
  const arrived = arrivedOf(arrivedRaw, now);
  const job = arrived && arrived.place !== "office" ? (await jobsOf(ctx.orgId, [arrived.place])).get(arrived.place.toLowerCase()) : undefined;
  const dayOf = (iso: string) => wallMinute(iso, zone)?.slice(0, 10) ?? iso.slice(0, 10);
  const plan = clockOnPlan(pressed, where, arrived && (arrived.place === "office" || job) && dayOf(arrived.at) === dayOf(pressed) ? { ...arrived, place: job?.jobUuid ?? "office" } : null);
  const { error } = await supabaseAdmin
    .from("staff_days")
    .insert({ org_id: ctx.orgId, user_id: ctx.userId, work_date: dayOf(plan.onAt), on_at: plan.onAt, office: plan.office });
  if (error) return { ok: false, error: DAY_WORDS.already, status: 409 };
  if (plan.stint) {
    await startCheckIn(ctx.orgId, ctx.userId, plan.stint.jobUuid, plan.stint.from);
    if (plan.stint.until) await endCheckIn(ctx.orgId, ctx.userId, plan.stint.until, plan.stint.jobUuid).catch(() => null);
  }
  return { ok: true, state: await readDay(ctx, now), said: DAY_WORDS.on };
}

/** What Clock on writes: the day's start, its office stop, and the stint the
    morning's arrival starts. The day starts no later than the arrival. Pure. */
export function clockOnPlan(
  pressed: string,
  where: unknown,
  arrived: Arrived | null,
): { onAt: string; office: DayStop[]; stint: { jobUuid: string; from: string; until: string | null } | null } {
  const onAt = arrived && arrived.at < pressed ? arrived.at : pressed;
  if (arrived?.place === "office") return { onAt, office: [{ from: arrived.at, until: arrived.left }], stint: null };
  /* pressed at the office after a job earlier in the morning: the office from the press, the job
     ending there at the latest, never the office over the job (the review of 29 October 2026) */
  const atOffice = where === "office";
  /* left in the same minute it arrived is a geofence blip, never a visit: the stint stays open (bug 92, Isaac,
     25 November 2026: "My day is not accurate", a Clock on at 3576 kept 8:34 to 8:34) */
  const left = arrived?.left && Date.parse(arrived.left) - Date.parse(arrived.at) >= 60_000 ? arrived.left : null;
  return {
    onAt,
    office: atOffice ? [{ from: pressed, until: null }] : [],
    stint: arrived ? { jobUuid: arrived.place, from: arrived.at, until: left ?? (atOffice ? pressed : null) } : null,
  };
}

/* TAKING BACK A CLOCK ON (Isaac, 3 November 2026: the phone clocks you on at
   your booking, "have an undo or whatever"). The day and its stints go, and
   only the phone's: nothing reaches ServiceM8 or the timesheet until Clock
   off, so nothing has gone anywhere. Not after a couple of hours, or a slip
   late in the day would take a day's work with it. */
const UNDO_MS = 2 * 3_600_000;

/** Whether a day that went on at `onAt` can still be taken back. Pure. */
export function mayUndo(onAt: string, now: number): boolean {
  return now - Date.parse(onAt) <= UNDO_MS;
}

export async function undoClockOn(ctx: MobileCtx, now: number = Date.now()): Promise<DayAnswer> {
  const day = await openDay(ctx, now);
  if (!day) return { ok: false, error: DAY_WORDS.notOn, status: 409 };
  if (!mayUndo(day.on_at, now)) return { ok: false, error: DAY_WORDS.tooLateToUndo, status: 409 };
  await supabaseAdmin.from("job_check_ins").delete().eq("org_id", ctx.orgId).eq("user_id", ctx.userId).gte("checked_in_at", day.on_at);
  const { error } = await supabaseAdmin.from("staff_days").delete().eq("org_id", ctx.orgId).eq("id", day.id).is("off_at", null);
  if (error) return { ok: false, error: DAY_WORDS.notOn, status: 409 };
  return { ok: true, state: await readDay(ctx, now), said: DAY_WORDS.undone };
}

/* CLOCKED OFF BY MISTAKE (Isaac, 30 November 2026: "How do you undo a clock off if someone taps it by mistake?",
   then "Yes, also a safe guard if someone pressed clock off then back on again quickly" to
   https://claude.ai/artifact/QFqJoLaxipdqVFDQ3JSESL). Today's day, clocked off by a press under two hours ago, back on
   as if Clock off was never pressed: the job and office stop it ended open again, and that job's time comes back out
   of ServiceM8 to go again at the next Clock off. The day's other jobs stay in ServiceM8: a stint is only ever sent
   once, so the next Clock off leaves them be. The next Clock off writes the timesheet over (`carried_at`), as only
   HeyTiff's own Clock off wrote it. A day the clock stopped by itself has Restart instead. */
export const CARRY_ON_MS = 2 * 3_600_000;
/** Clock on pressed this soon after Clock off carries the day on by itself. */
export const QUICK_BACK_ON_MS = 15 * 60_000;

/** Whether a clocked-off day can still be carried on: pressed off, not stopped, two hours from the press. Pure. */
export function mayCarryOn(day: { off_at: string | null; ended_by?: string | null; off_pressed_at?: string | null }, now: number, within: number = CARRY_ON_MS): boolean {
  if (!day.off_at || day.ended_by === "stop") return false;
  const pressed = Date.parse(day.off_pressed_at ?? day.off_at);
  return !Number.isNaN(pressed) && now - pressed <= within;
}

/** The stint Clock off ended, which carrying on opens again: the last one to end where the day did. */
async function endedWithDay(ctx: MobileCtx, day: DayRow): Promise<Stint | null> {
  if (!day.off_at) return null;
  const stints = await stintsIn(ctx, day.on_at, day.off_at);
  const ended = stints.filter((s) => s.outAt === day.off_at && s.inAt < day.off_at!);
  return ended[ended.length - 1] ?? null;
}

/** What Clocked off by mistake? says: the job it carries on at, and from when (as the day showed it). */
async function carryOnOf(ctx: MobileCtx, day: DayRow, jobs: DayJob[]): Promise<{ job: string | null; since: string | null }> {
  const s = await endedWithDay(ctx, day).catch(() => null);
  if (!s) return { job: null, since: null };
  const piece = jobs.find((j) => j.stintId === s.id || (j.joined ?? []).includes(s.id));
  const job = (await jobsOf(ctx.orgId, [s.jobUuid])).get(s.jobUuid.toLowerCase());
  return { job: job ? (job.number ?? job.where) : null, since: piece?.from ?? s.inAt };
}

/** The office stops, the one Clock off ended open again. Pure. */
export function reopenOffice(office: readonly DayStop[], offAt: string): DayStop[] {
  const last = office[office.length - 1];
  return last && last.until === offAt ? [...office.slice(0, -1), { from: last.from, until: null }] : [...office];
}

export async function carryOnDay(ctx: MobileCtx, press: Sm8Press | null, now: number = Date.now()): Promise<DayAnswer> {
  if (await openDay(ctx, now)) return { ok: false, error: DAY_WORDS.already, status: 409 };
  const day = await endedToday(ctx, now);
  if (!day?.off_at || day.ended_by === "stop") return { ok: false, error: DAY_WORDS.noneToCarryOn, status: 409 };
  if (!mayCarryOn(day, now)) return { ok: false, error: DAY_WORDS.tooLateToCarryOn, status: 409 };
  const stint = await endedWithDay(ctx, day);
  const { data, error } = await supabaseAdmin
    .from("staff_days")
    .update({ off_at: null, off_pressed_at: null, office: reopenOffice(day.office ?? [], day.off_at), carried_at: new Date(now).toISOString() })
    .eq("org_id", ctx.orgId)
    .eq("id", day.id)
    .eq("off_at", day.off_at)
    .select("id");
  /* the one-open-day index: another day went on meanwhile */
  if (error || !(data ?? []).length) return { ok: false, error: DAY_WORDS.already, status: 409 };
  if (stint) {
    await supabaseAdmin.from("job_check_ins").update({ checked_out_at: null }).eq("org_id", ctx.orgId).eq("user_id", ctx.userId).eq("id", stint.id);
    await sendTimeAgain(ctx, press, { id: stint.id, jobUuid: stint.jobUuid }, null);
  }
  return { ok: true, state: await readDay(ctx, now), said: DAY_WORDS.carriedOn };
}

async function setOffice(ctx: MobileCtx, day: DayRow, office: DayStop[]) {
  await supabaseAdmin.from("staff_days").update({ office }).eq("org_id", ctx.orgId).eq("id", day.id);
}

/** Close the office stop that's open, at `t`. */
const leaveOffice = (office: DayStop[], t: string): DayStop[] =>
  office.map((o, i) => (i === office.length - 1 && !o.until ? { ...o, until: t < o.from ? o.from : t } : o));

/** Arrived at a job: its stint starts, and wherever you were ends there. Nothing is sent yet. */
export async function arriveAt(ctx: MobileCtx, jobUuid: unknown, at: unknown, now: number = Date.now(), reason?: unknown): Promise<DayAnswer> {
  const day = await openDay(ctx, now);
  if (!day) return { ok: false, error: DAY_WORDS.notOn, status: 409 };
  const t = timeOf(at, now, day.on_at);
  if (typeof t !== "string") return { ok: false, error: t.error, status: 400 };
  const j = jobOf(jobUuid);
  const job = j ? (await jobsOf(ctx.orgId, [j])).get(j.toLowerCase()) : undefined;
  if (!job) return { ok: false, error: DAY_WORDS.noJob, status: 404 };
  await startCheckIn(ctx.orgId, ctx.userId, job.jobUuid, t);
  await setOffice(ctx, day, leaveOffice(day.office ?? [], t));
  /* a job you aren't booked on goes on only once you've said why (Site meeting, Helping out): the answer comes with it */
  if (reason !== undefined) return setReason(ctx, job.jobUuid, reason, now);
  return { ok: true, state: await readDay(ctx, now), said: `At ${job.number ?? job.where}.` };
}

/** Left a job, or the office: that stint or stop ends. Leaving somewhere you aren't does nothing. */
export async function leave(ctx: MobileCtx, jobUuid: unknown, at: unknown, now: number = Date.now()): Promise<DayAnswer> {
  const day = await openDay(ctx, now);
  if (!day) return { ok: false, error: DAY_WORDS.notOn, status: 409 };
  const t = timeOf(at, now, day.on_at);
  if (typeof t !== "string") return { ok: false, error: t.error, status: 400 };
  if (jobUuid === "office") await setOffice(ctx, day, leaveOffice(day.office ?? [], t));
  else {
    const j = jobOf(jobUuid);
    if (j) await endCheckIn(ctx.orgId, ctx.userId, t, j).catch(() => null);
  }
  return { ok: true, state: await readDay(ctx, now), said: "" };
}

/** At the office: a stop starts (ending any job's stint). */
export async function atOffice(ctx: MobileCtx, at: unknown, now: number = Date.now()): Promise<DayAnswer> {
  const day = await openDay(ctx, now);
  if (!day) return { ok: false, error: DAY_WORDS.notOn, status: 409 };
  const t = timeOf(at, now, day.on_at);
  if (typeof t !== "string") return { ok: false, error: t.error, status: 400 };
  await endCheckIn(ctx.orgId, ctx.userId, t).catch(() => null);
  const office = day.office ?? [];
  if (!office.some((o) => !o.until)) await setOffice(ctx, day, [...office, { from: t, until: null }]);
  return { ok: true, state: await readDay(ctx, now), said: "" };
}

/** The phone offers times to the quarter hour: one rounded past the day's start or past now is meant as that. */
const QUARTER_MS = 15 * 60_000;

/** A job's new times in the day: both readable, in order, inside the day, none of it still to come.
    A time the quarter-hour rounding put just before Clock on, or just after now, is held to it
    (the review of 29 October 2026: on at 7:05, the sheet's 7:00 was refused). */
export function stintTimes(p: { from: unknown; until: unknown; onAt: string; now: number }): { from: string; until: string } | { error: string } {
  const f = typeof p.from === "string" ? Date.parse(p.from) : NaN;
  const u = typeof p.until === "string" ? Date.parse(p.until) : NaN;
  if (Number.isNaN(f) || Number.isNaN(u)) return { error: DAY_WORDS.noTime };
  const on = Date.parse(p.onAt);
  if (u > p.now + QUARTER_MS) return { error: DAY_WORDS.future };
  if (f < on - QUARTER_MS) return { error: DAY_WORDS.beforeOn };
  const from = Math.max(f, on);
  const until = Math.min(u, p.now);
  if (until <= from) return { error: DAY_WORDS.backwards };
  return { from: new Date(from).toISOString(), until: new Date(until).toISOString() };
}

/** Your own stints in the day, on or off (an ended day's to its off). */
async function dayStints(ctx: MobileCtx, day: { on_at: string; off_at: string | null }) {
  let q = supabaseAdmin.from("job_check_ins").select("id, sm8_job_uuid, checked_in_at, checked_out_at").eq("org_id", ctx.orgId).eq("user_id", ctx.userId).gte("checked_in_at", day.on_at);
  if (day.off_at) q = q.lte("checked_in_at", day.off_at);
  const { data } = await q;
  return (data ?? []) as { id: string; sm8_job_uuid: string; checked_in_at: string; checked_out_at: string | null }[];
}

/* A JOB'S TIME, CHANGED OR TAKEN OFF, before Clock off (Isaac, 28 October
   2026: the Clock off sheet's rows, "tap a row to change it"). Only the
   phone's own stints in the day that's on: ServiceM8's own check-ins are
   ServiceM8's, and once the day is off its times have gone to ServiceM8. */
/* A JOINED STRETCH CHANGES WHOLE: its row is its first stint with the later
   ones joined on (joinDay), so new times for it are that stint's, and the
   joined ones go, or they'd join back on past the times you set. */
/* AND AFTER CLOCK OFF, ON THE DAY ITSELF (Isaac, 17 November 2026: "I
   can't adjust my times after clocking off or view my full day"): today's
   day once it's off takes changes too, inside its own on and off. What Clock
   off sent ServiceM8 for that stint is taken out and the new time sent
   (sendTimeAgain); one taken off the day is taken out. The day's own start
   and finish don't move, so the timesheet stands as Clock off left it. */
export async function changeStint(
  ctx: MobileCtx,
  id: unknown,
  from: unknown,
  until: unknown,
  remove: boolean,
  now: number = Date.now(),
  joined?: unknown,
  press: Sm8Press | null = null,
  cut = false,
): Promise<DayAnswer> {
  const day = (await openDay(ctx, now)) ?? (await endedToday(ctx, now));
  if (!day) return { ok: false, error: DAY_WORDS.notOn, status: 409 };
  const ended = day.off_at;
  const stintId = typeof id === "string" && /^[0-9a-f-]{36}$/i.test(id) ? id : null;
  if (!stintId) return { ok: false, error: DAY_WORDS.noStint, status: 404 };
  const { data: row } = await supabaseAdmin
    .from("job_check_ins")
    .select("id, sm8_job_uuid, checked_in_at")
    .eq("org_id", ctx.orgId)
    .eq("user_id", ctx.userId)
    .eq("id", stintId)
    .maybeSingle();
  const stint = row as { id: string; sm8_job_uuid: string; checked_in_at: string } | null;
  if (!stint || stint.checked_in_at < day.on_at || (ended && stint.checked_in_at > ended)) return { ok: false, error: DAY_WORDS.noStint, status: 404 };
  const others = (Array.isArray(joined) ? joined : []).filter((x): x is string => typeof x === "string" && /^[0-9a-f-]{36}$/i.test(x) && x !== stintId).slice(0, 50);
  const dropOthers = async () => {
    if (others.length) await supabaseAdmin.from("job_check_ins").delete().eq("org_id", ctx.orgId).eq("user_id", ctx.userId).gte("checked_in_at", day.on_at).in("id", others);
  };
  const sent = { id: stint.id, jobUuid: stint.sm8_job_uuid };
  if (remove) {
    await supabaseAdmin.from("job_check_ins").delete().eq("org_id", ctx.orgId).eq("user_id", ctx.userId).eq("id", stintId);
    await dropOthers();
    if (ended) await sendTimeAgain(ctx, press, sent, null);
    return { ok: true, state: await readDay(ctx, now), said: DAY_WORDS.removed };
  }
  /* an ended day's times stop at its finish, as an open one's stop at now */
  const t = stintTimes({ from, until, onAt: day.on_at, now: ended ? Math.min(Date.parse(ended), now) : now });
  if ("error" in t) return { ok: false, error: ended && t.error === DAY_WORDS.future ? DAY_WORDS.afterOff : t.error, status: 400 };
  await dropOthers();
  /* the phone that shows what a new time cuts asks for the cut (`cut`); an older one's change runs over as before */
  const cuts = cut ? cutStints((await dayStints(ctx, day)).filter((s) => s.id !== stintId && !others.includes(s.id)), t.from, t.until, now) : [];
  const { error } = await supabaseAdmin
    .from("job_check_ins")
    .update({ checked_in_at: t.from, checked_out_at: t.until })
    .eq("org_id", ctx.orgId)
    .eq("user_id", ctx.userId)
    .eq("id", stintId);
  if (error) return { ok: false, error: DAY_WORDS.noStint, status: 400 };
  const done = await applyCuts(ctx, cuts);
  const state = await readDay(ctx, now);
  if (ended) await sendCutsAgain(ctx, press, state, done);
  if (ended) {
    /* to the quarter hour as the day shows it, as Clock off sends; one
       ServiceM8's own check-in now covers isn't sent again (mergeJobs) */
    const shown = state.summary?.jobs.find((j) => j.stintId === stintId && j.how === "phone");
    await sendTimeAgain(ctx, press, sent, shown ? { id: stint.id, jobUuid: stint.sm8_job_uuid, inAt: shown.from, outAt: shown.until } : null);
  }
  return { ok: true, state, said: DAY_WORDS.changed };
}

/* A JOB THE PHONE MISSED, PUT ON YOUR DAY BY HAND (Isaac, 17 November 2026:
   his 15 minutes at 1352, 9/6 Dolor Avenue went on nothing; "Build it" to
   https://claude.ai/artifact/K9ArftgQG9L2AzXv6Qrcvs). Today's day, on or off,
   inside its own on and off (or now), and never over another job's time.
   It takes its time from the office it covers, as arriving at a job does.
   Before Clock off it goes to ServiceM8 at Clock off with the rest; after,
   at once, as a changed time does. */
export async function addStint(
  ctx: MobileCtx,
  jobUuid: unknown,
  from: unknown,
  until: unknown,
  now: number = Date.now(),
  press: Sm8Press | null = null,
  cut = false,
): Promise<DayAnswer> {
  const day = (await openDay(ctx, now)) ?? (await endedToday(ctx, now));
  if (!day) return { ok: false, error: DAY_WORDS.notOn, status: 409 };
  const ended = day.off_at;
  const j = jobOf(jobUuid);
  const job = j ? (await jobsOf(ctx.orgId, [j])).get(j.toLowerCase()) : undefined;
  if (!job) return { ok: false, error: DAY_WORDS.noJob, status: 404 };
  const t = stintTimes({ from, until, onAt: day.on_at, now: ended ? Math.min(Date.parse(ended), now) : now });
  if ("error" in t) return { ok: false, error: ended && t.error === DAY_WORDS.future ? DAY_WORDS.afterOff : t.error, status: 400 };
  const stints = await dayStints(ctx, day);
  /* the phone that shows what a new time cuts asks for the cut (`cut`); an older one is refused as before */
  if (!cut && overlapsAny(stints, t.from, t.until, now)) return { ok: false, error: DAY_WORDS.overlaps, status: 409 };
  const cuts = cut ? cutStints(stints, t.from, t.until, now) : [];
  const { data: added, error } = await supabaseAdmin
    .from("job_check_ins")
    .insert({ org_id: ctx.orgId, sm8_job_uuid: job.jobUuid, user_id: ctx.userId, checked_in_at: t.from, checked_out_at: t.until })
    .select("id")
    .single();
  const id = (added as { id: string } | null)?.id;
  if (error || !id) return { ok: false, error: DAY_WORDS.noStint, status: 400 };
  const done = await applyCuts(ctx, cuts);
  if (day.office?.length) await setOffice(ctx, day, cutOffice(day.office, t.from, t.until));
  const state = await readDay(ctx, now);
  if (ended) await sendCutsAgain(ctx, press, state, done);
  if (ended) {
    const shown = state.summary?.jobs.find((s) => s.stintId === id && s.how === "phone");
    await sendTimeAgain(ctx, press, { id, jobUuid: job.jobUuid }, shown ? { id, jobUuid: job.jobUuid, inAt: shown.from, outAt: shown.until } : null);
  }
  return { ok: true, state, said: `Added ${job.number ?? job.where}.` };
}

/** Whether `from`..`until` runs over any of the stints (an open one runs to `now`). */
export function overlapsAny(stints: readonly { checked_in_at: string; checked_out_at: string | null }[], from: string, until: string, now: number): boolean {
  const f = Date.parse(from);
  const u = Date.parse(until);
  return stints.some((s) => Date.parse(s.checked_in_at) < u && (s.checked_out_at ? Date.parse(s.checked_out_at) : now) > f);
}

/* A NEW TIME WINS OVER THE JOBS IT RUNS OVER (bug 178, Alex, 7 December
   2026: 3640 from 2:30 was refused twice as over another job's time, the
   phone having had him on 3642 till 4:12; Isaac, 8 December 2026: "Yes, as
   drawn" to https://claude.ai/artifact/MtTeSdpYzmR5hHTYtPFoPP). Each of your
   stints it runs over gives up only that time: one it covers comes off, one
   it cuts the end or the start of is shortened, one it sits inside is split
   round it. A piece left under a minute goes. An open stint runs to `now`,
   and a piece after the new time stays open. */
export type StintCut =
  | { id: string; jobUuid: string; kind: "off" }
  | { id: string; jobUuid: string; kind: "end"; until: string }
  | { id: string; jobUuid: string; kind: "start"; from: string }
  | { id: string; jobUuid: string; kind: "split"; until: string; rest: { from: string; until: string | null } };

const MINUTE_MS = 60_000;

export function cutStints(
  stints: readonly { id: string; sm8_job_uuid: string; checked_in_at: string; checked_out_at: string | null }[],
  from: string,
  until: string,
  now: number,
): StintCut[] {
  const f = Date.parse(from);
  const u = Date.parse(until);
  const out: StintCut[] = [];
  for (const s of stints) {
    const start = Date.parse(s.checked_in_at);
    const end = s.checked_out_at ? Date.parse(s.checked_out_at) : now;
    if (!(start < u && end > f)) continue;
    const before = f - start >= MINUTE_MS;
    const after = end - u >= MINUTE_MS;
    const base = { id: s.id, jobUuid: s.sm8_job_uuid };
    if (before && after) out.push({ ...base, kind: "split", until: from, rest: { from: until, until: s.checked_out_at } });
    else if (before) out.push({ ...base, kind: "end", until: from });
    else if (after) out.push({ ...base, kind: "start", from: until });
    else out.push({ ...base, kind: "off" });
  }
  return out;
}

/* The cuts made: each stint changed, taken off, or the piece split off it.
   What's left of each, as the day now shows it, is sent again after Clock
   off by the caller. */
async function applyCuts(ctx: MobileCtx, cuts: readonly StintCut[]): Promise<{ id: string; jobUuid: string; off: boolean }[]> {
  const done: { id: string; jobUuid: string; off: boolean }[] = [];
  for (const c of cuts) {
    const mine = supabaseAdmin.from("job_check_ins");
    if (c.kind === "off") {
      await mine.delete().eq("org_id", ctx.orgId).eq("user_id", ctx.userId).eq("id", c.id);
      done.push({ id: c.id, jobUuid: c.jobUuid, off: true });
      continue;
    }
    if (c.kind === "start") await mine.update({ checked_in_at: c.from }).eq("org_id", ctx.orgId).eq("user_id", ctx.userId).eq("id", c.id);
    else await mine.update({ checked_out_at: c.until }).eq("org_id", ctx.orgId).eq("user_id", ctx.userId).eq("id", c.id);
    done.push({ id: c.id, jobUuid: c.jobUuid, off: false });
    if (c.kind === "split") {
      const { data } = await supabaseAdmin
        .from("job_check_ins")
        .insert({ org_id: ctx.orgId, sm8_job_uuid: c.jobUuid, user_id: ctx.userId, checked_in_at: c.rest.from, checked_out_at: c.rest.until })
        .select("id")
        .single();
      const id = (data as { id: string } | null)?.id;
      if (id) done.push({ id, jobUuid: c.jobUuid, off: false });
    }
  }
  return done;
}

/* After Clock off, what ServiceM8 has for each cut stint is taken out and
   what's left of it sent, to the quarter hour as the day shows it. */
async function sendCutsAgain(ctx: MobileCtx, press: Sm8Press | null, state: DayState, done: readonly { id: string; jobUuid: string; off: boolean }[]): Promise<void> {
  for (const d of done) {
    const shown = d.off ? undefined : state.summary?.jobs.find((j) => j.stintId === d.id && j.how === "phone");
    await sendTimeAgain(ctx, press, { id: d.id, jobUuid: d.jobUuid }, shown ? { id: d.id, jobUuid: d.jobUuid, inAt: shown.from, outAt: shown.until } : null);
  }
}

/** The office's stops with `from`..`until` taken out of them: a stop it covers goes, one it cuts through is two. */
export function cutOffice(office: readonly DayStop[], from: string, until: string): DayStop[] {
  const f = Date.parse(from);
  const u = Date.parse(until);
  const out: DayStop[] = [];
  for (const o of office) {
    const start = Date.parse(o.from);
    const end = o.until === null ? null : Date.parse(o.until);
    if ((end !== null && end <= f) || start >= u) {
      out.push(o);
      continue;
    }
    if (start < f) out.push({ from: o.from, until: from });
    if (end === null || end > u) out.push({ from: until, until: o.until });
  }
  return out;
}

/* WHICH JOB? for Add a job: before anything's typed, your jobs of the last
   two weeks, latest first; typed, any job by number or street, finished ones
   too (1352 was Completed). Number and street only, as the day's own rows. */
export async function dayJobs(ctx: MobileCtx, typed: string, now: number = Date.now()): Promise<{ jobUuid: string; number: string | null; where: string; street: string; city: string | null; status: string | null }[]> {
  type Row = { uuid: string; generated_job_id: string | null; job_address: string | null; geo_city: string | null; status: string | null };
  const shape = (r: Row) => {
    const street = streetLine(r.job_address);
    const city = r.geo_city?.trim() || null;
    return { jobUuid: r.uuid, number: r.generated_job_id, where: [street, city].filter(Boolean).join(", "), street, city, status: r.status };
  };
  const cols = "uuid, generated_job_id, job_address, geo_city, status";
  const q = typed.trim().replace(/[%_,()*\\]/g, " ").replace(/\s+/g, " ").slice(0, 60);
  if (q.length >= 2) {
    const [byNumber, byStreet] = await Promise.all([
      /^\d+$/.test(q) ? supabaseAdmin.from("sm8_jobs").select(cols).eq("org_id", ctx.orgId).eq("active", 1).eq("generated_job_id", q).limit(1) : Promise.resolve({ data: [] }),
      supabaseAdmin.from("sm8_jobs").select(cols).eq("org_id", ctx.orgId).eq("active", 1).in("status", ["Work Order", "Quote", "Completed"]).ilike("job_address", `%${q}%`).order("edit_date", { ascending: false }).limit(8),
    ]);
    const seen = new Set<string>();
    return [...((byNumber.data ?? []) as Row[]), ...((byStreet.data ?? []) as Row[])].filter((r) => !seen.has(r.uuid.toLowerCase()) && !!seen.add(r.uuid.toLowerCase())).slice(0, 8).map(shape);
  }
  const { data: ins } = await supabaseAdmin
    .from("job_check_ins")
    .select("sm8_job_uuid, checked_in_at")
    .eq("org_id", ctx.orgId)
    .eq("user_id", ctx.userId)
    .gte("checked_in_at", new Date(now - 14 * 86_400_000).toISOString())
    .order("checked_in_at", { ascending: false })
    .limit(200);
  const order = [...new Set(((ins ?? []) as { sm8_job_uuid: string }[]).map((r) => r.sm8_job_uuid.toLowerCase()))].slice(0, 8);
  if (!order.length) return [];
  const spell = [...new Set(order.flatMap((u) => [u, u.toUpperCase()]))];
  const { data: js } = await supabaseAdmin.from("sm8_jobs").select(cols).eq("org_id", ctx.orgId).in("uuid", spell);
  const by = new Map(((js ?? []) as Row[]).map((r) => [r.uuid.toLowerCase(), r]));
  return order.flatMap((u) => (by.has(u) ? [shape(by.get(u)!)] : []));
}

/** Today's day, once it's off: the one changes after Clock off are made to. */
async function endedToday(ctx: MobileCtx, now: number): Promise<DayRow | null> {
  const zone = await zoneOf(ctx.orgId);
  const nowIso = new Date(now).toISOString();
  const today = wallMinute(nowIso, zone)?.slice(0, 10) ?? nowIso.slice(0, 10);
  const row = await dayRow(ctx, today);
  return row && row.off_at && row.work_date === today ? row : null;
}

/** Why you're at a job, on the stint you're on there (or the one you just left), while the day is on.
    A reason the buttons don't give, or none, is plain labour. */
export async function setReason(ctx: MobileCtx, jobUuid: unknown, reason: unknown, now: number = Date.now()): Promise<DayAnswer> {
  const day = await openDay(ctx, now);
  if (!day) return { ok: false, error: DAY_WORDS.notOn, status: 409 };
  const j = jobOf(jobUuid);
  if (!j) return { ok: false, error: DAY_WORDS.noJob, status: 404 };
  const why = typeof reason === "string" && (REASONS as readonly string[]).includes(reason) ? reason : null;
  const spell = [...new Set([j, j.toLowerCase(), j.toUpperCase()])];
  const { data } = await supabaseAdmin
    .from("job_check_ins")
    .select("id")
    .eq("org_id", ctx.orgId)
    .eq("user_id", ctx.userId)
    .in("sm8_job_uuid", spell)
    .gte("checked_in_at", day.on_at)
    .order("checked_in_at", { ascending: false })
    .limit(1);
  const id = ((data ?? []) as { id: string }[])[0]?.id;
  if (!id) return { ok: false, error: DAY_WORDS.noStint, status: 404 };
  await supabaseAdmin.from("job_check_ins").update({ reason: why }).eq("org_id", ctx.orgId).eq("id", id);
  return { ok: true, state: await readDay(ctx, now), said: "" };
}

/* ADD MISSING TIME (bug 89, the real day mock's board 6): a stretch of
   today's day said to be Admin, Travel, a Supplier run, Lunch, At the
   office, Unpaid, or something else in your own words. Today's day, on or
   off, inside its own on and off (or now), over no other block. Lunch and
   Unpaid come off the paid hours Clock off puts on the timesheet
   (onTheTimesheet); one added after Clock off is shown, and the timesheet
   stands as Clock off wrote it. */

type BlockRow = { id: string; starts_at: string; ends_at: string; kind: DayBlock["kind"]; note: string | null; source: DayBlock["source"] };
const blockOfRow = (r: BlockRow): DayBlock => ({ id: r.id, from: new Date(r.starts_at).toISOString(), until: new Date(r.ends_at).toISOString(), kind: r.kind, note: r.note, source: r.source });

/** The person's blocks on a work date, from `from` on. */
async function blocksOn(ctx: MobileCtx, workDate: string, from?: string): Promise<DayBlock[]> {
  let q = supabaseAdmin
    .from("day_time_blocks")
    .select("id, starts_at, ends_at, kind, note, source")
    .eq("org_id", ctx.orgId)
    .eq("user_id", ctx.userId)
    .eq("work_date", workDate)
    .order("starts_at", { ascending: true });
  if (from) q = q.gte("ends_at", from);
  const { data } = await q;
  return ((data ?? []) as BlockRow[]).map(blockOfRow);
}

/** The blocks in a day. */
const blocksIn = (ctx: MobileCtx, day: DayRow) => blocksOn(ctx, day.work_date, day.on_at);

export async function addBlock(ctx: MobileCtx, raw: { kind?: unknown; note?: unknown; from?: unknown; until?: unknown }, now: number = Date.now()): Promise<DayAnswer> {
  const day = (await openDay(ctx, now)) ?? (await endedToday(ctx, now));
  if (!day) return { ok: false, error: DAY_WORDS.notOn, status: 409 };
  const others = await blocksIn(ctx, day);
  const b = blockOf(raw, { onAt: day.on_at, until: day.off_at ?? new Date(now).toISOString() }, others);
  if ("error" in b) return { ok: false, error: b.error, status: 400 };
  const { error } = await supabaseAdmin
    .from("day_time_blocks")
    .insert({ org_id: ctx.orgId, user_id: ctx.userId, work_date: day.work_date, starts_at: b.from, ends_at: b.until, kind: b.kind, note: b.note, source: "manual" });
  if (error) return { ok: false, error: BLOCK_WORDS.noTime, status: 400 };
  return { ok: true, state: await readDay(ctx, now), said: "Added." };
}

/** A block taken back off your day: today's, yours. */
export async function removeBlock(ctx: MobileCtx, id: unknown, now: number = Date.now()): Promise<DayAnswer> {
  const day = (await openDay(ctx, now)) ?? (await endedToday(ctx, now));
  if (!day || typeof id !== "string" || !/^[0-9a-f-]{36}$/i.test(id)) return { ok: false, error: BLOCK_WORDS.noBlock, status: 404 };
  const { data } = await supabaseAdmin.from("day_time_blocks").delete().eq("org_id", ctx.orgId).eq("user_id", ctx.userId).eq("work_date", day.work_date).eq("id", id).select("id");
  if (!(data ?? []).length) return { ok: false, error: BLOCK_WORDS.noBlock, status: 404 };
  return { ok: true, state: await readDay(ctx, now), said: DAY_WORDS.removed };
}

/** "3:00 PM", the timesheet's way, from an instant on the account's clock. */
function sheetTime(iso: string, zone: string): string | null {
  const w = wallMinute(iso, zone);
  if (!w) return null;
  const h = Number(w.slice(11, 13));
  return `${h % 12 || 12}:${w.slice(14, 16)} ${h < 12 ? "AM" : "PM"}`;
}

/* THE TIMESHEET, AFTER CLOCK OFF. The normal day is a floor: the day is
   written only when it confirms more than the person's normal day, or isn't
   a day they're rostered on, or they're casual (who have no normal day), and
   never over a day they've already entered by hand. Otherwise nothing is
   written and the normal day stands. */
async function onTheTimesheet(ctx: MobileCtx, summary: DaySummary, workDate: string, zone: string, over = false): Promise<"written" | "normal" | "kept" | "none"> {
  const staffId = await staffIdFor(ctx.orgId, ctx.userId).catch(() => null);
  if (!staffId) return "none";
  const { settings } = await getPaySettings(ctx.orgId);
  const cfg = periodConfig(settings);
  const period = periodStartFor(workDate, cfg);
  const t = await loadTimesheetFor({ orgId: ctx.orgId, staffId, today: workDate }, settings, period);
  if (!t || "subcontractor" in t) return "none";
  const index = Math.round((Date.parse(`${workDate}T00:00:00Z`) - Date.parse(`${period}T00:00:00Z`)) / 86_400_000);
  if (!(index >= 0 && index < t.week.length)) return "none";
  /* from when pay began (the paid time rules): the early office isn't on it */
  const start = sheetTime(summary.paid.from, zone);
  const end = sheetTime(summary.until, zone);
  if (!start || !end) return "none";
  /* lunch past the workspace's break, and Unpaid, come off the paid hours (./day-blocks); with none, the day as before */
  const blocks = await blocksOn(ctx, workDate, summary.from).catch(() => [] as DayBlock[]);
  const h = blocks.length
    ? derivedDayHours(start, end, { ...settings, breakPaid: false }, offThePay(blocks, { from: summary.paid.from, until: summary.until }, settings))
    : derivedDayHours(start, end, settings);
  if (h === null || h <= 0) return "none";
  const week: WeekCtx = { week: t.week, today: t.today, through: t.through, workDays: t.workDays, dayHours: t.me.dayHours };
  const call = sheetCall({
    /* `over`: a stopped day finished again, whose row only HeyTiff's own stop wrote */
    entered: !over && t.sources[index] === "entered",
    rostered: expectsWork(week, dowOf(t.week[index])),
    casual: t.employment === "casual",
    hours: h,
    normalDay: expectedDay(week, settings),
  });
  if (call !== "write") return call;
  const r = await actAsPhoneUser(ctx, () => saveDay(period, index, { t: "work", in: start, out: end, h }));
  return r.ok ? "written" : "none";
}

/** Clock off for the day at the time the person confirmed: whatever's open ends
    there, the day goes on the timesheet (or the normal day stands), and each
    job ServiceM8 doesn't already have goes to it, to the quarter hour. */
export async function clockOffDay(ctx: MobileCtx, press: Sm8Press | null, at: unknown, now: number = Date.now()): Promise<DayAnswer> {
  const day = await openDay(ctx, now);
  if (!day) return { ok: false, error: DAY_WORDS.notOn, status: 409 };
  const t = timeOf(at, now, day.on_at);
  if (typeof t !== "string") return { ok: false, error: t.error, status: 400 };
  /* A stint that began after the time you finished (you clocked off at your
     booking's end from the reminder, after the phone put you on another job)
     closes where it began, with no time, never left open for tomorrow to
     find (the review of 29 October 2026). */
  await endCheckIn(ctx.orgId, ctx.userId, t).catch(async () => {
    const open = await openCheckIn(ctx.orgId, ctx.userId).catch(() => null);
    if (open) await endCheckIn(ctx.orgId, ctx.userId, open.inAt).catch(() => null);
  });
  const office = leaveOffice(day.office ?? [], t);
  const { error } = await supabaseAdmin
    .from("staff_days")
    .update({ off_at: t, office, off_pressed_at: new Date(now).toISOString() })
    .eq("org_id", ctx.orgId)
    .eq("id", day.id)
    .is("off_at", null);
  if (error) return { ok: false, error: DAY_WORDS.notOn, status: 409 };
  /* where you were, for the office's map, goes with the day (./where) */
  await forgetPosition(ctx.orgId, ctx.userId).catch(() => undefined);

  const closed: DayRow = { ...day, off_at: t, office };
  const nowIso = new Date(now).toISOString();
  const zone = await zoneOf(ctx.orgId);
  const { jobs, toSend } = await jobsIn(ctx, closed, nowIso);
  const summary = summarise({ onAt: day.on_at, until: t }, jobs, office, await payOf(ctx, await normalOf(ctx), day.work_date, zone));

  /* each job's time, once, to the quarter hour as the sheet showed it: queued
     here, sent after the answer (sendTime), so Clock off never waits on it */
  for (const s of toSend) {
    const row = summary.jobs.find((j) => j.stintId === s.id);
    if (row) await sendTime(ctx, press, { ...s, inAt: row.from, outAt: row.until });
  }
  /* carried on after a Clock off by mistake: the timesheet row is HeyTiff's own first Clock off, written over */
  await onTheTimesheet(ctx, summary, day.work_date, zone, !!day.carried_at).catch((err) => {
    console.error(`[mobile] day ${day.id} for org ${ctx.orgId} couldn't reach the timesheet: ${err instanceof Error ? err.message : String(err)}`);
  });
  return { ok: true, state: await readDay(ctx, now), said: fill(DAY_WORDS.off, { at: sheetTime(summary.until, zone)?.toLowerCase() ?? "" }) };
}

/* THE PLACES THE PHONE WATCHES FOR, never where the person is: the office,
   today's bookings, and the open jobs it could pass. Each with ServiceM8's
   own geocode where it has one; the phone finds the rest from the address. */
export async function placesFor(ctx: MobileCtx, now: number = Date.now()): Promise<{ office: string | null; home: string | null; booked: (DayPlace & { start: string; end: string | null })[]; next: (DayPlace & { start: string; end: string | null }) | null; open: DayPlace[] }> {
  const zone = await zoneOf(ctx.orgId);
  const today = wallMinute(new Date(now).toISOString(), zone)?.slice(0, 10) ?? new Date(now).toISOString().slice(0, 10);
  const { data: org } = await supabaseAdmin.from("organizations").select("address, suburb, state, postcode").eq("id", ctx.orgId).maybeSingle();
  const o = org as { address: string | null; suburb: string | null; state: string | null; postcode: string | null } | null;
  const office = o?.address?.trim() ? [o.address.trim(), [o.suburb, o.state, o.postcode].filter((x) => x?.trim()).join(" ")].filter(Boolean).join(", ") : null;

  type JobRow = { uuid: string; generated_job_id: string | null; job_address: string | null; geo_city: string | null; lat: number | null; lng: number | null };
  const placeOf = (r: JobRow): DayPlace => ({
    jobUuid: r.uuid,
    number: r.generated_job_id,
    where: [streetLine(r.job_address), r.geo_city?.trim()].filter(Boolean).join(", "),
    address: (r.job_address ?? "").replace(/\s*\n\s*/g, ", ").trim(),
    lat: r.lat,
    lng: r.lng,
  });

  const state = await readSm8WriteState(ctx.orgId).catch(() => null);
  const staffUuid = state ? await staffUuidOf(ctx, state.tenantId).catch(() => null) : null;
  let booked: (DayPlace & { start: string; end: string | null })[] = [];
  /* YOUR FIRST BOOKING OF THE NEXT DAY YOU HAVE ONE (Isaac, 3 November 2026, at 3479 with nothing asking
     him to clock on): the phone sets the morning's fence when the app last ran, usually at Clock off,
     so at Clock off it has to know tomorrow. */
  let next: (DayPlace & { start: string; end: string | null }) | null = null;
  if (staffUuid) {
    const spell = [...new Set([staffUuid, staffUuid.toLowerCase(), staffUuid.toUpperCase()])];
    const { data: acts } = await supabaseAdmin
      .from("sm8_job_activities")
      .select("job_uuid, start_date, end_date")
      .eq("org_id", ctx.orgId)
      .eq("active", 1)
      .eq("activity_was_scheduled", 1)
      .in("staff_uuid", spell)
      .gte("start_date", `${today} 00:00:00`)
      .lte("start_date", `${today} 23:59:59`)
      .order("start_date", { ascending: true });
    const rows = (acts ?? []) as { job_uuid: string; start_date: string; end_date: string | null }[];
    if (rows.length) {
      const uuids = [...new Set(rows.flatMap((r) => [r.job_uuid, r.job_uuid.toLowerCase(), r.job_uuid.toUpperCase()]))];
      const { data: js } = await supabaseAdmin.from("sm8_jobs").select("uuid, generated_job_id, job_address, geo_city, lat, lng").eq("org_id", ctx.orgId).in("uuid", uuids);
      const byUuid = new Map(((js ?? []) as JobRow[]).map((j) => [j.uuid.toLowerCase(), j]));
      booked = rows.flatMap((r) => {
        const j = byUuid.get(r.job_uuid.toLowerCase());
        const s = wallInstant(r.start_date, zone, "earliest");
        const e = r.end_date ? wallInstant(r.end_date, zone, "latest") : null;
        return j && s !== null ? [{ ...placeOf(j), start: new Date(s).toISOString(), end: e === null ? null : new Date(e).toISOString() }] : [];
      });
    }
    const { data: ahead } = await supabaseAdmin
      .from("sm8_job_activities")
      .select("job_uuid, start_date, end_date")
      .eq("org_id", ctx.orgId)
      .eq("active", 1)
      .eq("activity_was_scheduled", 1)
      .in("staff_uuid", spell)
      .gt("start_date", `${today} 23:59:59`)
      .order("start_date", { ascending: true })
      .limit(1);
    const coming = ((ahead ?? []) as { job_uuid: string; start_date: string; end_date: string | null }[])[0];
    if (coming) {
      const { data: js } = await supabaseAdmin
        .from("sm8_jobs")
        .select("uuid, generated_job_id, job_address, geo_city, lat, lng")
        .eq("org_id", ctx.orgId)
        .in("uuid", [coming.job_uuid, coming.job_uuid.toLowerCase(), coming.job_uuid.toUpperCase()]);
      const j = ((js ?? []) as JobRow[])[0];
      const s = wallInstant(coming.start_date, zone, "earliest");
      const e = coming.end_date ? wallInstant(coming.end_date, zone, "latest") : null;
      if (j && s !== null) next = { ...placeOf(j), start: new Date(s).toISOString(), end: e === null ? null : new Date(e).toISOString() };
    }
  }

  /* AN OPEN JOB WITH SOME LIFE IN IT (Isaac, 29 October 2026: 993, a quote
     from January 2025 nobody closed, put him "at" 3 Cillum Street, the house
     next to his own). ServiceM8 keeps a job open until someone closes it, and
     most never are: 259 of Diamond Air's 356 open quotes and 439 of its 570
     work orders hadn't been touched in 60 days. A job counts only when it
     changed, or has a visit, within RECENT_DAYS either side of today. */
  const [from, until] = recentWindow(today);
  /* A JOB FINISHED LATELY IS STILL A PLACE (Isaac, 17 November 2026: 1352, 9/6 Dolor Avenue,
     Completed on 3 November, and his 15 minutes there two weeks later went on nothing). People go
     back to a finished job, to look at a fault or meet the builder, so one completed within
     RECENT_DAYS counts as an open job does. Its completion, not its last change: invoicing and
     payments keep touching a job long after the work. */
  const [{ data: openJobs }, { data: doneJobs }, visits] = await Promise.all([
    supabaseAdmin
      .from("sm8_jobs")
      .select("uuid, generated_job_id, job_address, geo_city, lat, lng, edit_date")
      .eq("org_id", ctx.orgId)
      .eq("active", 1)
      .in("status", ["Work Order", "Quote"])
      .not("lat", "is", null)
      .not("lng", "is", null)
      .limit(2000),
    supabaseAdmin
      .from("sm8_jobs")
      .select("uuid, generated_job_id, job_address, geo_city, lat, lng, completion_date")
      .eq("org_id", ctx.orgId)
      .eq("active", 1)
      .eq("status", "Completed")
      .gte("completion_date", `${from} 00:00:00`)
      .not("lat", "is", null)
      .not("lng", "is", null)
      .limit(2000),
    visitedBetween(ctx.orgId, from, until),
  ]);
  const visited = visits;
  /* NOT THIS JOB, ONCE, IS NEVER ASKED AGAIN (Isaac, 20 November 2026, the day clock fixes): the jobs you've said
     it to aren't places to drop in at */
  const [{ data: skips }, home] = await Promise.all([
    supabaseAdmin.from("staff_job_skips").select("job_uuid").eq("org_id", ctx.orgId).eq("user_id", ctx.userId).limit(2000),
    homeOf(ctx).catch(() => null),
  ]);
  const skipped = new Set(((skips ?? []) as { job_uuid: string }[]).map((s) => s.job_uuid.toLowerCase()));
  const open = ((openJobs ?? []) as (JobRow & { edit_date: string | null })[]).filter((j) => hasLife(j, from, visited) && !skipped.has(j.uuid.toLowerCase()));
  const done = ((doneJobs ?? []) as (JobRow & { completion_date: string | null })[]).filter((j) => finishedLately(j, from) && !skipped.has(j.uuid.toLowerCase()));
  return { office, home, booked, next, open: mainJobsOnly([...open, ...done].map(placeOf)) };
}

/* HOME, THE ADDRESS ON YOUR CARD (the day clock fixes): getting back there after being away offers Clock off, and a
   job next door is asked about in that one ask, never on its own. Never where you are: the phone keeps that. */
async function homeOf(ctx: MobileCtx): Promise<string | null> {
  const { data } = await supabaseAdmin.from("staff_profiles").select("address").eq("org_id", ctx.orgId).eq("user_id", ctx.userId).maybeSingle();
  const a = (data as { address: string | null } | null)?.address?.replace(/\s*\n\s*/g, ", ").trim();
  return a || null;
}

/** Every job with a visit in the window, read a page at a time: the API answers 1,000 rows at most,
    and the window held 1,307 on 29 October 2026 (the review that night). */
async function visitedBetween(orgId: string, from: string, until: string): Promise<Set<string>> {
  const out = new Set<string>();
  for (let page = 0; page < 30; page++) {
    const { data, error } = await supabaseAdmin
      .from("sm8_job_activities")
      .select("uuid, job_uuid")
      .eq("org_id", orgId)
      .eq("active", 1)
      .gte("start_date", `${from} 00:00:00`)
      .lte("start_date", `${until} 23:59:59`)
      .order("uuid", { ascending: true })
      .range(page * 1000, page * 1000 + 999);
    if (error) break;
    const rows = (data ?? []) as { job_uuid: string | null }[];
    for (const r of rows) if (r.job_uuid) out.add(r.job_uuid.toLowerCase());
    if (rows.length < 1000) break;
  }
  return out;
}

/** How far either side of today an open job's change or visit keeps it a place to drop in at. */
export const RECENT_DAYS = 60;

/** The days RECENT_DAYS either side of `today` (YYYY-MM-DD). */
export function recentWindow(today: string): [string, string] {
  const at = Date.parse(`${today}T00:00:00Z`);
  const day = (n: number) => new Date(at + n * 86_400_000).toISOString().slice(0, 10);
  return [day(-RECENT_DAYS), day(RECENT_DAYS)];
}

/** An open job changed since `from`, or with a visit in the window. */
export function hasLife(j: { uuid: string; edit_date: string | null }, from: string, visited: ReadonlySet<string>): boolean {
  return (!!j.edit_date && j.edit_date.slice(0, 10) >= from) || visited.has(j.uuid.toLowerCase());
}

/** A Completed job finished on or after `from`: still somewhere people go back to. */
export function finishedLately(j: { completion_date: string | null }, from: string): boolean {
  return !!j.completion_date && j.completion_date.slice(0, 10) >= from;
}
