import { act, cleanup, createEvent, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ScheduleBoard, clearParked } from "../schedule-board";
import { WindowsContext } from "@/components/records/records-context";
import type { PanelJob, SchedulePage } from "@/lib/schedule/schedule-page-query";
import type { SchedulePayload } from "@/lib/workboard/schedule-query";

/* The Schedule, as Isaac walked it on 25 October 2026: Open display kept
   through a change of view, the title saying only what the pager doesn't,
   and the Jobs to drag drawn as the board's own cards under a search box
   with its glass. A calendar since 29 November 2026: Jobs is always there
   down the right, a team shares a column, what's held goes with the hand,
   and a booking is picked up and moved. */

const refresh = jest.fn();
jest.mock("next/navigation", () => ({ useRouter: () => ({ push: jest.fn(), refresh, prefetch: jest.fn() }) }));
const bookJobIn = jest.fn();
const readBookInContext = jest.fn();
jest.mock("@/app/actions/booking-sm8", () => ({ bookJobIn: (...a: unknown[]) => bookJobIn(...a), readBookInContext: (...a: unknown[]) => readBookInContext(...a), takeBackBooking: jest.fn() }));
const loadSchedulePanel = jest.fn();
jest.mock("@/app/actions/schedule-panel", () => ({ loadSchedulePanel: () => loadSchedulePanel() }));
jest.mock("@/components/making/new-job-form", () => ({ NewJobForm: () => <div role="dialog" aria-label="New job" /> }));
/* your star on a job, from the pop-up (bug 154) */
const starJob = jest.fn(async (_job: string, on: boolean) => ({ ok: true as const, starred: on }));
jest.mock("@/app/actions/job-stars", () => ({ starJob: (job: string, on: boolean) => starJob(job, on) }));
/* the card's star is read with a plain request (api/jobs/starred), not a server action */
const starredFetch = jest.fn();
jest.mock("@/components/making/regular-days-off-form", () => ({ RegularDaysOffForm: () => null }));
const placeScheduleBlock = jest.fn();
const unplaceScheduleBlock = jest.fn();
const makeScheduleBlock = jest.fn();
const removeScheduleBlock = jest.fn();
jest.mock("@/app/actions/schedule-blocks", () => ({
  makeScheduleBlock: (...a: unknown[]) => makeScheduleBlock(...a),
  placeScheduleBlock: (...a: unknown[]) => placeScheduleBlock(...a),
  unplaceScheduleBlock: (...a: unknown[]) => unplaceScheduleBlock(...a),
  removeScheduleBlock: (...a: unknown[]) => removeScheduleBlock(...a),
}));
const moveBookings = jest.fn();
const undoMoveBookings = jest.fn();
const cancelBookings = jest.fn();
const undoCancelBookings = jest.fn();
jest.mock("@/app/actions/schedule-move", () => ({
  moveBookings: (...a: unknown[]) => moveBookings(...a),
  undoMoveBookings: (...a: unknown[]) => undoMoveBookings(...a),
  cancelBookings: (...a: unknown[]) => cancelBookings(...a),
  undoCancelBookings: (...a: unknown[]) => undoCancelBookings(...a),
}));

const DAY = "2026-10-26";
const payload = (dayISO: string): SchedulePayload => ({ dayISO, activities: [], staff: [], jobs: [], onSite: [], addresses: {} });
const page = (over: Partial<SchedulePage> = {}): SchedulePage => ({
  view: "day",
  day: DAY,
  today: DAY,
  days: [DAY],
  payloads: [payload(DAY)],
  canBook: true,
  capacity: [],
  team: [],
  profiles: {},
  canTeam: false,
  canBlock: false,
  newJob: false,
  ...over,
});
const JOB: PanelJob = { uuid: "j-3450", number: "3450", client: "QRS Build", site: "Fakesford", kind: "Install", hue: "purple", state: "Waiting on a day", tone: "look", toBook: true, words: "3450 qrs build fakesford install", about: null };

/** Jobs is always there, down the right of the Day and the Week. */
const openJobs = async () => screen.getByRole("complementary", { name: "Time blocks and jobs" });
/** A row 660 wide, the Day's ten hours from 7 am: 66 to the hour. */
const tall = (el: HTMLElement) => {
  el.getBoundingClientRect = () => ({ left: 0, width: 660, top: 0, height: 100, right: 660, bottom: 100, x: 0, y: 0, toJSON: () => ({}) });
  return el;
};

const requestFullscreen = jest.fn(() => Promise.resolve());
beforeAll(() => {
  Object.defineProperty(document.documentElement, "requestFullscreen", { configurable: true, value: requestFullscreen });
});
beforeEach(() => {
  clearParked();
  starredFetch.mockReset().mockResolvedValue({ ok: true, json: async () => ({ starred: false }) });
  global.fetch = starredFetch as never;
  loadSchedulePanel.mockResolvedValue({ ok: true, jobs: [JOB] });
  refresh.mockClear();
  bookJobIn.mockReset();
  readBookInContext.mockReset();
  moveBookings.mockReset();
  undoMoveBookings.mockReset();
});
afterEach(() => {
  cleanup();
  document.documentElement.removeAttribute("data-wb-display");
});

describe("Open display", () => {
  it("(F) stays open when the view changes, though the board is drawn again", async () => {
    const { rerender } = render(<ScheduleBoard key="day" data={page()} />);
    await userEvent.click(screen.getByRole("button", { name: "Open display" }));
    expect(document.documentElement).toHaveAttribute("data-wb-display", "on");
    /* the page draws a new board for each view, keyed by view and day */
    rerender(<ScheduleBoard key="week" data={page({ view: "week" })} />);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(screen.getByRole("button", { name: "Close display" })).toBeInTheDocument();
    expect(document.documentElement).toHaveAttribute("data-wb-display", "on");
    await userEvent.click(screen.getByRole("button", { name: "Close display" }));
    expect(document.documentElement).not.toHaveAttribute("data-wb-display");
  });

  it("(F) closes when the Schedule is left", async () => {
    const { unmount } = render(<ScheduleBoard key="day" data={page()} />);
    await userEvent.click(screen.getByRole("button", { name: "Open display" }));
    unmount();
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(document.documentElement).not.toHaveAttribute("data-wb-display");
  });
});

describe("the title", () => {
  it("(F) says the date once, in the pager, not again beside the title", () => {
    render(<ScheduleBoard data={page()} />);
    expect(screen.getAllByText("Monday 26 October")).toHaveLength(1);
  });

  it("(F) beside the title, 4 weeks says how booked it is and nothing the pager says", () => {
    const days = ["2026-10-26", "2026-10-27"];
    render(
      <ScheduleBoard
        data={page({
          view: "weeks",
          days,
          payloads: [],
          capacity: days.map((d) => ({ dayISO: d, bookedMinutes: 240, capacityMinutes: 480, bookings: 1, jobs: 1, people: [], fillPct: 50, over: false }) as unknown as SchedulePage["capacity"][number]),
        })}
      />,
    );
    expect(screen.getByText("50% booked")).toBeInTheDocument();
    expect(screen.queryByText(/4 weeks from/)).toBeNull();
  });
});

describe("the month", () => {
  it("(F) says who's off as their initials in a row, so five weeks fit the screen; the day's panel says why", () => {
    const days = ["2026-10-26"];
    const off = ["Alex Lorenz", "Isaac Smith", "Luke Irving"].map((name) => ({ staffUuid: name, name, why: "Holidays", part: null, minutes: 480 }));
    render(<ScheduleBoard data={page({ view: "month", days, payloads: [], team: [{ dayISO: days[0], holiday: null, events: [], off } as unknown as SchedulePage["team"][number]] })} />);
    const row = screen.getByLabelText("Off: Alex Lorenz, Isaac Smith, Luke Irving");
    expect(row.querySelectorAll(".pt-initials")).toHaveLength(3);
    expect(screen.queryByText("Holidays")).toBeNull();
  });
});

