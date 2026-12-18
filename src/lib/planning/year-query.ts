import "server-only";

/* PLANNING'S READ (lib/planning/year.ts is the pure half). The jobs and
   their bookings are ServiceM8's, read from the mirror; which categories are
   projects and which maintenance is the business's (Analytics' category
   roles, else read from the names); the months planned are job_months'. A
   business whose table isn't there yet gets the year with nothing planned,
   and `ready` says so, so the page can say why a drop didn't stay. */

import { supabaseAdmin } from "@/lib/supabase-server";
import { getSm8Timezone } from "@/lib/workboard/query";
import { todayInZone } from "@/lib/workboard/dates";
import { jobHue } from "@/lib/workboard/job-hue";
import { readAnalyticsSettings } from "@/lib/analytics/analytics-query";
import { roleOf } from "@/lib/analytics/settings";
import { loadCapacityWindow } from "@/lib/workboard/capacity-query";
import { capacityWindow, daysFrom, daysBetweenISO, isWorkingDayISO } from "@/lib/workboard/capacity";
import { readAvailabilitySpan } from "@/lib/workboard/schedule-query";
import { availabilityOnDay } from "@/lib/workboard/away";
import { teamDay } from "@/lib/schedule/month-team";
import { awayOnDay, withRegular } from "@/lib/team/regular-days-off";
import { readRegularDaysOff, sm8StaffByProfile } from "@/lib/team/regular-days-off-query";
import {
  buildYear,
  yearSpan,
  type AwayDay,
  type PlanBooking,
  type PlanJob,
  type PlanKind,
  type PlanStretch,
  type ServiceDone,
  type ShutDay,
  type YearPlan,
} from "./year";
import { kindOfCategory } from "./year-kind";

const NO_TABLE = new Set(["42P01", "PGRST205"]);
/** how far back a site's last service is looked for */
const HISTORY_YEARS = 3;

export type PlanningYear = YearPlan & {
  /** job_months could be read: false until its migration is applied */
  ready: boolean;
  /** the categories the year reads, by kind, to say on the page */
  categories: { project: string[]; maintenance: string[] };
};

async function chunked<T>(ids: readonly string[], read: (part: string[]) => PromiseLike<{ data: unknown; error: unknown }>): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; i < ids.length; i += 150) {
    const { data, error } = await read(ids.slice(i, i + 150));
    if (error) {
      console.error("[planning] a read failed:", error);
      continue;
    }
    out.push(...((data ?? []) as T[]));
  }
  return out;
}

