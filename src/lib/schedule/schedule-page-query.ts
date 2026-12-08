/* The Schedule page's read (v2, step 5): the days on the board, from the
   same day read the Workboard's Schedule tab makes (loadScheduleDay, with
   our own bookings laid over the mirror and each day's time off). The jobs
   the Jobs panel offers are read on their own (`schedulePanelJobs`). NO SESSION
   CHECK of its own beyond the org: the page gates on `workboard` first. */

import { auth0 } from "@/lib/auth0";
import { can, getDbRole } from "@/lib/permissions-server";
import { getSm8Timezone } from "@/lib/workboard/query";
import { todayInZone } from "@/lib/workboard/dates";
import { loadScheduleDay, readActiveStaff, readAvailabilitySpan, type SchedulePayload } from "@/lib/workboard/schedule-query";
import { availabilityOnDay } from "@/lib/workboard/away";
import { calendarEventsInSpan, noticeEventsInSpan } from "@/lib/calendar/query";
import { teamDay, type TeamDay } from "./month-team";
import { loadCapacityWindow } from "@/lib/workboard/capacity-query";
import { CAPACITY_WINDOW_DAYS, capacityWindow, daysFrom, type CapacityDay } from "@/lib/workboard/capacity";
import { loadJobsList } from "@/lib/workboard/jobs-list-query";
import { panelJobsOf } from "./panel-jobs";
import { sm8BookingsAllowed } from "@/lib/integrations/sm8-kinds";
import { readSm8WriteState } from "@/lib/integrations/sm8-writes";
import { offersSend } from "@/lib/integrations/sm8-write-plan";
import { BOOKINGS_OPEN_TO_MANAGERS } from "@/lib/integrations/sm8-booking-plan";
import type { Hue, Tone } from "@/components/parts/state";
import { awayOnDay, withRegular } from "@/lib/team/regular-days-off";
import { readRegularDaysOff, sm8StaffByProfile } from "@/lib/team/regular-days-off-query";
import { daysFor, isDay, type ScheduleView } from "./board";
import { expectedOn, scheduledPeople, type WorksAs } from "./who-works";
import { readCountedSwitch, readWhoWorks } from "./who-works-query";
import { newJobOffered } from "@/lib/workboard/new-job-offer";
import type { ScheduleAway } from "@/lib/workboard/away";

/** A job the panel offers: a ServiceM8 job, which is what Book in books. */
export type PanelJob = {
  uuid: string;
  number: string | null;
  client: string;
  site: string | null;
  kind: string;
  hue: Hue;
  state: string;
  tone: Tone;
  toBook: boolean;
  words: string;
  /** what the job is, ServiceM8's description on one line, or null */
  about: string | null;
};

export type SchedulePage = {
  view: ScheduleView;
  day: string;
  today: string;
  days: string[];
  payloads: SchedulePayload[];
  /** Book in is offered here and the viewer may press it */
  canBook: boolean;
  /** the 4 weeks view: each weekday scored against the crew's hours, less
      whoever is off and nothing on a public holiday */
  capacity: CapacityDay[];
  /** 4 weeks and Month: each weekday's public holiday, who's off and its
      events (the Team filter, Isaac, 24 October 2026) */
  team: TeamDay[];
  /** ServiceM8 staff uuid (lower case) → their HeyTiff person, where linked */
  profiles: Record<string, string>;
  /** may set the team's regular days off */
  canTeam: boolean;
  /** may block out time: make blocks in Jobs and put them on people (lib/schedule/blocks) */
  canBlock: boolean;
  /** New job on the Schedule, where the sidebar's New offers one: ServiceM8 takes new jobs from here and you may run the board */
  newJob: boolean;
};

async function mayPressBookings(): Promise<boolean> {
  try {
    if (!(await can("workboard_manage"))) return false;
    return BOOKINGS_OPEN_TO_MANAGERS || (await getDbRole()) === "owner";
  } catch {
    return false;
  }
}

