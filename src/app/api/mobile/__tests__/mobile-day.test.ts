/**
 * @jest-environment node
 */

/* Your day on the phone, the three things it decides: where the day went to
   the quarter hour (summarise), whose time a job's is when ServiceM8 checked
   the person in too (mergeJobs), and whether a clocked day goes on the
   timesheet at all (sheetCall: the normal day is a floor). Drawn on Alex
   Lorenz's real Tuesday, 27 October 2026, with one stop added on the way
   past, as the mock is. */

jest.mock("server-only", () => ({}));
let employment: string | null = "Full-time";
jest.mock("@/lib/supabase-server", () => ({
  supabaseAdmin: {
    from: () => {
      const q = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: { employment_type: employment } }) };
      return q;
    },
  },
}));
jest.mock("@/lib/workboard/projects-query", () => ({ staffIdFor: async () => "card-alex" }));
jest.mock("@/lib/timepay/query", () => ({
  getPaySettings: async () => ({ settings: { workDays: [0, 1, 2, 3, 4], defaultStart: "7:00 AM", defaultEnd: "3:00 PM" } }),
  shiftDefaultsFor: async () => ({ hours: new Map(), workDays: new Map() }),
}));
jest.mock("@/lib/timepay/leave-query", () => ({
  stateFor: async () => "NSW",
  holidaysInSpan: async () => [{ date: "2026-11-03", name: "A public holiday" }],
  approvedInSpan: async () => [
    { staffId: "card-alex", startDate: "2026-11-05", endDate: "2026-11-06" },
    { staffId: "card-someone-else", startDate: "2026-10-29", endDate: "2026-10-29" },
  ],
}));
jest.mock("@/app/actions/timepay", () => ({ saveDay: async () => ({ ok: true }) }));
jest.mock("@/lib/timepay/page-data", () => ({}));
jest.mock("@/app/actions/sm8-booking-queue", () => ({}));
jest.mock("@/lib/integrations/sm8-drain", () => ({}));
jest.mock("@auth0/nextjs-auth0/server", () => ({ Auth0Client: class {} }));

import { AWAY_KEPT_MS, arrivedOf, clockOnPlan, cutOffice, cutStints, finishedLately, overlapsAny, hasLife, joinDay, mayCarryOn, QUICK_BACK_ON_MS, mayUndo, mergeJobs, normalStartOn, paidFromOf, recentWindow, reopenOffice, rosteredDays, sheetCall, stintTimes, summarise, timeOf, toQuarter, type DayJob } from "@/lib/mobile/day";
import type { MobileCtx } from "@/lib/mobile/auth";

/* 27 October 2026 is daylight time in Sydney: +11:00 */
const at = (hm: string) => new Date(`2026-10-27T${hm}:00+11:00`).toISOString();
const job = (n: string, from: string, until: string | null, how: DayJob["how"] = "phone"): DayJob => ({
  jobUuid: `j-${n}`,
  number: n,
  where: "",
  from: at(from),
  until: until ? at(until) : null,
  how,
});

test("a time goes to the nearest quarter hour", () => {
  expect(toQuarter(at("07:27"))).toBe(at("07:30"));
  expect(toQuarter(at("10:51"))).toBe(at("10:45"));
  expect(toQuarter(at("10:52"))).toBe(at("10:45"));
  expect(toQuarter(at("10:53"))).toBe(at("11:00"));
  expect(toQuarter(at("06:56"))).toBe(at("07:00"));
});

test("Alex's day comes to 8 h: four jobs, the office and travel, to the quarter hour", () => {
  const s = summarise(
    { onAt: at("06:56"), until: at("15:02") },
    [job("3215", "07:27", "09:25"), job("3426", "10:13", "10:51"), job("3287", "11:48", "12:45"), job("3304", "12:55", "13:25")],
    [
      { from: at("06:56"), until: at("07:14") },
      { from: at("13:58"), until: null },
    ]
  );
  expect([s.from, s.until, s.minutes]).toEqual([at("07:00"), at("15:00"), 480]);
  expect(s.jobs.map((j) => [j.number, j.minutes])).toEqual([
    ["3215", 120],
    ["3426", 30],
    ["3287", 60],
    ["3304", 30],
  ]);
  expect(s.office.minutes).toBe(75);
  expect(s.travel).toBe(165);
  expect(s.jobs.reduce((n, j) => n + j.minutes, 0) + s.office.minutes + s.travel).toBe(s.minutes);
});

