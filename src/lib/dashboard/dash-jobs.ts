import "server-only";

import { supabaseAdmin } from "@/lib/supabase-server";
import { jobHue } from "@/lib/workboard/job-hue";
import type { Hue } from "@/components/parts/state";

/* HOME'S JOBS, AS A ROW NAMES THEM: the number in its colour's box, the
   client, the suburb. One read of ServiceM8's mirror for every job the
   dashboard's lists name, so each list only has to find its jobs. */

export type DashJob = {
  uuid: string;
  number: string | null;
  client: string | null;
  suburb: string | null;
  hue: Hue;
  status: string | null;
  /** ServiceM8's invoice total for the job, dollars; null where it has none. */
  total: number | null;
};

const CHUNK = 100;
const low = (s: string) => s.toLowerCase();

/** Each job by its uuid, lower-cased. A job the mirror doesn't have is left out. */
export async function dashJobs(orgId: string, uuids: readonly string[]): Promise<Map<string, DashJob>> {
  const all = [...new Set(uuids.filter(Boolean).flatMap((u) => [u, low(u)]))];
  const out = new Map<string, DashJob>();
  if (all.length === 0) return out;
  const rows: {
    uuid: string;
    generated_job_id: string | null;
    status: string | null;
    company_uuid: string | null;
    category_uuid: string | null;
    geo_city: string | null;
    total_invoice_amount: number | string | null;
  }[] = [];
  for (let i = 0; i < all.length; i += CHUNK) {
    const { data, error } = await supabaseAdmin
      .from("sm8_jobs")
      .select("uuid, generated_job_id, status, company_uuid, category_uuid, geo_city, total_invoice_amount")
      .eq("org_id", orgId)
      .in("uuid", all.slice(i, i + CHUNK));
    if (error) throw new Error(error.message);
    rows.push(...((data ?? []) as typeof rows));
  }
  const companies = [...new Set(rows.map((r) => r.company_uuid).filter((x): x is string => !!x))];
  const categories = [...new Set(rows.map((r) => r.category_uuid).filter((x): x is string => !!x))];
  const [names, kinds] = await Promise.all([
    companies.length ? supabaseAdmin.from("sm8_companies").select("uuid, name").eq("org_id", orgId).in("uuid", companies) : { data: [] },
    categories.length ? supabaseAdmin.from("sm8_categories").select("uuid, colour").eq("org_id", orgId).in("uuid", categories) : { data: [] },
  ]);
  const nameOf = new Map(((names.data ?? []) as { uuid: string; name: string | null }[]).map((c) => [c.uuid, c.name]));
  const colourOf = new Map(((kinds.data ?? []) as { uuid: string; colour: string | null }[]).map((c) => [c.uuid, c.colour]));
  for (const r of rows) {
    const total = r.total_invoice_amount == null ? null : Number(r.total_invoice_amount);
    out.set(low(r.uuid), {
      uuid: r.uuid,
      number: r.generated_job_id,
      client: r.company_uuid ? (nameOf.get(r.company_uuid)?.trim() || null) : null,
      suburb: r.geo_city?.trim() || null,
      hue: jobHue(r.category_uuid ? colourOf.get(r.category_uuid) : null, r.status),
      status: r.status,
      total: total != null && Number.isFinite(total) && total > 0 ? total : null,
    });
  }
  return out;
}
