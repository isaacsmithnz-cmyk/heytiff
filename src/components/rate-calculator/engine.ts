/**
 * HVAC Charge-Out Rate Calculator — Calculation Engine
 * ────────────────────────────────────────────────────────────────────────
 * Pure logic, no UI. Takes the calculator's data and returns every output.
 *
 * This is the single source of truth for all numbers. The UI never
 * calculates anything itself — it only displays what this returns.
 *
 * All money values are annual dollars unless suffixed _hr (per hour) or
 * _wk (per week). All rates are EX-GST.
 *
 * Produces two charge-out rates: Install and Service.
 * Admin is overhead — it never produces a rate; it flows into the
 * business costs pool.
 */

// ─── Types ──────────────────────────────────────────────────────────────

/* The roster's vocabulary is the one that wins, and it now lives in
   `lib/staff/employment.ts` — Time & Pay needs the same classification to
   decide whose week gets filled in for them, and two modules matching on
   "casual" independently is how one screen ends up presuming a week the other
   calls manual. Re-exported here so every existing import of the engine keeps
   working; the engine still never string-matches a label directly. */
export {
  classifyEmployment,
  type EmploymentClass,
  type EmploymentType,
} from "@/lib/staff/employment";
import { classifyEmployment, type EmploymentType } from "@/lib/staff/employment";

export interface StaffMember {
  id: number | string;
  name: string;
  role?: string;
  hourly_wage: number;
  employment_type?: EmploymentType | string;
  contracted_hours_per_week?: number;
  install_pct?: number;
  service_pct?: number;
  admin_pct?: number;
  super_override?: number | null;
  workers_comp_override?: number | null;
  payroll_complete?: boolean;
  /** where install, service and admin came from: their ServiceM8 job time, or their Team card */
  split_from?: "servicem8" | "card";
}

export interface TimesheetEntry {
  week_ending_date?: string;
  standard_hours?: number;
  overtime_1_hours?: number;
  overtime_2_hours?: number;
  job_type?: "Install" | "Service" | "Non-Billable" | string;
}

export interface VehicleCosts {
  replacement_value?: number;
  resale_value?: number;
  cycle_years?: number;
  fuel_per_week?: number;
  insurance?: number;
  rego?: number;
  servicing?: number;
  tolls?: number;
  fitout?: number;
}

export interface VehicleRecord {
  vehicle_id: string;
  vehicle_name?: string;
  rego_number?: string;
  assigned_driver_id?: number | string | null;
  allocation?: "Install" | "Service" | string;
  costs?: VehicleCosts;
  simpleTotal?: number | null;
}

export interface BusinessCost {
  name: string;
  amount: number;
  allocated_to: "shared" | "install" | "service" | string;
}

export interface RiskSettings {
  warranty: number;
  defect: number;
  callback: number;
  diagnostic: number;
}

export interface ProfitSettings {
  margin: number;
  costIncrease: number;
}

export interface Multipliers {
  afterHours: number;
  emergency: number;
}

export interface CalcSettings {
  state?: string;
  super_pct?: number;
  workers_comp_pct?: number;
  payroll_tax_enabled?: boolean;
  payroll_tax_threshold?: number;
  payroll_tax_rate?: number;
  payroll_tax_fy?: string;
  working_weeks?: number;
  /** hours in a full day on site; unset until the business sets it */
  working_hours?: number | null;
  annual_cost_increase_pct?: number;
  review_reminder_months?: number;
}

export interface SimpleLabourData {
  months: number[];
  install_pct?: number;
  service_pct?: number;
  admin_pct?: number;
  staff_count?: number;
  billable_pct?: number;
}

export interface SimpleBusinessData {
  months: number[];
}

export interface SimpleVehicleData {
  months: number[];
  /** A fleet figure that is ALREADY a year, bypassing the three-month boxes.

      Xero reports a window, not three months, so annualising it through
      `months` would mean writing a twelfth into each box and multiplying back
      — arithmetic that happens to work and reads like a trick. Set this
      instead and it wins. */
  annual?: number;
}

/** The fleet's annual running cost from whichever way it was given, or null
    when it wasn't given at all.

    One implementation because two places in `calculate` need it and they must
    never disagree — the early simple-labour return had its own copy of the
    month arithmetic, which is exactly how two paths drift. */
export function fleetAnnualFrom(sv: SimpleVehicleData): number | null {
  if (typeof sv.annual === "number" && Number.isFinite(sv.annual) && sv.annual > 0) {
    return sv.annual;
  }
  const months = (sv.months || []).filter(m => m > 0);
  if (months.length === 0) return null;
  return (months.reduce((a, b) => a + b, 0) / months.length) * 12;
}

export interface EngineData {
  staff?: StaffMember[];
  timesheets?: Record<string | number, TimesheetEntry[]>;
  vehicles?: VehicleRecord[];
  businessCosts?: BusinessCost[];
  risk?: RiskSettings;
  profit?: ProfitSettings;
  multipliers?: Multipliers;
  settings?: CalcSettings;
  simpleLabourData?: SimpleLabourData | null;
  simpleBusinessData?: SimpleBusinessData | null;
  simpleVehicleData?: SimpleVehicleData | null;
  /** The share of paid hours that is billed, typed by the owner (0 to 100).
      When set it decides billable time; the check-ins only split it between
      install and service. Unset, the check-ins decide it, as before. */
  billablePct?: number | null;
}

export interface Confidence {
  label: string;
  level: "low" | "building" | "reliable" | "high";
}

export interface StaffCostBreakdown {
  id: number | string;
  name: string;
  annualCost: number;
  base: number;
  burden: number;
  leaveLoading: number;
  weeksSubmitted: number;
  burdenPct: number;
  taxableWages: number;
}

/** Someone on the team the engine can't price, and what's missing. */
export interface UnpricedPerson {
  id: number | string;
  name: string;
  why: string;
}

/** What stops a person being priced, or null when they can be.

    A person with no wage used to be priced anyway: their contracted hours
    joined the billable hours while their cost was $0, so every one of them
    pulled the rate down and the page still said it was ready (Isaac, 29
    November 2026, "Fix the engine first"). Now they stay out of the price,
    hours and cost alike, and the page names them. */
