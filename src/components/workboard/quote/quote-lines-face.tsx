"use client";

import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from "react";
import type { UnitCard } from "@/lib/quotes/unit-card";
import type { LineChange } from "@/lib/quotes/lines-server";
import { againstFirst, missingFromFirst, type QuoteLine } from "@/lib/quotes/lines";
import { labourHoursIn } from "@/lib/quotes/lines-price";
import type { Fit } from "@/lib/quotes/fit";
import type { QuotePrice } from "@/lib/quotes/quote-price-server";
import { designState, linesSteps } from "@/lib/quotes/quote-steps";
import { QuoteDesign, type QuoteDesignRow } from "./quote-design";
import { cents2 } from "@/lib/quotes/quote-sum";
import { leftOn, priceState } from "./quote-parts";
import { answerWord, confirmWord, priceWord } from "@/lib/quotes/quote-left";
import { estimatesOf, unpricedOf } from "@/lib/quotes/quote-card";
import { TiffPanel } from "./tiff-panel";
import { JoinCard } from "./join-card";
import type { JoinView } from "@/lib/quotes/design-units";
import { ReviewWalk } from "./quote-review";
import { qualificationsOf, reviewStep, type QuoteReview } from "@/lib/quotes/review";
import { WAIT_FIX } from "@/lib/quotes/review-asks";
import { LinesProposalPaper } from "./lines-proposal-paper";
import { proposalOf, type LinesProposal } from "@/lib/quotes/lines-proposal";
import { PAYMENT_PRESETS, PAYMENT_PRESET_KEYS, type PaymentPreset, type PaymentStage } from "@/lib/quotes/payment";
import { Icon } from "@/components/shell/icon";
import type { QuoteNote } from "@/lib/templates/settings";
import { buildProgress, type PlannedPart } from "@/lib/quotes/build-progress";
import { fitKept, type Variation } from "@/lib/quotes/lines-job";
import { VariationPaper } from "./variation-paper";
import { VariationSm8 } from "./variation-sm8";
import type { VariationSendAnswer } from "@/app/actions/quote-sm8";
import { VersionPaper } from "./version-paper";
import type { QuoteVersion } from "@/lib/quotes/quote-versions";
import type { JobMediaItem } from "@/lib/workboard/job-media";
import type { Sm8Quote } from "./sm8-quote-of";
import { QuoteLineItems, RemoveLine, groupKey, sellEachOf } from "./quote-line-items";
import { optionsWords, twinsOf } from "@/lib/quotes/line-twins";
import { AcceptedLine, AddedRows, ChoiceRange, OptionPick, QuoteRail, QuoteTotal, Sm8Card, WhereUpTo, signed } from "./quote-rail";
import type { Sm8Parts } from "../board/job-quote-send";
import { AltDialog, ChoiceDialog, ChoicesCard, type ChoiceAsk } from "./quote-choices";
import { asBuiltWords, type ChoiceView } from "@/lib/quotes/choices";
import { changingWords, pastQuote as goneToClient, priceThemWords, withoutAdded, type JobScopeRead, type ScopeAdded, type ScopeQuoted } from "@/lib/jobs/job-scope";
import { FormatBar, type BarPhoto } from "./format-bar";
import { panelFoot, QuoteActions, Share, type Moved } from "./quote-actions";
import { sm8JobUrl } from "@/lib/integrations/sm8-links";
import { ConfirmDialog, Dialog } from "@/components/parts/dialog";
import { markUnsuccessful, reopenQuote, type MakeWorkOrderAnswer } from "@/app/actions/booking-sm8";
import { Button } from "@/components/parts/button";
import { Field } from "@/components/parts/field";
import { NoteToken } from "@/components/notes/note-token";
import { SectionTabs, type TabItem } from "@/components/parts/tabs";
import { StateWord } from "@/components/parts/state";
import { Switch } from "@/components/parts/tick";
import { fmtAuTime } from "@/lib/au-dates";

/* THE QUOTE, ON THE JOB'S OWN TAB, laid out as an iPad and an iPhone
   (Isaac, 20 and 21 November 2026, "Build all three" to
   https://claude.ai/artifact/EAB8Y8FsbnPbcuBXKDhT93): Build, Breakdown and
   the Proposal as tabs over the main column (Build the conversation with
   Tiff, Breakdown the line items, quote-line-items.tsx, the Proposal the
   paper), on the soft ground, and the panel beside them (quote-rail.tsx:
   the total, where it's up to with what's to confirm, the one next step at
   its foot, quote-actions.tsx). The options are Breakdown's slider and the
   panel's quiet word. Where Tiff isn't on for the business there is no
   Build. (The older layout, a rail with Line items and Preview quote, went
   on 26 November 2026: nothing drew it.)

   This file holds the quote's state, read once and after every change, and
   every act on it. Each edit goes to the route with the version the line
   was read at, so two people never overwrite each other (lines-server.ts);
   the price is read again after every change. */

const ROUTE = "/api/workboard/quote-lines";

/** The quote's state word, for the line under the job's name: settle when
    something is left to settle before it's approved. */
/** Where the quote is up to, in the phone's words (the Price overhaul, 18
    November 2026): `settle` needs a look, `good` is ready, sent or the
    customer's yes, `undo` takes the yes back, and `title` is the proposal's
    name, for the head of the quote's own tab. */
export type QuoteStage = {
  word: string;
  settle: boolean;
  good?: boolean;
  undo?: (() => void) | null;
  /** what moved off the panel's one-button foot, for the head's Actions */
  actions?: { key: string; label: string; hint?: string }[];
  act?: (key: string) => void;
};

export type LinesView = {
  ok: boolean;
  /** whether this person sees the quote's money; without it the server took it out (money-hidden.ts) */
  money?: boolean;
  reason?: string;
  stale?: boolean;
  engine: "old" | "lines";
  lines: QuoteLine[];
  changes: LineChange[];
  names: Record<string, string>;
  me: string;
  /** the proposal's Prepared by: the person's own name, never their nickname */
  preparedBy?: string | null;
  /** each checked part against its system's outdoor unit (fit.ts) */
  fits?: Fit[];
  /** each unit line's cooling kW off its maker's pack, else its book name (fit-server.ts coolingOf) */
  coolKw?: Record<string, number>;
  /** each unit line's specs off its maker's pack, by line id; null: no pack names it (bug 103) */
  cards?: Record<string, UnitCard | null>;
  /** lines a person kept past their fit check, as they stood then (lines-job.ts fitPrint) */
  keptFits?: Record<string, string>;
  /** the option the client took, marked by a person (lines-job.ts) */
  accepted?: number[];
  /** when it was marked accepted, and by whom; absent on an older yes */
  acceptedMark?: { at: string; by: string } | null;
  /** changes after it was accepted, each an option of its own (lines-job.ts) */
  variations?: Variation[];
  /** a variation just started: the option to open */
  opened?: number | null;
  /** the quote as it stood at each approval before this one, newest first (quote-versions.ts) */
  versions?: QuoteVersion[];
  /** sent to ServiceM8 as a quote (7.3), or a trial run of it */
  sent?: { at: string; by: string; trial: boolean } | null;
  /** the job's designs, newest first, for the Design step; null to
      someone without the Studio, whose line has no Design step */
  designs?: QuoteDesignRow[] | null;
  /** No design pressed on the Design step */
  noDesign?: { at: string; by: string } | null;
  /** each option's name, and its loading on labour (lines-job.ts) */
  optionNames?: string[];
  loading?: Record<number, { pct: number; reason: string }>;
  /** the proposal's words, whether an approval of them stands, and the
      business's notes and payment terms (7.1) */
  proposal?: LinesProposal | null;
  approved?: boolean;
  /** Tiff's check before it's marked ready to send, and the quote's
      fingerprint now (review.ts); `fixes`: what the check's fixes ask of her */
  review?: QuoteReview | null;
  reviewStamp?: string;
  fixes?: string;
  noteLibrary?: QuoteNote[];
  paymentTerms?: Record<PaymentPreset, { label: string; stages: PaymentStage[] }> | null;
  /** the supplier the whole job buys from, and the business's suppliers */
  supplier?: string | null;
  /** lines priced from the web, by id: the page each rests on (12.2) */
  researched?: Record<string, { url: string; title: string }>;
  suppliers?: { key: string; name: string }[];
  /** every installed data pack's maker, for a kit's unit (lookups-server.ts) */
  packs?: { key: string; name: string }[];
  /** what marking it did to the job's own materials list */
  onJob?: { added: number; removed: number } | null;
  /** each option's labour by the business's own task hours (task-hours.ts) */
  tasks?: ({ hours: number; words: string; quoted: number } | null)[];
  /** the customer's choices, by name and in words (choices.ts); what each
      does to the price comes with the price */
  choices?: ChoiceView[];
  /** the job in ServiceM8, its uuid */
  sm8Job?: string;
  /** an owner, who may decline it there (Manually decline) */
  owner?: boolean;
};

