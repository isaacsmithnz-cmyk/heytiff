import "server-only";
import { supabaseAdmin } from "@/lib/supabase-server";
import { hydrateState, liveState, runEngine } from "@/components/rate-calculator/state";
import { loadRateCalcInputs } from "@/lib/staff/rate-inputs-server";
import { getPaySettings } from "@/lib/timepay/query";
import { orgDayOf, type CalcDay, type OrgDay } from "./org-day";
import { readQuoteSettings } from "./settings-query";

/* The business's day, read from its own settings: the Quoting page's rate
   and hours, else its Rate Calculator's (org-day.ts says the rule). Service
   role; callers gate on `financials` before showing a rate. */

/** What the business's Rate Calculator says; null when it has none. */
export async function readCalcDay(orgId: string): Promise<CalcDay | null> {
  /* The calculator's saved row holds no people, timesheets or vans: the
     page lays them over it live on every load, with pay settings' super
     rate (state.ts liveState). Quotes once ran the engine on the row alone
     and got no rate, or lost the vans (Isaac, 29 November 2026, "Fix the
     engine first"), so they read it exactly as the page does. */
  const [{ data, error }, inputs, pay] = await Promise.all([
    supabaseAdmin.from("rate_calc_state").select("state").eq("org_id", orgId).maybeSingle(),
    loadRateCalcInputs(orgId),
    getPaySettings(orgId).catch(() => null),
  ]);
  if (error || !data) return null;
  const s = liveState(hydrateState((data as { state: unknown }).state), inputs, pay?.settings.superPct ?? null);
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
  /* Quoting's own rate and hours win (org-day.ts), and the calculator's
     answer reads the team's job time: so it's only read when it can count. */
  const settings = await readQuoteSettings(orgId);
  if (settings.chargeOutCents && settings.dayHours) return orgDayOf(settings, null);
  const calc = await readCalcDay(orgId);
  return orgDayOf(settings, calc);
}
