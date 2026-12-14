import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { BookingCard, DayBooking, WeekLine, bookingRoom } from "../schedule-board";
import type { DayBlock } from "@/lib/schedule/board";

jest.mock("next/navigation", () => ({ useRouter: () => ({ push: jest.fn(), refresh: jest.fn(), prefetch: jest.fn() }) }));
jest.mock("@/app/actions/booking-sm8", () => ({ bookJobIn: jest.fn(), readBookInContext: jest.fn(), takeBackBooking: jest.fn() }));
jest.mock("@/app/actions/schedule-panel", () => ({ loadSchedulePanel: jest.fn() }));
jest.mock("@/app/actions/job-stars", () => ({ starJob: jest.fn() }));
global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ starred: false }) })) as never;
jest.mock("@/components/making/regular-days-off-form", () => ({ RegularDaysOffForm: () => null }));
jest.mock("@/components/making/new-job-form", () => ({ NewJobForm: () => null }));
jest.mock("@/app/actions/schedule-blocks", () => ({ makeScheduleBlock: jest.fn(), placeScheduleBlock: jest.fn(), unplaceScheduleBlock: jest.fn(), removeScheduleBlock: jest.fn() }));
jest.mock("@/app/actions/schedule-move", () => ({ moveBookings: jest.fn(), undoMoveBookings: jest.fn() }));

/* A booking's card (Isaac, 23 October 2026, E of "Schedule card colour"):
   the job number in a coloured box, a coloured hairline, the rest white. */

const blk = (over: Partial<DayBlock> = {}): DayBlock => ({
  key: "a1",
  jobUuid: "job-3401",
  number: "3401",
  client: "Val",
  suburb: "Fictonia Beach",
  hue: "purple",
  startMin: 420,
  endMin: 900,
  with: ["David Hann"],
  kind: "Install",
  street: null,
  about: null,
  state: "onsite",
  ...over,
});

const draw = (b: DayBlock, clash = false) =>
  render(<BookingCard blk={b} crew={b.with.length + 1} when="7 am" clash={clash} className="sc-blk" style={{}} />).container.querySelector("a")!;

it("puts the job number in a box of the job's colour, and the client, suburb, type, time, crew and state on three lines", () => {
  const card = draw(blk());
  expect(card).toHaveClass("sc-card", "sc-card--purple");
  expect(card).toHaveAttribute("href", expect.stringContaining("job-3401"));
  expect(card.querySelector(".sc-cn")).toHaveTextContent("3401");
  expect(card.querySelector(".sc-c1")).toHaveTextContent("Val");
  expect(card.querySelector(".sc-c2")).toHaveTextContent("Fictonia Beach");
  const third = card.querySelector(".sc-c3") as HTMLElement;
  expect(third).toHaveTextContent("Install");
  expect(third).toHaveTextContent("7 am");
  expect(screen.getByLabelText("2 people booked")).toHaveTextContent("2");
  expect(screen.getByText("On site").closest(".pt-state")).toHaveClass("pt-state--good");
  /* no names of the crew on the card: the count says it */
  expect(card).not.toHaveTextContent("David");
});

it("turns a done card's colour grey, and says Done", () => {
  const card = draw(blk({ state: "done" }));
  expect(card).toHaveClass("sc-card--grey");
  expect(screen.getByText("Done")).toBeInTheDocument();
});

it("wears an orange edge when it clashes, and says nothing of state while just booked", () => {
  const card = draw(blk({ state: null, with: [] }), true);
  expect(card).toHaveClass("sc-clash");
  expect(card.querySelector(".pt-state")).toBeNull();
  expect(screen.getByLabelText("1 person booked")).toBeInTheDocument();
});

it("says a job that didn't go ahead in red", () => {
  draw(blk({ state: "unsuccessful", hue: "red" }));
  expect(screen.getByText("Didn't go ahead").closest(".pt-state")).toHaveClass("pt-state--wrong");
});

