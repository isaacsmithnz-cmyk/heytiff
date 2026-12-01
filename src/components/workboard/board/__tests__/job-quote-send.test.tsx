import { act, fireEvent, render, screen } from "@testing-library/react";

const quoteSendOffered = jest.fn(async () => ({ offered: false, trial: false }));
const sendQuoteToSm8 = jest.fn();
jest.mock("@/app/actions/quote-sm8", () => ({
  quoteSendOffered: () => quoteSendOffered(),
  sendQuoteToSm8: (...a: unknown[]) => sendQuoteToSm8(...a),
}));

import { JobQuoteSend, type Sm8Parts } from "../job-quote-send";
import type { SendPlan } from "@/lib/quotes/sm8-send-plan";

/* the ServiceM8 card, drawn flat: the slot, then what Details holds */
const frame = ({ slot, details }: Sm8Parts) =>
  slot || details ? (
    <>
      {slot}
      {details}
    </>
  ) : null;

/* Isaac, 2026-10-05: "copy the scope and line items to service mate" — shown
   before anything is sent */
const answer = (plan: SendPlan | null, sent: { at: string; changed: boolean } | null = null) => {
  (global as unknown as { fetch: unknown }).fetch = jest.fn(async () => ({ json: async () => (plan ? { ok: true, plan, editDate: "2026-10-05 09:00:00", key: "k-1", sent } : { ok: false, reason: "no" }) }));
};

it("shows exactly what one press would send: the work order, its description, its lines and what comes off", async () => {
  answer({
    ok: true,
    status: { from: "Quote", to: "Work Order" },
    workDone: "Option 1: 3-head multi\n- Three high walls",
    lines: [{ name: "Option 1: 3-head multi, as per quote", quantity: 1, unitPriceCents: 1_150_000, unitCostCents: 700_000 }],
    remove: [{ uuid: "m-1", name: "As Per Quote" }],
    taxRateUuid: "gst",
    exGstCents: 1_150_000,
  });
  render(<JobQuoteSend job="j-1" visible frame={frame} />);
  expect(await screen.findByText("A Work Order")).toBeInTheDocument();
  expect(screen.getByText("Option 1: 3-head multi, as per quote, 1 × $11,500")).toBeInTheDocument();
  expect(screen.getByText("Comes off the job")).toBeInTheDocument();
  expect(screen.getByText("As Per Quote")).toBeInTheDocument();
  /* the description set out to read: its first line bold, its dashes bullets */
  expect(screen.getByText("Option 1: 3-head multi").tagName).toBe("B");
  expect(screen.getByText("Three high walls").tagName).toBe("LI");
});

it("says why it can't go, and shows nothing until an option is accepted", async () => {
  answer({ ok: false, why: "The accepted option has 2 still to price: ServiceM8 must get the whole quote." });
  const { unmount } = render(<JobQuoteSend job="j-1" visible frame={frame} />);
  expect(await screen.findByText("The accepted option has 2 still to price: ServiceM8 must get the whole quote.")).toBeInTheDocument();
  unmount();
  answer({ ok: false, why: "No option is marked accepted." });
  const { container } = render(<JobQuoteSend job="j-1" visible frame={frame} />);
  await new Promise((r) => setTimeout(r, 0));
  expect(container).toBeEmptyDOMElement();
});

