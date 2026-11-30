/* THE BUSINESS'S DAY — what one person's day on site costs: its charge-out
   rate times its working hours (Isaac, 2026-10-04: "Day rate only the charge
   out rate by set work hours… there are to be no made up figures.
   Everything has to come from the orgs own settings").

   Each is set on the Quoting page, so a business can quote without
   finishing its Rate Calculator ("make sure that you can set the rate
   without completing the rate calc"). Left blank there, each comes from the
   Rate Calculator: the install rate it charges, else the one it recommends
   once it has enough to say; its working hours. Set nowhere, it is nothing —
   never a figure of ours. Pure: the Quoting page, the quote's labour and
   the build-up read the same answer. */

/** What the business's Rate Calculator says, when it has one. */
export type CalcDay = {
  chargedCents: number | null;
  recommendedCents: number | null;
  /** its service rate, and what an hour costs on each side (break-even) */
  recommendedServiceCents?: number | null;
  breakEvenCents?: { install: number | null; service: number | null };
  workingHours: number | null;
};

/* TWO RATES AND WHAT AN HOUR COSTS (Isaac, 30 November 2026: "should be
   able to override both options", then "Yes, build it" to the Quoting mock).
   Install and service each have a rate, and an hour has a cost; each comes
   from the Rate Calculator unless Quoting has its own figure, which is kept
   until cleared. A job is charged by its ServiceM8 category: Service and
   Maintenance at the service rate and cost, everything else at install's. */
export type JobSide = "install" | "service";

export type HourCost = { perHourCents: number; from: "quoting" | "calculator" };

export type RateFrom = "quoting" | "charged" | "recommended";

export type OrgDay = {
  /** the charge-out rate, cents an hour: install's, or after `daySide` the job's */
  rate: { perHourCents: number; from: RateFrom } | null;
  /** the service rate; Quoting's, else the calculator's, else install's */
  serviceRate: { perHourCents: number; from: RateFrom } | null;
  /** what an hour costs on each side; null leaves it to the rate less the target */
  cost: { install: HourCost | null; service: HourCost | null };
  /** which side `rate` is, once a job has said */
  side?: JobSide;
  /** the working day, hours */
  hours: { hours: number; from: "quoting" | "rate_calc" } | null;
  /** one person's day on site: the rate times the hours, when both are set */
  dayCents: number | null;
};

const positive = (n: number | null | undefined): n is number => typeof n === "number" && Number.isFinite(n) && n > 0;

export function orgDayOf(
  set: { chargeOutCents: number | null; dayHours: number | null; serviceRateCents?: number | null; labourCostCents?: number | null },
  calc: CalcDay | null
): OrgDay {
  const rate: OrgDay["rate"] = positive(set.chargeOutCents)
    ? { perHourCents: Math.round(set.chargeOutCents), from: "quoting" }
    : positive(calc?.recommendedCents)
      ? { perHourCents: Math.round(calc.recommendedCents), from: "recommended" }
      : positive(calc?.chargedCents)
        ? { perHourCents: Math.round(calc.chargedCents), from: "charged" }
        : null;
  const hours: OrgDay["hours"] = positive(set.dayHours)
    ? { hours: set.dayHours, from: "quoting" }
    : positive(calc?.workingHours)
      ? { hours: calc.workingHours, from: "rate_calc" }
      : null;
  const serviceRate: OrgDay["serviceRate"] = positive(set.serviceRateCents)
    ? { perHourCents: Math.round(set.serviceRateCents), from: "quoting" }
    : positive(calc?.recommendedServiceCents)
      ? { perHourCents: Math.round(calc.recommendedServiceCents), from: "recommended" }
      : rate;
  const costOf = (side: JobSide): HourCost | null =>
    positive(set.labourCostCents)
      ? { perHourCents: Math.round(set.labourCostCents), from: "quoting" }
      : positive(calc?.breakEvenCents?.[side])
        ? { perHourCents: Math.round(calc.breakEvenCents[side]), from: "calculator" }
        : null;
  return {
    rate,
    serviceRate,
    cost: { install: costOf("install"), service: costOf("service") },
    hours,
    dayCents: rate && hours ? Math.round(rate.perHourCents * hours.hours) : null,
  };
}

/** The day as a job on one side is charged: its rate, and its day at that rate. */
export function daySide(day: OrgDay, side: JobSide): OrgDay {
  const rate = side === "service" ? day.serviceRate : day.rate;
  return { ...day, rate, side, dayCents: rate && day.hours ? Math.round(rate.perHourCents * day.hours.hours) : null };
}

/** What an hour costs on the job's side, or null to leave it to the rate less the target. */
export function hourCostCentsOf(day: OrgDay): number | null {
  return (day.side === "service" ? day.cost?.service : day.cost?.install)?.perHourCents ?? null;
}

/** Which side a job's category role puts it on. */
export function sideOfRole(role: string | null | undefined): JobSide {
  return role === "service" || role === "maintenance" ? "service" : "install";
}

/** Where a figure came from, in a few words. */
export function rateFromWords(from: RateFrom): string {
  return from === "quoting" ? "set here" : from === "charged" ? "what your Rate Calculator says you charge" : "your Rate Calculator's recommendation";
}