export function unpricedWhy(p: StaffMember): string | null {
  if (!(Number(p.hourly_wage) > 0)) return "No wage";
  const total = (p.install_pct || 0) + (p.service_pct || 0) + (p.admin_pct || 0);
  if (total <= 0) return "No split";
  if (Math.round(total) !== 100) return `Split adds to ${Math.round(total)}%`;
  return null;
}

export interface VehicleBreakdown {
  id: string;
  annual: number;
  iPct: number;
  sPct: number;
  aPct: number;
}

export interface CalcResult {
  // headline rates (null = show "—")
  recInst: number | null;
  recSvc: number | null;
  beInst: number | null;
  beSvc: number | null;
  afterHrs: number | null;
  emergency: number | null;
  projInst: number | null;
  projSvc: number | null;
  profInst: number;
  profSvc: number;
  /** the blended rate × the business's hours in a day; null until it sets them */
  daily: number | null;
  // cost structure
  instLab: number;
  svcLab: number;
  adminLab: number;
  instVehicle: number;
  svcVehicle: number;
  adminVehicle: number;
  totalInst: number;
  totalSvc: number;
  pool: number;
  sharedCosts: number;
  directInst: number;
  directSvc: number;
  enteredBiz: number;
  payrollTax: number;
  totalWages: number;
  // utilisation
  instUtil: number;
  svcUtil: number;
  effInst: number;
  effSvc: number;
  totalAnnualPaid: number;
  utilFromDefault: boolean;
  /** Billable time as the check-ins measured it, install and service (0-100),
      whether or not it decided the rate; null without any. */
  measuredUtil: { inst: number; svc: number } | null;
  /** Billable time is the owner's typed figure. */
  utilTyped: boolean;
  // confidence
  weeksSubmitted: number;
  confidence: Confidence;
  // breakdowns for display
  staffBreakdown: StaffCostBreakdown[];
  vehicleBreakdown: VehicleBreakdown[];
  hasStaff: boolean;
  /** people on the team left out of the price, with what's missing */
  unpriced: UnpricedPerson[];
}

export type HealthType = "neutral" | "warning" | "danger" | "success";

export interface HealthStatusResult {
  status: string;
  type: HealthType;
}

export type StepCompletion =
  | "complete"
  | "in_progress"
  | "not_started"
  | "defaults"
  | "customised";

export type StepMode = "simple" | "detailed" | null;

export interface StepStatusEntry {
  completion: StepCompletion;
  mode: StepMode;
}

export interface StepStatusMap {
  staff: StepStatusEntry;
  business: StepStatusEntry;
  vehicles: StepStatusEntry;
  risk: StepStatusEntry;
  profit: StepStatusEntry;
}

export interface CurrentRates {
  install: number | null;
  service: number | null;
}

// ─── Australian payroll tax (2026–27) ──────────────────────────────────
// Maintenance note: verify and update these at the start of each FY
// (payrolltax.gov.au). Rates are the base tier — QLD >$6.5M, TAS >$2M and
// ACT large-employer surcharges are beyond this tool's audience.
export const PAYROLL_TAX: Record<string, { threshold: number; rate: number; fy: string }> = {
  NSW: { threshold: 1_200_000, rate: 5.45, fy: "2026–27" },
  VIC: { threshold: 1_000_000, rate: 4.85, fy: "2026–27" },
  QLD: { threshold: 1_300_000, rate: 4.75, fy: "2026–27" },
  SA:  { threshold: 1_500_000, rate: 4.95, fy: "2026–27" },
  WA:  { threshold: 1_000_000, rate: 5.50, fy: "2026–27" },
  TAS: { threshold: 1_250_000, rate: 4.00, fy: "2026–27" },
  ACT: { threshold: 2_000_000, rate: 6.85, fy: "2026–27" },
  NT:  { threshold: 2_500_000, rate: 5.50, fy: "2026–27" },
};

export const LEAVE_LOADING_PCT = 17.5; // award rate, fixed
export const ANNUAL_LEAVE_WEEKS = 4;
/** Weeks a tech is actually on the tools: 52 − 4 annual leave − ~2 public
    holidays (11 gazetted days ≈ 2.2 weeks). Personal/sick leave is NOT netted
    off — crews that take it in full should set 44. Single source of truth:
    state.ts, demo-data.ts, eofy.tsx and the settings stepper all read this, so
    the engine fallback can never silently disagree with the UI again. */
export const DEFAULT_WORKING_WEEKS = 46;
export const SANITY_CEILING_HR = 1000; // any rate above this = data error
export const MIN_WEEKS_FOR_CONFIDENCE = 4;

// ─── Helpers ────────────────────────────────────────────────────────────
const sum = <T,>(arr: T[], fn?: (x: T) => number): number =>
  arr.reduce((a, x) => a + (fn ? fn(x) : (x as unknown as number)), 0);
const safeDiv = (a: number, b: number): number => (b > 0 ? a / b : 0);

/** A split of something between install, service and admin, in percent. */
type Split = { i: number; s: number; a: number };

/** How the team's paid hours divide between install, service and admin:
    each person's split weighted by their contracted week. Null when there
    is nobody to weigh. */
function teamTimeSplit(staff: StaffMember[]): Split | null {
  const hrs = (p: StaffMember) => p.contracted_hours_per_week || 38;
  const total = sum(staff, hrs);
  if (total <= 0) return null;
  return {
    i: sum(staff, p => (p.install_pct || 0) * hrs(p)) / total,
    s: sum(staff, p => (p.service_pct || 0) * hrs(p)) / total,
    a: sum(staff, p => (p.admin_pct || 0) * hrs(p)) / total,
  };
}

/* A FLEET GIVEN AS ONE TOTAL (Simple, or Xero's vehicle lines), split
   between install, service and admin. With vehicle records, by who drives
   them: each driver's own split, or the vehicle's allocation. Without any,
   which is every new business since the calculator never loads the fleet,
   by how the team's time is split, the way a driver's own vehicle follows
   that driver's time (Isaac, 27 October 2026, "Yes"). It used to go all on
   install, so service jobs paid nothing towards the vans. Only with no
   team to weigh either does it still fall to install. */
