import type { DayCheck } from "@/components/timepay/logic";

/* WHAT TO CHECK, SAID ON ITS DAY (Isaac, 28 November 2026, "Yes, build it"
   to the phone's Approvals: https://claude.ai/artifact/8yn1TWAa6Tna6DUZxXpSg9).
   The review card says each reason as a sentence that names its day
   ("Tue 17 — worked 7:00 – 5:30 (10h, 2h over standard)"); a screen that puts
   the reason beside the day already says the day and the times, so it says
   only what's left: "2 h time and a half". Same reasons, from derive's own
   `checks`, so the two can't disagree about which days need a look. */

const h = (n: number) => `${Number.isInteger(n) ? n : Number(n.toFixed(2))} h`;

export function checkWords(c: DayCheck): string {
  switch (c.kind) {
    case "ph":
      return "Worked the public holiday";
    case "weekend":
      return `${h(c.h)} at ${c.saturday ? "Saturday" : "Sunday"} rates`;
    case "night":
      return `${h(c.h)} at night rates`;
    case "over": {
      if (c.o15 === undefined && c.o2 === undefined) return `${h(c.h)} over`;
      const parts = [c.o15 ? `${h(c.o15)} time and a half` : null, c.o2 ? `${h(c.o2)} double time` : null].filter(Boolean);
      return parts.length ? parts.join(", ") : `${h(c.h)} over`;
    }
    case "under":
      return `Short, ${h(c.h)} of ${h(c.of)}`;
    case "sick":
      return c.certMissing ? "Sick, no certificate yet" : "Sick leave";
    case "leave":
      return "Annual leave";
    case "off":
      return "Not worked, and not booked as leave";
    case "missing":
      return "Nothing logged";
  }
}

/** Each day's words, by the day's index in the period. */
export function checksByDay(checks: readonly DayCheck[]): Map<number, string[]> {
  const out = new Map<number, string[]>();
  for (const c of checks) out.set(c.day, [...(out.get(c.day) ?? []), checkWords(c)]);
  return out;
}
