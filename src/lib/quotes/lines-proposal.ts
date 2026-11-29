import { PAYMENT_PRESETS, PAYMENT_PRESET_KEYS, type PaymentPreset, type PaymentStage } from "./payment";
import { inlinePlain, plainOf } from "./proposal-marks";

/* THE PROPOSAL FOR A QUOTE BUILT ON ITS LINES (slice 7.1, mock-up screen 7,
   Isaac 2026-10-07: "the price should not be first… each option… clear
   scope… written summary… what's included on each one").

   The words are kept here; everything with a number comes from the lines
   when the proposal is drawn, so a price on the proposal is always the
   quote's: the equipment from the unit lines, each option's price, the
   payment stages' amounts.

   Laid out option by option, price last: each option's summary, the work
   by area, what's included, its equipment, then its price; then the choice
   (one option, or any the client ticks), what isn't included, payment by
   stage, the business's notes and terms, and the sign-off.

   Written by Tiff (write_proposal) or by a person, block by block. Approve
   is a person saying this version is right to go: any change to a line or
   to the words after that takes it back. Pure. */

export type ProposalArea = { name: string; items: string[] };
export type OptionWords = { summary: string; areas: ProposalArea[]; included: string[] };

export type LinesProposal = {
  title: string;
  intro: string;
  options: OptionWords[];
  notIncluded: string[];
  /** the client picks one option, or ticks any they want */
  choice: "one" | "any";
  payment: { preset: PaymentPreset; stages: PaymentStage[] };
  /** the business's quote notes put on it, by key (Admin, Templates) */
  notes: string[];
  /** THE PRICE, BROKEN DOWN (Isaac, 30 November 2026, on 3569: "Client
      wants a breakdown of quote"): each option's price as rows on the
      paper and in ServiceM8 (breakdown.ts), off until someone turns it on */
  breakdown: boolean;
  /** the words typed over a breakdown's rows, by "<option>:<row key>" */
  breakdownWords: Record<string, { name: string; detail: string }>;
  updatedAt: string;
  approvedAt: string | null;
  approvedBy: string | null;
  /** THE BLOCKS A PERSON TYPED (the Price overhaul, decision 5, 18 November
      2026: "1", Tiff keeps them): "title", "intro", "notIncluded",
      "summary-N", "work-N", "included-N", and "payment" once a person
      picks the kind of job. Tiff writes over one only when the change
      asked for is in it, and says so. */
  typed: string[];
};

const BLOCK = /^(?:title|intro|notIncluded|payment|(?:summary|work|included)-\d{1,2})$/;
const MAX_TEXT = 2000;
const MAX_ITEM = 300;
const MAX_ITEMS = 30;
const MAX_AREAS = 10;

const text = (v: unknown, max = MAX_TEXT) => (typeof v === "string" ? v.replace(/\r/g, "").trim().slice(0, max) : "");
const items = (v: unknown) =>
  (Array.isArray(v) ? v : [])
    .map((x) => text(x, MAX_ITEM).replace(/\s+/g, " "))
    .filter(Boolean)
    .slice(0, MAX_ITEMS);
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/** "0:g:Units", "1:labour", "0:c:vents-94dd" */
const ROW_WORDS = /^\d{1,2}:(?:labour|g:.{1,60}|c:[a-z0-9_-]{1,40})$/;
function breakdownWordsOf(raw: unknown): LinesProposal["breakdownWords"] {
  const out: LinesProposal["breakdownWords"] = {};
  for (const [k, v] of Object.entries(obj(raw)).slice(0, 120)) {
    if (!ROW_WORDS.test(k)) continue;
    const name = text(obj(v).name, 120).replace(/\s+/g, " ");
    const detail = text(obj(v).detail, MAX_ITEM).replace(/\s+/g, " ");
    if (name || detail || typeof obj(v).detail === "string") out[k] = { name, detail };
  }
  return out;
}