test("a stop that rounds to nothing is left out, and nothing runs outside the day", () => {
  const s = summarise({ onAt: at("07:00"), until: at("15:00") }, [job("3304", "12:46", "12:52"), job("3215", "06:40", "07:40")], []);
  expect(s.jobs.map((j) => [j.number, j.from, j.minutes])).toEqual([["3215", at("07:00"), 45]]);
});

test("ServiceM8's own check-in wins on the same job at the same time; the phone's stints fill the rest and are the ones to send", () => {
  const name = (u: string) => ({ jobUuid: u, number: u.slice(2), where: "" });
  const stints = [
    { id: "c-1", jobUuid: "j-3215", inAt: at("07:28"), outAt: at("09:24") },
    { id: "c-2", jobUuid: "j-3304", inAt: at("12:55"), outAt: at("13:25"), reason: "site_meeting" },
  ];
  const theirs = [{ jobUuid: "J-3215", from: at("07:27"), until: at("09:25") }];
  const { jobs, toSend } = mergeJobs(stints, theirs, name, at("15:00"));
  expect(jobs.map((j) => [j.jobUuid.toLowerCase(), j.how])).toEqual([
    ["j-3215", "servicem8"],
    ["j-3304", "phone"],
  ]);
  expect(toSend.map((s) => s.id)).toEqual(["c-2"]);
  expect(jobs[1]!.stintId).toBe("c-2");
  expect(jobs[1]!.reason).toBe("site_meeting");
});

test("the normal day is a floor: a short or normal rostered day leaves it standing, only more is written", () => {
  const day = { entered: false, rostered: true, casual: false, normalDay: 8 };
  expect(sheetCall({ ...day, hours: 7.25 })).toBe("normal");
  expect(sheetCall({ ...day, hours: 8 })).toBe("normal");
  expect(sheetCall({ ...day, hours: 8.5 })).toBe("write");
  expect(sheetCall({ ...day, rostered: false, hours: 4 })).toBe("write");
  expect(sheetCall({ ...day, casual: true, hours: 5 })).toBe("write");
  expect(sheetCall({ ...day, entered: true, hours: 10 })).toBe("kept");
});

test("a job's times are changed only to times inside the day, in order, none still to come", () => {
  const day = { onAt: at("07:00"), now: Date.parse(at("15:00")) };
  expect(stintTimes({ ...day, from: at("09:00"), until: at("10:30") })).toEqual({ from: at("09:00"), until: at("10:30") });
  expect(stintTimes({ ...day, from: at("06:30"), until: at("08:00") })).toEqual({ error: "That's before you clocked on." });
  expect(stintTimes({ ...day, from: at("10:30"), until: at("09:00") })).toEqual({ error: "It has to finish after it starts." });
  expect(stintTimes({ ...day, from: at("14:00"), until: at("17:00") })).toEqual({ error: "That time hasn't come yet." });
  expect(stintTimes({ ...day, from: "soon", until: at("10:00") })).toEqual({ error: "Pick the time." });
});

/* the review of 29 October 2026: the sheet offers quarter hours, so on at 7:05 its
   7:00 and, at 2:53, its 3:00 are the day's start and now, not refusals */
test("a time rounded to the quarter just past the day's start or now is held to it", () => {
  const day = { onAt: at("07:05"), now: Date.parse(at("14:53")) };
  expect(stintTimes({ ...day, from: at("07:00"), until: at("09:00") })).toEqual({ from: at("07:05"), until: at("09:00") });
  expect(stintTimes({ ...day, from: at("13:00"), until: at("15:00") })).toEqual({ from: at("13:00"), until: at("14:53") });
  expect(stintTimes({ ...day, from: at("06:45"), until: at("09:00") })).toEqual({ error: "That's before you clocked on." });
});

