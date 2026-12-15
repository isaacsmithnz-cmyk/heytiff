import {
  buildYear,
  halfEnds,
  halfOf,
  halfStarts,
  monthPlus,
  stretchWords,
  tidyStretch,
  yearMonths,
  yearOn,
  type PlanJob,
  type YearInput,
} from "../year";
import { kindOfCategory } from "../year-kind";

const job = (over: Partial<PlanJob>): PlanJob => ({
  uuid: "j1",
  number: "3570",
  client: "Exampleton Pty Ltd",
  suburb: "Exampleton",
  hue: "green",
  kind: "project",
  category: "Construction Project",
  address: "1 Example St, Exampleton",
  wonOn: "2026-11-02",
  ...over,
});

const base = (over: Partial<YearInput>): YearInput => ({
  today: "2026-12-15",
  first: "2026-12",
  jobs: [],
  bookings: [],
  plans: [],
  services: [],
  load: [],
  away: [],
  shut: [],
  team: new Map(),
  ...over,
});

describe("the year's halves", () => {
  it("runs twelve months from the first, the year said on the first and on January", () => {
    const m = yearMonths("2026-12");
    expect(m).toHaveLength(12);
    expect(m[0]).toEqual({ key: "2026-12", label: "Dec 2026" });
    expect(m[1]).toEqual({ key: "2027-01", label: "Jan 2027" });
    expect(m[2]).toEqual({ key: "2027-02", label: "Feb" });
    expect(m[11]!.key).toBe("2027-11");
  });

  it("steps months over a year's end, both ways", () => {
    expect(monthPlus("2026-12", 1)).toBe("2027-01");
    expect(monthPlus("2027-01", -1)).toBe("2026-12");
    expect(monthPlus("2026-12", 24)).toBe("2028-12");
  });

  it("puts the 15th in a month's first half and the 16th in its second", () => {
    expect(halfOf("2026-12", "2026-12-15")).toBe(0);
    expect(halfOf("2026-12", "2026-12-16")).toBe(1);
    expect(halfOf("2026-12", "2027-03-01 07:30:00")).toBe(6);
    expect(halfOf("2026-12", "2027-11-30")).toBe(23);
    expect(halfOf("2026-12", "2027-12-01")).toBeNull();
    expect(halfOf("2026-12", "2026-11-30")).toBeNull();
  });

  it("ends a February's second half on its last day", () => {
    expect(halfStarts("2026-12", 5)).toBe("2027-02-16");
    expect(halfEnds("2026-12", 5)).toBe("2027-02-28");
    expect(halfEnds("2027-12", 5)).toBe("2028-02-29");
  });

  it("keeps a year on to the month's length", () => {
    expect(yearOn("2024-02-29")).toBe("2025-02-28");
    expect(yearOn("2026-03-12")).toBe("2027-03-12");
  });
});

describe("a stretch", () => {
  it("is kept to halves, and refuses one that runs backwards or past two years", () => {
    expect(tidyStretch("2027-03-04", "2027-05-20")).toEqual({ startsOn: "2027-03-01", endsOn: "2027-05-31" });
    expect(tidyStretch("2027-03-20", "2027-03-02")).toBeNull();
    expect(tidyStretch("2027-01-01", "2029-06-30")).toBeNull();
    expect(tidyStretch("March", "2027-05-20")).toBeNull();
  });

  it("says itself in months", () => {
    expect(stretchWords("2027-03-01", "2027-03-31")).toBe("March");
    expect(stretchWords("2027-03-01", "2027-03-15")).toBe("early March");
    expect(stretchWords("2027-03-16", "2027-03-31")).toBe("late March");
    expect(stretchWords("2027-03-01", "2027-05-31")).toBe("March to May");
    expect(stretchWords("2027-03-16", "2027-05-15")).toBe("late March to early May");
  });
});

describe("a category's kind", () => {
  it("is a project when it's install work named a project, and maintenance by its role", () => {
    expect(kindOfCategory("install", "Construction Project ")).toBe("project");
    expect(kindOfCategory("install", "Install")).toBeNull();
    expect(kindOfCategory("maintenance", "Annual Maintenance ")).toBe("maintenance");
    expect(kindOfCategory("service", "Service Call")).toBeNull();
  });
});

