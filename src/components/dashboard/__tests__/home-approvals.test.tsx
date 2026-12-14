/* HOME'S APPROVALS, LOOKED INTO BEFORE THEY'RE DECIDED (Isaac, 11 December
   2026: "you need to be able to look into it"; "Build" to
   https://claude.ai/artifact/15zHb2otVwSo133xSYmigE), and QUOTES WON. Made-up
   people and jobs throughout. */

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

import { act, render, screen, fireEvent, within, waitFor } from "@testing-library/react";
import { HomeDashboard } from "../home-dash";
import { WindowsContext, type WindowsApi } from "@/components/records/records-context";
import type { DashRow, HomeDash } from "@/lib/dashboard/home-dash";
import type { HomeApprovals, HomeSheet } from "@/lib/dashboard/home-approvals";
import { approvalDay } from "@/app/actions/home-dash";
import { approveWeek, sendBackWeek, undoApproveWeek } from "@/app/actions/timepay";
import { declineLeave } from "@/app/actions/leave";
import { approveClaim } from "@/app/actions/expenses";

const day = (date: string, over: Partial<HomeSheet["days"][number]> = {}): HomeSheet["days"][number] => ({
  date,
  word: "Normal",
  hours: 8,
  span: "7:00 am to 3:30 pm",
  checks: [],
  off: false,
  ...over,
});

const sheet = (staffId: string, name: string, checks: Record<string, string[]>): HomeSheet => {
  const dates = ["2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04"];
  return {
    staffId,
    name,
    period: "2026-11-30",
    range: "30 Nov to 6 Dec",
    worked: 40,
    ot: 0,
    toCheck: Object.keys(checks).length,
    days: [...dates.map((d) => day(d, { checks: checks[d] ?? [] })), day("2026-12-05", { off: true, hours: 0, span: null, word: "Off" })],
    pay: { normal: 38, ot15: 2, ot2: 0, paidAway: 0 },
  };
};

const approvals: HomeApprovals = {
  sheets: [sheet("s-alex", "Alex", { "2026-12-01": ["Over 10 hours"], "2026-12-03": ["No job on the day"] }), sheet("s-sam", "Sam", {})],
  leave: [
    {
      id: "lv-jo",
      staffId: "s-jo",
      name: "Jo",
      kind: "annual",
      kindWord: "Annual leave",
      startDate: "2026-12-21",
      endDate: "2026-12-22",
      hours: 15.2,
      note: "Family up north",
      certificate: null,
      balance: { now: 82.67, after: 67.47 },
      days: [
        { date: "2026-12-21", jobs: [], off: [] },
        { date: "2026-12-22", jobs: [{ jobUuid: "j-3640", number: "3640", hue: "blue", place: "Sampleton", times: "7:30 am to 3:30 pm" }], off: [{ name: "Priya", kind: "Annual leave" }] },
      ],
      jobs: 1,
    },
  ],
  claims: [
    {
      id: "cl-sam",
      staffId: "s-sam",
      name: "Sam",
      amount: 86.4,
      gst: 7.85,
      supplier: "Hardware Co",
      description: "Copper fittings, ran short on site",
      category: "Materials",
      expenseDate: "2026-12-04",
      jobLabel: null,
      fuel: null,
      receipts: [],
    },
  ],
};

const won = (n: number, over: Partial<DashRow> = {}): DashRow => ({
  key: `won:${n}`,
  jobUuid: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
  day: "2026-12-03",
  number: String(3500 + n),
  hue: "blue",
  title: `Client ${n}, $${n},000`,
  sub: "Won Thu 3 Dec, quote sent Mon 23 Nov",
  days: 7,
  tone: null,
  value: 1000 * n,
  ...over,
});

const dash = (over: Partial<HomeDash> = {}): HomeDash => ({
  today: "2026-12-10",
  birthdays: [],
  can: { money: true, finance: false, approvals: true, team: true },
  waiting: [],
  toQuote: [],
  won: [won(1, { toBook: true }), won(2), won(3, { done: true })],
  initial: [],
  returns: [],
  done: [],
  blank: [],
  approvals,
  target: 20,
  ...over,
});

const toast = jest.fn();
const show = (d = dash()) =>
  render(
    <WindowsContext.Provider value={{ toast } as unknown as WindowsApi}>
      <HomeDashboard dash={d} money={null} />
    </WindowsContext.Provider>,
  );

