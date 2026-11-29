import { meteredClient } from "@/lib/ai/client";
import "server-only";
import { withCache, type Block, type Effort, type ModelCall } from "./model";

/* THE REAL MODEL (model.ts says why it sits behind a door). Only a route
   that found a chosen model reaches this; every test and every replayed
   bench run uses another door. */

/** The model Tiff's session runs on, as chosen for the deployment; null:
    not chosen, so the session is off and nothing is spent. */
export function chosenModel(): string | null {
  const m = (process.env.QUOTE_SESSION_MODEL ?? "").trim();
  return /^claude-[a-z0-9-]+$/.test(m) ? m : null;
}

/** Whether Tiff's session is on for a business: a model chosen, and the
    business one she's switched on for (QUOTE_SESSION_ORGS, its ids, comma
    separated: Isaac's business first, slice 4.4), or every business with
    "*" (Isaac, 2026-10-12, retiring the old builder: "retire"). Unlisted:
    off, and nothing is spent for it. */
export function sessionModelFor(orgId: string): string | null {
  const model = chosenModel();
  if (!model) return null;
  const orgs = (process.env.QUOTE_SESSION_ORGS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  return orgs.includes("*") || orgs.includes(orgId) ? model : null;
}

/** How hard she thinks on a quote, as chosen for the deployment
    (QUOTE_SESSION_EFFORT). The bench of 9 October, five jobs talked through
    with the business's own answers: medium 5.5% from the hand-built price at
    $0.64 a job, high 4.7% at $1.01, xhigh 7.2% at $1.75. Unset: medium. */
export function chosenEffort(): Effort {
  const e = (process.env.QUOTE_SESSION_EFFORT ?? "").trim();
  return (["low", "medium", "high", "xhigh", "max"] as const).find((x) => x === e) ?? "medium";
}

/** Whether she writes the job out before a line (QUOTE_SESSION_WRITE_UP=1):
    off until the bench says she quotes as well or better with it (Isaac,
    2026-10-11: "get as much built as possible before spending API credit"). */
export const writeUpFirst = () => (process.env.QUOTE_SESSION_WRITE_UP ?? "").trim() === "1";

/* STREAMED (Isaac, 14 November 2026: "Just get it all built", to the
   working word following her real steps and her reply typing out): the
   reply comes as it's written, and `live` hears each word and each tool she
   begins, so the page can show them before the round is saved. The reply
   handed back is the same whole message a plain call returns. */
export function anthropicModel(): ModelCall {
  const client = meteredClient("quote-builder");
  return async (req, signal, live) => {
    const r = withCache(req);
    const stream = client.beta.messages.stream(
      {
        model: r.model,
        max_tokens: r.maxTokens,
        output_config: { effort: r.effort },
        system: [{ type: "text", text: r.system, cache_control: { type: "ephemeral" } }],
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        tools: r.tools as any,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        messages: r.messages as any,
      },
      { signal }
    );
    if (live) {
      let text = "";
      stream.on("text", (delta) => {
        text += delta;
        live({ tool: null, text });
      });
      stream.on("streamEvent", (ev) => {
        if (ev.type === "content_block_start" && ev.content_block.type === "tool_use") {
          text = "";
          live({ tool: ev.content_block.name, text });
        }
      });
    }
    const reply = await stream.finalMessage();
    return { model: reply.model, content: reply.content as unknown as Block[], stopReason: reply.stop_reason ?? "end_turn", usage: reply.usage };
  };
}
