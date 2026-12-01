"use client";

import { useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/parts/button";
import { Dialog } from "@/components/parts/dialog";
import { Menu } from "@/components/parts/menu";
import { stepPassed, type QuoteStep } from "@/lib/quotes/quote-steps";
import { RollingFigure } from "@/components/parts/rolling-figure";
import { StateWord } from "@/components/parts/state";
import { Icon } from "@/components/shell/icon";
import { auDayOf, fmtAuWeekdayDayMonth } from "@/lib/au-dates";
import { unsetWords } from "@/lib/quotes/build-settings";
import type { OptionPrice, QuotePrice } from "@/lib/quotes/quote-price-server";
import { cents2, labourOf, quoteParts, unitsOf } from "@/lib/quotes/quote-sum";
import type { JobMediaItem } from "@/lib/workboard/job-media";
import { DocRow } from "../board/job-documents-face";
import type { Sm8Quote } from "./sm8-quote-of";

/* THE PANEL beside Build, Breakdown and the Proposal, on its own scroll:
   the total, the Proposal's own rows while it's up, where it's up to with
   what's to confirm inside it, what's landed since it was priced, the Design
   step to someone with the Studio (quote-design.tsx). Pinned over it, the
   customer's yes once it's marked (AcceptedLine); pinned at its foot, the
   ServiceM8 card and the one next step (quote-actions.tsx), so neither
   ever scrolls away. */

/** a variation's figures: the difference it makes */
export const signed = (c: number) => `${c > 0 ? "+" : c < 0 ? "−" : ""}${cents2(Math.abs(c))}`;

/* ── THE PANEL, AS AN IPHONE'S SCREEN (Isaac, 20 November 2026, on the
   quote's own tab: "and the right panel is on an iphone", then "make total
   spread across full width", "B but better", and "Build all three" to
   https://claude.ai/artifact/EAB8Y8FsbnPbcuBXKDhT93). On the soft ground,
   white cards the panel's width: the total and its parts as rows with every
   figure in one column, then where the quote is up to as rows, and the one
   next step at the foot. ── */

const hoursWords = (h: number) => `${Math.round(h * 100) / 100} ${Math.round(h * 100) / 100 === 1 ? "hour" : "hours"}`;

/** THE TOTAL, one white card the panel's width: which option, Total ex GST
    with the screen's one big figure on its right, Inc GST under it, then
    Units (only where there are any), Materials, Labour and the profit in
    that, each a row, every figure in the one column. No dots and no bar.
    The profit says nothing against the target unless it's under it. On the
    Proposal the card is the total alone (`parts` off). A variation's figures
    are the difference it makes. */
export function QuoteTotal({
  price,
  option,
  optionLabel,
  left,
  hours,
  variation,
  building,
  parts: withParts = true,
}: {
  price: QuotePrice | null | undefined;
  option: OptionPrice | undefined;
  /** "Option 2", or the way to pick another; nothing for a quote with one */
  optionLabel: ReactNode;
  left: boolean;
  hours: number;
  variation: { n: number; of: OptionPrice; hours: number } | null;
  building: ReactNode;
  parts?: boolean;
}) {
  const unset = !!price && !price.ok;
  const b = option?.build;
  const top = (name: string, figure: ReactNode, underName: string, underFigure: ReactNode) => (
    <div className="qx-top">
      {optionLabel && <div className="qx-opt">{optionLabel}</div>}
      <div className="qx-r1">
        <b>{name}</b>
        <strong>{figure}</strong>
      </div>
      {(underName || underFigure) && (
        <div className="qx-r2">
          <span>{underName}</span>
          <span>{underFigure}</span>
        </div>
      )}
    </div>
  );
  const line = (key: string, name: string, figure: ReactNode, tone?: "good" | "look") => (
    <div key={key} className="qx-line">
      <span>{name}</span>
      <b className={tone}>{figure}</b>
    </div>
  );

  if (b && variation) {
    const was = variation.of.build;
    const dh = Math.round((hours - variation.hours) * 100) / 100;
    const rows = [
      { key: "units", label: "Units", cents: unitsOf(b) - unitsOf(was) },
      { key: "materials", label: "Materials", cents: b.exGstCents - unitsOf(b) - labourOf(b) - (was.exGstCents - unitsOf(was) - labourOf(was)) },
      { key: "labour", label: dh === 0 ? "Labour" : `Labour, ${dh > 0 ? "+" : "−"}${hoursWords(Math.abs(dh))}`, cents: labourOf(b) - labourOf(was) },
    ].filter((r) => r.key !== "units" || r.cents !== 0);
    const ex = b.exGstCents - was.exGstCents;
    const profit = option?.profit && variation.of.profit ? option.profit.profitCents - variation.of.profit.profitCents : null;
    return (
      <div className="qx-card qx-tot">
        {top(`Variation ${variation.n}, ex GST`, <RollingFigure value={signed(ex)} />, "New total", <RollingFigure value={cents2(b.exGstCents)} />)}
        {building}
        {withParts && rows.map((r) => line(r.key, r.label, <RollingFigure value={signed(r.cents)} />))}
        {withParts && profit != null && line("profit", left ? "Profit so far" : ex !== 0 ? `Profit in that, ${Math.round((profit / ex) * 1000) / 10}%` : "Profit in that", <RollingFigure value={signed(profit)} />)}
      </div>
    );
  }

  const rows = b ? quoteParts(b, hours).filter((r) => r.key !== "units" || r.cents !== 0) : [];
  const profit = option?.profit ?? null;
  /* under the target, and only then: how far, and what would meet it. Over
     or at it the figure is green and says so by itself */
  const tone = !profit || profit.targetPct == null || left ? undefined : profit.short ? ("look" as const) : ("good" as const);
  const under = profit && !left && profit.targetPct != null && profit.short ? `Under your ${profit.targetPct}% target by ${cents2(profit.short.cents)}. ${cents2(profit.short.priceCents)} ex GST would meet it` : null;
  return (
    <div className="qx-card qx-tot">
      {unset
        ? top("Price", <span className="qc-wait">Not set</span>, price && !price.ok ? unsetWords(price.unset) : "", null)
        : top(`Total ex GST${left ? ", so far" : ""}`, b ? <RollingFigure value={cents2(b.exGstCents)} /> : "–", b ? "Inc GST" : "", b ? <RollingFigure value={cents2(b.incGstCents)} /> : null)}
      {building}
      {withParts && b && (
        <>
          {rows.map((r) => line(r.key, r.key === "labour" ? (hours > 0 ? `Labour, ${hoursWords(hours)}` : "Labour") : r.label, <RollingFigure value={cents2(r.cents)} />))}
          {profit && line("profit", `Profit ${left ? "so far" : "in that"}, ${profit.pct}%`, <RollingFigure value={cents2(profit.profitCents)} />, tone)}
          {under && (
            <div className="qx-under">
              <StateWord tone="look">{under}</StateWord>
            </div>
          )}
        </>
      )}
    </div>
  );
}

/** WITH THE CUSTOMER'S CHOICES (Isaac, 29 November 2026: "Yes, build it"):
    under the total, the lowest and the highest the quote could come to ex
    GST over the option's choices, each a row, the figures in the column.
    Only where the option has choices. */
export function ChoiceRange({ lowCents, highCents }: { lowCents: number; highCents: number }) {
  return (
    <section className="qx-sec" aria-label="With the customer's choices">
      <h2 className="qx-head">With the customer&rsquo;s choices</h2>
      <div className="qx-card qx-range">
        <div className="qx-line">
          <span>Lowest</span>
          <b>
            <RollingFigure value={cents2(lowCents)} />
          </b>
        </div>
        <div className="qx-line">
          <span>Highest</span>
          <b>
            <RollingFigure value={cents2(highCents)} />
          </b>
        </div>
      </div>
    </section>
  );
}

/** Which option the panel's figures are, and the way to another where the
    slider isn't on the page (Build and Proposal): a quiet word that opens
    every option and its total. On Breakdown the slider picks, and this is
    the word alone. */
export function OptionPick({ rows, onPick, pick }: { rows: { option: number; name: string; line: string; total: string | null; on: boolean }[]; onPick: (option: number) => void; pick: boolean }) {
  const ref = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const on = rows.find((r) => r.on);
  if (rows.length < 2 || !on) return null;
  if (!pick) return <span>{on.name}</span>;
  return (
    <>
      <button ref={ref} type="button" className="qx-pick" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {on.name}
        <Icon name="chevD" size={16} />
      </button>
      <Menu
        open={open}
        anchor={ref}
        label="Options"
        onClose={() => setOpen(false)}
        onSelect={(k) => {
          setOpen(false);
          onPick(Number(k));
        }}
        items={rows.map((r) => ({ key: String(r.option), label: r.total ? `${r.name}, ${r.total}` : r.name, hint: r.line || undefined }))}
      />
    </>
  );
}

/** WHERE IT'S UP TO, as rows: the last step done, each step that needs a
    look, what the page has to confirm (the page's own list, with its
    buttons), and the step that's next. Not all seven: the head of the tab
    says the state, and the button under this says the next thing to press.
    A dot and a word, as rule 17 has state. */
export function WhereUpTo({
  steps,
  onUndoAccepted,
  declined,
  busy = false,
  children,
  said = false,
}: {
  steps: QuoteStep[];
  /** Undo beside Customer accepted, where the yes is said */
  onUndoAccepted?: () => void;
  /** declined in ServiceM8 (Manually decline): one row, Status · Declined,
      in red, with the owner's Undo beside it, in place of the rest */
  declined?: { onUndo?: () => void };
  busy?: boolean;
  /** what's to confirm, between what needs a look and what's next */
  children?: ReactNode;
  /** the yes is said over the panel (AcceptedLine): the steps it ends say
      nothing more, and the section is only what's still to look at */
  said?: boolean;
}) {
  const lastDone = steps.findLastIndex((s) => s.state === "done");
  /* a done step that's kept in view: the Design row, Same as the quote */
  const kept = steps.filter((s, i) => s.keep && s.state === "done" && i !== lastDone);
  const due = steps.filter((s) => s.state === "due");
  const found = steps.find((s, i) => i > lastDone && !stepPassed(s) && s.state !== "due");
  /* SENT, WAITING ON THE CUSTOMER: one row, Status · Sent to ServiceM8, in
     place of Sent and Customer accepted · Not yet (Isaac, 1 December 2026:
     "change the same line in where its up to, Status: Sent to sm8") */
  const waiting = found?.key === "accepted" && steps[lastDone]?.key === "sent" && steps[lastDone]!.words !== "Trial run";
  const next = said ? undefined : waiting ? { ...found, label: "Status", words: "Sent to ServiceM8" } : found;
  /* ACCEPTED, IT'S SAID ONCE, over the panel (Isaac, 1 December 2026: "it
     says customer accepted… then again on where it's up to"): what's left
     here is what needs a look */
  const last = said ? -1 : lastDone;
  if (said && kept.length === 0 && due.length === 0 && !children) return null;
  const row = (s: QuoteStep, tone: "done" | "look" | "next") => (
    <li key={s.key} className={`qx-row qx-step ${tone}${s.keep && tone === "done" ? " kept" : ""}`} aria-current={tone === "next" ? "step" : undefined}>
      <i className="qx-dot" aria-hidden="true" />
      <b>{s.label}</b>
      <span className="qx-r">{s.words || (tone === "next" ? "Not yet" : "")}</span>
      {onUndoAccepted && s.key === "accepted" && s.state === "done" && (
        <Button kind="quiet" size={32} disabled={busy} onClick={onUndoAccepted} aria-label="Undo accepted">
          Undo
        </Button>
      )}
    </li>
  );
  if (declined)
    return (
      <section className="qx-sec" aria-label="Where it's up to">
        <h2 className="qx-head">Where it&rsquo;s up to</h2>
        <div className="qx-card qx-rows">
          {children}
          <ol className="qx-steps" aria-label="Where the quote is">
            <li className="qx-row qx-step bad">
              <i className="qx-dot" aria-hidden="true" />
              <b>Status</b>
              <span className="qx-r">Declined</span>
              {declined.onUndo && (
                <Button kind="quiet" size={32} disabled={busy} onClick={declined.onUndo} aria-label="Undo declined">
                  Undo
                </Button>
              )}
            </li>
          </ol>
        </div>
      </section>
    );
  return (
    <section className="qx-sec" aria-label="Where it's up to">
      <h2 className="qx-head">Where it&rsquo;s up to</h2>
      <div className="qx-card qx-rows">
        {((last >= 0 && (!waiting || kept.length > 0)) || due.length > 0 || (said && kept.length > 0)) && (
          <ol className="qx-steps" aria-label="Where the quote is">
            {kept.map((s) => row(s, "done"))}
            {last >= 0 && !waiting && row(steps[last]!, "done")}
            {due.map((s) => row(s, "look"))}
          </ol>
        )}
        {children}
        {next && (
          <ol className="qx-steps" aria-label="Next">
            {row(next, "next")}
          </ol>
        )}
      </div>
    </section>
  );
}

/** THE CUSTOMER'S YES, PINNED OVER THE PANEL (Isaac, 1 December 2026: "the
    greens are too close. should mark accepted go elsewhere", then 1, the top
    of the panel): a white line that never scrolls, a green tick and
    Manually accepted, which option and the day under it, and Undo. Not a
    green fill, so ServiceM8's green at the foot is the only fill there. */
export function AcceptedLine({ option, at, busy, onUndo }: { option: string | null; at: string | null; busy: boolean; onUndo?: () => void }) {
  /* "Option 2, Tue 1 Dec": a comma, as rule 21 has it, never a middot chain */
  const under = [option, at ? fmtAuWeekdayDayMonth(auDayOf(at)) : null].filter(Boolean).join(", ");
  return (
    <div className="qc-yes" role="status">
      <i className="qc-tick" aria-hidden="true">
        <Icon name="check" size={14} />
      </i>
      <span className="qc-yes-w">
        <b>Manually accepted</b>
        {under && <span>{under}</span>}
      </span>
      {onUndo && (
        <Button kind="second" size={32} disabled={busy} onClick={onUndo} aria-label="Undo accepted">
          Undo
        </Button>
      )}
    </div>
  );
}

/** THE SERVICEM8 CARD, PINNED AT THE PANEL'S FOOT (Isaac, 1 December 2026:
    "sm8 stuff should be one card", then "anything sm8 related sit there,
    inc send to sm8 button which is always on display/sent to sm8 (date) if
    pressed, resend to sm8 if quote edited at all. pop up for remianing
    info", and "dont use same header as the job cards"). A white card: its
    title row, ServiceM8 and Details; the send as it stands (`slot`:
    job-quote-send.tsx's Send, Sent and its day, or Resend); then Open their
    PDF and Open in ServiceM8. Details opens the rest: ServiceM8's own quote
    and this one's, a revised quote's own PDF, and what one press sends
    (`details`). It was In ServiceM8, a card in the scroll, and To
    ServiceM8 under it (2026-10-03, 21 October 2026). */
export function Sm8Card({
  sm8,
  href,
  ours,
  onOpenPaper,
  slot = null,
  details = null,
}: {
  sm8: Sm8Quote | null;
  /** ServiceM8's own page for the job, when there is one */
  href: string | null;
  /** this quote, once it went to ServiceM8 for real: the day it went, and
      what it came to to someone who sees money */
  ours: { at: string; value: string | null } | null;
  onOpenPaper?: (item: JobMediaItem) => void;
  /** the send, as it stands */
  slot?: ReactNode;
  /** what one press sends, for Details */
  details?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const theirs = !!sm8 && (sm8.papers.length > 0 || !!sm8.sentOn);
  const papers = sm8?.papers ?? [];
  const [first, ...more] = papers;
  const rows = first?.url ? more : papers;
  const facts = theirs || !!ours || rows.length > 0;
  if (!facts && !href && !slot && !details) return null;
  return (
    <section className="qc-sm8" aria-label="ServiceM8">
      <div className="qc-sm8h">
        <Icon name="servicem8" size={20} />
        <h2>ServiceM8</h2>
        {(facts || details) && (
          <Button kind="quiet" size={32} onClick={() => setOpen(true)}>
            Details
          </Button>
        )}
      </div>
      {slot}
      {(first?.url || href) && (
        <div className="qc-pair">
          {first?.url && <Button onClick={() => onOpenPaper?.(first)}>Open their PDF</Button>}
          {href && (
            <Button href={href} target="_blank" rel="noopener noreferrer">
              Open in ServiceM8
            </Button>
          )}
        </div>
      )}
      <Dialog
        open={open}
        heading="ServiceM8"
        under="What it has, and what a send puts on the job"
        width={720}
        onClose={() => setOpen(false)}
        foot={
          <Button kind="second" onClick={() => setOpen(false)}>
            Close
          </Button>
        }
      >
        <div className="qc-sm8d">
          {facts && (
            <div className="qc-dl">
              {theirs && (
                <p className="qc-sm8r">
                  <span>{sm8.sentOn ? `Their quote, sent ${fmtAuWeekdayDayMonth(sm8.sentOn)}` : "Their quote, not sent yet"}</span>
                  {sm8.value && <b>{sm8.value}</b>}
                </p>
              )}
              {ours && (
                <p className="qc-sm8r">
                  <span>{`This quote, sent ${fmtAuWeekdayDayMonth(auDayOf(ours.at))}`}</span>
                  {ours.value && <b>{ours.value}</b>}
                </p>
              )}
              {rows.map((p) => (
                <DocRow key={p.remoteId} item={p} onOpen={(item) => onOpenPaper?.(item)} />
              ))}
            </div>
          )}
          {details}
        </div>
      </Dialog>
    </section>
  );
}

/** What's landed on the job since the quote was priced (the scope on the
    quote, Isaac's yes, 2 November 2026): nothing when nothing has. Leave out
    takes a thing off this list and leaves it in the job's brief. */
export function AddedRows({
  items,
  since = "priced",
  onLeave,
  onPrice,
}: {
  items: { text: string; from: string }[];
  /** what it's landed since: before it's sent, Price them; after, Update
      quote, orange as quoting is (25c, slice 4) */
  since?: "priced" | "sent" | "accepted";
  onLeave: (text: string) => void;
  onPrice: () => void;
}) {
  if (items.length === 0) return null;
  const heading = `${items.length} added since it was ${since}`;
  return (
    <section className="qc-added" aria-label={heading}>
      <h2>{heading}</h2>
      <ul>
        {items.map((a) => (
          <li key={a.text}>
            <span>
              {a.text}
              {a.from && <em>{a.from}</em>}
            </span>
            <Button kind="quiet" size={32} onClick={() => onLeave(a.text)}>Leave out</Button>
          </li>
        ))}
      </ul>
      {since === "priced" ? (
        <Button kind="second" size={36} onClick={onPrice}>Price them</Button>
      ) : (
        <Button kind="quote" size={36} onClick={onPrice}>Update quote</Button>
      )}
    </section>
  );
}

export function QuoteRail({
  yes,
  progress,
  added,
  design,
  card,
  building,
  send,
  sm8,
  actions,
  proposal,
  range,
}: {
  /** under the total: the lowest and highest with the customer's choices (ChoiceRange) */
  range?: ReactNode;
  /** where it's up to, with what's to confirm inside it */
  progress: ReactNode;
  /** what's landed on the job since it was priced */
  added?: ReactNode;
  /** the Design step: the job's designs, or Design it (quote-design.tsx);
      nothing without the Studio */
  design?: ReactNode;
  /** the quote's price, to someone who sees money; null to anyone else */
  card: ReactNode;
  /** Tiff building it, where there's no card to hold it */
  building: ReactNode;
  /** an accepted variation's lines to ServiceM8 (VariationSm8) */
  send: ReactNode;
  /** the ServiceM8 card, pinned at the panel's foot over the next step */
  sm8: ReactNode;
  /** the one next step, pinned at the panel's foot */
  actions: ReactNode;
  /** the customer's yes, pinned over the panel (AcceptedLine) */
  yes?: ReactNode;
  /** the Proposal's choice, payment and notes, as rows, while it's up */
  proposal?: ReactNode;
}) {
  return (
    <aside className="qc-rail qx-panel" aria-label="On this quote">
      {yes}
      <div className="qc-scroll">
        {card ? (
          <section className="qx-sec" aria-label="The quote">
            {card}
          </section>
        ) : (
          building
        )}
        {card ? range : null}
        {proposal}
        {progress}
        {added}
        {design}
        {send}
      </div>
      <div className="qc-dock" role="group" aria-label="The next step">
        {sm8}
        {actions}
      </div>
    </aside>
  );
}