test("the morning reminder's days: the days you're rostered on, less public holidays and your approved leave; a casual, none", async () => {
  const ctx = { orgId: "org-1", userId: "auth0|alex" } as MobileCtx;
  /* Wed 28 Oct for eight days: Thu 29, Fri 30, Mon 2, and Tue 3 is a holiday here, Wed 4, Thu 5 and Fri 6 his leave */
  expect(await rosteredDays(ctx, "2026-10-28")).toEqual(["2026-10-28", "2026-10-29", "2026-10-30", "2026-11-02", "2026-11-04"]);
  employment = "Casual";
  expect(await rosteredDays(ctx, "2026-10-28")).toEqual([]);
  employment = "Full-time";
});

/* 993, 3 Cillum Street: a quote from January 2025 nobody closed, next door
   to Isaac's own house, put him "at" it on 29 October 2026. An open job is a
   place to drop in at only with a change or a visit in the last or next 60
   days. */
test("an open job counts as somewhere you dropped in only with some life in it", () => {
  const [from, until] = recentWindow("2026-10-29");
  expect([from, until]).toEqual(["2026-08-30", "2026-12-28"]);
  const none = new Set<string>();
  expect(hasLife({ uuid: "fc8d5c66-993", edit_date: "2025-01-06 14:20:00" }, from, none)).toBe(false);
  expect(hasLife({ uuid: "f720048c-1352", edit_date: "2026-10-29 13:38:02" }, from, none)).toBe(true);
  /* untouched for months, but a visit booked: still a place */
  expect(hasLife({ uuid: "ABC-OLD", edit_date: "2026-03-01 09:00:00" }, from, new Set(["abc-old"]))).toBe(true);
  expect(hasLife({ uuid: "no-date", edit_date: null }, from, none)).toBe(false);
});

/* 1352, 9/6 Dolor Avenue: Completed on 3 November 2026, and Isaac's 15 minutes there on
   the 16th went on nothing. A job finished within the last 60 days is still a place. */
test("a job finished lately is still somewhere you dropped in", () => {
  const [from] = recentWindow("2026-11-16");
  expect(finishedLately({ completion_date: "2026-11-03 06:17:40" }, from)).toBe(true);
  expect(finishedLately({ completion_date: "2026-08-01 10:00:00" }, from)).toBe(false);
  expect(finishedLately({ completion_date: null }, from)).toBe(false);
});

/* ADD A JOB (Isaac, 17 November 2026, "Build it"): a stop the phone missed goes on the day
   by hand, never over another job's time, and takes its time from the office it covers. */
test("a job added by hand can't run over another job's time", () => {
  const testmorne = { checked_in_at: "2026-11-16T01:00:00.000Z", checked_out_at: "2026-11-16T04:30:00.000Z" };
  const now = Date.parse("2026-11-16T06:00:00.000Z");
  expect(overlapsAny([testmorne], "2026-11-16T04:45:00.000Z", "2026-11-16T05:00:00.000Z", now)).toBe(false);
  expect(overlapsAny([testmorne], "2026-11-16T04:30:00.000Z", "2026-11-16T04:45:00.000Z", now)).toBe(false);
  expect(overlapsAny([testmorne], "2026-11-16T04:15:00.000Z", "2026-11-16T04:45:00.000Z", now)).toBe(true);
  /* one still open runs to now */
  expect(overlapsAny([{ checked_in_at: "2026-11-16T05:00:00.000Z", checked_out_at: null }], "2026-11-16T05:30:00.000Z", "2026-11-16T05:45:00.000Z", now)).toBe(true);
});

test("a job added by hand takes its time from the office it covers", () => {
  const office = [
    { from: "2026-11-15T20:00:00.000Z", until: "2026-11-15T23:00:00.000Z" },
    { from: "2026-11-16T05:00:00.000Z", until: null },
  ];
  /* cut through the morning's: two */
  expect(cutOffice(office, "2026-11-15T21:00:00.000Z", "2026-11-15T21:15:00.000Z")).toEqual([
    { from: "2026-11-15T20:00:00.000Z", until: "2026-11-15T21:00:00.000Z" },
    { from: "2026-11-15T21:15:00.000Z", until: "2026-11-15T23:00:00.000Z" },
    office[1],
  ]);
  /* covers the end of the morning's; the open one starts after it */
  expect(cutOffice(office, "2026-11-15T22:45:00.000Z", "2026-11-16T05:15:00.000Z")).toEqual([
    { from: "2026-11-15T20:00:00.000Z", until: "2026-11-15T22:45:00.000Z" },
    { from: "2026-11-16T05:15:00.000Z", until: null },
  ]);
  /* between them: nothing changes */
  expect(cutOffice(office, "2026-11-16T01:00:00.000Z", "2026-11-16T01:15:00.000Z")).toEqual(office);
  /* covers one whole: it goes */
  expect(cutOffice([office[0]], "2026-11-15T19:45:00.000Z", "2026-11-15T23:15:00.000Z")).toEqual([]);
});

