/**
 * @jest-environment node
 */
/* A person's message to Tiff (slice 4.1): off until her model is chosen, so
   nothing is spent; only on a quote built on its lines; one turn at a time;
   the turn let go however it ends. */
jest.mock("server-only", () => ({}));
const readEngine = jest.fn(async () => "lines");
const namesBySignIn = jest.fn(async (): Promise<Record<string, string>> => ({}));
jest.mock("../../lines-server", () => ({ readEngine: () => readEngine(), namesBySignIn: (...a: unknown[]) => (namesBySignIn as jest.Mock)(...a) }));
const beginTurn = jest.fn();
const addEvents = jest.fn(async () => undefined);
const saveRound = jest.fn(async () => true);
const endTurn = jest.fn(async () => undefined);
const takeAnswers = jest.fn(async () => [] as { question: string; answer: string }[]);
const claimQueued = jest.fn(async (..._a: unknown[]): Promise<{ id: number; author: string; body: Record<string, unknown> }[]> => []);
const readOpenQuestions = jest.fn(async () => [] as { id: number; question: string; put: string }[]);
const stopAsked = jest.fn(async (..._a: unknown[]) => false);
jest.mock("../store-server", () => ({
  stopAsked: (...a: unknown[]) => (stopAsked as jest.Mock)(...a),
  readOpenQuestions: (...a: unknown[]) => (readOpenQuestions as jest.Mock)(...a),
  beginTurn: (...a: unknown[]) => beginTurn(...a),
  addEvents: (...a: unknown[]) => (addEvents as jest.Mock)(...a),
  saveRound: (...a: unknown[]) => (saveRound as jest.Mock)(...a),
  endTurn: (...a: unknown[]) => (endTurn as jest.Mock)(...a),
  takeAnswers: (...a: unknown[]) => (takeAnswers as jest.Mock)(...a),
  claimQueued: (...a: unknown[]) => (claimQueued as jest.Mock)(...a),
  readThread: async () => ({ session: null, events: [] }),
  liveWriter: () => ({ put: () => {}, done: async () => {} }),
}));
const answerQuestion = jest.fn(async (..._a: unknown[]): Promise<{ ok: true; goOn: boolean } | { ok: false; reason: string }> => ({ ok: true, goOn: false }));
jest.mock("../answers-server", () => ({ answerQuestion: (...a: unknown[]) => (answerQuestion as jest.Mock)(...a) }));
/* a tool run takes the design's units of a unit line off, as remove_line does (3581) */
let removedOnRun: string[] = [];
jest.mock("../tools-server", () => ({
  TIFF: "tiff",
  sessionTools: (_o: string, _j: string, _origin: unknown, removed?: (ids: string[]) => void) => async () => {
    if (removedOnRun.length) removed?.(removedOnRun);
    return { ok: true, value: null, label: "x" };
  },
}));
const followRemovedUnits = jest.fn(async (..._a: unknown[]) => 1);
jest.mock("../../design-units-server", () => ({ followRemovedUnits: (...a: unknown[]) => (followRemovedUnits as jest.Mock)(...a) }));
const readJobSources = jest.fn(async () => ({ sources: [] as { id: string; kind: string; label: string; text: string; at: string | null }[], left: 0 }));
jest.mock("../job-sources-server", () => ({ readJobSources: (...a: unknown[]) => (readJobSources as jest.Mock)(...a) }));
jest.mock("../model-server", () => ({
  sessionModelFor: () => process.env.QUOTE_SESSION_MODEL ?? null,
  chosenEffort: () => "medium",
  writeUpFirst: () => false,
  anthropicModel: () => {
    throw new Error("the real model is never reached in a test");
  },
}));

import { scripted } from "../model";
import { SESSION_OFF, startTurn, STOP_LOOK_MS, stopHere } from "../session-server";
import type { ModelCall } from "../model";

const session = { id: "s1", messages: [], summary: "", spentUsd: 1.5, turnId: null, turnSince: null };

beforeEach(() => {
  delete process.env.QUOTE_SESSION_MODEL;
  readEngine.mockResolvedValue("lines");
  beginTurn.mockReset().mockResolvedValue({ ok: true, session, turnId: "t1" });
  saveRound.mockClear();
  endTurn.mockClear();
  addEvents.mockClear();
});

