/* THE SUBURB OFF A SERVICEM8 ADDRESS, for the office's lists, the quoter's push and stock. This file once also pushed
   "Isaac wrapped up 3324. Anything to add?" to everyone else on the job (10 November 2026); that push went in the notes
   and wrap-up rebuild (Isaac, 18 December 2026, "Yes, build it": "A teammate's wrap-up pushes you too" was one of the
   asks it cut). */

/** "8c/13 Labore St\nPretend Point NSW 2027" is Pretend Point. Pure. */
export function suburbOf(address: string | null): string | null {
  const lines = (address ?? "").split("\n").map((l) => l.trim()).filter(Boolean);
  const last = lines.length > 1 ? lines[lines.length - 1]! : null;
  return last ? last.replace(/,?\s+(NSW|VIC|QLD|SA|WA|TAS|NT|ACT)?\s*\d{4}$/i, "").replace(/,\s*$/, "").trim() || null : null;
}
