import { answerWord, leftOn, priceWord } from "@/lib/quotes/quote-left";
import { stopsAfterTurn } from "@/lib/quotes/session/stopped";
import type { OptionPrice, QuotePrice } from "@/lib/quotes/quote-price-server";
import { labourOf, unitsOf } from "@/lib/quotes/quote-sum";
import { plainWords, type LinesProposal } from "@/lib/quotes/lines-proposal";
import { PAYMENT_PRESETS, PAYMENT_PRESET_KEYS, type PaymentPreset } from "@/lib/quotes/payment";
import type { QuoteLine } from "@/lib/quotes/lines";
import type { UnitCard } from "@/lib/quotes/unit-card";
import { labourHoursIn, stillUnknown } from "@/lib/quotes/lines-price";
import { twinsOf } from "@/lib/quotes/line-twins";
import { answeredOf, settledIn } from "@/lib/quotes/session/answers";
import { buildingFirst, liveWords, stepOf, stepOfTool, turnStartOf, type LiveNow, type Took } from "@/lib/quotes/session/time-left";
import { questionOf } from "@/lib/quotes/session/tools";
import { notPricedOf, pricedOnOf, writeUpOf } from "@/lib/quotes/write-up";
import { waitingIds } from "@/lib/quotes/session/queued";

/* THE QUOTE, AS THE PHONE SHOWS IT (Isaac, 2 November 2026, "Ok build it", to the
   mock https://claude.ai/artifact/AfYQAbXLj2zaGBDKhQbkXu). The web's own view and
   price, reduced to what the screens say, so a buy price never crosses to the
   phone and the figures are the web's. Someone without money access gets no
   figure at all: the web's route has already taken them out. Pure. */

export type PhoneLine = {
  name: string;
  second: string;
  /** `second` is the model she picked, there to be read (Isaac, 3 November 2026: "That should be clear as day") */
  model: boolean;
  /** what a labour line was worked out from */
  tasks: { task: string; hours: number }[];
  cents: number | null;
  hours: number | null;
  check: boolean;
  /* to change it from the phone (Isaac, 6 November 2026, on 3054: "Need to
     be able to remove line items, swap them out etc on web and mobile"):
     which line and the version read, how many, whether nobody knows its
     price yet, whether it can be swapped for one from the book, and the same
     line on the other options. Never what it costs. */
  id: string;
  version: number;
  qty: number;
  unit: string;
  unknown: boolean;
  swap: boolean;
  twins: { id: string; version: number; option: number }[];
  /** a unit line's specs off its maker's pack (bug 103); null: no pack
      names it; absent on any other line */
  specs?: UnitCard | null;
};
export type PhoneGroup = { name: string; cents: number | null; lines: PhoneLine[] };
export type PhoneOption = {
  /** the option's few words, "Units 2 and 12"; "" where it has only its number */
  title: string;
  exCents: number | null;
  unitsCents: number | null;
  materialsCents: number | null;
  labourCents: number | null;
  hours: number | null;
  profitCents: number | null;
  profitPct: number | null;
  /** something's still to price: every figure is so far */
  left: number;
  groups: PhoneGroup[];
  summary: string;
  areas: { name: string; items: string[] }[];
  included: string[];
  accepted: boolean;
};

export type LinesView = {
  money: boolean;
  lines: QuoteLine[];
  /** changes after it was accepted, each an option of its own */
  variations?: { option: number }[];
  accepted: number[];
  optionNames: string[];
  sent: { trial: boolean; at?: string; by?: string } | null;
  proposal: LinesProposal | null;
  approved: boolean;
  /** the business's payment terms by kind of job (Admin, Templates) */
  paymentTerms?: Partial<Record<PaymentPreset, { label: string }>> | null;
  /** the job in ServiceM8, and whether this person is an owner, who may decline it there */
  sm8Job?: string;
  owner?: boolean;
  /** each unit line's specs off its maker's pack, by line id (bug 103) */
  cards?: Record<string, UnitCard | null>;
};

/* THE QUOTE'S STAGES ON THE PHONE, AS THE WEB'S (Isaac, 2 December 2026,
   "Mock it to match", then "Build" to
   https://claude.ai/artifact/Dn1Haxkg4VEMUGF7r8oLjd): Manually decline is the
   owner's once it's gone to the customer while ServiceM8 has the job as a
   Quote; declined, it's Unsuccessful there, with the owner's Undo. As the
   web's quote panel decides them (quote-lines-face.tsx). Pure. */
