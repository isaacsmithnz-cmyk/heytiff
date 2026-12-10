/* HOME'S MONEY (Isaac, 10 December 2026, "Yes, build it"): Week, Month,
   Quarter and Year out of what Xero answered, each beside the same stretch
   before it, a period still running beside the same days of the last. */

import { change, dayWindows, fyOf, fyWords, moneyPeriods, weekPeriods, weekWindows, workingDays, yearCalls, type MoneyFacts } from "../money-periods";

const at = (s: string) => new Date(`${s}T00:00:00Z`);
const m = (income: number, profit = income / 5) => ({ income, profit });

it("(F) counts Monday to Friday, both ends in", () => {
  expect(workingDays(at("2026-12-07"), at("2026-12-13"))).toBe(5);
  expect(workingDays(at("2026-12-01"), at("2026-12-31"))).toBe(23);
  expect(workingDays(at("2026-12-12"), at("2026-12-13"))).toBe(0);
});

it("(F) asks Xero once a calendar year, back to the July before the oldest financial year shown", () => {
  // 2026-27 is this financial year: shown back to 2023-24, set beside 2022-23 from July 2022
  expect(yearCalls("2026-12-10")).toEqual([
    { year: 2022, month: 12 },
    { year: 2023, month: 12 },
    { year: 2024, month: 12 },
    { year: 2025, month: 12 },
    { year: 2026, month: 12 },
  ]);
  // in March, this financial year began last July: one year further back
  expect(yearCalls("2026-03-02")[0]).toEqual({ year: 2021, month: 12 });
  expect(yearCalls("2026-03-02").at(-1)).toEqual({ year: 2026, month: 3 });
});

it("(F) sets a period still running beside the same days of the one before", () => {
  expect(dayWindows("2026-12-10")).toEqual([
    { key: "month", from: "2026-11-01", to: "2026-11-10" },
    { key: "quarter", from: "2026-07-01", to: "2026-09-09" },
    { key: "year", from: "2025-07-01", to: "2025-12-10" },
  ]);
  // the quarter by days in: 1 Oct to 10 Dec is 71 days, as 1 Jul to 9 Sep is
  // a day past the end of a shorter month stops at its end
  expect(dayWindows("2026-03-31")[0]).toEqual({ key: "month", from: "2026-02-01", to: "2026-02-28" });
  // January's month before is last December
  expect(dayWindows("2027-01-05")[0]).toEqual({ key: "month", from: "2026-12-01", to: "2026-12-05" });
  expect(dayWindows("2027-01-05")[1]).toEqual({ key: "quarter", from: "2026-10-01", to: "2026-10-05" });
});

it("(F) asks for 26 weeks by Monday, the week before them, and this week's days a week back", () => {
  const w = weekWindows("2026-12-10");
  expect(w).toHaveLength(28);
  expect(w[26]).toEqual({ key: "2026-12-07", from: "2026-12-07", to: "2026-12-10" });
  expect(w[25]).toEqual({ key: "2026-11-30", from: "2026-11-30", to: "2026-12-06" });
  expect(w[27]).toEqual({ key: "week", from: "2026-11-30", to: "2026-12-03" });
});

const facts: MoneyFacts = {
  today: "2026-12-10",
  months: {
    "2025-11": m(80_000),
    "2025-12": m(60_000),
    "2026-10": m(90_000),
    "2026-11": m(100_000),
    "2026-12": m(30_000),
  },
  days: { month: m(25_000), quarter: m(120_000), year: m(500_000) },
};

it("(F) Month: the month so far beside the same days last month, a whole month beside itself a year back", () => {
  const ps = moneyPeriods("month", facts);
  const now = ps.at(-1)!;
  expect(now).toMatchObject({ label: "December 2026", partial: true, sub: "so far, to 10 Dec", income: 30_000, cmp: m(25_000), cph: "than 1 to 10 November" });
  const nov = ps.at(-2)!;
  expect(nov).toMatchObject({ label: "November 2026", partial: false, sub: "21 working days", income: 100_000, cmp: m(80_000), cph: "than November 2025" });
  // nothing on record before November 2025: those months are left off
  expect(ps[0].label).toBe("November 2025");
  // nothing a year back: nothing to set it beside
  expect(ps.find((p) => p.label === "October 2026")!.cmp).toBeNull();
});

it("(F) Quarter: three months together, the one running beside last quarter's same days", () => {
  const ps = moneyPeriods("quarter", facts);
  const now = ps.at(-1)!;
  expect(now).toMatchObject({ label: "Oct to Dec 2026", partial: true, income: 220_000, cmp: m(120_000), cph: "than 1 Jul to 9 Sep" });
  expect(ps.find((p) => p.label === "Oct to Dec 2025")).toMatchObject({ income: 140_000, partial: false });
});

it("(F) Year is the financial year, July to June: the first with money says so, and this one so far is beside last year's to this date", () => {
  const ps = moneyPeriods("year", facts);
  expect(ps.map((p) => p.label)).toEqual(["2025–26 financial year", "2026–27 financial year"]);
  // 2025-26 is November and December 2025, and October and November 2026 are in 2026-27
  expect(ps[0]).toMatchObject({ short: "2025–26", income: 140_000, cmp: null, cph: "the first year on record", sub: "261 working days" });
  expect(ps[1]).toMatchObject({ short: "2026–27", income: 220_000, partial: true, cmp: m(500_000), cph: "than 1 Jul to 10 Dec 2025" });
  // in March, last year's same days run across the new year
  expect(moneyPeriods("year", { ...facts, today: "2027-03-02" }).at(-1)!.cph).toBe("than 1 Jul 2025 to 2 Mar 2026");
});

it("(F) knows the financial year a day is in", () => {
  expect(fyOf("2026-07-01")).toBe(2026);
  expect(fyOf("2026-06-30")).toBe(2025);
  expect(fyWords(2026)).toBe("2026–27");
});

it("(F) Week: each week beside the one before, this week beside the same days last week", () => {
  const weeks = { "2026-11-23": m(10_000), "2026-11-30": m(12_000), "2026-12-07": m(5_000), week: m(4_000) };
  const ps = weekPeriods("2026-12-10", weeks);
  expect(ps.map((p) => p.label)).toEqual(["Week of 23 Nov", "Week of 30 Nov", "This week"]);
  expect(ps[1]).toMatchObject({ income: 12_000, cmp: m(10_000), cph: "than the week before", sub: "5 working days" });
  expect(ps[2]).toMatchObject({ income: 5_000, cmp: m(4_000), cph: "than Mon to Thu last week", partial: true });
  expect(weekPeriods("2026-12-07", { "2026-12-07": m(1_000), week: m(900) }).at(-1)!.cph).toBe("than Monday last week");
});

it("(F) says how much more or less, a loss that shrinks reading as up", () => {
  expect(change(112, 100)).toEqual({ pct: 12, way: "up" });
  expect(change(80, 100)).toEqual({ pct: 20, way: "down" });
  expect(change(100, 100)).toEqual({ pct: 0, way: "same" });
  expect(change(50, 0)).toEqual({ pct: 0, way: "same" });
  expect(change(-500, -1_000)).toEqual({ pct: 50, way: "up" });
});
