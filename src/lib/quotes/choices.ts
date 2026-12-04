import type { BuildSettings, Loading } from "./buildup";
import { choiceKeyOf, MAX_OPTIONS, normaliseLine, type LineFields, type QuoteLine } from "./lines";
import { buildOf } from "./lines-price";

/* CHOICES ON A QUOTE: ONE BUILD, AND WHAT THE CUSTOMER CAN SWAP (Isaac, 29
   November 2026: "Yes, build it", after quote 3569's six options, 14 or 16
   kW by three vent styles, each a whole copy of the build: "a better way to
   streamline selection of grill plus or minus, selection of unit size plus
   or minus… build out your own quote. Just by ticking things, it will plus
   or minus the cost").

   A choice is a pick-one group on one option ("Unit size", "Vents"). Each
   has alternatives, and exactly one is in the price. An alternative is a
   set of lines; putting another in the price swaps those lines.

   The lines in the price are the option's own rows, each tagged with the
   choice's key (quote_lines.choice), so every reader of a quote's lines
   (the ServiceM8 send, the accepted materials, purchases, tasks, the PDF,
   versions) sees the build exactly as it stands and filters nothing. The
   choice itself, its name and its other alternatives' lines, is kept under
   the draft's `byHand.choices`; the alternative in the price has no lines
   there (null), because its lines are the rows.

   What an alternative does to the price is worked out by pricing the option
   again with it swapped in, never by adding up line sells: the duct
   contingency is a share of the duct's buy, labour runs as visits, and the
   total rounds up to the $5. Pure. */

export const MAX_CHOICES = 8;
export const MAX_ALTS = 6;
export const MAX_ALT_LINES = 200;
export const MAX_CHOICE_NAME = 60;
/** every way the customer could pick, priced one by one, up to this many;
    past it, each choice's lowest and highest are added up */
export const MAX_COMBINATIONS = 256;

export type ChoiceAlt = {
  name: string;
  /** its lines while it's out of the price; null for the one in it, whose lines are the rows */
  lines: LineFields[] | null;
};

export type QuoteChoice = {
  key: string;
  name: string;
  /** the option it's on */
  option: number;
  /** which alternative is in the price */
  inPrice: number;
  alts: ChoiceAlt[];
  /** the rows the last swap put in the price while an approval stood, and
      when: each is still what was approved until it's changed (approvalTimes) */
  swapped?: { ids: string[]; at: string };
  /** when an alternative was last added, named or taken off: words the
      paper and ServiceM8 say, so a change to them is a change to the quote */
  editedAt?: string;
};

/** A refusal, said as the page says it; `stale`: someone changed it meanwhile. */
export type Refused = { refuse: string; stale?: true };
export const refused = (v: unknown): v is Refused => !!v && typeof v === "object" && typeof (v as Refused).refuse === "string";