it("offers the send where the owner has it on, with the edit date it was reviewed at, and says a trial run sent nothing", async () => {
  quoteSendOffered.mockResolvedValue({ offered: true, trial: true });
  sendQuoteToSm8.mockResolvedValue({ ok: true, trial: true, sent: 0, waiting: 0, failed: [] });
  answer({
    ok: true,
    status: { from: "Quote", to: "Work Order" },
    workDone: "Option 1: 3-head multi\n- Three high walls",
    lines: [{ name: "Option 1: 3-head multi, as per quote", quantity: 1, unitPriceCents: 1_150_000, unitCostCents: 700_000 }],
    remove: [{ uuid: "m-1", name: "As Per Quote" }],
    taxRateUuid: "gst",
    exGstCents: 1_150_000,
  });
  const { rerender } = render(<JobQuoteSend job="j-1" visible version="v1" frame={frame} />);
  const button = await screen.findByRole("button", { name: "Trial send to ServiceM8" });
  await act(async () => {
    fireEvent.click(button);
  });
  /* with the plan it was shown, for the server to check against */
  expect(sendQuoteToSm8).toHaveBeenCalledWith("j-1", expect.any(String), "2026-10-05 09:00:00", "k-1", "accepted");
  const said = "Trial run: every change was checked and logged, and nothing went to ServiceM8.";
  expect(await screen.findByText(said)).toBeInTheDocument();
  /* the quote changed: what the send said was about the version before */
  await act(async () => {
    rerender(<JobQuoteSend job="j-1" visible version="v2" frame={frame} />);
  });
  expect(screen.queryByText(said)).toBeNull();
});

it("can't send while the plan on screen was read for an older version of the quote", async () => {
  quoteSendOffered.mockResolvedValue({ offered: true, trial: false });
  answer({
    ok: true,
    status: { from: "Quote", to: "Work Order" },
    workDone: "Option 1: 3-head multi",
    lines: [{ name: "Option 1: 3-head multi, as per quote", quantity: 1, unitPriceCents: 1_150_000, unitCostCents: 700_000 }],
    remove: [],
    taxRateUuid: "gst",
    exGstCents: 1_150_000,
  });
  const { rerender } = render(<JobQuoteSend job="j-1" visible version="v1" frame={frame} />);
  const button = await screen.findByRole("button", { name: "Send to ServiceM8 as a work order" });
  expect(button).toBeEnabled();
  /* the re-read for v2 never answers */
  (global as unknown as { fetch: unknown }).fetch = jest.fn(() => new Promise(() => undefined));
  rerender(<JobQuoteSend job="j-1" visible version="v2" frame={frame} />);
  expect(screen.getByRole("button", { name: "Send to ServiceM8 as a work order" })).toBeDisabled();
});

it("offers no send where the owner hasn't switched it on", async () => {
  quoteSendOffered.mockResolvedValue({ offered: false, trial: false });
  answer({
    ok: true,
    status: { from: "Quote", to: "Work Order" },
    workDone: "Option 1: 3-head multi\n- Three high walls",
    lines: [{ name: "Option 1: 3-head multi, as per quote", quantity: 1, unitPriceCents: 1_150_000, unitCostCents: 700_000 }],
    remove: [{ uuid: "m-1", name: "As Per Quote" }],
    taxRateUuid: "gst",
    exGstCents: 1_150_000,
  });
  render(<JobQuoteSend job="j-1" visible frame={frame} />);
  expect(await screen.findByText("A Work Order")).toBeInTheDocument();
  expect(screen.queryByRole("button")).toBeNull();
});

