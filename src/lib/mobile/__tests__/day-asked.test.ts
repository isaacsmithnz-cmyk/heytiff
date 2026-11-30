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
