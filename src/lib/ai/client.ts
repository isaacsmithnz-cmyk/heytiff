import Anthropic from "@anthropic-ai/sdk";
import { logUsage } from "@/lib/tiff/usage";

/* EVERY MODEL CALL SAYS WHAT IT COST, AND A SMALL JOB TRIES HAIKU FIRST.

   Isaac, 29 November 2026: "wed go broke on api", then "Yes, do both" to
   logging every call's cost and moving the safe ones to Haiku. Before this,
   six of thirty model calls wrote a `[kb-usage]` line, so a week's logs
   showed US$11.50 and hid the rest: the quote builder, the plan reader,
   OCR, every document reader.

   `meteredClient(stage)` is the SDK's own client, with `messages.create`
   and `messages.stream` (and their `beta` twins) writing one `[kb-usage]`
   line each, under `stage`, from whatever model answered. Nothing else about
   a call changes, so a caller swaps `new Anthropic()` for it and is done.

   `{ cheapFirst: true }` runs each `create` on Haiku 5.5 first and, when
   Haiku refuses, runs out of room or errors, runs the call again exactly as
   the caller wrote it. Haiku is 40 times cheaper than Opus to read and to
   write; a call it can't do costs a cheap try and then what it always cost.
   Only for jobs whose answer is checked or shown for a person to confirm. */

export const CHEAP_MODEL = "claude-haiku-5-5";

type Params = Record<string, unknown>;
type Callable = (params: Params, options?: unknown) => unknown;
type Messages = { create?: Callable; stream?: Callable };
type Usage = Parameters<typeof logUsage>[2];
type Reply = { model?: string; usage?: Usage; stop_reason?: string } | null | undefined;

/** The call as Haiku takes it: no Opus or Sonnet fallback, no thinking. */
function onHaiku(params: Params): Params {
  const { fallbacks: _f, betas, thinking: _t, ...rest } = params as Params & { betas?: string[] };
  const kept = (betas ?? []).filter((b) => !/^server-side-fallback/.test(b));
  return { ...rest, ...(kept.length ? { betas: kept } : {}), model: CHEAP_MODEL };
}

/* a reply worth keeping: anything but a refusal or a reply cut short */
const usable = (r: Reply): boolean => !!r && r.stop_reason !== "refusal" && r.stop_reason !== "max_tokens";

function meter(m: Messages, stage: string, cheapFirst: boolean): void {
  const create = m.create?.bind(m);
  if (create) {
    m.create = (params: Params, options?: unknown) => {
      const say = (r: Reply) => {
        if (r?.usage) logUsage(stage, String(r.model ?? params.model ?? ""), r.usage);
        return r;
      };
      /* a streamed create hands back a stream, not a reply: as it was */
      const first = cheapFirst && !params.stream && params.model !== CHEAP_MODEL && !params.thinking;
      if (!first) {
        const p = create(params, options) as Promise<Reply>;
        p?.then?.(say, () => undefined);
        return p;
      }
      return (async () => {
        try {
          const r = say((await create(onHaiku(params), options)) as Reply);
          if (usable(r)) return r;
        } catch {
          /* Haiku couldn't: the call as written */
        }
        return say((await create(params, options)) as Reply);
      })();
    };
  }
  const stream = m.stream?.bind(m);
  if (stream) {
    m.stream = (params: Params, options?: unknown) => {
      const s = stream(params, options) as { finalMessage?: () => Promise<Reply> };
      s?.finalMessage?.().then(
        (r) => r?.usage && logUsage(stage, String(r.model ?? params.model ?? ""), r.usage),
        () => undefined,
      );
      return s;
    };
  }
}

/** The SDK's client, with every call's cost logged under `stage`, and with
    `cheapFirst` each create tried on Haiku 5.5 before the model asked for. */
export function meteredClient(stage: string, opts: { cheapFirst?: boolean } & ConstructorParameters<typeof Anthropic>[0] = {}): Anthropic {
  const { cheapFirst = false, ...clientOptions } = opts;
  const client = new Anthropic(clientOptions);
  const c = client as unknown as { messages?: Messages; beta?: { messages?: Messages } };
  if (c.messages) meter(c.messages, stage, cheapFirst);
  if (c.beta?.messages) meter(c.beta.messages, stage, cheapFirst);
  return client;
}
