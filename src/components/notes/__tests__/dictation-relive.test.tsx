import { readFileSync } from "fs";
import { join } from "path";
import { act, cleanup, render, screen } from "@testing-library/react";

jest.mock("@/lib/voice/chime", () => ({ playChime: jest.fn() }));
jest.mock("@/lib/voice/realtime-stream", () => ({
  openMicTap: () => mockOpenMicTap(),
  startRealtime: (opts: Opts) => mockStartRealtime(opts),
}));

import { heardAfter, MOST_RELIVES, useDictation } from "../dictation";

/* BUG 134 (Isaac, 27 November 2026, quote 3610: "cropping on spoken text";
   bug 53 before it, "text cut off as i speak"). While he talked, the live
   words stood at "There's an existing five-kilowatt Daikin..." and went no
   further while the wave moved on: the live session had broken after the
   first sentence, and nothing opened another. Now a break while you still
   talk opens another session, and its words carry on after the ones heard;
   at Stop, a recording whose live words have a gap is read from the
   recording, as before. */

type Opts = { tap: unknown; onText: (t: string) => void; onBreak?: () => void };

class FakeRecorder {
  static last: FakeRecorder | null = null;
  state: "inactive" | "recording" = "inactive";
  mimeType = "audio/webm";
  ondataavailable: ((e: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  constructor(public stream: MediaStream) {
    FakeRecorder.last = this;
  }
  start() {
    this.state = "recording";
  }
  stop() {
    this.state = "inactive";
    this.ondataavailable?.({ data: new Blob(["x"], { type: "audio/webm" }) });
    this.onstop?.();
  }
}

const tap = () => ({ rate: 16_000, overflowed: false, deliverTo: jest.fn(), close: jest.fn() });
const mockOpenMicTap = jest.fn(async () => tap());
let sessions: (Opts & { stop: jest.Mock; cancel: jest.Mock })[] = [];
const mockStartRealtime = jest.fn(async (opts: Opts) => {
  const s = { ...opts, stop: jest.fn(async () => "live words only"), cancel: jest.fn() };
  sessions.push(s);
  return { stop: s.stop, cancel: s.cancel };
});

const fakeStream = { getTracks: () => [{ stop: jest.fn() }] } as unknown as MediaStream;
const onTranscript = jest.fn();

function Probe() {
  const d = useDictation({ onTranscript, onError: jest.fn() });
  return (
    <>
      <button onClick={d.start}>start</button>
      <p data-testid="live">{d.interim}</p>
    </>
  );
}

const settle = async () => {
  await act(async () => {
    for (let i = 0; i < 20; i++) await Promise.resolve();
  });
};

beforeEach(() => {
  sessions = [];
  FakeRecorder.last = null;
  (globalThis as unknown as { MediaRecorder: unknown }).MediaRecorder = FakeRecorder;
  Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia: jest.fn(async () => fakeStream) } });
  global.fetch = jest.fn(async (url: unknown) =>
    String(url).endsWith("/token")
      ? { ok: true, json: async () => ({ token: "single-use", keyterms: [] }) }
      : { ok: true, json: async () => ({ text: "There's an existing five-kilowatt Daikin ducted in the roof, coming out" }) }
  ) as unknown as typeof fetch;
  window.history.replaceState({}, "", "/dashboard?voice=live");
});

afterEach(() => {
  cleanup();
  jest.clearAllMocks();
  window.history.replaceState({}, "", "/dashboard");
});

it("opens another live session when one breaks while you talk, and the words carry on after the ones heard", async () => {
  render(<Probe />);
  screen.getByText("start").click();
  await settle();
  expect(sessions).toHaveLength(1);

  await act(async () => sessions[0]!.onText("There's an existing five-kilowatt Daikin..."));
  await act(async () => sessions[0]!.onBreak?.());
  await settle();
  expect(sessions).toHaveLength(2);

  await act(async () => sessions[1]!.onText("ducted in the roof, coming out"));
  expect(screen.getByTestId("live").textContent).toBe("There's an existing five-kilowatt Daikin... ducted in the roof, coming out");
});

it("reads the recording at Stop once a live session broke, not the live words with their gap", async () => {
  render(<Probe />);
  screen.getByText("start").click();
  await settle();
  await act(async () => sessions[0]!.onText("There's an existing five-kilowatt Daikin..."));
  await act(async () => sessions[0]!.onBreak?.());
  await settle();

  await act(async () => FakeRecorder.last!.stop());
  await settle();

  expect(sessions[1]!.stop).not.toHaveBeenCalled();
  expect(sessions[1]!.cancel).toHaveBeenCalled();
  expect(onTranscript).toHaveBeenCalledWith("There's an existing five-kilowatt Daikin ducted in the roof, coming out", expect.anything());
});

it("keeps the live words at Stop when no session broke", async () => {
  render(<Probe />);
  screen.getByText("start").click();
  await settle();
  await act(async () => sessions[0]!.onText("live words only"));
  await act(async () => FakeRecorder.last!.stop());
  await settle();

  expect(sessions[0]!.stop).toHaveBeenCalled();
  expect(onTranscript).toHaveBeenCalledWith("live words only", expect.anything());
});

it("stops opening sessions when one breaks having heard nothing of its own, and never more than the most", async () => {
  render(<Probe />);
  screen.getByText("start").click();
  await settle();
  await act(async () => sessions[0]!.onText("one"));
  await act(async () => sessions[0]!.onBreak?.());
  await settle();
  /* the second breaks before it hears a word: a third would only break again */
  await act(async () => sessions[1]!.onBreak?.());
  await settle();
  expect(sessions).toHaveLength(2);
  expect(MOST_RELIVES).toBeGreaterThan(0);
});

it("opens none once Stop is pressed", async () => {
  render(<Probe />);
  screen.getByText("start").click();
  await settle();
  await act(async () => sessions[0]!.onText("one"));
  await act(async () => FakeRecorder.last!.stop());
  await act(async () => sessions[0]!.onBreak?.());
  await settle();
  expect(sessions).toHaveLength(1);
});

it("joins what was heard and what is heard now as one sentence", () => {
  expect(heardAfter("", "ducted")).toBe("ducted");
  expect(heardAfter("Daikin...", "")).toBe("Daikin...");
  expect(heardAfter("Daikin...", "ducted")).toBe("Daikin... ducted");
});

it("never clips the live words to a line: they wrap, with no ellipsis or line clamp", () => {
  const css = readFileSync(join(process.cwd(), "src/app/dashboard/shell.css"), "utf8");
  const rules = css.match(/[^{}]*(?:cv-live|wb2-lwbox|wb2-lw\b)[^{}]*\{[^}]*\}/g) ?? [];
  expect(rules.length).toBeGreaterThan(0);
  for (const r of rules) {
    const body = r.slice(r.indexOf("{"));
    expect(body).not.toMatch(/text-overflow\s*:\s*ellipsis|line-clamp|white-space\s*:\s*nowrap/);
  }
});
