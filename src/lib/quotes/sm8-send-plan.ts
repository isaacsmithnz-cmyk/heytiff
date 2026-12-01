import type { BuildUp } from "./buildup";
import { optionHeading, type ProposalDraft } from "./proposal";
import { areasText, listText, plainWords, type LinesProposal } from "./lines-proposal";
import { namedByRole } from "./unit-name";
import { billsForIt } from "./sm8-quote-brief";
import type { ChoiceNames, ChoicesPrice } from "./choices";
import { LABOUR_ROW, type Breakdown } from "./breakdown";

/* THE ACCEPTED QUOTE, AS SERVICEM8 WILL HOLD IT (Isaac, 2026-10-05: "if a
   quote is accepted, then it can turn that into the work order for service
   mate… copy the scope and line items to service mate so that we can see the
   basic version of the accepted quote in service mate correctly and then
   also our invoicing through service mate will be correct").

   What one press sends, worked out before anything is sent so the card can
   show it: the job made a Work Order, the accepted options' scope as its
   invoice description, and its lines — one per accepted option at its total
   when the customer sees totals only, or every line of its build (labour by
   the person-day) when they see line items. The job's own lines already in ServiceM8 come off (a soft
   delete; ServiceM8 keeps them inactive), except an accepted variation's,
   which were added beside the quote's and stay (sm8-variation-plan.ts). Prices are ServiceM8's way: a unit
   price and unit cost ex GST, on the tax rate the business's own lines use.

   A quote with anything left to price isn't sent: what ServiceM8 invoices
   must be the whole quote. Pure. */

/** A line as ServiceM8 takes it: unit price and unit cost, ex GST; the
    price-book item it's on, where it has one. */
export type SendLine = { name: string; quantity: number; unitPriceCents: number; unitCostCents: number | null; materialUuid?: string };

/* AN OPTION'S "AS PER QUOTE" LINE IS ON THE BUSINESS'S OWN AS PER QUOTE
   ITEM (bug 82, Luke, 24 November 2026, on 3595: "When you send two
   pricing options it doesn't assign item code in Service m8"). A line sent
   with no price-book item is matched by its name: "As Per Quote" found the
   business's own item and its code, but "Option 1: …, as per quote" found
   nothing, so ServiceM8 made a new item of each, with no code. Every such
   line now names the item. */

/** The business's As Per Quote item in its ServiceM8 price book: of the
    live items named so, the one its job lines use most. Null with none. */
export function asPerQuoteItem(
  items: readonly { uuid: string; name: string | null; active: number | boolean | null }[],
  used: readonly (string | null)[]
): string | null {
  const named = items.filter((m) => m.active !== 0 && m.active !== false && (m.name ?? "").trim().toLowerCase() === "as per quote");
  if (!named.length) return null;
  const n = new Map<string, number>();
  for (const u of used) if (u) n.set(u.toLowerCase(), (n.get(u.toLowerCase()) ?? 0) + 1);
  return [...named].sort((a, b) => (n.get(b.uuid.toLowerCase()) ?? 0) - (n.get(a.uuid.toLowerCase()) ?? 0))[0]!.uuid;
}

const onItem = (uuid: string | null | undefined) => (uuid ? { materialUuid: uuid } : {});

export type SendOption = { index: number; build: BuildUp; left: number };

export type SendPlan =
  | {
      ok: true;
      /** a Quote made a Work Order (accepted); a Work Order sent back to a
          Quote (a revised quote sent as a quote) */
      status: { from: string; to: "Work Order" | "Quote" } | null;
      workDone: string;
      /** the job's description, a summary (quoteSummary): sent as a quote
          (slice 7.3) with the full proposal in workDone, the job left a
          Quote; sent accepted, beside the accepted options' scope, so the
          job says what it now is (Isaac, 30 November 2026, on 3054: "it
          didnt carry across new scope") */
      jobDescription?: string;
      /** sent as a quote, not accepted (sendAsQuotePlan) */
      asQuote?: true;
      lines: SendLine[];
      /** the job's live lines in ServiceM8 that come off, with their names */
      remove: { uuid: string; name: string }[];
      taxRateUuid: string;
      /** what the lines come to, ex GST: the accepted options' totals */
      exGstCents: number;
    }
  | { ok: false; why: string };

