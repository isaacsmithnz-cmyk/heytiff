import "server-only";
import { supabaseAdmin } from "@/lib/supabase-server";
import { readAnalyticsSettings, readCategories } from "@/lib/analytics/analytics-query";
import { roleOf } from "@/lib/analytics/settings";
import type { VehicleRecord } from "@/components/rate-calculator/engine";
import { rosterForRateCalc } from "./rate-roster";
import { buildRateInputs, fleetVehicle, jobTimeWindow, type JobRole, type JobStretch, type PaidDay, type RateInputs } from "./rate-inputs";

/* The reads behind rate-inputs.ts: the team (rate-roster.ts), Time & Pay's
   paid hours, ServiceM8's job time with each job's category, and Fleet's
   vans with their drivers. Wage data: the caller holds `financials`. Every
   read that fails is logged and reads as nothing, so the calculator still
   opens on what it has. */

const PAGE = 1000;

async function pages<T>(read: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>, what: string): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await read(from, from + PAGE - 1);
    if (error) { console.error(`[rate-inputs] ${what}:`, error.message); return out; }
    const got = (data ?? []) as T[];
    out.push(...got);
    if (got.length < PAGE) return out;
  }
}

const roleFor = (r: string): JobRole => (r === "install" ? "install" : r === "service" || r === "maintenance" ? "service" : r === "warranty" ? "warranty" : r === "not_job" ? "not_job" : "other");

export type RateCalcInputs = RateInputs & { vehicles: VehicleRecord[]; window: { from: string; to: string } };

export async function loadRateCalcInputs(orgId: string, today = new Date().toISOString().slice(0, 10)): Promise<RateCalcInputs> {
  const window = jobTimeWindow(today);
  const [roster, paid, links, acts, cats, analytics, fleet] = await Promise.all([
    rosterForRateCalc(orgId),
    pages<{ staff_profile_id: string; work_date: string; hours: number | null }>((a, b) => supabaseAdmin
      .from("time_entries").select("staff_profile_id, work_date, hours")
      .eq("org_id", orgId).eq("kind", "work").gte("work_date", window.from).lte("work_date", window.to)
      .order("id").range(a, b), "paid hours"),
    pages<{ staff_profile_id: string; remote_id: string }>((a, b) => supabaseAdmin
      .from("integration_links").select("staff_profile_id, remote_id")
      .eq("org_id", orgId).eq("provider", "servicem8").eq("kind", "staff").order("id").range(a, b), "staff links"),
    pages<{ staff_uuid: string; job_uuid: string; start_date: string; end_date: string }>((a, b) => supabaseAdmin
      .from("sm8_job_activities").select("staff_uuid, job_uuid, start_date, end_date")
      .eq("org_id", orgId).eq("active", 1).eq("activity_was_scheduled", 0)
      .gte("start_date", `${window.from} 00:00:00`).lte("start_date", `${window.to} 23:59:59`)
      .order("uuid").range(a, b), "job time"),
    readCategories(orgId),
    readAnalyticsSettings(orgId),
    pages<{ id: string; name: string | null; plate: string | null; make: string | null; model: string | null; assigned_to: string | null }>((a, b) => supabaseAdmin
      .from("vehicles").select("id, name, plate, make, model, assigned_to")
      .eq("org_id", orgId).eq("status", "active").eq("motorised", true).order("name").range(a, b), "vans"),
  ]);

  // each job's category, two hundred jobs to a read
  const jobIds = [...new Set(acts.map(a => a.job_uuid))];
  const jobCat = new Map<string, string | null>();
  for (let i = 0; i < jobIds.length; i += 200) {
    const { data, error } = await supabaseAdmin.from("sm8_jobs").select("uuid, category_uuid").eq("org_id", orgId).in("uuid", jobIds.slice(i, i + 200));
    if (error) { console.error("[rate-inputs] job categories:", error.message); break; }
    for (const j of (data ?? []) as { uuid: string; category_uuid: string | null }[]) jobCat.set(j.uuid, j.category_uuid);
  }
  const catName = new Map(cats.map(c => [c.uuid, c.name]));
  const staffOf = new Map(links.map(l => [l.remote_id, String(l.staff_profile_id)]));

  const stretches: JobStretch[] = [];
  for (const a of acts) {
    const staffId = staffOf.get(a.staff_uuid);
    if (!staffId || !a.start_date || !a.end_date) continue;
    const cat = jobCat.get(a.job_uuid) ?? null;
    stretches.push({ staffId, role: roleFor(roleOf(analytics.settings, cat, cat ? catName.get(cat) ?? null : null)), start: a.start_date, end: a.end_date });
  }
  const paidDays: PaidDay[] = paid.map(p => ({ staffId: String(p.staff_profile_id), date: p.work_date, hours: Number(p.hours) || 0 }));

  return { ...buildRateInputs(roster, paidDays, stretches), vehicles: fleet.map(fleetVehicle), window };
}