const said = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** A line as an alternative keeps it: its fields alone, in no choice (the
    tag goes on again when it's a row in the price). */
export function keptLine(l: unknown): LineFields | null {
  const f = normaliseLine(l);
  if (!f) return null;
  const { choice: _c, ...rest } = f;
  return rest;
}

/** The choices a stored draft holds, made safe: at most 8, 6 alternatives
    each and 200 lines an alternative; each key once, each name said, the
    one in the price with no lines of its own. A choice whose alternative in
    the price can't be told is left out rather than guessed. */
export function choicesOf(raw: unknown): QuoteChoice[] {
  const out: QuoteChoice[] = [];
  for (const x of Array.isArray(raw) ? raw : []) {
    if (out.length >= MAX_CHOICES) break;
    const o = x && typeof x === "object" ? (x as Record<string, unknown>) : {};
    const key = choiceKeyOf(o.key);
    const name = said(o.name, MAX_CHOICE_NAME);
    const option = typeof o.option === "number" && Number.isInteger(o.option) && o.option >= 0 && o.option < MAX_OPTIONS ? o.option : -1;
    if (!key || !name || option < 0 || out.some((c) => c.key === key)) continue;
    const alts: (ChoiceAlt & { was: unknown })[] = [];
    for (const a of (Array.isArray(o.alts) ? o.alts : []).slice(0, MAX_ALTS)) {
      const r = a && typeof a === "object" ? (a as Record<string, unknown>) : {};
      const an = said(r.name, MAX_CHOICE_NAME);
      if (!an || alts.some((b) => same(b.name, an))) continue;
      const lines = Array.isArray(r.lines)
        ? r.lines
            .slice(0, MAX_ALT_LINES)
            .map(keptLine)
            .filter((f): f is LineFields => !!f)
            .map((f) => ({ ...f, optionIndex: option }))
        : null;
      alts.push({ name: an, lines, was: r.lines });
    }
    const asked = typeof o.inPrice === "number" && Number.isInteger(o.inPrice) ? o.inPrice : -1;
    /* the one in the price is the one it says, else the one alternative with no lines kept */
    const unkept = alts.flatMap((a, i) => (a.was == null ? [i] : []));
    const inPrice = asked >= 0 && asked < alts.length ? asked : unkept.length === 1 ? unkept[0]! : -1;
    if (inPrice < 0) continue;
    const sw = o.swapped && typeof o.swapped === "object" ? (o.swapped as Record<string, unknown>) : null;
    const ids = sw && Array.isArray(sw.ids) ? [...new Set(sw.ids.filter((x): x is string => typeof x === "string" && /^[\w-]{1,60}$/.test(x)))].slice(0, MAX_ALT_LINES) : [];
    const swapped = sw && typeof sw.at === "string" && ids.length ? { ids, at: sw.at } : null;
    const editedAt = typeof o.editedAt === "string" && o.editedAt ? o.editedAt : null;
    out.push({
      key,
      name,
      option,
      inPrice,
      alts: alts.map((a, i) => ({ name: a.name, lines: i === inPrice ? null : (a.lines ?? []) })),
      ...(swapped ? { swapped } : {}),
      ...(editedAt ? { editedAt } : {}),
    });
  }
  return out;
}

/** A fresh key for a choice named `name`: its words, and four of `salt`'s
    letters to tell two of the same name apart ("vents-k3f9"). */
export function choiceKey(name: string, taken: readonly string[], salt: string): string {
  const words =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 30)
      .replace(/-+$/, "") || "choice";
  const tail = (salt.toLowerCase().replace(/[^a-z0-9]/g, "") + "0000").slice(0, 4);
  let key = `${words}-${tail}`;
  for (let n = 2; taken.includes(key); n++) key = `${words}-${tail}${n}`;
  return key;
}

/** The option's rows that are a choice's alternative in the price. */
export const rowsOf = <T extends Pick<QuoteLine, "optionIndex" | "choice">>(lines: readonly T[], c: Pick<QuoteChoice, "key" | "option">): T[] =>
  lines.filter((l) => l.optionIndex === c.option && l.choice === c.key);

/* ── the changes, each against the choices as they're read at the moment
   of writing, so a press made on an old copy is refused, not lost ── */

const gone: Refused = { refuse: "That choice isn't on the quote any more. It's been reloaded.", stale: true };
const moved: Refused = { refuse: "Someone changed that choice just now. It's been reloaded.", stale: true };

/** A new choice on `option`, the lines in the price its first alternative. */
export function addChoice(all: readonly QuoteChoice[], c: { key: string; name: string; option: number; inName: string }): QuoteChoice[] | Refused {
  if (all.some((x) => x.key === c.key)) return moved;
  if (all.length >= MAX_CHOICES) return { refuse: `A quote holds ${MAX_CHOICES} choices at most.` };
  if (all.some((x) => x.option === c.option && same(x.name, c.name))) return { refuse: "There's a choice of that name on this option already." };
  return [...all, { key: c.key, name: c.name, option: c.option, inPrice: 0, alts: [{ name: c.inName, lines: null }] }];
}

/** Another alternative, its lines `lines`, out of the price; one of that
    name already there is left as it is (pressed twice). */
export function addAlt(all: readonly QuoteChoice[], key: string, name: string, lines: readonly LineFields[]): QuoteChoice[] | Refused {
  const c = all.find((x) => x.key === key);
  if (!c) return gone;
  if (c.alts.some((a) => same(a.name, name))) return [...all];
  if (c.alts.length >= MAX_ALTS) return { refuse: `A choice holds ${MAX_ALTS} alternatives at most.` };
  if (lines.length > MAX_ALT_LINES) return { refuse: `An alternative holds ${MAX_ALT_LINES} lines at most.` };
  return all.map((x) => (x.key === key ? { ...x, alts: [...x.alts, { name, lines: lines.map((f) => ({ ...f, optionIndex: x.option })) }] } : x));
}

/** Alternative `alt` put in the price, where `from` was: `from` keeps the
    lines that were the rows (`kept`), and `alt`'s are the rows now. Refused
    when the choice has moved since it was read: another in the price, or
    the alternative not the one the page named. `swapped`: the rows it put
    in, while an approval stood (approvalTimes); null, none to carry it. */