function splitFleet(fleetAnnual: number, vehicles: VehicleRecord[], staff: StaffMember[], team: Split | null): { inst: number; svc: number; admin: number; split: Split } {
  let split: Split;
  if (vehicles.length > 0) {
    let i = 0, s = 0, a = 0;
    vehicles.forEach(v => {
      const sh = vehicleShare(v, staff, team);
      i += sh.i; s += sh.s; a += sh.a;
    });
    const tot = (i + s + a) || 100;
    split = { i: i * 100 / tot, s: s * 100 / tot, a: a * 100 / tot };
  } else {
    split = teamOrInstall(team);
  }
  return { inst: fleetAnnual * split.i / 100, svc: fleetAnnual * split.s / 100, admin: fleetAnnual * split.a / 100, split };
}

/** The team's split as percentages of 100, or all install with no team. */
function teamOrInstall(team: Split | null): Split {
  const tot = team ? team.i + team.s + team.a : 0;
  return team && tot > 0 ? { i: team.i * 100 / tot, s: team.s * 100 / tot, a: team.a * 100 / tot } : { i: 100, s: 0, a: 0 };
}

/* ONE VEHICLE'S SHARE between install, service and admin: its driver's
   split, else its allocation, else the team's. A vehicle with neither a
   driver nor an allocation used to count for nothing, so a fleet with no
   drivers set dropped out of the rate whole, and a driverless van's own
   costs vanished (Isaac, 29 November 2026, "Fix the engine first"). A
   driver the engine can't price counts as no driver. Ids compare as text:
   the team list's are strings, an older vehicle record's may be numbers. */
function vehicleShare(v: VehicleRecord, staff: StaffMember[], team: Split | null): Split {
  const drv = v.assigned_driver_id != null && v.assigned_driver_id !== ""
    ? staff.find(p => String(p.id) === String(v.assigned_driver_id))
    : undefined;
  if (drv) return { i: drv.install_pct || 0, s: drv.service_pct || 0, a: drv.admin_pct || 0 };
  if (v.allocation === "Install") return { i: 100, s: 0, a: 0 };
  if (v.allocation === "Service") return { i: 0, s: 100, a: 0 };
  return teamOrInstall(team);
}

/** A vehicle's running cost for a year, from its total or its parts. */
function vehicleAnnual(v: VehicleRecord): number {
  if (v.simpleTotal != null) return v.simpleTotal;
  const c = v.costs || {};
  const cycle = c.cycle_years || 5;
  return ((c.replacement_value || 0) - (c.resale_value || 0)) / cycle
    + (c.fuel_per_week || 0) * 52
    + (c.insurance || 0) + (c.rego || 0) + (c.servicing || 0) + (c.tolls || 0)
    + (c.fitout || 0) / cycle;
}

/** The fleet priced vehicle by vehicle. Both labour paths use this. */
function costVehicles(vehicles: VehicleRecord[], staff: StaffMember[], team: Split | null) {
  let inst = 0, svc = 0, admin = 0;
  const breakdown: VehicleBreakdown[] = [];
  vehicles.forEach(v => {
    const annual = vehicleAnnual(v);
    const sh = vehicleShare(v, staff, team);
    inst += annual * sh.i / 100; svc += annual * sh.s / 100; admin += annual * sh.a / 100;
    breakdown.push({ id: v.vehicle_id, annual, iPct: sh.i, sPct: sh.s, aPct: sh.a });
  });
  return { inst, svc, admin, breakdown };
}

/* THE OVERHEADS, one way for both labour paths. A year typed as Simple's
   three months is all shared, and then the itemised list is not read at
   all: the Detailed staff path used to add the list's install and service
   lines on top of the three months that already held them. Without the
   months, each line goes where it's tagged; Simple staff used to pour the
   install and service lines into the shared pool, so a service-only cost
   was spread over install too (Isaac, 29 November 2026). */
function overheadsOf(businessCosts: BusinessCost[], sbd: SimpleBusinessData | null | undefined) {
  const months = sbd ? (sbd.months || []).filter(m => m > 0) : [];
  if (months.length > 0) {
    const year = (months.reduce((a, b) => a + b, 0) / months.length) * 12;
    return { directInst: 0, directSvc: 0, shared: year, entered: year };
  }
  let directInst = 0, directSvc = 0, shared = 0;
  businessCosts.forEach(c => {
    if (c.allocated_to === "install") directInst += c.amount;
    else if (c.allocated_to === "service") directSvc += c.amount;
    else shared += c.amount;
  });
  return { directInst, directSvc, shared, entered: directInst + directSvc + shared };
}

/* A FULL DAY ON SITE: the two rates blended by billable hours, times the
   hours in a day. Built from the rates as shown, so a rate too high to
   show can't come back as a day of $15,647. */
function dailyOf(rI: number | null, rS: number | null, effI: number, effS: number, hoursPerDay: number | null): number | null {
  if (hoursPerDay == null) return null;
  const tot = effI + effS;
  if (tot <= 0) return null;
  const share = effI / tot;
  if ((share > 0 && rI == null) || (share < 1 && rS == null)) return null;
  return ((rI ?? 0) * share + (rS ?? 0) * (1 - share)) * hoursPerDay;
}

export function confidenceLabel(weeks: number): Confidence {
  if (weeks < 4) return { label: "Estimated — limited data", level: "low" };
  if (weeks < 12) return { label: "Building accuracy", level: "building" };
  if (weeks < 24) return { label: "Reliable", level: "reliable" };
  return { label: "Highly accurate", level: "high" };
}

interface StaffCost {
  annualCost: number;
  base: number;
  burden: number;
  leaveLoading: number;
  weeksSubmitted: number;
  burdenPct: number;
  taxableWages: number;
}

/**
 * Per-staff true annual labour cost from timesheet buckets.
 * Falls back to contracted-hours estimate when timesheet data is thin.
 */