beforeEach(() => {
  jest.clearAllMocks();
  (approvalDay as jest.Mock).mockResolvedValue({
    ok: true,
    lines: [
      { title: "Clocked on", sub: "6:50 am", late: null },
      { title: "Job 3502", sub: "Lorem Bay, 7:45 am to 12:40 pm", late: "Booked to 12:00 pm" },
    ],
    booked: [
      { jobUuid: "j-3502", number: "3502", where: "Lorem Bay", times: "7:45 am to 12:00 pm", state: "Ran over" },
      { jobUuid: "j-3612", number: "3612", where: "Exampleton", times: "1:30 pm to 3:30 pm", state: "No time logged" },
    ],
  });
});

const card = () => screen.getByRole("complementary", { name: "Approvals" });

it("(F) nothing is approved from the list: each row says where it's at", () => {
  show();
  expect(within(card()).queryByRole("button", { name: /^Approve/ })).toBeNull();
  expect(within(card()).getByRole("button", { name: /Alex.*2 days to check/ })).toBeTruthy();
  expect(within(card()).getByRole("button", { name: /Sam.*Ready/ })).toBeTruthy();
  expect(within(card()).getByRole("button", { name: /Jo, 21 to 22 Dec.*1 job booked/ })).toBeTruthy();
  expect(within(card()).getByRole("button", { name: /Sam, \$86\.40.*No receipt/ })).toBeTruthy();
  /* no counts in the titles (rule 29) */
  expect(within(card()).getByRole("heading", { name: "Approvals" })).toBeTruthy();
  expect(within(card()).getByRole("heading", { name: "Timesheets" })).toBeTruthy();
});

it("(F) a timesheet opens on its first day to check, with how the day went and what was booked", async () => {
  show();
  fireEvent.click(within(card()).getByRole("button", { name: /Alex/ }));
  const review = screen.getByRole("dialog", { name: "Approval" });
  expect(within(review).getByRole("heading", { name: "Alex's timesheet" })).toBeTruthy();
  expect(within(review).getByRole("option", { name: /Tue 1 Dec/ }).getAttribute("aria-selected")).toBe("true");
  expect(within(review).getByText("Over 10 hours")).toBeTruthy();
  expect(approvalDay).toHaveBeenCalledWith("s-alex", "2026-12-01");
  await waitFor(() => expect(within(review).getByText("Ran over")).toBeTruthy());
  expect(within(review).getByText("No time logged")).toBeTruthy();
  expect(within(review).getByText(/ran over, booked to 12:00 pm/)).toBeTruthy();
  /* another day */
  fireEvent.click(within(review).getByRole("option", { name: /Thu 3 Dec/ }));
  expect(within(review).getByText("No job on the day")).toBeTruthy();
  expect(approvalDay).toHaveBeenCalledWith("s-alex", "2026-12-03");
  /* what goes to payroll */
  expect(within(review).getByText("Time and a half")).toBeTruthy();
});

it("(F) Approve timesheet closes the review, drops the row, and Undo puts it back", async () => {
  (approveWeek as jest.Mock).mockResolvedValue({ ok: true });
  (undoApproveWeek as jest.Mock).mockResolvedValue({ ok: true });
  show();
  fireEvent.click(within(card()).getByRole("button", { name: /Alex/ }));
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Approve timesheet" }));
  });
  expect(approveWeek).toHaveBeenCalledWith("s-alex", "2026-11-30");
  expect(screen.queryByRole("dialog", { name: "Approval" })).toBeNull();
  expect(within(card()).queryByRole("button", { name: /Alex/ })).toBeNull();
  expect(toast).toHaveBeenCalledWith("Alex's timesheet approved", expect.any(Function));
  await act(async () => {
    await toast.mock.calls[0][1]();
  });
  expect(undoApproveWeek).toHaveBeenCalledWith("s-alex", "2026-11-30");
  expect(within(card()).getByRole("button", { name: /Alex/ })).toBeTruthy();
});

it("(F) Send back names the days to check and needs what to fix", async () => {
  (sendBackWeek as jest.Mock).mockResolvedValue({ ok: true });
  show();
  fireEvent.click(within(card()).getByRole("button", { name: /Alex/ }));
  fireEvent.click(screen.getByRole("button", { name: "Send back" }));
  const send = screen.getByRole("button", { name: "Send back to Alex" }) as HTMLButtonElement;
  expect(send.disabled).toBe(true);
  expect((screen.getByRole("checkbox", { name: /Tue 1 Dec/ }) as HTMLInputElement).checked).toBe(true);
  expect((screen.getByRole("checkbox", { name: /Mon 30 Nov/ }) as HTMLInputElement).checked).toBe(false);
  fireEvent.change(screen.getByLabelText("What should Alex fix"), { target: { value: "Which job on Thursday?" } });
  await act(async () => {
    fireEvent.click(send);
  });
  expect(sendBackWeek).toHaveBeenCalledWith("s-alex", "2026-11-30", "Which job on Thursday?", ["2026-12-01", "2026-12-03"]);
  expect(toast).toHaveBeenCalledWith("Sent back to Alex", expect.any(Function));
});

