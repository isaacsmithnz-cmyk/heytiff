import { VISIT_STAGES, type Visit, type VisitStage } from "./buildup";
import { MAX_OPTIONS as MAX_LINE_OPTIONS, type QuoteLine } from "./lines";
import { blocksChanged, proposalOf, type LinesProposal } from "./lines-proposal";
import type { UnitSpecs } from "./lookups";
import { normaliseDraft, type ProposalDraft, type UnitLine, type UnitRole } from "./proposal";
import { roomIn } from "./unit-name";
import { reviewOf, type QuoteReview } from "./review";
import { choicesOf, type QuoteChoice } from "./choices";

/* A QUOTE BUILT ON ITS KEPT LINES, AS THE JOB READS IT (slice 3.3) — the
   ServiceM8 send, the accepted option's materials, the Installation hours
   bar and the certificate's equipment all read a quote as a proposal's
   options: each with its units, its labour as visits, and which were
   accepted. A switched quote has no proposal yet (that's slice 7.1), so its
   options are drawn here from its lines, one for one, and nothing is read
   twice: what's on the lines is what the job gets.

   Which options were accepted is kept beside the switch, under the draft's
   own `byHand` key: an empty draft is still no proposal to every proposal
   reader, and a quote brought across from Tiff's builder keeps its old
   proposal, and its old accepted mark, untouched underneath. Pure. */

/** A hard job's loading on an option's labour, with its reason (9.2). */
export type OptionLoading = { pct: number; reason: string };

export type ByHand = {
  /** the options the client took, by index; one, as a client picks one */
  accepted: number[];
  /** each option's name, as the proposal and ServiceM8 give it; "" unnamed */
  names: string[];
  /** each option's loading on its labour, by index */
  loading: Record<number, OptionLoading>;
  /** the units asked to be compared with a unit line, by its id: codes (10.2) */
  compare: Record<string, string[]>;
  /** the supplier the whole job buys from where it sells the item; null:
      any (Isaac, 2026-10-08: "select aad to use only items from their price
      book unless something doesn't show up") */
  supplier: string | null;
  /** the proposal's words, written by Tiff or a person (7.1, lines-proposal.ts) */
  proposal: LinesProposal | null;
  /** lines priced from the web, by id: the page the price rests on (12.2) */
  researched: Record<string, { url: string; title: string }>;
  /** changes after it was accepted, each an option of its own (Isaac,
      2026-10-10: "even after it's been approved… it'll be variation then") */
  variations: Variation[];
  /** the approved quote sent to ServiceM8 as a quote (7.3): when, by
      whom, and whether it was only a trial run */
  sent?: { at: string; by: string; trial: boolean } | null;
  /** when the option was marked accepted, and by whom (Manually accept);
      absent on a yes marked before it was kept */
  acceptedMark?: { at: string; by: string } | null;
  /** the accepted quote sent to ServiceM8 as a work order: when, by whom,
      and what it carried (sendContent), so a quote changed since says
      Resend (Isaac, 1 December 2026: "resend to sm8 if quote edited at all") */
  workOrderSent?: { at: string; by: string; content: string } | null;
  /** No design pressed on the Design step (Isaac, 28 October 2026): when,
      and by whom. A design of the job's drawn since outranks it. */
  noDesign?: { at: string; by: string } | null;
  /** Tiff's check before it's marked ready to send (review.ts) */
  review?: QuoteReview | null;
  /** lines a fit check flags that a person kept as they are, by id: the
      line as it stood when kept (`fitPrint`), so a new code, name or
      quantity asks again (Isaac, 27 November 2026: "Keep the line") */
  keptFits?: Record<string, string>;
  /** the design's systems a person left off the quote, and its units a
      person said go, for the Studio to take out (design-units.ts) */
  designJoin?: DesignJoinMarks;
  /** the customer's choices: one build, and pick-one groups of lines that
      swap in and out of it (choices.ts; Isaac, 29 November 2026: "Yes,
      build it"). Absent: none */
  choices?: QuoteChoice[];
};

export type DesignJoinMarks = { leftOff: string[]; drop: string[] };

const ids = (v: unknown): string[] => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string" && /^[\w-]{1,60}$/.test(x)))].slice(0, 200) : []);

