import { daySide, hourCostCentsOf, orgDayOf, sideOfRole } from "../org-day";

/* Isaac, 2026-10-04: "Day rate only the charge out rate by set work hours…
   no made up figures… you can set the rate without completing the rate
   calc". */
const calc = { chargedCents: 14000, recommendedCents: 16500, workingHours: 8 };
const none = { chargeOutCents: null, dayHours: null };

describe("the business's day", () => {
  it("is the rate times the hours, from the Rate Calculator when Quoting is blank", () => {
    expect(orgDayOf(none, calc)).toMatchObject({
      rate: { perHourCents: 16500, from: "recommended" },
      hours: { hours: 8, from: "rate_calc" },
      dayCents: 132000,
    });
  });

  it("takes what's set on the Quoting page first, with no Rate Calculator at all", () => {
    expect(orgDayOf({ chargeOutCents: 15000, dayHours: 7.5 }, null)).toMatchObject({
      rate: { perHourCents: 15000, from: "quoting" },
      hours: { hours: 7.5, from: "quoting" },
      dayCents: 112500,
    });
    expect(orgDayOf({ chargeOutCents: 15000, dayHours: null }, calc).dayCents).toBe(120000);
  });

  /* a blank rate follows the calculator's recommendation, as Quoting's
     "From the calculator" says (30 November 2026); what it says you
     charge is the fallback for a calculator not yet ready */
  it("follows the Rate Calculator's recommendation, and what it says you charge without one", () => {
    expect(orgDayOf(none, calc).rate).toEqual({ perHourCents: 16500, from: "recommended" });
    expect(orgDayOf(none, { ...calc, recommendedCents: null }).rate).toEqual({ perHourCents: 14000, from: "charged" });
  });

  it("is nothing set nowhere — no day, never a figure of ours", () => {
    expect(orgDayOf(none, null)).toMatchObject({ rate: null, serviceRate: null, hours: null, dayCents: null, cost: { install: null, service: null } });
    expect(orgDayOf({ chargeOutCents: 15000, dayHours: null }, null).dayCents).toBeNull();
  });
});

describe("two rates and what an hour costs", () => {
  const full = { ...calc, recommendedServiceCents: 14400, breakEvenCents: { install: 12000, service: 11600 } };

  it("takes each from the calculator unless Quoting has its own", () => {
    const day = orgDayOf({ chargeOutCents: 14500, dayHours: 8 }, full);
    expect(day.rate).toEqual({ perHourCents: 14500, from: "quoting" });
    expect(day.serviceRate).toEqual({ perHourCents: 14400, from: "recommended" });
    expect(day.cost).toEqual({ install: { perHourCents: 12000, from: "calculator" }, service: { perHourCents: 11600, from: "calculator" } });
    const own = orgDayOf({ chargeOutCents: 14500, dayHours: 8, serviceRateCents: 13000, labourCostCents: 11000 }, full);
    expect(own.serviceRate).toEqual({ perHourCents: 13000, from: "quoting" });
    expect(own.cost.service).toEqual({ perHourCents: 11000, from: "quoting" });
  });

  it("charges service at install's rate when there's no service rate anywhere", () => {
    expect(orgDayOf({ chargeOutCents: 14500, dayHours: 8 }, null).serviceRate).toEqual({ perHourCents: 14500, from: "quoting" });
  });

  it("charges a job on its side: its rate, its day and its hour's cost", () => {
    const day = orgDayOf({ chargeOutCents: 14500, dayHours: 8 }, full);
    const svc = daySide(day, "service");
    expect(svc.rate?.perHourCents).toBe(14400);
    expect(svc.dayCents).toBe(115200);
    expect(hourCostCentsOf(svc)).toBe(11600);
    expect(hourCostCentsOf(daySide(day, "install"))).toBe(12000);
  });

  it("puts Service and Maintenance on the service side, everything else on install", () => {
    expect(sideOfRole("service")).toBe("service");
    expect(sideOfRole("maintenance")).toBe("service");
    for (const r of ["install", "construction", "warranty", "other", null]) expect(sideOfRole(r)).toBe("install");
  });
});