export function putInPrice(
  all: readonly QuoteChoice[],
  key: string,
  alt: number,
  from: number,
  kept: readonly LineFields[],
  altName?: string,
  swapped: { ids: string[]; at: string } | null = null,
): QuoteChoice[] | Refused {
  const c = all.find((x) => x.key === key);
  if (!c) return gone;
  if (c.inPrice !== from || alt < 0 || alt >= c.alts.length || alt === from) return moved;
  if (altName != null && !same(c.alts[alt]!.name, altName)) return moved;
  if (kept.length > MAX_ALT_LINES) return { refuse: `An alternative holds ${MAX_ALT_LINES} lines at most.` };
  return all.map((x) => {
    if (x.key !== key) return x;
    const { swapped: _was, ...rest } = x;
    return {
      ...rest,
      inPrice: alt,
      alts: x.alts.map((a, i) => (i === from ? { ...a, lines: kept.map((f) => ({ ...f, optionIndex: x.option })) } : i === alt ? { ...a, lines: null } : a)),
      ...(swapped && swapped.ids.length ? { swapped: { ids: [...swapped.ids], at: swapped.at } } : {}),
    };
  });
}

/** A change to what a choice offers (an alternative added, named or taken
    off), stamped on it: the paper and ServiceM8 say those words, so an
    approval given before them no longer stands (approvalTimes). One that
    changed nothing (pressed twice) isn't stamped. */
export function edited(was: readonly QuoteChoice[], next: QuoteChoice[] | Refused, key: string, now: string): QuoteChoice[] | Refused {
  if (refused(next)) return next;
  const before = JSON.stringify(was.find((x) => x.key === key) ?? null);
  return next.map((x) => (x.key === key && JSON.stringify(x) !== before ? { ...x, editedAt: now } : x));
}

/** A choice renamed, or one of its alternatives (`alt`). Two alternatives
    of one choice never share a name: a name is how the page says which. */
export function renameChoice(all: readonly QuoteChoice[], key: string, alt: number | null, name: string, altName?: string): QuoteChoice[] | Refused {
  const c = all.find((x) => x.key === key);
  if (!c) return gone;
  if (alt == null) {
    if (all.some((x) => x.key !== key && x.option === c.option && same(x.name, name))) return { refuse: "There's a choice of that name on this option already." };
    return all.map((x) => (x.key === key ? { ...x, name } : x));
  }
  if (alt < 0 || alt >= c.alts.length) return moved;
  if (altName != null && !same(c.alts[alt]!.name, altName)) return moved;
  if (c.alts.some((a, i) => i !== alt && same(a.name, name))) return { refuse: "That choice has an alternative of that name already." };
  return all.map((x) => (x.key === key ? { ...x, alts: x.alts.map((a, i) => (i === alt ? { ...a, name } : a)) } : x));
}

/** An alternative taken off: never the one in the price. */
export function dropAlt(all: readonly QuoteChoice[], key: string, alt: number, altName?: string): QuoteChoice[] | Refused {
  const c = all.find((x) => x.key === key);
  if (!c) return [...all];
  if (alt < 0 || alt >= c.alts.length) return moved;
  if (altName != null && !same(c.alts[alt]!.name, altName)) return moved;
  if (alt === c.inPrice) return { refuse: "The one in the price stays. Put another in the price first." };
  return all.map((x) => (x.key === key ? { ...x, inPrice: x.inPrice > alt ? x.inPrice - 1 : x.inPrice, alts: x.alts.filter((_, i) => i !== alt) } : x));
}

/** A choice taken off: the build keeps what's in the price. */
export const dropChoice = (all: readonly QuoteChoice[], key: string): QuoteChoice[] => all.filter((x) => x.key !== key);

/* ── what the page is told: names and words, never a price ── */

/** A line as an alternative's second line says it: "Ventmann double
    slot", "8 Ventmann double slot", "Pair coil, 15 m". */
const lineWords = (l: Pick<LineFields, "name" | "qty" | "unit">) => (l.unit ? `${l.name}, ${l.qty} ${l.unit}` : l.qty > 1 ? `${l.qty} ${l.name}` : l.name);

export type ChoiceView = {
  key: string;
  name: string;
  option: number;
  inPrice: number;
  /** each alternative's name and its lines, as words */
  alts: { name: string; lines: string[] }[];
};

