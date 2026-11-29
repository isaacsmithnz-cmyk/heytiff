import "server-only";
import type Anthropic from "@anthropic-ai/sdk";
import { SONNET_FALLBACK } from "@/lib/tiff/sonnet-fallback";
import { costOf, type TokenUsage } from "@/lib/tiff/usage";
import type { FinePrint } from "@/lib/jobs/supplied-scope";
import type { QuoteLine } from "./lines";
import type { LinesProposal } from "./lines-proposal";
import type { Fit } from "./fit";
import { coversOf, requirementsWords, type Cover } from "./review-covers";
import { REVIEW_SCHEMA, parseReviewRead, reviewInput, reviewPrompt, ruleFindings, type ReviewFinding } from "./review";

/* TIFF'S CHECK, READ: the counted rules and her read of one quote, from
   what's handed in, with nothing read from or written to the database.
   runReview (review-server.ts) hands it the quote as it's kept; the check's
   evals (lib/quotes/evals) hand it a quote kept outside the repo, so what
   they score is the check as it runs. */

/** The model she checks on: the one she reads email and plans on, and
    quotes on, at a medium effort, as a check reads rather than builds. */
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

export type CheckRead = { rules: ReviewFinding[]; read: ReviewFinding[]; covers: Cover[]; usd: number | null };

/** The rules, then her read. Throws where the read does: the caller says so. */
export async function readCheck(
  q: CheckQuote,
  prior: { kept: readonly ReviewFinding[]; fixed: readonly ReviewFinding[] },
  client: Anthropic
): Promise<CheckRead> {
  const rules = ruleFindings({ lines: q.lines, proposal: q.proposal, client: q.facts.client, fits: q.fits });
  const response = await client.beta.messages.create({
    model: CHECK_MODEL,
    max_tokens: 8000,
    ...SONNET_FALLBACK,
    output_config: { effort: "medium", format: { type: "json_schema", schema: REVIEW_SCHEMA } },
    messages: [
      {
        role: "user",
        content: [
          { type: "text", text: [reviewInput(q.lines, q.proposal, q.names, q.coolKw), requirementsWords(q.fine)].filter(Boolean).join("\n\n") },
          {
            type: "text",
            text: reviewPrompt({ business: q.facts.business, client: q.facts.client, site: q.facts.site, kept: prior.kept, fixed: prior.fixed, asked: q.fine.length > 0 }),
          },
        ],
      },
    ],
  });
  const usd = costOf(response.model, response.usage as unknown as TokenUsage);
  let read: ReviewFinding[] = [];
  let covers: Cover[] = [];
  if (response.stop_reason !== "refusal") {
    const block = [...response.content].reverse().find((b) => b.type === "text");
    if (block && block.type === "text") {
      const raw = JSON.parse(block.text);
      read = parseReviewRead(raw, q.lines);
      covers = coversOf((raw as { covers?: unknown }).covers, q.fine.length);
    }
  }
  return { rules, read, covers, usd };
}