/** The design's marks on the quote, made safe. */
export function designJoinOf(raw: unknown): DesignJoinMarks {
  const o = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  return { leftOff: ids(o.leftOff), drop: ids(o.drop) };
}

/** Units the Studio was to take out, taken back: the design keeps them (its Undo). */
export function withoutDesignDrops(b: ByHand, ids: readonly string[]): ByHand {
  const was = b.designJoin ?? { leftOff: [], drop: [] };
  return { ...b, designJoin: { leftOff: was.leftOff, drop: was.drop.filter((d) => !ids.includes(d)) } };
}

/** A system left off the quote, or a unit for the Studio to take out. */
export function withDesignMark(b: ByHand, mark: { leftOff?: string; drop?: string }): ByHand {
  const was = b.designJoin ?? { leftOff: [], drop: [] };
  return {
    ...b,
    designJoin: {
      leftOff: mark.leftOff && !was.leftOff.includes(mark.leftOff) ? [...was.leftOff, mark.leftOff] : was.leftOff,
      drop: mark.drop && !was.drop.includes(mark.drop) ? [...was.drop, mark.drop] : was.drop,
    },
  };
}

/** A VARIATION TO THE ACCEPTED QUOTE: an option of its own, started as a
    copy of the accepted one and changed from there, priced as the
    difference; approved and accepted on its own, the accepted quote never
    changed. */
export type Variation = {
  /** Variation 1, 2… */
  n: number;
  /** the option it is */
  option: number;
  /** the accepted option it varies */
  of: number;
  /** what's changing, in the words it was started with */
  what: string;
  startedAt: string;
  startedBy: string;
  approvedAt: string | null;
  acceptedAt: string | null;
  /** its lines sent to ServiceM8 on the original job (decision 21, Isaac,
      2026-10-18): what went, on which job, so it can be shown and taken
      back; absent until it has gone */
  sm8?: VariationSent | null;
};
export const MAX_VARIATION_WHAT = 500;

/** AN ACCEPTED VARIATION, ADDED TO THE JOB IN SERVICEM8 (Isaac, 2026-10-18,
    decision 21: extra lines on the original job): when and by whom,
    whether it was only a trial run, the job's number, how many lines it
    was and how many went, and the uuid each line went under, the one a
    take-back names. No money: the landing shows it to a tech too. */
export type VariationSent = {
  at: string;
  by: string;
  trial: boolean;
  /** the job's number in ServiceM8, "3209"; null when the mirror has none */
  jobNumber: string | null;
  /** the lines the send was */
  lines: number;
  /** the lines ServiceM8 holds now */
  sent: number;
  /** each line's uuid in ServiceM8 */
  lineUuids: string[];
};

/** Whether a variation's lines are all in ServiceM8, for real: nothing of
    it goes again. */
export const variationInSm8 = (v: Pick<Variation, "sm8">): boolean => !!v.sm8 && !v.sm8.trial && v.sm8.lines > 0 && v.sm8.sent >= v.sm8.lines;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function sentOf(raw: unknown): VariationSent | null {
  const x = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : null;
  if (!x || typeof x.at !== "string" || !x.at) return null;
  const count = (v: unknown) => (typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 500 ? v : 0);
  return {
    at: x.at,
    by: said(x.by, 120),
    trial: x.trial === true,
    jobNumber: said(x.jobNumber, 40) || null,
    lines: count(x.lines),
    sent: count(x.sent),
    lineUuids: (Array.isArray(x.lineUuids) ? x.lineUuids : []).filter((u): u is string => typeof u === "string" && UUID_RE.test(u)).slice(0, 500),
  };
}

/** Units a compare holds beside its suggestions, at most. */
export const MAX_COMPARED = 4;

export const MAX_OPTION_NAME = 120;
/** 50% on the labour: a typo's ceiling, not a guide */
export const MAX_LOADING_PCT = 50;

const whole = (v: unknown) => (typeof v === "number" ? v : Number(v));
const said = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

/** One loading as given, made safe; null for none (no percent). */
export function loadingOf(raw: unknown): OptionLoading | null {
  const o = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const pct = whole(o.pct);
  if (!Number.isFinite(pct) || pct <= 0) return null;
  return { pct: Math.min(MAX_LOADING_PCT, Math.round(pct * 10) / 10), reason: said(o.reason, 200) };
}