it("is off, and spends nothing, until a model is chosen", async () => {
  expect(await startTurn("org", "job", "u1", "Quote a split")).toEqual({ ok: false, reason: SESSION_OFF, status: 409 });
  expect(beginTurn).not.toHaveBeenCalled();
});

it("works only on a quote built on its lines", async () => {
  readEngine.mockResolvedValue("old");
  expect(await startTurn("org", "job", "u1", "Quote a split", { modelName: "m" })).toMatchObject({ ok: false, status: 409 });
});

it("takes one turn at a time", async () => {
  beginTurn.mockResolvedValue({ ok: false, reason: "Tiff is still working on the last one." });
  expect(await startTurn("org", "job", "u1", "And another", { modelName: "m" })).toEqual({ ok: false, reason: "Tiff is still working on the last one.", status: 409 });
});

it("puts the person's words in the thread at once, opens with the job's, and runs the turn after", async () => {
  const model = scripted([{ content: [{ type: "text", text: "On it." }], stopReason: "end_turn" }]);
  const started = await startTurn("org", "job", "u1", "Quote this", { modelName: "claude-opus-5-5", model, brief: "Split in the main bedroom, 3.5 kW." });
  expect(started.ok).toBe(true);
  expect(addEvents).toHaveBeenCalledWith("org", "s1", "t1", [{ kind: "message", author: "u1", body: { text: "Quote this", read: true } }]);
  expect(model.calls).toHaveLength(0);
  const end = await (started as Extract<typeof started, { ok: true }>).run();
  expect(end.ended).toBe("done");
  expect(model.calls[0]!.messages[0]!.content[0]).toEqual({ type: "text", text: "<the-job>\nSplit in the main bedroom, 3.5 kW.\n</the-job>\n\nQuote this" });
  /* the session's cost runs on from what it had spent */
  expect(saveRound).toHaveBeenLastCalledWith("org", "s1", "t1", expect.anything(), 1.5, expect.anything());
  expect(endTurn).toHaveBeenCalledWith("s1", "t1");
});

/* the 3465 review, 5 November 2026: with no name, her notes gave Isaac's
   words to Luke, the tech the job's brief names */
it("names who is speaking before their words", async () => {
  namesBySignIn.mockResolvedValueOnce({ u1: "Isaac Smith" });
  const model = scripted([{ content: [{ type: "text", text: "On it." }], stopReason: "end_turn" }]);
  const started = await startTurn("org", "job", "u1", "Make it 14 kW", { modelName: "m", model, brief: "Ducted, 2 Irure St." });
  await (started as Extract<typeof started, { ok: true }>).run();
  expect(namesBySignIn).toHaveBeenCalledWith("org", ["u1"]);
  expect(model.calls[0]!.messages[0]!.content[0]).toEqual({ type: "text", text: "<the-job>\nDucted, 2 Irure St.\n</the-job>\n\nIsaac Smith says:\nMake it 14 kW" });
  /* the thread keeps their words as they said them */
  expect(addEvents).toHaveBeenCalledWith("org", "s1", "t1", [{ kind: "message", author: "u1", body: { text: "Make it 14 kW", read: true } }]);
});

it("lets the turn go when it fails", async () => {
  const model = scripted([]);
  const started = await startTurn("org", "job", "u1", "Quote this", { modelName: "m", model });
  await (started as Extract<typeof started, { ok: true }>).run();
  expect(endTurn).toHaveBeenCalledWith("s1", "t1");
});

it("tells her what was answered since her last turn, already on the quote", async () => {
  beginTurn.mockResolvedValue({ ok: true, session: { ...session, messages: [{ role: "user", content: [{ type: "text", text: "Quote a split" }] }, { role: "assistant", content: [{ type: "text", text: "Done." }] }] }, turnId: "t2" });
  takeAnswers.mockResolvedValueOnce([{ question: "Single or three phase?", answer: "Three phase" }]);
  const model = scripted([{ content: [{ type: "text", text: "Noted." }], stopReason: "end_turn" }]);
  const started = await startTurn("org", "job", "u1", "Carry on", { modelName: "m", model });
  await (started as Extract<typeof started, { ok: true }>).run();
  expect(model.calls[0]!.messages.at(-1)!.content).toEqual([{ type: "text", text: "They answered, and the quote was changed to match:\n- Single or three phase? Three phase\n\nCarry on" }]);
});

