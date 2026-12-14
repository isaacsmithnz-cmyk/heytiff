/* HOME, THE DASHBOARD (Isaac, 10 December 2026, "Yes, build it"): the
   figures, the work's tabs and Approvals out of what the page read; a
   figure opens its whole list. */

jest.mock("next/navigation", () => ({ useRouter: () => ({ push: jest.fn(), replace: jest.fn(), refresh: jest.fn() }) }));
jest.mock("@/components/tiff/modal/tiff-context", () => ({ useTiff: () => ({ open: jest.fn(), isOpen: false, openedBy: null }) }));
jest.mock("@/components/notes/tiff-mark", () => ({ TiffGlyph: () => null }));
jest.mock("@/components/making/task-form", () => ({ TaskForm: () => null }));
jest.mock("@/components/shell/open-tabs", () => ({ openInTab: jest.fn() }));
jest.mock("@/app/actions/home-dash", () => ({ markJobChecked: jest.fn(), approvalDay: jest.fn() }));
jest.mock("@/app/actions/home-ask", () => ({ askToFillIn: jest.fn() }));
jest.mock("@/app/actions/home-book", () => ({ readBookWeek: jest.fn(() => new Promise(() => {})), bookFromHome: jest.fn(), undoHomeBooking: jest.fn() }));
jest.mock("@/app/actions/timepay", () => ({ approveWeek: jest.fn(), sendBackWeek: jest.fn(), undoApproveWeek: jest.fn(), undoSendBack: jest.fn() }));
jest.mock("@/app/actions/leave", () => ({ approveLeave: jest.fn(), declineLeave: jest.fn() }));
jest.mock("@/app/actions/expenses", () => ({ approveClaim: jest.fn(), declineClaim: jest.fn() }));

import { render, screen, fireEvent, within } from "@testing-library/react";
import { HomeDashboard } from "../home-dash";
import type { DashRow, HomeDash } from "@/lib/dashboard/home-dash";

const row = (n: number, over: Partial<DashRow> = {}): DashRow => ({
  key: `r${n}`,
  jobUuid: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
  day: "2026-12-01",
  number: String(3000 + n),
  hue: "blue",
  title: `Client ${n}`,
  sub: "Unit 4, Sample St",
  days: n,
  tone: n > 10 ? "late" : null,
  value: 1_000 * n,
  ...over,
});

const dash = (over: Partial<HomeDash> = {}): HomeDash => ({
    today: "2026-12-10",
    birthdays: [],
    can: { money: true, finance: false, approvals: true, team: true },
    waiting: [row(1), row(12)],
    toQuote: Array.from({ length: 7 }, (_, i) => row(20 + i)),
    won: [],
    initial: [row(3, { hours: 18 })],
    returns: [],
    done: [row(4)],
    blank: [],
    approvals: { sheets: [], leave: [], claims: [] },
    target: 20,
    ...over,
  });

it("(F) shows the four figures, money where it may be seen", () => {
  render(<HomeDashboard dash={dash()} money={null} />);
  expect(screen.getByRole("button", { name: /Quotes waiting \$13,000 2 quotes, 1 to chase/ })).toBeTruthy();
  expect(screen.getByRole("button", { name: /Accepted to book \$3,000 1 job, 18 h of labour/ })).toBeTruthy();
  expect(screen.getByRole("button", { name: /Ready to invoice \$4,000/ })).toBeTruthy();
  expect(screen.getByRole("button", { name: /Hours to check 0 days/ })).toBeTruthy();
});

it("(F) counts instead of dollars for someone who can't see money, and no Approvals without the right", () => {
  render(<HomeDashboard dash={dash({ can: { money: false, finance: false, approvals: false, team: false }, approvals: null })} money={null} />);
  expect(screen.getByRole("button", { name: /Quotes waiting 2 quotes/ })).toBeTruthy();
  expect(screen.queryByText(/\$/)).toBeNull();
  expect(screen.queryByRole("complementary", { name: "Approvals" })).toBeNull();
  expect(screen.queryByRole("button", { name: /Hours to check/ })).toBeNull();
});

it("(F) lists five, then N more, which opens the whole list oldest first", () => {
  render(<HomeDashboard dash={dash()} money={null} />);
  const work = screen.getByRole("region", { name: "The work" });
  expect(within(work).getAllByRole("button", { name: "Build quote" })).toHaveLength(5);
  fireEvent.click(within(work).getByRole("button", { name: "2 more" }));
  const panel = screen.getByRole("dialog", { name: "Quotes to do" });
  const rows = within(panel).getAllByRole("listitem");
  expect(rows).toHaveLength(7);
  expect(rows[0].textContent).toContain("3026");
});

it("(F) a figure opens its list, and pressed again closes it", () => {
  render(<HomeDashboard dash={dash()} money={null} />);
  const fig = screen.getByRole("button", { name: /Quotes waiting/ });
  fireEvent.click(fig);
  expect(within(screen.getByRole("dialog", { name: "Quotes waiting" })).getAllByRole("button", { name: "Open quote" })).toHaveLength(2);
  fireEvent.click(fig);
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("(F) Book opens the team's week in the card", () => {
  render(<HomeDashboard dash={dash()} money={null} />);
  fireEvent.click(screen.getByRole("tab", { name: /Jobs to book/ }));
  fireEvent.click(screen.getByRole("button", { name: "Book" }));
  expect(screen.getByRole("button", { name: "Cancel" })).toBeTruthy();
  expect(screen.getByLabelText(/3003, drag onto a day/)).toBeTruthy();
});