function staffAnnualCost(
  staff: StaffMember,
  weeksData: TimesheetEntry[],
  settings: CalcSettings,
): StaffCost {
  const wage = staff.hourly_wage || 0;
  const contracted = staff.contracted_hours_per_week || 38;
  const weeks = settings.working_weeks || DEFAULT_WORKING_WEEKS;

  // Employment type drives paid weeks and entitlements:
  //   Full/Part Time  → paid 52 weeks/yr (annual leave, sick leave and public
  //                     holidays are PAID time) + leave loading
  //   Casual          → paid only for weeks worked (working_weeks); no leave
  //                     loading (casual loading is built into their hourly wage)
  //   Subcontractor   → invoices for work done; no burden, no loading
  const empClass    = classifyEmployment(staff.employment_type);
  const isSubbie    = empClass === "subbie";
  const isPermanent = empClass === "permanent"; // full/part-time, apprentice, or unspecified

  const paidWeeks = isPermanent ? 52 : weeks;

  // Burden — subcontractors attract none
  const superPct = isSubbie ? 0 : (staff.super_override ?? settings.super_pct ?? 12);
  const wcPct    = isSubbie ? 0 : (staff.workers_comp_override ?? settings.workers_comp_pct ?? 2);
  const burdenPct = superPct + wcPct; // payroll tax handled globally, not here

  // True cost from timesheets if we have enough; else estimate.
  // Timesheet entries are at DAILY level (or split by job type), so there
  // can be many entries per week. Group by week_ending_date so we average
  // by actual weeks, not entry count.
  let projectedAnnual: number;
  let weeksSubmitted = 0;

  if (weeksData && weeksData.length > 0) {
    const byWeek: Record<string, number> = {};
    weeksData.forEach(e => {
      const key = e.week_ending_date || "_";
      const cost =
        (e.standard_hours   || 0) * wage * 1.0 +
        (e.overtime_1_hours || 0) * wage * 1.5 +
        (e.overtime_2_hours || 0) * wage * 2.0;
      byWeek[key] = (byWeek[key] || 0) + cost;
    });
    const weekCosts = Object.values(byWeek);
    weeksSubmitted = weekCosts.length;
    const avgWeekly = safeDiv(sum(weekCosts), weeksSubmitted);
    // Permanents: paid every week of the year including leave weeks at their
    // normal weekly cost. Casuals/subbies: paid only for working weeks.
    projectedAnnual = avgWeekly * paidWeeks;
  } else {
    // No timesheet data — estimate from contracted hours at base rate
    projectedAnnual = wage * contracted * paidWeeks;
  }

  const withBurden = projectedAnnual * (1 + burdenPct / 100);

  // Leave loading — permanents only. Casuals receive casual loading in their
  // wage instead of leave entitlements; subbies invoice.
  const leaveLoading = isPermanent
    ? (contracted * wage * ANNUAL_LEAVE_WEEKS) * (LEAVE_LOADING_PCT / 100)
    : 0;

  // Payroll-taxable wages. In every AU jurisdiction taxable wages include
  // gross wages PLUS employer super contributions and leave loading —
  // workers-comp premiums are NOT wages and stay out. Subcontractor
  // invoices are not wages at all, so subbies contribute nothing here.
  const superAmount = projectedAnnual * superPct / 100;
  const taxableWages = isSubbie ? 0 : projectedAnnual + superAmount + leaveLoading;

  return {
    annualCost: withBurden + leaveLoading,
    base: projectedAnnual,
    burden: withBurden - projectedAnnual,
    leaveLoading,
    weeksSubmitted,
    burdenPct,
    taxableWages,
  };
}

/**
 * Main engine — see EngineData for the input shape.
 */
