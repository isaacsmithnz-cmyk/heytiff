import "server-only";
import { supabaseAdmin } from "@/lib/supabase-server";
import { unitSpecsOf } from "./fit-server";
import { orgTemplates } from "@/lib/templates/query";
import {
  byHandOf,
  linesDraft,
  optionNames,
  toggleAccepted,
  withWorkOrderSent,
  withApproval,
  withCompared,
  withLoading,
  withName,
  withNoDesign,
  withProposal,
  withResearched,
  withSupplier,
  withVariation,
  withVariationMark,
  withVariationSent,
  withReview,
  withKeptFit,
  withDesignMark,
  withoutLastOption,
  withoutDesignDrops,
  withoutApproval,
  withoutVariation,
  withSent,
  withChoices,
  variationUntouched,
  type ByHand,
  type Variation,
  type VariationSent,
} from "./lines-job";
import { changeLine, copyOption, readEngine, readLines, removeLine } from "./lines-server";
import { bookProducts } from "./book-view-server";
import { bookPrice } from "./session/tools";
import type { QuoteLine } from "./lines";
import { readOrgDay } from "./org-day-server";
import type { ProposalDraft } from "./proposal";
import { readStoredProposal } from "./old-draft-server";
import type { QuoteReview } from "./review";
import type { ResearchDetail } from "./research";
import { approvalStands, withTermStages } from "./lines-proposal";
import { readQuotePrice } from "./quote-price-server";
import { versionSnapshot } from "./quote-versions";
import { dropVersion, keepVersion, readVersions } from "./quote-versions-server";
import { approvalTimes, refused, type QuoteChoice, type Refused } from "./choices";
import { followUnits, type UnitSwap } from "./unit-words";

/* THE QUOTE, AS THE JOB READS IT, whichever engine prices it (lines-job.ts
   says why): the proposal Tiff's builder wrote, or a switched quote's
   options drawn from its kept lines, with those lines. Service role, by
   org; the callers gate. */

export type JobQuote = { draft: ProposalDraft; lines: QuoteLine[] | null };

export async function readJobQuote(orgId: string, cardId: string): Promise<JobQuote | null> {
  if ((await readEngine(orgId, cardId)) !== "lines") {
    const stored = await readStoredProposal(orgId, cardId);
    return stored ? { draft: stored.draft, lines: null } : null;
  }
  const [lines, row, day] = await Promise.all([
    readLines(orgId, cardId),
    supabaseAdmin.from("quote_drafts").select("draft").eq("org_id", orgId).eq("sm8_job_uuid", cardId).maybeSingle(),
    readOrgDay(orgId, cardId),
  ]);
  const raw = (row.data as { draft: unknown } | null)?.draft ?? null;
  const byHand = byHandOf(raw);
  const draft = linesDraft(lines, optionNames(raw, byHand), byHand, await unitSpecsOf(lines, orgId), day.hours?.hours ?? null);
  return draft ? { draft, lines } : null;
}

/** The accepted mark on a switched quote, read as it's kept. */
export async function readByHand(orgId: string, cardId: string): Promise<ByHand> {
  const { data } = await supabaseAdmin.from("quote_drafts").select("draft").eq("org_id", orgId).eq("sm8_job_uuid", cardId).maybeSingle();
  return byHandOf((data as { draft: unknown } | null)?.draft ?? null);
}

/** Marks option `i` of a switched quote accepted, or takes the mark off. */
export const markAccepted = (orgId: string, cardId: string, i: number, by: string) => changeByHand(orgId, cardId, by, (b) => toggleAccepted(b, i, by, new Date().toISOString()));
/** Names option `i`; blank takes the name off. */
export const nameOption = (orgId: string, cardId: string, i: number, name: unknown, by: string) => changeByHand(orgId, cardId, by, (b) => withName(b, i, name));
/** A unit kept beside a line's compare (10.2), by its book code. */
export const addCompared = (orgId: string, cardId: string, lineId: string, code: string, by: string) => changeByHand(orgId, cardId, by, (b) => withCompared(b, lineId, code));
/** The supplier the whole job buys from, or any. Picking one moves the
    lines already on the quote to its price for the same item, where it
    sells it, each kept in the history and undoable; a sell a person set
    stays as set. A line it doesn't sell stays where it is. */
