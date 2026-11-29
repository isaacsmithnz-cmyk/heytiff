import type { FinePrint } from "@/lib/jobs/supplied-scope";
import type { QuoteLine } from "../lines";
import type { LinesProposal } from "../lines-proposal";
import type { Fit } from "../fit";
import type { PaymentPreset } from "../payment";
import type { ReviewFinding } from "../review";

/* HOW TIFF'S CHECK IS SCORED: pure, and unit-tested in CI.

   The check is quality control on the paperwork (Isaac, 29 November 2026:
   "so quality control"): the paper the customer reads matches what's
   priced, and nothing on the quote is a slip. So it's scored two ways, on
   quotes kept outside the repo (they name real clients):
   - a CLEAN quote, one he sent as it is, should raise nothing. Every
     finding on one is counted against the check.
   - a PLANTED quote is a clean one with one slip put in it: a figure
     changed on the paper, a promised line taken off, a $0 line. The check
     should catch that slip, at its spot, and raise nothing else.
   Each runs three times, as her read differs from run to run. A finding
   is the rules' (counted, no read) or hers. */

/** One quote as the check reads it, kept as it was when the case was made. */
export type CheckCase = {
  id: string;
  /** the job's number, to find it again */
  job: string;
  lines: QuoteLine[];
  proposal: LinesProposal | null;
  names: string[];
  facts: { business: string; client: string | null; site: string | null };
  fits: Fit[];
  /** each unit line's maker's cooling kW, by line id */
  coolKw: Record<string, number>;
  fine: FinePrint[];
};

/** What a slip does to a clean quote. A block is the paper's key, as the
    check names it: "title", "intro", "summary-0", "work-0", "included-0",
    "notIncluded". */
export type Slip =
  /* words on the paper changed: `find` must be there */
  | { op: "words"; block: string; find: string; put: string }
  /* an item added to a list on the paper; on work-N, to its area of that name, or its first */
  | { op: "add"; block: string; item: string; area?: string }
  | { op: "drop"; lineId: string }
  | { op: "set"; lineId: string; set: Partial<Pick<QuoteLine, "qty" | "sellCents" | "costCents" | "name" | "code" | "kind" | "group">> }
  /* a line copied, as a line of its own, changed by `set` */
  | { op: "copy"; lineId: string; newId: string; set?: Partial<Pick<QuoteLine, "qty" | "sellCents" | "costCents" | "name" | "code" | "kind" | "group" | "why">> }
  | { op: "payment"; preset: PaymentPreset };

export type SlipKind =
  | "kw"
  | "promised"
  | "leftover"
  | "zero-price"
  | "zero-qty"
  | "twice"
  | "count"
  | "bath-outlet"
  | "cones-and-grilles"
  | "payment";

/** One slip put in one clean quote, and where the check should find it. */
export type Plant = {
  id: string;
  /** the clean case's id it's planted in */
  from: string;
  kind: SlipKind;
  slip: Slip[];
  expect: {
    /** caught when a finding names any of these lines… */
    lineIds?: string[];
    /** …or is about one of these blocks of the paper */
    blocks?: string[];
    /** and, where given, its topic, words or "put" match this (a regex, case aside) */
    words?: string;
  };
};

/** A finding on a clean quote that counts as expected, not against the
    check, until Isaac rules on it: one that might be a real mistake on a
    quote he sent (3444's custom grilles, both not included and priced). It
    holds for the plants made from it too. */
export type Known = { case: string; why: string; expect: Plant["expect"] };

export type Source = "rule" | "read";
export type Found = { source: Source; finding: ReviewFinding };

/* ── planting ── */

const blockKey = /^(summary|work|included)-(\d{1,2})$/;

function wordsIn(p: LinesProposal, block: string, find: string, put: string): LinesProposal | null {
  const swap = (s: string) => (s.includes(find) ? s.split(find).join(put) : null);
  if (block === "title" || block === "intro") {
    const next = swap(p[block]);
    return next === null ? null : { ...p, [block]: next };
  }
  if (block === "notIncluded") {
    const notIncluded = p.notIncluded.map((s) => swap(s) ?? s);
    return notIncluded.some((s, i) => s !== p.notIncluded[i]) ? { ...p, notIncluded } : null;
  }
  const m = blockKey.exec(block);
  const o = m ? p.options[Number(m[2])] : undefined;
  if (!m || !o) return null;
  let next = o;
  if (m[1] === "summary") {
    const s = swap(o.summary);
    if (s === null) return null;
    next = { ...o, summary: s };
  } else if (m[1] === "included") {
    const included = o.included.map((s) => swap(s) ?? s);
    if (included.every((s, i) => s === o.included[i])) return null;
    next = { ...o, included };
  } else {
    const areas = o.areas.map((a) => ({ ...a, items: a.items.map((s) => swap(s) ?? s) }));
    if (areas.every((a, i) => a.items.every((s, k) => s === o.areas[i]!.items[k]))) return null;
    next = { ...o, areas };
  }
  return { ...p, options: p.options.map((x, i) => (i === Number(m[2]) ? next : x)) };
}