/** The quote's choices for the page: the one in the price says the rows it is. */
export function choicesView(choices: readonly QuoteChoice[], lines: readonly QuoteLine[]): ChoiceView[] {
  return choices.map((c) => ({
    key: c.key,
    name: c.name,
    option: c.option,
    inPrice: c.inPrice,
    alts: c.alts.map((a, i) => ({ name: a.name, lines: (i === c.inPrice ? rowsOf(lines, c) : (a.lines ?? [])).map(lineWords) })),
  }));
}

/** A choice as its words alone: what it's called, its alternatives' names,
    and which is in the price. A QuoteChoice is one, and so is the page's. */
export type ChoiceNames = Pick<QuoteChoice, "key" | "name" | "option" | "inPrice"> & { alts: readonly { name: string }[] };

/** The option as it's built, in its choices' words, in their order: "14 kW, double slots". */
export const asBuiltWords = (choices: readonly ChoiceNames[], option: number): string =>
  choices
    .filter((c) => c.option === option)
    .map((c) => c.alts[c.inPrice]?.name ?? "")
    .filter(Boolean)
    .join(", ");

/* ── what each alternative does to the price ── */

export type ChoicesPrice = {
  /** by choice key, each alternative's ex GST difference from the build as
      it stands, in cents; 0 for the one in the price */
  diffs: Record<string, number[]>;
  /** by option, the lowest and highest the quote could come to ex GST over
      the customer's choices, and the way of picking each is: by choice key,
      the alternative it takes (Isaac, 29 November 2026: "provide lowest
      price for as per quote", which ServiceM8 is sent at, so it names them
      and is sent at their buy too). `every`: each way of picking was
      priced; past 256, each choice's own cheapest and dearest were picked,
      and that way priced */
  ranges: Record<number, ChoiceRange>;
  /** by choice key, its option's ex GST total built with the choice's lines
      left out: what the choice is worth is the build less this (the price
      breakdown, breakdown.ts) */
  without?: Record<string, number>;
};

export type ChoiceRange = {
  lowCents: number;
  highCents: number;
  every: boolean;
  low: Record<string, number>;
  high: Record<string, number>;
  /** what the lowest comes to at buy, ex GST */
  lowBuyCents: number;
};

/** An alternative's kept lines as lines the build-up reads. */
const asLines = (c: QuoteChoice, alt: number, fields: readonly LineFields[]): QuoteLine[] =>
  fields.map((f, n) => ({ ...f, optionIndex: c.option, choice: c.key, id: `${c.key}~${alt}~${n}`, version: 1, updatedAt: "", updatedBy: "" }));

/** Every choice's alternatives priced against its option as it stands,
    each by pricing the option again with it swapped in, and each option's
    lowest and highest over every way of picking (up to 256 of them; past
    that, each choice's own cheapest and dearest, put together and priced,
    so either end is still a total some way of picking comes to). `loadings`
    by option, as the quote's. */
export function priceChoices(lines: readonly QuoteLine[], choices: readonly QuoteChoice[], s: BuildSettings, loadings: Readonly<Record<number, Loading>> = {}): ChoicesPrice {
  const diffs: Record<string, number[]> = {};
  const ranges: ChoicesPrice["ranges"] = {};
  const withouts: Record<string, number> = {};
  for (const option of [...new Set(choices.map((c) => c.option))]) {
    const here = choices.filter((c) => c.option === option);
    const mine = lines.filter((l) => l.optionIndex === option);
    const loading = loadings[option] ?? null;
    const build = (ls: readonly QuoteLine[]) => buildOf(ls, s, loading);
    const total = (ls: readonly QuoteLine[]) => build(ls).exGstCents;
    const altOf = (c: QuoteChoice, j: number) => (j === c.inPrice ? rowsOf(mine, c) : asLines(c, j, c.alts[j]!.lines ?? []));
    const built = total(mine);
    for (const c of here) {
      const without = mine.filter((l) => l.choice !== c.key);
      withouts[c.key] = total(without);
      diffs[c.key] = c.alts.map((_, j) => (j === c.inPrice ? 0 : total([...without, ...altOf(c, j)]) - built));
    }
    const keys = new Set(here.map((c) => c.key));
    const rest = mine.filter((l) => !l.choice || !keys.has(l.choice));
    /* one way of picking, an alternative for each choice, built up */
    const way = (picks: readonly number[]) => build([...rest, ...here.flatMap((c, k) => altOf(c, picks[k]!))]);
    const byKey = (picks: readonly number[]) => Object.fromEntries(here.map((c, k) => [c.key, picks[k]!]));
    const ways = here.reduce((n, c) => n * c.alts.length, 1);
    if (ways <= MAX_COMBINATIONS) {
      let low = { cents: Infinity, buy: 0, picks: [] as number[] };
      let high = { cents: -Infinity, picks: [] as number[] };
      for (let w = 0; w < ways; w++) {
        let left = w;
        const picks = here.map((c) => {
          const j = left % c.alts.length;
          left = Math.floor(left / c.alts.length);
          return j;
        });
        const b = way(picks);
        if (b.exGstCents < low.cents) low = { cents: b.exGstCents, buy: b.buyCents, picks };
        if (b.exGstCents > high.cents) high = { cents: b.exGstCents, picks };
      }
      ranges[option] = { lowCents: low.cents, highCents: high.cents, every: true, low: byKey(low.picks), high: byKey(high.picks), lowBuyCents: low.buy };
    } else {
      /* each choice's own cheapest and dearest, the first of equals */
      const end = (better: (a: number, b: number) => boolean) => here.map((c) => diffs[c.key]!.reduce((best, d, j, all) => (better(d, all[best]!) ? j : best), 0));
      const lowPicks = end((a, b) => a < b);
      const highPicks = end((a, b) => a > b);
      const lo = way(lowPicks);
      ranges[option] = { lowCents: lo.exGstCents, highCents: way(highPicks).exGstCents, every: false, low: byKey(lowPicks), high: byKey(highPicks), lowBuyCents: lo.buyCents };
    }
  }
  return { diffs, ranges, without: withouts };
}

