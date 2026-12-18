/* PLANNING, THE YEAR (Isaac, 15 December 2026, B on
   https://claude.ai/artifact/MiEVqUSPtcWQdndRVUqsLq: "dispatch style page
   then planning as a seperate one?", then "Planning first"). Twelve months
   from this one, each in two halves: how booked each month is, the projects
   with the months planned for them and the days booked, the maintenance due
   and when, and who's away. Pure, so jest holds it still; year-query.ts reads.

   WHAT A MONTH IS MADE OF, AND WHERE IT COMES FROM:
     Booked       the Schedule's own sums (lib/workboard/capacity): every
                  dispatched minute over the team's hours, who's off taken out
     Projects     open work orders in a category that reads as a project;
                  their plan (job_months) as bars, their bookings as marks
     Maintenance  open work orders in a maintenance category, each one dot:
                  booked when it has a day, planned when the office gave it a
                  month, else due a year after the site's last service; a due
                  month gone by is late
     Away         ServiceM8's time off, a working day at a time, and the days
                  the business is shut
     To plan      a project with no month and no day, and a maintenance job
                  with no month that the site's history can't give

   A HALF IS THE GRAIN. Index 0 is the 1st to the 15th of the first month,
   1 the 16th to its end, and so on to 23. Every date is a DAY as text; the
   one Date here reads a day at noon UTC, so no zone can move it. */

export const MONTHS_SHOWN = 12;
export const HALVES = MONTHS_SHOWN * 2;

const MONTH_WORDS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;

export type YearMonth = {
  /** 'YYYY-MM' */
  key: string;
  /** "Dec", with the year on January's and on the first ("Dec 2026") */
  label: string;
};

/** 'YYYY-MM' n months on from `key` (n may be negative). */
export function monthPlus(key: string, n: number): string {
  const y = Number(key.slice(0, 4));
  const m = Number(key.slice(5, 7)) - 1 + n;
  const yy = y + Math.floor(m / 12);
  const mm = ((m % 12) + 12) % 12;
  return `${yy}-${String(mm + 1).padStart(2, "0")}`;
}

/** The last day of a 'YYYY-MM', as a number. */
export function lastDayOf(key: string): number {
  const d = new Date(Date.UTC(Number(key.slice(0, 4)), Number(key.slice(5, 7)), 0, 12));
  return d.getUTCDate();
}

export function yearMonths(first: string): YearMonth[] {
  return Array.from({ length: MONTHS_SHOWN }, (_, i) => {
    const key = monthPlus(first, i);
    const word = MONTH_WORDS[Number(key.slice(5, 7)) - 1]!;
    return { key, label: i === 0 || key.endsWith("-01") ? `${word} ${key.slice(0, 4)}` : word };
  });
}

/** The half a day falls in, or null outside the twelve months. */
export function halfOf(first: string, dayISO: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}/.test(dayISO)) return null;
  const months = (Number(dayISO.slice(0, 4)) - Number(first.slice(0, 4))) * 12 + Number(dayISO.slice(5, 7)) - Number(first.slice(5, 7));
  if (months < 0 || months >= MONTHS_SHOWN) return null;
  return months * 2 + (Number(dayISO.slice(8, 10)) <= 15 ? 0 : 1);
}

/** The first day of a half. */
export function halfStarts(first: string, h: number): string {
  const key = monthPlus(first, Math.floor(h / 2));
  return `${key}-${h % 2 === 0 ? "01" : "16"}`;
}

/** The last day of a half. */
export function halfEnds(first: string, h: number): string {
  const key = monthPlus(first, Math.floor(h / 2));
  return `${key}-${h % 2 === 0 ? "15" : String(lastDayOf(key)).padStart(2, "0")}`;
}

/** The first and last day the year shows. */
export const yearSpan = (first: string) => ({ from: halfStarts(first, 0), to: halfEnds(first, HALVES - 1) });

/* ── what comes in ── */

export type PlanKind = "project" | "maintenance";

export type PlanJob = {
  uuid: string;
  number: string | null;
  client: string;
  suburb: string | null;
  /** the job's colour, a hue of the eight (rule 18) */
  hue: string;
  kind: PlanKind;
  /** ServiceM8's category, as its name says it */
  category: string | null;
  /** the site's written address, to match a maintenance job to the site's last service */
  address: string | null;
  /** the day it was won (a work order's date), or raised */
  wonOn: string | null;
};

/** A dispatched booking's day and length, on a planned job. */
export type PlanBooking = { jobUuid: string; day: string; minutes: number };

