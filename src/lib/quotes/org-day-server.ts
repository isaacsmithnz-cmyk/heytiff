import "server-only";
import { supabaseAdmin } from "@/lib/supabase-server";
import { hydrateState, runEngine } from "@/components/rate-calculator/state";
import { rosterForRateCalc } from "@/lib/staff/rate-roster";
import { getPaySettings } from "@/lib/timepay/query";
import { orgDayOf, type CalcDay, type OrgDay } from "./org-day";
import { readQuoteSettings } from "./settings-query";

/* The business's day, read from its own settings: the Quoting page's rate
   and hours, else its Rate Calculator's (org-day.ts says the rule). Service
   role; callers gate on `financials` before showing a rate. */

/** What the business's Rate Calculator says; null when it has none. */
export async function readCalcDay(orgId: string): Promise<CalcDay | null> {
  /* The calculator's saved row holds no people: the page feeds them in
     from the team list on every load, and pay settings' super rate over
     the row's. Quotes ran the engine on the row alone, so a business on
     Detailed got no rate at all, and on Simple lost every van a driver's
     split priced (Isaac, 29 November 2026, "Fix the engine first"). Read
     the same three things the page reads. */
  const [{ data, error }, roster, pay] = await Promise.all([
    supabaseAdmin.from("rate_calc_state").select("state").eq("org_id", orgId).maybeSingle(),
    rosterForRateCalc(orgId),
    getPaySettings(orgId).catch(() => null),
  ]);
  if (error || !data) return null;
  const saved = hydrateState((data as { state: unknown }).state);
  const superPct = pay?.settings.superPct;
  const s = {
    ...saved,
    staff: roster,
    settings: superPct != null ? { ...saved.settings, super_pct: superPct } : saved.settings,
  };
  const charged = s.currentRates.install;
  const run = runEngine(s);
  // a service-only business has only a service rate, and quotes it
  const rec = run.ready ? (run.calc.recInst ?? run.calc.recSvc) : null;
  const hours = s.settings.working_hours;
  return {
    chargedCents: typeof charged === "number" && charged > 0 ? Math.round(charged * 100) : null,
    recommendedCents: typeof rec === "number" && rec > 0 ? Math.round(rec * 100) : null,
    workingHours: typeof hours === "number" && hours > 0 ? hours : null,
  };
}

export async function readOrgDay(orgId: string): Promise<OrgDay> {
  const [settings, calc] = await Promise.all([readQuoteSettings(orgId), readCalcDay(orgId)]);
  return orgDayOf(settings, calc);
}