/* THE JOB-TIME RULES (Isaac, 29 October 2026, "Build them"), drawn on his
   own day: at 1352 at 7:15, up the road to park and get a coffee, back at
   7:42. Times are Sydney's, written as UTC instants. */
describe("the day's pieces, joined", () => {
  const at = (hm: string) => {
    const [h, m] = hm.split(":").map(Number);
    return new Date(Date.UTC(2026, 9, 29, h! - 11, m!)).toISOString();
  };
  const piece = (job: string, from: string, until: string | null, id: string, how: DayJob["how"] = "phone"): DayJob => ({
    jobUuid: job,
    number: job,
    where: "",
    from: at(from),
    until: until ? at(until) : null,
    how,
    ...(how === "phone" ? { stintId: id } : {}),
  });

  it("out and back to the same job is one stretch on it, from when you first got there", () => {
    const day = joinDay([piece("1352", "7:15", "7:25", "s1"), piece("1352", "7:42", null, "s2")], []);
    expect(day).toEqual([expect.objectContaining({ jobUuid: "1352", from: at("7:15"), until: null, stintId: "s1", joined: ["s2"] })]);
  });

  it("a stop at another job keeps its own time; the drives there and back stay on the first job", () => {
    const day = joinDay([piece("1352", "7:15", "12:50", "s1"), piece("3304", "13:00", "13:40", "s2"), piece("1352", "13:55", "15:00", "s3")], []);
    expect(day.map((j) => [j.jobUuid, j.from, j.until])).toEqual([
      ["1352", at("7:15"), at("13:00")],
      ["3304", at("13:00"), at("13:40")],
      ["1352", at("13:40"), at("15:00")],
    ]);
  });

  it("a stop at the office counts as somewhere else", () => {
    const day = joinDay([piece("1352", "7:15", "10:00", "s1"), piece("1352", "11:00", "15:00", "s2")], [{ from: at("10:20"), until: at("10:40") }]);
    expect(day.map((j) => [j.from, j.until])).toEqual([[at("7:15"), at("10:20")], [at("10:40"), at("15:00")]]);
  });

  it("away more than two hours stays off the job, offered to keep", () => {
    const day = joinDay([piece("1352", "7:15", "10:00", "s1"), piece("1352", "13:30", "15:00", "s2")], []);
    expect(day).toHaveLength(2);
    expect(day[1]!.away).toEqual({ from: at("10:00"), until: at("13:30"), stintId: "s1", stintFrom: at("7:15"), joined: [] });
    /* exactly two hours still stays on */
    expect(joinDay([piece("1352", "7:00", "10:00", "s1"), { ...piece("1352", "7:00", "15:00", "s2"), from: new Date(Date.parse(at("10:00")) + AWAY_KEPT_MS).toISOString() }], [])).toHaveLength(1);
  });

  it("leave and don't come back: the job ends when you left", () => {
    const day = joinDay([piece("1352", "7:15", "12:00", "s1"), piece("3124", "12:30", "15:00", "s2")], []);
    expect(day.map((j) => [j.jobUuid, j.from, j.until])).toEqual([["1352", at("7:15"), at("12:00")], ["3124", at("12:30"), at("15:00")]]);
  });

  it("ServiceM8's own check-ins stand as they are", () => {
    const day = joinDay([piece("1352", "7:00", "9:00", "x", "servicem8"), piece("1352", "9:30", "15:00", "s2")], []);
    expect(day.map((j) => [j.how, j.from, j.until])).toEqual([["servicem8", at("7:00"), at("9:00")], ["phone", at("9:30"), at("15:00")]]);
  });

  it("the morning watch's arrival counts only from this morning, and never from the future", () => {
    const now = Date.parse(at("7:28"));
    expect(arrivedOf({ jobUuid: "f720048c-eab5-46a5-ac1b-229a747bd49d", at: at("7:15"), left: at("7:25") }, now)).toEqual({
      place: "f720048c-eab5-46a5-ac1b-229a747bd49d",
      at: at("7:15"),
      left: at("7:25"),
    });
    expect(arrivedOf({ jobUuid: "office", at: at("6:50") }, now)).toEqual({ place: "office", at: at("6:50"), left: null });
    expect(arrivedOf({ jobUuid: "office", at: at("7:40") }, now)).toBeNull();
    expect(arrivedOf({ jobUuid: "office", at: "2026-10-28T08:00:00.000Z" }, now)).toBeNull();
    expect(arrivedOf(null, now)).toBeNull();
  });
});

