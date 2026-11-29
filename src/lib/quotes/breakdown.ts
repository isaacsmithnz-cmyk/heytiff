import type { BuildUp } from "./buildup";
import type { ChoiceNames, ChoicesPrice } from "./choices";
import type { QuoteLine } from "./lines";
import { stillUnknown } from "./lines-price";

/* THE PRICE, BROKEN DOWN FOR THE CUSTOMER (Isaac, 30 November 2026, on
   3569: "Client wants a breakdown of quote", then "1" to
   https://claude.ai/artifact/FigfyefNeEEcHLGPrm1zso). A quote's Proposal
   can show its price as rows, one switch in the panel: each of the build's
   groups at what we charge for it, its lines' sells added up, never their
   buy or our margin; then the labour, Installation and commissioning; then
   each of the customer's choices as a row of its own, its alternatives at
   their full price.

   A choice's lines come out of their groups and make the choice's row: the
   vents, their boxes, the plastering and the day supervising it are one
   row, Vents. What it's worth is what the quote comes to with it less what
   it comes to without it, so an alternative is that and its own difference
   (choices.ts), and every way of picking adds up to what the quote says.

   What isn't a group's or a choice's goes into Installation: the labour's
   visits, the contingency (its hours and its materials), a loading, an
   estimate line such as Consumables, and the round up to $5. No row says
   contingency.

   Whole dollars, rounded so they add up to the total exactly (the largest
   remainder takes the spare dollar). The names and the line under each are
   the business's to type over (LinesProposal.breakdownWords); the figures
   are the build's alone. Pure. */

export type BreakdownRow = {
  /** "g:Units" for a group, "labour", or "c:<choice key>" for a choice */
  key: string;
  name: string;
  detail: string;
  /** whole dollars, in cents */
  cents: number;
  /** what its parts cost to buy, cents; null for Installation and a choice,
      whose buy isn't the parts' alone */
  buyCents: number | null;
};

export type BreakdownChoice = {
  key: string;
  name: string;
  /** the alternative in the price */
  inPrice: number;
  /** each alternative's whole price as this choice's row, cents; null where
      it hasn't been priced */
  alts: { name: string; cents: number | null }[];
};

export type Breakdown = {
  /** the groups, then Installation */
  rows: BreakdownRow[];
  /** the choices, as the rows they make */
  choices: BreakdownChoice[];
  /** what the rows and the choices in the price add up to: the build's total */
  totalCents: number;
};

/** The words a person typed over a row, by its key. */
export type BreakdownWords = Readonly<Record<string, { name?: string; detail?: string }>>;

export const LABOUR_ROW = "labour";
export const LABOUR_NAME = "Installation and commissioning";
export const groupRow = (group: string) => `g:${group}`;
export const choiceRow = (key: string) => `c:${key}`;

/** Spread whole dollars over the parts so they add up to `total` exactly:
    each its dollars down, then a spare dollar to the largest remainders. */
export function wholeDollars(parts: readonly number[], totalCents: number): number[] {
  const dollars = parts.map((c) => Math.floor(c / 100));
  const left = Math.round(totalCents / 100) - dollars.reduce((a, b) => a + b, 0);
  const order = parts.map((c, i) => ({ i, rem: c / 100 - Math.floor(c / 100) })).sort((a, b) => b.rem - a.rem || a.i - b.i);
  for (let k = 0; k < Math.abs(left) && order.length > 0; k++) dollars[order[k % order.length]!.i]! += Math.sign(left);
  return dollars.map((d) => d * 100);
}

/** One option's breakdown.
    `lines`: the option's own lines, as the build was made from them.
    `build`: its build, rounded (buildOf).
    `choices`: its choices.
    `diffs`: each alternative's difference from the build (ChoicesPrice.diffs).
    `without`: by choice key, the option's ex GST total built with that
    choice's lines left out (choices.ts prices the same way). */