/** Said when the job is invoiced: the accepted quote isn't replaced under
    an invoice, and a change goes on as a variation's own lines. */
export const INVOICED = "The job is invoiced in ServiceM8, so the accepted quote isn't sent again. A change now is a variation: its lines are added to this job.";

/** Said when no option is marked accepted: the card shows nothing then. */
export const NONE_ACCEPTED = "No option is marked accepted.";

/* A CLAIM ALREADY BILLED STAYS (Isaac, 11 November 2026, on 2845: the
   accepted quote sent again over a Work Order would have taken "Partial
   invoice #2845A" off, so the job read as nothing claimed and the next
   invoice billed the $14,700 again). A line that bills for the job, a
   partial invoice, deposit, progress claim or payment (billsForIt, the
   brief's own test), is ServiceM8's record of what's been invoiced, not the
   quote's scope: a send never takes it off. */
const kept = (existing: readonly { uuid: string; name: string }[]) =>
  existing.filter((e) => !billsForIt(e.name)).map((e) => ({ uuid: e.uuid, name: e.name }));

/** ServiceM8's statuses a send may take a job from. */
const SENDABLE = ["Quote", "Work Order"];

/** The approved proposal's words, as far as ServiceM8 is sent them. */
export type ProposalWords = Pick<LinesProposal, "title" | "intro" | "options" | "notIncluded" | "payment"> & Partial<Pick<LinesProposal, "breakdown">>;

/* THE CUSTOMER'S CHOICES, IN PLAIN WORDS (Isaac, 29 November 2026: "maybe
   just have a way to write the options out in plain text. provide lowest
   price for as per quote"). ServiceM8 holds plain text and one line a
   price, so a quote with choices goes as its lowest way of picking, named
   ("As Per Quote, from: 14 kW and bar grilles"), and the quote's description
   writes each choice out under its option's scope, each alternative said
   against the one included, as the Proposal does: the vents built in read
   "included", not "add $4,865" against the cheapest (Isaac, 29 November
   2026, on 3569). Once it's accepted, the rows are what the customer
   picked, and the description says which. */

/** The customer's choices, as a send reads them: each one's words, and
    what each does to its option's price (choices.ts priceChoices); by
    option, its price as built, ex GST (sendAsQuotePlan fills it). */
export type SendChoices = { list: readonly ChoiceNames[]; price?: ChoicesPrice | null; built?: Readonly<Record<number, number>> };

/** Money as ServiceM8's text says it: cents, and the thousands. */
const money = (cents: number) => {
  const c = Math.round(Math.abs(cents));
  return `$${Math.floor(c / 100)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ",")}.${String(c % 100).padStart(2, "0")}`;
};

const choicesOn = (choices: SendChoices | null | undefined, i: number) => (choices?.list ?? []).filter((c) => c.option === i && c.alts.length > 0);

/** A choice's name as it's said mid-sentence: "Unit size" is "unit size",
    an "AC brand" stays as it's written. */
const midSentence = (name: string) => (/^[A-Z][A-Z]/.test(name) ? name : name.charAt(0).toLowerCase() + name.slice(1));

/** A way of picking, in its alternatives' names: "14 kW and bar grilles";
    with three, "14 kW; bar grilles and a Wi-Fi controller". An alternative's
    own name has commas ("Linear bar grilles, every room"), so they never
    join them. */
const pickWords = (list: readonly ChoiceNames[], picks: Readonly<Record<string, number>>) => {
  const names = list.map((c) => c.alts[picks[c.key] ?? c.inPrice]?.name ?? "").filter(Boolean);
  return names.length <= 1 ? (names[0] ?? "") : `${names.slice(0, -1).join("; ")} and ${names[names.length - 1]}`;
};

/** Option `i`'s choices written out, ex GST, each alternative against the
    one included, then what it is as built and from what to what; "" with none. */