/** An option's typed words over its breakdown, by row key (breakdown.ts). */
export const breakdownWordsFor = (p: Pick<LinesProposal, "breakdownWords"> | null | undefined, option: number) =>
  Object.fromEntries(
    Object.entries(p?.breakdownWords ?? {})
      .filter(([k]) => k.startsWith(`${option}:`))
      .map(([k, v]) => [k.slice(String(option).length + 1), v])
  );

function stagesOf(raw: unknown, preset: PaymentPreset): PaymentStage[] {
  const list = (Array.isArray(raw) ? raw : [])
    .map((s) => {
      const o = obj(s);
      const when = text(o.when, 200);
      const p = typeof o.percent === "number" && Number.isFinite(o.percent) && o.percent >= 0 && o.percent <= 100 ? Math.round(o.percent) : null;
      return when ? { when, percent: p } : null;
    })
    .filter((s): s is PaymentStage => s != null)
    .slice(0, 8);
  return list.length ? list : PAYMENT_PRESETS[preset].stages.map((s) => ({ ...s }));
}

export function proposalOf(raw: unknown): LinesProposal {
  const r = obj(raw);
  const pay = obj(r.payment);
  const preset = (PAYMENT_PRESET_KEYS as readonly unknown[]).includes(pay.preset) ? (pay.preset as PaymentPreset) : "domestic_small";
  return {
    title: text(r.title, 160),
    intro: text(r.intro),
    options: (Array.isArray(r.options) ? r.options : []).slice(0, 20).map((o) => {
      const x = obj(o);
      return {
        summary: text(x.summary),
        areas: (Array.isArray(x.areas) ? x.areas : [])
          .map((a) => ({ name: text(obj(a).name, 80), items: items(obj(a).items) }))
          .filter((a) => a.name || a.items.length)
          .slice(0, MAX_AREAS),
        included: items(x.included),
      };
    }),
    notIncluded: items(r.notIncluded),
    choice: r.choice === "any" ? "any" : "one",
    payment: { preset, stages: stagesOf(pay.stages, preset) },
    notes: (Array.isArray(r.notes) ? r.notes : []).filter((k): k is string => typeof k === "string" && /^[a-z0-9_-]{1,40}$/.test(k)).slice(0, 20),
    breakdown: r.breakdown === true,
    breakdownWords: breakdownWordsOf(r.breakdownWords),
    updatedAt: typeof r.updatedAt === "string" ? r.updatedAt : "",
    approvedAt: typeof r.approvedAt === "string" ? r.approvedAt : null,
    approvedBy: typeof r.approvedBy === "string" ? r.approvedBy : null,
    typed: [...new Set((Array.isArray(r.typed) ? r.typed : []).filter((k): k is string => typeof k === "string" && BLOCK.test(k)))].slice(0, 80),
  };
}

/** The words with their formatting taken off (proposal-marks.ts), for
    whatever wants plain words: ServiceM8, the job's Scope, the phone. */
export function plainWords<T extends Pick<LinesProposal, "title" | "intro" | "options" | "notIncluded">>(p: T): T {
  return {
    ...p,
    title: inlinePlain(p.title),
    intro: plainOf(p.intro),
    options: p.options.map((o) => ({
      ...o,
      summary: plainOf(o.summary),
      areas: o.areas.map((a) => ({ name: inlinePlain(a.name), items: a.items.map(inlinePlain) })),
      included: o.included.map(inlinePlain),
    })),
    notIncluded: p.notIncluded.map(inlinePlain),
  };
}

/* ── whose words: the blocks a person typed ── */

/** The blocks whose words differ between two proposals. */
export function blocksChanged(was: LinesProposal, now: LinesProposal): string[] {
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  const out: string[] = [];
  if (was.title !== now.title) out.push("title");
  if (was.intro !== now.intro) out.push("intro");
  for (let i = 0; i < Math.max(was.options.length, now.options.length); i++) {
    const a = was.options[i];
    const b = now.options[i];
    if ((a?.summary ?? "") !== (b?.summary ?? "")) out.push(`summary-${i}`);
    if (!same(a?.areas ?? [], b?.areas ?? [])) out.push(`work-${i}`);
    if (!same(a?.included ?? [], b?.included ?? [])) out.push(`included-${i}`);
  }
  if (!same(was.notIncluded, now.notIncluded)) out.push("notIncluded");
  if (!same(was.payment, now.payment)) out.push("payment");
  return out;
}