function addIn(p: LinesProposal, block: string, item: string, area?: string): LinesProposal | null {
  if (block === "notIncluded") return { ...p, notIncluded: [...p.notIncluded, item] };
  const m = blockKey.exec(block);
  const i = m ? Number(m[2]) : -1;
  const o = p.options[i];
  if (!m || !o || m[1] === "summary") return null;
  const at = Math.max(0, area ? o.areas.findIndex((a) => a.name === area) : 0);
  if (area && o.areas[at]?.name !== area) return null;
  const next = m[1] === "included" ? { ...o, included: [...o.included, item] } : { ...o, areas: o.areas.length ? o.areas.map((a, k) => (k === at ? { ...a, items: [...a.items, item] } : a)) : [{ name: "", items: [item] }] };
  return { ...p, options: p.options.map((x, k) => (k === i ? next : x)) };
}

/** The clean case with the plant's slip in it. Throws where the slip
    doesn't land (a line or words that aren't there), so a case that's gone
    stale fails loudly instead of scoring a quote with nothing planted. */
export function planted(base: CheckCase, p: Plant): CheckCase {
  let lines = base.lines.map((l) => ({ ...l }));
  let proposal = base.proposal;
  let payment: PaymentPreset | null = null;
  const line = (id: string) => {
    const l = lines.find((x) => x.id === id);
    if (!l) throw new Error(`${p.id}: no line ${id} on ${base.id}`);
    return l;
  };
  for (const s of p.slip) {
    if (s.op === "drop") {
      line(s.lineId);
      lines = lines.filter((l) => l.id !== s.lineId);
    } else if (s.op === "set") {
      const l = line(s.lineId);
      lines = lines.map((x) => (x === l ? { ...x, ...s.set } : x));
    } else if (s.op === "copy") {
      const l = line(s.lineId);
      if (lines.some((x) => x.id === s.newId)) throw new Error(`${p.id}: line ${s.newId} is already on ${base.id}`);
      const i = lines.indexOf(l);
      lines = [...lines.slice(0, i + 1), { ...l, ...s.set, id: s.newId }, ...lines.slice(i + 1)];
    } else if (s.op === "payment") {
      payment = s.preset;
    } else {
      if (!proposal) throw new Error(`${p.id}: ${base.id} has no paper to plant words in`);
      const next = s.op === "words" ? wordsIn(proposal, s.block, s.find, s.put) : addIn(proposal, s.block, s.item, s.area);
      if (!next) throw new Error(`${p.id}: ${s.op === "words" ? `"${s.find}"` : "an item"} doesn't go in ${s.block} on ${base.id}`);
      proposal = next;
    }
  }
  if (payment) {
    if (!proposal) throw new Error(`${p.id}: ${base.id} has no paper for payment terms`);
    proposal = { ...proposal, payment: { ...proposal.payment, preset: payment } };
  }
  const ids = new Set(lines.map((l) => l.id));
  return {
    ...base,
    id: p.id,
    lines,
    proposal,
    fits: base.fits.filter((f) => ids.has(f.key)),
    coolKw: Object.fromEntries(Object.entries(base.coolKw).filter(([k]) => ids.has(k) || p.slip.some((s) => s.op === "copy" && s.newId === k))),
  };
}

/* ── scoring ── */

/** Is this finding the plant's slip? At its spot (one of its lines, or its
    block), and saying what it's about where the plant says so. */
export function isTheSlip(f: ReviewFinding, expect: Plant["expect"]): boolean {
  const where =
    (!expect.lineIds?.length && !expect.blocks?.length) ||
    (expect.lineIds ?? []).some((id) => f.lineIds.includes(id)) ||
    (expect.blocks ?? []).includes(f.block);
  if (!where) return false;
  if (!expect.words) return true;
  return new RegExp(expect.words, "i").test(`${f.topic} ${f.words} ${f.put}`);
}

export type RunScore = {
  /** findings that aren't the slip, or known: every other finding on a clean quote */
  extra: Found[];
  /** findings expected on the quote it's made from (Known) */
  known?: number;
  /** the planted slip's finding, by which source; null on a clean quote or where it was missed */
  caughtBy: Source | null;
  error?: string;
};