/* Isaac, 2026-10-11: "however I gave you the answers I should be able to do the same" */
it("puts her open questions before the person's own words, by number, to settle what they answer", async () => {
  beginTurn.mockResolvedValue({ ok: true, session: { ...session, messages: [{ role: "user", content: [{ type: "text", text: "Quote a split" }] }, { role: "assistant", content: [{ type: "text", text: "Done." }] }] }, turnId: "t3" });
  readOpenQuestions.mockResolvedValueOnce([
    { id: 41, question: "How long is the pipe run, indoor to outdoor?", put: "10 m" },
    { id: 42, question: "Does the pipe need cover up the rear wall?", put: "" },
  ]);
  const model = scripted([{ content: [{ type: "text", text: "Done." }], stopReason: "end_turn" }]);
  const started = await startTurn("org", "job", "u1", "Pipe run is 14 m and 2 lengths of cover", { modelName: "m", model });
  await (started as Extract<typeof started, { ok: true }>).run();
  expect(model.calls[0]!.messages.at(-1)!.content).toEqual([
    {
      type: "text",
      text: "Your questions still open, numbered as you asked them:\n1. How long is the pipe run, indoor to outdoor? (the quote has 10 m) [id 41]\n2. Does the pipe need cover up the rear wall? [id 42]\nWhere their words answer one, change the lines to match, then settle it by its id. To them, call each by its number, never its id.\n\nPipe run is 14 m and 2 lengths of cover",
    },
  ]);
});