export type PhoneStage = {
  /** ServiceM8 has the job as Unsuccessful */
  declined: boolean;
  /** Manually decline is offered */
  declinable: boolean;
  /** Undo on Declined, and Manually accept after it, are offered */
  reopenable: boolean;
};

export function phoneStageOf(q: { owner: boolean; money: boolean; status: string | null; sentForReal: boolean; accepted: boolean; variations: boolean }): PhoneStage {
  const status = q.status?.trim().toLowerCase() ?? "";
  const declined = status === "unsuccessful";
  const quoteNow = !status || status === "quote";
  const may = q.owner && q.money && !q.variations;
  return { declined, declinable: may && !declined && quoteNow && (q.sentForReal || q.accepted), reopenable: may && declined };
}

/** What one press to ServiceM8 puts on the job, for the phone's Details: never a buy price. */
export type PhoneSendDetails = {
  /** what the job becomes there, "Work Order"; null when it stays as it is */
  becomes: string | null;
  exGstCents: number;
  lines: { name: string; quantity: number }[];
  /** ServiceM8's own lines that come off the job */
  off: string[];
  jobDescription: string | null;
  workDone: string;
};

export function sendDetailsOf(plan: { ok: true; status: { to: string } | null; exGstCents: number; lines: { name: string; quantity: number }[]; remove: { name: string }[]; jobDescription?: string; workDone: string }): PhoneSendDetails {
  return {
    becomes: plan.status?.to ?? null,
    exGstCents: plan.exGstCents,
    lines: plan.lines.map((l) => ({ name: l.name, quantity: l.quantity })),
    off: plan.remove.map((r) => r.name),
    jobDescription: plan.jobDescription?.trim() || null,
    workDone: plan.workDone.trim(),
  };
}

export type Thread = { id: number; turnId: string | null; kind: string; author: string; body: Record<string, unknown>; at: string };
export type QuestionPrices = Record<number, { deltas: (number | null)[]; answered: unknown }>;

/** A name beside what someone did, and when. */
export type Mark = { by: string | null; at: string };
/** The question an answer is to, with what else could have been said. */
export type PhoneAsked = { event: number; question: string; answers: string[] };
export type PhoneTurn = { id: number; side: "me" | "them" | "tiff" | "mark" | "fault"; who: string | null; at: string; text: string; to?: PhoneAsked; /** sent while she worked, waiting for her */ waiting?: true };
export type PhoneQuestion = { id: number; question: string; put: string; answers: { label: string; delta: number | null; can: boolean }[] };
/** What she's doing, for the phone's bar: it counts from `since`. */
export type PhoneDoing = {
  step: string | null;
  since: string | null;
  first: boolean;
  /** how long this business's turns of this kind took, seconds, sorted: the
      bar's time left is the middle of what those that ran this long still
      took (time-left.ts timeLeft); a phone before it runs on `first` */
  took?: number[];
  /** her reply as she writes it, before its round is saved: the phone types it out */
  typing?: string;
};
export type QuoteWord = { word: string; tone: "look" | "good" | "info" };

const nameOf = (names: Record<string, string>, who: string) => names[who] ?? null;

/** Her words as plain lines: the phone doesn't draw her bold. */
const plain = (text: string) => text.replace(/\*\*(.+?)\*\*/g, "$1").trim();

/** The numbered list closing what she says, and its heading if she gave one, when it's the questions still open: the chat asks each of those itself. */
function withoutAskedList(text: string, open: number): string {
  if (open === 0) return text;
  const lines = text.split("\n");
  let from = lines.length;
  while (from > 0 && /^\s*\d+[.)]\s/.test(lines[from - 1]!)) from--;
  if (lines.length - from !== open) return text;
  if (from > 0 && lines[from - 1]!.trim().endsWith(":")) from--;
  return lines.slice(0, from).join("\n").trim();
}

const askedOf = (e: Thread): PhoneAsked | null => {
  const q = questionOf(e.body);
  return "error" in q ? null : { event: e.id, question: q.question, answers: q.answers.map((a) => a.label) };
};

