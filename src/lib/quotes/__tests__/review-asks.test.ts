import { askFinding, isAskFinding, withAsks, WAIT_FIX } from "../review-asks";
import { askId, type JobAsk } from "@/lib/jobs/job-asks";
import type { QuoteReview, ReviewFinding } from "../review";

/* The job's open asks in the check before it's marked ready to send (join 3, slice 2). */

const ask = (key: string, q: string, answered = false): JobAsk => ({
  key,
  q,
  who: "Architect",
  from: "",
  source: "supplied",
  answer: answered
    ? {
        text: "Yes.",
        said: "Architect",
        how: "call",
        at: "2026-11-29T00:00:00.000Z",
        by: "Sam",
      }
    : null,
});
const hers: ReviewFinding = {
  id: "ab12c-1",
  kind: "look",
  option: null,
  topic: "Payment terms",
  words: "Payment is 10/90.",
  put: "",
  tab: "proposal",
  block: "payment",
  lineIds: [],
  answers: [],
  state: "open",
  picked: null,
  reason: "",
};
const review = (findings: ReviewFinding[]): QuoteReview => ({
  at: "2026-11-29T00:00:00.000Z",
  by: "u",
  stamp: "s",
  findings,
  usd: null,
});

const design = ask(
  "mechanical engineer design specification",
  "Can we have the mechanical engineer's design?",
);
const pwd = ask(
  "a102 20 l/s 40 l/s exhaust pwd room",
  "A102 shows 20 L/s and 40 L/s exhaust. Which room gets which rate?",
);

it("gives an ask a short id that stays while its words do", () => {
  expect(askId(design.key)).toMatch(/^ask-[0-9a-z]{1,6}$/);
  expect(askId(design.key)).toBe(askId(design.key));
  expect(askId(design.key)).not.toBe(askId(pwd.key));
});

it("asks to say it in the quote, or wait for it, as Tiff's findings do", () => {
  const f = askFinding({ ...design, who: "Builder" });
  expect(f).toMatchObject({
    kind: "ask",
    topic: "Still to ask",
    words: design.q,
    state: "open",
    tab: "proposal",
  });
  expect(f.answers.map((a) => a.label)).toEqual([
    "Say it in the quote",
    "Wait for it",
  ]);
  expect(f.answers[0].fix).toContain(
    'Still to ask the builder on the job: "Can we have',
  );
  expect(f.answers[1].fix).toBe(WAIT_FIX);
  expect(isAskFinding(f)).toBe(true);
  expect(isAskFinding(hers)).toBe(false);
});

it("puts the job's open asks after hers, and leaves out what's answered", () => {
  const r = withAsks(review([hers]), [
    design,
    ask("x", "Answered one?", true),
    pwd,
  ]);
  expect(r.findings.map((f) => f.words)).toEqual([
    "Payment is 10/90.",
    design.q,
    pwd.q,
  ]);
});

it("keeps what was done with an ask still open, drops one answered since, and adds one asked since", () => {
  const first = withAsks(review([hers]), [design, pwd]);
  const kept = {
    ...first,
    findings: first.findings.map((f) =>
      f.words === design.q ? { ...f, state: "kept" as const } : f,
    ),
  };
  const next = withAsks(kept, [
    design,
    ask("guest wing cabana", "Are the guest wing and cabana air conditioned?"),
  ]);
  expect(next.findings.map((f) => [f.words.slice(0, 12), f.state])).toEqual([
    ["Payment is 1", "open"],
    ["Can we have ", "kept"],
    ["Are the gues", "open"],
  ]);
});

it("is the same check when nothing's moved", () => {
  const first = withAsks(review([hers]), [design]);
  expect(withAsks(first, [design])).toBe(first);
  const none = review([hers]);
  expect(withAsks(none, [])).toBe(none);
});

it("is kept as an ask once stored, and Wait for it never goes to Tiff", () => {
  const { findingOf, fixesMessage } = jest.requireActual("../review");
  const f = askFinding(design);
  expect(findingOf(JSON.parse(JSON.stringify(f)))).toMatchObject({
    kind: "ask",
    id: f.id,
  });
  const waited = review([{ ...f, state: "fix", picked: 1 }]);
  expect(fixesMessage(waited)).toBe("");
  const said = review([{ ...f, state: "fix", picked: 0 }]);
  expect(fixesMessage(said)).toContain(
    'Still to ask the architect on the job: "Can we have the mechanical engineer',
  );
});

it("leaves a kept ask to the job's list, never hiding another ask by its topic", () => {
  const { carried } = jest.requireActual("../review");
  const kept = { ...askFinding(design), state: "kept" as const };
  expect(
    carried(review([kept]), [askFinding(pwd)]).map(
      (f: ReviewFinding) => f.words,
    ),
  ).toEqual([pwd.q]);
});