/** The job's brief, brought up to date or changed (route job-scope). */
const askScope = (body: Record<string, unknown>) =>
  fetch("/api/workboard/job-scope", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
    .then((r) => r.json() as Promise<{ ok?: boolean; scope?: JobScopeRead | null }>)
    .catch(() => null);

/** The quote's kept lines, read once and after every change. */
export function useQuoteLines(job: string, enabled: boolean) {
  const [view, setView] = useState<LinesView | null>(null);
  /* read again on asking: Tiff changed the lines */
  const [rev, setRev] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    fetch(`${ROUTE}?job=${encodeURIComponent(job)}`)
      .then((r) => r.json() as Promise<LinesView>)
      .then((v) => live && setView(v.ok ? v : null))
      .catch(() => live && setView(null));
    return () => {
      live = false;
    };
  }, [job, enabled, rev]);
  const post = async (body: Record<string, unknown>): Promise<LinesView | null> => {
    const r = await fetch(ROUTE, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ job, ...body }) }).catch(() => null);
    const v = r ? ((await r.json().catch(() => null)) as LinesView | null) : null;
    if (v && Array.isArray(v.lines)) setView(v);
    return v;
  };
  return { view, post, reload: () => setRev((n) => n + 1) };
}

const JOIN_ROUTE = "/api/workboard/quote-join";

/** ONE LIST OF UNITS (design-units.ts): how the quote and the job's design
    share their units, read whenever the lines are, while the job has a
    design; an answer carried out, then the lines read again. */
function useDesignJoin(job: string, enabled: boolean, lines: unknown, onChanged: () => void) {
  const [join, setJoin] = useState<JoinView | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    fetch(`${JOIN_ROUTE}?job=${encodeURIComponent(job)}`)
      .then((r) => r.json() as Promise<{ ok: boolean; join?: JoinView | null }>)
      .then((a) => live && setJoin(a.ok ? (a.join ?? null) : null))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [job, enabled, lines]);
  const answer = async (id: string, index: number): Promise<{ ok: boolean; reason?: string }> => {
    const r = await fetch(JOIN_ROUTE, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ job, question: id, answer: index }) }).catch(() => null);
    const a = r ? ((await r.json().catch(() => null)) as { ok: boolean; reason?: string; join?: JoinView | null } | null) : null;
    if (a?.ok) {
      setJoin(a.join ?? null);
      onChanged();
    }
    return { ok: !!a?.ok, reason: a?.reason };
  };
  return { join: enabled ? join : null, answer };
}

/** Who a quote went to, as the Update dialog says it: "Bloggs, Jo" is Jo,
    any other name as it's written (a business has no first name), and the
    customer where the job names nobody. */
export const sentTo = (client: string | null | undefined): string => {
  const name = (client ?? "").trim();
  if (!name) return "the customer";
  const [, given] = name.split(/,\s*/);
  return given?.trim().split(/\s+/)[0] || name;
};

/** An option's labour hours as the card counts them: its priced labour
    lines', and the duct contingency's. */
const hoursIn = labourHoursIn;

