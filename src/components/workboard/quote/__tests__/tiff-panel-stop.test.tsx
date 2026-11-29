import { act, fireEvent, render, screen } from "@testing-library/react";
import { TiffPanel } from "../tiff-panel";

/* STOP TIFF (bug 139, Isaac, 27 November 2026, quote 3569: "no way to stop
   tiff mid task"). While she works the box's empty main button is Stop Tiff,
   and typing brings the ↑ back, so what you send still waits for her
   ("Tiff reads it when she's done"). Stop asks the route to stop her; the
   thread says who did, after the last of her work on that turn. */

const ev = (id: number, turnId: string | null, kind: string, author: string, body: Record<string, unknown>) => ({ id, turnId, kind, author, at: "", body });

const working = {
  ok: true,
  on: true,
  working: true,
  me: "u-isaac",
  names: {},
  events: [
    ev(1, "t1", "message", "u-isaac", { text: "A 16 kW ducted Mitsubishi, one zone a bedroom" }),
    ev(2, "t1", "tool", "tiff", { name: "add_line", label: "Added lines", ok: true, said: "2 lines" }),
    ev(3, null, "message", "u-isaac", { text: "Returns are 2A, 900 by 550", queued: true }),
  ],
};

const respond = (body: unknown) => ({ json: async () => body });
let posted: Record<string, unknown>[] = [];
let view: Record<string, unknown> = working;

beforeEach(() => {
  posted = [];
  view = working;
  (global as unknown as { fetch: unknown }).fetch = jest.fn(async (_url: string, init?: { body?: string }) => {
    if (init?.body) {
      const b = JSON.parse(init.body) as Record<string, unknown>;
      posted.push(b);
      if (b.op === "stop") return respond({ ok: true, stopped: true });
    }
    return respond(view);
  });
});

it("is Stop Tiff in the box while she works, the ↑ again once you type, and what you sent still waits for her", async () => {
  render(<TiffPanel job="j" onChanged={jest.fn()} />);
  const stop = await screen.findByRole("button", { name: "Stop Tiff" });
  expect(stop).toBeEnabled();
  expect(screen.queryByRole("button", { name: "Send to Tiff" })).toBeNull();
  expect(screen.getByText("Tiff reads it when she's done")).toBeInTheDocument();

  fireEvent.change(screen.getByRole("textbox", { name: "Message Tiff" }), { target: { value: "And a wall controller" } });
  expect(screen.queryByRole("button", { name: "Stop Tiff" })).toBeNull();
  expect(screen.getByRole("button", { name: "Send to Tiff" })).toBeInTheDocument();
});

it("stops her: asks the route, waits while she stops, and says who stopped her after the last of her work", async () => {
  render(<TiffPanel job="j" onChanged={jest.fn()} />);
  const stop = await screen.findByRole("button", { name: "Stop Tiff" });
  await act(async () => {
    fireEvent.click(stop);
  });
  expect(posted).toContainEqual({ job: "j", op: "stop" });
  expect(screen.getByRole("button", { name: "Stop Tiff" })).toBeDisabled();

  /* she's stopped: the step she was at landed after the Stop was kept, and the turn ended */
  view = {
    ...working,
    working: false,
    events: [
      ...working.events,
      ev(4, "t1", "milestone", "u-isaac", { text: "Stopped", stop: true }),
      ev(5, "t1", "tool", "tiff", { name: "add_line", label: "Added lines", ok: true, said: "1 line" }),
      ev(6, "t1", "usage", "tiff", { usd: 0.2, rounds: 3, models: [] }),
    ],
  };
  await act(async () => {
    await new Promise((r) => setTimeout(r, 1100));
  });
  const said = screen.getByText("Stopped by you");
  /* her working, folded now she's done: the step that landed after the Stop is above it */
  const last = screen.getAllByText("Worked through it").at(-1)!;
  expect(last.parentElement!.textContent).toContain("1 step");
  expect((last.compareDocumentPosition(said) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0).toBe(true);
  /* the box is hers again: no Stop, and the next message sends as any */
  expect(screen.queryByRole("button", { name: "Stop Tiff" })).toBeNull();
}, 10_000);

it("has no Stop while she isn't working", async () => {
  view = { ...working, working: false, events: working.events.slice(0, 2) };
  render(<TiffPanel job="j" onChanged={jest.fn()} />);
  await screen.findByText("A 16 kW ducted Mitsubishi, one zone a bedroom");
  expect(screen.queryByRole("button", { name: "Stop Tiff" })).toBeNull();
});
