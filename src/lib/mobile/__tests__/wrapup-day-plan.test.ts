/**
 * @jest-environment node
 */

/* The wrap-up's one send for the day (boards S7 to S11, 18 December 2026):
   what it may say, ServiceM8's one line, what's to order kept beside
   everyone else's, and the ServiceM8 check-ins that join the day. */

import { endingDetail, endingLine, isWrapNote, notesPrint, sendOf, sm8Spans, wrapEndingOf, wrapNote, wrapPenId } from "@/lib/mobile/wrapup-day-plan";

const JOB = "0f1e2d3c-4b5a-4968-8778-695a4b3c2d1e";

test("the send as the phone makes it, kept to what it may say", () => {
  expect(
    sendOf({
      on: "2026-12-16",
      jobs: [
        {
          jobUuid: JOB,
          ending: { answer: "coming_back", waiting: "parts", reason: "unsafe" },
          used: [{ name: "R32 refrigerant", qty: 2, unit: "kg", words: "2 kg of R32" }, { name: "Isolator 20 A", qty: "1", unit: "", supplierKey: "acme", code: "ISO20" }],
          toOrder: [{ what: "9 parts", words: "2 x drain traps; 20 cable ties", items: ["Drain traps", "Cable ties"] }],
          words: "  Gate code is 1234 ",
        },
      ],
    })
  ).toEqual({
    on: "2026-12-16",
    jobs: [
      {
        jobUuid: JOB,
        ending: { answer: "coming_back", waiting: "parts" },
        used: [
          { name: "R32 refrigerant", qty: 2, unit: "kg", supplierKey: null, code: null, words: "2 kg of R32" },
          { name: "Isolator 20 A", qty: 1, unit: null, supplierKey: "acme", code: "ISO20", words: "" },
        ],
        toOrder: [{ what: "9 parts", words: "2 x drain traps; 20 cable ties", items: ["Drain traps", "Cable ties"] }],
        words: "Gate code is 1234",
      },
    ],
    whole: true,
  });
});

test("no ending chosen is none; a send that isn't one is refused whole", () => {
  expect(sendOf({ on: "2026-12-16", jobs: [{ jobUuid: JOB, ending: { answer: "later" } }] })!.jobs[0]!.ending).toBeNull();
  expect(sendOf({ on: "16 Dec", jobs: [] })).toBeNull();
  expect(sendOf({ on: "2026-12-16", jobs: [{ jobUuid: "not-a-job" }] })).toBeNull();
  expect(sendOf({ on: "2026-12-16", jobs: [{ jobUuid: JOB }, { jobUuid: JOB.toUpperCase() }] })).toBeNull();
  expect(sendOf({ on: "2026-12-16", jobs: [{ jobUuid: JOB, used: [{ name: "Pipe", qty: "lots" }] }] })).toBeNull();
  expect(sendOf({ on: "2026-12-16", jobs: [{ jobUuid: JOB, toOrder: [{ what: "x", words: "" }] }] })).toBeNull();
  /* a day weeks gone by is as good as yesterday: no limit */
  expect(sendOf({ on: "2026-10-01", jobs: [] })).toEqual({ on: "2026-10-01", jobs: [], whole: true });
  expect(sendOf({ on: "2026-10-01", jobs: [], whole: false })!.whole).toBe(false);
});

test("the ending's words: the four, and why, never the parts", () => {
  expect(wrapEndingOf({ answer: "finished", waiting: "parts" })).toEqual({ answer: "finished" });
  expect(endingLine({ answer: "coming_back", waiting: "parts" })).toBe("Coming back, waiting on parts");
  expect(endingLine({ answer: "coming_back" })).toBe("Coming back");
  expect(endingLine({ answer: "cant", reason: "unsafe" })).toBe("Can’t go ahead, unsafe");
  expect(endingLine({ answer: "finished" })).toBe("Finished");
});