export function QuoteLinesFace({
  job,
  price,
  onStage,
  onPriced,
  onToast,
  send,
  sendQuote,
  meta,
  sm8 = null,
  onOpenPaper,
  money: moneyGrant = true,
  start = false,
  openAt = null,
  sendVariation: sendVariationTo,
  jobStatus = null,
  update = false,
  photos = null,
}: {
  /** the job's photos: the proposal's Add a photo picks from them, and a
      photo put on it is drawn from them; null while they're read */
  photos?: readonly JobMediaItem[] | null;
  job: string;
  price: QuotePrice | null | undefined;
  /** told the quote's state word, for the line under the job's name */
  onStage?: (stage: QuoteStage | null) => void;
  /** a few words, and the action's own Undo where it has one */
  onToast?: (message: string, undo?: () => void) => void;
  /** what goes to ServiceM8 once an option is accepted, drawn in the
      ServiceM8 card by `frame` (job-quote-send.tsx) */
  send?: (frame: (parts: Sm8Parts) => ReactNode) => ReactNode;
  /** the approved quote sent to ServiceM8 as a quote, before it's accepted
      (7.3), in the ServiceM8 card: told when it's gone, so the progress
      line says so, and when it went for real, so it says Sent and its day */
  sendQuote?: (onSent: () => void, sentAt: string | null, frame: (parts: Sm8Parts) => ReactNode) => ReactNode;
  /** who and where, for the proposal's heading */
  meta?: { title: string; client: string | null; site: string | null; jobNumber: string | null };
  /** ServiceM8's own quote on the job, in the rail's In ServiceM8 (Isaac,
      2026-10-03: "if a quote has been generated in sm8 it should show on
      our quote page") */
  sm8?: Sm8Quote | null;
  onOpenPaper?: (item: JobMediaItem) => void;
  /** the money grant, from the server: until the lines are read the page
      knows no better, and a tech saw the money columns, the book search and
      the corner's buttons flash up on every load */
  money?: boolean;
  /** read the price again: a line changed */
  onPriced: () => void;
  /** opened from the job card to start the quote (?start=1): the reply box takes the keys */
  start?: boolean;
  /** opened on this option (?option=N): a variation Tiff started */
  openAt?: number | null;
  /** an accepted variation's lines to ServiceM8 on the job (decision 21,
      job-quote-send.tsx); without it, nothing is sent */
  sendVariation?: (option: number) => Promise<VariationSendAnswer>;
  /** the job's state in ServiceM8 ("Quote", "Work Order"…): a job won or
      closed there has gone on past its Design step, whatever this quote says */
  jobStatus?: string | null;
  /** opened from the job's Since the quote (?update=1): Update quote, with
      what's changing written in */
  update?: boolean;
}) {
  const { view, post, reload } = useQuoteLines(job, true);
  const [at, setAt] = useState(openAt ?? 0);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  /* the proposal, previewed in place of the left (7.1) */
  const [paper, setPaper] = useState(false);
  /* the Proposal typed on: when it last saved itself, for the bar over it */
  const [savedAt, setSavedAt] = useState<string | null>(null);
  /* one of the Proposal's own choices pressed in the panel: its editor
     opens on the paper */
  const [paperAsk, setPaperAsk] = useState<{ block: "choice" | "payment" | "notes"; n: number } | null>(null);
  /* what fills the left while Tiff is on for the business: the
     conversation, or the line items, switched from the rail */
  const [tab, setTab] = useState<"chat" | "lines">("chat");
  /* the panel's Settle, bumped each press: Settle opens over Build (tiff-questions.tsx) */
  const [settleAsk, setSettleAsk] = useState(0);
  /* whether she's on, once her thread is read (what she's cost left the
     rail with layout B, 21 October 2026) */
  const [tiff, setTiff] = useState<{ on: boolean; spentUsd: number | null } | null>(null);
  /* Tiff's questions still open (tiff-panel.tsx) */
  const [asked, setAsked] = useState(0);
  /* Update quote on an approved or accepted quote: what's changing, while it's asked */
  const [updating, setUpdating] = useState<string | null>(null);
  /* a past version, open on the paper (quote-versions.ts) */
  const [viewing, setViewing] = useState<number | null>(null);
  /* the parts she said she'd build, while she builds them (5.2) */
  const [plan, setPlan] = useState<{ option: number; parts: PlannedPart[] } | null>(null);
  /* a line to price from To confirm: its cost box, once the line items are up */
  const pricing = useRef<string | null>(null);
  const [priceAsked, setPriceAsked] = useState(0);
  /* THE LINE ITEMS' GROUPS, OPEN (Isaac, 2026-10-15: "when you hit view
     line items, I think have everything collapsed first… so it doesn't take
     up so much space. Collapsed with the total next to it"): none at
     first, and one opened stays open while the page is up. Kept here, not
     in the line items, which go when the conversation or the paper takes
     their place. */
  const [openGroups, setOpenGroups] = useState<ReadonlySet<string>>(() => new Set());
  const showGroups = (keys: string[], on: boolean) =>
    setOpenGroups((was) => {
      const next = new Set(was);
      for (const k of keys) {
        if (on) next.add(k);
        else next.delete(k);
      }
      return next;
    });

  const lines = (view?.lines ?? []).filter((l) => l.optionIndex === at);
  const options = Math.max(1, ...(view?.lines ?? []).map((l) => l.optionIndex + 1), price && price.ok ? price.options.length : 1);
  const o = price && price.ok ? price.options[at] : undefined;
  const all = view?.lines ?? [];
  /* a tech quotes too, its money hidden (Isaac, 2026-10-12): no prices,
     no pricing, no approving; the conversation and the work are theirs */
  const money = moneyGrant && view?.money !== false;
  const accepted = view?.accepted ?? [];
  const versions = view?.versions ?? [];
  /* the version the quote is at: one more than the last kept */
  const version = (versions[0]?.n ?? 0) + 1;
  const shown = viewing == null ? null : (versions.find((v) => v.n === viewing) ?? null);
  /* THE DESIGN STEP (28 October 2026): a design of the job's, No design
     pressed, or the quote gone on without one (approved, sent, accepted, or
     the job past Quote in ServiceM8: 2749, a work order, asked to be
     designed); none at all to someone without the Studio */
  const designs = view?.designs ?? null;
  const pastQuote = !!jobStatus && jobStatus.trim().toLowerCase() !== "quote";
  /* MANUALLY DECLINE (Isaac, 1 December 2026: "or manually decline?", then
     "Yes, build it" to https://claude.ai/artifact/NxEusvMXTF2usg8Xhg4SUP,
     "also show options if change of mind", "either way"): the job's status
     in ServiceM8, as the mirror has it, or as a press here just made it
     until the mirror reads the job again */
  const [said, setSaid] = useState<{ status: "Unsuccessful" | "Quote"; over: string | null } | null>(null);
  const statusNow = said && said.over === jobStatus ? said.status : jobStatus;
  const declined = !!statusNow && statusNow.trim().toLowerCase() === "unsuccessful";
  const quoteNow = !statusNow || statusNow.trim().toLowerCase() === "quote";
  const [declining, setDeclining] = useState(false);
  const design =
    view && designs
      ? designState({ designs: designs.length, noDesign: !!view.noDesign, onWithout: !!view.approved || !!view.sent || accepted.length > 0 || pastQuote })
      : null;
  const { join, answer: answerJoin } = useDesignJoin(job, !!designs && designs.length > 0, view?.lines, () => {
    reload();
    onPriced();
  });
  /* her questions and the design's, for what's left to answer */
  const joinOpen = join?.asks.length ?? 0;
  const toAnswer = asked + joinOpen;
  const steps = linesSteps({
    design,
    designJoin: join ? { open: joinOpen, waiting: join.waiting, since: join.sent ? (join.changes?.count ?? 0) : 0, sinceCents: join.changes?.deltaCents ?? null } : null,
    accepted,
    approved: view?.approved ?? false,
    version,
    sent: view?.sent ?? null,
    lines: all.length,
    /* Tiff's questions still open, and apart from them the lines nobody
       knows yet and her estimates */
    asked,
    unknown: unpricedOf(all) + estimatesOf(all),
    price: priceState(price),
    approvedAt: view?.approved ? (view?.proposal?.approvedAt ?? null) : null,
  });

  /* the left: the conversation or the line items, or the line items alone */
  const chat = tiff?.on === true;

  /* what's landed since it was priced: asking brings the brief up to date
     first, which costs a read only if something's moved (job-scope-server.ts) */
  const [added, setAdded] = useState<ScopeAdded[]>([]);
  /* whether ServiceM8 has sent it (slice 4): what's landed is then Since
     the quote, for Update quote, not a price to change */
  const [gone, setGone] = useState<{ quoted: ScopeQuoted | null; accepted: boolean } | null>(null);
  const [say, setSay] = useState<{ id: number; text: string } | null>(null);
  /* Tiff is checking the quote before it's marked ready to send (review.ts) */
  const [checking, setChecking] = useState(false);
  /* the finding of hers the page last showed the spot of */
  const [spotShown, setSpotShown] = useState<string | null>(null);
  useEffect(() => {
    if (!chat) return;
    let live = true;
    void askScope({ job }).then((a) => {
      if (!live || !a?.ok) return;
      /* what's been taken into a version is being priced there already */
      setAdded((a.scope?.sincePriced ?? []).filter((x) => !x.version));
      setGone(a.scope ? { quoted: a.scope.quoted ?? null, accepted: !!a.scope.accepted } : null);
    });
    return () => {
      live = false;
    };
  }, [job, chat]);
  /* into: the version Update quote just started, so the job can say "In
     version 2" until ServiceM8 sends it */
  const into = useRef<number | null>(null);
  const takeOff = (texts: string[], version: number | null = null) => {
    const was = added;
    setAdded(withoutAdded(was, texts));
    void askScope({ job, off: texts, ...(version ? { into: version } : {}) }).then((a) => {
      if (a?.ok) return;
      setAdded(was);
      setNote("That didn't save. Try again.");
    });
  };
  const priceThem = () => {
    setPaper(false);
    setViewing(null);
    setTab("chat");
    setSay({ id: (say?.id ?? 0) + 1, text: priceThemWords(added) });
  };
  /* AFTER IT'S SENT (slice 4): Update quote, with what's landed written in
     as what's changing; once the version or variation is started, Tiff is
     asked to price it, and it comes off Since the quote. A quote whose
     approval came off since it was sent is changed as it is: she prices it. */
  const after = accepted.length > 0 || (!!gone && goneToClient(gone));
  const [fromScope, setFromScope] = useState(false);
  const updateFromScope = () => {
    if (!(accepted.length > 0 || view?.approved)) return priceThem();
    setFromScope(true);
    setUpdating(changingWords(added));
  };
  /* from the job's Since the quote: once, as soon as there's something to update */
  const opened = useRef(false);
  /* or from the Price tab's Add a variation on an accepted quote, with
     nothing landed since: the variation's box, empty (decision 8) */
  const openUpdate = useEffectEvent(() => (added.length > 0 ? updateFromScope() : setUpdating("")));
  const updateReady = update && !!view && ((after && added.length > 0) || (view.accepted ?? []).length > 0);
  useEffect(() => {
    if (!updateReady || opened.current) return;
    opened.current = true;
    openUpdate();
  }, [updateReady]);
  const linesUp = tiff !== null && (!chat || tab === "lines");
  /* THE QUOTE'S THREE TABS, as the phone has them (the Price overhaul, 18
     November 2026: "On the app, it's build, breakdown, and proposal… We
     need them to be the same on either system"): Build, the conversation
     with Tiff, while she's on for the business; Breakdown, the line items;
     and Proposal, the paper as the customer gets it, which is the money's.
     Tiff's questions still open turn Build amber (rule 31). */
  const tabsOffered: TabItem[] = [
    ...(chat ? [{ key: "build", label: "Build", ...(toAnswer > 0 ? { tone: "look" as const } : {}) }] : []),
    { key: "breakdown", label: "Breakdown" },
    ...(money && all.length > 0 ? [{ key: "proposal", label: "Proposal" }] : []),
  ];
  const tabOn = paper ? "proposal" : linesUp ? "breakdown" : "build";

  /* the quote's state word, for the line under the job's name: where it has
     got to, or what's left to settle on the way */
  /* in the phone's words, and counted as the phone counts: her open
     questions first, then the lines still to price across every option
     (Isaac, 24 November 2026: "fix wording and buttons so they match either
     device"). It said "2 to settle", the two counted together. */
  const priceNow = priceState(price);
  const toPriceAll = priceNow.kind === "priced" ? priceNow.left : 0;
  const sentForReal = !!view?.sent && !view.sent.trial;
  /* the customer's yes taken back, from the line pinned over the panel */
  const yesUndoable = money && accepted.includes(at) && !(view?.variations ?? []).some((v) => v.option === at) && viewing == null;
  const stage: QuoteStage | null = !view
    ? null
    : declined
      ? { word: "Declined", settle: false }
      : accepted.length > 0
      ? /* said once, pinned over the panel (AcceptedLine), never again in the head */
        { word: "", settle: false, good: true }
      : sentForReal
        ? { word: "Sent", settle: false, good: true }
        : view.approved
          ? { word: "Ready to send", settle: false, good: true }
          : toAnswer > 0
            ? { word: answerWord(toAnswer), settle: true }
            : toPriceAll > 0
              ? { word: priceWord(toPriceAll), settle: true }
              : estimatesOf(all) > 0
                ? { word: confirmWord(estimatesOf(all)), settle: true }
                : all.length > 0
                  ? { word: money && priceNow.kind === "priced" ? "Priced" : "Draft", settle: false }
                  : { word: "Not started", settle: false };
  /* where it's up to, and no title: the proposal's title is written to the
     customer ("Air conditioning for your apartment…"), and the head beside
     the client's name says plain facts (Isaac, 20 November 2026, bug 57) */

  const act = async (body: Record<string, unknown>) => {
    setBusy(true);
    setNote(null);
    const v = await post(body);
    setBusy(false);
    if (!v) setNote("That didn't save. Try again.");
    else if (!v.ok) setNote(v.reason ?? "That didn't save. Try again.");
    onPriced();
    return v;
  };

  /* the client's choice: its parts go on the job's own materials list */
  const accept = async () => {
    const marking = !accepted.includes(at);
    setBusy(true);
    setNote(null);
    const v = await post({ op: "accept", option: at });
    setBusy(false);
    if (!v?.ok) return setNote(v?.reason ?? "That didn't save. Try again.");
    onPriced();
    if (marking && v.onJob) {
      onToast?.(v.onJob.added || v.onJob.removed ? "The accepted option's parts are on the job's materials list" : "The job's materials list already has the accepted option's parts");
    }
  };

  /* what ServiceM8's answer to a press says: gone, on its way, or a trial */
  const sm8Answer = (r: MakeWorkOrderAnswer, status: "Unsuccessful" | "Quote"): boolean => {
    if (!r.ok) {
      setNote(r.error);
      return false;
    }
    if (r.state === "sent") setSaid({ status, over: jobStatus });
    if (r.state === "waiting") onToast?.("On its way to ServiceM8");
    if (r.state === "trial") setNote("Trial run: checked, and nothing sent.");
    return true;
  };
  /* the customer said no: the yes taken back first where there was one,
     then the job Unsuccessful in ServiceM8 */
  const decline = async () => {
    const sm8Job = view?.sm8Job;
    if (!sm8Job) return;
    setBusy(true);
    setNote(null);
    if (accepted.includes(at)) {
      const v = await post({ op: "accept", option: at });
      if (!v?.ok) {
        setBusy(false);
        setDeclining(false);
        return setNote(v?.reason ?? "That didn't save. Try again.");
      }
    }
    const r = await markUnsuccessful({ jobUuid: sm8Job, pressId: crypto.randomUUID() });
    setBusy(false);
    setDeclining(false);
    if (sm8Answer(r, "Unsuccessful")) onPriced();
  };
  /* they changed their mind: a Quote again in ServiceM8 (Undo), and the
     customer's yes after it (Manually accept) */
  const reopen = async (thenAccept: boolean) => {
    const sm8Job = view?.sm8Job;
    if (!sm8Job) return;
    setBusy(true);
    setNote(null);
    const r = await reopenQuote({ jobUuid: sm8Job, pressId: crypto.randomUUID() });
    setBusy(false);
    if (!sm8Answer(r, "Quote")) return;
    if (thenAccept) await accept();
    else onPriced();
  };

  /* LINES TAKEN OFF (Isaac, 6 November 2026, on 3054: "Need to be able to
     remove line items, swap them out"): one option's, or the same line on
     every option it's on, one at a time against the version each was read
     at, and one toast whose Undo puts them all back */
  const removeLines = async (ls: QuoteLine[]) => {
    const undo: number[] = [];
    for (const l of ls) {
      const v = await act({ op: "remove", id: l.id, version: l.version });
      if (!v?.ok) break;
      const c = v.changes.find((x) => x.action === "remove" && x.lineId === l.id);
      if (c) undo.push(c.id);
    }
    if (undo.length === 0) return;
    const gone = ls.slice(0, undo.length);
    onToast?.(`${gone[0].name} removed from ${optionsWords(gone)}`, () => {
      void (async () => {
        for (const id of [...undo].reverse()) await act({ op: "undo", change: id });
      })();
    });
  };

  /* KEEP THE LINE (Isaac, 27 November 2026, on https://claude.ai/artifact/Tx16qpWRbxfusq6xCEWKYn):
     a line its fit check flags but that's right on purpose leaves To confirm
     until its code, name or quantity changes, and the toast's Undo asks again */
  const keepLine = async (l: QuoteLine) => {
    const v = await act({ op: "keep-fit", id: l.id, keep: true });
    if (!v?.ok) return;
    onToast?.(`${l.name} kept as it is`, () => {
      void act({ op: "keep-fit", id: l.id, keep: false });
    });
  };

  /* THE CUSTOMER'S CHOICES (Isaac, 29 November 2026: "Yes, build it"): one
     build, and pick-one groups of its lines that plus or minus the price.
     The row open, the dialog that makes or changes one (null: a new one),
     and the alternative being named */
  const [choiceOpen, setChoiceOpen] = useState<string | null>(null);
  const [choiceAsk, setChoiceAsk] = useState<{ key: string | null } | null>(null);
  const [altAsk, setAltAsk] = useState<string | null>(null);
  const allChoices = view?.choices ?? [];
  const choicesHere = allChoices.filter((c) => c.option === at);
  /* an alternative put in the price, its lines swapped in; Undo puts back the one that was */
  const pickAlt = async (c: ChoiceView, alt: number) => {
    const from = c.inPrice;
    const v = await act({ op: "choice-price", key: c.key, alt, altName: c.alts[alt]!.name });
    if (!v?.ok) return;
    onToast?.(`${c.name}: ${c.alts[alt]!.name} in the price`, () => {
      void act({ op: "choice-price", key: c.key, alt: from, altName: c.alts[from]!.name });
    });
  };
  const addChoice = async (ask: ChoiceAsk) => {
    const v = await act({ op: "choice-add", option: at, name: ask.name, inName: ask.inName, lineIds: ask.lineIds });
    if (!v?.ok) return;
    setChoiceAsk(null);
    const made = (v.choices ?? []).find((c) => c.option === at && c.name.toLowerCase() === ask.name.toLowerCase());
    if (made) setChoiceOpen(made.key);
    onToast?.(`${ask.name} added`, made ? () => void act({ op: "choice-remove", key: made.key }) : undefined);
  };
  /* a choice changed: its name, then each alternative's, then its lines,
     then what's taken off, last first so the rest keep their places; each
     names the alternative as the page shows it, so an old copy is refused */
  const changeChoice = async (c: ChoiceView, ask: ChoiceAsk) => {
    const steps: Record<string, unknown>[] = [];
    if (ask.name !== c.name) steps.push({ op: "choice-name", key: c.key, name: ask.name });
    if (ask.inName !== c.alts[c.inPrice]!.name) steps.push({ op: "choice-name", key: c.key, alt: c.inPrice, altName: c.alts[c.inPrice]!.name, name: ask.inName });
    for (const o of ask.others) if (o.name != null && o.name !== o.was) steps.push({ op: "choice-name", key: c.key, alt: o.alt, altName: o.was, name: o.name });
    const had = all.filter((l) => l.optionIndex === c.option && l.choice === c.key).map((l) => l.id);
    if (had.length !== ask.lineIds.length || had.some((id) => !ask.lineIds.includes(id))) steps.push({ op: "choice-lines", key: c.key, lineIds: ask.lineIds });
    for (const o of [...ask.others].sort((x, y) => y.alt - x.alt)) if (o.name == null) steps.push({ op: "choice-alt-remove", key: c.key, alt: o.alt, altName: o.was });
    for (const step of steps) {
      const v = await act(step);
      if (!v?.ok) return;
    }
    setChoiceAsk(null);
    if (steps.length > 0) onToast?.(`${ask.name} saved`);
  };
  const removeChoice = async (c: ChoiceView) => {
    const v = await act({ op: "choice-remove", key: c.key });
    if (!v?.ok) return;
    setChoiceAsk(null);
    setChoiceOpen(null);
    onToast?.(`${c.name} taken off. The build keeps what was in the price`);
  };
  const addAlt = async (c: ChoiceView, name: string) => {
    const v = await act({ op: "choice-alt", key: c.key, name });
    if (!v?.ok) return;
    setAltAsk(null);
    const now = (v.choices ?? []).find((x) => x.key === c.key);
    const at2 = now ? now.alts.findIndex((a) => a.name === name) : -1;
    onToast?.(`${name} added to ${c.name}`, now && at2 >= 0 ? () => void act({ op: "choice-alt-remove", key: c.key, alt: at2, altName: name }) : undefined);
  };
  /* undefined: no dialog; null: a new choice; a choice gone meanwhile shuts it */
  const choiceAsked = !choiceAsk ? undefined : choiceAsk.key == null ? null : allChoices.find((c) => c.key === choiceAsk.key);
  const naming = altAsk ? (allChoices.find((c) => c.key === altAsk) ?? null) : null;

  /* Swap from To confirm: the line items up, its group open, its pick list */
  const [swapAsk, setSwapAsk] = useState<{ id: string; n: number } | null>(null);
  const swapOnLine = (l: QuoteLine) => {
    setPaper(false);
    setTab("lines");
    showGroups([groupKey(l)], true);
    setSwapAsk((was) => ({ id: l.id, n: (was?.n ?? 0) + 1 }));
  };

  /* a line nobody knows the price of, from To confirm: the line items up,
     its group open, then its cost box, in view and ready to type */
  const priceOnLine = (l: QuoteLine) => {
    pricing.current = `What one ${l.name} costs you`;
    setPaper(false);
    setTab("lines");
    showGroups([groupKey(l)], true);
    setPriceAsked((n) => n + 1);
  };
  useEffect(() => {
    const label = pricing.current;
    if (!label) return;
    const box = Array.from(document.querySelectorAll<HTMLInputElement>("input")).find((i) => i.getAttribute("aria-label") === label);
    if (!box) return;
    pricing.current = null;
    box.focus();
    box.scrollIntoView?.({ block: "center" });
  }, [priceAsked]);

  /* A VARIATION (Isaac, 2026-10-10): started from Update quote on an
     accepted quote, opened at once; approved, then accepted, on its own */
  const startVariation = async (what: string) => {
    setBusy(true);
    setNote(null);
    const v = await post({ op: "variation", what });
    setBusy(false);
    if (!v?.ok) return setNote(v?.reason ?? "That didn't save. Try again.");
    setUpdating(null);
    if (typeof v.opened === "number") setAt(v.opened);
    onPriced();
    if (fromScope) priceThem();
    setFromScope(false);
  };
  /* VERSION 2 (quote-versions.ts): Update quote on an approved quote nobody
     has accepted keeps it as it stood; the approval comes off */
  const startVersion = async (what: string) => {
    setBusy(true);
    setNote(null);
    const v = await post({ op: "version", what });
    setBusy(false);
    if (!v?.ok) return setNote(v?.reason ?? "That didn't save. Try again.");
    setUpdating(null);
    setPaper(false);
    onPriced();
    onToast?.(`Version ${version} kept. This is version ${version + 1}, to approve again`);
    if (fromScope) {
      into.current = version + 1;
      priceThem();
    }
    setFromScope(false);
  };
  const markVariation = async (op: "variation-approve" | "variation-accept", option: number, accepting: boolean) => {
    setBusy(true);
    setNote(null);
    const v = await post({ op, option });
    setBusy(false);
    if (!v?.ok) return setNote(v?.reason ?? "That didn't save. Try again.");
    onPriced();
    if (op === "variation-accept" && accepting) {
      onToast?.(v.onJob?.added ? "The variation's new work is on the job's task list, and its new parts on the materials list" : "The variation's new work is on the job's task list");
      /* accepted: its lines go to ServiceM8 on the original job (decision 21) */
      await sendVariation(option);
    }
  };
  /* AN ACCEPTED VARIATION TO SERVICEM8, as extra lines on the job (Isaac,
     2026-10-18, decision 21): pressed on accepting, and again from the rail
     while it hasn't all gone; what went is kept on the variation */
  const [variationSent, setVariationSent] = useState<{ option: number; error: string | null } | null>(null);
  const sendVariation = async (option: number) => {
    if (!sendVariationTo) return;
    const a = await sendVariationTo(option).catch((): VariationSendAnswer => ({ ok: false, error: "HeyTiff couldn't send that. Nothing went; try again." }));
    setVariationSent({ option, error: a.ok ? (a.failed[0] ?? null) : a.error });
    reload();
    if (a.ok && a.said) onToast?.(a.said);
  };

  const priced = price && price.ok && o ? o : null;
  const left = priced ? leftOn(priced).length > 0 : false;
  /* a variation: every figure the difference it makes to the accepted quote */
  const variation = (view?.variations ?? []).find((v) => v.option === at) ?? null;
  const base = variation?.of ?? 0;
  const baseOpt = variation && price && price.ok ? price.options[variation.of] : undefined;

  /* ── watching her build it, under the total (5.2, mock-up screen 2) ── */
  let building: ReactNode = null;
  if (plan && plan.parts.length > 0) {
    const theirs = (view?.lines ?? []).filter((l) => l.optionIndex === plan.option);
    const each = sellEachOf(price && price.ok ? price.options[plan.option] : undefined, theirs);
    const { parts, done } = buildProgress(plan.parts, theirs, (l) => Math.round((each.get(l.id) ?? 0) * l.qty));
    building = (
      <section className="qb" aria-label="Building the quote">
        <header>
          <b>Building the quote</b>
          <span>{`${done} of ${parts.length} ${parts.length === 1 ? "part" : "parts"} done`}</span>
        </header>
        <div className="qb-bar" aria-hidden="true">
          <i style={{ width: `${Math.round((done / parts.length) * 100)}%` }} />
        </div>
        <ol>
          {parts.map((p) => {
            /* "Downstairs units"; a system named for its group says it once */
            const name = !p.system || p.system.toLowerCase() === p.group.toLowerCase() ? p.group : `${p.system} ${p.group.charAt(0).toLowerCase()}${p.group.slice(1)}`;
            const small = p.state === "now" ? [p.detail, p.items ? `${p.items} ${p.items === 1 ? "item" : "items"} so far` : "Starting"].filter(Boolean).join(", ") : p.detail;
            return (
              <li key={`${p.system}|${p.group}`} className={p.state === "todo" ? undefined : p.state}>
                <i aria-hidden="true" />
                <span>
                  <b>{name}</b>
                  {small && <small>{small}</small>}
                </span>
                <em>{p.sellCents && p.state !== "todo" ? cents2(p.sellCents) : ""}</em>
              </li>
            );
          })}
        </ol>
      </section>
    );
  }

  /* what to look at before it goes: the non-Tiff half of the review (slice
     11.1) — what isn't known, what doesn't fit, and the profit */
  /** a thing to confirm; an estimate is confirmed from the list itself, and
      a line nobody knows the price of is priced on the line */
  type Check = { tone: "due" | "info" | "ok"; text: string; confirm?: QuoteLine; price?: QuoteLine; keep?: QuoteLine };
  const variationOptions = new Set((view?.variations ?? []).map((v) => v.option));
  const twinsFor = (l: QuoteLine) => (variationOptions.has(l.optionIndex) ? [] : twinsOf(l, all, variationOptions));
  const checksFor = (i: number): Check[] => {
    const mine = all.filter((l) => l.optionIndex === i);
    const oi = price && price.ok ? price.options[i] : undefined;
    const assumed = mine.filter((l) => l.source === "assumed");
    const task = view?.tasks?.[i];
    return [
      ...mine.filter((l) => l.source === "unknown" && l.costCents <= 0 && l.sellCents == null).map((l) => ({ tone: "due" as const, text: `${l.name}: not known yet`, price: l })),
      ...mine.filter((l) => l.estimate).map((l) => ({ tone: "due" as const, text: `${l.name}: ${l.why || "an estimate"}`, confirm: l })),
      /* a line that doesn't fit, unless a person kept it as it is (Isaac, 27 November 2026: "Keep the line") */
      ...mine
        .filter((l) => (view?.fits ?? []).some((f) => f.key === l.id && f.state === "misfit") && !fitKept(view?.keptFits, l))
        .map((l) => ({ tone: "due" as const, text: `${l.name}: ${(view?.fits ?? []).find((f) => f.key === l.id)!.why}`, keep: l })),
      ...(oi?.build.loadingNeedsReason ? [{ tone: "due" as const, text: "The loading isn't on the price until it says why" }] : []),
      ...(assumed.length > 0 ? [{ tone: "info" as const, text: `${assumed.length} ${assumed.length === 1 ? "line" : "lines"} assumed` }] : []),
      ...(task ? [{ tone: "info" as const, text: `Your task hours make it ${task.hours} h for ${task.words}; the quote has ${task.quoted} h` }] : []),
      /* the card says the open option's profit; the proposal's review says every option's */
      ...(paper && oi?.profit ? [{ tone: oi.profit.short ? ("due" as const) : ("ok" as const), text: `Profit ${oi.profit.pct}%${oi.profit.targetPct != null ? `, target ${oi.profit.targetPct}%` : ""}` }] : []),
    ];
  };
  /* on the proposal, every option is reviewed before it's approved; on the
     lines, the option open */
  const quoteOptions = Array.from({ length: options }, (_, i) => i).filter((i) => !(view?.variations ?? []).some((v) => v.option === i));
  /* her questions are the conversation's, and the paper stands in its
     place: the review says how many she's still waiting on */
  const hersOpen: Check[] =
    paper && chat && asked > 0 ? [{ tone: "due", text: asked === 1 ? "Tiff's question: not answered yet" : `Tiff's ${asked} questions: not answered yet` }] : [];
  const checks: Check[] = [
    ...hersOpen,
    ...(paper && !variation
      ? quoteOptions.map((i) => checksFor(i).map((c) => (quoteOptions.length > 1 ? { ...c, text: `Option ${i + 1}: ${c.text}` } : c))).flat()
      : checksFor(at)),
  ];
  const confirmTitle = paper ? "Before you approve" : "To confirm";

  /* what the page has to confirm: under Tiff's questions at the foot of the
     conversation, or in the rail where there is none */
  const confirm =
    checks.length > 0 ? (
      <ul className="ql-checks" aria-label={confirmTitle}>
        {checks.map((c, i) => (
          <li key={i} className={c.tone}>
            <i aria-hidden="true" />
            <span>{c.text}</span>
            {c.price && !paper && money && (
              /* priced, swapped for one from the book, or taken off (3054) */
              <span className="ql-chkacts">
                <Button size={32} onClick={() => priceOnLine(c.price!)}>
                  Price it
                </Button>
                <Button size={32} disabled={busy} onClick={() => swapOnLine(c.price!)}>
                  Swap
                </Button>
                <RemoveLine line={c.price} twins={twinsFor(c.price)} busy={busy} onRemove={(ls) => void removeLines(ls)} />
              </span>
            )}
            {/* a line right on purpose, kept as it is until it changes, with Undo */}
            {c.keep && (
              <span className="ql-chkacts">
                <Button size={32} disabled={busy} onClick={() => void keepLine(c.keep!)}>
                  Keep the line
                </Button>
              </span>
            )}
            {/* confirming an estimate confirms its price: the route takes
                it out of a change from someone who doesn't see money */}
            {c.confirm && money && (
              <span className="ql-chkacts">
                <button
                  type="button"
                  className="pbtn ghost sm"
                  disabled={busy}
                  onClick={() => void act({ op: "change", id: c.confirm!.id, version: c.confirm!.version, patch: { estimate: false }, why: "Confirmed the estimate" })}
                >
                  Confirm
                </button>
              </span>
            )}
          </li>
        ))}
      </ul>
    ) : null;

  /* every option and its total, to pick from: the rail's rows, and on the
     quote's own tab the Breakdown's slider and the panel's quiet word */
  const optionRows = Array.from({ length: options }, (_, i) => {
    const v = (view?.variations ?? []).find((x) => x.option === i);
    const mine = price && price.ok ? price.options[i] : undefined;
    const of = v && price && price.ok ? price.options[v.of] : undefined;
    return {
      option: i,
      on: i === at,
      name: v ? `Variation ${v.n}` : `Option ${i + 1}`,
      line: v ? v.what : (view?.optionNames?.[i] ?? ""),
      total: !money ? null : !mine ? "–" : v && of ? signed(mine.build.exGstCents - of.build.exGstCents) : cents2(mine.build.exGstCents),
    };
  });

  /* the option as it's built, in its choices' words: "As built: 14 kW, double slots" */
  const asBuilt = variation ? "" : asBuiltWords(choicesHere, at);
  const range = money && !variation && !paper && choicesHere.length > 0 && price && price.ok ? price.choices?.ranges[at] : undefined;

  /* the card's figures, for the option open */
  const contingencyHours = (b: { contingency: { hours: number } | null } | undefined) => b?.contingency?.hours ?? 0;
  /* one white card the panel's width; on the Proposal, the total alone */
  const card = !money ? null : (
    <QuoteTotal
      price={price}
      option={priced ?? undefined}
      optionLabel={
        options > 1 ? (
          <>
            <OptionPick rows={optionRows} onPick={setAt} pick={paper || !linesUp} />
            {asBuilt && <span>{`, as built: ${asBuilt}`}</span>}
          </>
        ) : asBuilt ? (
          `As built: ${asBuilt}`
        ) : null
      }
      left={left}
      hours={hoursIn(all, at, contingencyHours(o?.build))}
      variation={variation && baseOpt ? { n: variation.n, of: baseOpt, hours: hoursIn(all, base, contingencyHours(baseOpt.build)) } : null}
      building={building}
      parts={!paper}
    />
  );

  /* TIFF'S CHECK (review.ts): where it's left the quote, and the finding
     she's on shown at its spot beside the panel */
  const rstep = money && view?.reviewStamp ? reviewStep(view.review ?? null, view.reviewStamp) : null;
  /* the check put away, for the quote as it stands: advice, not a gate */
  const [ignored, setIgnored] = useState<string | null>(null);
  const walking = rstep?.step === "walk" ? rstep.at : null;

  const lineItems = (
    <QuoteLineItems
      job={job}
      view={view}
      price={price}
      at={at}
      onOption={setAt}
      options={options}
      money={money}
      busy={busy}
      open={openGroups}
      onGroups={showGroups}
      act={act}
      onCompared={() => {
        reload();
        onPriced();
      }}
      onOpenVersion={(n) => {
        setViewing(n);
        setPaper(true);
      }}
      onRemove={(ls) => void removeLines(ls)}
      swapAsk={swapAsk}
      optionRows={optionRows}
      designStand={join && join.option === at ? join.lines : null}
      designSent={!!join?.sent}
      designMoney={join?.changes?.lines ?? null}
      spot={walking && walking.tab === "breakdown" ? walking.lineIds : []}
      choices={
        money && !variation ? (
          <ChoicesCard
            choices={choicesHere}
            diffs={price && price.ok ? (price.choices?.diffs ?? null) : null}
            busy={busy}
            open={choiceOpen}
            onOpen={setChoiceOpen}
            onPick={(c, alt) => void pickAlt(c, alt)}
            onAdd={() => (setNote(null), setChoiceAsk({ key: null }))}
            onAddAlt={(c) => (setNote(null), setAltAsk(c.key))}
            onChange={(c) => (setNote(null), setChoiceAsk({ key: c.key }))}
          />
        ) : null
      }
    />
  );

  /* THE PROPOSAL'S OWN CHOICES, in the panel beside it: how the customer
     picks, the payment stages and the notes, each a row that opens its
     editor on the paper */
  const words = view?.proposal ?? proposalOf({});
  const notesOn = (view?.noteLibrary ?? []).filter((n) => n.always || words.notes.includes(n.key)).length;
  const askPaper = (block: "choice" | "payment" | "notes") => setPaperAsk((was) => ({ block, n: (was?.n ?? 0) + 1 }));
  const paperRow = (block: "choice" | "payment" | "notes", name: string, word: string) => (
    <button type="button" className="qx-row" disabled={busy} onClick={() => askPaper(block)}>
      <b>{name}</b>
      <span className="qx-r">{word}</span>
      <span className="qx-ch" aria-hidden="true">
        <Icon name="chevR" size={16} />
      </span>
    </button>
  );
  const proposalRows =
    paper && !shown && !variation ? (
      <section className="qx-sec" aria-label="The proposal's choices">
        <h2 className="qx-head">The proposal</h2>
        <div className="qx-card qx-rows">
          {/* one option with its own choices: those are what the customer picks, and the row brings them into view */}
          {paperRow("choice", "Customer picks", options === 1 && allChoices.some((c) => c.option === 0) ? "Their choices" : words.choice === "any" ? "Any they want" : "One option")}
          {/* THE PRICE, BROKEN DOWN (Isaac, 30 November 2026, on 3569: "Client
              wants a breakdown of quote", then "1" to
              https://claude.ai/artifact/FigfyefNeEEcHLGPrm1zso): off until
              it's turned on, and then the paper and ServiceM8 have its rows */}
          <div className="qx-row">
            <b>Price breakdown</b>
            <Switch
              checked={words.breakdown}
              label={words.breakdown ? "Shown" : "Not shown"}
              disabled={busy}
              onChange={(on) => void act({ op: "proposal", patch: { breakdown: on } }).then((v) => v?.ok && setSavedAt(new Date().toISOString()))}
            />
          </div>
          {/* THE KIND OF JOB, ONE OF THREE (Isaac, 29 November 2026: "payment
              terms comes up a lot. should this be a switch to select at
              proposal stage?", then "Yes, build it" to
              https://claude.ai/artifact/XzPYLgWcva3u3qgKyymqUp): Tiff picks it
              as she writes, one press here changes it, and the stages follow
              from Templates */}
          <div className="qx-row qx-pay">
            <b>Payment</b>
            <div className="qx-seg" role="radiogroup" aria-label="Payment">
              {PAYMENT_PRESET_KEYS.map((k) => (
                <button
                  key={k}
                  type="button"
                  role="radio"
                  aria-checked={words.payment.preset === k}
                  className={words.payment.preset === k ? "on" : undefined}
                  disabled={busy}
                  onClick={() => {
                    if (words.payment.preset !== k) void act({ op: "proposal", patch: { payment: { preset: k } } }).then((v) => v?.ok && setSavedAt(new Date().toISOString()));
                  }}
                >
                  {(view?.paymentTerms ?? PAYMENT_PRESETS)[k]?.label ?? PAYMENT_PRESETS[k].label}
                </button>
              ))}
            </div>
          </div>
          {paperRow("notes", "Notes", notesOn === 0 ? "None" : `${notesOn} ${notesOn === 1 ? "note" : "notes"}`)}
        </div>
      </section>
    ) : null;

  /* what's left before Approve can be pressed, said once under it (layout
     B, 21 October 2026): her questions still open, and what's left to
     price; a variation is priced as the difference, and may add no labour */
  const toPrice = !priced ? 0 : variation ? priced.unpriced.length : leftOn(priced).length;
  const ready = !!priced && lines.length > 0 && toPrice === 0 && toAnswer === 0;
  const why = [
    toAnswer > 0 ? `${toAnswer} ${toAnswer === 1 ? "question" : "questions"} to answer` : "",
    price && !price.ok ? "Set Quoting to price it" : lines.length === 0 ? "Nothing on this option yet" : toPrice > 0 ? `${toPrice} ${toPrice === 1 ? "line" : "lines"} to price` : "",
  ]
    .filter(Boolean)
    .join(", ");

  /* the approved quote to ServiceM8, pinned under Approve, while nobody has
     accepted it; once it went for real, Sent and its day */
  const sentAt = sentForReal ? (view?.sent?.at ?? null) : null;
  /* the ServiceM8 card at the panel's foot (quote-rail.tsx Sm8Card): the
     approved quote's send as a quote until an option is accepted, then the
     accepted one's as a work order; a variation sends its own lines */
  const sm8Frame = ({ slot, details }: Sm8Parts) => (
    <Sm8Card
      sm8={sm8}
      href={sm8JobUrl(job)}
      ours={sentAt ? { at: sentAt, value: money && options === 1 && o ? `${cents2(o.build.incGstCents)} inc GST` : null } : null}
      onOpenPaper={onOpenPaper}
      slot={slot}
      details={details}
    />
  );
  const quoteSend = money && accepted.length === 0 && view?.approved && !variation && sendQuote;
  const sm8Card = money && accepted.length > 0 && !variation && send ? send(sm8Frame) : quoteSend ? quoteSend(reload, sentAt, sm8Frame) : sm8Frame({ slot: null, details: null });

  /* the quote's buttons, pinned at the rail's foot: the paper, and the next
     step. Approve quote is the main one (layout B) */
  const pdfHref = money && view?.approved && !variation ? `/api/workboard/quote-pdf?job=${encodeURIComponent(job)}` : null;
  /* the job's photos with an address, for the bar's Add a photo */
  const barPhotos: BarPhoto[] = (photos ?? []).flatMap((m) => (m.kind === "photo" && m.url ? [{ id: m.remoteId, url: m.url, name: m.name }] : []));
  const acceptable = !!view?.approved || accepted.length > 0;
  /* the design changed since it was sent: Update quote takes it (design-units.ts) */
  const designSince = !!join?.sent && (join.changes?.count ?? 0) > 0;
  /* once something's landed since it was sent, the rail's own Update
     quote, with it written in, is the one */
  const updateOffered = (accepted.length > 0 || !!view?.approved) && !variation && !(chat && after && added.length > 0);
  const acceptWords = options > 1 ? `Manually accept option ${at + 1}` : "Manually accept";

  /* the panel's foot is one button; the rest go to the head's Actions
     (Isaac, 21 November 2026: "Yes, one button") */
  const moved =
    tiff !== null
      ? panelFoot({
          money,
          lines: all.length,
          kept: !!shown,
          variation,
          approved: view?.approved ?? false,
          sending: !!quoteSend && !sentAt,
          acceptable,
          accepted: accepted.includes(at),
          update: updateOffered,
          paper,
          updateFirst: designSince,
        }).moved
      : [];
  /* the owner's Manually decline, once it's gone to the customer and while ServiceM8 has it as a Quote */
  const declinable = !!view?.owner && money && !!view.sm8Job && !variation && !shown && !declined && quoteNow && (sentForReal || accepted.length > 0);
  /* accepted, it's in the head's Actions with Update quote, not at the foot */
  const movedAll: Moved[] = declinable && accepted.includes(at) ? [...moved, "decline"] : moved;
  const movedLabel: Record<Moved, string> = { accept: acceptWords, update: "Update quote", decline: "Manually decline" };
  /* Customer accepted, from the head, says what it accepts where the option has choices */
  const movedHint: Partial<Record<Moved, string>> = asBuilt ? { accept: `As built: ${asBuilt}` } : {};
  const moveAct = useRef<(key: string) => void>(() => undefined);
  useEffect(() => {
    moveAct.current = (key) => {
      if (key === "accept") void (declined ? reopen(true) : accept());
      if (key === "update") setUpdating("");
      if (key === "decline") setDeclining(true);
    };
  });

  /* where it's up to, and no title: the proposal's title is written to the
     customer ("Air conditioning for your apartment…"), and the head beside
     the client's name says plain facts (Isaac, 20 November 2026, bug 57) */
  const stageKey = stage ? `${stage.word}|${stage.settle}|${movedAll.join(",")}|${acceptWords}|${asBuilt}` : "";
  const tellStage = useEffectEvent(() =>
    onStage?.(
      stage
        ? {
            ...stage,
            undo: null,
            actions: movedAll.map((k) => ({ key: k, label: movedLabel[k], ...(movedHint[k] ? { hint: movedHint[k] } : {}) })),
            act: (key) => moveAct.current(key),
          }
        : null,
    ),
  );
  useEffect(() => {
    tellStage();
  }, [stageKey]);

  const runCheck = async () => {
    setChecking(true);
    await act({ op: "review" });
    setChecking(false);
  };
  const answerFinding = (id: string, pick: number | "keep", reason: string) => {
    /* Wait for it (an ask still open on the job): the check is put away and
       the quote held back, the ask left open for the next look */
    const f = view?.review?.findings.find((x) => x.id === id);
    if (typeof pick === "number" && f?.answers[pick]?.fix === WAIT_FIX) {
      setIgnored(view?.reviewStamp ?? null);
      return;
    }
    void act({ op: "review-answer", id, pick, reason });
  };

  const sendFixes = async () => {
    const v = await act({ op: "review-fix" });
    if (v?.ok && v.fixes) {
      setSay({ id: (say?.id ?? 0) + 1, text: v.fixes });
      setPaper(false);
      setViewing(null);
      setTab("chat");
    }
  };
  /* the page beside the card shows what the finding is about: the paper
     for its words, Breakdown for its lines, on its option */
  const walkingId = walking?.id ?? null;
  if (walking && walkingId !== spotShown) {
    /* once each finding, as it comes up: set while drawing, as the paper's
       own asked-for block is (lines-proposal-paper.tsx) */
    setSpotShown(walkingId);
    if (walking.option !== null && walking.option < options) setAt(walking.option);
    setViewing(null);
    setPaper(walking.tab === "proposal");
    if (walking.tab === "breakdown") setTab("lines");
  }
  const walkCard =
    walking && rstep?.step === "walk" && view?.review && ignored !== view.reviewStamp ? (
      <ReviewWalk review={view.review} at={walking} n={rstep.n} of={rstep.of} busy={busy || checking} onAnswer={answerFinding} onIgnore={() => setIgnored(view.reviewStamp ?? null)} />
    ) : null;

  const actions =
    tiff === null ? null : (
      <QuoteActions
        money={money}
        lines={all.length}
        busy={busy}
        paper={paper}
        kept={!!shown}
        variation={variation}
        approved={view?.approved ?? false}
        ready={ready}
        why={why}
        asked={toAnswer}
        /* to her questions: Settle, over Build */
        onAnswer={
          chat
            ? () => {
                setPaper(false);
                setViewing(null);
                setTab("chat");
                setSettleAsk((n) => n + 1);
              }
            : undefined
        }
        sending={!!quoteSend && !sentAt}
        /* the client can say yes once it's approved, or on another option */
        acceptable={acceptable}
        update={updateOffered}
        updateFirst={designSince}
        options={options}
        at={at}
        accepted={accepted.includes(at)}
        asBuilt={asBuilt}
        onApprove={() => void (variation ? markVariation("variation-approve", variation.option, true) : act({ op: "approve" }))}
        onUpdate={() => setUpdating("")}
        onAccept={() => void (variation ? markVariation("variation-accept", variation.option, !variation.acceptedAt) : declined ? reopen(true) : accept())}
        /* the owner's, once it's gone to the customer and while ServiceM8 has it as a Quote */
        onDecline={declinable ? () => setDeclining(true) : undefined}
        review={rstep}
        checking={checking}
        walk={walkCard}
        onCheck={() => void runCheck()}
        onFix={() => void sendFixes()}
      />
    );

  return (
    <>
      {tiff !== null && (
        /* the three tabs over the quote, All ex GST at their right, as the phone's */
        <div className="qc-views qc-views--tabs">
          <SectionTabs
            items={tabsOffered}
            current={tabOn}
            ariaLabel="The quote"
            idPrefix="qc-tab"
            onGo={(k) => {
              if (k === "proposal") return setPaper(true);
              setPaper(false);
              setViewing(null);
              if (k === "breakdown") return setTab("lines");
              setTab("chat");
            }}
          />
          {money && <span className="qc-gst">All ex GST</span>}
        </div>
      )}
      <div className="qc-body">
        <div className="qc-main">
          {note && <p className="wb2-sherr qc-note">{note}</p>}
          {/* mounted whatever is up: her work lands, and the page learns
              whether she's on, from here */}
          <TiffPanel
            job={job}
            hidden={paper || tab !== "chat"}
            start={start}
            onStatus={setTiff}
            onOpen={setAsked}
            onPlan={setPlan}
            settle={settleAsk}
            joins={money ? (join?.asks ?? []) : []}
            onJoin={async (id, i) => {
              const r = await answerJoin(id, i);
              if (!r.ok) setNote(r.reason ?? "That didn't save. Try again.");
              return r.ok;
            }}
            say={say}
            onSaid={() => {
              takeOff(
                added.map((a) => a.text),
                into.current,
              );
              into.current = null;
            }}
            onChanged={() => {
              reload();
              onPriced();
            }}
          />
          {paper ? (
            <div className="hd-face qp-face ql-face qc-fill">
              {/* the bar over the page, as a document's (format-bar.tsx): the
                  page saves itself as you type on it and says so at its end,
                  then Share, over the page it shares (Isaac, 21 November
                  2026: "share could be in proposal view?") */}
              {!shown && !variation && (
                <FormatBar photos={barPhotos}>
                  {(busy || savedAt) && (
                    <span role="status">
                      <StateWord tone="info">{busy ? "Saving" : `Saved, ${fmtAuTime(new Date(savedAt!))}`}</StateWord>
                    </span>
                  )}
                  {pdfHref && <Share pdf={pdfHref} size={32} />}
                </FormatBar>
              )}
              <div className="lp-desk">
                {shown ? (
                  <VersionPaper version={shown} jobNumber={meta?.jobNumber ?? null} client={meta?.client ?? null} />
                ) : variation && priced && baseOpt ? (
                  <VariationPaper
                    n={variation.n}
                    what={variation.what}
                    startedAt={variation.startedAt}
                    jobNumber={meta?.jobNumber ?? null}
                    client={meta?.client ?? null}
                    acceptedExCents={baseOpt.build.exGstCents}
                    newExCents={priced.build.exGstCents}
                    newIncCents={priced.build.incGstCents}
                    changes={{
                      added: lines.filter((l) => againstFirst(l, all, base) === "added").map((l) => l.name),
                      changed: lines.filter((l) => againstFirst(l, all, base) === "changed").map((l) => l.name),
                      removed: missingFromFirst(at, all, base).map((l) => l.name),
                    }}
                  />
                ) : (
                  <LinesProposalPaper
                    proposal={view?.proposal ?? null}
                    /* the quote's own options: a variation is its own paper */
                    lines={all.filter((l) => !(view?.variations ?? []).some((v) => v.option === l.optionIndex))}
                    coolKw={view?.coolKw ?? null}
                    price={price}
                    choices={view?.choices ?? null}
                    optionNames={view?.optionNames ?? []}
                    noteLibrary={view?.noteLibrary ?? []}
                    paymentTerms={view?.paymentTerms ?? null}
                    title={meta?.title ?? "Quote"}
                    client={meta?.client ?? null}
                    site={meta?.site ?? null}
                    jobNumber={meta?.jobNumber ?? null}
                    preparedBy={view?.preparedBy ?? null}
                    busy={busy}
                    editAsk={paperAsk}
                    spot={walking && walking.tab === "proposal" ? walking.block || null : null}
                    qualifications={qualificationsOf(view?.review ?? null)}
                    photos={photos && photos.map((m) => ({ id: m.remoteId, url: m.url }))}
                    onSave={(patch) => void act({ op: "proposal", patch }).then((v) => v?.ok && setSavedAt(new Date().toISOString()))}
                  />
                )}
              </div>
            </div>
          ) : (
            linesUp && (
              <div className="qc-lines">
                {!chat && money && join && join.asks.length > 0 && (
                  <JoinCard
                    asks={join.asks}
                    busy={busy}
                    onPick={(id, i) => {
                      setBusy(true);
                      void answerJoin(id, i).then((r) => {
                        setBusy(false);
                        if (!r.ok) setNote(r.reason ?? "That didn't save. Try again.");
                      });
                    }}
                  />
                )}
                <div className="hd-face qp-face ql-face">{lineItems}</div>
              </div>
            )
          )}
        </div>
        {/* UPDATE QUOTE (the old-modals mock, 27 October 2026): the v2
            Dialog, portalled to the body so it darkens the whole page */}
        <Dialog
          open={updating != null}
          heading="Update the quote"
          width={560}
          onClose={() => {
            setUpdating(null);
            setFromScope(false);
          }}
          foot={
            <>
              <Button
                kind="quiet"
                disabled={busy}
                onClick={() => {
                  setUpdating(null);
                  setFromScope(false);
                }}
              >
                Cancel
              </Button>
              {accepted.length > 0 ? (
                <Button kind="main" disabled={busy || !updating?.trim()} onClick={() => void startVariation((updating ?? "").trim())}>
                  {`Start variation ${(view?.variations ?? []).reduce((m, v) => Math.max(m, v.n), 0) + 1}`}
                </Button>
              ) : (
                <Button kind="main" disabled={busy || !updating?.trim()} onClick={() => void startVersion((updating ?? "").trim())}>
                  {`Start version ${version + 1}`}
                </Button>
              )}
            </>
          }
        >
          <div className="ql-vbody">
            <p>
              {/* two short sentences, in the steps' own names (Isaac, 20
                  November 2026, on Update quote: "wording is weird") */}
              {accepted.length > 0
                ? `${options > 1 ? `Option ${(accepted[0] ?? 0) + 1}` : "The quote"} is accepted and stays as it is. This starts a variation, priced as the difference, which ${sentTo(meta?.client)} accepts on its own.`
                : gone?.quoted
                  ? `Version ${version} went to ${sentTo(meta?.client)} on ${gone.quoted.on} and stays as it was sent. Version ${version + 1} starts from it and goes out through Mark ready to send and Send to ServiceM8.`
                  : `Version ${version} is marked ready to send and stays as it stands. Version ${version + 1} starts from it and goes out through Mark ready to send and Send to ServiceM8.`}
            </p>
            <Field label="What to change">
              <NoteToken as="field" className="ql-vwhat" label="what's changing" offer={false} rows={3} value={updating ?? ""} disabled={busy} box={{ "data-autofocus": true }} onChange={setUpdating} />
            </Field>
          </div>
        </Dialog>
        {/* a choice made or changed, and an alternative named (quote-choices.tsx) */}
        {choiceAsked !== undefined && (
          <ChoiceDialog
            key={choiceAsk?.key ?? "new"}
            choice={choiceAsked}
            lines={lines}
            busy={busy}
            onClose={() => setChoiceAsk(null)}
            onSave={(ask) => void (choiceAsked ? changeChoice(choiceAsked, ask) : addChoice(ask))}
            onRemove={choiceAsked ? () => void removeChoice(choiceAsked) : undefined}
            error={note}
          />
        )}
        {naming && <AltDialog key={naming.key} choice={naming} busy={busy} onClose={() => setAltAsk(null)} onSave={(name) => void addAlt(naming, name)} error={note} />}
        {/* Manually decline asks first; Undo puts it back, so nothing is lost and the button is blue */}
        {declining && (
          <ConfirmDialog heading="Decline the quote?" confirm="Decline quote" cancel="Keep it" danger={false} busy={busy} onConfirm={() => void decline()} onClose={() => setDeclining(false)}>
            <p>The job goes to Unsuccessful in ServiceM8. Undo puts it back to Quote.</p>
          </ConfirmDialog>
        )}
        {/* the panel stands beside Build, Breakdown and the Proposal (Isaac,
            21 November 2026, "Build all three" to the mock) */}
        <QuoteRail
          yes={
            money && accepted.length > 0 && !variation && !declined ? (
              <AcceptedLine
                option={options > 1 ? `Option ${(accepted[0] ?? 0) + 1}` : null}
                at={view?.acceptedMark?.at ?? null}
                busy={busy}
                onUndo={yesUndoable && !shown ? () => void accept() : undefined}
              />
            ) : null
          }
          proposal={proposalRows}
          progress={
            <WhereUpTo
              steps={steps}
              /* the customer's yes is said once, pinned over the panel */
              said={money && accepted.length > 0 && !variation && !declined}
              /* declined in ServiceM8: Status · Declined, and the owner's Undo */
              declined={declined ? { onUndo: view?.owner && money && view.sm8Job ? () => void reopen(false) : undefined } : undefined}
              busy={busy}
            >
              {tiff !== null ? confirm : null}
            </WhereUpTo>
          }
          added={
            chat ? (
              <AddedRows
                items={added}
                since={after ? (gone?.quoted ? "sent" : "accepted") : "priced"}
                onLeave={(text) => takeOff([text])}
                onPrice={after ? updateFromScope : priceThem}
              />
            ) : null
          }
          design={
            /* nothing drawn and the customer's said yes: the empty Design step is put away */
            designs && design && !(accepted.length > 0 && designs.length === 0) ? (
              <QuoteDesign job={job} designs={designs} state={design} busy={busy} onSkip={(skip) => void act({ op: "design", skip })} />
            ) : null
          }
          actions={actions}
          card={card}
          range={range ? <ChoiceRange lowCents={range.lowCents} highCents={range.highCents} /> : null}
          building={building}
          send={
            <>
              {money && variation && (
                <VariationSm8
                  variation={variation}
                  error={variationSent?.option === variation.option ? variationSent.error : null}
                  onSend={() => sendVariation(variation.option)}
                />
              )}
            </>
          }
          sm8={sm8Card}
        />
      </div>
    </>
  );
}