describe("Clock on, with where the morning watch saw you arrive", () => {
  const J = "f720048c-eab5-46a5-ac1b-229a747bd49d";
  it("starts your time at the job from your arrival, and the day no later; the trip up the road is left for joinDay", () => {
    /* the 7:15 reminder's Clock on starts the day at the normal start, 7:00 */
    expect(clockOnPlan("2026-10-28T20:00:00.000Z", undefined, { place: J, at: "2026-10-28T20:15:00.000Z", left: "2026-10-28T20:25:00.000Z" })).toEqual({
      onAt: "2026-10-28T20:00:00.000Z",
      office: [],
      stint: { jobUuid: J, from: "2026-10-28T20:15:00.000Z", until: "2026-10-28T20:25:00.000Z" },
    });
    /* pressed by hand at 7:28: the day starts at the 7:15 arrival */
    expect(clockOnPlan("2026-10-28T20:28:00.000Z", undefined, { place: J, at: "2026-10-28T20:15:00.000Z", left: null }).onAt).toBe("2026-10-28T20:15:00.000Z");
  });
  it("an arrival at the office is an office stop from then; none is the day as pressed", () => {
    expect(clockOnPlan("2026-10-28T20:28:00.000Z", undefined, { place: "office", at: "2026-10-28T20:05:00.000Z", left: null })).toEqual({
      onAt: "2026-10-28T20:05:00.000Z",
      office: [{ from: "2026-10-28T20:05:00.000Z", until: null }],
      stint: null,
    });
    expect(clockOnPlan("2026-10-28T20:28:00.000Z", "office", null)).toEqual({ onAt: "2026-10-28T20:28:00.000Z", office: [{ from: "2026-10-28T20:28:00.000Z", until: null }], stint: null });
  });
  it("an arrival that left in the same minute is a geofence blip: the stint stays open (bug 92)", () => {
    const blip = "2026-11-24T21:34:52.239Z";
    expect(clockOnPlan(blip, undefined, { place: J, at: blip, left: blip }).stint).toEqual({ jobUuid: J, from: blip, until: null });
  });
});

/* The review of 29 October 2026, each seen failing before its fix. */
describe("the day's pieces, joined: what the review found", () => {
  const at = (hm: string) => {
    const [h, m] = hm.split(":").map(Number);
    return new Date(Date.UTC(2026, 9, 29, h! - 11, m!)).toISOString();
  };
  const piece = (job: string, from: string, until: string | null, id: string, how: DayJob["how"] = "phone"): DayJob => ({
    jobUuid: job, number: job, where: "", from: at(from), until: until ? at(until) : null, how, ...(how === "phone" ? { stintId: id } : {}),
  });

  it("a long gap after a joined stretch offers to keep it with the stretch's own stints", () => {
    const day = joinDay([piece("X", "7:00", "9:00", "s1"), piece("X", "9:20", "10:00", "s2"), piece("X", "13:00", "15:00", "s3")], []);
    expect(day.map((j) => [j.from, j.until])).toEqual([[at("7:00"), at("10:00")], [at("13:00"), at("15:00")]]);
    expect(day[1]!.away).toEqual({ from: at("10:00"), until: at("13:00"), stintId: "s1", stintFrom: at("7:00"), joined: ["s2"] });
  });

  it("joining keeps the later end: a stint inside another never shortens it", () => {
    const day = joinDay([piece("X", "7:00", "12:00", "s1"), piece("X", "9:00", "10:00", "s2")], []);
    expect(day.map((j) => [j.from, j.until])).toEqual([[at("7:00"), at("12:00")]]);
  });

  it("a stop elsewhere stretches only a short drive: a long one stays off the job", () => {
    const day = joinDay([piece("X", "7:00", "10:00", "s1"), piece("X", "14:00", "15:00", "s2")], [{ from: at("10:15"), until: at("10:30") }]);
    expect(day.map((j) => [j.from, j.until])).toEqual([[at("7:00"), at("10:15")], [at("14:00"), at("15:00")]]);
  });

  it("a check-in elsewhere that overlaps the job is no stop between: nothing is stretched over it", () => {
    const day = joinDay([piece("X", "8:00", "12:00", "s1"), piece("Y", "11:00", "11:30", "y", "servicem8"), piece("X", "12:30", "13:00", "s2")], []);
    const x = day.filter((j) => j.jobUuid === "X");
    expect(x.map((j) => [j.from, j.until])).toEqual([[at("8:00"), at("13:00")]]);
  });
});

