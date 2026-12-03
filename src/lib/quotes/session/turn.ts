import { isText, isToolUse, replyCost, type Block, type Effort, type Live, type MediaBlock, type ModelCall, type Msg, type TextBlock, type ToolDef, type ToolResultBlock } from "./model";

/* ONE TURN OF TIFF'S SESSION (slice 4.1) — a person says something, she
   works until she's answered: reading, looking things up, changing lines,
   asking. The loop is the ask loop's shape (lib/brain/ask.ts) with three
   differences that make it a session rather than a question:

   SAVED EVERY ROUND. After each round the conversation goes to `save`, at a
   point the API will accept back (a reply, or her tool calls with their
   results), so a reload, a closed tab or a deploy mid-turn loses at most the
   round in flight; the next turn carries on from the last one saved.

   THE THREAD IS KEPT APART. What a person reads (her words, what she did,
   what it cost) goes out as events beside each save, so the page shows the
   work as it happens and never reads the model's transcript.

   LONG SESSIONS ARE FOLDED. A quote lives for months; before a turn, the
   oldest whole turns are folded into a summary in her own words once the
   conversation passes its budget. The person still sees every turn.

   It never throws: a failure ends the turn with an error event, and what
   was saved stays saved. Pure, given its deps. */

export type EventDraft =
  | { kind: "reply"; author: "tiff"; body: { text: string } }
  | { kind: "tool"; author: "tiff"; body: { name: string; label: string; ok: boolean; said?: string; detail?: Record<string, unknown> } }
  | { kind: "usage"; author: "tiff"; body: { usd: number | null; rounds: number; models: string[] } }
  | { kind: "error"; author: "tiff"; body: { message: string } }
  | { kind: "question"; author: "tiff"; body: Record<string, unknown> };

export type SessionState = { messages: Msg[]; summary: string };

/** What a tool did: its answer for the model, and what the thread says. */
export type ToolOutcome =
  | { ok: true; value: unknown; label: string; said?: string; event?: EventDraft; media?: (MediaBlock | TextBlock)[]; detail?: Record<string, unknown>; cost?: ToolCost }
  | { ok: false; error: string; label: string; cost?: ToolCost };
/** What a tool spent on a call of its own (Research, 12.2): counted with hers. */
export type ToolCost = { usd: number | null; model: string };

export type TurnDeps = {
  model: ModelCall;
  modelName: string;
  system: string;
  tools: ToolDef[];
  runTool: (name: string, input: Record<string, unknown>) => Promise<ToolOutcome>;
  /** Keeps the conversation and the round's events; false: the turn has
      lost its hold on the session (another took it), so it stops. */
  save: (state: SessionState, events: EventDraft[], spentUsd: number) => Promise<boolean>;
  effort?: Effort;
  /** A person's Stop: the call in flight is let go, no tool after it runs,
      and the turn ends where it is, saved (STOP_NOTE). */
  signal?: AbortSignal;
  /** As she goes to answer, what sends her back once with what she missed
      (send-back.ts), given the person's message, the tools run this turn
      and the words she's answering with. */
  sendBack?: (message: string, ran: readonly string[], said: string) => string | null | Promise<string | null>;
  /** When, ms since the epoch, she's told to answer with what she has, as at
      the round cap: the turn runs inside a function that is stopped at its
      maxDuration, and a stopped turn says nothing at all. */
  answerBy?: number;
  now?: () => number;
  /** What she's at this second: each word of her reply as it comes, each
      tool as she begins it and as it runs. */
  live?: (l: Live) => void;
};

/** Rounds of tools before she's told to answer with what she has. A quote
    takes many more reads and writes than a question. */
export const MAX_ROUNDS = 24;
export const MAX_TOKENS = 16_000;
/** Seconds into a turn after which the next round is her answer: the routes'
    maxDuration is 300, and the answering round, with no tools, has the rest. */
export const ANSWER_BY_S = 210;
/** The conversation's budget before the oldest turns are folded, characters. */
export const FOLD_AT = 160_000;
/** What's kept unfolded, the newest turns, characters. */
export const KEEP = 60_000;
/** A tool's answer, at most, characters. */
const MAX_RESULT = 20_000;

const FAILED = "Tiff couldn't finish that. What she'd done is kept: say carry on.";

/** Said to her with the cap round, her tools gone: answer now. Without it
    she answered nothing (the 3465 dry run, 10 November 2026: 22 close looks,
    the 25th round came back empty, $1.66 for no answer). */