/** The option a job's money is about: the one accepted, or the only one
    there is; null when there are several and none is taken yet. The job's
    money, its tracker and its purchases all measure against this one. Pure. */
export function pickOption(accepted: readonly number[], present: readonly number[]): number | null {
  const there = [...new Set(present)].sort((a, b) => a - b);
  const took = accepted.find((i) => there.includes(i));
  if (took !== undefined) return took;
  return there.length === 1 ? there[0]! : null;
}

/** The by-hand record a stored draft holds; empty when it holds none. */
export function byHandOf(draft: unknown): ByHand {
  const r = draft && typeof draft === "object" ? (draft as Record<string, unknown>).byHand : null;
  const o = r && typeof r === "object" ? (r as Record<string, unknown>) : {};
  const accepted = (Array.isArray(o.accepted) ? o.accepted : [])
    .map(whole)
    .filter((v, i, all) => Number.isInteger(v) && v >= 0 && v < 20 && all.indexOf(v) === i)
    .slice(0, 1);
  const names = (Array.isArray(o.names) ? o.names : []).slice(0, 20).map((n) => said(n, MAX_OPTION_NAME));
  const loading: Record<number, OptionLoading> = {};
  const rawLoading = o.loading && typeof o.loading === "object" ? (o.loading as Record<string, unknown>) : {};
  for (const [k, v] of Object.entries(rawLoading)) {
    const i = whole(k);
    const l = loadingOf(v);
    if (Number.isInteger(i) && i >= 0 && i < 20 && l) loading[i] = l;
  }
  const compare: Record<string, string[]> = {};
  const rawCompare = o.compare && typeof o.compare === "object" ? (o.compare as Record<string, unknown>) : {};
  for (const [id, codes] of Object.entries(rawCompare).slice(0, 50)) {
    const list = (Array.isArray(codes) ? codes : []).map((c) => said(c, 80)).filter(Boolean).slice(0, MAX_COMPARED);
    if (/^[\w-]{1,60}$/.test(id) && list.length) compare[id] = list;
  }
  const supplier = said(o.supplier, 40) || null;
  const proposal = o.proposal && typeof o.proposal === "object" ? proposalOf(o.proposal) : null;
  const researched: ByHand["researched"] = {};
  const rawResearched = o.researched && typeof o.researched === "object" ? (o.researched as Record<string, unknown>) : {};
  for (const [id, v] of Object.entries(rawResearched).slice(0, 100)) {
    const s = v && typeof v === "object" ? (v as Record<string, unknown>) : {};
    const url = said(s.url, 500);
    if (/^[\w-]{1,60}$/.test(id) && /^https?:\/\//.test(url)) researched[id] = { url, title: said(s.title, 200) || url };
  }
  const variations: Variation[] = [];
  for (const v of (Array.isArray(o.variations) ? o.variations : []).slice(0, 19)) {
    const x = v && typeof v === "object" ? (v as Record<string, unknown>) : {};
    const n = whole(x.n);
    const option = whole(x.option);
    const of = whole(x.of);
    const at = (k: string) => (typeof x[k] === "string" && x[k] ? (x[k] as string) : null);
    if (!Number.isInteger(n) || n < 1 || !Number.isInteger(option) || option < 1 || option > 19 || !Number.isInteger(of) || of < 0 || of === option) continue;
    if (variations.some((w) => w.option === option)) continue;
    const sm8 = sentOf(x.sm8);
    variations.push({
      n,
      option,
      of,
      what: said(x.what, MAX_VARIATION_WHAT),
      startedAt: at("startedAt") ?? "",
      startedBy: said(x.startedBy, 120),
      approvedAt: at("approvedAt"),
      acceptedAt: at("acceptedAt"),
      ...(sm8 ? { sm8 } : {}),
    });
  }
  const rawSent = o.sent && typeof o.sent === "object" ? (o.sent as Record<string, unknown>) : null;
  const kept = rawSent && typeof rawSent.at === "string" && rawSent.at ? { at: rawSent.at, by: said(rawSent.by, 120), trial: rawSent.trial === true } : null;
  /* a send made before the quote was approved again is the old version's */
  const sent = kept && sentStands(kept, proposal?.approvedAt ?? null) ? kept : null;
  const stamp = (v: unknown) => {
    const x = v && typeof v === "object" ? (v as Record<string, unknown>) : null;
    return x && typeof x.at === "string" && x.at ? { x, at: x.at, by: said(x.by, 120) } : null;
  };
  const mark = accepted.length ? stamp(o.acceptedMark) : null;
  const acceptedMark = mark ? { at: mark.at, by: mark.by } : null;
  const wo = stamp(o.workOrderSent);
  const workOrderSent = wo && typeof wo.x.content === "string" && wo.x.content ? { at: wo.at, by: wo.by, content: said(wo.x.content, 80) } : null;
  const rawNoDesign = o.noDesign && typeof o.noDesign === "object" ? (o.noDesign as Record<string, unknown>) : null;
  const noDesign = rawNoDesign && typeof rawNoDesign.at === "string" && rawNoDesign.at ? { at: rawNoDesign.at, by: said(rawNoDesign.by, 120) } : null;
  const review = reviewOf(o.review);
  const keptFits: Record<string, string> = {};
  const rawKept = o.keptFits && typeof o.keptFits === "object" ? (o.keptFits as Record<string, unknown>) : {};
  for (const [id, v] of Object.entries(rawKept).slice(0, 200)) if (/^[\w-]{1,60}$/.test(id) && typeof v === "string" && v.length <= 400) keptFits[id] = v;
  const choices = choicesOf(o.choices);
  return {
    accepted,
    names,
    loading,
    compare,
    supplier,
    proposal,
    researched,
    variations,
    ...(sent ? { sent } : {}),
    ...(noDesign ? { noDesign } : {}),
    ...(acceptedMark ? { acceptedMark } : {}),
    ...(workOrderSent ? { workOrderSent } : {}),
    ...(review ? { review } : {}),
    ...(Object.keys(keptFits).length ? { keptFits } : {}),
    ...(o.designJoin ? { designJoin: designJoinOf(o.designJoin) } : {}),
    ...(choices.length ? { choices } : {}),
  };
}

/** The quote's choices, as a change left them (choices.ts). */
export const withChoices = (b: ByHand, choices: readonly QuoteChoice[]): ByHand => ({ ...b, choices: [...choices] });

/** A line as a fit check sees it: what it is and how many. Kept against
    this, so changing any of it brings the check back. */
export const fitPrint = (l: { code?: string | null; name: string; qty: number }): string => `${(l.code ?? "").trim()}|${l.name.trim()}|${l.qty}`;

/** Whether a person kept this line, as it now is, past its fit check. */
export const fitKept = (kept: Readonly<Record<string, string>> | null | undefined, l: { id: string; code?: string | null; name: string; qty: number }): boolean => kept?.[l.id] === fitPrint(l);

/** A line kept past its fit check as it now is, or the keep taken back. */
export function withKeptFit(b: ByHand, l: { id: string; code?: string | null; name: string; qty: number }, keep: boolean): ByHand {
  const keptFits = { ...(b.keptFits ?? {}) };
  if (keep) keptFits[l.id] = fitPrint(l);
  else delete keptFits[l.id];
  return { ...b, keptFits };
}

/** Tiff's check kept on the quote, or taken off. */
export const withReview = (b: ByHand, review: QuoteReview | null): ByHand => ({ ...b, review });

/** WHETHER A SEND STILL STANDS (Isaac, 20 November 2026, bug 59: "i
    updated quote, now it still says update quote, and wont let me sent new
    version to sm8"): a send belongs to the approval it went under. A quote
    sent, then changed, which takes its approval off, and approved again is
    a new version nobody has had: the old send says nothing about it, so the
    page offers Send to ServiceM8 again. A send with no approval after it
    stands. */
export function sentStands(sent: { at: string }, approvedAt: string | null | undefined): boolean {
  if (!approvedAt) return true;
  const s = Date.parse(sent.at);
  const a = Date.parse(approvedAt);
  if (Number.isNaN(s) || Number.isNaN(a)) return true;
  return s >= a;
}

/** The approved quote sent to ServiceM8 as a quote, or a trial run of it. */
export const withSent = (b: ByHand, by: string, now: string, trial: boolean): ByHand => ({ ...b, sent: { at: now, by, trial } });

/** No design pressed on the Design step, or taken back. */
export const withNoDesign = (b: ByHand, on: boolean, by: string, now: string): ByHand => ({ ...b, noDesign: on ? { at: now, by } : null });

/** A variation started on option `option`, a copy of the accepted one: the
    next number, its words, and its name for the proposal and ServiceM8. */
export function withVariation(b: ByHand, option: number, what: string, by: string, now: string): ByHand {
  const of = b.accepted[0] ?? 0;
  const n = b.variations.reduce((m, v) => Math.max(m, v.n), 0) + 1;
  const names = [...b.names];
  while (names.length <= option) names.push("");
  names[option] = `Variation ${n}`;
  return {
    ...b,
    names,
    variations: [...b.variations, { n, option, of, what: said(what, MAX_VARIATION_WHAT), startedAt: now, startedBy: by, approvedAt: null, acceptedAt: null }],
  };
}

/** What a send of variation `option` to ServiceM8 did, kept on it. */
export const withVariationSent = (b: ByHand, option: number, sent: VariationSent): ByHand => ({
  ...b,
  variations: b.variations.map((v) => (v.option === option ? { ...v, sm8: sent } : v)),
});

/** A variation taken back while it is still an empty draft (Tiff's Undo,
    v2 step 6, slice D): its record and its name go. Its lines are the
    caller's to take off. */
export function withoutVariation(b: ByHand, option: number): ByHand {
  const names = [...b.names];
  if (option < names.length) names[option] = "";
  while (names.length && !names[names.length - 1]) names.pop();
  return { ...b, names, variations: b.variations.filter((v) => v.option !== option) };
}

/** Whether a variation is still the copy it was started as: never
    approved, accepted or sent, and its lines the accepted option's, line
    for line (a change made and put back counts as none). Only such a draft
    is taken back. */
export function variationUntouched(v: Variation, base: readonly QuoteLine[], varied: readonly QuoteLine[]): boolean {
  if (v.approvedAt || v.acceptedAt || v.sm8) return false;
  const key = (l: QuoteLine) =>
    JSON.stringify([l.system, l.group, l.name, l.code, l.supplierKey, l.kind, l.qty, l.unit, l.costCents, l.sellCents, l.duct, l.estimate ?? false, l.visit ?? null]);
  const a = base.map(key).sort();
  const b = varied.map(key).sort();
  return a.length === b.length && a.every((k, i) => k === b[i]);
}

/** A variation approved, or accepted by the client, now; marked again, it's taken off. */
export function withVariationMark(b: ByHand, option: number, mark: "approvedAt" | "acceptedAt", now: string): ByHand {
  return { ...b, variations: b.variations.map((v) => (v.option === option ? { ...v, [mark]: v[mark] ? null : now } : v)) };
}

/** The proposal's words changed: a patch over what's there (blocks left
    out stay as they were), stamped now, so an approval given before it no
    longer stands. */
export function withProposal(b: ByHand, patch: unknown, now: string, options: number, person = false): ByHand {
  const was = b.proposal ?? proposalOf({});
  const p = patch && typeof patch === "object" ? (patch as Record<string, unknown>) : {};
  const merged = proposalOf({ ...was, ...p, updatedAt: now, approvedAt: was.approvedAt, approvedBy: was.approvedBy, typed: was.typed });
  /* one set of words an option the quote has, never more or fewer */
  const opts = Array.from({ length: Math.max(1, options) }, (_, i) => merged.options[i] ?? { summary: "", areas: [], included: [] });
  const next = { ...merged, options: opts };
  /* whose words they are now: a person's typing makes a block theirs; Tiff
     writing over one makes it hers again (decision 5, 18 November 2026) */
  const changed = blocksChanged(was, next);
  const typed = person ? [...new Set([...was.typed, ...changed])] : was.typed.filter((k) => !changed.includes(k));
  return { ...b, proposal: { ...next, typed } };
}

/** The proposal approved by a person, now: one never written is approved
    as it's drawn, the lines with no words of their own. A send before it
    was the version before's (sentStands). */
export const withApproval = (b: ByHand, by: string, now: string): ByHand => ({
  ...b,
  proposal: { ...(b.proposal ?? { ...proposalOf({}), updatedAt: now }), approvedAt: now, approvedBy: by },
  sent: null,
});

/** The approval taken off: the quote is the next version, to approve again
    (quote-versions.ts). Its words stay as written. */
export const withoutApproval = (b: ByHand): ByHand => (b.proposal ? { ...b, proposal: { ...b.proposal, approvedAt: null, approvedBy: null }, sent: null } : b);

/** A line priced from the web, with the page it rests on; null takes the mark off. */
export function withResearched(b: ByHand, lineId: string, source: { url: string; title: string } | null): ByHand {
  const researched = { ...b.researched };
  if (source) researched[lineId] = { url: source.url.slice(0, 500), title: source.title.slice(0, 200) };
  else delete researched[lineId];
  return { ...b, researched };
}

/** The job's supplier set, or any with none. */
export const withSupplier = (b: ByHand, key: unknown): ByHand => ({ ...b, supplier: said(key, 40) || null });

/** A unit added to a line's compare: once, the newest kept. */
export function withCompared(b: ByHand, lineId: string, code: string): ByHand {
  const now = (b.compare[lineId] ?? []).filter((c) => c.toUpperCase() !== code.toUpperCase());
  return { ...b, compare: { ...b.compare, [lineId]: [...now, code].slice(-MAX_COMPARED) } };
}

/** Each option's name: as named on the quote, else, on a quote brought
    across, its old option's. */
export function optionNames(raw: unknown, byHand: ByHand): string[] {
  const old = (normaliseDraft(raw)?.options ?? []).map((o) => o.name);
  return Array.from({ length: Math.max(old.length, byHand.names.length) }, (_, i) => byHand.names[i] || old[i] || "");
}

/** Marking option `i` accepted, or taking the mark off: a client who picks
    one option has accepted only that one. */
export function toggleAccepted(b: ByHand, i: number, by = "", now = ""): ByHand {
  const taking = !b.accepted.includes(i);
  return { ...b, accepted: taking ? [i] : [], ...(now ? { acceptedMark: taking ? { at: now, by } : null } : {}) };
}

/** The accepted quote sent to ServiceM8 as a work order, and what it carried. */
export const withWorkOrderSent = (b: ByHand, by: string, now: string, content: string): ByHand => ({ ...b, workOrderSent: { at: now, by, content } });

/** The last option taken off the quote's own record (its lines go through
    removeLine): its name, its words on the proposal and what a person typed
    of them, its breakdown words, its loading, its choices and its yes. Only
    the last, so no other option's number moves. */
export function withoutLastOption(b: ByHand, option: number): ByHand {
  const block = /^(?:summary|work|included)-(\d{1,2})$/;
  const loading = Object.fromEntries(Object.entries(b.loading).filter(([k]) => Number(k) < option));
  const proposal = b.proposal
    ? {
        ...b.proposal,
        options: b.proposal.options.slice(0, option),
        typed: b.proposal.typed.filter((k) => !(block.test(k) && Number(block.exec(k)![1]) >= option)),
        breakdownWords: Object.fromEntries(Object.entries(b.proposal.breakdownWords ?? {}).filter(([k]) => Number(k.split(":")[0]) < option)),
      }
    : b.proposal;
  return {
    ...b,
    names: b.names.slice(0, option),
    proposal,
    loading,
    accepted: b.accepted.filter((i) => i < option),
    ...(b.choices ? { choices: b.choices.filter((c) => c.option < option) } : {}),
  };
}

/** Option `i` named; blank takes the name off. */
export function withName(b: ByHand, i: number, name: unknown): ByHand {
  const names = [...b.names];
  while (names.length <= i) names.push("");
  names[i] = said(name, MAX_OPTION_NAME);
  while (names.length && !names[names.length - 1]) names.pop();
  return { ...b, names };
}

/** Option `i`'s loading set, or taken off with no percent. */
export function withLoading(b: ByHand, i: number, raw: unknown): ByHand {
  const loading = { ...b.loading };
  const l = loadingOf(raw);
  if (l) loading[i] = l;
  else delete loading[i];
  return { ...b, loading };
}

/** What a unit line is: its maker's pack says, else its own words; a unit
    nothing tells is an indoor, as a unit with no role always has been
    (proposal.ts). */
export function roleOf(l: Pick<QuoteLine, "name">, specs: UnitSpecs | null): UnitRole {
  if (specs) return specs.role;
  if (/\b(exhaust|in-?line)?\s*fan\b/i.test(l.name)) return "fan";
  if (/\boutdoor\b|\bcondens/i.test(l.name)) return "outdoor";
  return "indoor";
}

/** A capacity as the quote says it: the pack's cooling, else the kW in its name. */
function capacityOf(l: Pick<QuoteLine, "name">, specs: UnitSpecs | null): string {
  if (specs?.coolKw != null) return `${specs.coolKw} kW`;
  const m = /(\d+(?:\.\d+)?)\s*kW\b/i.exec(l.name);
  return m ? `${m[1]} kW` : "";
}

/** One option's unit lines as the equipment rows a proposal keeps. Each
    system is the lines a person put under one name: its outdoors numbered
    in order across the option, its indoors run from its first outdoor, or,
    where a nameless system holds as many outdoors as indoors (a quote
    brought across holds every unit there), each from the outdoor in the
    same place. The system's name is the room. `specs` by line id. */
export function linesUnits(lines: readonly QuoteLine[], specs: ReadonlyMap<string, UnitSpecs | null>): UnitLine[] {
  const units = lines.filter((l) => l.kind === "unit" && l.qty > 0);
  const out: UnitLine[] = [];
  let n = 0;
  for (const system of [...new Set(units.map((l) => l.system))]) {
    const mine = units.filter((l) => l.system === system).map((l) => ({ l, s: specs.get(l.id) ?? null, role: roleOf(l, specs.get(l.id) ?? null) }));
    const outdoors = mine.filter((u) => u.role === "outdoor");
    const indoors = mine.filter((u) => u.role === "indoor");
    const first = n + 1;
    const numbers = new Map(outdoors.map((u) => [u.l.id, ++n]));
    const paired = system === "" && outdoors.length > 1 && outdoors.length === indoors.length;
    for (const u of mine) {
      const row: UnitLine = {
        role: u.role,
        /* a multi's head says the room it serves in its name, "Indoor unit, Study" (unit-name.ts) */
        room: u.role === "outdoor" ? "" : roomIn(u.l.name) || system,
        capacity: u.role === "fan" ? "" : capacityOf(u.l, u.s),
        type: /\bducted\b/i.test(u.l.name) || u.l.duct ? "Ducted" : "",
        model: (u.l.code ?? "").trim(),
        qty: Math.max(1, Math.round(u.l.qty)),
        system: u.role === "fan" ? 0 : u.role === "outdoor" ? numbers.get(u.l.id)! : outdoors.length === 0 ? 0 : paired ? first + indoors.indexOf(u) : first,
        lps: null,
      };
      /* a unit with nothing to say what or where it is isn't a row */
      if (row.model || row.room || row.capacity || row.type) out.push(row);
    }
  }
  return out;
}

/** A labour line's stage and crew, as its name gives them ("Rough-in: 2
    people", as a quote brought across names them, "Rough-in: 2 people,
    3.5 days" as Tiff does, or "Day 1: 3 people, 1 day" for a crew and time
    given, an Install); else one person installing. */
function stageOf(name: string): { stage: VisitStage; people: number } {
  const [head, ...rest] = name.split(":");
  const stage = VISIT_STAGES.find((s) => s.toLowerCase() === head.trim().toLowerCase());
  const crew = /^\s*(\d+)\s*(?:people|person)\b/i.exec(rest.join(":"));
  return { stage: stage ?? "Install", people: crew ? Math.max(1, Number(crew[1])) : 1 };
}

const squash = (s: string) => s.toLowerCase().replace(/[-\s]+/g, " ").trim();

/** The stage of the work a visit's own words name: "Install and
    commissioning" is Install, "Fit-off and commissioning" Fit-off, "Return:
    grilles" a Return; anything else, Install. */
export function stageNamed(words: string): VisitStage {
  const w = squash(words);
  return VISIT_STAGES.find((s) => w.startsWith(squash(s))) ?? VISIT_STAGES.find((s) => w.includes(squash(s))) ?? "Install";
}

const isLabour = (l: QuoteLine) => l.kind === "labour" && l.qty > 0;

/** An option's labour lines as visits: its hours over its crew, in the
    business's working day; with no working day set, a visit is still one
    visit. A line worked out task by task says its own stage and crew. */
export function labourVisits(lines: readonly QuoteLine[], dayHours: number | null): Visit[] {
  return lines.filter(isLabour).map((l) => {
    const { stage, people } = l.visit ? { stage: stageNamed(l.visit.stage), people: l.visit.people } : stageOf(l.name);
    return { stage, people, days: dayHours && dayHours > 0 ? Math.round((l.qty / people / dayHours) * 1000) / 1000 : 1 };
  });
}

/** Each of an option's labour lines' tasks, in labourVisits' order: none
    for a line typed in hours (slice 8.2). */
export const labourTasks = (lines: readonly QuoteLine[]): { task: string; hours: number }[][] =>
  lines.filter(isLabour).map((l) => (l.visit?.tasks ?? []).map((t) => ({ task: t.task, hours: t.hours })));

/** The quote as the job reads it: an option for each, named as the quote
    names it, its units and its labour, with the accepted mark. Null when it
    has no line at all. */
export function linesDraft(
  lines: readonly QuoteLine[],
  names: readonly string[],
  byHand: ByHand,
  specs: ReadonlyMap<string, UnitSpecs | null>,
  dayHours: number | null
): ProposalDraft | null {
  if (lines.length === 0) return null;
  const count = Math.max(names.length, ...lines.map((l) => l.optionIndex + 1));
  const options = Array.from({ length: count }, (_, i) => {
    const mine = lines.filter((l) => l.optionIndex === i);
    const visits = labourVisits(mine, dayHours);
    return {
      name: names[i] || `Option ${i + 1}`,
      lines: [],
      units: linesUnits(mine, specs),
      priceCents: null,
      labour: visits.length ? { visits, from: "you" } : null,
    };
  });
  /* every option it has, not an old draft's four: the certificate, the
     job's tasks and the send read option 5 on too */
  return normaliseDraft({ options, accepted: byHand.accepted.filter((i) => i < count) }, MAX_LINE_OPTIONS);
}

/** What the job's own materials list gets from one option's lines: every
    part, by its name, its code and how many. */
export function linesMaterials(lines: readonly QuoteLine[]): { name: string; sub: string; qty: string }[] {
  return lines
    .filter((l) => l.kind !== "labour" && l.qty > 0)
    .map((l) => ({ name: l.name, sub: l.code ?? "", qty: `${l.qty}${l.unit ? ` ${l.unit}` : ""}` }));
}

/** What an accepted variation puts on the job's own materials list: a part
    it added, all of it; a part it has more of, the extra. Each is marked
    with its variation, so it sits beside what the quote put on. A part it
    took off or has fewer of stays where it is: a picked one is bought, and
    a person takes off what isn't needed. */
export function variationMaterials(base: readonly QuoteLine[], varied: readonly QuoteLine[], n: number): { name: string; sub: string; qty: string }[] {
  const key = (l: QuoteLine) => (l.code ? `c:${l.code.toUpperCase()}` : `n:${l.name.toLowerCase()}`);
  const parts = (ls: readonly QuoteLine[]) => ls.filter((l) => l.kind !== "labour" && l.qty > 0);
  const had = new Map<string, number>();
  for (const l of parts(base)) had.set(key(l), (had.get(key(l)) ?? 0) + l.qty);
  const now = new Map<string, { line: QuoteLine; qty: number }>();
  for (const l of parts(varied)) {
    const was = now.get(key(l));
    now.set(key(l), { line: was?.line ?? l, qty: (was?.qty ?? 0) + l.qty });
  }
  const out: { name: string; sub: string; qty: string }[] = [];
  for (const [k, { line, qty }] of now) {
    const extra = Math.round((qty - (had.get(k) ?? 0)) * 100) / 100;
    if (extra <= 0) continue;
    out.push({ name: line.name, sub: [line.code, `Variation ${n}`].filter(Boolean).join(", "), qty: `${extra}${line.unit ? ` ${line.unit}` : ""}` });
  }
  return out;
}

/** The labour the lines hold, in person-hours: what was priced. */
export const linesHours = (lines: readonly QuoteLine[]) => Math.round(lines.filter((l) => l.kind === "labour").reduce((n, l) => n + l.qty, 0) * 10) / 10;