export function readScheduleParams(params: Record<string, string | string[] | undefined>, today: string): { view: ScheduleView; day: string } {
  const one = (k: string) => (typeof params[k] === "string" ? (params[k] as string) : undefined);
  const asked = one("view");
  const view: ScheduleView = asked === "week" || asked === "weeks" || asked === "month" ? asked : "day";
  /* a Saturday or Sunday is a day like any other: people sometimes work
     one, and a weekend blocked out says they can't (Isaac, 7 November 2026) */
  const day = isDay(one("day")) ? one("day")! : today;
  return { view, day };
}

/** The day's people with everyone expected added, each once (ServiceM8's
    uuids differ in case between its tables). */
export function withEveryone<T extends { uuid: string; name: string }>(staff: readonly T[], everyone: readonly { uuid: string; name: string }[]): (T | { uuid: string; name: string })[] {
  const seen = new Set(staff.map((s) => s.uuid.toLowerCase()));
  return [...staff, ...everyone.filter((s) => !seen.has(s.uuid.toLowerCase()))];
}

const nextDay = (day: string) => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};

/** A day of the week shown that isn't one of someone's working days, said as
    a whole day off, where nothing is booked on them: a part-timer's Friday
    reads "Not working", never Free. */
export function notWorking(day: SchedulePayload, people: readonly { uuid: string }[], who: ReadonlyMap<string, WorksAs>): ScheduleAway[] {
  const booked = new Set(day.activities.map((a) => (a.staffUuid ?? "").toLowerCase()));
  return people.flatMap((p) => {
    const u = p.uuid.toLowerCase();
    const w = who.get(u);
    if (!w || w.kind !== "team" || expectedOn(w, day.dayISO) || booked.has(u)) return [];
    return [{ uuid: `notworking-${u}-${day.dayISO}`, staffUuid: p.uuid, name: "Not working", start: `${day.dayISO} 00:00:00`, end: `${nextDay(day.dayISO)} 00:00:00` }];
  });
}