export function calculate(data: EngineData): CalcResult {
  const {
    staff: team = [],
    timesheets = {},
    vehicles = [],
    businessCosts = [],
    risk = { warranty: 3, defect: 2, callback: 4, diagnostic: 3 },
    profit = { margin: 20, costIncrease: 3 },
    multipliers = { afterHours: 1.5, emergency: 2.0 },
    settings = {},
  } = data;

  const weeks = settings.working_weeks || DEFAULT_WORKING_WEEKS;
  const hoursPerDay = settings.working_hours && settings.working_hours > 0 ? settings.working_hours : null;

  // Only the people who can be priced are priced; the rest are named.
  const staff = team.filter(p => unpricedWhy(p) == null);
  const unpriced: UnpricedPerson[] = team.flatMap(p => {
    const why = unpricedWhy(p);
    return why ? [{ id: p.id, name: p.name, why }] : [];
  });
  const overheads = overheadsOf(businessCosts, data.simpleBusinessData);

  // Declared here so both simple-mode and normal paths can set/read them
  let utilFromDefault = false;
  let totalWages = 0;
  let instLab = 0, svcLab = 0, adminLab = 0;
  let minWeeks = Infinity;

  // ── Simple labour mode override ────────────────────────────────────────
  // When simpleLabourData is provided, bypass timesheet-based calculation.
  // The owner has entered last 3 months of payroll directly.
  if (data.simpleLabourData) {
    const sl = data.simpleLabourData;
    const validMonths = (sl.months || []).filter(m => m > 0);
    if (validMonths.length > 0) {
      const avgMonthly    = validMonths.reduce((a, b) => a + b, 0) / validMonths.length;
      const projAnnual    = avgMonthly * 12;
      totalWages          = projAnnual;
      const burdenPct     = (settings.super_pct ?? 12) + (settings.workers_comp_pct ?? 2);
      const withBurden    = projAnnual * (1 + burdenPct / 100);
      // projAnnual is 52 weeks of pay (avgMonthly × 12), so the true weekly wage
      // bill is projAnnual / 52 — not projAnnual / working_weeks. Dividing by
      // working_weeks overstated the loading by 52/weeks (8.3% at 48) and made
      // it drift with a setting that has nothing to do with what leave costs.
      // Detailed mode uses contracted × wage, which is likewise weeks-independent.
      const leaveLoading  = (projAnnual / 52) * ANNUAL_LEAVE_WEEKS * (LEAVE_LOADING_PCT / 100);
      const totalAnnual   = withBurden + leaveLoading;
      const iPct = sl.install_pct ?? 60;
      const sPct = sl.service_pct ?? 30;
      const aPct = sl.admin_pct   ?? 10;
      instLab  = totalAnnual * iPct / 100;
      svcLab   = totalAnnual * sPct / 100;
      adminLab = totalAnnual * aPct / 100;
      minWeeks = 0; // simple mode → default utilisation will apply
      // Payroll tax — simple mode treats the whole wage bill as employee
      // wages (no subcontractor concept here), so taxable wages are
      // gross pay + super + leave loading, same as the detailed path.
      const superAmount2 = projAnnual * (settings.super_pct ?? 12) / 100;
      const taxableWages2 = projAnnual + superAmount2 + leaveLoading;
      totalWages = taxableWages2;
      let payrollTax2 = 0;
      if (settings.payroll_tax_enabled && settings.payroll_tax_threshold) {
        const excess2 = Math.max(0, taxableWages2 - settings.payroll_tax_threshold);
        payrollTax2 = excess2 * (settings.payroll_tax_rate || 0) / 100;
        instLab  += payrollTax2 * iPct / 100;
        svcLab   += payrollTax2 * sPct / 100;
        adminLab += payrollTax2 * aPct / 100;
      }
      const bd: StaffCostBreakdown[] = [{
        id: "simple", name: "All staff (simple mode)",
        annualCost: totalAnnual, base: projAnnual,
        burden: withBurden - projAnnual, leaveLoading,
        weeksSubmitted: 0, burdenPct, taxableWages: taxableWages2,
      }];
      // Skip normal staff loop — jump straight to Step 2
      /* The headcount the wage bill paid: as typed, else everyone on the
         team (priced or not, since the bill paid them all), else a guess
         from the bill. It used to start at 1 whatever the bill, so a
         $60,000 month came out at $880 an hour. */
      const staffCount = sl.staff_count || team.length || Math.max(1, Math.round(avgMonthly / 4500));
      const totalAnnualPaid2 = staffCount * 38 * weeks;
      // Effective hours = allocation × billable %. The owner can set billability
      // in Simple mode (sl.billable_pct); defaults to the 75% industry estimate.
      const billPct = (sl.billable_pct != null ? sl.billable_pct : 75) / 100;
      const instUtil2 = (iPct / 100) * billPct;
      const svcUtil2  = (sPct / 100) * billPct;
      utilFromDefault = true;
      const effInst2 = totalAnnualPaid2 * instUtil2;
      const effSvc2  = totalAnnualPaid2 * svcUtil2;
      // Vehicles — use simpleVehicleData if provided, otherwise per-vehicle loop
      let instVehicle2 = 0, svcVehicle2 = 0, adminVehicle2 = 0;
      const vehicleBreakdown2: VehicleBreakdown[] = [];
      if (data.simpleVehicleData) {
        const fleetAnn = fleetAnnualFrom(data.simpleVehicleData);
        if (fleetAnn !== null) {
          // no fleet records → the split typed into Staff and wages
          const f = splitFleet(fleetAnn, vehicles, staff, { i: iPct, s: sPct, a: aPct });
          instVehicle2 = f.inst; svcVehicle2 = f.svc; adminVehicle2 = f.admin;
          vehicleBreakdown2.push({ id: "fleet-simple", annual: fleetAnn, iPct: f.split.i, sPct: f.split.s, aPct: f.split.a });
        }
      } else {
        const f = costVehicles(vehicles, staff, { i: iPct, s: sPct, a: aPct });
        instVehicle2 = f.inst; svcVehicle2 = f.svc; adminVehicle2 = f.admin;
        vehicleBreakdown2.push(...f.breakdown);
      }
      const enteredBiz2 = overheads.entered;
      const pool2 = adminLab + adminVehicle2 + overheads.shared;
      const labRatio2 = safeDiv(instLab, instLab + svcLab);
      const totalInst2 = instLab + instVehicle2 + overheads.directInst + pool2 * labRatio2;
      const totalSvc2  = svcLab + svcVehicle2 + overheads.directSvc + pool2 * (1 - labRatio2);
      const iRM = 1 + (risk.warranty + risk.defect) / 100;
      const sRM = 1 + (risk.callback + risk.diagnostic) / 100;
      const beI2 = safeDiv(totalInst2 * iRM, effInst2);
      const beS2 = safeDiv(totalSvc2 * sRM, effSvc2);
      const m2 = profit.margin / 100;
      const rI2 = m2 < 1 ? safeDiv(beI2, 1 - m2) : 0;
      const rS2 = m2 < 1 ? safeDiv(beS2, 1 - m2) : 0;
      const aH2 = rS2 * (multipliers.afterHours || 1.5);
      const em2 = rS2 * (multipliers.emergency || 2.0);
      const inc2 = (profit.costIncrease ?? 3) / 100;
      const guard2 = (r: number, e: number) => (!r || r === 0 || r > SANITY_CEILING_HR || e <= 0) ? null : r;
      const recInst2 = guard2(rI2, effInst2), recSvc2 = guard2(rS2, effSvc2);
      return {
        recInst: recInst2, recSvc: recSvc2,
        beInst: guard2(beI2, effInst2), beSvc: guard2(beS2, effSvc2),
        afterHrs: guard2(aH2, effSvc2), emergency: guard2(em2, effSvc2),
        projInst: guard2(rI2 * (1 + inc2), effInst2), projSvc: guard2(rS2 * (1 + inc2), effSvc2),
        profInst: rI2 - beI2, profSvc: rS2 - beS2,
        daily: dailyOf(recInst2, recSvc2, effInst2, effSvc2, hoursPerDay),
        instLab, svcLab, adminLab, instVehicle: instVehicle2,
        svcVehicle: svcVehicle2, adminVehicle: adminVehicle2,
        totalInst: totalInst2, totalSvc: totalSvc2,
        pool: pool2, sharedCosts: overheads.shared, directInst: overheads.directInst, directSvc: overheads.directSvc,
        enteredBiz: enteredBiz2, payrollTax: payrollTax2, totalWages,
        instUtil: instUtil2 * 100, svcUtil: svcUtil2 * 100,
        effInst: effInst2, effSvc: effSvc2, totalAnnualPaid: totalAnnualPaid2,
        utilFromDefault: true, measuredUtil: null, utilTyped: false,
        weeksSubmitted: 0, confidence: confidenceLabel(0),
        staffBreakdown: bd, vehicleBreakdown: vehicleBreakdown2,
        hasStaff: totalAnnual > 0,
        unpriced,
      };
    }
  }

  // ── Step 1: annual labour cost per staff, split by allocation ──────────
  // Normal path — reset shared variables
  instLab = 0; svcLab = 0; adminLab = 0;
  minWeeks = Infinity;
  const staffBreakdown: StaffCostBreakdown[] = [];
  utilFromDefault = false;
  totalWages = 0;

  staff.forEach(s => {
    const ts = timesheets[s.id] || [];
    const c = staffAnnualCost(s, ts, settings);
    totalWages += c.taxableWages; // payroll-taxable wages: base + super + leave loading (employees only)
    /* How much history the measure stands on: the thinnest record of the
       people who HAVE one. Someone with no timesheets yet is priced on their
       contracted hours at the measured billable share, and no longer throws
       everybody else's weeks away (Isaac, 29 November 2026). */
    if (c.weeksSubmitted > 0) minWeeks = Math.min(minWeeks, c.weeksSubmitted);

    instLab  += c.annualCost * (s.install_pct || 0) / 100;
    svcLab   += c.annualCost * (s.service_pct || 0) / 100;
    adminLab += c.annualCost * (s.admin_pct   || 0) / 100;

    staffBreakdown.push({ id: s.id, name: s.name, ...c });
  });
  if (!isFinite(minWeeks)) minWeeks = 0;

  // ── Payroll tax (applies to wages above threshold, if enabled) ─────────
  let payrollTax = 0;
  if (settings.payroll_tax_enabled && settings.payroll_tax_threshold) {
    const excess = Math.max(0, totalWages - settings.payroll_tax_threshold);
    payrollTax = excess * (settings.payroll_tax_rate || 0) / 100;
    // distribute proportionally into labour pools by wage share
    if (totalWages > 0) {
      const instShareW = safeDiv(instLab, instLab + svcLab + adminLab);
      const svcShareW  = safeDiv(svcLab,  instLab + svcLab + adminLab);
      const admShareW  = safeDiv(adminLab, instLab + svcLab + adminLab);
      instLab  += payrollTax * instShareW;
      svcLab   += payrollTax * svcShareW;
      adminLab += payrollTax * admShareW;
    }
  }

  // ── Step 2: utilisation from timesheets ────────────────────────────────
  let paidHrs = 0, instBillable = 0, svcBillable = 0;
  staff.forEach(s => {
    const ts = timesheets[s.id] || [];
    ts.forEach(w => {
      const wkHrs = (w.standard_hours || 0) + (w.overtime_1_hours || 0) + (w.overtime_2_hours || 0);
      paidHrs += wkHrs;
      if (w.job_type === "Install") instBillable += wkHrs;
      if (w.job_type === "Service") svcBillable += wkHrs;
    });
  });

  let instUtil: number, svcUtil: number;
  if (minWeeks >= MIN_WEEKS_FOR_CONFIDENCE && paidHrs > 0) {
    instUtil = safeDiv(instBillable, paidHrs);
    svcUtil  = safeDiv(svcBillable, paidHrs);
  } else {
    // Fallback: no timesheet data yet.
    // Weight default billability (75%) by each type's allocation share —
    // applying 75% independently to both install AND service against
    // totalAnnualPaid would claim 150% of all hours as billable, inflating
    // effInst/effSvc and collapsing the recommended rates. This mirrors the
    // simple mode calculation: instUtil = install_pct × 75%.
    utilFromDefault = true;
    const totalContractedHrs = sum(staff, s => (s.contracted_hours_per_week || 38));
    if (totalContractedHrs > 0) {
      const instAllocPct = sum(staff, s => (s.install_pct || 0) * (s.contracted_hours_per_week || 38)) / totalContractedHrs;
      const svcAllocPct  = sum(staff, s => (s.service_pct  || 0) * (s.contracted_hours_per_week || 38)) / totalContractedHrs;
      const DEF_UTIL = 0.75;
      instUtil = (instAllocPct / 100) * DEF_UTIL;
      svcUtil  = (svcAllocPct  / 100) * DEF_UTIL;
    } else {
      instUtil = 0.45;  // 60% install × 75% — safe fallback
      svcUtil  = 0.225; // 30% service × 75%
    }
  }

  /* What the check-ins measured, kept whether or not it decides: the Team
     step offers it as a suggestion once there are weeks enough to trust. */
  const measuredUtil = paidHrs > 0 ? { inst: safeDiv(instBillable, paidHrs) * 100, svc: safeDiv(svcBillable, paidHrs) * 100 } : null;

  /* TYPED BILLABLE TIME (Isaac, 30 November 2026: "billable time from sm8
     will be very innacurate", then "manual and suggested from check ins once
     info is reliable"). The owner's figure is the billable share; the check-
     ins, or failing them the team's splits, only say how it divides between
     install and service. */
  const typed = data.billablePct;
  const utilTyped = typed != null && Number.isFinite(typed) && typed > 0;
  if (utilTyped) {
    const b = Math.min(100, typed!) / 100;
    const billed = instBillable + svcBillable;
    let instShare: number;
    if (billed > 0) instShare = instBillable / billed;
    else {
      const i = sum(staff, s => (s.install_pct || 0) * (s.contracted_hours_per_week || 38));
      const v = sum(staff, s => (s.service_pct || 0) * (s.contracted_hours_per_week || 38));
      instShare = i + v > 0 ? i / (i + v) : 0.5;
    }
    instUtil = b * instShare;
    svcUtil = b * (1 - instShare);
    utilFromDefault = false;
  }

  // ── Step 3: effective annual billable hours ────────────────────────────
  const totalAnnualPaid = sum(staff, s => (s.contracted_hours_per_week || 38) * weeks);
  const effInst = totalAnnualPaid * instUtil;
  const effSvc  = totalAnnualPaid * svcUtil;

  // ── Step 4: vehicle costs by driver allocation ─────────────────────────
  let instVehicle = 0, svcVehicle = 0, adminVehicle = 0;
  const vehicleBreakdown: VehicleBreakdown[] = [];

  if (data.simpleVehicleData) {
    // Simple fleet mode — one total for all vehicles combined.
    // Split across install/service using the fleet's aggregate driver allocations.
    const fleetAnnual = fleetAnnualFrom(data.simpleVehicleData);
    if (fleetAnnual !== null) {
      // no fleet records → the roster's time, weighted by contracted hours
      const f = splitFleet(fleetAnnual, vehicles, staff, teamTimeSplit(staff));
      instVehicle = f.inst; svcVehicle = f.svc; adminVehicle = f.admin;
      vehicleBreakdown.push({ id: "fleet-simple", annual: fleetAnnual, iPct: f.split.i, sPct: f.split.s, aPct: f.split.a });
    }
  } else {
    // Detailed mode — per-vehicle cost calculation
    const f = costVehicles(vehicles, staff, teamTimeSplit(staff));
    instVehicle = f.inst; svcVehicle = f.svc; adminVehicle = f.admin;
    vehicleBreakdown.push(...f.breakdown);
  }

  // ── Step 5: business costs pool + division split ───────────────────────
  // Tagged lines go straight to their side; shared ones join the pool.
  const { directInst, directSvc, shared: sharedCosts, entered: enteredBiz } = overheads;
  const pool = adminLab + adminVehicle + sharedCosts;
  const labourRatio = safeDiv(instLab, instLab + svcLab);
  const instPoolShare = pool * labourRatio;
  const svcPoolShare  = pool * (1 - labourRatio);

  const totalInst = instLab + instVehicle + directInst + instPoolShare;
  const totalSvc  = svcLab  + svcVehicle  + directSvc  + svcPoolShare;

  // ── Step 6: HVAC risk ──────────────────────────────────────────────────
  const instRiskM = 1 + (risk.warranty + risk.defect) / 100;
  const svcRiskM  = 1 + (risk.callback + risk.diagnostic) / 100;
  const instWithRisk = totalInst * instRiskM;
  const svcWithRisk  = totalSvc  * svcRiskM;

  // ── Step 7: break-even ──────────────────────────────────────────────────
  const beInst = safeDiv(instWithRisk, effInst);
  const beSvc  = safeDiv(svcWithRisk,  effSvc);

  // ── Step 8: recommended rates ───────────────────────────────────────────
  const m = profit.margin / 100;
  const recInst = m < 1 ? safeDiv(beInst, 1 - m) : 0;
  const recSvc  = m < 1 ? safeDiv(beSvc,  1 - m) : 0;
  const afterHrs  = recSvc * (multipliers.afterHours || 1.5);
  const emergency = recSvc * (multipliers.emergency  || 2.0);
  const profInst  = recInst - beInst;
  const profSvc   = recSvc - beSvc;

  // ── Step 9: next-year projection ────────────────────────────────────────
  const inc = (profit.costIncrease ?? 3) / 100;
  const projInst = recInst * (1 + inc);
  const projSvc  = recSvc  * (1 + inc);

  // ── Guards ──────────────────────────────────────────────────────────────
  const hasStaff = staff.length > 0 && (instLab + svcLab) > 0;
  const guard = (rate: number, eff: number): number | null => {
    if (!hasStaff) return null;       // → UI shows "—" + prompt
    if (eff <= 0) return null;        // no billable hours
    if (rate > SANITY_CEILING_HR) return null; // data error
    return rate;
  };

  const shownInst = guard(recInst, effInst);
  const shownSvc = guard(recSvc, effSvc);
  const daily = dailyOf(shownInst, shownSvc, effInst, effSvc, hoursPerDay);

  return {
    // headline rates (null = show "—")
    recInst: shownInst,
    recSvc:  shownSvc,
    beInst:  guard(beInst, effInst),
    beSvc:   guard(beSvc, effSvc),
    afterHrs: guard(afterHrs, effSvc),
    emergency: guard(emergency, effSvc),
    projInst: guard(projInst, effInst),
    projSvc:  guard(projSvc, effSvc),
    profInst, profSvc, daily,

    // cost structure
    instLab, svcLab, adminLab,
    instVehicle, svcVehicle, adminVehicle,
    totalInst, totalSvc,
    pool, sharedCosts, directInst, directSvc,
    enteredBiz,
    payrollTax, totalWages,

    // utilisation
    instUtil: instUtil * 100,
    svcUtil:  svcUtil * 100,
    effInst, effSvc, totalAnnualPaid, utilFromDefault, measuredUtil, utilTyped,

    // confidence
    weeksSubmitted: minWeeks,
    confidence: confidenceLabel(minWeeks),

    // breakdowns for display
    staffBreakdown, vehicleBreakdown,

    hasStaff,
    unpriced,
  };
}