export async function setSupplier(orgId: string, cardId: string, key: unknown, by: string, supplierName: string): Promise<{ ok: true; byHand: ByHand; moved: number } | { ok: false; reason: string }> {
  const r = await changeByHand(orgId, cardId, by, (b) => withSupplier(b, key));
  if (!r.ok || !r.byHand.supplier) return r.ok ? { ...r, moved: 0 } : r;
  const supplier = r.byHand.supplier;
  const [lines, products] = await Promise.all([readLines(orgId, cardId), bookProducts(orgId)]);
  let moved = 0;
  for (const l of lines) {
    if (!l.code || l.kind === "labour") continue;
    const p = bookPrice(products, l.code, l.unit, supplier);
    if (!p || p.supplierKey !== supplier || (p.code === l.code && l.supplierKey === supplier)) continue;
    const c = await changeLine(orgId, cardId, l.id, l.version, { code: p.code, supplierKey: p.supplierKey, costCents: p.costCents }, by, `Buy from ${supplierName} for this job`);
    if (c.ok) moved++;
  }
  return { ...r, moved };
}

/** A researched price used (12.2): the line sells at it, no markup, and
    carries the page it rests on. */
export async function putResearchedOn(orgId: string, cardId: string, by: string, r: ResearchDetail): Promise<{ ok: true } | { ok: false; reason: string }> {
  const line = (await readLines(orgId, cardId)).find((l) => l.id === r.lineId);
  if (!line) return { ok: false, reason: "That line has gone since." };
  const c = await changeLine(orgId, cardId, line.id, line.version, { sellCents: r.priceCents }, by, `From the web: ${r.source.title}`);
  if (!c.ok) return { ok: false, reason: c.reason };
  const m = await changeByHand(orgId, cardId, by, (b) => withResearched(b, line.id, r.source));
  return m.ok ? { ok: true } : m;
}

/** The proposal's words changed (7.1), one set of words an option: by a
    person, whose blocks are then theirs, or by Tiff (`person` false). */
export async function saveProposal(orgId: string, cardId: string, patch: unknown, by: string, person = true) {
  const [lines, terms] = await Promise.all([readLines(orgId, cardId), orgTemplates(orgId).then((t) => t.paymentTerms).catch(() => null)]);
  const options = Math.max(1, ...lines.map((l) => l.optionIndex + 1));
  const filled = withTermStages(patch, terms);
  return changeByHand(orgId, cardId, by, (b) => withProposal(b, filled, new Date().toISOString(), options, person));
}
/** A unit on the quote become another (changeLine): the words Tiff wrote
    about it say the new one (unit-words.ts). Only a unit its maker's pack
    knows both ways, so a supplier's own code for the same unit, or a line
    that isn't one, changes no words; a model or a size another unit of the
    option still has is left alone. */
export async function followUnitWords(orgId: string, cardId: string, by: string, was: QuoteLine, now: QuoteLine): Promise<void> {
  if (was.kind !== "unit" || now.kind !== "unit" || !was.code || !now.code || was.code === now.code) return;
  const lines = (await readLines(orgId, cardId)).filter((l) => l.optionIndex === now.optionIndex && l.kind === "unit");
  const specs = await unitSpecsOf([{ ...was, id: "was" }, { ...now, id: "now" }, ...lines], orgId);
  const before = specs.get("was");
  const after = specs.get("now");
  if (!before || !after) return;
  const others = lines.filter((l) => l.id !== now.id);
  const stillCode = others.some((l) => l.code === was.code);
  const stillKw = others.some((l) => specs.get(l.id)?.coolKw === before.coolKw);
  const swap: UnitSwap = {
    codes: stillCode ? [] : [[was.code, now.code]],
    kws: stillKw || before.coolKw == null || after.coolKw == null ? [] : [[before.coolKw, after.coolKw]],
  };
  await changeByHand(orgId, cardId, by, (b) => followUnits(b, now.optionIndex, swap, new Date().toISOString()) ?? { refuse: "nothing to follow" });
}
/** A person saying this version of the proposal is right to go. */
export const approveProposal = (orgId: string, cardId: string, by: string) => changeByHand(orgId, cardId, by, (b) => withApproval(b, by, new Date().toISOString()));
/** Mark ready to send taken back (the phone's Undo, 2 November 2026): its words stay as written, and no version is kept, as nothing was sent. */
export const unapproveProposal = (orgId: string, cardId: string, by: string) => changeByHand(orgId, cardId, by, withoutApproval);

/** A VARIATION STARTED on an accepted quote (Isaac, 2026-10-10): the
    accepted option copied to a new one, every line kept in its history as
    a copy, named Variation N, with what's changing. Refused on a quote
    nobody has accepted: that's a new version, not a variation. */