describe("Clock on at the office after a job earlier in the morning (the review of 29 October 2026)", () => {
  it("the office starts at the press, and the job ends there", () => {
    expect(clockOnPlan("2026-10-28T20:00:00.000Z", "office", { place: "J", at: "2026-10-28T19:30:00.000Z", left: null })).toEqual({
      onAt: "2026-10-28T19:30:00.000Z",
      office: [{ from: "2026-10-28T20:00:00.000Z", until: null }],
      stint: { jobUuid: "J", from: "2026-10-28T19:30:00.000Z", until: "2026-10-28T20:00:00.000Z" },
    });
  });
});

describe("taking back a clock on", () => {
  const on = "2026-11-03T07:58:00.000Z";
  it("can within two hours", () => {
    expect(mayUndo(on, Date.parse("2026-11-03T09:58:00.000Z"))).toBe(true);
  });
  it("can't after, or a slip late in the day would take the day's work", () => {
    expect(mayUndo(on, Date.parse("2026-11-03T09:58:01.000Z"))).toBe(false);
  });
});

/* Clocked off by mistake (Isaac, 30 November 2026, https://claude.ai/artifact/QFqJoLaxipdqVFDQ3JSESL) */
describe("carrying on a day clocked off by mistake", () => {
  const off = "2026-11-30T04:15:00.000Z";
  it("can within two hours of the press", () => {
    expect(mayCarryOn({ off_at: off, off_pressed_at: off }, Date.parse("2026-11-30T06:15:00.000Z"))).toBe(true);
    expect(mayCarryOn({ off_at: off, off_pressed_at: off }, Date.parse("2026-11-30T06:15:01.000Z"))).toBe(false);
  });
  it("counts from the press, not the time it was for: off at 3:15, pressed at 5:00", () => {
    expect(mayCarryOn({ off_at: off, off_pressed_at: "2026-11-30T06:00:00.000Z" }, Date.parse("2026-11-30T07:30:00.000Z"))).toBe(true);
  });
  it("counts from the time it was for on a day clocked off before the press was kept", () => {
    expect(mayCarryOn({ off_at: off, off_pressed_at: null }, Date.parse("2026-11-30T05:00:00.000Z"))).toBe(true);
  });
  it("never for a day on, or one the clock stopped by itself (that has Restart)", () => {
    expect(mayCarryOn({ off_at: null }, Date.parse(off))).toBe(false);
    expect(mayCarryOn({ off_at: off, ended_by: "stop", off_pressed_at: off }, Date.parse(off))).toBe(false);
  });
  it("carries on by itself only when Clock on comes within a quarter of an hour: longer is a break", () => {
    expect(mayCarryOn({ off_at: off, off_pressed_at: off }, Date.parse("2026-11-30T04:30:00.000Z"), QUICK_BACK_ON_MS)).toBe(true);
    expect(mayCarryOn({ off_at: off, off_pressed_at: off }, Date.parse("2026-11-30T04:30:01.000Z"), QUICK_BACK_ON_MS)).toBe(false);
  });
  it("opens again the office stop Clock off ended, and only that one", () => {
    const morning = { from: at("06:30"), until: at("07:10") };
    expect(reopenOffice([morning, { from: at("14:00"), until: at("15:15") }], at("15:15"))).toEqual([morning, { from: at("14:00"), until: null }]);
    expect(reopenOffice([morning], at("15:15"))).toEqual([morning]);
  });
});

