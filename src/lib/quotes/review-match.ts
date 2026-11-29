import type { FinePrint } from "@/lib/jobs/supplied-scope";
import type { QuoteLine } from "./lines";
import type { LinesProposal } from "./lines-proposal";
import { COVERS_RULE, COVERS_SCHEMA, coversOf, type Cover } from "./review-covers";
import { MAX_FINDINGS, lineRefs, type ReviewAnswer, type ReviewFinding } from "./review";

/* TIFF'S READ MATCHES; IT DOESN'T JUDGE (Isaac, 29 November 2026: "the
   review turned out to be a bit shit", then "so quality control"). Asked to
   find what was wrong, she always found something: 84 findings on six
   quotes he'd sent, the same quotes she caught planted slips in, among them
   "confirm the circuit suits", "no price validity", a supplier's cost read
   as a sell price. So she no longer says what's wrong. She fills in four
   lists of what's on the quote, and this file decides what doesn't match:
   - promises: each thing the paper says is supplied or done, in its own
     words, with the lines that price it;
   - unsaid: each unit, outlet or whole piece of work priced that the paper
     never says;
   - figures: a kW, model or count on the paper that isn't the line's;
   - contradicts: a Not included item that a priced line is.
   Every quote and line id she gives is checked against the quote: words not
   on the paper word for word, and lines not on the quote, fall away, and so
   does a figure that's the same on both sides. What's left is a finding,
   in fixed words, with fixes that change the quote; none asks for anything
   to be confirmed. Pure. */

export const MATCH_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["promises", "unsaid", "figures", "contradicts", "covers"],
  properties: {
    promises: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["block", "quote", "lineIds"],
        properties: { block: { type: "string" }, quote: { type: "string" }, lineIds: { type: "array", items: { type: "string" } } },
      },
    },
    unsaid: {
      type: "array",
      items: { type: "object", additionalProperties: false, required: ["lineId"], properties: { lineId: { type: "string" } } },
    },
    figures: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["block", "quote", "paper", "line", "lineIds"],
        properties: {
          block: { type: "string" },
          quote: { type: "string" },
          paper: { type: "string" },
          line: { type: "string" },
          lineIds: { type: "array", items: { type: "string" } },
        },
      },
    },
    contradicts: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["quote", "lineIds"],
        properties: { quote: { type: "string" }, lineIds: { type: "array", items: { type: "string" } } },
      },
    },
    covers: COVERS_SCHEMA,
  },
} as const;

export function matchPrompt(input: { business: string; asked?: boolean }): string {
  return `You are Tiff, doing quality control on a quote from ${input.business}, an air-conditioning business, before it's marked ready to send. The quote is above: each option's lines, each with its short name in square brackets (L1, L2), then the proposal the customer reads, one item a row, each tagged with its block key in square brackets.

Don't judge the quote. Never say what's wise, what the job might need, or what's worth checking: that's the estimator's call, and it was made. Match the paper to the lines, and fill in the lists below. The code compares them and raises only what doesn't match. On most quotes everything matches.

1. "promises": every thing the paper says the customer gets or has done, from the summary-N, work-N and included-N blocks only. Never read the intro, notIncluded, payment or notes for this. One entry per row (a summary's sentence each). An assumption, a condition, how long a price holds, what's left as it is and what someone else does aren't promises: leave them out.
- "quote": the paper's own words for it, copied exactly from one row, nothing added.
- "lineIds": the lines on that option that price it; one is enough where one does. A line for the thing prices it under any name: a plenum box is the plenum, a pair coil is the pipe and its insulation, a kit holds its parts, a unit's line holds its own features (Wi-Fi built in, DRED ready). Labour prices work done by people: install, run, connect, test, vacuum, commission, hand over, relocate, modify, disconnect. Consumables price sundries: fixings, tape, a gas top-up, nitrogen.
- Taking out, removing or disposing of an old system or its units, and recovering its refrigerant, is priced only by a line for it: a removal or decommissioning line, or labour named for it. Install labour never prices it.
- A room, outlet or unit the paper names is priced only by a line for it, or by a quantity that counts it with the others.
- [] only where no line on that option prices it at all.

2. "unsaid": each line on an option that the paper for that option never says, but only these lines: a unit (indoor or outdoor); an outlet the customer sees (a grille, diffuser or cone); a whole piece of work of its own (a removal, a variation, an extra visit). Its model or its name said anywhere on that option's paper counts as said. A said thing's parts are said with it: a grille's box, boot, plenum, nose cone or transition; a unit's brackets, feet, isolator, cable and pipe.

3. "figures": a figure on the paper that isn't its line's: a unit's kW against the maker's cooling on its line, a model code against the line's code, or a count of units, outlets, zones or controllers against the lines' quantity. Only these: never a length, hours, a price or a total. Only where they differ.
- "quote": the paper's words around it, copied exactly from one row. "paper": the figure as the paper says it ("7.1 kW", "Ten"). "line": the line's or the maker's ("6 kW", "8"). "lineIds": the lines it's about.

4. "contradicts": an item in notIncluded that a priced line plainly is: the very thing it says isn't included, priced anyway. A line for another purpose isn't one (an RCBO for a new circuit isn't a switchboard upgrade). "quote": the notIncluded item's words, exactly. "lineIds": the priced lines.

${input.asked ? COVERS_RULE.replace(/ A requirement that's missing is a "mismatch" finding too, unless it's plainly another trade's\./, "") : `- "covers": [], as nothing is listed under What the builder's set asks for.`}

"block" is the key in square brackets on the row you copied. "lineIds" and "lineId" are the lines' short names in square brackets (L1). Each list can be empty.`;
}

