/**
 * @jest-environment node
 */
/* The metered client, against the network rather than the SDK (a fake fetch
   answers what the real SDK sends). */
import { meteredClient } from "../client";

type Body = Record<string, unknown>;
const sent: Body[] = [];
let answers: ((body: Body) => Response)[] = [];
const realFetch = globalThis.fetch;
const realKey = process.env.ANTHROPIC_API_KEY;

const reply = (model: string, stop = "end_turn") =>
  new Response(
    JSON.stringify({
      id: "msg_1",
      type: "message",
      role: "assistant",
      model,
      content: [{ type: "text", text: "ok" }],
      stop_reason: stop,
      stop_sequence: null,
      usage: { input_tokens: 1000, output_tokens: 100 },
    }),
    { status: 200, headers: { "content-type": "application/json" } },
  );
const refused = () =>
  new Response(JSON.stringify({ type: "error", error: { type: "invalid_request_error", message: "no" } }), {
    status: 400,
    headers: { "content-type": "application/json" },
  });

let said: jest.SpyInstance;
beforeEach(() => {
  sent.length = 0;
  answers = [];
  process.env.ANTHROPIC_API_KEY = "test-key";
  said = jest.spyOn(console, "log").mockImplementation(() => {});
  globalThis.fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body ?? "{}")) as Body;
    sent.push(body);
    const next = answers.shift();
    return next ? next(body) : reply(String(body.model));
  }) as typeof fetch;
});
afterEach(() => said.mockRestore());
afterAll(() => {
  globalThis.fetch = realFetch;
  process.env.ANTHROPIC_API_KEY = realKey;
});

const ask = { model: "claude-opus-5", max_tokens: 100, messages: [{ role: "user" as const, content: "hi" }] };

it("logs what each call cost under its stage, from the model that answered", async () => {
  await meteredClient("receipt").messages.create(ask);
  expect(said.mock.calls.map((c) => String(c[0]))).toEqual([expect.stringMatching(/^\[kb-usage\] receipt claude-opus-5 in=1000 out=100 .*\$0\.00/)]);
  expect(sent.map((b) => b.model)).toEqual(["claude-opus-5"]);
});

it("tries Haiku first for a small job, and keeps its answer", async () => {
  const r = await meteredClient("summary", { cheapFirst: true }).beta.messages.create({
    ...ask,
    betas: ["server-side-fallback-2026-06-01"],
    fallbacks: [{ model: "claude-opus-4-8" }],
  } as never);
  expect((r as { model: string }).model).toBe("claude-haiku-5-5");
  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatchObject({ model: "claude-haiku-5-5" });
  expect(sent[0]!.fallbacks).toBeUndefined();
});

it("runs the call as written when Haiku refuses, errors or runs out of room", async () => {
  for (const first of [() => reply("claude-haiku-5-5", "refusal"), refused, () => reply("claude-haiku-5-5", "max_tokens")]) {
    sent.length = 0;
    answers = [first];
    const r = await meteredClient("summary", { cheapFirst: true }).messages.create(ask);
    expect((r as { model: string }).model).toBe("claude-opus-5");
    expect(sent.map((b) => b.model)).toEqual(["claude-haiku-5-5", "claude-opus-5"]);
  }
});

it("leaves a call that thinks, or one already on Haiku, alone", async () => {
  await meteredClient("valuation", { cheapFirst: true }).messages.create({ ...ask, thinking: { type: "adaptive" } } as never);
  await meteredClient("name", { cheapFirst: true }).messages.create({ ...ask, model: "claude-haiku-5-5" });
  expect(sent.map((b) => b.model)).toEqual(["claude-opus-5", "claude-haiku-5-5"]);
});