export async function loadPlanningYear(orgId: string): Promise<PlanningYear> {
  const zone = await getSm8Timezone(orgId);
  const today = todayInZone(zone);
  const first = today.slice(0, 7);
  const span = yearSpan(first);
  const dayCount = daysBetweenISO(span.from, span.to) + 1;

  const [{ settings }, { data: cats }] = await Promise.all([
    readAnalyticsSettings(orgId),
    supabaseAdmin.from("sm8_categories").select("uuid, name, colour").eq("org_id", orgId),
  ]);
  const kindOf = new Map<string, PlanKind>();
  const colourOf = new Map<string, string | null>();
  const nameOf = new Map<string, string>();
  const categories = { project: [] as string[], maintenance: [] as string[] };
  for (const c of (cats ?? []) as { uuid: string; name: string | null; colour: string | null }[]) {
    const kind = kindOfCategory(roleOf(settings, c.uuid, c.name), c.name);
    colourOf.set(c.uuid, c.colour);
    nameOf.set(c.uuid, (c.name ?? "").trim());
    if (!kind) continue;
    kindOf.set(c.uuid, kind);
    categories[kind].push((c.name ?? "").trim());
  }
  const catIds = [...kindOf.keys()];
  const maintIds = catIds.filter((id) => kindOf.get(id) === "maintenance");

  const historyFloor = `${Number(today.slice(0, 4)) - HISTORY_YEARS}${today.slice(4)}`;
  type JobRow = {
    uuid: string;
    generated_job_id: string | null;
    job_number: number | null;
    status: string | null;
    company_uuid: string | null;
    job_address: string | null;
    geo_city: string | null;
    category_uuid: string | null;
    work_order_date: string | null;
    date: string | null;
  };
  const [{ data: openRows }, { data: doneRows }, planRead, capacity, rows, rules, links] = await Promise.all([
    catIds.length
      ? supabaseAdmin
          .from("sm8_jobs")
          .select("uuid, generated_job_id, job_number, status, company_uuid, job_address, geo_city, category_uuid, work_order_date, date")
          .eq("org_id", orgId)
          .eq("active", 1)
          .eq("status", "Work Order")
          .in("category_uuid", catIds)
      : Promise.resolve({ data: [] }),
    maintIds.length
      ? supabaseAdmin
          .from("sm8_jobs")
          .select("job_address, completion_date")
          .eq("org_id", orgId)
          .eq("active", 1)
          .eq("status", "Completed")
          .in("category_uuid", maintIds)
          .gte("completion_date", historyFloor)
      : Promise.resolve({ data: [] }),
    supabaseAdmin
      .from("job_months")
      .select("id, job_remote_id, stage, starts_on, ends_on")
      .eq("org_id", orgId)
      .lte("starts_on", span.to)
      .gte("ends_on", historyFloor),
    loadCapacityWindow(orgId, span.from, dayCount),
    readAvailabilitySpan(orgId, span.from, span.to),
    readRegularDaysOff(orgId),
    sm8StaffByProfile(orgId),
  ]);

  const open = (openRows ?? []) as JobRow[];
  const companyIds = [...new Set(open.map((j) => j.company_uuid).filter((c): c is string => !!c))];
  const jobIds = open.map((j) => j.uuid);
  const [companies, acts] = await Promise.all([
    chunked<{ uuid: string; name: string | null }>(companyIds, (part) =>
      supabaseAdmin.from("sm8_companies").select("uuid, name").eq("org_id", orgId).in("uuid", part)
    ),
    chunked<{ job_uuid: string; start_date: string | null; end_date: string | null }>(jobIds, (part) =>
      supabaseAdmin
        .from("sm8_job_activities")
        .select("job_uuid, start_date, end_date")
        .eq("org_id", orgId)
        .eq("active", 1)
        .eq("activity_was_scheduled", 1)
        .gte("start_date", `${span.from} 00:00:00`)
        .in("job_uuid", part)
    ),
  ]);
  const clientOf = new Map(companies.map((c) => [c.uuid, (c.name ?? "").trim()]));

  const jobs: PlanJob[] = open.map((j) => ({
    uuid: j.uuid,
    number: j.generated_job_id ?? (j.job_number !== null ? String(j.job_number) : null),
    client: (j.company_uuid && clientOf.get(j.company_uuid)) || "A client",
    suburb: (j.geo_city ?? "").trim() || null,
    hue: jobHue(j.category_uuid ? colourOf.get(j.category_uuid) : null, j.status),
    kind: kindOf.get(j.category_uuid ?? "")!,
    category: j.category_uuid ? nameOf.get(j.category_uuid) ?? null : null,
    address: j.job_address,
    wonOn: (j.work_order_date || j.date || "").slice(0, 10) || null,
  }));

  const bookings: PlanBooking[] = acts
    .filter((a) => a.start_date)
    .map((a) => ({ jobUuid: a.job_uuid, day: a.start_date!.slice(0, 10), minutes: 0 }));

  const ready = !planRead.error;
  if (planRead.error && !NO_TABLE.has((planRead.error as { code?: string }).code ?? "")) console.error("[planning] couldn't read job_months:", planRead.error);
  const plans: PlanStretch[] = ((planRead.data ?? []) as { id: string; job_remote_id: string; stage: string | null; starts_on: string; ends_on: string }[]).map(
    (p) => ({ id: p.id, jobUuid: p.job_remote_id, stage: p.stage, startsOn: p.starts_on, endsOn: p.ends_on })
  );

  const services: ServiceDone[] = ((doneRows ?? []) as { job_address: string | null; completion_date: string | null }[])
    .filter((r) => r.job_address && r.completion_date)
    .map((r) => ({ address: r.job_address!, day: r.completion_date!.slice(0, 10) }));

  /* who's off and the shut days, a day at a time, as the Schedule's Month
     reads them; the year's Away is ServiceM8's own time off on a working day
     (regular days off, a TAFE Tuesday, would fill every half) */
  const days = daysFrom(span.from, dayCount);
  const names = new Map<string, string>();
  for (const a of capacity.allocation) if (a.name) names.set(a.staffUuid.toLowerCase(), a.name);
  const away: AwayDay[] = [];
  const shut: ShutDay[] = [];
  const team = days.map((d) => {
    const placed = rows ? availabilityOnDay(rows, d) : { away: [], closed: [] };
    if (isWorkingDayISO(d)) for (const a of placed.away) away.push({ staffUuid: a.staffUuid, day: d, label: a.name });
    for (const c of placed.closed) shut.push({ day: d, label: c.name, kind: c.kind });
    return teamDay({ dayISO: d, away: withRegular(placed.away, awayOnDay(rules, d, links)), closed: placed.closed, names, events: [], notices: [] });
  });
  const byDay = new Map(team.map((t) => [t.dayISO, t]));
  const load = capacityWindow({
    days,
    activities: capacity.activities,
    allocation: capacity.allocation,
    offMinutes: (d, u) => byDay.get(d)?.off.find((o) => o.staffUuid.toLowerCase() === u.toLowerCase())?.minutes ?? 0,
    closed: new Set(team.filter((t) => t.holiday).map((t) => t.dayISO)),
  });

  const counted = new Map(capacity.allocation.filter((a) => a.included).map((a) => [a.staffUuid, a.name] as const));

  const year = buildYear({ today, first, jobs, bookings, plans, services, load, away, shut, team: counted });
  return { ...year, ready, categories };
}