/** A job_months row. */
export type PlanStretch = { id: string; jobUuid: string; stage: string | null; startsOn: string; endsOn: string };

/** A site's maintenance service done, by its address. */
export type ServiceDone = { address: string; day: string };

/** One day's figures from the Schedule's sums. */
export type LoadDay = { dayISO: string; bookedMinutes: number; capacityMinutes: number };

/** A working day a person was off, as the Schedule reads it. */
export type AwayDay = { staffUuid: string; day: string; label: string | null };

/** A day the business is shut. */
export type ShutDay = { day: string; label: string | null; kind: "holiday" | "closed" };

export type YearInput = {
  today: string;
  /** 'YYYY-MM', the first month shown */
  first: string;
  jobs: readonly PlanJob[];
  bookings: readonly PlanBooking[];
  plans: readonly PlanStretch[];
  services: readonly ServiceDone[];
  load: readonly LoadDay[];
  away: readonly AwayDay[];
  shut: readonly ShutDay[];
  /** the team who are counted, staff uuid → name, in the order shown */
  team: ReadonlyMap<string, string>;
};

/* ── what goes out ── */

export type MonthLoad = {
  key: string;
  bookedMinutes: number;
  capacityMinutes: number;
  /** booked over the team's hours, or null when there are no hours to divide by */
  pct: number | null;
};

export type PlanBar = { id: string; stage: string | null; from: number; to: number; startsOn: string; endsOn: string };

export type ProjectLine = {
  job: PlanJob;
  bars: PlanBar[];
  /** each half with a booking on it, and how many days */
  booked: { h: number; days: number }[];
  /** the first day booked from today, or null */
  next: string | null;
};

export type MaintState = "done" | "booked" | "planned" | "due" | "late";

export type MaintLine = {
  job: PlanJob;
  state: MaintState;
  /** the half its dot sits in; a late one sits in the first */
  h: number;
  /** the day booked, the month planned (its plan's id) or the month due */
  day: string;
  planId: string | null;
  /** the site's last service, if HeyTiff can see one */
  lastDone: string | null;
};

export type MonthCounts = { key: string; done: number; booked: number; planned: number; due: number; late: number };

export type AwayLine = { staffUuid: string; name: string; marks: { h: number; days: number; label: string | null }[] };

export type ShutMark = { h: number; days: number; label: string | null };

export type ToPlan = { job: PlanJob; why: "project" | "no-history" };

export type YearPlan = {
  first: string;
  today: string;
  months: YearMonth[];
  load: MonthLoad[];
  projects: ProjectLine[];
  maintenance: MaintLine[];
  counts: MonthCounts[];
  away: AwayLine[];
  shut: ShutMark[];
  toPlan: ToPlan[];
};

