"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Button } from "@/components/parts/button";
import { StateWord } from "@/components/parts/state";
import { Icon } from "@/components/shell/icon";
import { auDayOf, fmtAuWeekdayDayMonth } from "@/lib/au-dates";
import { quoteSendOffered, sendQuoteToSm8, sendVariationToSm8, type QuoteSendAnswer, type VariationSendAnswer } from "@/app/actions/quote-sm8";
import { fmtAud } from "@/lib/workboard/project-money";
import { NONE_ACCEPTED, NOT_APPROVED, type SendPlan } from "@/lib/quotes/sm8-send-plan";

/* WHAT GOES TO SERVICEM8, in the quote panel's ServiceM8 card (Isaac,
   2026-10-05: "copy the scope and line items to service mate so that we can
   see the basic version of the accepted quote in service mate correctly").
   Exactly what one press would send, read before anything is sent: the job
   made a Work Order, its invoice description, its lines and the lines that
   come off, all in the card's Details; then sent with one press where the
   owner has Accepted quotes on. A trial run says nothing went. Only to
   someone with money access; the route says no to anyone else, and then
   nothing shows. */

const ROUTE = "/api/workboard/quote-send";

/** the work order's last send, from the route: its day, and whether the
    quote has changed since (sendContent) */
type Went = { at: string; changed: boolean };
type Answer = { ok: true; plan: SendPlan; editDate: string | null; key: string; sent?: Went | null } | { ok: false; reason: string };
/** `at`: the quote's version it was read for. */
type Seen = { plan: SendPlan; editDate: string | null; key: string; sent: Went | null; at: string | null | undefined };

/** The ServiceM8 card's two parts (quote-rail.tsx Sm8Card): the send as it
    stands, and what a press sends, for Details. */
export type Sm8Parts = { slot: ReactNode; details: ReactNode };

const qtyWords = (n: number) => String(Math.round(n * 100) / 100);
const day = (at: string) => fmtAuWeekdayDayMonth(auDayOf(at));

/** THE SEND, IN THE SERVICEM8 CARD (Isaac, 1 December 2026: "send to sm8
    button which is always on display/sent to sm8 (date) if pressed, resend
    to sm8 if quote edited at all. pop up for remianing info"). `as`:
    "accepted" sends the accepted quote as a work order; "quote" the
    approved one as a quote, before it's accepted (slice 7.3), its scope as
    the job's description, the job left a Quote. The card's slot is Send in
    ServiceM8's green (rule 25b), then Sent to ServiceM8 and its day, or,
    with the quote changed since it went, that said in orange over Resend
    to ServiceM8; Details has the rest. `frame` draws the card. */
