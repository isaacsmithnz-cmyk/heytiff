import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ScheduleBoard } from "../schedule-board";
import type { PanelJob, SchedulePage } from "@/lib/schedule/schedule-page-query";
import type { SchedulePayload } from "@/lib/workboard/schedule-query";

/* The Schedule, as Isaac walked it on 25 October 2026: Open display kept
   through a change of view, the title saying only what the pager doesn't,
   and the Jobs to drag drawn as the board's own cards under a search box
   with its glass. A calendar since 29 November 2026: Jobs opens over the
   board from To book, a team shares a column, and what's held goes with
   the hand. */

const refresh = jest.fn();
jest.mock("next/navigation", () => ({ useRouter: () => ({ push: jest.fn(), refresh, prefetch: jest.fn() }) }));
const bookJobIn = jest.fn();
const readBookInContext = jest.fn();
jest.mock("@/app/actions/booking-sm8", () => ({ bookJobIn: (...a: unknown[]) => bookJobIn(...a), readBookInContext: (...a: unknown[]) => readBookInContext(...a), takeBackBooking: jest.fn() }));
const loadSchedulePanel = jest.fn();
jest.mock("@/app/actions/schedule-panel", () => ({ loadSchedulePanel: () => loadSchedulePanel() }));
jest.mock("@/components/making/regular-days-off-form", () => ({ RegularDaysOffForm: () => null }));
const placeScheduleBlock = jest.fn();
const unplaceScheduleBlock = jest.fn();
jest.mock("@/app/actions/schedule-blocks", () => ({
  makeScheduleBlock: jest.fn(),
  placeScheduleBlock: (...a: unknown[]) => placeScheduleBlock(...a),
  unplaceScheduleBlock: (...a: unknown[]) => unplaceScheduleBlock(...a),
  removeScheduleBlock: jest.fn(),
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
  ...over,
});
const JOB: PanelJob = { uuid: "j-3450", number: "3450", client: "QRS Build", site: "Fakesford", kind: "Install", hue: "purple", state: "Waiting on a day", tone: "look", toBook: true, words: "3450 qrs build fakesford install", about: null };

/** Jobs opens over the board from To book, and stays as it was left through a change of view. */
const openJobs = async () => {
  if (!screen.queryByRole("complementary", { name: "Jobs" })) await userEvent.click(screen.getByRole("button", { name: /^To book/ }));
  return screen.getByRole("complementary", { name: "Jobs" });
};

const requestFullscreen = jest.fn(() => Promise.resolve());
beforeAll(() => {
  Object.defineProperty(document.documentElement, "requestFullscreen", { configurable: true, value: requestFullscreen });
});
beforeEach(() => {
  loadSchedulePanel.mockResolvedValue({ ok: true, jobs: [JOB] });
  refresh.mockClear();
  bookJobIn.mockReset();
  readBookInContext.mockReset();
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
  it("(F) open over the board from To book, which counts them, and shut again", async () => {
    render(<ScheduleBoard data={page()} />);
    const door = await screen.findByRole("button", { name: "To book 1" });
    if (door.getAttribute("aria-pressed") === "true") await userEvent.click(door);
    expect(screen.queryByRole("complementary", { name: "Jobs" })).toBeNull();
    await userEvent.click(door);
    expect(door).toHaveAttribute("aria-pressed", "true");
    const jobs = screen.getByRole("complementary", { name: "Jobs" });
    await userEvent.click(within(jobs).getByRole("button", { name: "Close Jobs" }));
    expect(screen.queryByRole("complementary", { name: "Jobs" })).toBeNull();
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
    const jobs = screen.getByRole("complementary", { name: "Jobs" });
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

  it("shows waiting blocks above the search, apart from the jobs, only to someone who runs the board", async () => {
    loadSchedulePanel.mockResolvedValue({ ok: true, jobs: [JOB], blocks: [BLOCK] });
    render(<ScheduleBoard data={page({ canBlock: true })} />);
    await openJobs();
    const group = await screen.findByRole("list", { name: "Blocked out" });
    expect(within(group).getByRole("button", { name: "Supplier meeting, Warehouse, 2 h" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Block out time" })).toBeInTheDocument();
    /* the group comes before the search box */
    const search = screen.getByLabelText("Find a job, client or site");
    expect(group.compareDocumentPosition(search) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    cleanup();
    render(<ScheduleBoard data={page({ canBlock: false })} />);
    await openJobs();
    await screen.findByRole("button", { name: "3450 QRS Build" });
    expect(screen.queryByRole("list", { name: "Blocked out" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Block out time" })).toBeNull();
  });

  it("puts a picked block on the person whose column is pressed, with Undo", async () => {
    loadSchedulePanel.mockResolvedValue({ ok: true, jobs: [JOB], blocks: [BLOCK] });
    placeScheduleBlock.mockResolvedValue({ ok: true, id: "b-1", note: null });
    render(<ScheduleBoard data={page({ canBlock: true, payloads: [withLuke()] })} />);
    await openJobs();
    await userEvent.click(await screen.findByRole("button", { name: "Supplier meeting, Warehouse, 2 h" }));
    const track = document.querySelector(".sc-col") as HTMLElement;
    track.getBoundingClientRect = () => ({ left: 0, width: 100, top: 0, height: 660, right: 100, bottom: 660, x: 0, y: 0, toJSON: () => ({}) });
    await userEvent.click(track);
    await waitFor(() => expect(placeScheduleBlock).toHaveBeenCalled());
    const [id, place] = placeScheduleBlock.mock.calls[0];
    expect(id).toBe("b-1");
    expect(place).toMatchObject({ staffUuid: LUKE, day: DAY });
  });
});

describe("a weekend day", () => {
  const SAT = "2026-11-07";
  const ISAAC = "cd-2";
  const sat = (): SchedulePayload => ({ ...payload(SAT), staff: [{ uuid: ISAAC, name: "Isaac Smith" }] as SchedulePayload["staff"] });

  it("is bookable but outside standard hours: nobody's line says free", async () => {
    render(<ScheduleBoard data={page({ day: SAT, today: SAT, days: [SAT], payloads: [sat()] })} />);
    await screen.findByRole("button", { name: "To book 1" });
    expect(document.querySelectorAll(".sc-col")).toHaveLength(1);
    expect(screen.queryByText("Free")).toBeNull();
    cleanup();
    render(<ScheduleBoard data={page({ payloads: [{ ...sat(), dayISO: DAY }] })} />);
    await screen.findByRole("button", { name: "To book 1" });
    /* someone with nothing on still has a column, and it says Free (Isaac, 29 November 2026) */
    expect(screen.getByText("Free")).toBeInTheDocument();
  });

  it("lights no row as free while a job is held, and still books the row it's dropped on", async () => {
    loadSchedulePanel.mockResolvedValue({ ok: true, jobs: [JOB], blocks: [{ id: "b-1", what: "Test", where: null, minutes: 30 }] });
    placeScheduleBlock.mockResolvedValue({ ok: true, id: "b-1", note: null });
    render(<ScheduleBoard data={page({ day: SAT, today: SAT, days: [SAT], payloads: [sat()], canBlock: true })} />);
    await openJobs();
    await userEvent.click(await screen.findByRole("button", { name: "Test, 30 min" }));
    expect(document.querySelector(".sc-fit")).toBeNull();
    const track = document.querySelector(".sc-col") as HTMLElement;
    track.getBoundingClientRect = () => ({ left: 0, width: 100, top: 0, height: 660, right: 100, bottom: 660, x: 0, y: 0, toJSON: () => ({}) });
    /* the pointer over the column, as a hand would be before it presses */
    fireEvent.mouseMove(track, { clientX: 50, clientY: 0 });
    expect(document.querySelector(".sc-fit")).not.toBeNull();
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

  it("gives the people on the same job for the same hours one column, headed by how many, with the booking drawn once", async () => {
    render(<ScheduleBoard data={page({ payloads: [team()] })} />);
    expect(document.querySelectorAll(".sc-col")).toHaveLength(2);
    const head = screen.getByRole("img", { name: "2 people: Ann and Bob" });
    expect(head).toHaveTextContent("2");
    expect(head.parentElement!.querySelectorAll(".pt-initials")).toHaveLength(2);
    expect(head.parentElement).toHaveTextContent("Free from 2 pm");
    expect(screen.getAllByRole("button", { name: /^3517 Fake Homes/ })).toHaveLength(1);
    /* Cal has nothing on: a column of his own that says Free */
    expect(screen.getByText("Cal F")).toBeInTheDocument();
    expect(screen.getByText("Free")).toBeInTheDocument();
  });

  it("opens what a booking doesn't say when it's pressed: the kind, the hours, who, the street, what the job is, and the way in", async () => {
    render(<ScheduleBoard data={page({ payloads: [team()] })} />);
    const card = screen.getByRole("button", { name: /^3517 Fake Homes/ });
    expect(card).not.toHaveTextContent("Install");
    await userEvent.click(card);
    const pop = screen.getByRole("dialog", { name: "3517 Fake Homes" });
    expect(pop).toHaveTextContent("Install, Sampleton");
    expect(pop).toHaveTextContent("7 am to 2 pm");
    expect(pop).toHaveTextContent("Ann and Bob");
    expect(pop).toHaveTextContent("8 Dolor Ave, Sampleton");
    expect(pop).toHaveTextContent("Ducted system, five zones");
    expect(within(pop).getByRole("link", { name: "Open job" })).toHaveAttribute("href", expect.stringContaining("j-3517"));
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog", { name: "3517 Fake Homes" })).toBeNull();
  });

  it("a job picked up goes with the hand as its own card, saying who it's over and when, and Jobs steps out of the way", async () => {
    render(<ScheduleBoard data={page({ payloads: [team()] })} />);
    const jobs = await openJobs();
    await userEvent.click(await within(jobs).findByRole("button", { name: "3450 QRS Build" }));
    const held = document.querySelector(".sc-heldcard") as HTMLElement;
    expect(held).toHaveTextContent("3450");
    expect(held).toHaveTextContent("QRS Build");
    expect(document.querySelector(".sc-jobsp")).toHaveClass("sc-panelaway");
    /* To book gives way to what's held: its name, how long, and Put it down */
    expect(screen.queryByRole("button", { name: /^To book/ })).toBeNull();
    const cols = document.querySelectorAll<HTMLElement>(".sc-col");
    fireEvent.mouseMove(cols[1], { clientX: 5, clientY: 0 });
    expect(held).toHaveTextContent("Cal F, 7 to 9 am");
    fireEvent.mouseMove(cols[0], { clientX: 5, clientY: 0 });
    expect(held).toHaveTextContent("2 people");
    await userEvent.click(screen.getByRole("button", { name: "Put it down" }));
    expect(document.querySelector(".sc-heldcard")).toBeNull();
    expect(document.querySelector(".sc-jobsp")).not.toHaveClass("sc-panelaway");
  });

  it("a drop on a team's column asks who it's for, and All books every one of them in one go", async () => {
    readBookInContext.mockResolvedValue({ ok: true, job: { editDate: null }, readAt: "now" });
    bookJobIn.mockResolvedValue({ ok: true, rowIds: ["r1", "r2"] });
    render(<ScheduleBoard data={page({ payloads: [team()] })} />);
    const jobs = await openJobs();
    await userEvent.click(await within(jobs).findByRole("button", { name: "3450 QRS Build" }));
    const col = document.querySelectorAll<HTMLElement>(".sc-col")[0];
    fireEvent.click(col, { clientX: 5, clientY: 0 });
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
    fireEvent.click(document.querySelectorAll<HTMLElement>(".sc-col")[0], { clientX: 5, clientY: 0 });
    await userEvent.click(within(screen.getByRole("alertdialog", { name: "Who it's for" })).getByRole("button", { name: "Bob F" }));
    await waitFor(() => expect(bookJobIn).toHaveBeenCalledTimes(1));
    expect(bookJobIn.mock.calls[0][0].bookings).toEqual([{ staffUuid: BOB, day: DAY, start: "07:00", minutes: 120 }]);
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
});