/** An address as two sites would both write it: lower case, letters and figures. */
export const siteKey = (a: string | null | undefined) => (a ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** A day a year on, kept to the month's length (29 February to 28th). */
export function yearOn(dayISO: string): string {
  const key = `${Number(dayISO.slice(0, 4)) + 1}-${dayISO.slice(5, 7)}`;
  const d = Math.min(Number(dayISO.slice(8, 10)), lastDayOf(key));
  return `${key}-${String(d).padStart(2, "0")}`;
}

const byNumber = (a: PlanJob, b: PlanJob) => (Number(a.number) || 0) - (Number(b.number) || 0) || a.client.localeCompare(b.client);

export function buildYear(input: YearInput): YearPlan {
  const { first, today } = input;
  const months = yearMonths(first);
  const todayHalf = halfOf(first, today) ?? 0;

  /* Booked: the Schedule's days summed into their months */
  const sums = new Map(months.map((m) => [m.key, { booked: 0, cap: 0 }]));
  for (const d of input.load) {
    const s = sums.get(d.dayISO.slice(0, 7));
    if (!s) continue;
    s.booked += d.bookedMinutes;
    s.cap += d.capacityMinutes;
  }
  const load = months.map((m) => {
    const s = sums.get(m.key)!;
    return { key: m.key, bookedMinutes: s.booked, capacityMinutes: s.cap, pct: s.cap > 0 ? Math.round((s.booked / s.cap) * 100) : null };
  });

  /* each job's bookings in the year, by half, a day counted once */
  const bookedDays = new Map<string, Map<number, Set<string>>>();
  const nextOf = new Map<string, string>();
  for (const b of input.bookings) {
    const h = halfOf(first, b.day);
    if (b.day >= today && (!nextOf.has(b.jobUuid) || b.day < nextOf.get(b.jobUuid)!)) nextOf.set(b.jobUuid, b.day);
    if (h === null) continue;
    const halves = bookedDays.get(b.jobUuid) ?? bookedDays.set(b.jobUuid, new Map()).get(b.jobUuid)!;
    (halves.get(h) ?? halves.set(h, new Set()).get(h)!).add(b.day.slice(0, 10));
  }

  const plansOf = new Map<string, PlanStretch[]>();
  for (const p of input.plans) (plansOf.get(p.jobUuid) ?? plansOf.set(p.jobUuid, []).get(p.jobUuid)!).push(p);

  const projects: ProjectLine[] = [];
  const maintenance: MaintLine[] = [];
  const toPlan: ToPlan[] = [];

  /* the site's last service, by its address */
  const lastAt = new Map<string, string>();
  for (const s of input.services) {
    const k = siteKey(s.address);
    if (k && (!lastAt.has(k) || s.day > lastAt.get(k)!)) lastAt.set(k, s.day.slice(0, 10));
  }

  for (const job of [...input.jobs].sort(byNumber)) {
    const plans = plansOf.get(job.uuid) ?? [];
    const halves = bookedDays.get(job.uuid);
    if (job.kind === "project") {
      const bars: PlanBar[] = [];
      for (const p of plans) {
        /* a stretch partly in the year is drawn to the year's edge */
        const from = p.startsOn < halfStarts(first, 0) ? 0 : halfOf(first, p.startsOn);
        const to = p.endsOn > halfEnds(first, HALVES - 1) ? HALVES - 1 : halfOf(first, p.endsOn);
        if (from === null || to === null || to < from) continue;
        bars.push({ id: p.id, stage: p.stage, from, to, startsOn: p.startsOn, endsOn: p.endsOn });
      }
      bars.sort((a, b) => a.from - b.from || a.to - b.to);
      const booked = [...(halves ?? new Map<number, Set<string>>())].map(([h, days]) => ({ h, days: days.size })).sort((a, b) => a.h - b.h);
      if (bars.length === 0 && booked.length === 0) {
        toPlan.push({ job, why: "project" });
        continue;
      }
      projects.push({ job, bars, booked, next: nextOf.get(job.uuid) ?? null });
      continue;
    }

    /* maintenance: one dot, the firmest thing known */
    const lastDone = lastAt.get(siteKey(job.address)) ?? null;
    const next = nextOf.get(job.uuid);
    const nextHalf = next ? halfOf(first, next) : null;
    if (next && nextHalf !== null) {
      maintenance.push({ job, state: "booked", h: nextHalf, day: next, planId: null, lastDone });
      continue;
    }
    const plan = plans[0];
    const planHalf = plan ? halfOf(first, plan.startsOn) : null;
    if (plan && planHalf !== null) {
      maintenance.push({ job, state: "planned", h: planHalf, day: plan.startsOn, planId: plan.id, lastDone });
      continue;
    }
    if (lastDone) {
      const due = yearOn(lastDone);
      const dueHalf = halfOf(first, due);
      if (due < halfStarts(first, 0) || (dueHalf !== null && dueHalf < todayHalf - (todayHalf % 2))) {
        maintenance.push({ job, state: "late", h: 0, day: due, planId: null, lastDone });
        continue;
      }
      if (dueHalf !== null) {
        maintenance.push({ job, state: "due", h: dueHalf, day: due, planId: null, lastDone });
        continue;
      }
    }
    toPlan.push({ job, why: "no-history" });
  }

  /* done this year: a maintenance service in the months shown, already past */
  const done = input.services.filter((s) => s.day <= today && halfOf(first, s.day) !== null);

  const counts = months.map((m) => {
    const inMonth = (l: MaintLine) => Math.floor(l.h / 2) === months.indexOf(m);
    const here = maintenance.filter(inMonth);
    return {
      key: m.key,
      done: done.filter((s) => s.day.startsWith(m.key)).length,
      booked: here.filter((l) => l.state === "booked").length,
      planned: here.filter((l) => l.state === "planned").length,
      due: here.filter((l) => l.state === "due").length,
      late: here.filter((l) => l.state === "late").length,
    };
  });

  /* late first, then by when */
  const order: Record<MaintState, number> = { late: 0, booked: 1, planned: 1, due: 1, done: 2 };
  maintenance.sort((a, b) => order[a.state] - order[b.state] || a.day.localeCompare(b.day) || byNumber(a.job, b.job));

  /* projects: the soonest planned or booked first */
  const firstHalf = (p: ProjectLine) => Math.min(p.bars[0]?.from ?? HALVES, p.booked[0]?.h ?? HALVES);
  projects.sort((a, b) => firstHalf(a) - firstHalf(b) || byNumber(a.job, b.job));

  /* Away: the counted team, a working day at a time */
  const awayBy = new Map<string, Map<number, { days: Set<string>; labels: Map<string, number> }>>();
  for (const a of input.away) {
    const u = a.staffUuid.toLowerCase();
    if (![...input.team.keys()].some((k) => k.toLowerCase() === u)) continue;
    const h = halfOf(first, a.day);
    if (h === null) continue;
    const halves = awayBy.get(u) ?? awayBy.set(u, new Map()).get(u)!;
    const cell = halves.get(h) ?? halves.set(h, { days: new Set(), labels: new Map() }).get(h)!;
    cell.days.add(a.day);
    const word = (a.label ?? "").trim();
    if (word) cell.labels.set(word, (cell.labels.get(word) ?? 0) + 1);
  }
  const mostSaid = (labels: Map<string, number>) => [...labels].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  const away: AwayLine[] = [];
  for (const [uuid, name] of input.team) {
    const halves = awayBy.get(uuid.toLowerCase());
    if (!halves) continue;
    away.push({
      staffUuid: uuid,
      name,
      marks: [...halves].map(([h, c]) => ({ h, days: c.days.size, label: mostSaid(c.labels) })).sort((a, b) => a.h - b.h),
    });
  }

  const shutBy = new Map<number, { days: Set<string>; labels: Map<string, number> }>();
  for (const s of input.shut) {
    const h = halfOf(first, s.day);
    if (h === null) continue;
    const cell = shutBy.get(h) ?? shutBy.set(h, { days: new Set(), labels: new Map() }).get(h)!;
    cell.days.add(s.day);
    const word = (s.label ?? "").trim();
    if (word) cell.labels.set(word, (cell.labels.get(word) ?? 0) + 1);
  }
  const shut = [...shutBy].map(([h, c]) => ({ h, days: c.days.size, label: mostSaid(c.labels) })).sort((a, b) => a.h - b.h);

  /* To plan: the projects first, then the maintenance */
  toPlan.sort((a, b) => Number(a.job.kind !== "project") - Number(b.job.kind !== "project"));

  return { first, today, months, load, projects, maintenance, counts, away, shut, toPlan };
}

/* ── planning a job: what a drop or the form writes ── */

/** The stretch a drop on a half makes: that half alone. */
export const stretchFor = (first: string, h: number) => ({ startsOn: halfStarts(first, h), endsOn: halfEnds(first, h) });

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** A stretch as the form sends it, kept to halves: a start on the 1st or the
    16th, an end on the 15th or the month's last. Null when it isn't days, or
    runs backwards, or is longer than two years. */
export function tidyStretch(startsOn: string, endsOn: string): { startsOn: string; endsOn: string } | null {
  if (!DAY.test(startsOn) || !DAY.test(endsOn)) return null;
  const s = `${startsOn.slice(0, 7)}-${Number(startsOn.slice(8)) <= 15 ? "01" : "16"}`;
  const ek = endsOn.slice(0, 7);
  const e = `${ek}-${Number(endsOn.slice(8)) <= 15 ? "15" : String(lastDayOf(ek)).padStart(2, "0")}`;
  if (e < s) return null;
  const months = (Number(ek.slice(0, 4)) - Number(s.slice(0, 4))) * 12 + Number(ek.slice(5, 7)) - Number(s.slice(5, 7));
  if (months > 24) return null;
  return { startsOn: s, endsOn: e };
}

/** How a stretch says itself: "March", "March to May", "late March to early May". */
export function stretchWords(startsOn: string, endsOn: string): string {
  const full = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const word = (d: string) => full[Number(d.slice(5, 7)) - 1]!;
  const sk = startsOn.slice(0, 7);
  const ek = endsOn.slice(0, 7);
  const wholeStart = startsOn.endsWith("-01");
  const wholeEnd = Number(endsOn.slice(8)) === lastDayOf(ek);
  const startW = wholeStart || (sk === ek && !wholeEnd) ? word(startsOn) : `late ${word(startsOn)}`;
  const endW = wholeEnd ? word(endsOn) : `early ${word(endsOn)}`;
  if (sk === ek) {
    if (wholeStart && wholeEnd) return word(startsOn);
    return wholeStart ? `early ${word(startsOn)}` : `late ${word(startsOn)}`;
  }
  return `${startW} to ${endW}`;
}
