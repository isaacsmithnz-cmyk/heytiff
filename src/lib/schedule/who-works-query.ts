import "server-only";

import { supabaseAdmin } from "@/lib/supabase-server";
import { getPaySettings } from "@/lib/timepay/query";
import { worksAs, type WorksAs } from "./who-works";

/* Who works, read: each ServiceM8 person linked to a HeyTiff person, by
   ServiceM8 uuid (lower case), as their page makes them (lib/schedule/
   who-works). The unlinked aren't in it. A read that fails answers with
   nothing, so the Schedule falls back to its switch rather than hiding the
   team. */

const low = (v: string | null | undefined) => (v ?? "").trim().toLowerCase();

export async function readWhoWorks(orgId: string): Promise<Map<string, WorksAs>> {
  try {
    const [{ data: links, error: linkError }, { data: people, error: peopleError }, pay] = await Promise.all([
      supabaseAdmin.from("integration_links").select("staff_profile_id, remote_id").eq("org_id", orgId).eq("provider", "servicem8").eq("kind", "staff"),
      supabaseAdmin.from("staff_profiles").select("id, status, employment_type, work_days").eq("org_id", orgId),
      getPaySettings(orgId).catch(() => null),
    ]);
    if (linkError || peopleError) return new Map();
    const businessDays = pay?.settings.workDays ?? [0, 1, 2, 3, 4];
    const byId = new Map(((people ?? []) as { id: string; status: string | null; employment_type: string | null; work_days: unknown }[]).map((p) => [String(p.id), p]));
    const out = new Map<string, WorksAs>();
    for (const l of (links ?? []) as { staff_profile_id: string | null; remote_id: string | null }[]) {
      const p = l.staff_profile_id ? byId.get(String(l.staff_profile_id)) : undefined;
      if (p && l.remote_id) out.set(low(l.remote_id), worksAs(p, businessDays));
    }
    return out;
  } catch {
    return new Map();
  }
}

/** The ServiceM8 people switched on to count (schedule_capacity_staff), lower case. */
export async function readCountedSwitch(orgId: string): Promise<Set<string>> {
  try {
    const { data, error } = await supabaseAdmin.from("schedule_capacity_staff").select("sm8_staff_uuid").eq("org_id", orgId).eq("included", true);
    if (error) return new Set();
    return new Set(((data ?? []) as { sm8_staff_uuid: string }[]).map((r) => low(r.sm8_staff_uuid)));
  } catch {
    return new Set();
  }
}