export async function startVariation(orgId: string, cardId: string, what: string, by: string): Promise<{ ok: true; option: number; n: number } | { ok: false; reason: string }> {
  const [b, lines] = await Promise.all([readByHand(orgId, cardId), readLines(orgId, cardId)]);
  const of = b.accepted[0];
  if (of == null) return { ok: false, reason: "Nothing's accepted yet: change the quote itself." };
  const option = Math.max(lines.reduce((m, l) => Math.max(m, l.optionIndex), 0), b.names.length - 1, ...b.variations.map((v) => v.option)) + 1;
  if (option > 19) return { ok: false, reason: "A quote holds 20 options and variations at most." };
  const copied = await copyOption(orgId, cardId, of, option, by);
  if (!copied.ok) return { ok: false, reason: copied.reason };
  const saved = await changeByHand(orgId, cardId, by, (x) => withVariation(x, option, what, by, new Date().toISOString()));
  if (!saved.ok) return saved;
  return { ok: true, option, n: saved.byHand.variations.find((v) => v.option === option)?.n ?? 1 };
}

/** VERSION 2, BEFORE IT'S ACCEPTED (quote-versions.ts): the approved quote
    kept as it stands, numbered, and the approval taken off, so the quote
    carries on as the next version and goes back through Approve. Refused on
    an accepted quote (that's a variation) and on one not approved (change
    it as it is). */
export async function startVersion(orgId: string, cardId: string, what: string, by: string): Promise<{ ok: true; n: number } | { ok: false; reason: string }> {
  const [b, lines, price, kept] = await Promise.all([readByHand(orgId, cardId), readLines(orgId, cardId), readQuotePrice(orgId, cardId), readVersions(orgId, cardId)]);
  if (b.accepted.length > 0) return { ok: false, reason: "It's accepted: a change is a variation." };
  if (!b.proposal || !approvalStands(b.proposal, approvalTimes(lines, b.choices))) return { ok: false, reason: "It isn't approved: change it as it is." };
  if (!price.ok) return { ok: false, reason: "Set Quoting to price it first." };
  const n = (kept[0]?.n ?? 0) + 1;
  const options = versionSnapshot(lines, price.options, new Set(b.variations.map((v) => v.option)));
  const saved = await keepVersion(orgId, cardId, { n, what: what.trim().slice(0, 500), options, approvedAt: b.proposal.approvedAt, approvedBy: b.proposal.approvedBy }, by);
  if (!saved.ok) return saved;
  const off = await changeByHand(orgId, cardId, by, withoutApproval);
  if (!off.ok) {
    await dropVersion(orgId, saved.id);
    return off;
  }
  return { ok: true, n };
}

/** The approved quote sent to ServiceM8 as a quote (7.3), or tried in a trial run. */
export const markSent = (orgId: string, cardId: string, by: string, trial: boolean) => changeByHand(orgId, cardId, by, (b) => withSent(b, by, new Date().toISOString(), trial));

/** The accepted quote sent to ServiceM8 as a work order, with what it carried. */
export const markWorkOrderSent = (orgId: string, cardId: string, by: string, content: string) =>
  changeByHand(orgId, cardId, by, (b) => withWorkOrderSent(b, by, new Date().toISOString(), content));

/** A variation approved to go, or accepted by the client; again takes it off. */
export const markVariation = (orgId: string, cardId: string, option: number, mark: "approvedAt" | "acceptedAt", by: string) =>
  changeByHand(orgId, cardId, by, (b) => withVariationMark(b, option, mark, new Date().toISOString()));

/** What a send of a variation to ServiceM8 did, kept on the variation. */
export const markVariationSent = (orgId: string, cardId: string, option: number, sent: VariationSent, by: string) =>
  changeByHand(orgId, cardId, by, (b) => withVariationSent(b, option, sent));

/** Why a variation can't be taken back, said as Tiff says it. */
export const VARIATION_KEPT = {
  gone: "That variation isn't on the quote any more.",
  touched: "That variation has been changed, approved or sent since, so it stays. Take it off on the quote page if it isn't wanted.",
} as const;

/** Where a variation stands for a take-back: gone from the quote, changed
    since it was started, or still the empty copy (with its lines). */
export async function variationDraft(
  orgId: string,
  cardId: string,
  option: number
): Promise<{ state: "gone" | "touched" } | { state: "empty"; v: Variation; varied: QuoteLine[] }> {
  const [b, lines] = await Promise.all([readByHand(orgId, cardId), readLines(orgId, cardId)]);
  const v = b.variations.find((x) => x.option === option);
  if (!v) return { state: "gone" };
  const varied = lines.filter((l) => l.optionIndex === option);
  if (!variationUntouched(v, lines.filter((l) => l.optionIndex === v.of), varied)) return { state: "touched" };
  return { state: "empty", v, varied };
}

/** AN EMPTY VARIATION TAKEN BACK (Tiff's Undo, v2 step 6, slice D): only
    while it is still the copy it was started as (variationUntouched). Its
    lines come off one at a time, each kept in the quote's history as a
    removal, then its record and its name. A line changed meanwhile stops
    it, with what came off so far kept in the history. */