export const CAP_NOTE =
  "That's all the looking and changing this turn has room for. Answer now with what you have: what's on the quote, what you found, and what you didn't get to, so they can say carry on.";
/** What the thread says when the cap round still comes back with no words. */
export const CAP_EMPTY = "I ran out of steps before I could answer. What I'd done is kept: say carry on.";

/** Said to her where a person stopped her, so the next turn knows (bug 139,
    Isaac, 27 November 2026: "no way to stop tiff mid task"). */
export const STOP_NOTE =
  "They stopped you here, before you'd finished. What you'd changed before that is on the quote as it stands; don't carry on with the rest unless they ask.";
/** A call of hers a Stop came before: answered, so the conversation stays one the API takes back. */
export const STOPPED_CALL = "Not done: they stopped you before this ran.";

/** The request's messages with the cap note on the last of them, a user's. */
export function withCapNote(messages: readonly Msg[]): Msg[] {
  const note: Block = { type: "text", text: CAP_NOTE };
  const last = messages[messages.length - 1];
  if (last?.role === "user") return [...messages.slice(0, -1), { role: "user", content: [...last.content, note] }];
  return [...messages, { role: "user", content: [note] }];
}

/** The person's words onto the conversation: a message after one of their
    own (a turn that died before she answered) joins it. */
export function withMessage(messages: readonly Msg[], text: string): Msg[] {
  const last = messages[messages.length - 1];
  if (last?.role === "user") return [...messages.slice(0, -1), { role: "user", content: [...last.content, { type: "text", text }] }];
  return [...messages, { role: "user", content: [{ type: "text", text }] }];
}

/** Where a turn begins: a person's message, not a tool's answer. */
const startsTurn = (m: Msg) => m.role === "user" && m.content.some(isText) && !m.content.some((b) => b.type === "tool_result");

const sizeOf = (m: Msg) => JSON.stringify(m.content).length;

/** Where to fold: the index of the first message kept, at the start of a
    turn, so the newest `keep` characters (at least the last turn) stay
    whole. 0: nothing to fold. Pure. */
export function foldPoint(messages: readonly Msg[], foldAt = FOLD_AT, keep = KEEP): number {
  const total = messages.reduce((n, m) => n + sizeOf(m), 0);
  if (total <= foldAt) return 0;
  let kept = 0;
  let at = messages.length;
  for (let i = messages.length - 1; i > 0; i--) {
    kept += sizeOf(messages[i]!);
    if (startsTurn(messages[i]!)) {
      at = i;
      if (kept >= keep) break;
    }
  }
  return at >= messages.length ? 0 : at;
}

const FOLD_SYSTEM = [
  "You are Tiff, keeping your own notes on a quote you are working on with the business.",
  "Fold the earlier part of the conversation below into notes you will read in place of it:",
  "what the job is, what was said and by whom, what you assumed and why, what was asked and",
  "answered, what changed on the quote and why, and anything still open. Keep every figure,",
  "model and measurement exactly as given. Plain sentences, no headings. Nothing else.",
].join(" ");

/** A tool's answer in words, its pictures said as what they were. */
const resultWords = (b: ToolResultBlock) =>
  typeof b.content === "string" ? b.content : b.content.map((c) => (c.type === "text" ? c.text : c.type === "image" ? "[a picture]" : "[a document]")).join(" ");

/** The earlier conversation folded into the summary, by one model call. */
async function fold(deps: TurnDeps, state: SessionState, at: number): Promise<{ state: SessionState; usd: number | null; model: string }> {
  const old = state.messages.slice(0, at);
  const words = old
    .map((m) =>
      m.content
        .map((b) =>
          isText(b) ? `${m.role === "user" ? "The business" : "You"}: ${b.text}` : isToolUse(b) ? `You used ${b.name}: ${JSON.stringify(b.input)}` : b.type === "tool_result" ? `It answered: ${resultWords(b as ToolResultBlock).slice(0, 2000)}` : ""
        )
        .filter(Boolean)
        .join("\n")
    )
    .join("\n");
  const reply = await deps.model(
    {
      model: deps.modelName,
      system: FOLD_SYSTEM,
      tools: [],
      messages: [{ role: "user", content: [{ type: "text", text: `${state.summary ? `Your notes so far:\n${state.summary}\n\n` : ""}The conversation to fold in:\n${words}` }] }],
      effort: "low",
      maxTokens: 4000,
    },
    deps.signal
  );
  const summary = reply.content.filter(isText).map((b) => b.text).join("\n").trim();
  return { state: { summary: summary || state.summary, messages: state.messages.slice(at) }, usd: replyCost(reply), model: reply.model };
}

