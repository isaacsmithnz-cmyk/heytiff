import { dowOfISO, expectedOn, scheduledPeople, worksAs } from "../who-works";
import { capacityForDay } from "@/lib/workboard/capacity";

/* Who works, from one setting (Isaac, 29 November 2026: "fix it so one
   setting fixes all, including timesheets. its telling me i need to pay all
   the contractors on the books full time"): a person's Status, Employment
   type and Normal week decide the Schedule and the day's capacity, as the
   employment type already decides the timesheet. */

const WEEKDAYS = [0, 1, 2, 3, 4];
const MON = "2026-11-30";
const FRI = "2026-12-04";
const SAT = "2026-12-05";

describe("what a person's page makes them", () => {
  it("full-time, part-time and an apprentice are the team, on the business's days or their own", () => {
    expect(worksAs({ status: "Active", employment_type: "Full-time" }, WEEKDAYS)).toEqual({ kind: "team", days: WEEKDAYS });
    expect(worksAs({ status: "Active", employment_type: "Apprentice" }, WEEKDAYS)).toEqual({ kind: "team", days: WEEKDAYS });
    expect(worksAs({ status: "Active", employment_type: "Part-time", work_days: [0, 1, 2] }, WEEKDAYS)).toEqual({ kind: "team", days: [0, 1, 2] });
    /* no type said is the timesheet's own reading: permanent */
    expect(worksAs({ status: "Active", employment_type: null }, WEEKDAYS).kind).toBe("team");
    /* an empty set of own days is "no set days", kept */
    expect(worksAs({ status: "Active", employment_type: "Full-time", work_days: [] }, WEEKDAYS)).toEqual({ kind: "team", days: [] });
  });

  it("a subcontractor or a casual is on it only when booked; someone inactive, whatever their type, is gone", () => {
    expect(worksAs({ status: "Active", employment_type: "Subcontractor" }, WEEKDAYS).kind).toBe("booked");
    expect(worksAs({ status: "Active", employment_type: "contractor" }, WEEKDAYS).kind).toBe("booked");
    expect(worksAs({ status: "Active", employment_type: "Casual" }, WEEKDAYS).kind).toBe("booked");
    expect(worksAs({ status: "Inactive", employment_type: "Full-time" }, WEEKDAYS).kind).toBe("gone");
  });

  it("is expected on one of their days only", () => {
    expect(dowOfISO(MON)).toBe(0);
    expect(dowOfISO(SAT)).toBe(5);
    const part = worksAs({ status: "Active", employment_type: "Part-time", work_days: [0, 1, 2] }, WEEKDAYS);
    expect(expectedOn(part, MON)).toBe(true);
    expect(expectedOn(part, FRI)).toBe(false);
    expect(expectedOn(worksAs({ employment_type: "Subcontractor" }, WEEKDAYS), MON)).toBe(false);
  });
});

describe("the Schedule's people", () => {
  const everyone = ["full", "part", "sub", "gone", "unlinked-on", "unlinked-off"].map((uuid) => ({ uuid, name: uuid }));
  const who = new Map([
    ["full", worksAs({ employment_type: "Full-time" }, WEEKDAYS)],
    ["part", worksAs({ employment_type: "Part-time", work_days: [0, 1] }, WEEKDAYS)],
    ["sub", worksAs({ employment_type: "Subcontractor" }, WEEKDAYS)],
    ["gone", worksAs({ status: "Inactive", employment_type: "Full-time" }, WEEKDAYS)],
  ]);
  const counted = new Set(["unlinked-on"]);
  const names = (days: string[]) => scheduledPeople(everyone, days, who, counted).map((p) => p.uuid);

  it("the team on their days, and someone with no page by the Schedule's switch; never a subcontractor or someone inactive", () => {
    expect(names([MON])).toEqual(["full", "part", "unlinked-on"]);
    expect(names([FRI])).toEqual(["full", "unlinked-on"]);
    /* a week holds whoever works any day of it */
    expect(names([MON, FRI])).toEqual(["full", "part", "unlinked-on"]);
    expect(names([SAT])).toEqual(["unlinked-on"]);
  });
});

describe("the day's capacity", () => {
  it("counts someone only on their own working days", () => {
    const allocation = [
      { staffUuid: "full", name: "Full", included: true, dailyMinutes: 480 },
      { staffUuid: "part", name: "Part", included: true, dailyMinutes: 480, days: [0, 1] },
      { staffUuid: "sub", name: "Sub", included: false, dailyMinutes: 480, days: [] },
    ];
    expect(capacityForDay(MON, allocation)).toBe(960);
    expect(capacityForDay(FRI, allocation)).toBe(480);
  });
});