/* ── what she said, checked against the quote ── */

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const list = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.map(obj) : []);
const str = (v: unknown, max = 400) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
/** words compared as the paper has them, whitespace, case, quote marks and dashes aside */
export const flat = (s: string) =>
  s
    .toLowerCase()
    .replace(/[‘’`]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, "-")
    .replace(/\s+/g, " ")
    .replace(/[\s.;:,]+$/, "")
    .trim();

const BLOCK = /^(summary|work|included)-(\d{1,2})$/;

/** The paper's rows, by block: what a quote may be copied from. */
export function paperRows(p: LinesProposal | null): Map<string, string[]> {
  const rows = new Map<string, string[]>();
  if (!p) return rows;
  p.options.forEach((o, i) => {
    rows.set(`summary-${i}`, [o.summary]);
    rows.set(`work-${i}`, o.areas.flatMap((a) => (a.name ? [...a.items.map((t) => `${a.name}: ${t}`), ...a.items] : a.items)));
    rows.set(`included-${i}`, o.included);
  });
  rows.set("notIncluded", p.notIncluded);
  return rows;
}

const onRow = (rows: readonly string[] | undefined, quote: string) => {
  const q = flat(quote);
  return q.length > 0 && (rows ?? []).some((r) => flat(r).includes(q));
};

/** Everything an option's paper says, for "is it said": its title, intro and its own blocks. */
function optionWords(p: LinesProposal | null, option: number): string {
  if (!p) return "";
  const o = p.options[option];
  return flat([p.title, p.intro, o?.summary ?? "", ...(o?.areas ?? []).flatMap((a) => [a.name, ...a.items]), ...(o?.included ?? [])].join(" \n "));
}

/** Is the line said on the paper: its code, the code's start as a model is
    written (MSZ-AP50 for MSZ-AP50VGKD2-A2), or a name of its own. */
export function saidOnPaper(l: QuoteLine, words: string): boolean {
  const code = (l.code ?? "").toLowerCase().replace(/\s+/g, "");
  if (code) {
    if (words.includes(code)) return true;
    for (const t of words.match(/[a-z0-9][a-z0-9/-]{4,}/g) ?? []) if (/\d/.test(t) && /[a-z]/.test(t) && code.startsWith(t)) return true;
    return false;
  }
  const name = flat(l.name);
  return name.length > 3 && words.includes(name);
}

const WORD_NUMBERS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, single: 1, a: 1, an: 1 };
function numberOf(s: string): number | null {
  const t = flat(s);
  const m = /(\d+(?:\.\d+)?)/.exec(t);
  if (m) return Number(m[1]);
  const w = /^([a-z]+)\b/.exec(t);
  return w && w[1]! in WORD_NUMBERS ? WORD_NUMBERS[w[1]!]! : null;
}
const isKw = (s: string) => /\bkw\b/i.test(s);
const codeOf = (s: string) => s.toLowerCase().replace(/[\s()]/g, "");
/** a model code, not a number: letters run into digits ("AP50", "4F71") */
const codeLike = (s: string) => /[a-z]{2,}-?\d|\d[a-z]{2,}/i.test(s.replace(/\bkw\b/gi, ""));

/** The two sides of a figure are the same: the same number, or one code the start of the other. */
export function sameFigure(paper: string, line: string): boolean {
  const a = numberOf(paper);
  const b = numberOf(line);
  if (a !== null && b !== null && !codeLike(paper) && !codeLike(line)) return Math.abs(a - b) < 0.05;
  const x = codeOf(paper);
  const y = codeOf(line);
  return !!x && !!y && (x === y || x.startsWith(y) || y.startsWith(x));
}

/** The figure she gives for the line is the line's own: its maker's kW, its quantity, or its code. */
function lineSays(line: string, ls: readonly QuoteLine[], coolKw: (l: QuoteLine) => number | null): boolean {
  if (isKw(line)) {
    const n = numberOf(line);
    return n !== null && ls.some((l) => {
      const kw = coolKw(l);
      return kw !== null && Math.abs(kw - n) < 0.05;
    });
  }
  const n = numberOf(line);
  if (n !== null && !codeLike(line)) {
    const total = ls.reduce((s, l) => s + l.qty, 0);
    return Math.abs(total - n) < 0.01 || ls.some((l) => Math.abs(l.qty - n) < 0.01);
  }
  const c = codeOf(line);
  return !!c && ls.some((l) => {
    const lc = codeOf(l.code ?? "");
    return !!lc && (lc === c || lc.startsWith(c) || c.startsWith(lc));
  });
}

/* a row that isn't a promise of something done or supplied, whatever she
   says: an assumption, a condition, how long a price holds */
const NOT_A_PROMISE = /\b(assum\w*|holds? for|valid|subject to|by (?:the )?(?:builder|others|client|customer)|left in place|stays? as (?:it is|they are))\b/i;

const lineWord = (l: QuoteLine) => (l.code && !flat(l.name).includes(flat(l.code)) ? `${l.name} ${l.code}` : l.name);
const optionWord = (option: number) => `option ${option + 1}`;

function made(over: Partial<ReviewFinding> & Pick<ReviewFinding, "id" | "topic" | "words" | "answers">): ReviewFinding {
  return { kind: "mismatch", option: null, put: "", tab: "proposal", block: "", lineIds: [], state: "open", picked: null, reason: "", ...over };
}
const answer = (label: string, fix: string): ReviewAnswer => ({ label, fix });

/** Her lists, checked against the quote and made findings. */
export function matchFindings(
  raw: unknown,
  q: { lines: readonly QuoteLine[]; proposal: LinesProposal | null; coolKw: (l: QuoteLine) => number | null; fine?: readonly FinePrint[] }
): { findings: ReviewFinding[]; covers: Cover[] } {
  const o = obj(raw);
  const { idOf } = lineRefs(q.lines);
  const byRealId = new Map(q.lines.map((l) => [l.id, l]));
  /* her lines are by their short names (L1), or their ids */
  const byId = { get: (ref: string) => byRealId.get(idOf(ref) ?? "") };
  const rows = paperRows(q.proposal);
  const out: ReviewFinding[] = [];
  const seen = new Set<string>();
  const push = (f: ReviewFinding) => {
    const key = `${f.topic}|${f.block}|${flat(f.put)}|${f.lineIds.join(",")}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push(f);
  };
  const idsOn = (v: unknown, option: number | null) => [
    ...new Set(
      (Array.isArray(v) ? v : [])
        .map((x) => byId.get(str(x, 60)))
        .filter((l): l is QuoteLine => !!l && (option === null || l.optionIndex === option))
        .map((l) => l.id)
    ),
  ];

  /* promised, not priced */
  for (const p of list(o.promises)) {
    const block = str(p.block, 20);
    const m = BLOCK.exec(block);
    const quote = str(p.quote);
    if (!m || !onRow(rows.get(block), quote) || NOT_A_PROMISE.test(quote)) continue;
    const option = Number(m[2]);
    if (idsOn(p.lineIds, option).length > 0) continue;
    push(
      made({
        id: `p${out.length + 1}`,
        topic: "Promised, not priced",
        option,
        block,
        put: quote,
        words: `The paper says “${quote}”; nothing on the lines prices it.`,
        answers: [
          answer("Add it to the lines", `Add a line for “${quote}” to ${optionWord(option)}, priced from the book.`),
          answer("Take it off the paper", `Take “${quote}” off ${optionWord(option)}'s proposal.`),
        ],
      })
    );
  }

  /* priced, not said */
  for (const u of list(o.unsaid)) {
    const l = byId.get(str(u.lineId, 60));
    if (!l || saidOnPaper(l, optionWords(q.proposal, l.optionIndex))) continue;
    const name = lineWord(l);
    push(
      made({
        id: `u${out.length + 1}`,
        topic: "Priced, not said",
        option: l.optionIndex,
        tab: "breakdown",
        lineIds: [l.id],
        put: name,
        words: `${name} is priced, and the paper doesn't say it.`,
        answers: [
          answer("Say it on the paper", `Say ${name} on ${optionWord(l.optionIndex)}'s proposal, with the work it's for.`),
          answer("Take the line off", `Take ${name} off ${optionWord(l.optionIndex)}'s lines.`),
        ],
      })
    );
  }

  /* a wrong figure */
  for (const f of list(o.figures)) {
    const block = str(f.block, 20);
    const m = BLOCK.exec(block);
    const quote = str(f.quote);
    const paper = str(f.paper, 80);
    const line = str(f.line, 80);
    if (!m || !paper || !line || !onRow(rows.get(block), quote) || !flat(quote).includes(flat(paper))) continue;
    const option = Number(m[2]);
    const ids = idsOn(f.lineIds, option);
    const ls = ids.map((id) => byId.get(id)!);
    if (!ls.length || sameFigure(paper, line) || !lineSays(line, ls, q.coolKw)) continue;
    push(
      made({
        id: `f${out.length + 1}`,
        topic: "Wrong figure",
        option,
        block,
        lineIds: ids,
        put: paper,
        words: `The paper says ${paper}; the line is ${line}.`,
        answers: [answer("Use the line's figure", `In “${quote}” on ${optionWord(option)}'s proposal, change ${paper} to ${line}.`)],
      })
    );
  }

  /* not included, and priced */
  for (const c of list(o.contradicts)) {
    const quote = str(c.quote);
    if (!onRow(rows.get("notIncluded"), quote)) continue;
    const ls = idsOn(c.lineIds, null)
      .map((id) => byId.get(id)!)
      .filter((l) => (l.sellCents ?? 0) > 0 || l.costCents > 0);
    if (!ls.length) continue;
    const options = [...new Set(ls.map((l) => l.optionIndex))];
    const name = lineWord(ls[0]!);
    push(
      made({
        id: `c${out.length + 1}`,
        topic: "Said twice",
        option: options.length === 1 ? options[0]! : null,
        block: "notIncluded",
        lineIds: ls.map((l) => l.id),
        put: quote,
        words: `Not included says “${quote}”, and ${name} is priced.`,
        answers: [answer("Take it out of Not included", `Take “${quote}” out of Not included.`), answer("Take the line off", `Take ${name} off the lines.`)],
      })
    );
  }

  /* the builder's set's requirements: one nothing covers is a finding too */
  const fine = q.fine ?? [];
  const covers = coversOf(o.covers, fine.length);
  for (const c of covers) {
    const req = fine[c.n - 1];
    if (c.state !== "missing" || !req) continue;
    push(
      made({
        id: `r${c.n}`,
        topic: "Asked for, not covered",
        put: req.text.slice(0, 200),
        words: `The builder's set asks for “${req.text.slice(0, 200)}”; nothing on the quote covers it.`,
        answers: [answer("Cover it on the quote", `Cover “${req.text.slice(0, 200)}” on the quote: a line that prices it, or the proposal's words.`)],
      })
    );
  }

  return { findings: out.slice(0, MAX_FINDINGS), covers };
}