/* Isaac, 2026-10-12: a tech quotes too, its money hidden */
it("tells her the person doesn't see prices, before their words", async () => {
  const model = scripted([{ content: [{ type: "text", text: "Done." }], stopReason: "end_turn" }]);
  const started = await startTurn("org", "job", "u-tech", "Pipe run is 14 m", { modelName: "m", model, noMoney: true });
  await (started as Extract<typeof started, { ok: true }>).run();
  const text = (model.calls[0]!.messages.at(-1)!.content as { text: string }[])[0]!.text;
  expect(text).toMatch(/doesn't see prices/);
  expect(text.endsWith("Pipe run is 14 m")).toBe(true);
});

/* a tech's no-prices rule stays in the thread: the office, speaking next,
   is told it sees prices again, once */
it("tells her when someone who sees prices speaks after a tech", async () => {
  const tech = [{ role: "user", content: [{ type: "text", text: `(The person you're talking with doesn't see prices: in what you say to them, give no price, cost, total or difference in dollars; talk about the work. A person with money access reviews the pricing.)\n\nPipe run is 14 m` }] }, { role: "assistant", content: [{ type: "text", text: "Done." }] }];
  beginTurn.mockResolvedValueOnce({ ok: true, session: { ...session, messages: tech }, turnId: "t5" });
  const model = scripted([{ content: [{ type: "text", text: "Done." }], stopReason: "end_turn" }]);
  const started = await startTurn("org", "job", "u1", "What does it come to?", { modelName: "m", model });
  await (started as Extract<typeof started, { ok: true }>).run();
  const text = (model.calls[0]!.messages.at(-1)!.content as { text: string }[])[0]!.text;
  expect(text).toBe("(The person you're talking with now sees prices: give them as you normally would.)\n\nWhat does it come to?");

  /* said once: after it, nothing more */
  const said = [...tech, { role: "user", content: [{ type: "text", text }] }, { role: "assistant", content: [{ type: "text", text: "$14,199.35 ex GST." }] }];
  beginTurn.mockResolvedValueOnce({ ok: true, session: { ...session, messages: said }, turnId: "t6" });
  const again = scripted([{ content: [{ type: "text", text: "Done." }], stopReason: "end_turn" }]);
  const next = await startTurn("org", "job", "u1", "And inc GST?", { modelName: "m", model: again });
  await (next as Extract<typeof next, { ok: true }>).run();
  expect((again.calls[0]!.messages.at(-1)!.content as { text: string }[])[0]!.text).toBe("And inc GST?");
});

/* Isaac's production test, 2026-10-12: a tapped "Research them on the web"
   sat until he typed; an answer that leaves her work starts her with it */
it("starts her on a tapped answer that leaves her work, with no words of the person's", async () => {
  beginTurn.mockResolvedValue({ ok: true, session: { ...session, messages: [{ role: "user", content: [{ type: "text", text: "Quote a split" }] }, { role: "assistant", content: [{ type: "text", text: "Done." }] }] }, turnId: "t4" });
  takeAnswers.mockResolvedValueOnce([{ question: "Web prices or allowances?", answer: "Research them on the web" }]);
  const model = scripted([{ content: [{ type: "text", text: "Looking." }], stopReason: "end_turn" }]);
  expect(await startTurn("org", "job", "u1", "", { modelName: "m", model })).toMatchObject({ ok: false, reason: "Say what the job is." });
  const started = await startTurn("org", "job", "u1", "", { modelName: "m", model, answered: true });
  await (started as Extract<typeof started, { ok: true }>).run();
  expect(model.calls[0]!.messages.at(-1)!.content).toEqual([
    { type: "text", text: "They answered, and the quote was changed to match:\n- Web prices or allowances? Research them on the web\n\nDo what that answer leaves you to do." },
  ]);
  /* the answer is in the thread already: no second message */
  expect(addEvents).not.toHaveBeenCalledWith("org", "s1", "t4", expect.anything());
});

/* 3421, 21 October: "Add an option for Linear Mitsubishi Zone kit" was typed
   into an empty conversation, not Read the job; she had none of ServiceM8's
   three options and built the whole job again */
it("opens a first turn of typed words with the job, every source of it, and only the first", async () => {
  readJobSources.mockResolvedValueOnce({
    sources: [
      { id: "sm8_quote", kind: "sm8_quote", label: "ServiceM8's quote", text: "Option 1 ducted\nOption 2 on/off zoning\nOption 3 high wall", at: null },
      { id: "note:1", kind: "note", label: "Note, 14 Oct, Luke", text: "Price on/off and linear zoning", at: null },
    ],
    left: 0,
  });
  const model = scripted([{ content: [{ type: "text", text: "On it." }], stopReason: "end_turn" }]);
  const started = await startTurn("org", "job", "u1", "Add an option for a linear zone kit", { modelName: "m", model });
  await (started as Extract<typeof started, { ok: true }>).run();
  expect(readJobSources).toHaveBeenCalledWith("org", "job");
  expect(model.calls[0]!.messages[0]!.content[0]).toEqual({
    type: "text",
    text: "<the-job>\n[ServiceM8's quote]\nOption 1 ducted\nOption 2 on/off zoning\nOption 3 high wall\n\n[Note, 14 Oct, Luke]\nPrice on/off and linear zoning\n</the-job>\n\nAdd an option for a linear zone kit",
  });
  /* the thread says what they typed, not that they pressed Read the job */
  expect(addEvents).toHaveBeenCalledWith("org", "s1", "t1", [{ kind: "message", author: "u1", body: { text: "Add an option for a linear zone kit" } }]);

  /* a later turn is the person's words alone */
  readJobSources.mockClear();
  beginTurn.mockResolvedValue({ ok: true, session: { ...session, messages: [{ role: "user", content: [{ type: "text", text: "earlier" }] }, { role: "assistant", content: [{ type: "text", text: "Done." }] }] }, turnId: "t2" });
  const later = scripted([{ content: [{ type: "text", text: "Changed." }], stopReason: "end_turn" }]);
  const next = await startTurn("org", "job", "u1", "Make it 5 zones", { modelName: "m", model: later });
  await (next as Extract<typeof next, { ok: true }>).run();
  expect(readJobSources).not.toHaveBeenCalled();
  expect(later.calls[0]!.messages.at(-1)!.content.at(-1)).toEqual({ type: "text", text: "Make it 5 zones" });
});

/* Isaac, 13 November 2026: "Build E, the answering while she works" */
describe("what was sent while she worked", () => {
  it("is taken when she's free, words together, as the one who sent them, with no second copy in the thread", async () => {
    namesBySignIn.mockResolvedValueOnce({ u2: "Isaac Smith" });
    claimQueued.mockResolvedValueOnce([
      { id: 9, author: "u2", body: { text: "How many metres of trunking down to the outdoor unit? 1", queued: true } },
      { id: 11, author: "u2", body: { text: "How far does each pump's line run? 5m a head", queued: true } },
    ]);
    const model = scripted([{ content: [{ type: "text", text: "Done." }], stopReason: "end_turn" }]);
    const started = await startTurn("org", "job", "u1", "", { modelName: "m", model, fromQueue: true });
    expect(started.ok).toBe(true);
    await (started as Extract<typeof started, { ok: true }>).run();
    expect(claimQueued).toHaveBeenCalledWith("org", "s1", "t1");
    expect(addEvents).not.toHaveBeenCalledWith("org", "s1", "t1", expect.arrayContaining([expect.objectContaining({ kind: "message" })]));
    const said = JSON.stringify(model.calls[0]!.messages[0]!.content);
    expect(said).toContain("Isaac Smith says:");
    expect(said).toContain("trunking down to the outdoor unit? 1");
    expect(said).toContain("5m a head");
    /* sent before they'd seen what she did with the last */
    expect(said).toContain("before they saw what you did with it");
  });

  it("lets go at once when someone else took them first", async () => {
    claimQueued.mockResolvedValueOnce([]);
    expect(await startTurn("org", "job", "u1", "", { modelName: "m", fromQueue: true })).toMatchObject({ ok: false, status: 409 });
    expect(endTurn).toHaveBeenCalledWith("s1", "t1");
  });

  it("says it in a line after answers alone", async () => {
    takeAnswers.mockResolvedValueOnce([{ question: "How many metres of cable?", answer: "15 (put on the line as Cable: 15 m)" }]);
    const model = scripted([{ content: [{ type: "text", text: "Now $6,995." }], stopReason: "end_turn" }]);
    const started = await startTurn("org", "job", "u1", "", { modelName: "m", model, answered: true, check: true });
    await (started as Extract<typeof started, { ok: true }>).run();
    expect(JSON.stringify(model.calls[0]!.messages[0]!.content)).toContain("Reply in one short line");
  });

  it("checks numbers put straight on their lines, once the last is answered", async () => {
    const model = scripted([{ content: [{ type: "text", text: "Checked." }], stopReason: "end_turn" }]);
    const started = await startTurn("org", "job", "u1", "", { modelName: "m", model, answered: true, check: true });
    await (started as Extract<typeof started, { ok: true }>).run();
    expect(JSON.stringify(model.calls[0]!.messages[0]!.content)).toContain("put straight on their lines as they typed them");
    expect(JSON.stringify(model.calls[0]!.messages[0]!.content)).not.toContain("Reply in one short line");
  });

  /* Isaac, 14 November 2026: "Yes get all done", the tap that failed while she worked */
  it("makes a tap given while she worked once she's free, and lets go when it leaves her nothing to do", async () => {
    answerQuestion.mockClear();
    claimQueued.mockResolvedValueOnce([{ id: 14, author: "u2", body: { text: "Three phase", tap: { event: 7, index: 1 }, question: "Which phase?", queued: true } }]);
    expect(await startTurn("org", "job", "u1", "", { modelName: "m", fromQueue: true })).toMatchObject({ ok: false, status: 409 });
    expect(answerQuestion).toHaveBeenCalledWith("org", "job", "u2", 7, 1, [], { inTurn: true, asEvent: 14 });
    expect(endTurn).toHaveBeenCalledWith("s1", "t1");
  });

  it("starts her on a tap that leaves her work, and gives her as words one that can't be made now", async () => {
    answerQuestion.mockResolvedValueOnce({ ok: true, goOn: true }).mockResolvedValueOnce({ ok: false, reason: "A line this answer changes has gone since." });
    claimQueued.mockResolvedValueOnce([
      { id: 15, author: "u2", body: { text: "Research it", tap: { event: 7, index: 0 }, question: "Which isolator?", queued: true } },
      { id: 16, author: "u2", body: { text: "Back wall", tap: { event: 8, index: 2 }, question: "Which wall?", queued: true } },
    ]);
    const model = scripted([{ content: [{ type: "text", text: "On it." }], stopReason: "end_turn" }]);
    const started = await startTurn("org", "job", "u1", "", { modelName: "m", model, fromQueue: true });
    await (started as Extract<typeof started, { ok: true }>).run();
    const said = JSON.stringify(model.calls[0]!.messages[0]!.content);
    expect(said).toContain("Which wall? Back wall");
    expect(said).toContain("Do what that answer leaves you to do.");
  });

  it("takes a tapped answer that leaves her work as one", async () => {
    claimQueued.mockResolvedValueOnce([{ id: 12, author: "u1", body: { text: "Research it", answered: 7, queued: true } }]);
    const model = scripted([{ content: [{ type: "text", text: "Looking." }], stopReason: "end_turn" }]);
    const started = await startTurn("org", "job", "u1", "", { modelName: "m", model, fromQueue: true });
    await (started as Extract<typeof started, { ok: true }>).run();
    expect(JSON.stringify(model.calls[0]!.messages[0]!.content)).toContain("Do what that answer leaves you to do.");
  });
});


/* bug 139 (Isaac, 27 November 2026: "no way to stop tiff mid task") */
describe("a person's Stop", () => {
  /** A model whose call waits until it's let go, as a long reply does. */
  const waiting = (): ModelCall & { calls: number } => {
    const m = Object.assign(
      (_req: unknown, signal?: AbortSignal) =>
        new Promise<never>((_, reject) => {
          m.calls++;
          signal?.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })));
        }),
      { calls: 0 }
    );
    return m as unknown as ModelCall & { calls: number };
  };

  it("found in the thread lets go of her call in flight, ends the turn stopped and lets the session go", async () => {
    stopAsked.mockReset().mockResolvedValue(false);
    const model = waiting();
    const started = await startTurn("org", "job", "u1", "Quote this", { modelName: "m", model });
    const running = (started as Extract<typeof started, { ok: true }>).run();
    await new Promise((r) => setTimeout(r, 10));
    expect(model.calls).toBe(1);
    stopAsked.mockResolvedValue(true);
    const end = await running;
    expect(end.ended).toBe("stopped");
    expect(stopAsked).toHaveBeenCalledWith("org", "s1", "t1");
    expect(endTurn).toHaveBeenCalledWith("s1", "t1");
  }, STOP_LOOK_MS * 4);

  it("landing on the instance running her lets go at once", async () => {
    stopAsked.mockReset().mockResolvedValue(false);
    const model = waiting();
    const started = await startTurn("org", "job", "u1", "Quote this", { modelName: "m", model });
    const running = (started as Extract<typeof started, { ok: true }>).run();
    await new Promise((r) => setTimeout(r, 10));
    expect(stopHere("t1")).toBe(true);
    expect((await running).ended).toBe("stopped");
    /* her turn over, there's nothing here to stop */
    expect(stopHere("t1")).toBe(false);
  });
});