/* Paid time (Isaac, 13 November 2026, https://claude.ai/artifact/S2EpAW6qnQBfH1nHaT28UG):
   in at the office at 5:45, out to 3375 at 6:30, home by 3:00, his normal day 7:00 to 3:00. */
describe("when pay begins", () => {
  const his = { officeClocksOn: true, officeBeforeStartPaid: false, driveFromLeaving: true };
  const seven = at("07:00");
  it("is the normal start while you're still at the office before it", () => {
    expect(paidFromOf({ from: at("05:45"), office: [{ from: at("05:45"), until: null }], jobs: [], normalStart: seven, rules: his })).toBe(seven);
    /* in at 5:45 and out at 7:20: the office after 7:00 is paid */
    expect(paidFromOf({ from: at("05:45"), office: [{ from: at("05:45"), until: at("07:20") }], jobs: [], normalStart: seven, rules: his })).toBe(seven);
  });
  it("moves back to leaving the office when the drive to a job is paid from leaving", () => {
    expect(paidFromOf({ from: at("05:45"), office: [{ from: at("05:45"), until: at("06:31") }], jobs: [{ from: at("07:14") }], normalStart: seven, rules: his })).toBe(at("06:30"));
    /* not paid from leaving: from getting to the job, or 7:00 if that's sooner */
    const arrive = { ...his, driveFromLeaving: false };
    expect(paidFromOf({ from: at("05:45"), office: [{ from: at("05:45"), until: at("06:31") }], jobs: [{ from: at("06:58") }], normalStart: seven, rules: arrive })).toBe(at("07:00"));
    expect(paidFromOf({ from: at("04:30"), office: [{ from: at("04:30"), until: at("04:35") }], jobs: [{ from: at("05:00") }], normalStart: seven, rules: arrive })).toBe(at("05:00"));
  });
  it("is Clock on for a day that didn't start at the office, a workspace that pays early office time, or no normal day", () => {
    expect(paidFromOf({ from: at("05:00"), office: [], jobs: [{ from: at("05:00") }], normalStart: seven, rules: his })).toBe(at("05:00"));
    expect(paidFromOf({ from: at("05:45"), office: [{ from: at("05:45"), until: null }], jobs: [], normalStart: seven, rules: { ...his, officeBeforeStartPaid: true } })).toBe(at("05:45"));
    expect(paidFromOf({ from: at("05:45"), office: [{ from: at("05:45"), until: null }], jobs: [], normalStart: null, rules: his })).toBe(at("05:45"));
  });
  it("comes to his Friday: 8.5 h paid of 9.25 h, the office before 6:30 not paid", () => {
    const s = summarise({ onAt: at("05:45"), until: at("15:00") }, [job("3375", "07:15", "14:30")], [{ from: at("05:45"), until: at("06:30") }], { normalStart: seven, rules: his });
    expect([s.minutes, s.paid.from, s.paid.minutes, s.office.minutes, s.office.unpaid, s.travel]).toEqual([555, at("06:30"), 510, 45, 45, 75]);
    /* without the rules, the whole day as always */
    const old = summarise({ onAt: at("05:45"), until: at("15:00") }, [job("3375", "07:15", "14:30")], [{ from: at("05:45"), until: at("06:30") }]);
    expect([old.paid.from, old.paid.minutes, old.office.unpaid]).toEqual([at("05:45"), 555, 0]);
  });
  it("finds the normal start on the day, in the zone", () => {
    expect(normalStartOn("2026-10-27", "7:00 AM", "Australia/Sydney")).toBe(seven);
    expect(normalStartOn("2026-10-27", "nonsense", "Australia/Sydney")).toBeNull();
  });
});

describe("a phone whose clock runs ahead (bug 159)", () => {
  const now = Date.parse("2026-11-30T04:12:18Z");
  it("takes a Clock off a few minutes ahead as now", () => {
    expect(timeOf("2026-11-30T04:15:00Z", now)).toBe(new Date(now).toISOString());
  });
  it("still refuses one more than a quarter hour ahead", () => {
    expect(timeOf("2026-11-30T04:30:00Z", now)).toEqual({ error: "That time hasn't come yet." });
  });
  it("keeps a time already gone", () => {
    expect(timeOf("2026-11-30T04:00:00Z", now)).toBe("2026-11-30T04:00:00.000Z");
  });
});

