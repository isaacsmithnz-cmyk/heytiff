"use client";

import { Button } from "@/components/parts/button";
import { StateWord } from "@/components/parts/state";
import type { QuoteReview, ReviewFinding } from "@/lib/quotes/review";

/* TIFF'S CHECK, ONE FINDING AT A TIME (review.ts; the mock,
   https://claude.ai/artifact/5FtXp1LSQWQGpN4gcsCwwk, "Yes, build it", 26
   November 2026). The one you're on is a card at the panel's foot, the
   spot it's about shown on the page beside it; its fixes as buttons, the
   likely one the main button, then Keep as written. Keeping a Doesn't match
   asks why, and the why goes on the quote under Qualifications; a Worth a
   look keeps with or without one. The cards are the house's one-question
   card (tiff-questions.tsx), so it reads as her questions do. */

export function ReviewWalk({
  review,
  at,
  n,
  of,
  busy,
  onAnswer,
  onIgnore,
}: {
  review: QuoteReview;
  at: ReviewFinding;
  n: number;
  of: number;
  busy: boolean;
  /** a fix picked by its index, or kept as written */
  onAnswer: (id: string, pick: number | "keep", reason: string) => void;
  /** the check put away: it's advice, and Mark ready to send is under it */
  onIgnore?: () => void;
}) {
  const live = review.findings.filter((f) => f.state !== "sent");
  /* a slip the rules counted, a paper that doesn't match its lines (red,
     both: each is on the quote to see), or one of the job's asks still open */
  const [tone, word] =
    at.kind === "slip" ? (["wrong", "Slip"] as const) : at.kind === "mismatch" ? (["wrong", "Doesn't match"] as const) : at.kind === "ask" ? (["look", "Still to ask"] as const) : (["look", "Worth a look"] as const);
  return (
    <div className="qx-card qx-ask qx-now qr-walk" aria-label="Tiff's check">
      <p className="qx-step">
        <span>{`${n} of ${of}`}</span>
        <span className="qx-bars" aria-hidden="true">
          {live.map((f) => (
            <i key={f.id} className={f.id === at.id ? "on" : f.state !== "open" ? "done" : undefined} />
          ))}
        </span>
      </p>
      <p className="qr-kind">
        {/* one of the job's asks still open on its To ask (review-asks.ts) */}
        <StateWord tone={tone}>{word}</StateWord>
      </p>
      <p className="qx-askq">{at.words}</p>
      {at.put && <p className="qx-askput">{`On the quote now: ${at.put}`}</p>}
      <div className="qx-answers">
        {at.answers.map((a, i) => (
          <Button key={i} kind={i === 0 ? "main" : "second"} size={44} className="qx-answer" disabled={busy} onClick={() => onAnswer(at.id, i, "")}>
            <span>{a.label}</span>
          </Button>
        ))}
        {/* one press: a reason was asked for and printed on the paper, and
            "right" and "no issue" went to the customer (27 November 2026) */}
        <Button kind="second" size={44} className="qx-answer" disabled={busy} onClick={() => onAnswer(at.id, "keep", "")}>
          Keep as written
        </Button>
        {/* put away: it's advice, not a gate (Isaac, 27 November 2026) */}
        {onIgnore && (
          <Button kind="quiet" size={44} className="qx-answer" disabled={busy} onClick={onIgnore}>
            Ignore
          </Button>
        )}
      </div>
    </div>
  );
}