/* ── an approval, through a swap (Isaac, 29 November 2026: the office puts
   in the price what the customer ticked, then presses Customer accepted) ── */

/** The times an approval is judged against (approvalStands): every row's
    last change, and each choice's last change to what it offers. A row a
    swap put in the price while the approval stood is left out while nobody
    has changed it since (still its first version, still in that choice):
    it's one of the alternatives that were approved, so ticking it isn't a
    change to the quote. The rows it took out are gone, and count for
    nothing either way. A change to such a row's quantity or price counts as
    any change does. */
export function approvalTimes(
  lines: readonly Pick<QuoteLine, "id" | "version" | "updatedAt" | "choice">[],
  choices: readonly Pick<QuoteChoice, "key" | "swapped" | "editedAt">[] = [],
): string[] {
  const swappedIn = new Map<string, string>();
  for (const c of choices) for (const id of c.swapped?.ids ?? []) swappedIn.set(id, c.key);
  return [
    ...lines.filter((l) => !(l.version === 1 && !!l.choice && swappedIn.get(l.id) === l.choice)).map((l) => l.updatedAt),
    ...choices.flatMap((c) => (c.editedAt ? [c.editedAt] : [])),
  ];
}

/* AN OPTION THAT'S ONLY A SMALL CHANGE BECOMES A CHOICE (3607, 2 December
   2026). Tiff had no way to make a choice, her rule said "each option is a
   whole job", and 3607 came out as four whole copies of one underfloor
   ducted job: on/off or linear zones, by one kitchen outlet or a second
   kicker (Isaac: "It's created 4 different options, and some of them are
   just minor changes. I thought we tidied this section up"). What one
   option has that another hasn't is the choice: the base's own lines that
   differ are the alternative in the price, the other's the one out of it. */

/** A line as two options are compared: everything that prices or names it. */
const signature = (l: Pick<LineFields, "kind" | "code" | "name" | "qty" | "unit" | "costCents" | "sellCents" | "system" | "group">) =>
  JSON.stringify([l.kind, (l.code ?? "").toUpperCase(), l.name.trim().toLowerCase(), l.qty, l.unit, l.costCents, l.sellCents ?? null, l.system.trim().toLowerCase(), l.group.trim().toLowerCase()]);

/** What `base` has that `other` hasn't (its rows, by id) and what `other`
    has that `base` hasn't (as lines an alternative keeps); a line the same
    on both is matched once each, so two of a thing against one leaves one. */
export function optionDiff(base: readonly QuoteLine[], other: readonly QuoteLine[]): { only: QuoteLine[]; extra: LineFields[] } {
  const left = new Map<string, QuoteLine[]>();
  for (const l of base) left.set(signature(l), [...(left.get(signature(l)) ?? []), l]);
  const extra: LineFields[] = [];
  for (const l of other) {
    const same = left.get(signature(l));
    if (same?.length) same.shift();
    else extra.push(keptLine(l)!);
  }
  return { only: [...left.values()].flat(), extra };
}