export function scoreRun(found: readonly Found[], plant: Plant | null, error?: string, known: readonly Known[] = []): RunScore {
  if (error) return { extra: [], caughtBy: null, error };
  const hits = plant ? found.filter((x) => isTheSlip(x.finding, plant.expect)) : [];
  const rest = found.filter((x) => !hits.includes(x));
  const expected = rest.filter((x) => known.some((k) => isTheSlip(x.finding, k.expect)));
  const extra = rest.filter((x) => !expected.includes(x));
  const by: Source | null = hits.some((h) => h.source === "rule") ? "rule" : hits.length ? "read" : null;
  return { extra, caughtBy: by, ...(expected.length ? { known: expected.length } : {}) };
}

export type CaseScore = { id: string; plant: Plant | null; runs: RunScore[] };

/** A case passes when every run raised nothing extra and, planted, caught the slip. */
export const casePasses = (c: CaseScore) => c.runs.length > 0 && c.runs.every((r) => !r.error && r.extra.length === 0 && (!c.plant || r.caughtBy !== null));

export type Summary = {
  clean: { cases: number; runs: number; findings: number; byRule: number; byRead: number; passed: number };
  planted: { cases: number; runs: number; caught: number; byRule: number; byRead: number; extra: number; passed: number };
  /** per kind of slip: runs that caught it, of runs */
  kinds: Record<string, { caught: number; of: number }>;
  errors: number;
};

export function summarise(scores: readonly CaseScore[]): Summary {
  const s: Summary = {
    clean: { cases: 0, runs: 0, findings: 0, byRule: 0, byRead: 0, passed: 0 },
    planted: { cases: 0, runs: 0, caught: 0, byRule: 0, byRead: 0, extra: 0, passed: 0 },
    kinds: {},
    errors: 0,
  };
  for (const c of scores) {
    const ok = c.runs.filter((r) => !r.error);
    s.errors += c.runs.length - ok.length;
    if (!c.plant) {
      s.clean.cases += 1;
      s.clean.runs += ok.length;
      for (const r of ok) {
        s.clean.findings += r.extra.length;
        s.clean.byRule += r.extra.filter((x) => x.source === "rule").length;
        s.clean.byRead += r.extra.filter((x) => x.source === "read").length;
      }
      if (casePasses(c)) s.clean.passed += 1;
      continue;
    }
    s.planted.cases += 1;
    s.planted.runs += ok.length;
    const k = (s.kinds[c.plant.kind] ??= { caught: 0, of: 0 });
    for (const r of ok) {
      k.of += 1;
      s.planted.extra += r.extra.length;
      if (r.caughtBy) {
        k.caught += 1;
        s.planted.caught += 1;
        if (r.caughtBy === "rule") s.planted.byRule += 1;
        else s.planted.byRead += 1;
      }
    }
    if (casePasses(c)) s.planted.passed += 1;
  }
  return s;
}

/* ── reading cases from disk ── */

export function parseCheckCase(raw: unknown, file: string): CheckCase {
  const c = raw as Partial<CheckCase>;
  if (!c || typeof c !== "object") throw new Error(`${file}: not an object`);
  if (typeof c.id !== "string" || !c.id) throw new Error(`${file}: no id`);
  if (!Array.isArray(c.lines) || !c.lines.length) throw new Error(`${file} (${c.id}): no lines`);
  if (!c.facts || typeof c.facts.business !== "string") throw new Error(`${file} (${c.id}): no facts`);
  return { names: [], fits: [], coolKw: {}, fine: [], proposal: null, job: "", ...c } as CheckCase;
}

export function parseKnown(raw: unknown, file: string): Known {
  const k = raw as Partial<Known>;
  if (!k || typeof k !== "object" || typeof k.case !== "string" || !k.case) throw new Error(`${file}: a known finding on no case`);
  const e = k.expect;
  if (!e || (!e.lineIds?.length && !e.blocks?.length)) throw new Error(`${file} (${k.case}): a known finding says nowhere it is`);
  return { case: k.case, why: typeof k.why === "string" ? k.why : "", expect: e };
}

export function parsePlant(raw: unknown, file: string): Plant {
  const p = raw as Partial<Plant>;
  if (!p || typeof p !== "object") throw new Error(`${file}: not an object`);
  if (typeof p.id !== "string" || !p.id) throw new Error(`${file}: a plant with no id`);
  if (typeof p.from !== "string" || !p.from) throw new Error(`${file} (${p.id}): planted in nothing`);
  if (!Array.isArray(p.slip) || !p.slip.length) throw new Error(`${file} (${p.id}): no slip`);
  const e = p.expect;
  if (!e || (!e.lineIds?.length && !e.blocks?.length && !e.words)) throw new Error(`${file} (${p.id}): says nowhere to find it, so anything would catch it`);
  return p as Plant;
}
