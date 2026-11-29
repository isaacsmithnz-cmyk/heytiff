import { DEFAULT_SETTINGS, derive, type DayEntry, type WeekCtx, type WeekDay } from "@/components/timepay/logic";
import { checkWords, checksByDay } from "../day-checks";

/* The phone's Approvals says derive's reasons beside their days: every
   bullet the review card would show has its day's words, and no more. */

const week: WeekDay[] = [
  ["MON", 16, "Nov"],
  ["TUE", 17, "Nov"],
  ["WED", 18, "Nov"],
  ["THU", 19, "Nov"],
  ["FRI", 20, "Nov"],
  ["SAT", 21, "Nov"],
  ["SUN", 22, "Nov"],
];
const W = (i: string, o: string, h: number): DayEntry => ({ t: "work", in: i, out: o, h });
const ctx: WeekCtx = { week, today: 7, through: 6, certMissing: [3] };
const person = (days: DayEntry[]) => ({ id: "s", name: "Ben Carter", role: "", rate: null, days });

describe("derive's checks", () => {
  it("puts each bullet's reason on its own day", () => {
    const d = derive(
      person([W("07:00", "15:00", 8), W("07:00", "17:00", 10), W("07:00", "15:00", 8), { t: "sick", h: 8 }, W("07:00", "13:00", 6), { t: "empty" }, { t: "empty" }]),
      DEFAULT_SETTINGS,
      ctx,
    );
    expect(d.checks).toHaveLength(d.bullets.length);
    expect(Object.fromEntries(checksByDay(d.checks))).toEqual({
      1: ["2 h time and a half"],
      3: ["Sick, no certificate yet"],
      4: ["Short, 6 h of 8 h"],
    });
  });

  it("says a missing day and a day not worked", () => {
    const d = derive(person([{ t: "off" }, { t: "empty" }, W("07:00", "15:00", 8), W("07:00", "15:00", 8), W("07:00", "15:00", 8), { t: "empty" }, { t: "empty" }]), DEFAULT_SETTINGS, ctx);
    expect(Object.fromEntries(checksByDay(d.checks))).toEqual({ 0: ["Not worked, and not booked as leave"], 1: ["Nothing logged"] });
  });

  it("says weekend rates and double time", () => {
    const d = derive(person([W("06:00", "19:00", 13), W("07:00", "15:00", 8), W("07:00", "15:00", 8), W("07:00", "15:00", 8), W("07:00", "15:00", 8), W("07:00", "11:00", 4), { t: "empty" }]), DEFAULT_SETTINGS, ctx);
    expect(Object.fromEntries(checksByDay(d.checks))).toEqual({ 0: ["4 h time and a half, 1 h double time"], 5: ["4 h at Saturday rates"] });
  });
});

describe("checkWords", () => {
  it("says hours over plainly when night hours are in the day", () => {
    expect(checkWords({ day: 0, kind: "over", h: 1.5 })).toBe("1.5 h over");
  });
  it("says a sick day with its certificate as sick leave", () => {
    expect(checkWords({ day: 0, kind: "sick", h: 8, certMissing: false })).toBe("Sick leave");
  });
});