/**
 * Health status — considers BOTH rate adequacy AND utilisation.
 * currentRates: { install, service } — what they currently charge.
 */
export function healthStatus(
  calc: CalcResult | null,
  currentRates: Partial<CurrentRates> = {},
): HealthStatusResult {
  // A service-only business has no install rate, and is still set up.
  if (!calc || !calc.hasStaff || (calc.recInst == null && calc.recSvc == null)) {
    return { status: "Setup Incomplete", type: "neutral" };
  }

  const ci = currentRates?.install;
  const cs = currentRates?.service;

  // No current rates set yet
  if (ci == null && cs == null) {
    return { status: "Set Your Rates", type: "warning" };
  }

  // Health is about rate adequacy only. Utilisation is already factored into
  // the recommended rate — penalising it again here double-counts the risk.
  // A business charging above the recommended rate cannot be "High Risk"
  // just because their utilisation is low; the higher rate already compensates.

  // High Risk: rates are far below break-even (actively losing money)
  const farBelowBE =
    (ci != null && calc.beInst != null && calc.beInst !== 0 && ci < calc.beInst * 0.85) ||
    (cs != null && calc.beSvc  != null && calc.beSvc  !== 0 && cs < calc.beSvc  * 0.85);
  if (farBelowBE) return { status: "High Risk", type: "danger" };

  // Underpriced: below break-even at all
  const belowBE =
    (ci != null && calc.beInst != null && calc.beInst !== 0 && ci < calc.beInst) ||
    (cs != null && calc.beSvc  != null && calc.beSvc  !== 0 && cs < calc.beSvc);
  if (belowBE) return { status: "Underpriced", type: "warning" };

  // Healthy: at or above recommended on both rates (within 5% tolerance)
  const atTarget =
    (ci == null || calc.recInst == null || ci >= calc.recInst * 0.95) &&
    (cs == null || calc.recSvc  == null || cs >= calc.recSvc  * 0.95);
  if (atTarget) return { status: "Healthy", type: "success" };

  // Needs Review: above break-even but below recommended
  return { status: "Needs Review", type: "warning" };
}