describe("Jobs, to drag", () => {
  /* Isaac, 29 November 2026, on the calendar as it went live: "missing
     ability to drag from job bar like service m8", then "job list should be
     on right side vertical" */
  it("(F) are always there, down the right, nothing to open first; To book counts them; the wall's display leaves them off", async () => {
    render(<ScheduleBoard data={page()} />);
    const jobs = screen.getByRole("complementary", { name: "Time blocks and jobs" });
    expect(await within(jobs).findByRole("radio", { name: "To book 1" })).toBeChecked();
    expect(screen.queryByRole("button", { name: /^To book/ })).toBeNull();
    expect(within(jobs).queryByRole("button", { name: "Close Jobs" })).toBeNull();
    /* beside the board, after it, not over it */
    expect(jobs.previousElementSibling).toHaveClass("sc-board");
    await userEvent.click(screen.getByRole("button", { name: "Open display" }));
    expect(screen.queryByRole("complementary", { name: "Time blocks and jobs" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Close display" }));
    expect(screen.getByRole("complementary", { name: "Time blocks and jobs" })).toBeInTheDocument();
  });

  it("(F) are not on 4 weeks or the month, where a day's panel takes their place", () => {
    render(<ScheduleBoard data={page({ view: "weeks", days: [DAY], payloads: [] })} />);
    expect(screen.queryByRole("complementary", { name: "Time blocks and jobs" })).toBeNull();
  });

  it("(F) are the board's own cards: the number in a band of the job's colour, the client, the kind and the site", async () => {
    render(<ScheduleBoard data={page()} />);
    const jobs = await openJobs();
    const card = await waitFor(() => within(jobs).getByRole("button", { name: /QRS Build/ }));
    expect(card).toHaveClass("sc-jobc", "sc-card--purple");
    expect(card.querySelector(".sc-band")).toHaveTextContent("3450");
    expect(card.querySelector(".sc-bkc")).toHaveTextContent("QRS Build");
    expect(card.querySelector(".sc-bks")).toHaveTextContent("Install, Fakesford");
    expect(card).toHaveAttribute("draggable", "true");
  });

  it("(F) are found with the one search box, its glass inside it", async () => {
    render(<ScheduleBoard data={page()} />);
    const jobs = await openJobs();
    const box = within(jobs).getByRole("search");
    expect(box).toHaveClass("pt-search");
    expect(box.querySelector(".pt-search-icon svg")).not.toBeNull();
    await userEvent.type(within(box).getByRole("textbox", { name: "Find a job, client or site" }), "nothing like it");
    expect(within(jobs).getByText("No job matches that.")).toBeInTheDocument();
  });

  /* bug 133 (Isaac, 27 November 2026: "whats going on with search?"): the
     search took what was typed as one piece, so a town before the client
     found nothing. Each word lands anywhere, in any order, as the Jobs
     list's search does. */
  it("(F) finds a job by each word typed, in any order, on every tab", async () => {
    render(<ScheduleBoard data={page()} />);
    const jobs = screen.getByRole("complementary", { name: "Time blocks and jobs" });
    await waitFor(() => within(jobs).getByRole("button", { name: /QRS Build/ }));
    await userEvent.click(within(jobs).getByRole("radio", { name: "All" }));
    await userEvent.type(within(jobs).getByRole("textbox", { name: "Find a job, client or site" }), "Fakesford qrs 3450");
    expect(within(jobs).getByRole("button", { name: /QRS Build/ })).toBeInTheDocument();
    expect(within(jobs).queryByText("No job matches that.")).toBeNull();
  });
});

/* Block out time (Isaac, 6 November 2026, "Build it" on option B): a block
   waits in its own group at the top of Jobs, above the search and the tabs,
   and goes onto a person's day as a job does. */
describe("Block out time", () => {
  const BLOCK = { id: "b-1", what: "Supplier meeting", where: "Warehouse", minutes: 120 };
  const LUKE = "3edd29df-0000-0000-0000-000000000001";
  const withLuke = (): SchedulePayload => ({ ...payload(DAY), staff: [{ uuid: LUKE, name: "Luke Ingold" }] as SchedulePayload["staff"] });

  /* Isaac, 1 December 2026: "time blocks get added to time block header instead of saying add to jobs" */
  it("keeps waiting blocks at the top of Jobs, made from Time block in its head, only for someone who runs the board", async () => {
    loadSchedulePanel.mockResolvedValue({ ok: true, jobs: [JOB], blocks: [BLOCK] });
    render(<ScheduleBoard data={page({ canBlock: true })} />);
    await openJobs();
    /* one list: the block, then the jobs (Isaac, 4 December 2026, the dispatch board) */
    expect(screen.queryByRole("region", { name: "Time blocks" })).toBeNull();
    const list = await screen.findByRole("list", { name: "Jobs" });
    const block = await within(list).findByRole("button", { name: "Supplier meeting, Warehouse, 2 h" });
    const job = await within(list).findByRole("button", { name: "3450 QRS Build" });
    expect(block.compareDocumentPosition(job) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    /* found by its words too, and not on Recent */
    await userEvent.type(screen.getByLabelText("Find a job, client or site"), "warehouse");
    expect(within(screen.getByRole("list", { name: "Jobs" })).getByRole("button", { name: "Supplier meeting, Warehouse, 2 h" })).toBeInTheDocument();
    await userEvent.clear(screen.getByLabelText("Find a job, client or site"));
    await userEvent.click(screen.getByRole("radio", { name: "Recent" }));
    expect(screen.queryByRole("button", { name: "Supplier meeting, Warehouse, 2 h" })).toBeNull();
    /* Time block, beside the Jobs head, opens Block out time */
    await userEvent.click(screen.getByRole("button", { name: "Time block" }));
    expect(screen.getByRole("button", { name: "Add to time blocks" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    cleanup();
    render(<ScheduleBoard data={page({ canBlock: false })} />);
    await openJobs();
    await screen.findByRole("button", { name: "3450 QRS Build" });
    expect(screen.queryByRole("button", { name: "Supplier meeting, Warehouse, 2 h" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Time block" })).toBeNull();
  });

  it("has New job in the head where New offers one, and opens it there", async () => {
    render(<ScheduleBoard data={page({ newJob: true })} />);
    await userEvent.click(screen.getByRole("button", { name: "New job" }));
    expect(screen.getByRole("dialog", { name: "New job" })).toBeInTheDocument();
    cleanup();
    render(<ScheduleBoard data={page()} />);
    expect(screen.queryByRole("button", { name: "New job" })).toBeNull();
  });

  it("puts a picked block on the person whose column is pressed, with Undo", async () => {
    loadSchedulePanel.mockResolvedValue({ ok: true, jobs: [JOB], blocks: [BLOCK] });
    placeScheduleBlock.mockResolvedValue({ ok: true, id: "b-1", note: null });
    render(<ScheduleBoard data={page({ canBlock: true, payloads: [withLuke()] })} />);
    await openJobs();
    await userEvent.click(await screen.findByRole("button", { name: "Supplier meeting, Warehouse, 2 h" }));
    const track = document.querySelector(".sc-col") as HTMLElement;
    track.getBoundingClientRect = () => ({ left: 0, width: 660, top: 0, height: 100, right: 660, bottom: 100, x: 0, y: 0, toJSON: () => ({}) });
    await userEvent.click(track);
    await waitFor(() => expect(placeScheduleBlock).toHaveBeenCalled());
    const [id, place] = placeScheduleBlock.mock.calls[0];
    expect(id).toBe("b-1");
    expect(place).toMatchObject({ staffUuid: LUKE, day: DAY });
  });

  /* Isaac, 1 December 2026: "abilty to click on the calendar to create booking, pop up says time block or job" */
  it("a press on an empty spot asks what goes there; Job finds one and books it there", async () => {
    loadSchedulePanel.mockResolvedValue({ ok: true, jobs: [JOB], blocks: [] });
    readBookInContext.mockResolvedValue({ ok: true, job: { editDate: null }, readAt: "now" });
    bookJobIn.mockResolvedValue({ ok: true, rowIds: ["r-1"] });
    render(<ScheduleBoard data={page({ canBlock: true, payloads: [withLuke()] })} />);
    await screen.findByRole("button", { name: "3450 QRS Build" });
    const track = document.querySelector(".sc-col") as HTMLElement;
    track.getBoundingClientRect = () => ({ left: 0, width: 660, top: 0, height: 100, right: 660, bottom: 100, x: 0, y: 0, toJSON: () => ({}) });
    /* 2 pm is seven hours down */
    fireEvent.click(track, { clientX: 462, clientY: 5 });
    const pop = screen.getByRole("dialog", { name: /^What goes here/ });
    expect(pop).toHaveTextContent("Luke I, 2 pm");
    expect(pop).toHaveTextContent("What goes here?");
    expect(track.querySelector(".sc-land")).toHaveTextContent("New booking");
    await userEvent.click(within(pop).getByRole("button", { name: "Job" }));
    await userEvent.click(within(pop).getByRole("button", { name: "3450 QRS Build" }));
    await waitFor(() => expect(bookJobIn).toHaveBeenCalledTimes(1));
    expect(bookJobIn.mock.calls[0][0].bookings).toEqual([{ staffUuid: LUKE, day: DAY, start: "14:00", minutes: 120 }]);
    expect(screen.queryByRole("dialog", { name: /^What goes here/ })).toBeNull();
  });

  /* Isaac, 2 December 2026: "just have it so it works immediatley" */
  it("a job let go is booked on the board and off the list at once, and the next can go before ServiceM8 answers", async () => {
    const JOB2: PanelJob = { ...JOB, uuid: "j-3451", number: "3451", client: "TUV Homes", words: "3451 tuv homes" };
    loadSchedulePanel.mockResolvedValue({ ok: true, jobs: [JOB, JOB2], blocks: [] });
    readBookInContext.mockResolvedValue({ ok: true, job: { editDate: null }, readAt: "now" });
    const answers: ((v: { ok: true; rowIds: string[] }) => void)[] = [];
    bookJobIn.mockImplementation(() => new Promise((r) => answers.push(r)));
    render(<ScheduleBoard data={page({ payloads: [withLuke()] })} />);
    await userEvent.click(await screen.findByRole("button", { name: "3450 QRS Build" }));
    const track = document.querySelector(".sc-col") as HTMLElement;
    track.getBoundingClientRect = () => ({ left: 0, width: 660, top: 0, height: 100, right: 660, bottom: 100, x: 0, y: 0, toJSON: () => ({}) });
    fireEvent.click(track, { clientX: 66, clientY: 5 });
    expect(track.querySelector(".sc-placed")).toHaveTextContent("QRS Build");
    expect(screen.queryByRole("button", { name: "3450 QRS Build" })).toBeNull();
    expect(document.querySelector(".sc-holding")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "3451 TUV Homes" }));
    fireEvent.click(track, { clientX: 396, clientY: 5 });
    await waitFor(() => expect(bookJobIn).toHaveBeenCalledTimes(2));
    expect(track.querySelectorAll(".sc-placed")).toHaveLength(2);
    answers.forEach((r) => r({ ok: true, rowIds: ["r-1"] }));
    await waitFor(() => expect(track.querySelectorAll(".sc-placed")).toHaveLength(0));
  });

  /* Isaac, 2 December 2026: "no way to delete time block card either" */
  it("a time block in the list has Delete, said with Undo, which makes it again", async () => {
    loadSchedulePanel.mockResolvedValue({ ok: true, jobs: [JOB], blocks: [{ id: "b-1", what: "Supplier meeting", where: "Warehouse", minutes: 120 }] });
    removeScheduleBlock.mockResolvedValue({ ok: true, id: "b-1" });
    makeScheduleBlock.mockResolvedValue({ ok: true, id: "b-2", note: null });
    const toast = jest.fn();
    render(
      <WindowsContext.Provider value={{ toast } as never}>
        <ScheduleBoard data={page({ canBlock: true, payloads: [withLuke()] })} />
      </WindowsContext.Provider>,
    );
    await userEvent.click(await screen.findByRole("button", { name: "Delete Supplier meeting" }));
    await waitFor(() => expect(removeScheduleBlock).toHaveBeenCalledWith("b-1"));
    await waitFor(() => expect(toast).toHaveBeenCalled());
    const [text, undo] = toast.mock.calls.at(-1)!;
    expect(text).toBe("Supplier meeting deleted");
    undo();
    await waitFor(() => expect(makeScheduleBlock).toHaveBeenCalledWith({ what: "Supplier meeting", where: "Warehouse", minutes: 120 }));
  });

  it("and Time block makes one there: what, where and how long, put on that person at that time", async () => {
    loadSchedulePanel.mockResolvedValue({ ok: true, jobs: [JOB], blocks: [] });
    makeScheduleBlock.mockResolvedValue({ ok: true, id: "b-9", note: null });
    placeScheduleBlock.mockResolvedValue({ ok: true, id: "b-9", note: null });
    render(<ScheduleBoard data={page({ canBlock: true, payloads: [withLuke()] })} />);
    await screen.findByRole("button", { name: "3450 QRS Build" });
    const track = document.querySelector(".sc-col") as HTMLElement;
    track.getBoundingClientRect = () => ({ left: 0, width: 660, top: 0, height: 100, right: 660, bottom: 100, x: 0, y: 0, toJSON: () => ({}) });
    fireEvent.click(track, { clientX: 462, clientY: 5 });
    await userEvent.click(within(screen.getByRole("dialog", { name: /^What goes here/ })).getByRole("button", { name: "Time block" }));
    const form = screen.getByRole("dialog", { name: "Block out time, Luke I, 2 pm" });
    await userEvent.type(within(form).getByRole("textbox", { name: "What" }), "Toolbox talk");
    await userEvent.click(within(form).getByRole("button", { name: "Add" }));
    await waitFor(() => expect(placeScheduleBlock).toHaveBeenCalledWith("b-9", { staffUuid: LUKE, day: DAY, startMin: 14 * 60 }));
    expect(makeScheduleBlock).toHaveBeenCalledWith({ what: "Toolbox talk", where: "", minutes: 120 });
  });

});

describe("a weekend day", () => {
  const SAT = "2026-11-07";
  const ISAAC = "cd-2";
  const sat = (): SchedulePayload => ({ ...payload(SAT), staff: [{ uuid: ISAAC, name: "Isaac Smith" }] as SchedulePayload["staff"] });

  it("is bookable but outside standard hours: nobody's line says free", async () => {
    render(<ScheduleBoard data={page({ day: SAT, today: SAT, days: [SAT], payloads: [sat()] })} />);
    await screen.findByRole("radio", { name: "To book 1" });
    expect(document.querySelectorAll(".sc-col")).toHaveLength(1);
    expect(screen.queryByText("Free")).toBeNull();
    cleanup();
    render(<ScheduleBoard data={page({ payloads: [{ ...sat(), dayISO: DAY }] })} />);
    await screen.findByRole("radio", { name: "To book 1" });
    /* someone with nothing on still has a column, and it says Free (Isaac, 29 November 2026) */
    expect(screen.getByText("Free")).toBeInTheDocument();
  });

  it("lights no row as free while a job is held, and still books the row it's dropped on", async () => {
    loadSchedulePanel.mockResolvedValue({ ok: true, jobs: [JOB], blocks: [{ id: "b-1", what: "Test", where: null, minutes: 30 }] });
    placeScheduleBlock.mockResolvedValue({ ok: true, id: "b-1", note: null });
    render(<ScheduleBoard data={page({ day: SAT, today: SAT, days: [SAT], payloads: [sat()], canBlock: true })} />);
    await openJobs();
    await userEvent.click(await screen.findByRole("button", { name: "Test, 30 min" }));
    expect(document.querySelector(".sc-land")).toBeNull();
    const track = document.querySelector(".sc-col") as HTMLElement;
    track.getBoundingClientRect = () => ({ left: 0, width: 660, top: 0, height: 100, right: 660, bottom: 100, x: 0, y: 0, toJSON: () => ({}) });
    /* the pointer over the column, as a hand would be before it presses */
    fireEvent.mouseMove(track, { clientX: 0, clientY: 50 });
    expect(document.querySelector(".sc-land")).not.toBeNull();
    await userEvent.click(track);
    await waitFor(() => expect(placeScheduleBlock).toHaveBeenCalledWith("b-1", expect.objectContaining({ staffUuid: ISAAC, day: SAT })));
  });
});

/* The calendar (Isaac, 29 November 2026, "Yes, build both" to
   https://claude.ai/artifact/M7zszqUKfcaHDYK9PFCS4v): a team is one column
   with its booking drawn once, a booking opens what it doesn't say, and a
   job picked up goes with the hand. */
describe("the Day as a calendar", () => {
  const ANN = "aa-1";
  const BOB = "bb-2";
  const CAL = "cc-3";
  const job = { remoteId: "j-3517", jobNumber: "3517", status: "Work Order", clientName: "Fake Homes", description: "Ducted system, five zones", suburb: "Sampleton", categoryName: "Install", categoryColour: null, date: null, quoteDate: null, completionDate: null, nextBooking: null, money: null, paidCents: 0 };
  const on = (staffUuid: string) => ({ uuid: `a-${staffUuid}`, jobUuid: "j-3517", staffUuid, start: `${DAY} 07:00:00`, end: `${DAY} 14:00:00`, wasScheduled: 1 });
  const team = (): SchedulePayload =>
    ({
      ...payload(DAY),
      staff: [
        { uuid: ANN, name: "Ann Fake" },
        { uuid: BOB, name: "Bob Fake" },
        { uuid: CAL, name: "Cal Fake" },
      ],
      jobs: [job],
      activities: [on(ANN), on(BOB)],
      addresses: { "j-3517": "8 Dolor Ave" },
    }) as unknown as SchedulePayload;

  /* Isaac, 2 December 2026: "Alex + 2ppl symbol", then "remove initial, just clicking the 5ppl symbol shows dropdown" */
  it("gives the people on the same job for the same hours one column, headed by the first and how many more, the symbol listing them", async () => {
    render(<ScheduleBoard data={page({ payloads: [team()] })} />);
    expect(document.querySelectorAll(".sc-col")).toHaveLength(2);
    const plus = screen.getByRole("button", { name: "2 people: Ann and Bob" });
    expect(plus).toHaveTextContent("+1");
    const head = plus.closest(".sc-chdin") as HTMLElement;
    expect(head).toHaveTextContent("Ann F");
    expect(head.querySelectorAll(".pt-initials")).toHaveLength(0);
    expect(head).toHaveTextContent("Free from 2 pm");
    await userEvent.click(plus);
    const list = screen.getByRole("menu", { name: "Who's on it" });
    expect(within(list).getAllByRole("menuitem").map((i) => i.textContent)).toEqual([expect.stringContaining("Ann"), expect.stringContaining("Bob")]);
    expect(screen.getAllByRole("button", { name: /^3517 Fake Homes/ })).toHaveLength(1);
    /* Cal has nothing on: a column of his own that says Free */
    expect(screen.getByText("Cal F")).toBeInTheDocument();
    expect(screen.getByText("Free")).toBeInTheDocument();
  });

  it("opens what a booking doesn't say when it's pressed: the hours, who, the street, what the job is, and the way in", async () => {
    render(<ScheduleBoard data={page({ payloads: [team()] })} />);
    const card = screen.getByRole("button", { name: /^3517 Fake Homes/ });
    /* the card says the job's type itself (Isaac, 29 November 2026: "show job type on card") */
    expect(card.querySelector(".sc-bkk")).toHaveTextContent("Install");
    expect(card).not.toHaveTextContent("8 Dolor Ave");
    await userEvent.click(card);
    const pop = screen.getByRole("dialog", { name: "3517 Fake Homes" });
    expect(pop).toHaveTextContent("Install, Sampleton");
    expect(pop).toHaveTextContent("7 am to 2 pm");
    expect(pop).toHaveTextContent("Ann and Bob");
    expect(pop).toHaveTextContent("8 Dolor Ave, Sampleton");
    expect(pop).toHaveTextContent("Ducted system, five zones");
    expect(within(pop).getByRole("link", { name: "Open job" })).toHaveAttribute("href", expect.stringContaining("j-3517"));
    /* your star on the job, as the job page's Actions has it (bug 154) */
    /* pressable from the start, never greyed while it's read (Isaac, 1 December 2026: "fix the star button") */
    const star = within(pop).getByRole("button", { name: "Star" });
    expect(star).toBeEnabled();
    expect(starredFetch).toHaveBeenCalledWith("/api/jobs/starred?job=j-3517", { cache: "no-store" });
    await userEvent.click(star);
    expect(starJob).toHaveBeenCalledWith("j-3517", true);
    expect(await within(pop).findByRole("button", { name: "Starred" })).toHaveAttribute("aria-pressed", "true");
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog", { name: "3517 Fake Homes" })).toBeNull();
  });

  it("a job picked up goes with the hand as its own card, saying who it's over and when, and Jobs stays where it is", async () => {
    render(<ScheduleBoard data={page({ payloads: [team()] })} />);
    const jobs = await openJobs();
    await userEvent.click(await within(jobs).findByRole("button", { name: "3450 QRS Build" }));
    const held = document.querySelector(".sc-heldcard") as HTMLElement;
    expect(held).toHaveTextContent("3450");
    expect(held).toHaveTextContent("QRS Build");
    /* beside the board, it covers no column: it has nowhere to step to */
    expect(jobs).toBeVisible();
    expect(jobs).not.toHaveAttribute("aria-hidden");
    const cols = document.querySelectorAll<HTMLElement>(".sc-col");
    /* over a column, as ServiceM8 draws it (Isaac, 1 December 2026: "yes make
       ours like sm8"): only that column draws the booking it would make, at
       the time it would land, ticked where it's free; the card leaves the hand */
    fireEvent.mouseMove(cols[1], { clientX: 0, clientY: 5 });
    expect(document.querySelectorAll(".sc-land")).toHaveLength(1);
    const land = cols[1].querySelector(".sc-land") as HTMLElement;
    expect(land).toHaveTextContent("3450");
    expect(land).toHaveTextContent("7 am");
    expect(land).toHaveTextContent("QRS Build");
    expect(land.querySelector(".sc-tick")).not.toBeNull();
    expect(document.querySelector(".sc-heldcard")).toBeNull();
    expect(document.querySelector(".sc-dim")).toBeNull();
    fireEvent.mouseMove(cols[0], { clientX: 0, clientY: 5 });
    expect(cols[0].querySelector(".sc-land")).not.toBeNull();
    expect(cols[1].querySelector(".sc-land")).toBeNull();
    /* off the board, it's on the hand again */
    fireEvent.mouseLeave(document.querySelector(".sc-rbody")!);
    expect(document.querySelector(".sc-heldcard")).not.toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Put it down" }));
    expect(document.querySelector(".sc-heldcard")).toBeNull();
  });

  it("a job dragged and let go off the calendar goes back to Jobs; one dropped on a team stays held for the question", async () => {
    render(<ScheduleBoard data={page({ payloads: [team()] })} />);
    const jobs = await openJobs();
    const job = await within(jobs).findByRole("button", { name: "3450 QRS Build" });
    const dataTransfer = { setData: jest.fn(), setDragImage: jest.fn(), effectAllowed: "" };
    fireEvent.dragStart(job, { dataTransfer });
    await waitFor(() => expect(document.querySelector(".sc-heldcard")).not.toBeNull());
    const cols = document.querySelectorAll<HTMLElement>(".sc-col");
    fireEvent.dragOver(cols[1], { dataTransfer });
    fireEvent.dragEnd(job, { dataTransfer });
    await waitFor(() => expect(job).toHaveAttribute("aria-pressed", "false"));
    expect(document.querySelector(".sc-heldcard")).toBeNull();
    expect(document.querySelector(".sc-land")).toBeNull();
    expect(readBookInContext).not.toHaveBeenCalled();
    /* landed on the team: it waits on who it's for */
    fireEvent.dragStart(job, { dataTransfer });
    await waitFor(() => expect(document.querySelector(".sc-heldcard")).not.toBeNull());
    fireEvent.drop(cols[0], { dataTransfer });
    fireEvent.dragEnd(job, { dataTransfer });
    await act(async () => new Promise((r) => setTimeout(r, 10)));
    expect(document.querySelector(".sc-heldcard")).not.toBeNull();
    expect(screen.getByText(/Who goes on 3450/)).toBeInTheDocument();
  });

  it("a drop on a team's column asks who it's for, and All books every one of them in one go", async () => {
    readBookInContext.mockResolvedValue({ ok: true, job: { editDate: null }, readAt: "now" });
    bookJobIn.mockResolvedValue({ ok: true, rowIds: ["r1", "r2"] });
    render(<ScheduleBoard data={page({ payloads: [team()] })} />);
    const jobs = await openJobs();
    await userEvent.click(await within(jobs).findByRole("button", { name: "3450 QRS Build" }));
    const col = document.querySelectorAll<HTMLElement>(".sc-col")[0];
    fireEvent.click(col, { clientX: 0, clientY: 5 });
    const ask = screen.getByRole("alertdialog", { name: "Who it's for" });
    expect(ask).toHaveTextContent("Who goes on 3450 QRS Build?");
    expect(within(ask).getByRole("button", { name: "Ann F" })).toBeInTheDocument();
    expect(bookJobIn).not.toHaveBeenCalled();
    await userEvent.click(within(ask).getByRole("button", { name: "All 2" }));
    await waitFor(() => expect(bookJobIn).toHaveBeenCalledTimes(1));
    expect(bookJobIn.mock.calls[0][0]).toMatchObject({
      jobUuid: "j-3450",
      bookings: [
        { staffUuid: ANN, day: DAY, start: "07:00", minutes: 120 },
        { staffUuid: BOB, day: DAY, start: "07:00", minutes: 120 },
      ],
    });
  });

  it("and one of them books that one person alone", async () => {
    readBookInContext.mockResolvedValue({ ok: true, job: { editDate: null }, readAt: "now" });
    bookJobIn.mockResolvedValue({ ok: true, rowIds: ["r1"] });
    render(<ScheduleBoard data={page({ payloads: [team()] })} />);
    const jobs = await openJobs();
    await userEvent.click(await within(jobs).findByRole("button", { name: "3450 QRS Build" }));
    fireEvent.click(document.querySelectorAll<HTMLElement>(".sc-col")[0], { clientX: 0, clientY: 5 });
    await userEvent.click(within(screen.getByRole("alertdialog", { name: "Who it's for" })).getByRole("button", { name: "Bob F" }));
    await waitFor(() => expect(bookJobIn).toHaveBeenCalledTimes(1));
    expect(bookJobIn.mock.calls[0][0].bookings).toEqual([{ staffUuid: BOB, day: DAY, start: "07:00", minutes: 120 }]);
  });
});

/* A booking is picked up and put down somewhere else (Isaac, 29 November
   2026: "also drag jobs to change timing"): dragged, or by Move on its
   details; to a new time, to someone else, a team's together; and its
   bottom edge pulled to make it longer. */
describe("a booking, moved", () => {
  const ANN = "aa-1";
  const BOB = "bb-2";
  const CAL = "cc-3";
  const job = (status = "Work Order", completionDate: string | null = null) => ({ remoteId: "j-3517", jobNumber: "3517", status, clientName: "Fake Homes", description: null, suburb: "Sampleton", categoryName: "Install", categoryColour: null, date: null, quoteDate: null, completionDate, nextBooking: null, money: null, paidCents: 0 });
  const on = (staffUuid: string, from = "07:00", to = "09:00") => ({ uuid: `a-${staffUuid}`, jobUuid: "j-3517", staffUuid, start: `${DAY} ${from}:00`, end: `${DAY} ${to}:00`, wasScheduled: 1 });
  const staff = [
    { uuid: ANN, name: "Ann Fake" },
    { uuid: BOB, name: "Bob Fake" },
    { uuid: CAL, name: "Cal Fake" },
  ];
  const dayOf = (activities: unknown[], over: Record<string, unknown> = {}): SchedulePayload => ({ ...payload(DAY), staff, jobs: [job()], activities, ...over }) as unknown as SchedulePayload;
  const moved = { ok: true, said: "Cal is on 3517 1:00 to 3:00 now", state: "sent", undo: { do: "shift", bookings: [{ activity: "new-1", to: ANN, start: `${DAY} 07:00:00`, end: `${DAY} 09:00:00` }] } };
  const card = () => screen.getByRole("button", { name: /^3517 Fake Homes/ });

  it("a press on a booking opens the booking, not the question an empty spot asks", async () => {
    render(<ScheduleBoard data={page({ payloads: [dayOf([on(ANN)])] })} />);
    await userEvent.click(card());
    expect(screen.queryByRole("dialog", { name: /^What goes here/ })).toBeNull();
    expect(screen.getByRole("dialog", { name: "3517 Fake Homes" })).toBeInTheDocument();
    /* the press that shuts it asks nothing either */
    fireEvent.mouseDown(cols()[1]);
    fireEvent.click(cols()[1], { clientX: 100, clientY: 5 });
    expect(screen.queryByRole("dialog", { name: /^What goes here/ })).toBeNull();
  });
  const cols = () => [...document.querySelectorAll<HTMLElement>(".sc-col")].map(tall);
  const transfer = () => ({ setData: jest.fn(), setDragImage: jest.fn(), effectAllowed: "" });
  /** a drag's event at a height on the column: jsdom's own carries no pointer */
  const dragAt = (kind: "dragOver" | "drop", el: HTMLElement, clientX: number, dataTransfer: unknown) => {
    const ev = createEvent[kind](el, { dataTransfer });
    Object.defineProperty(ev, "clientX", { value: clientX });
    Object.defineProperty(ev, "clientY", { value: 5 });
    fireEvent(el, ev);
  };

  it("by Move on its details, onto someone else at another time: the booking named, who takes it, and its new hours", async () => {
    moveBookings.mockResolvedValue(moved);
    render(<ScheduleBoard data={page({ payloads: [dayOf([on(ANN)])] })} />);
    await userEvent.click(card());
    await userEvent.click(within(screen.getByRole("dialog", { name: "3517 Fake Homes" })).getByRole("button", { name: "Move" }));
    /* parked at the top of the list, under Moving, saying who and when it was
       (Isaac, 1 December 2026: "move should park the job card to top of job list") */
    const moving = screen.getByRole("region", { name: "Moving" });
    const parkedCard = within(moving).getByRole("button", { name: "Moving, 3517 Fake Homes" });
    expect(parkedCard).toHaveTextContent("Ann, Monday 26 October, 7 to 9 am");
    expect(document.querySelector(".sc-heldcard")).toBeNull();
    expect(card()).toHaveClass("sc-bkmoving");
    /* picked up from there, it goes with the hand as a job does */
    await userEvent.click(parkedCard);
    const held = document.querySelector(".sc-heldcard") as HTMLElement;
    expect(held).toHaveTextContent("3517");
    expect(held).toHaveTextContent("Fake Homes");
    expect(held).toHaveTextContent("Install, Sampleton");
    expect(card()).toHaveClass("sc-bkmoving");
    /* columns: Ann (booked), then Bob and Cal (free); 1 pm is six hours down */
    const [ann, , cal] = cols();
    fireEvent.mouseMove(cal, { clientX: 396, clientY: 5 });
    expect(cal.querySelector(".sc-land")).toHaveTextContent("1 pm");
    /* its own column is free to it where it stands */
    fireEvent.mouseMove(ann, { clientX: 33, clientY: 5 });
    expect(ann.querySelector(".sc-land")).toHaveTextContent("7:30 am");
    expect(ann.querySelector(".sc-land .sc-tick")).not.toBeNull();
    fireEvent.click(cal, { clientX: 396, clientY: 5 });
    await waitFor(() => expect(moveBookings).toHaveBeenCalledTimes(1));
    expect(moveBookings.mock.calls[0][0]).toEqual({ bookings: [{ activity: `a-${ANN}`, to: CAL, start: `${DAY} 13:00:00`, end: `${DAY} 15:00:00` }] });
    await waitFor(() => expect(document.querySelector(".sc-heldcard")).toBeNull());
    expect(refresh).toHaveBeenCalled();
    /* put down, Moving empties */
    expect(screen.queryByRole("region", { name: "Moving" })).toBeNull();
  });

  /* Isaac, 2 December 2026: "doesnt release when you let go of mouse", then
     "just have it so it works immediatley. the toast will tell you its booked in sm8" */
  it("let go on a person, it's there at once as the booking, the hand free, and the toast says when ServiceM8 has it", async () => {
    let answer: (v: typeof moved) => void = () => {};
    moveBookings.mockReturnValue(new Promise((r) => (answer = r)));
    const toast = jest.fn();
    render(
      <WindowsContext.Provider value={{ toast } as never}>
        <ScheduleBoard data={page({ payloads: [dayOf([on(ANN)])] })} />
      </WindowsContext.Provider>,
    );
    await userEvent.click(card());
    await userEvent.click(within(screen.getByRole("dialog", { name: "3517 Fake Homes" })).getByRole("button", { name: "Move" }));
    await userEvent.click(within(screen.getByRole("region", { name: "Moving" })).getByRole("button", { name: "Moving, 3517 Fake Homes" }));
    const [ann, bob, cal] = cols();
    fireEvent.mouseMove(cal, { clientX: 396, clientY: 5 });
    fireEvent.click(cal, { clientX: 396, clientY: 5 });
    await waitFor(() => expect(moveBookings).toHaveBeenCalledTimes(1));
    /* before ServiceM8 answers: nothing on the hand, Moving empty, and it's on Cal at 1 pm, not on Ann */
    expect(document.querySelector(".sc-heldcard")).toBeNull();
    expect(document.querySelector(".sc-holding")).toBeNull();
    expect(screen.queryByRole("region", { name: "Moving" })).toBeNull();
    expect(cal.querySelector(".sc-placed")).toHaveTextContent("1 pm");
    expect(cal.querySelector(".sc-placed")).toHaveTextContent("Fake Homes");
    expect(ann.querySelector(".sc-bk")).toBeNull();
    /* it stays there wherever the pointer goes */
    fireEvent.mouseMove(bob, { clientX: 100, clientY: 5 });
    expect(bob.querySelector(".sc-land, .sc-placed")).toBeNull();
    expect(cal.querySelector(".sc-placed")).not.toBeNull();
    expect(toast).not.toHaveBeenCalled();
    answer(moved);
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Cal is on 3517 1:00 to 3:00 now", expect.any(Function)));
    expect(cal.querySelector(".sc-placed")).toBeNull();
    expect(refresh).toHaveBeenCalled();
  });

  it("refused, it goes back where it was, and the toast says why", async () => {
    let answer: (v: { ok: false; error: string }) => void = () => {};
    moveBookings.mockReturnValue(new Promise((r) => (answer = r)));
    const toast = jest.fn();
    render(
      <WindowsContext.Provider value={{ toast } as never}>
        <ScheduleBoard data={page({ payloads: [dayOf([on(ANN)])] })} />
      </WindowsContext.Provider>,
    );
    fireEvent.dragStart(card(), { dataTransfer: transfer() });
    await waitFor(() => expect(document.querySelector(".sc-heldcard")).not.toBeNull());
    const [ann, , cal] = cols();
    fireEvent.click(cal, { clientX: 396, clientY: 5 });
    await waitFor(() => expect(moveBookings).toHaveBeenCalledTimes(1));
    expect(ann.querySelector(".sc-bk")).toBeNull();
    expect(cal.querySelector(".sc-placed")).not.toBeNull();
    answer({ ok: false, error: "ServiceM8 said no." });
    await waitFor(() => expect(toast).toHaveBeenCalledWith("ServiceM8 said no.", undefined));
    expect(cal.querySelector(".sc-placed")).toBeNull();
    expect(card()).not.toHaveClass("sc-bkmoving");
  });

  it("parked, it stays under Moving as the day changes, and Put it back leaves it where it was", async () => {
    const { unmount } = render(<ScheduleBoard data={page({ payloads: [dayOf([on(ANN)])] })} />);
    await userEvent.click(card());
    await userEvent.click(within(screen.getByRole("dialog", { name: "3517 Fake Homes" })).getByRole("button", { name: "Move" }));
    /* another day is another board: Moving outlives it */
    unmount();
    render(<ScheduleBoard data={page({ payloads: [dayOf([])] })} />);
    const moving = screen.getByRole("region", { name: "Moving" });
    expect(within(moving).getByRole("button", { name: "Moving, 3517 Fake Homes" })).toBeInTheDocument();
    await userEvent.click(within(moving).getByRole("button", { name: "Put it back" }));
    expect(screen.queryByRole("region", { name: "Moving" })).toBeNull();
    expect(moveBookings).not.toHaveBeenCalled();
  });

  /* Isaac, 1 December 2026: a test booking could only be taken off in ServiceM8 */
  it("Cancel booking takes it off at once for everyone on it, said with Undo, which books it back", async () => {
    cancelBookings.mockResolvedValue({ ok: true, state: "sent", undo: [{ do: "book", staff: ANN, job: "j-3517", start: `${DAY} 07:00:00`, end: `${DAY} 09:00:00` }] });
    undoCancelBookings.mockResolvedValue({ ok: true });
    const toast = jest.fn();
    render(
      <WindowsContext.Provider value={{ toast } as never}>
        <ScheduleBoard data={page({ payloads: [dayOf([on(ANN)])] })} />
      </WindowsContext.Provider>,
    );
    await userEvent.click(card());
    await userEvent.click(within(screen.getByRole("dialog", { name: "3517 Fake Homes" })).getByRole("button", { name: "Cancel booking" }));
    await waitFor(() => expect(cancelBookings).toHaveBeenCalledWith({ activities: [`a-${ANN}`] }));
    await waitFor(() => expect(toast).toHaveBeenCalled());
    const [text, undo] = toast.mock.calls.at(-1)!;
    expect(text).toBe("3517 Fake Homes taken off Ann, Monday 7 to 9 am");
    undo();
    await waitFor(() => expect(undoCancelBookings).toHaveBeenCalledWith({ undo: [{ do: "book", staff: ANN, job: "j-3517", start: `${DAY} 07:00:00`, end: `${DAY} 09:00:00` }] }));
  });

  it("dragged: picked up as the drag begins, with the browser's own picture switched off, and dropped at a new time on the same person", async () => {
    moveBookings.mockResolvedValue(moved);
    render(<ScheduleBoard data={page({ payloads: [dayOf([on(ANN)])] })} />);
    expect(card()).toHaveAttribute("draggable", "true");
    const dataTransfer = transfer();
    fireEvent.dragStart(card(), { dataTransfer });
    expect(dataTransfer.setDragImage).toHaveBeenCalled();
    await waitFor(() => expect(document.querySelector(".sc-heldcard")).not.toBeNull());
    const [ann] = cols();
    dragAt("dragOver", ann, 198, dataTransfer);
    expect(ann.querySelector(".sc-land")).toHaveTextContent("10 am");
    dragAt("drop", ann, 198, dataTransfer);
    await waitFor(() => expect(moveBookings).toHaveBeenCalledTimes(1));
    /* the same person: no one is named to take it */
    expect(moveBookings.mock.calls[0][0]).toEqual({ bookings: [{ activity: `a-${ANN}`, start: `${DAY} 10:00:00`, end: `${DAY} 12:00:00` }] });
  });

  it("a booking dragged and let go off the calendar stays where it was", async () => {
    render(<ScheduleBoard data={page({ payloads: [dayOf([on(ANN)])] })} />);
    const dataTransfer = transfer();
    fireEvent.dragStart(card(), { dataTransfer });
    await waitFor(() => expect(document.querySelector(".sc-heldcard")).not.toBeNull());
    fireEvent.dragEnd(card(), { dataTransfer });
    await waitFor(() => expect(document.querySelector(".sc-heldcard")).toBeNull());
    expect(card()).not.toHaveClass("sc-bkmoving");
    expect(moveBookings).not.toHaveBeenCalled();
  });

  it("put down where it was moves nothing, and a longer one is chosen in the head before it's dropped", async () => {
    moveBookings.mockResolvedValue(moved);
    render(<ScheduleBoard data={page({ payloads: [dayOf([on(ANN)])] })} />);
    fireEvent.dragStart(card(), { dataTransfer: transfer() });
    await waitFor(() => expect(document.querySelector(".sc-heldcard")).not.toBeNull());
    const [ann] = cols();
    fireEvent.click(ann, { clientX: 0, clientY: 5 });
    expect(moveBookings).not.toHaveBeenCalled();
    expect(document.querySelector(".sc-heldcard")).toBeNull();
    fireEvent.dragStart(card(), { dataTransfer: transfer() });
    await waitFor(() => expect(document.querySelector(".sc-heldcard")).not.toBeNull());
    await userEvent.click(screen.getByRole("combobox", { name: "How long" }));
    await userEvent.click(screen.getByRole("option", { name: "4 h" }));
    fireEvent.click(tall(document.querySelector<HTMLElement>(".sc-col")!), { clientX: 66, clientY: 5 });
    await waitFor(() => expect(moveBookings).toHaveBeenCalledTimes(1));
    expect(moveBookings.mock.calls[0][0]).toEqual({ bookings: [{ activity: `a-${ANN}`, start: `${DAY} 08:00:00`, end: `${DAY} 12:00:00` }] });
  });

  it("a team's booking moves together, in time only: every one of theirs in one go, and no other column takes it", async () => {
    moveBookings.mockResolvedValue({ ...moved, said: "2 people are on 3517 9:00 to 11:00 now" });
    render(<ScheduleBoard data={page({ payloads: [dayOf([on(ANN), on(BOB)])] })} />);
    fireEvent.dragStart(card(), { dataTransfer: transfer() });
    await waitFor(() => expect(document.querySelector(".sc-heldcard")).not.toBeNull());
    const [team, cal] = cols();
    fireEvent.mouseMove(cal, { clientX: 132, clientY: 5 });
    expect(document.querySelector(".sc-heldcard")).toHaveTextContent("Stays with its team");
    expect(cal).toHaveClass("sc-dim");
    fireEvent.click(cal, { clientX: 132, clientY: 5 });
    expect(moveBookings).not.toHaveBeenCalled();
    fireEvent.click(team, { clientX: 132, clientY: 5 });
    await waitFor(() => expect(moveBookings).toHaveBeenCalledTimes(1));
    expect(moveBookings.mock.calls[0][0]).toEqual({
      bookings: [
        { activity: `a-${ANN}`, start: `${DAY} 09:00:00`, end: `${DAY} 11:00:00` },
        { activity: `a-${BOB}`, start: `${DAY} 09:00:00`, end: `${DAY} 11:00:00` },
      ],
    });
  });

  it("one person's booking dropped on a team asks which of them takes it, and never all of them", async () => {
    moveBookings.mockResolvedValue(moved);
    const other = { ...job(), remoteId: "j-3600", jobNumber: "3600", clientName: "Sample Co" };
    const onOther = (who: string) => ({ ...on(who, "07:00", "15:00"), uuid: `o-${who}`, jobUuid: "j-3600" });
    render(<ScheduleBoard data={page({ payloads: [dayOf([onOther(ANN), onOther(BOB), on(CAL, "10:00", "12:00")], { jobs: [job(), other] })] })} />);
    fireEvent.dragStart(card(), { dataTransfer: transfer() });
    await waitFor(() => expect(document.querySelector(".sc-heldcard")).not.toBeNull());
    fireEvent.click(cols()[0], { clientX: 0, clientY: 5 });
    const ask = screen.getByRole("alertdialog", { name: "Who it's for" });
    expect(ask).toHaveTextContent("Who takes 3517 Fake Homes?");
    expect(within(ask).queryByRole("button", { name: /^All/ })).toBeNull();
    await userEvent.click(within(ask).getByRole("button", { name: "Bob F" }));
    await waitFor(() => expect(moveBookings).toHaveBeenCalledTimes(1));
    expect(moveBookings.mock.calls[0][0]).toEqual({ bookings: [{ activity: `a-${CAL}`, to: BOB, start: `${DAY} 07:00:00`, end: `${DAY} 09:00:00` }] });
  });

  it("its bottom edge is pulled to make it longer: the card says its hours as it grows, and it's sent with the start it had", async () => {
    moveBookings.mockResolvedValue(moved);
    render(<ScheduleBoard data={page({ payloads: [dayOf([on(ANN)])] })} />);
    cols();
    const edge = card().querySelector(".sc-edge") as HTMLElement;
    fireEvent.mouseDown(edge, { clientX: 132 });
    fireEvent.mouseMove(document, { clientX: 270 });
    expect(card()).toHaveClass("sc-bksizing");
    expect(card().querySelector(".sc-sizeto")).toHaveTextContent("7 to 11 am");
    fireEvent.mouseUp(document, { clientX: 270 });
    /* the press that ends a pull doesn't open the booking's details */
    fireEvent.click(card());
    expect(screen.queryByRole("dialog", { name: "3517 Fake Homes" })).toBeNull();
    await waitFor(() => expect(moveBookings).toHaveBeenCalledTimes(1));
    expect(moveBookings.mock.calls[0][0]).toEqual({ bookings: [{ activity: `a-${ANN}`, start: `${DAY} 07:00:00`, end: `${DAY} 11:00:00` }] });
  });

  it("an edge let go where it was sends nothing, and never pulls shorter than half an hour", async () => {
    moveBookings.mockResolvedValue(moved);
    render(<ScheduleBoard data={page({ payloads: [dayOf([on(ANN)])] })} />);
    cols();
    fireEvent.mouseDown(card().querySelector(".sc-edge") as HTMLElement, { clientX: 132 });
    fireEvent.mouseUp(document, { clientX: 132 });
    expect(moveBookings).not.toHaveBeenCalled();
    fireEvent.mouseDown(card().querySelector(".sc-edge") as HTMLElement, { clientX: 132 });
    fireEvent.mouseMove(document, { clientX: 0 });
    fireEvent.mouseUp(document, { clientX: 0 });
    await waitFor(() => expect(moveBookings).toHaveBeenCalledTimes(1));
    expect(moveBookings.mock.calls[0][0].bookings[0]).toMatchObject({ start: `${DAY} 07:00:00`, end: `${DAY} 07:30:00` });
  });

  it("stays where it is when it's done, or when booking from here is off: no drag, no edge, no Move", async () => {
    render(<ScheduleBoard data={page({ payloads: [dayOf([on(ANN)], { jobs: [job("Completed", DAY)] })] })} />);
    expect(card()).not.toHaveAttribute("draggable");
    expect(card().querySelector(".sc-edge")).toBeNull();
    cleanup();
    render(<ScheduleBoard data={page({ canBook: false, payloads: [dayOf([on(ANN)])] })} />);
    expect(card()).not.toHaveAttribute("draggable");
    await userEvent.click(card());
    expect(within(screen.getByRole("dialog", { name: "3517 Fake Homes" })).queryByRole("button", { name: "Move" })).toBeNull();
  });

  /* let go, it's down: a refusal is said, and the booking stays where it was (Isaac, 2 December 2026) */
  it("says why when it's refused, and leaves it where it was", async () => {
    moveBookings.mockResolvedValue({ ok: false, error: "ServiceM8 said no." });
    const toast = jest.fn();
    render(
      <WindowsContext.Provider value={{ toast } as never}>
        <ScheduleBoard data={page({ payloads: [dayOf([on(ANN)])] })} />
      </WindowsContext.Provider>,
    );
    fireEvent.dragStart(card(), { dataTransfer: transfer() });
    await waitFor(() => expect(document.querySelector(".sc-heldcard")).not.toBeNull());
    fireEvent.click(cols()[1], { clientX: 0, clientY: 5 });
    await waitFor(() => expect(moveBookings).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("ServiceM8 said no.", undefined));
    expect(document.querySelector(".sc-holding")).toBeNull();
    expect(document.querySelector(".sc-land")).toBeNull();
    expect(card()).not.toHaveClass("sc-bkmoving");
  });
});

describe("the Week as rows", () => {
  const WEEK = ["2026-10-26", "2026-10-27", "2026-10-28", "2026-10-29", "2026-10-30"];
  const ANN = "aa-1";
  const BOB = "bb-2";
  const job = { remoteId: "j-3517", jobNumber: "3517", status: "Work Order", clientName: "Fake Homes", description: null, suburb: "Sampleton", categoryName: "Install", categoryColour: null, date: null, quoteDate: null, completionDate: null, nextBooking: null, money: null, paidCents: 0 };
  const staff = [
    { uuid: ANN, name: "Ann Fake" },
    { uuid: BOB, name: "Bob Fake" },
  ];
  const week = (): SchedulePayload[] =>
    WEEK.map(
      (dayISO, i) =>
        ({
          ...payload(dayISO),
          staff,
          jobs: i < 2 ? [job] : [],
          activities: i < 2 ? [{ uuid: `a-${i}`, jobUuid: "j-3517", staffUuid: ANN, start: `${dayISO} 07:00:00`, end: `${dayISO} 15:00:00`, wasScheduled: 1 }] : [],
        }) as unknown as SchedulePayload,
    );

  it("draws a job over days as one bar, says Free on an empty day, and counts who's free under each day", async () => {
    render(<ScheduleBoard data={page({ view: "week", days: WEEK, payloads: week() })} />);
    const bars = screen.getAllByRole("link", { name: /^3517 Fake Homes/ });
    expect(bars).toHaveLength(1);
    expect(bars[0]).toHaveAccessibleName("3517 Fake Homes, 2 days, 7 am");
    expect(bars[0]).toHaveTextContent("Sampleton");
    /* Ann is free three days, Bob all five */
    expect(screen.getAllByText("Free")).toHaveLength(8);
    expect(screen.getAllByText("1 free")).toHaveLength(2);
    expect(screen.getAllByText("2 free")).toHaveLength(3);
  });

  it("one day's booking is dragged to another day or person, keeping its hours; a job over days is moved on the Day", async () => {
    moveBookings.mockResolvedValue({ ok: true, said: "Bob is on 3600 Thursday 29 October 9:00 to 11:00 now", state: "sent", undo: null });
    const other = { ...job, remoteId: "j-3600", jobNumber: "3600", clientName: "Sample Co" };
    const days = week().map((p, i) => (i === 2 ? ({ ...p, jobs: [other], activities: [{ uuid: "a-wed", jobUuid: "j-3600", staffUuid: ANN, start: `${WEEK[2]} 09:00:00`, end: `${WEEK[2]} 11:00:00`, wasScheduled: 1 }] } as unknown as SchedulePayload) : p));
    render(<ScheduleBoard data={page({ view: "week", days: WEEK, payloads: days })} />);
    expect(screen.getByRole("link", { name: /^3517 Fake Homes/ })).toHaveAttribute("draggable", "false");
    const bar = screen.getByRole("link", { name: /^3600 Sample Co/ });
    expect(bar).toHaveAttribute("draggable", "true");
    fireEvent.dragStart(bar, { dataTransfer: { setData: jest.fn(), setDragImage: jest.fn(), effectAllowed: "" } });
    await waitFor(() => expect(document.querySelector(".sc-heldcard")).not.toBeNull());
    expect(bar).toHaveClass("sc-bkmoving");
    /* Bob's row, Thursday */
    const cell = document.querySelectorAll<HTMLElement>(".sc-wrow")[1].querySelectorAll<HTMLElement>(".sc-cell")[3];
    /* entering a day says it's a place to drop, so a hand that crosses straight in and lets go still lands */
    const dataTransfer = { setData: jest.fn(), setDragImage: jest.fn(), effectAllowed: "" };
    expect(fireEvent.dragEnter(cell, { dataTransfer })).toBe(false);
    /* only Bob's row draws it, on Thursday, at the hours it keeps */
    const land = document.querySelectorAll<HTMLElement>(".sc-wrow")[1].querySelector(".sc-land");
    expect(land).toHaveTextContent("9 am");
    expect(document.querySelectorAll(".sc-land")).toHaveLength(1);
    fireEvent.drop(cell, { dataTransfer });
    await waitFor(() => expect(moveBookings).toHaveBeenCalledTimes(1));
    expect(moveBookings.mock.calls[0][0]).toEqual({ bookings: [{ activity: "a-wed", to: BOB, start: `${WEEK[3]} 09:00:00`, end: `${WEEK[3]} 11:00:00` }] });
  });
});
