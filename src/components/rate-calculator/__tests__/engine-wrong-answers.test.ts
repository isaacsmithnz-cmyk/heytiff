/**
 * The engine's wrong answers found on 29 November 2026, each pinned with
 * the numbers that showed it (Isaac: "Mock it, check engine for bugs or
 * incorrect answers", then "Fix the engine first").
 */
import { calculate, healthStatus, unpricedWhy, type EngineData, type StaffMember, type VehicleRecord } from "../engine";
import { emptyState, runEngine, type RateCalcState } from "../state";

const settings = { state: "NSW", super_pct: 12, workers_comp_pct: 2.5, payroll_tax_enabled: false, payroll_tax_threshold: 1_200_000, payroll_tax_rate: 5.45, working_weeks: 46, working_hours: 8 };
const risk = { warranty: 3, defect: 2, callback: 4, diagnostic: 3 };
const profit = { margin: 20, costIncrease: 3 };

const tech = (id: string, over: Partial<StaffMember> = {}): StaffMember => ({
  id, name: id, hourly_wage: 45, employment_type: "Full time", contracted_hours_per_week: 38,
  install_pct: 70, service_pct: 30, admin_pct: 0, ...over,
});
const base = (over: Partial<EngineData> = {}): EngineData => ({
  staff: [tech("a"), tech("b")],
  businessCosts: [{ name: "Rent", amount: 60_000, allocated_to: "shared" }],
  risk, profit, settings, ...over,
});

describe("someone with no wage", () => {
  it("is left out of the price, hours and all, and named", () => {
    const without = calculate(base());
    const withGap = calculate(base({ staff: [tech("a"), tech("b"), tech("c", { hourly_wage: 0 })] }));
    expect(withGap.recInst).toBeCloseTo(without.recInst!, 6);
    expect(withGap.recSvc).toBeCloseTo(without.recSvc!, 6);
    expect(withGap.effInst).toBeCloseTo(without.effInst, 6);
    expect(withGap.unpriced).toEqual([{ id: "c", name: "c", why: "No wage" }]);
  });

  it("says what's missing", () => {
    expect(unpricedWhy(tech("x", { hourly_wage: 0 }))).toBe("No wage");
    expect(unpricedWhy(tech("x", { install_pct: 0, service_pct: 0, admin_pct: 0 }))).toBe("No split");
    expect(unpricedWhy(tech("x", { install_pct: 60, service_pct: 20, admin_pct: 0 }))).toBe("Split adds to 80%");
    expect(unpricedWhy(tech("x"))).toBeNull();
  });

  it("drives a van that then follows the team's time", () => {
    const vans: VehicleRecord[] = [{ vehicle_id: "v", assigned_driver_id: "c", simpleTotal: 20_000 }];
    const r = calculate(base({ staff: [tech("a"), tech("c", { hourly_wage: 0 })], vehicles: vans }));
    expect(r.instVehicle + r.svcVehicle + r.adminVehicle).toBeCloseTo(20_000, 6);
    expect(r.instVehicle).toBeCloseTo(14_000, 6);
  });
});

describe("vans with no driver", () => {
  const vans: VehicleRecord[] = [
    { vehicle_id: "v1", simpleTotal: 20_000 },
    { vehicle_id: "v2", simpleTotal: 10_000 },
  ];

  it("are priced on the team's time, one by one", () => {
    const r = calculate(base({ vehicles: vans }));
    expect(r.instVehicle + r.svcVehicle + r.adminVehicle).toBeCloseTo(30_000, 6);
    expect(r.instVehicle).toBeCloseTo(21_000, 6);
  });

  it("keep a fleet given as one total", () => {
    const r = calculate(base({ vehicles: vans, simpleVehicleData: { months: [], annual: 24_000 } }));
    expect(r.instVehicle + r.svcVehicle + r.adminVehicle).toBeCloseTo(24_000, 6);
  });

  it("match a driver whose id is a number on the van", () => {
    const r = calculate(base({ staff: [tech("7", { install_pct: 0, service_pct: 100 })], vehicles: [{ vehicle_id: "v", assigned_driver_id: 7, simpleTotal: 9_000 }] }));
    expect(r.svcVehicle).toBeCloseTo(9_000, 6);
  });
});

describe("overheads tagged install or service", () => {
  const costs = [
    { name: "Rent", amount: 40_000, allocated_to: "shared" },
    { name: "Service software", amount: 12_000, allocated_to: "service" },
  ];

  it("go to their side under Simple wages", () => {
    const simpleLabourData = { months: [20_000, 20_000, 20_000], install_pct: 60, service_pct: 40, admin_pct: 0, staff_count: 3, billable_pct: 75 };
    const tagged = calculate(base({ businessCosts: costs, simpleLabourData }));
    const shared = calculate(base({ businessCosts: [{ name: "Rent", amount: 40_000, allocated_to: "shared" }], simpleLabourData }));
    expect(tagged.totalInst).toBeCloseTo(shared.totalInst, 6);
    expect(tagged.totalSvc - shared.totalSvc).toBeCloseTo(12_000, 6);
  });

  it("aren't counted again on top of Simple's three months", () => {
    const simpleBusinessData = { months: [5_000, 5_000, 5_000] };
    const r = calculate(base({ businessCosts: costs, simpleBusinessData }));
    expect(r.directInst + r.directSvc).toBe(0);
    expect(r.enteredBiz).toBeCloseTo(60_000, 6);
    expect(r.pool).toBeCloseTo(60_000, 6);
  });
});

describe("Simple wages' headcount", () => {
  it("starts at the team, not at one", () => {
    expect(emptyState().simpleLabour.staff_count).toBe(0);
    const simpleLabourData = { months: [60_000, 60_000, 60_000], install_pct: 70, service_pct: 30, admin_pct: 0, staff_count: 0, billable_pct: 75 };
    const team = Array.from({ length: 10 }, (_, i) => tech(`p${i}`));
    const r = calculate(base({ staff: team, simpleLabourData }));
    expect(r.totalAnnualPaid).toBe(10 * 38 * 46);
    expect(r.recInst!).toBeLessThan(200);
  });
});

describe("a service-only business", () => {
  const state = (): RateCalcState => ({
    ...emptyState(),
    staff: [tech("s", { install_pct: 0, service_pct: 100 })],
    mode: { staff: "Detailed", business: "Detailed", vehicles: "Detailed" },
    businessCosts: [{ name: "Rent", amount: 30_000, allocated_to: "shared" }],
    settings: { ...emptyState().settings, ...settings },
  });

  it("is ready with a service rate alone", () => {
    const run = runEngine(state());
    expect(run.calc.recInst).toBeNull();
    expect(run.calc.recSvc).toBeGreaterThan(0);
    expect(run.ready).toBe(true);
  });

  it("is judged on that rate", () => {
    const calc = runEngine(state()).calc;
    expect(healthStatus(calc, {}).status).toBe("Set Your Rates");
    expect(healthStatus(calc, { service: calc.recSvc! + 10 }).status).toBe("Healthy");
  });

  it("has a full day on site", () => {
    const calc = runEngine(state()).calc;
    expect(calc.daily).toBeCloseTo(calc.recSvc! * 8, 6);
  });
});

describe("a full day on site", () => {
  it("is blank when the hourly rate is too high to show", () => {
    const r = calculate(base({ staff: [tech("a", { contracted_hours_per_week: 2 })], businessCosts: [{ name: "Rent", amount: 900_000, allocated_to: "shared" }] }));
    expect(r.recInst).toBeNull();
    expect(r.daily).toBeNull();
  });
});
