/* SITE VISITS WITH NO INFORMATION: which of the fortnight's visits Home lists,
   what each is missing, and the words the row and the Ask say. */

import { blankVisits, dayWords, fillInTitle, missingWords, type PlanEnding, type PlanTrace, type PlanVisit } from "../blank-visits-plan";

const TODAY = "2026-12-10";
const JOB = "AAAA0000-0000-0000-0000-000000000001";
const JOB2 = "bbbb0000-0000-0000-0000-000000000002";

const visit = (over: Partial<PlanVisit> = {}): PlanVisit => ({
  jobUuid: JOB,
  staffId: "luke",
  first: "Luke",
  start: "2026-12-07 08:00:00",
  end: "2026-12-07 12:00:00",
  ...over,
});
const note = (at: string, over: Partial<PlanTrace> = {}): PlanTrace => ({ jobUuid: JOB, staffId: "luke", at, kind: "notes", ...over });
const photo = (at: string, over: Partial<PlanTrace> = {}): PlanTrace => ({ jobUuid: JOB, staffId: "luke", at, kind: "photos", ...over });
const plan = (visits: PlanVisit[], traces: PlanTrace[] = [], endings: PlanEnding[] = []) => blankVisits({ today: TODAY, visits, traces, endings });

describe("blankVisits", () => {
  it("lists a visit that left nothing as missing all three", () => {
    expect(plan([visit()])).toEqual([{ jobUuid: JOB, staffId: "luke", first: "Luke", day: "2026-12-07", missing: ["notes", "photos", "outcome"] }]);
  });

  it("leaves out a visit with notes, photos and an outcome", () => {
    expect(plan([visit()], [note("2026-12-07 11:00:00"), photo("2026-12-07 10:00:00")], [{ jobUuid: JOB, day: "2026-12-07" }])).toEqual([]);
  });

  it("says only what is missing", () => {
    expect(plan([visit()], [note("2026-12-07 11:00:00")], [{ jobUuid: JOB, day: "2026-12-07" }])[0]?.missing).toEqual(["photos"]);
    expect(plan([visit()], [note("2026-12-07 11:00:00"), photo("2026-12-07 11:05:00")])[0]?.missing).toEqual(["outcome"]);
  });

  it("matches a job whatever case its uuid arrived in", () => {
    expect(plan([visit()], [note("2026-12-07 11:00:00", { jobUuid: JOB.toLowerCase() }), photo("2026-12-07 11:00:00")], [{ jobUuid: JOB.toLowerCase(), day: "2026-12-07" }])).toEqual([]);
  });

  it("counts only the person's own notes and photos, but the job's outcome for everyone on it", () => {
    const rows = plan(
      [visit(), visit({ staffId: "jay", first: "Jay" })],
      [note("2026-12-07 11:00:00", { staffId: "jay" }), photo("2026-12-07 11:00:00", { staffId: "jay" })],
      [{ jobUuid: JOB, day: "2026-12-07" }]
    );
    expect(rows).toEqual([{ jobUuid: JOB, staffId: "luke", first: "Luke", day: "2026-12-07", missing: ["notes", "photos"] }]);
  });

  it("makes one row a person a job a day, however many bookings", () => {
    const rows = plan([visit(), visit({ start: "2026-12-07 13:00:00", end: "2026-12-07 15:00:00" })]);
    expect(rows).toHaveLength(1);
  });

  it("counts what was filled in later, up to the person's next visit to the job", () => {
    /* asked on Wednesday, filled in on Wednesday: Monday's row clears */
    expect(plan([visit()], [note("2026-12-09 07:00:00"), photo("2026-12-09 07:01:00")], [{ jobUuid: JOB, day: "2026-12-07" }])).toEqual([]);
    /* Wednesday's notes made on Wednesday's own visit are Wednesday's, not Monday's */
    const rows = plan(
      [visit(), visit({ start: "2026-12-09 08:00:00", end: "2026-12-09 12:00:00" })],
      [note("2026-12-09 09:00:00"), photo("2026-12-09 09:00:00")],
      [{ jobUuid: JOB, day: "2026-12-07" }, { jobUuid: JOB, day: "2026-12-09" }]
    );
    expect(rows).toEqual([{ jobUuid: JOB, staffId: "luke", first: "Luke", day: "2026-12-07", missing: ["notes", "photos"] }]);
  });

  it("a visit booked today bounds yesterday's, though today's is never listed", () => {
    const rows = plan(
      [visit({ start: "2026-12-09 08:00:00", end: "2026-12-09 10:00:00" }), visit({ start: "2026-12-10 08:00:00", end: "2026-12-10 10:00:00" })],
      [note("2026-12-10 09:00:00"), photo("2026-12-10 09:00:00")],
      [{ jobUuid: JOB, day: "2026-12-09" }]
    );
    expect(rows.map((r) => [r.day, r.missing])).toEqual([["2026-12-09", ["notes", "photos"]]]);
  });

  it("doesn't count anything left before the visit's day", () => {
    expect(plan([visit()], [note("2026-12-06 17:00:00"), photo("2026-12-06 17:00:00")], [{ jobUuid: JOB, day: "2026-12-07" }])[0]?.missing).toEqual(["notes", "photos"]);
  });

  it("reaches back fourteen days to yesterday, and only visits that are over", () => {
    const rows = plan([
      visit({ start: "2026-11-26 08:00:00", end: "2026-11-26 09:00:00" }), // 14 days back: in
      visit({ start: "2026-11-25 08:00:00", end: "2026-11-25 09:00:00", jobUuid: JOB2 }), // 15 days back: out
      visit({ start: "2026-12-10 07:00:00", end: "2026-12-10 08:00:00", staffId: "jay", first: "Jay" }), // today: out
      visit({ start: "2026-12-09 22:00:00", end: "2026-12-10 01:00:00", staffId: "amy", first: "Amy" }), // not over by today: out
    ]);
    expect(rows.map((r) => [r.day, r.first])).toEqual([["2026-11-26", "Luke"]]);
  });

  it("reads a booking with no end as over at its start", () => {
    expect(plan([visit({ start: "2026-12-09 08:00:00", end: null })])).toHaveLength(1);
  });

  it("puts the newest day first, then by name", () => {
    const rows = plan([
      visit({ start: "2026-12-03 08:00:00", end: "2026-12-03 09:00:00" }),
      visit({ start: "2026-12-08 08:00:00", end: "2026-12-08 09:00:00", staffId: "luke", jobUuid: JOB2 }),
      visit({ start: "2026-12-08 08:00:00", end: "2026-12-08 09:00:00", staffId: "amy", first: "Amy" }),
    ]);
    expect(rows.map((r) => `${r.day} ${r.first}`)).toEqual(["2026-12-08 Amy", "2026-12-08 Luke", "2026-12-03 Luke"]);
  });

  it("skips a booking with no proper start", () => {
    expect(plan([visit({ start: "" })])).toEqual([]);
  });
});

describe("missingWords", () => {
  it("says what is missing in plain words, always in the same order", () => {
    expect(missingWords(["notes", "photos"])).toBe("no notes and no photos");
    expect(missingWords(["outcome"])).toBe("no outcome");
    expect(missingWords(["outcome", "photos", "notes"])).toBe("no notes, no photos and no outcome");
    expect(missingWords([])).toBe("");
  });
});

describe("the Ask's words", () => {
  it("names the day as the team says it", () => {
    expect(dayWords("2026-12-07")).toBe("Mon 7 Dec");
    expect(dayWords("2027-01-01")).toBe("Fri 1 Jan");
  });

  it("asks for what is missing on the job by its number", () => {
    expect(fillInTitle("3566", "2026-12-07", ["notes", "photos"])).toBe("Fill in your visit to 3566 on Mon 7 Dec: notes and photos");
    expect(fillInTitle("3566", "2026-12-07", ["outcome", "notes", "photos"])).toBe("Fill in your visit to 3566 on Mon 7 Dec: notes, photos and outcome");
    expect(fillInTitle(null, "2026-12-07", ["outcome"])).toBe("Fill in your visit on Mon 7 Dec: outcome");
  });
});
