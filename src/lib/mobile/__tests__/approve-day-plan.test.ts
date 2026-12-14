import { bookedLines, clockWords, dayLines } from "../approve-day-plan";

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

/* What was booked on the day, each with what went wrong with it said on it. */
test("booked jobs: ran over, no time logged, and one that went to plan", () => {
  expect(
    bookedLines(
      [
        { jobUuid: "B", number: "3612", where: "Exampleton", from: "2026-12-03 13:30:00", until: "2026-12-03 15:30:00" },
        { jobUuid: "A", number: "3577", where: "Testbury", from: "2026-12-03 07:30:00", until: "2026-12-03 13:00:00" },
        { jobUuid: "C", number: "3502", where: "Lorem Bay", from: "2026-12-03 07:45:00", until: "2026-12-03 12:00:00" },
      ],
      [
        { jobUuid: "a", until: "2026-12-03 13:05:00" },
        { jobUuid: "C", until: "2026-12-03 12:40:00" },
      ],
    ),
  ).toEqual([
    { jobUuid: "A", number: "3577", where: "Testbury", times: "7:30 am to 1:00 pm", state: null },
    { jobUuid: "C", number: "3502", where: "Lorem Bay", times: "7:45 am to 12:00 pm", state: "Ran over" },
    { jobUuid: "B", number: "3612", where: "Exampleton", times: "1:30 pm to 3:30 pm", state: "No time logged" },
  ]);
});

test("a job booked twice in the day is held to its last booking", () => {
  const lines = bookedLines(
    [
      { jobUuid: "A", number: "1", where: "", from: "2026-12-03 07:00:00", until: "2026-12-03 09:00:00" },
      { jobUuid: "A", number: "1", where: "", from: "2026-12-03 13:00:00", until: "2026-12-03 15:00:00" },
    ],
    [{ jobUuid: "A", until: "2026-12-03 15:05:00" }],
  );
  expect(lines.map((l) => l.state)).toEqual([null, null]);
});