test("ServiceM8's one line, then any words added, as written", () => {
  expect(wrapNote("Sam, 7:52 to 3:00", 6, { answer: "coming_back", waiting: "parts" }, "")).toBe("Sam, 7:52 to 3:00 · 6 photos · Coming back, waiting on parts");
  expect(wrapNote("Sam, 3:30 to 4:20", 1, { answer: "finished" }, " Left the remote on the bench ")).toBe("Sam, 3:30 to 4:20 · 1 photo · Finished\n\nLeft the remote on the bench");
  expect(wrapNote("Sam, 3:30 to 4:20", 0, null, "")).toBe("Sam, 3:30 to 4:20");
});

test("a wrap-up's own line is never read again as something said on the job", () => {
  expect(isWrapNote("Sam, 7:52 to 3:00 · 6 photos · Coming back, waiting on parts", "Sam")).toBe(true);
  expect(isWrapNote("Sam, 8:45 to 2:45\n\nGot the unit up and running.", "Sam")).toBe(true);
  expect(isWrapNote("Sam, 7:15 to 7:45, 1:00 to 2:00 · Finished", "Sam")).toBe(true);
  expect(isWrapNote("Back Thursday to run the new duct", "Sam")).toBe(false);
  expect(isWrapNote("Sam, can you bring the ladder", "Sam")).toBe(false);
  expect(isWrapNote("7:30 to 9 was the meeting, then the roof", "Sam")).toBe(false);
});

test("what's to order goes beside everyone else's; yours again takes your last one's place; waiting on parts says them", () => {
  const before = { toOrder: [{ staff: "alex", by: "Alex", what: "Filter", words: "new filter", items: [] }, { staff: "sam", by: "Sam", what: "Old", words: "old list", items: [] }], partsIn: "2026-12-17" };
  const d = endingDetail(before, { answer: "coming_back", waiting: "parts" }, "sam", "Sam", [{ what: "Compressor contactor", words: "needs a new one", items: [] }]);
  expect(d).toEqual({
    waiting: "parts",
    toOrder: [
      { staff: "alex", by: "Alex", what: "Filter", words: "new filter", items: [] },
      { staff: "sam", by: "Sam", what: "Compressor contactor", words: "needs a new one", items: [] },
    ],
    needed: "new filter; needs a new one",
  });
  expect(endingDetail(null, { answer: "finished" }, "sam", "Sam", [])).toEqual({});
});

test("the same pen every send of a job's day, another for another day or person", () => {
  const a = wrapPenId("org", "u1", JOB, "2026-12-16");
  expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/);
  expect(wrapPenId("org", "u1", JOB.toUpperCase(), "2026-12-16")).toBe(a);
  expect(wrapPenId("org", "u1", JOB, "2026-12-17")).not.toBe(a);
  expect(wrapPenId("org", "u2", JOB, "2026-12-16")).not.toBe(a);
  expect(notesPrint([{ at: "a", text: "x" }])).not.toBe(notesPrint([{ at: "a", text: "y" }]));
});

test("ServiceM8 check-ins join the day for the jobs HeyTiff has no time on", () => {
  /* the wall clock taken as UTC, for the test */
  const at = (s: string) => Date.parse(`${s.replace(" ", "T")}Z`);
  const got = sm8Spans(
    [
      { job_uuid: "B", start_date: "2026-12-16 13:00:00", end_date: "2026-12-16 13:40:00" },
      { job_uuid: "B", start_date: "2026-12-16 11:10:00", end_date: "2026-12-16 12:00:00" },
      { job_uuid: "A", start_date: "2026-12-16 07:05:00", end_date: "2026-12-16 10:50:00" },
      { job_uuid: "C", start_date: "2026-12-16 15:00:00", end_date: null },
    ],
    new Set(["a"]),
    at
  );
  expect([...got.keys()]).toEqual(["b", "c"]);
  expect(got.get("b")!.spans).toEqual([
    { from: "2026-12-16T11:10:00.000Z", until: "2026-12-16T12:00:00.000Z" },
    { from: "2026-12-16T13:00:00.000Z", until: "2026-12-16T13:40:00.000Z" },
  ]);
  expect(got.get("c")!.spans).toEqual([{ from: "2026-12-16T15:00:00.000Z", until: "2026-12-16T15:00:00.000Z" }]);
});
