import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { JobAsks } from "../job-asks";
import { JobScopeTab } from "../job-scope-tab";
import type { JobAsk } from "@/lib/jobs/job-asks";
import type { JobScopeRead } from "@/lib/jobs/job-scope";

/* TO ASK, beside the brief (join 3): one numbered list, answered in place. */

const asks: JobAsk[] = [
  {
    key: "a",
    q: "Which rooms count as living and bedroom areas, and is it ducted or split?",
    who: "Architect",
    from: "Drawings, page 27",
    source: "both",
    answer: null,
  },
  {
    key: "b",
    q: "Is kitchen and laundry exhaust ours?",
    who: "Builder",
    from: "",
    source: "supplied",
    answer: null,
  },
  {
    key: "c",
    q: "Who removes the old units?",
    who: "Builder",
    from: "",
    source: "brief",
    answer: {
      text: "The builder does.",
      said: "Builder",
      how: "site",
      at: "2026-11-27T23:00:00.000Z",
      by: "Sam",
    },
  },
];

it("numbers what's open, says who and where, and ticks what's answered", () => {
  render(<JobAsks asks={asks} onAnswer={jest.fn()} zone="Australia/Sydney" />);
  const card = screen.getByRole("region", { name: "To ask" });
  expect(within(card).getByText("2 open, 1 answered")).toBeTruthy();
  const rows = within(
    screen.getByRole("list", { name: "To ask" }),
  ).getAllByRole("listitem");
  expect(rows[0].textContent).toContain("1Which rooms count");
  expect(rows[0].textContent).toContain(
    "Architect. Drawings, page 27, in the supplied scope and the brief",
  );
  expect(rows[1].textContent).toContain("2Is kitchen");
  expect(rows[1].textContent).toContain("Builder. In the supplied scope");
  expect(rows[2].textContent).toContain("The builder does.");
  expect(rows[2].textContent).toContain("Builder, on site, Sat 28 Nov");
  expect(within(rows[2]).getByRole("button", { name: "Change" })).toBeTruthy();
});

it("opens an ask in place, starts on whoever it's for, and saves the answer with who and how", async () => {
  const onAnswer = jest.fn().mockResolvedValue(true);
  render(<JobAsks asks={asks} onAnswer={onAnswer} />);
  const first = within(
    screen.getByRole("list", { name: "To ask" }),
  ).getAllByRole("listitem")[0];
  fireEvent.click(within(first).getByRole("button", { name: "Answer" }));
  const save = screen.getByRole("button", {
    name: "Save the answer",
  }) as HTMLButtonElement;
  expect(save.disabled).toBe(true);
  expect(
    screen
      .getByRole("radio", { name: "Architect" })
      .getAttribute("aria-checked"),
  ).toBe("true");
  /* one open at a time */
  expect(
    (screen.getAllByRole("button", { name: "Answer" })[0] as HTMLButtonElement)
      .disabled,
  ).toBe(true);
  fireEvent.change(screen.getByLabelText("The answer"), {
    target: { value: " Ducted, bedrooms and living. " },
  });
  fireEvent.click(screen.getByRole("radio", { name: "Email" }));
  fireEvent.click(save);
  expect(onAnswer).toHaveBeenCalledWith(asks[0], {
    text: "Ducted, bedrooms and living.",
    said: "Architect",
    how: "email",
  });
  await waitFor(() =>
    expect(
      screen.queryByRole("button", { name: "Save the answer" }),
    ).toBeNull(),
  );
});

it("keeps the form open when the answer didn't save", async () => {
  const onAnswer = jest.fn().mockResolvedValue(false);
  render(<JobAsks asks={asks} onAnswer={onAnswer} />);
  fireEvent.click(screen.getAllByRole("button", { name: "Answer" })[0]);
  fireEvent.change(screen.getByLabelText("The answer"), {
    target: { value: "Ducted." },
  });
  fireEvent.click(screen.getByRole("button", { name: "Save the answer" }));
  await waitFor(() => expect(onAnswer).toHaveBeenCalled());
  expect(screen.getByRole("button", { name: "Save the answer" })).toBeTruthy();
});

it("draws nothing with nothing to ask, and no buttons where it can't be answered", () => {
  const { container } = render(<JobAsks asks={[]} />);
  expect(container.innerHTML).toBe("");
  render(<JobAsks asks={asks} />);
  expect(screen.queryByRole("button", { name: "Answer" })).toBeNull();
});

it("stands at the head of the Scope tab's rail, and the brief's To clarify goes", () => {
  const scope: JobScopeRead = {
    description: "Air for a house.",
    lede: "Air for a house. Ducted.",
    systems: [{ area: "House", kind: "ducted", text: "All rooms.", from: [] }],
    added: [],
    notOurs: [],
    clarify: [{ q: "Who removes the old units?", who: "Builder" }],
    updates: [],
    undoSaid: "",
    stamp: "s",
    writtenAt: "2026-11-28T00:00:00Z",
    canUndo: false,
    asks,
  };
  render(
    <JobScopeTab
      scope={scope}
      summary={{ fromQuote: null, description: "", read: true }}
    />,
  );
  /* the column is tiles: To ask says how many, and opens as a pop-up */
  const tile = screen.getByRole("button", { name: /^To ask/ });
  expect(tile).toHaveTextContent(`To ask${asks.filter((a) => !a.answer).length}`);
  expect(screen.queryByRole("region", { name: "To ask" })).toBeNull();
  fireEvent.click(tile);
  expect(within(screen.getByRole("dialog", { name: "To ask" })).getByRole("region", { name: "To ask" })).toBeTruthy();
  expect(screen.queryByRole("heading", { name: "To clarify" })).toBeNull();
});

