/**
 * @jest-environment node
 */
jest.mock("server-only", () => ({}));
let stored: unknown = null;
jest.mock("@/lib/supabase-server", () => ({
  supabaseAdmin: {
    from: () => {
      const q: Record<string, unknown> = {};
      q.select = () => q;
      q.eq = () => q;
      q.maybeSingle = async () => ({ data: stored === null ? null : { state: stored }, error: null });
      return q;
    },
  },
}));
let team: unknown[] = [];
jest.mock("@/lib/staff/rate-inputs-server", () => ({ loadRateCalcInputs: async () => ({ staff: team, timesheets: {}, vehicles: [], jobTime: { paid: 0, install: 0, service: 0, warranty: 0 } }) }));
jest.mock("@/lib/timepay/query", () => ({ getPaySettings: async () => ({ settings: { superPct: 12 }, configured: true }) }));

import { readCalcDay } from "../org-day-server";

/* What the business's own Rate Calculator says, or nothing — never ours. */
describe("the Rate Calculator's day", () => {
  beforeEach(() => { team = []; });

  it("is the rate the business charges and its working hours", async () => {
    stored = { currentRates: { install: 140, service: 160 }, settings: { working_hours: 7.5 } };
    expect(await readCalcDay("org-x")).toMatchObject({ chargedCents: 14000, workingHours: 7.5 });
  });

  it("is nothing for a business with no Rate Calculator", async () => {
    stored = null;
    expect(await readCalcDay("org-new")).toBeNull();
  });

  /* The saved row holds no people; the page reads them from the team list,
     and so must quotes, or Detailed gives them no rate at all. */
  it("prices the team list, the way the calculator's page does", async () => {
    stored = {
      mode: { staff: "Detailed", business: "Detailed", vehicles: "Detailed" },
      businessCosts: [{ name: "Rent", amount: 30_000, allocated_to: "shared" }],
      settings: { working_hours: 8 },
    };
    team = [{ id: "a", name: "A", hourly_wage: 45, employment_type: "Full time", contracted_hours_per_week: 38, install_pct: 100, service_pct: 0, admin_pct: 0 }];
    const day = await readCalcDay("org-x");
    expect(day?.recommendedCents).toBeGreaterThan(0);
  });
});
