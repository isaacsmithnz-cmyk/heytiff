/* STOP TIFF MID TURN (bug 139, Isaac, 27 November 2026, quote 3569: "no way
   to stop tiff mid task"). A person's Stop lets go of the model call in
   flight, runs no tool after it, and ends the turn where it is: what she'd
   done kept, every call of hers answered so the next turn's request is one
   the API takes, and a note for her that she was stopped. Against a
   scripted model: nothing here calls the API. */
import { scripted, type ModelCall, type Msg } from "../model";
import { runTurn, STOP_NOTE, STOPPED_CALL, type EventDraft, type SessionState, type ToolOutcome, type TurnDeps } from "../turn";
import { stopsAfterTurn } from "../stopped";
import { turnTimes } from "../time-left";

const toolUse = (id: string, name: string, input: Record<string, unknown> = {}) => ({ type: "tool_use" as const, id, name, input });
const text = (t: string) => ({ type: "text" as const, text: t });

function deps(model: ModelCall, stop: AbortController, over: Partial<TurnDeps> = {}) {
  const saves: { state: SessionState; events: EventDraft[] }[] = [];
  const ran: string[] = [];
  const d: TurnDeps = {
    model,
    modelName: "claude-opus-5-5",
    system: "You are Tiff.",
    tools: [{ name: "add_line", description: "", input_schema: { type: "object" } }],
    runTool: async (name): Promise<ToolOutcome> => {
      ran.push(name);
      return { ok: true, value: { added: 1 }, label: "Added lines" };
    },
    save: async (state, events) => {
      saves.push({ state, events });
      return true;
    },
    signal: stop.signal,
    ...over,
  };
  return { d, saves, ran };
}

/** Every call of hers in a conversation has its answer straight after it. */
function answered(messages: readonly Msg[]): boolean {
  return messages.every((m, i) => {
    const calls = m.role === "assistant" ? m.content.filter((b) => b.type === "tool_use") : [];
    if (calls.length === 0) return true;
    const next = messages[i + 1];
    const ids = new Set((next?.content ?? []).flatMap((b) => (b.type === "tool_result" ? [b.tool_use_id] : [])));
    return calls.every((c) => ids.has((c as { id: string }).id));
  });
}

const lastWords = (messages: readonly Msg[]) => {
  const last = messages.at(-1)!;
  const t = last.content.at(-1)!;
  return t.type === "text" ? t.text : null;
};

it("runs no tool after a Stop, answers the ones it didn't run, and ends stopped with what she did kept", async () => {
  const stop = new AbortController();
  const model = scripted([
    { content: [text("Pricing the parts."), toolUse("a", "add_line"), toolUse("b", "add_line"), toolUse("c", "add_line")], stopReason: "tool_use" },
    { content: [text("Never reached.")], stopReason: "end_turn" },
  ]);
  const { d, saves, ran } = deps(model, stop, {
    runTool: async (name) => {
      ran.push(name);
      /* the Stop lands while her first write runs: that write finishes, none after it starts */
      stop.abort();
      return { ok: true, value: { added: 1 }, label: "Added lines" };
    },
  });
  const end = await runTurn({ messages: [], summary: "" }, "Quote a 16 kW ducted", d);
  expect(end.ended).toBe("stopped");
  expect(ran).toEqual(["add_line"]);
  expect(model.calls).toHaveLength(1);
  const kept = saves.at(-1)!;
  /* the line written stays, said in the thread, with what the turn cost */
  expect(kept.events.map((e) => e.kind)).toEqual(["reply", "tool", "usage"]);
  /* every call answered: b and c as not done */
  expect(answered(kept.state.messages)).toBe(true);
  const results = kept.state.messages.at(-1)!.content.filter((b) => b.type === "tool_result");
  expect(results.map((r) => (r as { content: unknown }).content)).toEqual([JSON.stringify({ added: 1 }), STOPPED_CALL, STOPPED_CALL]);
  expect(lastWords(kept.state.messages)).toBe(STOP_NOTE);
  expect(end.state).toEqual(kept.state);
});