export function choicesText(choices: SendChoices | null | undefined, i: number): string {
  const list = choicesOn(choices, i);
  if (list.length === 0) return "";
  const range = choices?.price?.ranges[i];
  const rows = list.flatMap((c) => {
    const d = choices?.price?.diffs[c.key];
    const base = c.inPrice;
    const said = (j: number) => {
      if (j === base) return ": included";
      if (!d || d[j] == null || d[base] == null) return "";
      const by = d[j]! - d[base]!;
      return by > 0 ? `: add ${money(by)}` : by < 0 ? `: take off ${money(by)}` : ": the same price";
    };
    return [`${c.name}, pick one:`, ...c.alts.map((a, j) => `- ${a.name}${said(j)}`)];
  });
  const built = choices?.built?.[i];
  const span = [
    built != null ? `With what's included: ${money(built)}.` : "",
    range && range.highCents !== range.lowCents ? `From ${money(range.lowCents)} (${pickWords(list, range.low)}) to ${money(range.highCents)} (${pickWords(list, range.high)}).` : "",
  ]
    .filter(Boolean)
    .join(" ");
  return [["Your choices, ex GST", ...rows].join("\n"), span].filter(Boolean).join("\n\n");
}

/** The choices an option's summary names: "Choices: unit size, vents."; "" with none. */
export const choicesNamed = (choices: SendChoices | null | undefined, i: number): string => {
  const list = choicesOn(choices, i);
  return list.length ? `Choices: ${list.map((c) => midSentence(c.name)).join(", ")}.` : "";
};

/** What the customer picked, once it's accepted: the rows are the build as
    they ticked it, and this says which; "" with none. */
export function asChosenText(choices: SendChoices | null | undefined, i: number): string {
  const list = choicesOn(choices, i);
  if (list.length === 0) return "";
  return ["As chosen:", ...list.map((c) => `- ${c.name}: ${c.alts[c.inPrice]?.name ?? ""}`)].join("\n");
}

/** An option's line sent as a quote, with choices: at its lowest way of
    picking, said in its words; null with none, or none priced. */
function fromLine(choices: SendChoices | null | undefined, i: number): { words: string; exGstCents: number; buyCents: number } | null {
  const list = choicesOn(choices, i);
  const range = choices?.price?.ranges[i];
  if (list.length === 0 || !range) return null;
  return { words: pickWords(list, range.low), exGstCents: range.lowCents, buyCents: range.lowBuyCents };
}

/* THE PRICE, BROKEN DOWN (Isaac, 30 November 2026, on 3569: "Client wants a
   breakdown of quote", then "1" to
   https://claude.ai/artifact/FigfyefNeEEcHLGPrm1zso): where the Proposal's
   switch is on, an option goes to ServiceM8 as its rows (breakdown.ts), a
   line each on the business's As Per Quote item, so ServiceM8 makes no item
   of a row's name. Sent as a quote, each choice is a line at the
   alternative its lowest way of picking takes, as the one line was; once
   accepted, at the one the customer ticked. The description writes the
   rows out, and each alternative at its whole price. */

/** By option, its breakdown, where the Proposal's switch is on. */
export type SendBreakdowns = Readonly<Record<number, Breakdown>>;

/** Option `i`'s breakdown written out, ex GST; "" with none. */
export function breakdownText(b: Breakdown | null | undefined, range?: { lowCents: number; highCents: number } | null): string {
  if (!b) return "";
  const rows = b.rows.map((r) => `- ${r.name}${r.detail ? ` (${r.detail})` : ""}: ${money(r.cents)}`);
  const choices = b.choices.flatMap((c) => [
    "",
    `${c.name}, pick one:`,
    ...c.alts.map((a, j) => `- ${a.name}${a.cents != null ? `: ${money(a.cents)}` : ""}${j === c.inPrice ? " (included)" : ""}`),
  ]);
  const total = `${b.choices.length ? "Total as ticked" : "Total"}: ${money(b.totalCents)}.`;
  const span = range && b.choices.length && range.highCents !== range.lowCents ? ` From ${money(range.lowCents)} to ${money(range.highCents)}.` : "";
  return [["Price breakdown, ex GST", ...rows, ...choices].join("\n"), total + span].join("\n\n");
}

/** An option's breakdown as ServiceM8's lines: its rows, then each choice at
    the alternative `picks` takes (the one in the price where none), adding
    up to `totalCents`, its buy `buyCents` among them (the parts' own on
    their rows, the rest on Installation's); a row's name led by the
    option's where there are several. */