/** The messages as the model is sent them: the summary, when there is one,
    ahead of the first turn kept. */
export function sentMessages(state: SessionState): Msg[] {
  if (!state.summary) return state.messages;
  const notes: Block = { type: "text", text: `<your-notes-on-earlier-turns>\n${state.summary}\n</your-notes-on-earlier-turns>` };
  const [first, ...rest] = state.messages;
  if (!first) return [{ role: "user", content: [notes] }];
  return first.role === "user" ? [{ role: "user", content: [notes, ...first.content] }, ...rest] : [{ role: "user", content: [notes] }, ...state.messages];
}

/** What a looked-at file leaves in the conversation once she's seen it. */
export const FILE_SEEN = "The file itself isn't kept once you've looked at it: what you read of it is in your own words. Look at it again (look_at) to see it.";

/** The conversation without the files she's already seen. A photo or a PDF
    rides in the one request after she asks to look at it, and is then
    dropped: kept, a drawing set was sent again every round and stored in
    the session, 11 MB on 27 Proident (16 October), and the turn after it
    never finished. */
export function withoutFiles(messages: readonly Msg[]): Msg[] {
  return messages.map((m) => {
    if (m.role !== "user" || !m.content.some((b) => b.type === "tool_result" && Array.isArray(b.content) && b.content.some((c) => c.type !== "text"))) return m;
    return {
      ...m,
      content: m.content.map((b) => {
        if (b.type !== "tool_result" || !Array.isArray(b.content) || !b.content.some((c) => c.type !== "text")) return b;
        return { ...b, content: [...b.content.filter((c) => c.type === "text"), { type: "text" as const, text: FILE_SEEN }] };
      }),
    };
  });
}

/** The conversation at a point the API takes back: tool calls left with
    no answers (a round that died between the two) come off. */
export function settled(state: SessionState): SessionState {
  const last = state.messages[state.messages.length - 1];
  return last?.role === "assistant" && last.content.some(isToolUse) ? { ...state, messages: state.messages.slice(0, -1) } : state;
}

export type TurnEnd = { state: SessionState; spentUsd: number; ended: "done" | "cap" | "error" | "lost" | "stopped" };

