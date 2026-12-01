"use client";

import { TiffGlyph } from "@/components/notes/tiff-mark";
import { useState, type CSSProperties, type ReactNode } from "react";
import { Dialog, type DialogWidth } from "@/components/parts/dialog";
import { IconButton } from "@/components/parts/button";
import { Icon } from "@/components/shell/icon";
import type { SectionHue } from "./job-section";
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
   description, or what was quoted.

   THE COLUMN IS TILES (Isaac, 1 December 2026, on 3581: "layout is poor, 3
   on right are too squashed", "they can be pop ups", "just say 3 plans or 4
   questions", "make them fill the page", "make nicer", then "Yes, build
   it"). Each card on the right is a tile, the tiles sharing the column's
   height down to the Scope's foot: Home's solid block of the card's colour
   with its glyph in ink, its name, and how many in big figures ("4
   questions"). A press opens the card whole as a pop-up (rule 36), its own
   name the pop-up's title. */

/** One tile on the right, and the card it opens. */
export type ScopeTile = {
  key: string;
  name: string;
  icon: string;
  hue: SectionHue;
  /** How many, in big figures, and its word: 4 questions. */
  count: number;
  word: string;
  /** Said in place of the count while it's on the move: "Reading the new note". */
  doing?: string;
  card: ReactNode;
  /** The pop-up's width: the plans want room for their pages. */
  width?: DialogWidth;
};

/** "1 plan", "4 plans": the word for a count. */
export const many = (n: number, one: string, more = `${one}s`) => (n === 1 ? one : more);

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
      November 2026: "Plans move too"), a tile each. */
  side?: readonly ScopeTile[];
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
  const tiles = (extra: readonly ScopeTile[]) => [...extra, ...(side ?? [])];
  if (!scope) {
    const all = tiles([]);
    return (
      <div className={`jov jst${all.length ? "" : " jst--one"}`} ref={ref} style={style}>
        <div className="jst-brief">
          {working}
          <JobSummary fromQuote={summary.fromQuote} description={summary.description} read={summary.read} />
        </div>
        {all.length > 0 && <ScopeTiles tiles={all} />}
      </div>
    );
  }
  const rows = pastQuote(scope) ? sinceRows(scope) : null;
  const since = rows ? rows.open.length + rows.inVersion.length : 0;
  /* the job's To ask heads the column, beside the brief (join 3) */
  const asks = scope.asks ?? [];
  const left = asks.filter((a) => !a.answer).length;
  const fine = scope.supplied ? scope.supplied.fine.length + scope.supplied.notOurs.length : 0;
  const all = tiles([
    ...(asks.length > 0
      ? [{ key: "ask", name: "To ask", icon: "chat", hue: "orange" as const, count: left || asks.length, word: left ? many(left, "question") : "answered", card: <JobAsks asks={asks} onAnswer={onAnswer} asking={asking} zone={zone} /> }]
      : []),
    ...(fine > 0 ? [{ key: "asked", name: "Asked for", icon: "listCheck", hue: "pink" as const, count: fine, word: many(fine, "line"), card: <AskedFor scope={scope} /> }] : []),
    ...(since > 0
      ? [{ key: "since", name: "Since the quote", icon: "plus", hue: "orange" as const, count: since, word: many(since, "change"), card: <JobScope scope={scope} part="since" onLeave={onLeave} onUpdate={onUpdate} /> }]
      : []),
    ...(scope.updates.length > 0 || reading
      ? [{ key: "updates", name: "Latest updates", icon: "clock", hue: "purple" as const, count: scope.updates.length, word: many(scope.updates.length, "update"), doing: reading ? "Reading the new note" : undefined, card: <JobScope scope={scope} part="updates" reading={reading} onUndo={onUndo} /> }]
      : []),
  ]);
  return (
    <div className={`jov jst${all.length ? "" : " jst--one"}`} ref={ref} style={style}>
      <div className="jst-brief">
        {working}
        <JobScope scope={scope} part="brief" asked={!!scope.asks} />
      </div>
      {all.length > 0 && <ScopeTiles tiles={all} />}
    </div>
  );
}

/** The column: a tile a card, and the card it opens as a pop-up. */
function ScopeTiles({ tiles }: { tiles: readonly ScopeTile[] }) {
  const [open, setOpen] = useState<string | null>(null);
  const shown = tiles.find((t) => t.key === open) ?? null;
  const close = () => setOpen(null);
  return (
    <div className="jst-rail">
      {tiles.map((t) => (
        <button key={t.key} type="button" className="jst-tile" aria-haspopup="dialog" onClick={() => setOpen(t.key)}>
          <span className="jst-tilehead">
            <span className={`hm-blk hm-blk--${t.hue}`} aria-hidden="true">
              <Icon name={t.icon} size={18} />
            </span>
            <span className="jst-tilename">{t.name}</span>
            <span className="jst-tilego" aria-hidden="true">
              <Icon name="chevR" size={16} />
            </span>
          </span>
          {t.doing ? (
            <span className="jst-tilecount" role="status">
              {t.doing}
            </span>
          ) : (
            <span className="jst-tilecount">
              <b>{t.count}</b> {t.word}
            </span>
          )}
        </button>
      ))}
      {shown && (
        <Dialog heading={shown.name} width={shown.width ?? 560} onClose={close} aside={<IconButton glyph="close" label={`Close ${shown.name}`} onClick={close} />}>
          {/* the dialog is portalled out of .fg; the card's own rules are scoped to it */}
          <div className="fg" style={{ display: "contents" }}>
            <div className="jov jst-pop">{shown.card}</div>
          </div>
        </Dialog>
      )}
    </div>
  );
}
