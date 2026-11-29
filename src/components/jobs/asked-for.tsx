"use client";

import { StateWord, type Tone } from "@/components/parts/state";
import { fmtAuWeekdayDayMonth } from "@/lib/au-dates";
import { askedForRows, type AskedForRow } from "@/lib/quotes/review-covers";
import type { JobScopeRead } from "@/lib/jobs/job-scope";
import { JobSection } from "./job-section";

/* ASKED FOR, BESIDE TO ASK (join 3, slice 3, board 4 of
   https://claude.ai/artifact/VgSpkqaXqanqa159Az1E7y): every line of the
   builder's set's fine print, and what covers it as of the quote's last
   check before Mark ready to send (review-covers.ts): Priced, by which
   line; Said in the quote; or To ask, orange, where neither does. Then what
   the set puts with others, Not ours. Before the quote's been checked, the
   lines stand with nothing beside them. */

const WORD: Record<
  NonNullable<AskedForRow["state"]>,
  { tone: Tone; word: string }
> = {
  priced: { tone: "good", word: "Priced" },
  said: { tone: "info", word: "Said in the quote" },
  missing: { tone: "look", word: "To ask" },
  notOurs: { tone: "info", word: "Not ours" },
};

export function AskedFor({ scope }: { scope: JobScopeRead }) {
  const supplied = scope.supplied;
  if (!supplied || supplied.fine.length + supplied.notOurs.length === 0)
    return null;
  const checked = scope.checked ?? null;
  const rows = askedForRows(
    supplied.fine,
    supplied.notOurs,
    checked?.covers ?? null,
  );
  return (
    <JobSection
      name="Asked for"
      line={
        checked
          ? `As the quote was checked on ${fmtAuWeekdayDayMonth(checked.at)}`
          : "Traced when the quote's checked to send"
      }
      icon="listCheck"
      hue="pink"
      className="jsc-asked"
    >
      <ul className="pt-rows" aria-label="Asked for">
        {rows.map((r, i) => (
          <li key={`${i}-${r.text}`} className="pt-row pt-row--wrap jsc-ask">
            <span className="pt-row-text">
              <span className="pt-row-name">{r.text}</span>
              {(r.from || r.by) && (
                <span className="pt-row-line">
                  {[r.from, r.by].filter(Boolean).join(". ")}
                </span>
              )}
            </span>
            {r.state && (
              <StateWord tone={WORD[r.state].tone} className="jsc-askbtn">
                {WORD[r.state].word}
              </StateWord>
            )}
          </li>
        ))}
      </ul>
    </JobSection>
  );
}
