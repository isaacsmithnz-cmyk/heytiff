"use client";

import { TiffGlyph } from "@/components/notes/tiff-mark";
import type { CSSProperties, ReactNode } from "react";
import { pastQuote, sinceRows, type JobScopeRead } from "@/lib/jobs/job-scope";
import type { SummaryGroup } from "@/lib/jobs/job-summary-rows";
import { JobScope } from "./job-scope";
import { JobAsks, type AskByEmail, type AskGiven } from "./job-asks";
import { AskedFor } from "./asked-for";
import type { JobAsk } from "@/lib/jobs/job-asks";
import { JobSummary } from "./job-summary";
import { useFitHeight } from "./use-fit-height";

/* A JOB'S SCOPE TAB (Isaac, 13 November 2026: "Give scope its own tab ...
   That way the activity section can get as much width as it needs"; mock A
   approved 14 November, https://claude.ai/artifact/6JjEtQm7aukwxDsHQfKY5e).

   The whole Scope on the left, and in a 380 column on the right Since the
   quote, once the quote has gone out, then Latest updates. The tab fits the
   screen and each card scrolls inside itself (use-fit-height). The Scope
   starts from its second sentence here: its first is the description, under
   the job's name.

   A job with no Scope, one made before October or not yet written for,
   shows its Summary there as the Overview did (call 3): the full ServiceM8
   description, or what was quoted. */

export function JobScopeTab({
  scope,
  reading = false,
  onUndo,
  onLeave,
  onUpdate,
  summary,
  side,
  busy = null,
  onAnswer,
  asking,
  zone,
}: {
  scope: JobScopeRead | null;
  /** Tiff is reading something new on the job. */
  reading?: boolean;
  onUndo?: () => Promise<void>;
  /** Leave out, off Since the quote. */
  onLeave?: (text: string) => Promise<void>;
  /** Price, opened on Update quote with what's changing written in. */
  onUpdate?: () => void;
  /** For a job with no Scope: the quote's groups, the office's words, and
      whether the quote has been asked. */
  summary: { fromQuote: SummaryGroup[] | null; description: string; read: boolean };
  /** Under the right column: the job's plans and designs (Isaac, 15
      November 2026: "Plans move too"). */
  side?: ReactNode;
  /** What Tiff is doing to the scope right now, in words ("Updating the
      scope from the plans"), said at its top while she does it. */
  busy?: string | null;
  /** an answer saved to one of the job's asks: true once it's kept */
  onAnswer?: (ask: JobAsk, answer: AskGiven) => Promise<boolean>;
  /** asking by email, for someone who may send from the job */
  asking?: AskByEmail;
  /** the business's time zone, for the day an answer was given */
  zone?: string;
}) {
  const [ref, height] = useFitHeight<HTMLDivElement>();
  const style = height == null ? undefined : ({ "--fit-h": `${height}px` } as CSSProperties);
  /* a job with no Scope keeps the column for its plans and designs (3346) */
  /* Tiff at work on the scope, said at its top (Isaac, 21 November 2026:
     "there was no indication of it doing anything") */
  const working = busy ? (
    <p className="qt-working jst-busy" role="status">
      <TiffGlyph working size={20} />
      {busy}
      <span className="tc-dots" aria-hidden="true">
        <i />
        <i />
        <i />
      </span>
    </p>
  ) : null;
  if (!scope)
    return (
      <div className={`jov jst${side ? "" : " jst--one"}`} ref={ref} style={style}>
        <div className="jst-brief">
          {working}
          <JobSummary fromQuote={summary.fromQuote} description={summary.description} read={summary.read} />
        </div>
        {side && <div className="jst-rail">{side}</div>}
      </div>
    );
  const rows = pastQuote(scope) ? sinceRows(scope) : null;
  const said = reading || scope.updates.length > 0 || (!!rows && rows.open.length + rows.inVersion.length > 0);
  /* the job's To ask heads the rail, beside the brief (join 3) */
  const asks = scope.asks ?? [];
  const rail = said || !!side || asks.length > 0 || !!scope.supplied?.fine.length;
  return (
    <div className={`jov jst${rail ? "" : " jst--one"}`} ref={ref} style={style}>
      <div className="jst-brief">
        {working}
        <JobScope scope={scope} part="brief" asked={!!scope.asks} />
      </div>
      {rail && (
        <div className="jst-rail">
          <JobAsks asks={asks} onAnswer={onAnswer} asking={asking} zone={zone} />
          <AskedFor scope={scope} />
          {said && <JobScope scope={scope} part="rail" reading={reading} onUndo={onUndo} onLeave={onLeave} onUpdate={onUpdate} />}
          {side}
        </div>
      )}
    </div>
  );
}