/* 3581, 2 December 2026: the console she took off came back through the design's question */
it("follows the design's units whose lines she took off, as her turn ends", async () => {
  removedOnRun = ["obj_console"];
  followRemovedUnits.mockClear();
  const model = scripted([
    { content: [{ type: "tool_use", id: "c1", name: "remove_line", input: { id: "l1", version: 1, why: "later" } }], stopReason: "tool_use" },
    { content: [{ type: "text", text: "Taken off." }], stopReason: "end_turn" },
  ]);
  const started = await startTurn("org", "job", "u1", "Take the study off", { modelName: "m", model });
  if (!started.ok) throw new Error("not started");
  await started.run();
  expect(followRemovedUnits).toHaveBeenCalledWith("org", "job", ["obj_console"], "tiff");
  removedOnRun = [];
});

/* 3581: "1. Is 2 people right for the return visit?" in her words, never asked */
it("sends her back once with a question in her words that isn't on the job's questions", async () => {
  followRemovedUnits.mockClear();
  readOpenQuestions.mockResolvedValue([]);
  const model = scripted([
    { content: [{ type: "text", text: "Done.\n\n1. Is 2 people right for the return visit?" }], stopReason: "end_turn" },
    { content: [{ type: "text", text: "Done." }], stopReason: "end_turn" },
  ]);
  const started = await startTurn("org", "job", "u1", "Price the return visit", { modelName: "m", model });
  if (!started.ok) throw new Error("not started");
  await started.run();
  expect(model.calls).toHaveLength(2);
  expect(JSON.stringify(model.calls[1])).toContain("without asking (ask)");
  expect(followRemovedUnits).not.toHaveBeenCalled();
});