export async function dropVariation(orgId: string, cardId: string, option: number, by: string): Promise<{ ok: true } | { ok: false; reason: string }> {
  const r = await variationDraft(orgId, cardId, option);
  if (r.state !== "empty") return { ok: false, reason: VARIATION_KEPT[r.state] };
  const { v, varied } = r;
  for (const l of varied) {
    const r = await removeLine(orgId, cardId, l.id, l.version, by, `Variation ${v.n} taken back`);
    if (!r.ok) return { ok: false, reason: r.reason };
  }
  const saved = await changeByHand(orgId, cardId, by, (x) => withoutVariation(x, option));
  return saved.ok ? { ok: true } : saved;
}

/** No design pressed on the quote's Design step, or taken back. */
export const setNoDesign = (orgId: string, cardId: string, on: boolean, by: string) =>
  changeByHand(orgId, cardId, by, (b) => withNoDesign(b, on, by, new Date().toISOString()));

/** Sets option `i`'s loading, or takes it off. */
/** The design's marks on the quote: a system left off it, a unit to go (design-units.ts). */
/** The last option taken off the quote's own record (lines-job.ts withoutLastOption). */
export const forgetLastOption = (orgId: string, cardId: string, option: number, by: string) => changeByHand(orgId, cardId, by, (b) => withoutLastOption(b, option));

export const markDesign = (orgId: string, cardId: string, mark: { leftOff?: string; drop?: string }, by: string) => changeByHand(orgId, cardId, by, (b) => withDesignMark(b, mark));

/** Units the Studio was to take out, kept after all (its Undo). */
export const keepDesignUnits = (orgId: string, cardId: string, ids: readonly string[], by: string) => changeByHand(orgId, cardId, by, (b) => withoutDesignDrops(b, ids));

export const setLoading = (orgId: string, cardId: string, i: number, loading: unknown, by: string) => changeByHand(orgId, cardId, by, (b) => withLoading(b, i, loading));

/** A line kept past its fit check as it now is, or the keep taken back. */
export const keepFit = (orgId: string, cardId: string, line: QuoteLine, keep: boolean, by: string) => changeByHand(orgId, cardId, by, (b) => withKeptFit(b, line, keep));

/** Tiff's check, changed as `change` says (review-server.ts). */
export const changeReview = (orgId: string, cardId: string, by: string, change: (r: QuoteReview | null) => QuoteReview | null) =>
  changeByHand(orgId, cardId, by, (b) => withReview(b, change(b.review ?? null)));

/** The quote's choices changed (choices.ts), against them as they're read
    now: `change` refuses a press made on an old copy, and the draft is
    written only if nothing saved it meanwhile. */
export const changeChoices = (orgId: string, cardId: string, by: string, change: (choices: QuoteChoice[]) => QuoteChoice[] | Refused) =>
  changeByHand(orgId, cardId, by, (b) => {
    const next = change(b.choices ?? []);
    return refused(next) ? next : withChoices(b, next);
  });

/** A change to a switched quote's by-hand record, written against the
    draft as it was read, so a proposal saved meanwhile is never
    overwritten; refused then, to be pressed again. A change may refuse
    itself, seeing the record as it is now (a choice's). */
async function changeByHand(
  orgId: string,
  cardId: string,
  by: string,
  change: (b: ByHand) => ByHand | Refused
): Promise<{ ok: true; byHand: ByHand } | { ok: false; reason: string; stale?: true }> {
  const { data } = await supabaseAdmin
    .from("quote_drafts")
    .select("draft, updated_at, engine")
    .eq("org_id", orgId)
    .eq("sm8_job_uuid", cardId)
    .maybeSingle();
  const row = data as { draft: unknown; updated_at: string; engine: string } | null;
  if (!row || row.engine !== "lines") return { ok: false, reason: "This quote isn't built on its lines." };
  const byHand = change(byHandOf(row.draft));
  if (refused(byHand)) return { ok: false, reason: byHand.refuse, ...(byHand.stale ? { stale: true as const } : {}) };
  const draft = { ...(row.draft && typeof row.draft === "object" ? (row.draft as Record<string, unknown>) : {}), byHand };
  const { data: saved, error } = await supabaseAdmin
    .from("quote_drafts")
    .update({ draft, updated_by: by, updated_at: new Date().toISOString() })
    .eq("org_id", orgId)
    .eq("sm8_job_uuid", cardId)
    .eq("updated_at", row.updated_at)
    .select("sm8_job_uuid");
  if (error || !saved || saved.length === 0) return { ok: false, reason: "The quote changed as you pressed it. Try again." };
  return { ok: true, byHand };
}