it("lets go of the model call in flight on a Stop: stopped, not failed, and no more rounds", async () => {
  const stop = new AbortController();
  let calls = 0;
  const model: ModelCall = async (_req, signal) => {
    calls++;
    if (calls === 1) return { content: [toolUse("a", "add_line")], stopReason: "tool_use", model: "m", usage: { input_tokens: 0, output_tokens: 0 } };
    /* the second round is under way when the Stop comes */
    return new Promise((_, reject) => {
      signal?.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })));
      stop.abort();
    });
  };
  const { d, saves, ran } = deps(model, stop);
  const end = await runTurn({ messages: [], summary: "" }, "Quote a 16 kW ducted", d);
  expect(end.ended).toBe("stopped");
  expect(calls).toBe(2);
  expect(ran).toEqual(["add_line"]);
  const kept = saves.at(-1)!;
  /* no "couldn't finish": she was stopped, and the thread already says so */
  expect(kept.events.map((e) => e.kind)).toEqual(["usage"]);
  expect(answered(kept.state.messages)).toBe(true);
  expect(lastWords(kept.state.messages)).toBe(STOP_NOTE);
});

it("starts nothing when stopped before her first round, and the next message carries on normally", async () => {
  const stop = new AbortController();
  stop.abort();
  const model = scripted([{ content: [text("On it.")], stopReason: "end_turn" }]);
  const { d, saves } = deps(model, stop);
  const end = await runTurn({ messages: [], summary: "" }, "Quote a split", d);
  expect(end.ended).toBe("stopped");
  expect(model.calls).toHaveLength(0);

  /* the next turn, unstopped, goes to her with the note and the new words, one message the API takes */
  const next = scripted([{ content: [text("Carrying on.")], stopReason: "end_turn" }]);
  const again = deps(next, new AbortController());
  const after = await runTurn(saves.at(-1)!.state, "Carry on with just the units", again.d);
  expect(after.ended).toBe("done");
  const sent = next.calls[0]!.messages;
  expect(sent).toHaveLength(1);
  expect(sent[0]!.content.map((b) => (b.type === "text" ? b.text : b.type))).toEqual(["Quote a split", STOP_NOTE, "Carry on with just the units"]);
});

it("shows a Stop after the last of her work on the turn it stopped, though it was kept first", () => {
  const ev = (id: number, turnId: string | null, kind: string, body: Record<string, unknown> = {}) => ({ id, turnId, kind, body });
  const thread = [ev(1, "t1", "message"), ev(2, "t1", "tool"), ev(3, "t1", "milestone", { text: "Stopped", stop: true }), ev(4, "t1", "tool"), ev(5, "t1", "usage"), ev(6, null, "message", { queued: true })];
  expect(stopsAfterTurn(thread).map((e) => e.id)).toEqual([1, 2, 4, 5, 3, 6]);
  /* an Approved milestone stays where it was */
  const plain = [ev(1, "t1", "tool"), ev(2, null, "milestone", { text: "Approved" }), ev(3, "t2", "tool")];
  expect(stopsAfterTurn(plain).map((e) => e.id)).toEqual([1, 2, 3]);
});

it("leaves a stopped turn out of how long her turns take", () => {
  const at = (s: number) => new Date(Date.UTC(2026, 10, 27, 3, 0, s)).toISOString();
  const ev = (turnId: string, kind: string, s: number, body: Record<string, unknown> = {}) => ({ turnId, kind, at: at(s), body });
  const times = turnTimes([
    ev("t1", "message", 0),
    ev("t1", "usage", 50),
    ev("t2", "message", 60),
    ev("t2", "milestone", 62, { text: "Stopped", stop: true }),
    ev("t2", "usage", 64),
  ]);
  expect(times.map((t) => t.seconds)).toEqual([50]);
});