it("(F) Ask about a day sends back that day only", () => {
  show();
  fireEvent.click(within(card()).getByRole("button", { name: /Alex/ }));
  fireEvent.click(screen.getByRole("button", { name: "Ask Alex about Tue" }));
  expect((screen.getByRole("checkbox", { name: /Tue 1 Dec/ }) as HTMLInputElement).checked).toBe(true);
  expect((screen.getByRole("checkbox", { name: /Thu 3 Dec/ }) as HTMLInputElement).checked).toBe(false);
});

it("(F) ‹ › go through every approval, and leave shows the days with the jobs and who else is off", async () => {
  (declineLeave as jest.Mock).mockResolvedValue({ ok: true });
  show();
  fireEvent.click(within(card()).getByRole("button", { name: /Sam.*Ready/ }));
  expect((screen.getByRole("button", { name: "The approval before" }) as HTMLButtonElement).disabled).toBe(false);
  fireEvent.click(screen.getByRole("button", { name: "The next approval" }));
  const review = screen.getByRole("dialog", { name: "Approval" });
  expect(within(review).getByRole("heading", { name: "Jo's annual leave" })).toBeTruthy();
  expect(within(review).getByText("82 h 40 m")).toBeTruthy();
  expect(within(review).getByText("Family up north")).toBeTruthy();
  expect(within(review).getByText("Sampleton")).toBeTruthy();
  expect(within(review).getByText("Priya is off")).toBeTruthy();
  expect(within(review).getByText("Nothing booked, nobody else off.")).toBeTruthy();
  fireEvent.click(within(review).getByRole("button", { name: "Decline" }));
  const decline = screen.getByRole("button", { name: "Decline leave" }) as HTMLButtonElement;
  expect(decline.disabled).toBe(true);
  fireEvent.change(screen.getByLabelText("Why, for Jo"), { target: { value: "Short on the 22nd" } });
  await act(async () => {
    fireEvent.click(decline);
  });
  expect(declineLeave).toHaveBeenCalledWith("lv-jo", "Short on the 22nd");
  expect(toast).toHaveBeenCalledWith("Jo's leave declined", undefined);
});

it("(F) a claim shows what it was for and their day, and is approved from its review", async () => {
  (approveClaim as jest.Mock).mockResolvedValue({ ok: true });
  show();
  fireEvent.click(within(card()).getByRole("button", { name: /Sam, \$86\.40/ }));
  const review = screen.getByRole("dialog", { name: "Approval" });
  expect(within(review).getByText("No receipt")).toBeTruthy();
  expect(within(review).getByText("Their own money")).toBeTruthy();
  expect(within(review).getByText("Copper fittings, ran short on site")).toBeTruthy();
  expect(approvalDay).toHaveBeenCalledWith("s-sam", "2026-12-04");
  expect((screen.getByRole("button", { name: "The next approval" }) as HTMLButtonElement).disabled).toBe(true);
  await act(async () => {
    fireEvent.click(within(review).getByRole("button", { name: "Approve claim" }));
  });
  expect(approveClaim).toHaveBeenCalledWith("cl-sam");
  expect(within(card()).queryByRole("button", { name: /Sam, \$86\.40/ })).toBeNull();
});

it("(F) Hours to check counts the days on the timesheets, and opens the ones to look at", () => {
  show();
  fireEvent.click(screen.getByRole("button", { name: /Hours to check 2 days On 1 timesheet/ }));
  const list = screen.getByRole("dialog", { name: "Hours to check" });
  fireEvent.click(within(list).getByRole("button", { name: /Alex/ }));
  expect(screen.queryByRole("dialog", { name: "Hours to check" })).toBeNull();
  expect(screen.getByRole("heading", { name: "Alex's timesheet" })).toBeTruthy();
});

it("(F) Quotes won: Book on one still to book, Booked or Done on the rest", () => {
  show();
  fireEvent.click(screen.getByRole("tab", { name: "Quotes won" }));
  const work = screen.getByRole("region", { name: "The work" });
  const rows = within(work).getAllByRole("listitem");
  expect(rows).toHaveLength(3);
  expect(within(rows[0]).getByRole("button", { name: "Book" })).toBeTruthy();
  expect(rows[1].textContent).toContain("Booked");
  expect(rows[2].textContent).toContain("Done");
  expect(rows[0].textContent).toContain("Won Thu 3 Dec, quote sent Mon 23 Nov");
  fireEvent.click(within(rows[0]).getByRole("button", { name: "Book" }));
  expect(screen.getByLabelText(/3501, drag onto a day/)).toBeTruthy();
});
