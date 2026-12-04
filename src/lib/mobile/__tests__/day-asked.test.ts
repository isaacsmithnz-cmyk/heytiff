/* Isaac, 30 November 2026: clocked on at 7:00 on Monday, Friday's wrap-up read Monday's day (no jobs, 7:00 to 9:28
   with nothing logged) */
import { onDayServes } from "@/lib/mobile/day-asked";

test("a day already over is read by its date, not as the day that's on", () => {
  expect(onDayServes("2026-11-30", "2026-11-27", "2026-11-30")).toBe(false);
});

test("today is the day that's on, a night shift begun yesterday too", () => {
  expect(onDayServes("2026-11-30", "2026-11-30", "2026-11-30")).toBe(true);
  expect(onDayServes("2026-11-29", "2026-11-30", "2026-11-30")).toBe(true);
});

test("a day still on that is the day asked for is read", () => {
  expect(onDayServes("2026-11-29", "2026-11-29", "2026-11-30")).toBe(true);
});

/* Isaac, 4 December 2026: 24 November still owed, 10 days back, was read as today: its wrap-up showed today's jobs and
   kept the answers under 24 November */
import { dayAsked } from "@/lib/mobile/day-asked";

test("a day owed more than a week back is read by its own date, never as today", () => {
  expect(dayAsked("2026-11-24", "2026-12-04")).toBe("2026-11-24");
  expect(dayAsked("2026-10-01", "2026-12-04")).toBe("2026-10-01");
});

test("no day, a day to come, or one that isn't a date reads today", () => {
  expect(dayAsked(null, "2026-12-04")).toBe("2026-12-04");
  expect(dayAsked(undefined, "2026-12-04")).toBe("2026-12-04");
  expect(dayAsked("2026-12-05", "2026-12-04")).toBe("2026-12-04");
  expect(dayAsked("24 Nov", "2026-12-04")).toBe("2026-12-04");
  expect(dayAsked("2026-13-40", "2026-12-04")).toBe("2026-12-04");
});
