import { askId, type JobAsk } from "@/lib/jobs/job-asks";
import type { QuoteReview, ReviewFinding } from "./review";

/* WHAT'S STILL TO ASK, AS THE QUOTE GOES OUT (join 3, slice 2; Isaac, 29
   November 2026: "Yes, build it" to
   https://claude.ai/artifact/VgSpkqaXqanqa159Az1E7y, board 6). Mark ready
   to send checks the quote first (review.ts); each of the job's asks still
   open on its To ask is one more thing in that check: Say it in the quote,
   which has Tiff write what we've allowed for until it's answered; Wait for
   it, which holds the quote back; or Keep as written, which sends it as it
   is. They're the job's, not the check's: one answered on the job since
   leaves the check, and one asked since joins it, with no read. Pure. */

/** The answer that holds the quote back: done on the page, never asked of Tiff. */
export const WAIT_FIX = "op:wait";
const FINDING = "rule-ask-";

const whoWord = (who: string) =>
  who
    ? `the ${who.toLowerCase() === "client" ? "customer" : who.toLowerCase()}`
    : "them";

/** One open ask, as the check shows it. */
export function askFinding(a: JobAsk): ReviewFinding {
  return {
    id: `${FINDING}${askId(a.key)}`.slice(0, 40),
    kind: "ask",
    option: null,
    topic: "Still to ask",
    words: a.q,
    put: "",
    tab: "proposal",
    block: "notIncluded",
    lineIds: [],
    answers: [
      {
        label: "Say it in the quote",
        fix: `Still to ask ${whoWord(a.who)} on the job: "${a.q}" Say in the proposal what we've allowed for until it's answered, in one plain sentence the customer reads, and that a change once it's answered is a variation.`,
      },
      { label: "Wait for it", fix: WAIT_FIX },
    ],
    state: "open",
    picked: null,
    reason: "",
  };
}

export const isAskFinding = (f: Pick<ReviewFinding, "id">) =>
  f.id.startsWith(FINDING);

/** The check with the job's open asks as they are now: one answered since
    leaves it, one asked since joins it open, and each still open keeps
    what was done with it. Their place is after Tiff's own. */
export function withAsks(r: QuoteReview, asks: readonly JobAsk[]): QuoteReview {
  const was = new Map(r.findings.filter(isAskFinding).map((f) => [f.id, f]));
  const now = asks.filter((a) => !a.answer).map(askFinding);
  const kept = now.map((f) => {
    const before = was.get(f.id);
    return before
      ? {
          ...f,
          state: before.state,
          picked: before.picked,
          reason: before.reason,
        }
      : f;
  });
  const same = kept.length === was.size && kept.every((f) => was.has(f.id));
  return same
    ? r
    : {
        ...r,
        findings: [...r.findings.filter((f) => !isAskFinding(f)), ...kept],
      };
}