/* A NEW TIME WINS OVER THE JOBS IT RUNS OVER (bug 178; Isaac, 8 December 2026, "Yes, as drawn"):
   each stint gives up only the time the new one takes. Drawn on a made-up afternoon, Sydney
   summer time: job A from 12:49 pm to 4:12 pm. */
describe("a new time cuts the jobs it runs over (bug 178)", () => {
  const now = Date.parse("2026-12-07T06:00:00.000Z");
  const a = { id: "stint-a", sm8_job_uuid: "job-a", checked_in_at: "2026-12-07T01:49:00.000Z", checked_out_at: "2026-12-07T05:12:00.000Z" };
  it("over its end: it ends where the new time starts", () => {
    expect(cutStints([a], "2026-12-07T03:30:00.000Z", "2026-12-07T05:15:00.000Z", now)).toEqual([{ id: "stint-a", jobUuid: "job-a", kind: "end", until: "2026-12-07T03:30:00.000Z" }]);
  });
  it("over its start: it starts where the new time ends", () => {
    expect(cutStints([a], "2026-12-07T01:30:00.000Z", "2026-12-07T02:30:00.000Z", now)).toEqual([{ id: "stint-a", jobUuid: "job-a", kind: "start", from: "2026-12-07T02:30:00.000Z" }]);
  });
  it("in its middle: it splits round it, before and after", () => {
    expect(cutStints([a], "2026-12-07T02:00:00.000Z", "2026-12-07T03:00:00.000Z", now)).toEqual([
      { id: "stint-a", jobUuid: "job-a", kind: "split", until: "2026-12-07T02:00:00.000Z", rest: { from: "2026-12-07T03:00:00.000Z", until: "2026-12-07T05:12:00.000Z" } },
    ]);
  });
  it("over all of it: it comes off", () => {
    expect(cutStints([a], "2026-12-07T01:30:00.000Z", "2026-12-07T05:15:00.000Z", now)).toEqual([{ id: "stint-a", jobUuid: "job-a", kind: "off" }]);
  });
  it("a piece left under a minute goes with it", () => {
    expect(cutStints([a], "2026-12-07T01:49:30.000Z", "2026-12-07T03:00:00.000Z", now)).toEqual([{ id: "stint-a", jobUuid: "job-a", kind: "start", from: "2026-12-07T03:00:00.000Z" }]);
  });
  it("a job before or after it, touching, is left as it is", () => {
    expect(cutStints([a], "2026-12-07T05:12:00.000Z", "2026-12-07T05:30:00.000Z", now)).toEqual([]);
    expect(cutStints([a], "2026-12-07T01:00:00.000Z", "2026-12-07T01:49:00.000Z", now)).toEqual([]);
  });
  it("over two jobs, both give up their part", () => {
    const b = { id: "stint-b", sm8_job_uuid: "job-b", checked_in_at: "2026-12-07T05:12:00.000Z", checked_out_at: "2026-12-07T05:50:00.000Z" };
    expect(cutStints([a, b], "2026-12-07T05:00:00.000Z", "2026-12-07T05:30:00.000Z", now)).toEqual([
      { id: "stint-a", jobUuid: "job-a", kind: "end", until: "2026-12-07T05:00:00.000Z" },
      { id: "stint-b", jobUuid: "job-b", kind: "start", from: "2026-12-07T05:30:00.000Z" },
    ]);
  });
  it("an open one runs to now, and the piece after stays open", () => {
    const open = { ...a, checked_out_at: null };
    expect(cutStints([open], "2026-12-07T03:00:00.000Z", "2026-12-07T04:00:00.000Z", now)).toEqual([
      { id: "stint-a", jobUuid: "job-a", kind: "split", until: "2026-12-07T03:00:00.000Z", rest: { from: "2026-12-07T04:00:00.000Z", until: null } },
    ]);
    expect(cutStints([open], "2026-12-07T03:00:00.000Z", "2026-12-07T06:00:00.000Z", now)).toEqual([{ id: "stint-a", jobUuid: "job-a", kind: "end", until: "2026-12-07T03:00:00.000Z" }]);
  });
});