/** A block in words: "the introduction", "option 2's work". */
export function blockWords(key: string): string {
  if (key === "title") return "the title";
  if (key === "intro") return "the introduction";
  if (key === "notIncluded") return "what isn't included";
  if (key === "payment") return "the payment terms";
  const m = /^(summary|work|included)-(\d+)$/.exec(key);
  if (!m) return key;
  const n = Number(m[2]) + 1;
  return m[1] === "summary" ? `option ${n}'s summary` : m[1] === "work" ? `option ${n}'s work` : `what option ${n} includes`;
}

/* ── the words as a person types them ── */

/** One item a line: "- " or "• " in front is fine. */
export const listOf = (typed: string) => items(typed.split("\n").map((l) => l.replace(/^\s*(?:[-•*]|\d+[.)])\s*/, "")));
export const listText = (list: readonly string[]) => list.map((i) => `- ${i}`).join("\n");

/** The work by area as typed: an area's name on a line of its own ending
    in ":", its items under it. Items before any name are one nameless area. */
export function areasOf(typed: string): ProposalArea[] {
  const out: ProposalArea[] = [];
  for (const raw of typed.split("\n")) {
    const line = raw.trim();
    if (!line) continue;
    const head = /^(.{1,80}):$/.exec(line);
    if (head && !/^[-•*]/.test(line)) {
      out.push({ name: head[1]!.trim(), items: [] });
      continue;
    }
    if (out.length === 0) out.push({ name: "", items: [] });
    const item = line.replace(/^\s*(?:[-•*]|\d+[.)])\s*/, "").slice(0, MAX_ITEM);
    if (item) out[out.length - 1]!.items.push(item);
  }
  return out.filter((a) => a.name || a.items.length).slice(0, MAX_AREAS);
}
export const areasText = (areas: readonly ProposalArea[]) => areas.map((a) => [a.name ? `${a.name}:` : "", ...a.items.map((i) => `- ${i}`)].filter(Boolean).join("\n")).join("\n\n");

/* ── approval ── */

/** Whether an approval still stands: given after the words last changed
    and after every line's last change. */
export function approvalStands(p: Pick<LinesProposal, "approvedAt" | "updatedAt">, lineTimes: readonly string[]): boolean {
  if (!p.approvedAt) return false;
  const last = [p.updatedAt, ...lineTimes].filter(Boolean).sort().at(-1) ?? "";
  return p.approvedAt >= last;
}

/** A patch that picks the kind of job with no stages of its own takes the
    business's stages for it (Admin, Templates), so the phone, the panel's
    switch and Tiff send the kind alone (Isaac, 29 November 2026: "Yes,
    build it" to https://claude.ai/artifact/XzPYLgWcva3u3qgKyymqUp). */
export function withTermStages(patch: unknown, terms: Partial<Record<PaymentPreset, { stages: readonly PaymentStage[] }>> | null): unknown {
  const p = obj(patch);
  const pay = obj(p.payment);
  if (!("payment" in p) || !(PAYMENT_PRESET_KEYS as readonly unknown[]).includes(pay.preset)) return patch;
  if (Array.isArray(pay.stages) && pay.stages.length > 0) return patch;
  const preset = pay.preset as PaymentPreset;
  const stages = (terms?.[preset]?.stages?.length ? terms[preset]!.stages : PAYMENT_PRESETS[preset].stages).map((s) => ({ ...s }));
  return { ...p, payment: { preset, stages } };
}

/** Each payment stage's amount, of a price inc GST, cents; null for a claim
    with no fixed share. */
export const stageAmounts = (stages: readonly PaymentStage[], incGstCents: number) =>
  stages.map((s) => (s.percent == null ? null : Math.round((incGstCents * s.percent) / 100)));