export function JobQuoteSend({
  job,
  visible,
  version,
  as = "accepted",
  onSent,
  sentAt = null,
  frame,
}: {
  job: string;
  visible: boolean;
  version?: string | null;
  as?: "accepted" | "quote";
  onSent?: () => void;
  /** sent as a quote, when it went for real (the quote's own record) */
  sentAt?: string | null;
  frame: (parts: Sm8Parts) => ReactNode;
}) {
  const asQuote = as === "quote";
  const [seen, setSeen] = useState<Seen | null | undefined>(undefined);
  const [offer, setOffer] = useState<{ offered: boolean; trial: boolean; held?: string | null }>({ offered: false, trial: false });
  const [sending, setSending] = useState(false);
  const [answer, setAnswer] = useState<QuoteSendAnswer | null>(null);
  const [reads, setReads] = useState(0);
  /* what a send said belongs to the version it was sent from */
  const [sentOn, setSentOn] = useState(version);
  if (version !== sentOn) {
    setSentOn(version);
    setAnswer(null);
  }

  /* a new version of the quote is read afresh; what was read stays on
     screen until then */
  useEffect(() => {
    if (!visible) return;
    let live = true;
    fetch(`${ROUTE}?job=${encodeURIComponent(job)}${asQuote ? "&as=quote" : ""}`)
      .then((r) => r.json() as Promise<Answer>)
      .then((a) => live && setSeen(a.ok ? { plan: a.plan, editDate: a.editDate, key: a.key, sent: a.sent ?? null, at: version } : null))
      .catch(() => live && setSeen(null));
    quoteSendOffered()
      .then((o) => live && setOffer(o))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [job, visible, reads, version, asQuote]);

  /* read for this version of the quote: until then, nothing can be sent */
  const fresh = !!seen && seen.at === version;
  const send = async () => {
    if (!seen || !fresh) return;
    setSending(true);
    setAnswer(null);
    const a = await sendQuoteToSm8(job, crypto.randomUUID(), seen.editDate, seen.key, as).catch((): QuoteSendAnswer => ({ ok: false, error: "HeyTiff couldn't send that. Nothing went; try again." }));
    setAnswer(a);
    setSending(false);
    setReads((n) => n + 1);
    if (a.ok) onSent?.();
  };

  const plan = seen?.plan;
  /* nothing to send yet: no option accepted, or not approved */
  const live = plan && (plan.ok || (plan.why !== NONE_ACCEPTED && plan.why !== NOT_APPROVED)) ? plan : null;
  const went: Went | null = asQuote ? (sentAt ? { at: sentAt, changed: false } : null) : (seen?.sent ?? null);
  /* gone: its day, unless the press that sent it said something went wrong,
     which stays with the button to press again */
  const troubled = !!answer && (!answer.ok || answer.failed.length > 0);
  const slot: ReactNode =
    went && !went.changed && !troubled ? (
      <p className="qc-sent">
        <i className="qc-tick" aria-hidden="true">
          <Icon name="check" size={12} />
        </i>
        {`Sent to ServiceM8, ${day(went.at)}`}
      </p>
    ) : !live ? null : !live.ok ? (
      <StateWord tone="look">{live.why}</StateWord>
    ) : !offer.offered ? (
      offer.held ? <StateWord tone="look">{offer.held}</StateWord> : null
    ) : (
      <>
        {went?.changed && <StateWord tone="look">{`The quote changed after it went, ${day(went.at)}`}</StateWord>}
        <Button kind="sm8" disabled={sending || !fresh} onClick={() => void send()}>
          {sending
            ? "Sending"
            : offer.trial
              ? "Trial send to ServiceM8"
              : went
                ? "Resend to ServiceM8"
                : asQuote
                  ? "Send to ServiceM8 as a quote"
                  : "Send to ServiceM8 as a work order"}
        </Button>
        {answer && <SendResult answer={answer} />}
      </>
    );
  return frame({ slot, details: live?.ok ? <SendDetails plan={live} asQuote={asQuote} /> : null });
}

/** WHAT ONE PRESS SENDS, in the card's Details: what the job becomes, its
    lines and their total, what comes off, then the descriptions side by
    side, their headings bold and their dashes as bullets. */
function SendDetails({ plan, asQuote }: { plan: Extract<SendPlan, { ok: true }>; asQuote: boolean }) {
  return (
    <>
      <div className="qc-dl">
        <p className="qc-sm8r">
          <span>Becomes</span>
          <b>{asQuote ? (plan.status ? "A Quote again" : "Stays a Quote") : plan.status ? "A Work Order" : "Its Work Order, updated"}</b>
        </p>
        {plan.lines.map((l, i) => (
          <p className="qc-sm8r" key={`l-${i}`}>
            <span>{`${l.name}, ${qtyWords(l.quantity)} × ${fmtAud(Math.round(l.unitPriceCents))}`}</span>
            <b>{fmtAud(Math.round(l.quantity * l.unitPriceCents))}</b>
          </p>
        ))}
        <p className="qc-sm8r">
          <span>Ex GST</span>
          <b>{fmtAud(plan.exGstCents)}</b>
        </p>
        {plan.remove.length > 0 && (
          <p className="qc-sm8r">
            <span>Comes off the job</span>
            <b>{plan.remove.map((r) => r.name || "a line").join(", ")}</b>
          </p>
        )}
      </div>
      <div className="qc-descs">
        <Described heading={asQuote ? "Quote description" : "Invoice description"} text={plan.workDone} />
        {plan.jobDescription != null && <Described heading="Job description" text={plan.jobDescription} />}
      </div>
    </>
  );
}

/** A description as ServiceM8 will hold it, set out to read: its first line
    and any line ending in a colon bold, a line starting "- " a bullet. */
function Described({ heading, text }: { heading: string; text: string }) {
  const blocks: ReactNode[] = [];
  let bullets: string[] = [];
  const flush = () => {
    if (bullets.length)
      blocks.push(
        <ul key={`u-${blocks.length}`}>
          {bullets.map((b, i) => (
            <li key={i}>{b}</li>
          ))}
        </ul>
      );
    bullets = [];
  };
  text
    .split("\n")
    .map((l) => l.trim())
    .forEach((l, i) => {
      if (!l) return flush();
      const dash = /^[-•]\s+/.exec(l);
      if (dash) return void bullets.push(l.slice(dash[0].length));
      flush();
      blocks.push(i === 0 || l.endsWith(":") ? <b key={`h-${i}`}>{l}</b> : <p key={`p-${i}`}>{l}</p>);
    });
  flush();
  return (
    <section className="qc-desc" aria-label={heading}>
      <h3>{heading}</h3>
      {blocks}
    </section>
  );
}

function SendResult({ answer }: { answer: QuoteSendAnswer }) {
  if (!answer.ok) return <p className="wb2-sherr">{answer.error}</p>;
  if (answer.trial) return <p className="wb2-shtext">Trial run: every change was checked and logged, and nothing went to ServiceM8.</p>;
  return (
    <>
      <p className="wb2-shtext">
        {answer.waiting > 0
          ? `${answer.sent} sent, ${answer.waiting} still going to ServiceM8.`
          : `Sent to ServiceM8: ${answer.sent} ${answer.sent === 1 ? "change" : "changes"}.`}
      </p>
      {answer.failed.map((f, i) => (
        <p className="wb2-sherr" key={i}>
          {f}
        </p>
      ))}
    </>
  );
}

/** AN ACCEPTED VARIATION TO SERVICEM8, as extra lines on the job (decision
    21): the quote page presses it on accepting, and its rail again while it
    hasn't all gone. Here beside the accepted quote's send, the one door the
    page reaches the send's action by. */
export const sendVariation = (job: string, option: number): Promise<VariationSendAnswer> =>
  sendVariationToSm8(job, option).catch((): VariationSendAnswer => ({ ok: false, error: "HeyTiff couldn't send that. Nothing went; try again." }));