/** What a message answers, and its words alone: tapped, or said with the question in front so she knows which it's to. */
function answerIn(e: Thread, asked: ReadonlyMap<number, PhoneAsked>): { to: PhoneAsked; text: string } | null {
  const text = String(e.body.text ?? "").trim();
  if (typeof e.body.answered === "number") return { to: asked.get(e.body.answered) ?? { event: e.body.answered, question: String(e.body.question ?? ""), answers: [] }, text };
  /* AN ANSWER TAPPED WHILE SHE WORKS (bug 173, Isaac, 2 December 2026, on 3607: "I tapped answer and question stayed, but
     it said answered in red text"): it waits as a message carrying its tap (session store's queueTap) until she's free,
     and it's that question's answer from the moment it's tapped, so the question isn't asked again meanwhile, where a
     second tap was refused as "That question has been answered." */
  const tap = e.body.tap as { event?: unknown } | undefined;
  if (tap && typeof tap.event === "number") return { to: asked.get(tap.event) ?? { event: tap.event, question: String(e.body.question ?? ""), answers: [] }, text };
  for (const a of asked.values()) if (text.startsWith(`${a.question} `)) return { to: a, text: text.slice(a.question.length).trim() };
  return null;
}

/** The conversation as it reads, in order: yours, hers, what was marked, what went wrong. A question comes in where it was answered, over its answer; one still open is the screen's to ask, last. (Isaac, 3 November 2026: "I need to make it so that the questions appear in the chat itself") */
export function phoneTurns(events: readonly Thread[], names: Record<string, string>, me: string): PhoneTurn[] {
  /* one she settled from words that didn't come with it has no answer to sit over: it follows what she said */
  const asked = new Map<number, PhoneAsked>();
  const overAnswer = new Set<number>();
  for (const e of events) {
    const a = e.kind === "question" ? askedOf(e) : null;
    if (a) asked.set(e.id, a);
    if (e.kind === "message") {
      const to = answerIn(e, asked)?.to.event;
      if (to !== undefined) overAnswer.add(to);
    }
  }
  const settled = answeredOf(events);
  const waiting = new Set(waitingIds(events));

  const out: PhoneTurn[] = [];
  const open = new Set<number>();
  const seen = new Map<number, PhoneAsked>();
  const followed = new Set<number>();
  /* a Stop after the last of the work it stopped, as the web shows it (bug 139) */
  for (const e of stopsAfterTurn(events)) {
    if (e.kind === "question") {
      const a = asked.get(e.id);
      if (a) {
        open.add(e.id);
        seen.set(e.id, a);
      }
    } else if (e.kind === "tool") {
      for (const s of settledIn(e.body)) open.delete(s.question);
    } else if (e.kind === "message") {
      const answer = answerIn(e, seen);
      if (typeof e.body.answered === "number") open.delete(e.body.answered);
      out.push({ id: e.id, side: e.author === me ? "me" : "them", who: nameOf(names, e.author), at: e.at, text: answer ? answer.text : String(e.body.text ?? "").trim(), ...(answer ? { to: answer.to } : {}), ...(waiting.has(e.id) ? { waiting: true as const } : {}) });
    } else if (e.kind === "reply" && e.body.working !== true) {
      out.push({ id: e.id, side: "tiff", who: null, at: e.at, text: withoutAskedList(plain(String(e.body.text ?? "")), open.size) });
      for (const id of open) {
        if (!settled.has(id) || overAnswer.has(id) || followed.has(id)) continue;
        followed.add(id);
        out.push({ id, side: "tiff", who: null, at: e.at, text: seen.get(id)!.question });
      }
    } else if (e.kind === "milestone") {
      const by = e.author === me ? "you" : (nameOf(names, e.author) ?? "someone");
      out.push({ id: e.id, side: "mark", who: null, at: e.at, text: `${String(e.body.text ?? "")} by ${by}` });
    } else if (e.kind === "error") {
      out.push({ id: e.id, side: "fault", who: null, at: e.at, text: String(e.body.message ?? "") });
    }
  }
  return out.filter((t) => t.text);
}

/** Her questions still open, each answer with what it does to the price. An answer the
    book can't make shows no price and can't be tapped, as on the web; `deltas` is empty
    where nothing could be priced at all, and those can still be answered. */
export function openQuestions(events: readonly Thread[], priced: QuestionPrices | undefined): PhoneQuestion[] {
  const out: PhoneQuestion[] = [];
  /* answered, or answered in words she hasn't settled yet (one she's on, or one waiting for her): the next one is asked (Isaac, 13 November 2026, "Build E") */
  const answered = answeredOf(events);
  const asked = new Map<number, PhoneAsked>();
  for (const e of events) {
    const a = e.kind === "question" ? askedOf(e) : null;
    if (a) asked.set(e.id, a);
  }
  for (const e of events) {
    if (e.kind !== "message") continue;
    const to = answerIn(e, asked)?.to.event;
    if (to !== undefined) answered.set(to, { index: -1, label: "", by: e.author, at: e.at, typed: true });
  }
  for (const e of events) {
    if (e.kind !== "question" || priced?.[e.id]?.answered || answered.has(e.id)) continue;
    const q = questionOf(e.body);
    if ("error" in q) continue;
    const deltas = priced?.[e.id]?.deltas ?? [];
    out.push({
      id: e.id,
      question: q.question,
      put: q.put ?? "",
      answers: q.answers.map((a, i) => ({ label: a.label, delta: deltas[i] ?? null, can: deltas.length === 0 || deltas[i] !== null })),
    });
  }
  return out;
}