describe("a booking on the Day (the calendar, 29 November 2026)", () => {
  const day = (b: DayBlock, clash = false) => render(<DayBooking blk={b} clash={clash} onOpen={() => {}} style={{}} />).container.querySelector("button")!;

  it("says what its hours give it room for: one line, the name, the type, the suburb, then where it's up to", () => {
    expect([30, 45, 60, 90, 105, 120].map(bookingRoom)).toEqual(["line", "name", "time", "place", "state", "tall"]);
  });

  /* Isaac, 29 November 2026: "show job type on card", then "Yes, build it"
     to the type on its own line under the client with the start time moved
     up into the band */
  it("puts the job number and the start time in a band of the job's colour, then the client, the job's type, the suburb and where it's up to", () => {
    const card = day(blk());
    expect(card).toHaveClass("sc-bk", "sc-bk--tall", "sc-card--purple");
    const band = card.querySelector(".sc-band") as HTMLElement;
    expect([...band.children].map((c) => c.textContent)).toEqual(["3401", "7 am"]);
    const body = card.querySelector(".sc-bkb") as HTMLElement;
    expect([...body.children].map((c) => c.textContent)).toEqual(["Val", "Install", "Fictonia Beach", "On site"]);
    expect(screen.getByText("On site").closest(".pt-state")).toHaveClass("pt-state--good");
    /* who's on it is a press away, not on the card */
    expect(card).not.toHaveTextContent("David");
    expect(card).toHaveAccessibleName("3401 Val, 7 am to 3 pm, on site");
  });

  it("an hour's booking keeps the client and the type; under an hour the client alone, the time still in the band; half an hour is one line", () => {
    const hour = day(blk({ startMin: 600, endMin: 660 }));
    expect(hour).toHaveClass("sc-bk--time");
    expect(hour.querySelector(".sc-band")).toHaveTextContent("340110 am");
    expect(hour.querySelector(".sc-bkb")).toHaveTextContent("ValInstall");
    expect(hour).not.toHaveTextContent("Fictonia Beach");
    cleanup();
    const short = day(blk({ startMin: 600, endMin: 645 }));
    expect(short).toHaveClass("sc-bk--name");
    expect(short.querySelector(".sc-band")).toHaveTextContent("340110 am");
    expect(short.querySelector(".sc-bkb")).toHaveTextContent("Val");
    expect(short).not.toHaveTextContent("Install");
    cleanup();
    const half = day(blk({ startMin: 600, endMin: 630 }));
    expect(half).toHaveClass("sc-bk--line");
    expect(half).toHaveTextContent("3401Val");
    expect(half).not.toHaveTextContent("10 am");
  });

  it("a job with no type says none, and leaves no empty line", () => {
    const card = day(blk({ kind: null }));
    expect(card.querySelector(".sc-bkk")).toBeNull();
    expect([...(card.querySelector(".sc-bkb") as HTMLElement).children].map((c) => c.textContent)).toEqual(["Val", "Fictonia Beach", "On site"]);
  });

  it("a done booking's band goes grey and carries the tick where the time was, and says nothing more", () => {
    const card = day(blk({ state: "done" }));
    expect(card).toHaveClass("sc-card--grey", "sc-bkdone");
    expect(card.querySelector(".sc-band")).toContainElement(screen.getByRole("img", { name: "Done" }));
    expect(card.querySelector(".sc-band")).not.toHaveTextContent("7 am");
    expect(card.querySelector(".pt-state")).toBeNull();
  });

  it("can be picked up and pulled only where it's given the means: dragged, and its bottom edge", () => {
    const fixed = day(blk());
    expect(fixed).not.toHaveAttribute("draggable");
    expect(fixed.querySelector(".sc-edge")).toBeNull();
    cleanup();
    const onSize = jest.fn();
    const card = render(<DayBooking blk={blk({ state: null })} onOpen={() => {}} style={{}} onPick={() => {}} onSize={onSize} />).container.querySelector("button")!;
    expect(card).toHaveAttribute("draggable", "true");
    fireEvent.mouseDown(card.querySelector(".sc-edge")!);
    expect(onSize).toHaveBeenCalledTimes(1);
    cleanup();
    /* in the hand it's faint where it was; pulled, it says the hours it would have */
    const held = render(<DayBooking blk={blk({ state: null })} onOpen={() => {}} style={{}} onPick={() => {}} moving sizedTo={960} />).container.querySelector("button")!;
    expect(held).toHaveClass("sc-bkmoving", "sc-bksizing");
    expect(held.querySelector(".sc-sizeto")).toHaveTextContent("7 am to 4 pm");
  });

  it("a job with no colour of its own is grey but not done", () => {
    const card = day(blk({ hue: "grey", state: null }));
    expect(card).toHaveClass("sc-card--grey");
    expect(card).not.toHaveClass("sc-bkdone");
    expect(screen.queryByRole("img", { name: "Done" })).toBeNull();
  });

  it("wears an orange edge when it clashes, and is pressed to open what it doesn't say", () => {
    const onOpen = jest.fn();
    const card = render(<DayBooking blk={blk()} clash onOpen={onOpen} style={{}} />).container.querySelector("button")!;
    expect(card).toHaveClass("sc-clash");
    expect(card).toHaveAttribute("aria-haspopup", "dialog");
    card.click();
    expect(onOpen).toHaveBeenCalledTimes(1);
  });
});

describe("a booking in the Week (the calendar, 29 November 2026)", () => {
  const line = (b: DayBlock, days = 1, clash = false) => render(<WeekLine blk={b} days={days} clash={clash} style={{}} />).container.querySelector("a")!;

  it("is one line: the number in its colour, the start time, the client, and how many are on it", () => {
    const card = line(blk());
    expect(card).toHaveClass("sc-wl", "sc-card--purple");
    expect(card).toHaveAttribute("href", expect.stringContaining("job-3401"));
    expect(card.querySelector(".sc-wln")).toHaveTextContent("3401");
    expect(card.querySelector(".sc-wlt")).toHaveTextContent("7 am");
    expect(card.querySelector(".sc-wlc")).toHaveTextContent("Val");
    expect(card.querySelector(".sc-crew")).toHaveTextContent("2");
    /* the suburb is a bar's, where the job runs over days */
    expect(card).not.toHaveTextContent("Fictonia Beach");
    expect(card).toHaveAccessibleName("3401 Val, 7 am, 2 people");
  });

  it("a job over days is one bar with its suburb; alone on it, no count; done, the tick", () => {
    const card = line(blk({ with: [], state: "done" }), 3);
    expect(card.querySelector(".sc-wls")).toHaveTextContent("Fictonia Beach");
    expect(card.querySelector(".sc-crew")).toBeNull();
    expect(card).toHaveClass("sc-card--grey", "sc-bkdone");
    expect(screen.getByRole("img", { name: "Done" })).toBeInTheDocument();
    expect(card).toHaveAccessibleName("3401 Val, 3 days, 7 am, done");
  });

  it("wears an orange edge when it's one of two at once", () => {
    expect(line(blk(), 1, true)).toHaveClass("sc-clash");
  });
});
