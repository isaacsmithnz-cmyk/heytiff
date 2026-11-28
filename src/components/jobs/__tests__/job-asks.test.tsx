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
  expect(screen.getByRole("region", { name: "To ask" })).toBeTruthy();
  expect(screen.queryByRole("heading", { name: "To clarify" })).toBeNull();
});