/** `live`: what she's at this second, as the thread's read carries it while she works. */
export const doingOf = (events: readonly Thread[], took?: Took | null, live?: LiveNow | null): PhoneDoing => {
  const since = turnStartOf(events);
  const first = buildingFirst(events);
  const typing = plain(liveWords(live, events));
  return { step: stepOfTool(live?.tool) ?? stepOf(events), since: since === null ? null : new Date(since).toISOString(), first, took: (first ? took?.first : took?.later) ?? [], ...(typing ? { typing } : {}) };
};

/** The last time something was marked, and by whom. */
function markOf(events: readonly Thread[], test: RegExp, names: Record<string, string>): Mark | null {
  const e = events.findLast((x) => x.kind === "milestone" && test.test(String(x.body.text ?? "")));
  return e ? { by: nameOf(names, e.author), at: e.at } : null;
}

/** What to check on site, what it's priced on and what isn't in it: her latest
    write-up where she wrote one, otherwise what her lines say they assumed. */
export function scopeOf(events: readonly Thread[], lines: readonly QuoteLine[], notIncluded: readonly string[]) {
  const last = events.findLast((e) => e.kind === "tool" && e.body.name === "write_up" && e.body.ok !== false);
  const up = last ? writeUpOf((last.body.detail as { writeUp?: unknown } | undefined)?.writeUp) : null;
  const row = (r: { what: string; said: string }) => (r.what ? `${r.what}: ${r.said}` : r.said);
  const assumed = [...new Set(lines.filter((l) => l.source === "assumed" || l.source === "unknown").map((l) => (l.why ? `${l.name}: ${l.why}` : l.name)))];
  return {
    check: up ? [...up.toCheck.map(row), ...notPricedOf(up)] : assumed,
    pricedOn: up ? pricedOnOf(up).map(row) : [],
    notIncluded: [...notIncluded],
  };
}

function groupsOf(lines: readonly QuoteLine[], price: OptionPrice | null, all: readonly QuoteLine[], skip: ReadonlySet<number>, money: boolean, cards?: Record<string, UnitCard | null>): PhoneGroup[] {
  const names = [...new Set(lines.map((l) => l.group))];
  const sold = new Map((price?.build.groups ?? []).flatMap((g) => g.lines.map((l) => [l.key, l.sellCents] as const)));
  return names.map((name) => {
    const mine = lines.filter((l) => l.group === name);
    const labour = mine.every((l) => l.kind === "labour");
    const fromBuild = price?.build.groups.find((g) => g.name === name)?.sellCents ?? null;
    return {
      name,
      cents: labour ? (price?.build.labour.sellCents ?? null) : fromBuild,
      lines: mine.map((l) => ({
        name: l.name,
        second: l.kind === "unit" ? l.code || l.why : l.visit ? "" : l.kind === "labour" ? l.why : l.why || l.code || "",
        model: l.kind === "unit" && !!l.code,
        tasks: l.visit?.tasks.map((t) => ({ task: t.task, hours: t.hours })) ?? [],
        cents: l.kind === "labour" ? null : (sold.get(l.id) ?? null),
        hours: l.kind === "labour" ? l.qty : null,
        check: l.source === "assumed" || l.source === "unknown" || !!l.estimate,
        id: l.id,
        version: l.version,
        qty: l.qty,
        unit: l.unit,
        unknown: stillUnknown(l),
        swap: money && l.kind !== "labour",
        twins: skip.has(l.optionIndex) ? [] : twinsOf(l, all, skip).map((t) => ({ id: t.id, version: t.version, option: t.optionIndex })),
        ...(l.kind === "unit" && cards && l.id in cards ? { specs: cards[l.id] ?? null } : {}),
      })),
    };
  });
}

const titleOf = (name: string | undefined) => {
  const t = (name ?? "").trim();
  return /^option\s*\d+$/i.test(t) ? "" : t;
};