export function breakdownLines(
  b: Breakdown,
  opts: { picks?: Readonly<Record<string, number>>; totalCents: number; buyCents: number; lead?: string; asPerQuote?: string | null }
): SendLine[] {
  const named = (name: string) => (opts.lead ? `${opts.lead}: ${name}` : name);
  const rows: SendLine[] = b.rows.map((r) => ({ name: named(r.name), quantity: 1, unitPriceCents: r.cents, unitCostCents: r.buyCents, ...onItem(opts.asPerQuote) }));
  for (const c of b.choices) {
    const j = opts.picks?.[c.key] ?? c.inPrice;
    const a = c.alts[j] ?? c.alts[c.inPrice]!;
    rows.push({ name: named(`${c.name}: ${a.name}`), quantity: 1, unitPriceCents: a.cents ?? 0, unitCostCents: null, ...onItem(opts.asPerQuote) });
  }
  if (rows.length === 0) return rows;
  /* whatever the rounding left, and the buy that isn't a part's, on Installation */
  const home = b.rows.findIndex((r) => r.key === LABOUR_ROW);
  const at = home >= 0 ? home : rows.length - 1;
  const sum = rows.reduce((n, l) => n + l.unitPriceCents, 0);
  const bought = rows.reduce((n, l) => n + (l.unitCostCents ?? 0), 0);
  const r = rows[at]!;
  rows[at] = { ...r, unitPriceCents: r.unitPriceCents + (opts.totalCents - sum), unitCostCents: Math.max(0, (r.unitCostCents ?? 0) + (opts.buyCents - bought)) };
  return rows;
}

/** An option's scope as ServiceM8 holds it: the approved proposal's words
    for it where there is one (its summary, the work by area, what's
    included), else the draft's lines. 3446, 2026-10-21: the approved
    proposal never reached ServiceM8, only the option's name. */
const scopeOf = (draft: ProposalDraft, i: number, proposal?: ProposalWords | null) => {
  const words = proposal?.options[i];
  if (!words) {
    const o = draft.options[i]!;
    return [optionHeading(draft, i), ...o.lines.map((l) => `- ${l}`)].join("\n");
  }
  return [optionHeading(draft, i), words.summary, areasText(words.areas), words.included.length ? `Included:\n${listText(words.included)}` : ""]
    .filter(Boolean)
    .join("\n\n");
};

/** A quote's description as ServiceM8 holds it, sent as a quote: the
    proposal's title and introduction, each option's scope, what isn't
    included and the payment stages; the options' scopes alone with no
    proposal. */