/* Slice 7.3 (Isaac's go 2026-10-11, trial first): the approved quote sent as a quote */
it("sends the approved quote as a quote: its description and the job's, left a Quote; nothing until it's approved", async () => {
  quoteSendOffered.mockResolvedValue({ offered: true, trial: true });
  sendQuoteToSm8.mockResolvedValue({ ok: true, trial: true, sent: 0, waiting: 0, failed: [] });
  answer({
    ok: true,
    status: null,
    workDone: "Option 1: Ducted\n- PEA-M125HAA under the floor",
    jobDescription: "Option 1: Ducted",
    lines: [{ name: "As Per Quote", quantity: 1, unitPriceCents: 1_500_000, unitCostCents: 900_000 }],
    remove: [],
    taxRateUuid: "gst",
    exGstCents: 1_500_000,
  });
  const onSent = jest.fn();
  const { unmount } = render(<JobQuoteSend job="j-1" visible as="quote" onSent={onSent} frame={frame} />);
  expect(await screen.findByText("Stays a Quote")).toBeInTheDocument();
  expect(screen.getByText("Quote description")).toBeInTheDocument();
  expect(screen.getByText("Job description")).toBeInTheDocument();
  expect(screen.getAllByText("Option 1: Ducted")).toHaveLength(2);
  expect(screen.getByText("As Per Quote, 1 × $15,000")).toBeInTheDocument();
  expect((global as unknown as { fetch: jest.Mock }).fetch.mock.calls[0]![0]).toBe("/api/workboard/quote-send?job=j-1&as=quote");
  await act(async () => {
    fireEvent.click(await screen.findByRole("button", { name: "Trial send to ServiceM8" }));
  });
  expect(sendQuoteToSm8).toHaveBeenLastCalledWith("j-1", expect.any(String), "2026-10-05 09:00:00", "k-1", "quote");
  expect(onSent).toHaveBeenCalled();
  unmount();
  answer({ ok: false, why: "Approve the quote first: what goes to ServiceM8 is what you approved." });
  const { container } = render(<JobQuoteSend job="j-1" visible as="quote" frame={frame} />);
  await new Promise((r) => setTimeout(r, 0));
  expect(container).toBeEmptyDOMElement();
});

/* the ServiceM8 card (Isaac, 1 December 2026: "send to sm8 button which is
   always on display/sent to sm8 (date) if pressed, resend to sm8 if quote
   edited at all") */
const ducted: SendPlan = {
  ok: true,
  status: null,
  workDone: "",
  jobDescription: "Option 1: Ducted",
  lines: [{ name: "As Per Quote", quantity: 1, unitPriceCents: 1_500_000, unitCostCents: 900_000 }],
  remove: [],
  taxRateUuid: "gst",
  exGstCents: 1_500_000,
};

it("the approved quote's Send is in ServiceM8's green, then Sent and its day", async () => {
  quoteSendOffered.mockResolvedValue({ offered: true, trial: false });
  sendQuoteToSm8.mockResolvedValue({ ok: true, trial: false, sent: 1, waiting: 0, failed: [] });
  answer(ducted);
  const onSent = jest.fn();
  const { unmount } = render(<JobQuoteSend job="j-1" visible as="quote" onSent={onSent} frame={frame} />);
  const go = await screen.findByRole("button", { name: "Send to ServiceM8 as a quote" });
  expect(go).toHaveClass("pt-btn--sm8");
  await act(async () => {
    fireEvent.click(go);
  });
  expect(sendQuoteToSm8).toHaveBeenLastCalledWith("j-1", expect.any(String), "2026-10-05 09:00:00", "k-1", "quote");
  expect(onSent).toHaveBeenCalled();
  unmount();
  answer(ducted);
  render(<JobQuoteSend job="j-1" visible as="quote" sentAt="2026-10-21T04:00:00Z" frame={frame} />);
  expect(await screen.findByText("Sent to ServiceM8, Wed 21 Oct")).toBeInTheDocument();
  expect(screen.queryByRole("button")).toBeNull();
});

it("the work order says Sent and its day once it went, and Resend once the quote changed after", async () => {
  quoteSendOffered.mockResolvedValue({ offered: true, trial: false });
  const plan: SendPlan = { ...ducted, status: { from: "Quote", to: "Work Order" }, workDone: "Option 1: Ducted" };
  answer(plan, { at: "2026-12-01T03:00:00Z", changed: false });
  const { unmount } = render(<JobQuoteSend job="j-1" visible frame={frame} />);
  expect(await screen.findByText("Sent to ServiceM8, Tue 1 Dec")).toBeInTheDocument();
  expect(screen.queryByRole("button")).toBeNull();
  unmount();
  answer(plan, { at: "2026-12-01T03:00:00Z", changed: true });
  render(<JobQuoteSend job="j-1" visible frame={frame} />);
  expect(await screen.findByText("The quote changed after it went, Tue 1 Dec")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Resend to ServiceM8" })).toHaveClass("pt-btn--sm8");
});
