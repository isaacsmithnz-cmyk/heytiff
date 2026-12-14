/* ADDING TO A QUOTE: WHERE EACH THING GOES — pure.

   "Add 15 m of power cable and a 20 amp breaker to the quote on 1001": each
   thing is found in the business's own price book as the job's Used finds
   it, then placed on the quote's option beside what's like it. A thing the
   option has already (the same book item, not inside a choice) raises that
   line's amount rather than making a second line (Isaac, 8 December 2026,
   "Yes, my picks" to the mock https://claude.ai/artifact/KGVxvczwaBzrtuqXkARa8q:
   15 m on it already, 15 m more, makes it 30 m). */

import { plain } from "./sounds";

/** A quote line, as the placing reads it. */
export type QuoteLineLike = {
  id?: string;
  version?: number;
  optionIndex: number;
  system: string;
  group: string;
  name: string;
  code: string | null;
  supplierKey: string | null;
  kind: string;
  qty: number;
  unit: string;
  choice?: unknown;
};

/** The thing said, as the price book has it: a book item (`code`), or the words as said. */
export type ThingToAdd = { what: string; code?: string | null; supplierKey?: string | null; unit: string };

/** The option's line for that same book item, when it has one: in no choice, sold the same way. */
export function lineAlreadyOn<L extends QuoteLineLike>(t: ThingToAdd, lines: readonly L[], option: number): L | null {
  if (!t.code) return null;
  return (
    lines.find(
      (l) => l.optionIndex === option && l.code === t.code && (l.supplierKey ?? null) === (t.supplierKey ?? null) && !l.choice && l.kind !== "labour" && l.unit === t.unit,
    ) ?? null
  );
}

const wordsOf = (s: string) => new Set(plain(s).split(" ").filter((w) => w.length >= 2 && !/^\d+$/.test(w)));

/** Where a thing goes on an option: beside the same item, else the line most like it by name, else the
    option's usual group for parts. Its system goes with it. */
export function placeFor(t: ThingToAdd, lines: readonly QuoteLineLike[], option: number): { group: string; system: string } {
  const mine = lines.filter((l) => l.optionIndex === option && l.kind !== "labour");
  const same = lineAlreadyOn(t, mine, option) ?? (t.code ? mine.find((l) => l.code === t.code) : undefined);
  if (same) return { group: same.group, system: same.system };
  const said = wordsOf(t.what);
  let best: QuoteLineLike | null = null;
  let bestHits = 0;
  for (const l of mine) {
    if (l.kind === "unit") continue;
    const hits = [...wordsOf(l.name)].filter((w) => said.has(w)).length;
    if (hits > bestHits) [best, bestHits] = [l, hits];
  }
  if (best) return { group: best.group, system: best.system };
  /* the group most of its parts are in */
  const count = new Map<string, { n: number; system: string }>();
  for (const l of mine.filter((x) => x.kind === "material")) {
    const was = count.get(l.group);
    count.set(l.group, { n: (was?.n ?? 0) + 1, system: was?.system ?? l.system });
  }
  const top = [...count.entries()].sort((a, b) => b[1].n - a[1].n)[0];
  return top ? { group: top[0], system: top[1].system } : { group: "Materials", system: mine[0]?.system ?? "" };
}

/** The lines after adding: each thing raises its line or comes as a new one, on each option given. */
export function linesAfter<L extends QuoteLineLike>(
  lines: readonly L[],
  things: readonly (ThingToAdd & { qty: number; costCents: number })[],
  options: readonly number[],
  make: (f: QuoteLineLike & { costCents: number }) => L,
): L[] {
  const out = lines.map((l) => ({ ...l }));
  for (const o of options)
    for (const t of things) {
      const on = lineAlreadyOn(t, out, o);
      if (on) on.qty += t.qty;
      else out.push(make({ ...placeFor(t, lines, o), optionIndex: o, name: t.what, code: t.code ?? null, supplierKey: t.supplierKey ?? null, kind: "material", qty: t.qty, unit: t.unit, costCents: t.costCents }));
    }
  return out;
}