export async function runTurn(start: SessionState, message: string, deps: TurnDeps): Promise<TurnEnd> {
  /* a session left with calls unanswered (one saved before that was fixed) is
     settled first, and one saved holding files has them dropped */
  let state: SessionState = { ...start, messages: withMessage(withoutFiles(settled(start).messages), message) };
  /* what's kept never holds a file: the request after a look carries it, the session doesn't */
  const save: TurnDeps["save"] = (s, ev, usd) => deps.save({ ...s, messages: withoutFiles(s.messages) }, ev, usd);
  let spent = 0;
  let priced = true;
  const models = new Set<string>();
  let rounds = 0;
  const ran: string[] = [];
  let sentBack = false;
  const add = (usd: number | null, model: string) => {
    models.add(model);
    if (usd == null) priced = false;
    else spent += usd;
  };
  const usage = (): EventDraft => ({ kind: "usage", author: "tiff", body: { usd: priced ? Math.round(spent * 10000) / 10000 : null, rounds, models: [...models] } });
  const stopping = () => deps.signal?.aborted === true;
  /* STOPPED: what she'd done is kept with what it cost, and she's told
     where she was stopped; the thread already says so (the person's Stop) */
  const stopNow = async (at: SessionState, events: EventDraft[]): Promise<TurnEnd> => {
    const kept = { ...at, messages: withMessage(at.messages, STOP_NOTE) };
    await save(kept, [...events, usage()], spent).catch(() => false);
    return { state: kept, spentUsd: spent, ended: "stopped" };
  };

  try {
    const at = foldPoint(state.messages);
    if (at > 0) {
      const f = await fold(deps, state, at);
      state = f.state;
      add(f.usd, f.model);
    }
    if (!(await save(state, [], spent))) return { state, spentUsd: spent, ended: "lost" };

    for (let round = 0; round <= MAX_ROUNDS; round++) {
      if (stopping()) return await stopNow(state, []);
      const atCap = round === MAX_ROUNDS || (deps.answerBy != null && round > 0 && (deps.now ?? Date.now)() >= deps.answerBy);
      rounds++;
      const reply = await deps.model(
        { model: deps.modelName, system: deps.system, tools: atCap ? [] : deps.tools, messages: atCap ? withCapNote(sentMessages(state)) : sentMessages(state), effort: deps.effort ?? "medium", maxTokens: MAX_TOKENS },
        deps.signal,
        deps.live
      );
      add(replyCost(reply), reply.model);
      /* she's seen any file this request carried: the rounds after don't send it again */
      state = { ...state, messages: withoutFiles(state.messages) };
      const events: EventDraft[] = [];
      const calls = reply.content.filter(isToolUse);
      /* the cap round with no words is still an answer, and never an empty
         message the next request would be refused for */
      const content = atCap && !reply.content.some((b) => isText(b) && b.text.trim()) ? [...reply.content, { type: "text" as const, text: CAP_EMPTY }] : reply.content;
      const said = content.filter(isText).map((b) => b.text).join("").trim();
      /* words said on the way to her tools are her working, not her answer:
         the panel folds them in with the steps (Isaac, 2026-10-17, option A
         of the working-notes mocks: "Worked through it · 26 steps") */
      /* going to answer with something missed, she's sent back once: what
         she said is then her working, and the note never reaches the thread */
      const back = calls.length === 0 && !atCap && !sentBack ? ((await deps.sendBack?.(message, ran, said)) ?? null) : null;
      if (said) events.push({ kind: "reply", author: "tiff", body: { text: said, ...(calls.length || back ? { working: true } : {}) } });
      state = { ...state, messages: [...state.messages, { role: "assistant", content }] };
      if (back) {
        sentBack = true;
        state = { ...state, messages: [...state.messages, { role: "user", content: [{ type: "text", text: back }] }] };
        if (!(await save(state, events, spent))) return { state, spentUsd: spent, ended: "lost" };
        continue;
      }

      /* every call she made is answered, however the round stopped: one that
         ran out of room mid-calls ("max_tokens") left calls the next request
         must answer, or the API refuses the whole conversation (the bench,
         9 October: 18 calls cut off at xhigh, the quote left at $1,061) */
      if (calls.length === 0) {
        events.push(usage());
        await save(state, events, spent);
        return { state, spentUsd: spent, ended: atCap ? "cap" : "done" };
      }

      /* her calls, each run through the same checks a person's edit is;
         a failure goes back to her as words, to say or put right */
      const results: ToolResultBlock[] = [];
      for (const call of calls) {
        /* stopped: none after this runs; each still gets its answer */
        if (stopping()) {
          results.push({ type: "tool_result", tool_use_id: call.id, content: STOPPED_CALL, is_error: true });
          continue;
        }
        ran.push(call.name);
        deps.live?.({ tool: call.name, text: "" });
        const out = await deps.runTool(call.name, call.input ?? {}).catch((): ToolOutcome => ({ ok: false, error: "That couldn't be done just now.", label: call.name }));
        if (out.cost) add(out.cost.usd, out.cost.model);
        /* a tool that couldn't keeps why, for the thread and for whoever looks into it */
        events.push({ kind: "tool", author: "tiff", body: { name: call.name, label: out.label, ok: out.ok, ...(out.ok && out.said ? { said: out.said } : {}), ...(!out.ok && out.error ? { said: out.error.slice(0, 300) } : {}), ...(out.ok && out.detail ? { detail: out.detail } : {}) } });
        if (out.ok && out.event) events.push(out.event);
        const words = out.ok ? JSON.stringify(out.value ?? null).slice(0, MAX_RESULT) : out.error;
        results.push({
          type: "tool_result",
          tool_use_id: call.id,
          /* a picture or a document she asked to look at rides with its words */
          content: out.ok && out.media?.length ? [...out.media, { type: "text", text: words }] : words,
          ...(out.ok ? {} : { is_error: true }),
        });
      }
      state = { ...state, messages: [...state.messages, { role: "user", content: results }] };
      if (stopping()) return await stopNow(state, events);
      if (!(await save(state, events, spent))) return { state, spentUsd: spent, ended: "lost" };
    }
    return { state, spentUsd: spent, ended: "cap" };
  } catch (err) {
    /* the call in flight let go by a Stop: stopped, not failed */
    if (stopping()) return await stopNow(settled(state), []);
    console.error("[quote-session] turn failed:", err);
    state = settled(state);
    await save(state, [{ kind: "error", author: "tiff", body: { message: FAILED } }, usage()], spent).catch(() => false);
    return { state, spentUsd: spent, ended: "error" };
  }
}