export function breakdownOf(input: {
  lines: readonly QuoteLine[];
  build: BuildUp;
  choices: readonly ChoiceNames[];
  diffs?: Readonly<Record<string, readonly number[]>> | null;
  without: Readonly<Record<string, number>>;
  words?: BreakdownWords | null;
}): Breakdown {
  const { build } = input;
  const byId = new Map(input.lines.map((l) => [l.id, l]));
  const choiceKeys = new Set(input.choices.map((c) => c.key));
  const inChoice = (l: QuoteLine | undefined) => !!l?.choice && choiceKeys.has(l.choice);
  const words = input.words ?? {};
  const said = (key: string, name: string, detail: string) => ({
    name: words[key]?.name?.trim() || name,
    detail: words[key]?.detail != null ? words[key]!.detail!.trim() : detail,
  });

  /* each group's lines that are its own: not a choice's, not an estimate */
  const groups = build.groups
    .map((g) => {
      const own = g.lines.filter((pl) => {
        const l = byId.get(pl.key);
        return !inChoice(l) && !l?.estimate;
      });
      return {
        key: groupRow(g.name),
        group: g.name,
        sell: own.reduce((n, pl) => n + pl.sellCents, 0),
        buy: own.reduce((n, pl) => n + pl.buyCents, 0),
        units: own.filter((pl) => pl.kind === "unit").map((pl) => pl.code || pl.name),
      };
    })
    .filter((g) => g.sell > 0);

  /* each choice: the quote with it, less the quote without it */
  const choiceRows = input.choices.map((c) => ({ c, sell: Math.max(0, build.exGstCents - (input.without[c.key] ?? build.exGstCents)) }));

  const labourLines = input.lines.filter((l) => l.kind === "labour" && !stillUnknown(l) && !inChoice(l));
  const rest = build.exGstCents - groups.reduce((n, g) => n + g.sell, 0) - choiceRows.reduce((n, r) => n + r.sell, 0);

  const raw = [...groups.map((g) => g.sell), Math.max(0, rest), ...choiceRows.map((r) => r.sell)];
  const whole = wholeDollars(raw, build.exGstCents);
  const rows: BreakdownRow[] = groups.map((g, i) => ({
    key: g.key,
    ...said(g.key, g.group, g.units.length ? g.units.join(" and ") : ""),
    cents: whole[i]!,
    buyCents: Math.round(g.buy),
  }));
  const labourCents = whole[groups.length]!;
  if (labourCents > 0) {
    rows.push({ key: LABOUR_ROW, ...said(LABOUR_ROW, LABOUR_NAME, labourLines.map((l) => l.name).join("; ")), cents: labourCents, buyCents: null });
  }
  const choices: BreakdownChoice[] = choiceRows.map(({ c }, k) => {
    const at = whole[groups.length + 1 + k]!;
    const d = input.diffs?.[c.key];
    const base = d?.[c.inPrice] ?? 0;
    const key = choiceRow(c.key);
    return {
      key: c.key,
      name: words[key]?.name?.trim() || c.name,
      inPrice: c.inPrice,
      alts: c.alts.map((a, j) => ({ name: a.name, cents: j === c.inPrice ? at : d?.[j] != null ? Math.max(0, at + d[j]! - base) : null })),
    };
  });
  return { rows, choices, totalCents: build.exGstCents };
}

/** What the breakdown comes to with an alternative picked for each choice
    (by key; the one in the price where none is said): its rows, and each
    choice at the alternative picked. Null where one isn't priced. */
export function breakdownAt(b: Breakdown, picks: Readonly<Record<string, number>>): number | null {
  let n = b.rows.reduce((a, r) => a + r.cents, 0);
  for (const c of b.choices) {
    const at = c.alts[picks[c.key] ?? c.inPrice]?.cents;
    if (at == null) return null;
    n += at;
  }
  return n;
}

/** Option `option`'s breakdown from what the paper and a send hold: every
    line of the quote, the option's build, every choice and their price. */
export function optionBreakdown(input: {
  option: number;
  lines: readonly QuoteLine[];
  build: BuildUp;
  choices: readonly ChoiceNames[];
  price?: Pick<ChoicesPrice, "diffs" | "without"> | null;
  words?: BreakdownWords | null;
}): Breakdown {
  const here = input.choices.filter((c) => c.option === input.option && c.alts.length > 0);
  return breakdownOf({
    lines: input.lines.filter((l) => l.optionIndex === input.option),
    build: input.build,
    /* a choice whose worth wasn't priced stays in its groups */
    choices: here.filter((c) => input.price?.without?.[c.key] != null),
    diffs: input.price?.diffs ?? null,
    without: input.price?.without ?? {},
    words: input.words ?? null,
  });
}