describe("the year", () => {
  it("sums the Schedule's days into each month, and says nothing where there are no hours", () => {
    const y = buildYear(
      base({
        load: [
          { dayISO: "2026-12-16", bookedMinutes: 300, capacityMinutes: 600 },
          { dayISO: "2026-12-17", bookedMinutes: 600, capacityMinutes: 600 },
          { dayISO: "2027-01-04", bookedMinutes: 120, capacityMinutes: 0 },
        ],
      })
    );
    expect(y.load[0]).toEqual({ key: "2026-12", bookedMinutes: 900, capacityMinutes: 1200, pct: 75 });
    expect(y.load[1]!.pct).toBeNull();
  });

  it("draws a project's planned stretches and its booked days, and leaves one with neither To plan", () => {
    const y = buildYear(
      base({
        jobs: [job({}), job({ uuid: "j2", number: "3655" })],
        plans: [{ id: "p1", jobUuid: "j1", stage: "Rough-in", startsOn: "2027-03-01", endsOn: "2027-04-15" }],
        bookings: [
          { jobUuid: "j1", day: "2027-01-12", minutes: 0 },
          { jobUuid: "j1", day: "2027-01-12", minutes: 0 },
          { jobUuid: "j1", day: "2027-01-13", minutes: 0 },
        ],
      })
    );
    expect(y.projects).toHaveLength(1);
    expect(y.projects[0]!.bars).toEqual([{ id: "p1", stage: "Rough-in", from: 6, to: 8, startsOn: "2027-03-01", endsOn: "2027-04-15" }]);
    expect(y.projects[0]!.booked).toEqual([{ h: 2, days: 2 }]);
    expect(y.projects[0]!.next).toBe("2027-01-12");
    expect(y.toPlan.map((t) => t.job.number)).toEqual(["3655"]);
  });

  it("draws a stretch that began before the year from its first half", () => {
    const y = buildYear(base({ jobs: [job({})], plans: [{ id: "p1", jobUuid: "j1", stage: null, startsOn: "2026-10-01", endsOn: "2027-01-15" }] }));
    expect(y.projects[0]!.bars[0]).toMatchObject({ from: 0, to: 2 });
  });

  it("gives maintenance its firmest month: booked, then planned, then a year after the last service, else To plan", () => {
    const m = (uuid: string, address: string) => job({ uuid, number: uuid, kind: "maintenance", category: "Annual Maintenance", address });
    const y = buildYear(
      base({
        jobs: [m("booked", "1 A St"), m("planned", "2 B St"), m("due", "3 C St"), m("late", "4 D St"), m("unknown", "5 E St")],
        bookings: [{ jobUuid: "booked", day: "2027-02-03", minutes: 0 }],
        plans: [{ id: "p9", jobUuid: "planned", stage: null, startsOn: "2027-04-16", endsOn: "2027-04-30" }],
        services: [
          { address: "3 c st", day: "2026-03-20" },
          { address: "3 C St.", day: "2025-03-01" },
          { address: "4 D St", day: "2025-08-01" },
          { address: "1 A St", day: "2026-02-01" },
        ],
      })
    );
    const by = new Map(y.maintenance.map((l) => [l.job.uuid, l]));
    expect(by.get("booked")).toMatchObject({ state: "booked", h: 4, day: "2027-02-03" });
    expect(by.get("planned")).toMatchObject({ state: "planned", h: 9, planId: "p9" });
    expect(by.get("due")).toMatchObject({ state: "due", h: 7, day: "2027-03-20", lastDone: "2026-03-20" });
    expect(by.get("late")).toMatchObject({ state: "late", h: 0, day: "2026-08-01" });
    expect(y.toPlan.map((t) => [t.job.uuid, t.why])).toEqual([["unknown", "no-history"]]);
    expect(y.maintenance[0]!.state).toBe("late");
    expect(y.counts[0]).toMatchObject({ late: 1 });
    expect(y.counts[3]).toMatchObject({ due: 1 });
  });

  it("counts a service done this month", () => {
    const y = buildYear(base({ services: [{ address: "1 A St", day: "2026-12-03" }, { address: "2 B St", day: "2026-12-20" }] }));
    expect(y.counts[0]!.done).toBe(1);
  });

  it("puts the counted team's days off in their halves, a day once, said in the word said most", () => {
    const y = buildYear(
      base({
        team: new Map([["S1", "Alex Example"]]),
        away: [
          { staffUuid: "s1", day: "2027-01-04", label: "Holidays" },
          { staffUuid: "s1", day: "2027-01-05", label: "Holidays" },
          { staffUuid: "s1", day: "2027-01-05", label: "TAFE" },
          { staffUuid: "s2", day: "2027-01-05", label: "Holidays" },
        ],
        shut: [{ day: "2026-12-25", label: "Christmas Day", kind: "holiday" }],
      })
    );
    expect(y.away).toEqual([{ staffUuid: "S1", name: "Alex Example", marks: [{ h: 2, days: 2, label: "Holidays" }] }]);
    expect(y.shut).toEqual([{ h: 1, days: 1, label: "Christmas Day" }]);
  });
});