export function quoteDescription(
  draft: ProposalDraft,
  indices: readonly number[],
  formatted?: ProposalWords | null,
  choices?: SendChoices | null,
  breakdowns?: SendBreakdowns | null
): string {
  /* ServiceM8 holds plain words: the proposal's formatting stays on the paper */
  const proposal = formatted ? plainWords(formatted) : formatted;
  /* each option's scope, then its price broken down or its choices written out */
  const scopes = indices.map((i) =>
    [scopeOf(draft, i, proposal), breakdowns?.[i] ? breakdownText(breakdowns[i], choices?.price?.ranges[i]) : choicesText(choices, i)].filter(Boolean).join("\n\n")
  );
  if (!proposal) return scopes.join("\n\n");
  const pay = proposal.payment.stages.map((s) => `- ${s.when}${s.percent != null ? `: ${s.percent}%` : ""}`);
  return [
    proposal.title,
    proposal.intro,
    ...scopes,
    proposal.notIncluded.length ? `Not included:\n${listText(proposal.notIncluded)}` : "",
    pay.length ? `Payment:\n${pay.join("\n")}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}

/** A quote's summary as the job's description holds it, sent as a quote:
    the proposal's title and each option's summary (its heading too where
    there are several); the options' headings alone with no proposal. The
    whole proposal goes in the quote's own description (Isaac, 11 November
    2026: "Job description is a summary. Quote description is the full
    proposal"). The introduction is left out: it's a letter to the
    customer ("Hi Josh, …"), not what the job is. */
export function quoteSummary(draft: ProposalDraft, indices: readonly number[], formatted?: ProposalWords | null, choices?: SendChoices | null): string {
  const proposal = formatted ? plainWords(formatted) : formatted;
  const several = indices.length > 1;
  if (!proposal) return indices.map((i) => [optionHeading(draft, i), choicesNamed(choices, i)].filter(Boolean).join("\n")).join("\n");
  const options = indices.map((i) => {
    /* "… 5 zones. Choices: unit size, vents." */
    const summary = [proposal.options[i]?.summary ?? "", choicesNamed(choices, i)].filter(Boolean).join(" ");
    return several ? [optionHeading(draft, i), summary].filter(Boolean).join("\n") : summary;
  });
  return [proposal.title, ...options].filter(Boolean).join("\n\n");
}

/** One accepted option's lines: one at its total, or every line of its
    build, its labour by the person-day, its contingency. */
export function optionLines(draft: ProposalDraft, i: number, build: BuildUp, showLines: boolean, asPerQuote?: string | null): SendLine[] {
  if (!showLines) {
    return [{ name: `${optionHeading(draft, i)}, as per quote`, quantity: 1, unitPriceCents: build.exGstCents, unitCostCents: build.buyCents, ...onItem(asPerQuote) }];
  }
  const out: SendLine[] = build.groups.flatMap((g) =>
    g.lines.map((l) => ({
      /* a unit says what its order code gives it: "MSZ-AP25VGD2, Wi-Fi built in";
         one named by what it is says its model too, ServiceM8's line being
         all there is of it there: "Indoor unit, Study: MSZ-AP25VGD2" */
      name: [l.kind === "unit" && l.code && namedByRole(l.name) ? `${l.name}: ${l.code}` : l.name, ...(l.features ?? [])].join(", "),
      quantity: l.qty,
      unitPriceCents: l.qty > 0 ? l.sellCents / l.qty : l.sellCents,
      unitCostCents: l.unitBuyCents,
    }))
  );
  if (build.contingency) out.push({ name: "Duct contingency", quantity: 1, unitPriceCents: build.contingency.sellCents, unitCostCents: build.contingency.buyCents });
  /* labour by the person-day at the business's own day, as its ServiceM8
     lines already carry it; the contingency's hours on their own line. A
     loading is never a line the customer sees: it rides in the labour */
  const visitsCents = build.labour.visits.reduce((n, v) => n + v.sellCents, 0);
  const loadedCents = visitsCents + (build.loading?.sellCents ?? 0);
  if (build.labour.personDays > 0 && loadedCents > 0) {
    out.push({ name: "Labour", quantity: build.labour.personDays, unitPriceCents: loadedCents / build.labour.personDays, unitCostCents: null });
  }
  const extraCents = build.labour.sellCents - visitsCents;
  if (build.labour.hours > 0 && extraCents > 0) {
    out.push({ name: "Labour, duct contingency", quantity: build.labour.hours, unitPriceCents: extraCents / build.labour.hours, unitCostCents: null });
  }
  /* the total's own round up, so the lines come to the quote's total */
  if (build.roundUpCents) out.push({ name: "Rounding", quantity: 1, unitPriceCents: build.roundUpCents, unitCostCents: 0 });
  return out;
}

export function sendPlan(input: {
  draft: ProposalDraft;
  /** the accepted options, priced */
  accepted: readonly SendOption[];
  showLines: boolean;
  /** the job as the mirror holds it */
  job: { status: string | null; invoiced: boolean };
  /** the job's live lines in ServiceM8 */
  existing: readonly { uuid: string; name: string }[];
  /** the tax rate the business's own lines use */
  taxRateUuid: string | null;
  /** the proposal, approved or not, whose words make the scope: the
      customer has accepted, so the work order carries what was written */
  proposal?: ProposalWords | null;
  /** the business's As Per Quote item (asPerQuoteItem) */
  asPerQuote?: string | null;
  /** the customer's choices: the rows are what they ticked, and the scope says which */
  choices?: SendChoices | null;
  /** by option, its price broken down, where the Proposal's switch is on */
  breakdowns?: SendBreakdowns | null;
}): SendPlan {
  const { draft, accepted, showLines, job } = input;
  if (accepted.length === 0) return { ok: false, why: NONE_ACCEPTED };
  const status = (job.status ?? "").trim();
  if (!SENDABLE.includes(status)) return { ok: false, why: `The job is ${status ? `a ${status}` : "in no status"} in ServiceM8, so it can't be sent.` };
  /* decision 21 (Isaac, 2026-10-18): a change after this is a variation,
     its lines added to this same job (sm8-variation-plan.ts) */
  if (job.invoiced) return { ok: false, why: INVOICED };
  const short = accepted.filter((a) => a.left > 0);
  if (short.length) {
    const n = short.reduce((s, a) => s + a.left, 0);
    return { ok: false, why: `The accepted ${short.length === 1 ? "option has" : "options have"} ${n} still to price: ServiceM8 must get the whole quote.` };
  }
  if (!input.taxRateUuid) return { ok: false, why: "No tax rate to put the lines on: ServiceM8 has none on this business's lines yet." };
  return {
    ok: true,
    status: status === "Quote" ? { from: "Quote", to: "Work Order" } : null,
    workDone: accepted.map((a) => [scopeOf(draft, a.index, input.proposal), asChosenText(input.choices, a.index)].filter(Boolean).join("\n\n")).join("\n\n"),
    /* the job's description says what it now is, as a quote sent as one does;
       with no proposal there is nothing newer than what it holds */
    ...(input.proposal ? { jobDescription: quoteSummary(draft, accepted.map((a) => a.index), input.proposal, input.choices) } : {}),
    lines: accepted.flatMap((a) => {
      /* the customer sees totals: its rows, as they ticked it */
      const b = !showLines ? input.breakdowns?.[a.index] : undefined;
      return b
        ? breakdownLines(b, { totalCents: a.build.exGstCents, buyCents: a.build.buyCents, lead: accepted.length > 1 ? optionHeading(draft, a.index) : undefined, asPerQuote: input.asPerQuote })
        : optionLines(draft, a.index, a.build, showLines, input.asPerQuote);
    }),
    remove: kept(input.existing),
    taxRateUuid: input.taxRateUuid,
    exGstCents: accepted.reduce((s, a) => s + a.build.exGstCents, 0),
  };
}

/** Said when a quote isn't approved: a quote goes as it was approved. */
export const NOT_APPROVED = "Approve the quote first: what goes to ServiceM8 is what you approved.";

/** SEND TO SERVICEM8 AS A QUOTE (slice 7.3, Isaac's go 2026-10-11, trial
    first): before it's accepted, the approved quote's whole proposal into
    the quote's own description (the invoice description ServiceM8's quote
    prints) and its summary into the job's description, and one "As Per Quote" line at its price (one an option
    where it has several), the job left a Quote; the lines that were on the
    job come off.

    A WORK ORDER GOES BACK TO A QUOTE (Isaac, 11 November 2026, on 2845: an
    accepted job's revised quote "I need to change it back to a quote again
    ... for it to be received in service mate"). ServiceM8 shows the lines
    as a quote only on a Quote, so the job is sent back to one; it's made a
    Work Order again by the accepted send once the customer says yes. A
    claim already billed stays either way. Pure. */
export function sendAsQuotePlan(input: {
  draft: ProposalDraft;
  /** every option of the quote, a variation aside, priced */
  options: readonly SendOption[];
  approved: boolean;
  job: { status: string | null; invoiced: boolean };
  existing: readonly { uuid: string; name: string }[];
  taxRateUuid: string | null;
  /** the approved proposal, whose words make the description */
  proposal?: ProposalWords | null;
  /** the business's As Per Quote item (asPerQuoteItem) */
  asPerQuote?: string | null;
  /** the customer's choices: an option with some goes at its lowest */
  choices?: SendChoices | null;
  /** by option, its price broken down, where the Proposal's switch is on */
  breakdowns?: SendBreakdowns | null;
}): SendPlan {
  const { draft, options, job } = input;
  if (!input.approved) return { ok: false, why: NOT_APPROVED };
  if (options.length === 0) return { ok: false, why: "There's no quote to send." };
  const status = (job.status ?? "").trim();
  if (!SENDABLE.includes(status)) return { ok: false, why: `The job is ${status ? `a ${status}` : "in no status"} in ServiceM8: only a Quote or a Work Order is sent as a quote.` };
  if (job.invoiced) return { ok: false, why: "The job is invoiced in ServiceM8, so it can't be sent." };
  const left = options.reduce((n, o) => n + o.left, 0);
  if (left > 0) return { ok: false, why: `${left} still to price: ServiceM8 must get the whole quote.` };
  if (!input.taxRateUuid) return { ok: false, why: "No tax rate to put the lines on: ServiceM8 has none on this business's lines yet." };
  const one = options.length === 1;
  /* each choice is said against the one included, so the description says what that comes to */
  const choices = input.choices ? { ...input.choices, built: Object.fromEntries(options.map((o) => [o.index, o.build.exGstCents])) } : input.choices;
  const lines = options.flatMap((o): SendLine[] => {
    const b = input.breakdowns?.[o.index];
    if (b) {
      /* its rows, each choice at its lowest way of picking, as the one line was */
      const range = input.choices?.price?.ranges[o.index];
      const low = range && b.choices.length ? range : null;
      return breakdownLines(b, {
        picks: low?.low,
        totalCents: low ? low.lowCents : o.build.exGstCents,
        buyCents: low ? low.lowBuyCents : o.build.buyCents,
        lead: one ? undefined : optionHeading(draft, o.index),
        asPerQuote: input.asPerQuote,
      });
    }
    return [oneLine(o)];
  });
  function oneLine(o: SendOption): SendLine {
    const name = one ? "As Per Quote" : `${optionHeading(draft, o.index)}, as per quote`;
    /* with the customer's choices, its lowest: "As Per Quote, from: 14 kW, bar grilles" */
    const from = fromLine(input.choices, o.index);
    return from
      ? { name: `${name}, from: ${from.words}`, quantity: 1, unitPriceCents: from.exGstCents, unitCostCents: from.buyCents, ...onItem(input.asPerQuote) }
      : { name, quantity: 1, unitPriceCents: o.build.exGstCents, unitCostCents: o.build.buyCents, ...onItem(input.asPerQuote) };
  }
  return {
    ok: true,
    status: status === "Work Order" ? { from: "Work Order", to: "Quote" } : null,
    workDone: quoteDescription(draft, options.map((o) => o.index), input.proposal, choices, input.breakdowns),
    jobDescription: quoteSummary(draft, options.map((o) => o.index), input.proposal, input.choices),
    asQuote: true,
    lines,
    remove: kept(input.existing),
    taxRateUuid: input.taxRateUuid,
    exGstCents: lines.reduce((s, l) => s + l.unitPriceCents * l.quantity, 0),
  };
}

/** A plan's fingerprint: the send is refused unless the plan worked out
    again at the press is the one that was on screen (the quote, its
    prices or the job's lines can move between the two). FNV-1a over its
    JSON; a check, not a secret. */
export function planKey(plan: SendPlan): string {
  return hashOf(JSON.stringify(plan));
}

/** WHAT A SEND CARRIES OF THE QUOTE ITSELF: its words, its lines and its
    total, and none of what the job in ServiceM8 decides (its status, the
    lines that come off), which change the moment it has gone. Kept with a
    work order's send; a quote whose content has moved on since was edited
    after it went, and says Resend (Isaac, 1 December 2026: "resend to sm8
    if quote edited at all"). "" for a plan that can't go. */
export function sendContent(plan: SendPlan): string {
  if (!plan.ok) return "";
  return hashOf(JSON.stringify([plan.workDone, plan.jobDescription ?? null, plan.lines, plan.exGstCents]));
}

function hashOf(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `${text.length.toString(36)}-${h.toString(36)}`;
}

/** The most-used tax rate on the business's own lines: the one its quotes
    already go out on. Null when it has none. */
export function usualTaxRate(rates: readonly (string | null)[]): string | null {
  const n = new Map<string, number>();
  for (const r of rates) if (r) n.set(r, (n.get(r) ?? 0) + 1);
  return [...n.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