export interface StepStatusSimpleData {
  simpleLabourData?: SimpleLabourData | null;
  simpleBusinessData?: SimpleBusinessData | null;
  fleetSimpleMonths?: number[];
}

/**
 * Step completion status — live re-evaluation, never a stored flag.
 * Returns { completion, mode } per step.
 */
export function stepStatus(
  data: EngineData,
  calc: CalcResult | null,
  simpleData: StepStatusSimpleData = {},
): StepStatusMap {
  const { staff = [], vehicles = [], businessCosts = [] } = data;
  const {
    simpleLabourData   = null,
    simpleBusinessData = null,
    fleetSimpleMonths  = [],
  } = simpleData;

  // ── Staff ─────────────────────────────────────────────────────────────
  const staffHasSimple = (simpleLabourData?.months || []).some(m => m > 0);
  const staffMode: StepMode = staffHasSimple ? "simple" : "detailed";
  let staffCompletion: StepCompletion;
  if (staffHasSimple && simpleLabourData) {
    const validMo = (simpleLabourData.months || []).filter(m => m > 0);
    const allocOk = ((simpleLabourData.install_pct || 0) +
                     (simpleLabourData.service_pct || 0) +
                     (simpleLabourData.admin_pct || 0)) === 100;
    if (validMo.length === 0)               staffCompletion = "not_started";
    else if (validMo.length > 0 && allocOk) staffCompletion = "complete";
    else                                    staffCompletion = "in_progress";
  } else {
    if (calc && calc.hasStaff && (calc.instLab + calc.svcLab) > 0)
                                            staffCompletion = "complete";
    else if (staff.length > 0)              staffCompletion = "in_progress";
    else                                    staffCompletion = "not_started";
  }

  // ── Business costs ────────────────────────────────────────────────────
  const bizHasSimple = (simpleBusinessData?.months || []).some(m => m > 0);
  const bizMode: StepMode = bizHasSimple ? "simple" : "detailed";
  let bizCompletion: StepCompletion;
  if (bizMode === "simple") {
    bizCompletion = bizHasSimple ? "complete" : "not_started";
  } else {
    const enteredTotal = sum(businessCosts, c => c.amount);
    bizCompletion = (enteredTotal > 0 || (calc && calc.enteredBiz > 0) || (calc && calc.adminLab > 0))
      ? "complete" : "not_started";
  }

  // ── Vehicles ──────────────────────────────────────────────────────────
  const vehHasSimple = (fleetSimpleMonths || []).some(m => m > 0);
  const vehMode: StepMode = vehHasSimple ? "simple" : "detailed";
  let vehCompletion: StepCompletion;
  if (vehicles.length === 0) {
    vehCompletion = "complete";
  } else if (vehMode === "simple") {
    vehCompletion = vehHasSimple ? "complete" : "not_started";
  } else {
    const allCosted  = vehicles.every(v =>
      (v.simpleTotal ?? 0) > 0 || (v.costs != null && (v.costs.fuel_per_week ?? 0) > 0));
    const someCosted = vehicles.some(v =>
      (v.simpleTotal ?? 0) > 0 || (v.costs != null && (v.costs.fuel_per_week ?? 0) > 0));
    const engineHas  = calc != null &&
      ((calc.instVehicle || 0) + (calc.svcVehicle || 0) + (calc.adminVehicle || 0)) > 0;
    if (allCosted || engineHas) vehCompletion = "complete";
    else if (someCosted)        vehCompletion = "in_progress";
    else                        vehCompletion = "not_started";
  }

  // ── HVAC Risk ─────────────────────────────────────────────────────────
  const rDef: RiskSettings = { warranty: 3, defect: 2, callback: 4, diagnostic: 3 };
  const rD = data.risk || rDef;
  const riskCompletion: StepCompletion = (Object.keys(rDef) as (keyof RiskSettings)[])
    .some(k => rD[k] !== rDef[k]) ? "customised" : "defaults";

  // ── Profit Target ─────────────────────────────────────────────────────
  const pD = data.profit || ({} as Partial<ProfitSettings>);
  const mD = data.multipliers || ({} as Partial<Multipliers>);
  const profCompletion: StepCompletion = (
    (pD.margin       != null && pD.margin       !== 20)  ||
    (mD.afterHours   != null && mD.afterHours   !== 1.5) ||
    (mD.emergency    != null && mD.emergency    !== 2.0) ||
    (pD.costIncrease != null && pD.costIncrease !== 3)
  ) ? "customised" : "defaults";

  return {
    staff:    { completion: staffCompletion, mode: staffMode },
    business: { completion: bizCompletion,   mode: bizMode   },
    vehicles: { completion: vehCompletion,   mode: vehMode   },
    risk:     { completion: riskCompletion,  mode: null      },
    profit:   { completion: profCompletion,  mode: null      },
  };
}
