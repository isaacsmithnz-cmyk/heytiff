import { buildRateInputs, fleetVehicle, jobTimeWindow, stretchHours, weekEnding } from "../rate-inputs";
import type { StaffMember } from "@/components/rate-calculator/engine";

const tech = (over: Partial<StaffMember> = {}): StaffMember => ({
  id: "a", name: "Sam", hourly_wage: 46, employment_type: "Full time", contracted_hours_per_week: 38,
  install_pct: 0, service_pct: 0, admin_pct: 0, ...over,
});
const at = (day: string, from: string, to: string) => ({ start: `${day} ${from}:00`, end: `${day} ${to}:00` });

describe("the weeks the calculator counts", () => {
  it("end on a Sunday", () => {
    expect(weekEnding("2026-11-23")).toBe("2026-11-29"); // Monday
    expect(weekEnding("2026-11-29")).toBe("2026-11-29"); // Sunday
  });
  it("are the last twelve whole weeks before today", () => {
    expect(jobTimeWindow("2026-11-30")).toEqual({ from: "2026-09-07", to: "2026-11-29" });
    expect(jobTimeWindow("2026-11-29")).toEqual({ from: "2026-08-31", to: "2026-11-22" });
  });
  it("cut a check-in left open to a long day", () => {
    expect(stretchHours("2026-11-23 07:00:00", "2026-11-23 15:30:00")).toBe(8.5);
    expect(stretchHours("2026-11-23 07:00:00", "2026-11-25 07:00:00")).toBe(14);
    expect(stretchHours("2026-11-23 07:00:00", "2026-11-23 06:00:00")).toBe(0);
  });
});

describe("a person's week", () => {
  it("splits the hours paid into install jobs, service jobs and the rest", () => {
    const r = buildRateInputs([tech()], [
      { staffId: "a", date: "2026-11-23", hours: 8 },
      { staffId: "a", date: "2026-11-24", hours: 8 },
    ], [
      { staffId: "a", role: "install", ...at("2026-11-23", "07:00", "13:00") },
      { staffId: "a", role: "service", ...at("2026-11-24", "08:00", "12:00") },
    ]);
    expect(r.timesheets.a).toEqual([
      { week_ending_date: "2026-11-29", standard_hours: 6, job_type: "Install" },
      { week_ending_date: "2026-11-29", standard_hours: 4, job_type: "Service" },
      { week_ending_date: "2026-11-29", standard_hours: 6, job_type: "Non-Billable" },
    ]);
    expect(r.jobTime).toEqual({ paid: 16, install: 6, service: 4, warranty: 0 });
  });

  it("cuts job time back to the hours paid", () => {
    const r = buildRateInputs([tech()], [{ staffId: "a", date: "2026-11-23", hours: 8 }], [
      { staffId: "a", role: "install", ...at("2026-11-23", "06:00", "18:00") },
    ]);
    const wk = r.timesheets.a!;
    expect(wk.find(e => e.job_type === "Install")!.standard_hours).toBe(8);
    expect(wk.find(e => e.job_type === "Non-Billable")!.standard_hours).toBe(0);
  });

  it("measures nothing in a week with no hours paid", () => {
    const r = buildRateInputs([tech()], [], [{ staffId: "a", role: "install", ...at("2026-11-23", "07:00", "15:00") }]);
    expect(r.timesheets.a).toBeUndefined();
  });

  it("counts warranty jobs as unbilled, and keeps them for the buffer", () => {
    const r = buildRateInputs([tech()], [{ staffId: "a", date: "2026-11-23", hours: 8 }], [
      { staffId: "a", role: "install", ...at("2026-11-23", "07:00", "11:00") },
      { staffId: "a", role: "warranty", ...at("2026-11-23", "11:00", "13:00") },
    ]);
    expect(r.timesheets.a!.find(e => e.job_type === "Non-Billable")!.standard_hours).toBe(4);
    expect(r.jobTime.warranty).toBe(2);
  });

  it("gives a job with no category the way the person's job time goes", () => {
    const r = buildRateInputs([tech()], [{ staffId: "a", date: "2026-11-23", hours: 10 }], [
      { staffId: "a", role: "install", ...at("2026-11-23", "07:00", "10:00") },
      { staffId: "a", role: "service", ...at("2026-11-23", "10:00", "11:00") },
      { staffId: "a", role: "other", ...at("2026-11-23", "11:00", "15:00") },
    ]);
    const wk = r.timesheets.a!;
    expect(wk.find(e => e.job_type === "Install")!.standard_hours).toBe(6);
    expect(wk.find(e => e.job_type === "Service")!.standard_hours).toBe(2);
  });
});

describe("a person's split", () => {
  it("comes from where they worked, keeping the card's office share", () => {
    const [p] = buildRateInputs([tech({ install_pct: 40, service_pct: 20, admin_pct: 40 })], [{ staffId: "a", date: "2026-11-23", hours: 8 }], [
      { staffId: "a", role: "install", ...at("2026-11-23", "07:00", "10:00") },
      { staffId: "a", role: "service", ...at("2026-11-23", "10:00", "13:00") },
    ]).staff;
    expect([p!.install_pct, p!.service_pct, p!.admin_pct]).toEqual([30, 30, 40]);
    expect(p!.split_from).toBe("servicem8");
  });

  it("gives someone with no split on their card one from their job time", () => {
    const [p] = buildRateInputs([tech()], [{ staffId: "a", date: "2026-11-23", hours: 8 }], [
      { staffId: "a", role: "service", ...at("2026-11-23", "07:00", "15:00") },
    ]).staff;
    expect([p!.install_pct, p!.service_pct, p!.admin_pct]).toEqual([0, 100, 0]);
    expect(p!.payroll_complete).toBe(true);
  });

  it("stays the card's with no job time", () => {
    const office = tech({ install_pct: 0, service_pct: 0, admin_pct: 100 });
    expect(buildRateInputs([office], [{ staffId: "a", date: "2026-11-23", hours: 8 }], []).staff[0]).toBe(office);
  });
});

describe("a van in Fleet", () => {
  it("is named, and split by its driver", () => {
    expect(fleetVehicle({ id: "v", name: null, plate: "CU 12 AB", make: "Isuzu", model: "D-Max", assigned_to: "a" }))
      .toEqual({ vehicle_id: "v", vehicle_name: "Isuzu D-Max", rego_number: "CU 12 AB", assigned_driver_id: "a" });
  });
});