function optionOf(i: number, view: LinesView, price: OptionPrice | null): PhoneOption {
  const b = price?.build ?? null;
  /* the phone shows plain words: the proposal's formatting is the paper's */
  const words = view.proposal ? plainWords(view.proposal).options[i] : undefined;
  const units = b ? unitsOf(b) : null;
  const labour = b ? labourOf(b) : null;
  return {
    title: titleOf(price?.name) || titleOf(view.optionNames[i]),
    exCents: b?.exGstCents ?? null,
    unitsCents: units,
    materialsCents: b && units !== null && labour !== null ? b.exGstCents - units - labour : null,
    labourCents: labour,
    hours: b ? labourHoursIn(view.lines, i, b.contingency?.hours ?? 0) : null,
    profitCents: price?.profit?.profitCents ?? null,
    profitPct: price?.profit?.pct ?? null,
    left: price ? leftOn(price).length : 0,
    groups: groupsOf(
      view.lines.filter((l) => l.optionIndex === i),
      price,
      view.lines,
      new Set((view.variations ?? []).map((v) => v.option)),
      view.money,
      view.cards
    ),
    summary: words?.summary ?? "",
    areas: words?.areas ?? [],
    included: words?.included ?? [],
    accepted: view.accepted.includes(i),
  };
}

/** Where it's up to, in the words on the job's card. */
export function wordOf(q: { working: boolean; accepted: boolean; sent: boolean; approved: boolean; asked: number; toPrice: number; money: boolean; lines: number }): QuoteWord | null {
  /* "Building" read as a building (Isaac, 13 November 2026) */
  if (q.working) return { word: "Tiff's working on it", tone: "info" };
  if (q.accepted) return { word: "Customer accepted", tone: "good" };
  if (q.sent) return { word: "Sent", tone: "info" };
  if (q.approved) return { word: "Ready to send", tone: "good" };
  if (q.asked > 0) return { word: answerWord(q.asked), tone: "look" };
  if (q.lines === 0) return null;
  if (q.toPrice > 0) return { word: priceWord(q.toPrice), tone: "look" };
  return q.money ? { word: "Priced", tone: "info" } : null;
}

/** `asked`: her questions still open. */
export function phoneQuoteOf(view: LinesView, price: QuotePrice | null, events: readonly Thread[], asked: number, working: boolean, names: Record<string, string>) {
  const priced = price && price.ok ? price.options : null;
  const count = Math.max(priced?.length ?? 0, ...view.lines.map((l) => l.optionIndex + 1), 0);
  const options = Array.from({ length: count }, (_, i) => optionOf(i, view, priced?.[i] ?? null));

  /* what's left before Mark ready to send can be pressed, as the web says it */
  const toPrice = options.reduce((n, o) => n + o.left, 0);
  const ready = view.money && !!priced && view.lines.length > 0 && toPrice === 0 && asked === 0;
  const why = [
    asked > 0 ? `${asked} ${asked === 1 ? "question" : "questions"} to answer` : "",
    price && !price.ok ? "Set Quoting to price it" : view.lines.length === 0 ? "Nothing on the quote yet" : toPrice > 0 ? `${toPrice} ${toPrice === 1 ? "line" : "lines"} to price` : "",
  ]
    .filter(Boolean)
    .join(", ");

  const p = view.proposal && plainWords(view.proposal);
  const sent = view.sent ? { trial: view.sent.trial, at: view.sent.at ?? null, by: nameOf(names, view.sent.by ?? "") } : null;
  const accepted = view.accepted.length > 0;
  return {
    money: view.money,
    lines: view.lines.length,
    options,
    /** the job's card */
    state: wordOf({ working, accepted, sent: !!sent, approved: view.approved, asked, toPrice, money: view.money, lines: view.lines.length }),
    scope: scopeOf(events, view.lines, p?.notIncluded ?? []),
    proposal:
      p && (p.title || p.intro)
        ? {
            title: p.title,
            intro: p.intro,
            notIncluded: p.notIncluded,
            stages: p.payment.stages,
            /* the kind of job, one of three to press (the payment switch, 29 November 2026) */
            payment: p.payment.preset,
            kinds: PAYMENT_PRESET_KEYS.map((key) => ({ key, label: view.paymentTerms?.[key]?.label || PAYMENT_PRESETS[key].label })),
          }
        : null,
    approved: view.approved,
    marked: view.approved && p?.approvedAt ? { by: p.approvedBy ? nameOf(names, p.approvedBy) : null, at: p.approvedAt } : null,
    acceptedMark: accepted ? markOf(events, /accepted$/, names) : null,
    ready,
    why,
    sent,
  };
}

export type PhoneQuote = ReturnType<typeof phoneQuoteOf>;
