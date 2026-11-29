import "server-only";
import type Anthropic from "@anthropic-ai/sdk";
import { SONNET_FALLBACK } from "@/lib/tiff/sonnet-fallback";
import { costOf, type TokenUsage } from "@/lib/tiff/usage";
import type { FinePrint } from "@/lib/jobs/supplied-scope";
import type { QuoteLine } from "./lines";
import type { LinesProposal } from "./lines-proposal";
import type { Fit } from "./fit";
import { requirementsWords, type Cover } from "./review-covers";
import { reviewInput, ruleFindings, type ReviewFinding } from "./review";
import { MATCH_SCHEMA, matchFindings, matchPrompt } from "./review-match";

/* TIFF'S CHECK, READ: the counted rules and her read of one quote, from
   what's handed in, with nothing read from or written to the database.
   runReview (review-server.ts) hands it the quote as it's kept; the check's
   evals (lib/quotes/evals) hand it a quote kept outside the repo, so what
   they score is the check as it runs. */

/** The model she checks on: the one she reads email and plans on, and
    quotes on, at a medium effort, as a check matches rather than builds. */
export const CHECK_MODEL = "claude-sonnet-5-5";

export type CheckQuote = {
  lines: QuoteLine[];
  proposal: LinesProposal | null;
  names: readonly string[];
  facts: { business: string; client: string | null; site: string | null };
  fits: readonly Fit[];
  /** a unit line's maker's cooling kW, where it's known */
  coolKw: (l: QuoteLine) => number | null;
  /** the builder's set's requirements, none where there's no set */
  fine: readonly FinePrint[];
};

/** `lists`: what she said, before code made findings of it (the evals keep it) */
export type CheckRead = { rules: ReviewFinding[]; read: ReviewFinding[]; covers: Cover[]; usd: number | null; lists?: unknown };

/** The rules, then her read. Throws where the read does: the caller says so.
    What was kept or fixed on a check before is the caller's to carry
    (review.ts carried): her lists are what's on the quote now. */
export async function readCheck(q: CheckQuote, client: Anthropic, effort: "medium" | "high" = "medium"): Promise<CheckRead> {
  const rules = ruleFindings({ lines: q.lines, fits: q.fits });
  const response = await client.beta.messages.create({
    model: CHECK_MODEL,
    max_tokens: 16000,
    ...SONNET_FALLBACK,
    output_config: { effort, format: { type: "json_schema", schema: MATCH_SCHEMA } },
    messages: [
      {
        role: "user",
        content: [
          { type: "text", text: [reviewInput(q.lines, q.proposal, q.names, q.coolKw), requirementsWords(q.fine)].filter(Boolean).join("\n\n") },
          { type: "text", text: matchPrompt({ business: q.facts.business, asked: q.fine.length > 0 }) },
        ],
      },
    ],
  });
  const usd = costOf(response.model, response.usage as unknown as TokenUsage);
  let read: ReviewFinding[] = [];
  let covers: Cover[] = [];
  let lists: unknown;
  if (response.stop_reason !== "refusal") {
    const block = [...response.content].reverse().find((b) => b.type === "text");
    if (block && block.type === "text") {
      lists = JSON.parse(block.text);
      const got = matchFindings(lists, { lines: q.lines, proposal: q.proposal, coolKw: q.coolKw, fine: q.fine });
      read = got.findings;
      covers = got.covers;
    }
  }
  return { rules, read, covers, usd, lists };
}