describe("asking them by email (slice 3)", () => {
  const draft = {
    who: "the architect",
    asks: [{ key: "a", q: asks[0].q, from: "Drawings, page 27" }],
    people: [{ name: "Jo Bloggs", email: "jo@archi.test", role: "On the email of Tue 10 Nov" }],
    subject: "Job 3570: one question",
    message: "Hi,\n\n1. Which rooms?",
    ready: true,
  };

  it("offers each person's open asks once, drafts the email, and sends only on Send", async () => {
    const load = jest.fn().mockResolvedValue(draft);
    const send = jest.fn().mockResolvedValue(null);
    render(<JobAsks asks={asks} onAnswer={jest.fn()} asking={{ load, send }} />);
    expect(screen.getByRole("button", { name: "Ask the builder (1)" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Ask the architect (1)" }));
    expect(load).toHaveBeenCalledWith("Architect");
    const dialog = await screen.findByRole("dialog", { name: "Ask the architect" });
    await waitFor(() => expect(within(dialog).getByDisplayValue("Job 3570: one question")).toBeTruthy());
    expect(send).not.toHaveBeenCalled();
    /* nobody picked: nothing goes */
    fireEvent.click(within(dialog).getByRole("button", { name: "Send" }));
    expect(await within(dialog).findByText("Say who it's going to.")).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("checkbox", { name: /Jo Bloggs/ }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Send" }));
    await waitFor(() => expect(send).toHaveBeenCalledWith("Architect", { keys: ["a"], to: ["jo@archi.test"], subject: "Job 3570: one question", message: "Hi,\n\n1. Which rooms?" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("says when an ask was asked, and doesn't offer it again", () => {
    const sent = asks.map((a) => (a.key === "b" ? { ...a, asked: { at: "2026-11-28T22:00:00.000Z", to: "site@build.test", by: "Sam" } } : a));
    render(<JobAsks asks={sent} asking={{ load: jest.fn(), send: jest.fn() }} zone="Australia/Sydney" />);
    expect(screen.getByText("Asked Sun 29 Nov, by email, to site@build.test")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Ask the builder/ })).toBeNull();
  });
});

describe("Asked for", () => {
  it("lists the set's fine print with what covers it as last checked, then what's not ours", async () => {
    const { AskedFor } = await import("../asked-for");
    const base = { description: "", lede: "x", systems: [], added: [], notOurs: [], clarify: [], updates: [], undoSaid: "", stamp: "s", writtenAt: "", canUndo: false };
    const supplied = { lede: "", systems: [], fine: [{ text: "3-phase, EER 3.0 to 3.5", from: "Drawings, page 27" }, { text: "Ventilation to AS1668.2", from: "A000" }], notOurs: ["Fireproof downlight covers"], clarify: [] };
    const { unmount } = render(<AskedFor scope={{ ...base, supplied }} />);
    expect(screen.getByText("Traced when the quote's checked to send")).toBeTruthy();
    expect(screen.getByText("Not ours")).toBeTruthy();
    unmount();
    render(<AskedFor scope={{ ...base, supplied, checked: { at: "2026-11-28T22:00:00.000Z", covers: [{ n: 1, state: "priced", by: "Both outdoors 3-phase" }, { n: 2, state: "missing", by: "" }] } }} />);
    const rows = within(screen.getByRole("list", { name: "Asked for" })).getAllByRole("listitem");
    expect(rows.map((r) => r.textContent)).toEqual(["3-phase, EER 3.0 to 3.5Drawings, page 27. Both outdoors 3-phasePriced", "Ventilation to AS1668.2A000To ask", "Fireproof downlight coversNot ours"]);
  });
});

it("says when a filed email answers an ask, and Take the answer opens it filled in, by email", async () => {
  const replied = asks.map((a) => (a.key === "a" ? { ...a, reply: { text: "Bedrooms and living, ducted.", email: "e1", at: "2026-12-01T23:00:00.000Z", from: "Jo Bloggs" } } : a));
  const onAnswer = jest.fn().mockResolvedValue(true);
  render(<JobAsks asks={replied} onAnswer={onAnswer} zone="Australia/Sydney" />);
  expect(screen.getByText("Jo Bloggs's email of Wed 2 Dec answers this")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Take the answer" }));
  expect((screen.getByLabelText("The answer") as HTMLTextAreaElement).value).toBe("Bedrooms and living, ducted.");
  expect(screen.getByRole("radio", { name: "Email" }).getAttribute("aria-checked")).toBe("true");
  fireEvent.click(screen.getByRole("button", { name: "Save the answer" }));
  expect(onAnswer).toHaveBeenCalledWith(replied[0], { text: "Bedrooms and living, ducted.", said: "Architect", how: "email" });
});