export async function loadSchedulePage(params: Record<string, string | string[] | undefined>): Promise<SchedulePage | null> {
  const session = await auth0.getSession();
  const orgId = session?.orgId as string | undefined;
  if (!orgId) return null;

  /* what the Day and Week read whatever the day, asked for beside the
     timezone rather than after it: one round trip to Singapore fewer
     (Isaac, 25 October 2026: "it takes a little while to load") */
  const booking = sm8BookingsAllowed();
  const asked = typeof params.view === "string" ? params.view : "day";
  const onDays = asked !== "weeks" && asked !== "month";
  const [zone, state] = await Promise.all([
    getSm8Timezone(orgId),
    onDays && booking ? readSm8WriteState(orgId) : Promise.resolve(null),
  ]);
  const today = todayInZone(zone);
  const { view, day } = readScheduleParams(params, today);
  const days = daysFor(view, day);

  /* 4 weeks and Month: the capacity window's read, and nothing else (no
     Jobs panel). A month runs past one window's 28 days, so it reads two. */
  if (view === "weeks" || view === "month") {
    const starts = [days[0], ...(daysFrom(days[0], CAPACITY_WINDOW_DAYS + 1)[CAPACITY_WINDOW_DAYS] <= days[days.length - 1] ? [daysFrom(days[0], CAPACITY_WINDOW_DAYS + 1)[CAPACITY_WINDOW_DAYS]] : [])];
    const first = days[0];
    const last = days[days.length - 1];
    const [windows, rows, rules, links, events, notices] = await Promise.all([
      Promise.all(starts.map((s) => loadCapacityWindow(orgId, s))),
      readAvailabilitySpan(orgId, first, last),
      readRegularDaysOff(orgId),
      sm8StaffByProfile(orgId),
      calendarEventsInSpan(orgId, first, last),
      noticeEventsInSpan(orgId, first, last),
    ]);
    const staffNames = new Map(windows.flatMap((w) => w.staffNames));
    const names = new Map<string, string>();
    for (const a of windows[0].allocation) if (a.name) names.set(a.staffUuid.toLowerCase(), a.name);
    for (const [uuid, name] of staffNames) if (name) names.set(uuid.toLowerCase(), name);
    /* who's off, the business shut and its events, day by day: ServiceM8's
       time off (where its mirror can answer for all of it) with the team's
       regular days off laid over, as the Day and Week views read them */
    const team = days.map((d) => {
      const placed = rows ? availabilityOnDay(rows, d) : { away: [], closed: [] };
      return teamDay({ dayISO: d, away: withRegular(placed.away, awayOnDay(rules, d, links)), closed: placed.closed, names, events, notices });
    });
    const byDay = new Map(team.map((t) => [t.dayISO, t]));
    const all = capacityWindow({
      days: starts.flatMap((s) => daysFrom(s, CAPACITY_WINDOW_DAYS)),
      activities: windows.flatMap((w) => w.activities),
      allocation: windows[0].allocation,
      staffNames,
      offMinutes: (d, u) => byDay.get(d)?.off.find((o) => o.staffUuid.toLowerCase() === u.toLowerCase())?.minutes ?? 0,
      closed: new Set(team.filter((t) => t.holiday).map((t) => t.dayISO)),
    });
    const shown = new Set(days);
    return { view, day, today, days, payloads: [], canBook: false, capacity: all.filter((d) => shown.has(d.dayISO)), team, profiles: {}, canTeam: false, canBlock: false, newJob: false };
  }

  const [mayPress, rules, links, canTeam, canBlock, read, active, who, counted, newJob] = await Promise.all([
    booking ? mayPressBookings() : Promise.resolve(false),
    readRegularDaysOff(orgId),
    sm8StaffByProfile(orgId),
    can("team"),
    can("workboard_manage").catch(() => false),
    Promise.all(days.map((d) => loadScheduleDay(orgId, d, state ? { state, away: true } : { away: true }))),
    readActiveStaff(orgId),
    readWhoWorks(orgId),
    readCountedSwitch(orgId),
    can("workboard_manage")
      .then((manage) => newJobOffered(orgId, manage))
      .catch(() => false),
  ]);
  /* WHO HAS A ROW, FROM ONE SETTING (Isaac, 29 November 2026: "there are
     staff here that are in active or contractors/part time", then "fix it
     so one setting fixes all"): the team, on their working days, as their
     page's Status, Employment type and Normal week say (lib/schedule/
     who-works); anyone booked or off that day whatever they are; and, for
     someone in ServiceM8 with no HeyTiff person, the Schedule's own switch.
     Regular days off (TAFE, RDOs) lie over ServiceM8's own time off, and a
     part-timer's day off in the week says Not working. */
  const everyone = scheduledPeople(active, days, who, counted);
  /* every day carries everyone, so a day's time off is laid on each of
     them; a day with only its own people drops the rest's */
  const payloads = read.map((p) => ({
    ...p,
    away: withRegular([...(p.away ?? []), ...(view === "week" ? notWorking(p, everyone, who) : [])], awayOnDay(rules, p.dayISO, links)),
    staff: withEveryone(p.staff, everyone),
  }));
  const profiles = Object.fromEntries([...links.entries()].map(([profile, sm8]) => [sm8.toLowerCase(), profile]));

  return {
    view,
    day,
    today,
    days,
    payloads,
    canBook: !!state && offersSend(state, "booking") && mayPress,
    capacity: [],
    team: [],
    profiles,
    canTeam,
    canBlock,
    newJob,
  };
}

/** THE JOBS PANEL, READ ON ITS OWN (Isaac, 20 October: "The week switcher is
    very slow"). It is the Jobs list's whole read, about three seconds, and
    it doesn't change with the day or week on the board, so the board reads
    its days and the panel reads this once, kept in the browser between
    switches and read again behind them (app/actions/schedule-panel). */
export async function schedulePanelJobs(): Promise<PanelJob[]> {
  return panelJobsOf(await loadJobsList({ about: true, address: true }));
}
