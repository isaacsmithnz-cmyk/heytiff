import { clockWords, dayLines } from "../approve-day-plan";

/* Someone's day as their approver reads it: in the order it happened, with
   a job that ran well past its booking saying so. */

test("the day in order, clocked on first and off last", () => {
  expect(
    dayLines([
      { kind: "off", at: "2026-11-17 17:30:00" },
      { kind: "job", number: "3598", where: "Riverton", from: "2026-11-17 12:40:00", until: "2026-11-17 16:55:00", bookedTo: "2026-11-17 15:00:00" },
      { kind: "job", number: "3610", where: "Springfield", from: "2026-11-17 07:35:00", until: "2026-11-17 12:10:00", bookedTo: "2026-11-17 12:00:00" },
      { kind: "office", from: "2026-11-17 06:48:00", until: "2026-11-17 07:10:00" },
      { kind: "on", at: "2026-11-17 06:48:00" },
    ]),
  ).toEqual([
    { title: "Clocked on", sub: "6:48 am", late: null },
    { title: "At the office", sub: "6:48 am to 7:10 am", late: null },
    { title: "Job 3610", sub: "Springfield, 7:35 am to 12:10 pm", late: null },
    { title: "Job 3598", sub: "Riverton, 12:40 pm to 4:55 pm", late: "Booked to 3:00 pm" },
    { title: "Clocked off", sub: "5:30 pm", late: null },
  ]);
});

test("a job still going, and one with no booking", () => {
  expect(dayLines([{ kind: "job", number: null, where: "", from: "2026-11-17 09:00:00", until: null, bookedTo: null }])).toEqual([{ title: "A job", sub: "From 9:00 am", late: null }]);
});

test("clock words", () => {
  expect(clockWords("2026-11-17 00:05:00")).toBe("12:05 am");
  expect(clockWords("2026-11-17 12:00:00")).toBe("12:00 pm");
});
