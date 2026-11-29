/* THE JOB CARD'S BOOKINGS, ON ITS VISITS FACE (two-way phase 3, PR D):
   D-1, D-5, D-7, D-11, D-14 and D-15, and the doors that open Book in,
   which is the Visit form now, a dialog over the card with the job filled
   in (making/visit-form; its own suite holds what it does inside).

   The card draws what the server says and nothing of its own: Book a visit
   only where the record offers it, each booking once — a standing booking
   carries its line in its visit's dialog (Isaac's mock of 25 October 2026,
   frame 4), where Cancel visit is its Undo; anything else is drawn above
   the visits — a leftover's Clear asked in place in its dialog, and a poll
   while anything is on its way. Where the deployment books nothing the
   record has no `bookings` and the detail no `booked`, and the next booking
   is the one visit coming up. */

import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { BookedEntry, MirrorJobDetail } from "@/lib/workboard/all-jobs-query";
import type { JobCardRead, JobBookings, JobRecordRead } from "@/app/actions/workboard";
import type { AllJobRow } from "@/lib/workboard/all-jobs";
import type { BookingLineResult, BookingStates, VerbView } from "@/app/actions/booking-sm8";
import { BOOKING_WORDS, type BookingState } from "@/lib/integrations/sm8-booking-plan";
import { STALE_DEPLOY_WORDS } from "@/lib/stale-deploy";
import { UnrecognizedActionError } from "next/dist/client/components/unrecognized-action-error";

const readMirrorJob = jest.fn(async (): Promise<JobCardRead> => ({ detail: null, focusRemoteId: null }));
const readJobRecord = jest.fn(async (): Promise<JobRecordRead | null> => null);
/* The job's page mode draws its conversation, whose Add photo reaches the
   documents actions ("use server", which jsdom can't load). */
jest.mock("@/app/actions/site-notes", () => ({ addSiteNote: jest.fn(), changeSiteNote: jest.fn(), removeSiteNote: jest.fn() }));
jest.mock("@/components/jobs/site-notes-read", () => ({ fetchSiteNoteCount: jest.fn(async () => 0), fetchSiteNotes: jest.fn(async () => null) }));
jest.mock("@/app/actions/documents", () => ({ deleteDocument: jest.fn(async () => ({ ok: true })) }));
jest.mock("@/app/actions/job-plans", () => ({ readPlansOnJob: jest.fn(async () => []), addPlansToJob: jest.fn(async () => ({ ok: true, planIds: [], already: 0 })) }));
jest.mock("@/lib/documents/file-on-job", () => ({ fileOnJob: jest.fn(async () => ({ ok: false, error: "no upload in this test" })) }));
/* the Activity feed's Add to my notes */
jest.mock("@/app/actions/my-notes", () => ({ addMyNote: jest.fn(async () => ({ ok: true, id: "my-1" })), deleteMyNote: jest.fn(async () => ({ ok: true })) }));
/* Ask the architect (join 3, slice 3): its server action, never reached here */
jest.mock("@/app/actions/job-asks", () => ({ readAskEmail: jest.fn(async () => null), sendAskEmail: jest.fn() }));
jest.mock("@/app/actions/workboard", () => ({
  readMirrorJob: (...a: unknown[]) => readMirrorJob(...(a as [])),
  readJobRecord: (...a: unknown[]) => readJobRecord(...(a as [])),
  readJobFiles: jest.fn(async () => null),
  readClaim: jest.fn(async () => null),
  createProjectFromJob: jest.fn(async () => ({ ok: true, id: "p" })),
}));
jest.mock("@/app/actions/workboard-media", () => ({
  cacheJobFiles: jest.fn(async () => ({ ok: true, cached: 0, remaining: 0, media: null, note: null })),
}));
jest.mock("@/app/actions/job-deposit", () => ({ setNoDeposit: jest.fn(async (_j: string, on: boolean) => ({ ok: true, noDeposit: on })) }));
/* the Quote section's send to ServiceM8: offered nowhere here */
jest.mock("@/app/actions/quote-sm8", () => ({
  quoteSendOffered: jest.fn(async () => ({ offered: false, trial: false })),
  sendQuoteToSm8: jest.fn(),
}));
jest.mock("@/app/actions/job-customer", () => ({
  customerEditOffered: jest.fn(async () => false),
  readCustomerForEdit: jest.fn(),
  saveCustomer: jest.fn(),
}));
jest.mock("@/app/actions/job-check-ins", () => ({
  readMyCheckIn: jest.fn(async () => null),
  checkIn: jest.fn(async () => null),
  checkOut: jest.fn(async () => null),
}));
/* Materials' Bought: nothing bought on these jobs */
jest.mock("@/app/actions/purchases", () => ({ jobBought: async () => ({ lines: [], allowanceCents: null, money: false }) }));
jest.mock("@/app/actions/job-picklist", () => ({
  listJobPicklist: jest.fn(async () => []),
  setPicklistItemPicked: jest.fn(async () => null),
  removePicklistItem: jest.fn(async () => {}),
  addJobPicklistItem: jest.fn(async () => ({})),
}));
jest.mock("@/app/actions/photo-readings", () => ({
  readJobPhotos: jest.fn(async () => ({ ok: true, read: 0, remaining: 0, note: null })),
}));
jest.mock("@/app/actions/job-photo-favourites", () => ({
  listJobPhotoFavourites: jest.fn(async () => []),
  setJobPhotoFavourite: jest.fn(async () => ({ ok: true, starred: false, note: null })),
}));
jest.mock("next/navigation", () => ({ useRouter: () => ({ push: jest.fn() }) }));
const openRecordByName = jest.fn(async (_words: string) => null as { href: string; label: string; line: string } | null);
jest.mock("@/app/actions/tiff-open", () => ({ openRecordByName: (w: string) => openRecordByName(w) }));
/* the job page's Overview holds the Tiff modal's conversation, which reads the calendar's line actions */
jest.mock("@/app/actions/calendar", () => ({ fileCalendarLine: jest.fn(), noteOnCalendarEvents: jest.fn(), undoCalendarLine: jest.fn() }));
jest.mock("@/app/actions/workboard-notes", () => ({
  routeNote: jest.fn(async () => ({ ok: false, error: "no" })),
  dismissNote: jest.fn(async () => ({ ok: true, summary: "" })),
  clearFlag: jest.fn(async () => ({ ok: true })),
  restoreFlag: jest.fn(async () => ({ ok: true, summary: "" })),
}));
jest.mock("@/app/actions/job-notes", () => ({
  addJobNote: jest.fn(async () => ({})),
  removeJobNote: jest.fn(async () => {}),
  taskFromJobNote: jest.fn(async () => ({ ok: true, taskId: "t" })),
  dismissJobNote: jest.fn(async () => {}),
}));

const bk = {
  readBookInContext: jest.fn(async (_i: { jobUuid: string; days: string[] }) => ({ ok: false as const, error: "Not in a test." })),
  bookJobIn: jest.fn(async () => ({ ok: false as const, error: "Not in a test." })),
  takeBackBooking: jest.fn(async (_i: { jobUuid: string; rowId: string }): Promise<BookingLineResult> => ({ ok: true, line: null })),
  retryBooking: jest.fn(async (_i: { jobUuid: string; rowId: string }): Promise<BookingLineResult> => ({ ok: true, line: null })),
  clearLeftoverBooking: jest.fn(
    async (_i: { jobUuid: string; activityUuid: string; seen: { staffUuid: string; start: string }; pressId: string }): Promise<BookingLineResult> => ({
      ok: true,
      line: null,
    })
  ),
  readBookingStates: jest.fn(async (_i: { jobUuid: string }): Promise<BookingStates | null> => null),
};
jest.mock("@/app/actions/booking-sm8", () => ({
  readBookInContext: (...a: unknown[]) => bk.readBookInContext(...(a as [never])),
  bookJobIn: (...a: unknown[]) => bk.bookJobIn(...(a as [])),
  takeBackBooking: (...a: unknown[]) => bk.takeBackBooking(...(a as [never])),
  retryBooking: (...a: unknown[]) => bk.retryBooking(...(a as [never])),
  clearLeftoverBooking: (...a: unknown[]) => bk.clearLeftoverBooking(...(a as [never])),
  readBookingStates: (...a: unknown[]) => bk.readBookingStates(...(a as [never])),
}));

import { useState } from "react";
import { JobSheet } from "../job-sheet";
import type { JobSection } from "@/lib/jobs/job-sections";

type JobProps = Omit<Parameters<typeof JobSheet>[0], "page"> & { section?: JobSection };
/** The job's page on one section; a move to another section draws it, as the page does. */
function Job({ section: first = "on-site", ...p }: JobProps) {
  const [section, setSection] = useState<JobSection>(first);
  return <JobSheet {...p} page={{ section, onSection: setSection, actions: [], onAction: () => {} }} />;
}

/** The Visit form, open over the page on this job. */
const visitForm = async () => {
  const form = await screen.findByRole("dialog", { name: "Book a visit" });
  expect(within(form).getByText("Job 3342, Sample Client Pty Ltd, Example Bay")).toBeInTheDocument();
  return form;
};

const JOB = "0b1e0b1e-0000-4000-8000-00000000d001";
const SAM = "5a0e5a0e-0000-4000-8000-00000000a001";
const ALEX = "5a0e5a0e-0000-4000-8000-00000000a002";
const MINE = "7e7e7e7e-0000-4000-8000-000000000002";
const THEIRS = "7e7e7e7e-0000-4000-8000-000000000001";
const NOT_YET = "7e7e7e7e-0000-4000-8000-000000000009";
const LEFT = "7e7e7e7e-0000-4000-8000-000000000003";

const row = (): AllJobRow => ({
  key: `sm8:${JOB}`,
  kind: "sm8",
  id: JOB,
  number: "3342",
  numberSystem: "sm8",
  clientName: "Sample Client Pty Ltd",
  title: "Service the units",
  suburb: "Example Bay",
  categoryName: "Service",
  categoryColour: "#e7b5ff",
  statusLabel: "Work Order",
  tone: "",
  date: "2026-10-01 09:00:00",
  dateLabel: "raised",
  booked: true,
  tracked: null,
  money: null,
  sortOn: "2026-10-01",
});

const entry = (over: Partial<BookedEntry> = {}): BookedEntry => ({
  uuid: THEIRS,
  staffUuid: SAM,
  staffName: "Sam Tester",
  staffTitle: null,
  start: "2026-10-07 08:00:00",
  end: "2026-10-07 10:00:00",
  ourRow: null,
  leftover: false,
  ...over,
});

const detail = (over: Partial<MirrorJobDetail> = {}): MirrorJobDetail => ({
  remoteId: JOB,
  jobNumber: "3342",
  status: "Work Order",
  clientName: "Sample Client Pty Ltd",
  description: "Service the units",
  workDone: null,
  address: null,
  suburb: "Example Bay",
  geoLine: "Example Bay NSW 2029",
  categoryName: "Service",
  categoryColour: "#e7b5ff",
  purchaseOrder: null,
  date: "2026-10-01 09:00:00",
  quoteDate: null,
  quoteSentOn: "2026-08-01",
  workOrderDate: "2026-10-02 09:00:00",
  completionDate: null,
  nextBooking: { start: "2026-10-07 08:00:00", end: "2026-10-07 10:00:00", staffName: "Sam Tester", staffTitle: null },
  timeOnSite: null,
  dateOn: "2026-10-07",
  dateLabel: "booked",
  visits: [],
  queue: null,
  checklist: [],
  contacts: [],
  money: null,
  designs: [],
  timezone: null,
  ...over,
});

const sentLine: BookingState = { key: "line.sent", text: BOOKING_WORDS.line.sent, tone: "ok", acts: ["undo", "open_in_sm8"] };

const bookings = (over: Partial<JobBookings> = {}): JobBookings => ({
  offered: true,
  canBook: true,
  canClear: true,
  trial: false,
  hold: null,
  zone: "Australia/Sydney",
  verbs: [],
  lines: {},
  ...over,
});

const record = (b?: JobBookings | null): JobRecordRead => ({
  notes: [],
  ourNotes: [],
  attention: { items: [], total: 0 },
  assignable: [],
  ledger: null,
  family: null,
  summary: null,
  ...(b === undefined ? {} : { bookings: b }),
});

/** Ours, standing: Alex at 1 pm, Booked in ServiceM8, with its press. */
const ourVerb = (state: BookingState = sentLine): VerbView => ({
  verbId: "press-1",
  presses: ["press-1"],
  at: "2026-10-05T21:00:00.000Z",
  status: { rowId: "s-1", state: { key: "line.statusSent", text: BOOKING_WORDS.line.statusSent, tone: "ok", acts: [] } },
  bookings: [
    {
      rowId: "c-2",
      op: "create",
      uuid: MINE,
      staffUuid: ALEX,
      name: "Alex Sample",
      start: "2026-10-07 13:00:00",
      end: "2026-10-07 15:00:00",
      state,
      standing: true,
    },
  ],
});

const noop = () => {};
const props = { manage: true, moneyVisible: false, onCreateAgreement: noop, onOpenTracked: noop, onToast: jest.fn() };
const visits = () => within(document.querySelector("#jcsec-visits") as HTMLElement);
const BOOK = "Book a visit";
/** A visit card on the face, by its date block and time ("Wed7Oct1pm to 3pm"). */
const card = (text: RegExp) => visits().getAllByRole("button").find((b) => b.classList.contains("jv-card") && text.test(b.textContent ?? ""));
/** A visit pressed: its dialog. */
const openVisit = async (text: RegExp, heading: string) => {
  await waitFor(() => expect(card(text)).toBeDefined());
  await userEvent.click(card(text)!);
  return within(await screen.findByRole("dialog", { name: heading }));
};
/** The job's page on Visits, with the job read. */
const open = async (extra: Partial<JobProps> = {}) => {
  render(<Job row={row()} {...props} {...extra} />);
  await waitFor(() => expect(readMirrorJob).toHaveBeenCalled());
  await act(async () => {});
};

beforeEach(() => {
  readMirrorJob.mockReset().mockResolvedValue({ detail: detail(), focusRemoteId: null });
  readJobRecord.mockReset().mockResolvedValue(record());
  for (const f of Object.values(bk)) f.mockClear();
  bk.readBookingStates.mockReset().mockResolvedValue(null);
  bk.readBookInContext.mockReset().mockResolvedValue({ ok: false, error: "Not in a test." });
  bk.bookJobIn.mockReset().mockResolvedValue({ ok: false, error: "Not in a test." });
  bk.takeBackBooking.mockReset().mockResolvedValue({ ok: true, line: null });
  bk.retryBooking.mockReset().mockResolvedValue({ ok: true, line: null });
  bk.clearLeftoverBooking.mockReset().mockResolvedValue({ ok: true, line: null });
  (global as { fetch?: unknown }).fetch = jest.fn(async () => ({ json: async () => ({ ok: false }) }));
});
afterEach(() => jest.useRealTimers());

describe("where the deployment books nothing (D-14)", () => {
  it("(F) the next booking is the one visit coming up, with no Book a visit, no line, no poll", async () => {
    await open();
    /* waited for, as openVisit does: the facts card's Site notes count is one more render first */
    await waitFor(() => expect(card(/^Wed7Oct8am to 10am/)).toBeDefined());
    expect(visits().getByRole("img", { name: "Sam Tester" })).toBeInTheDocument();
    expect(visits().queryByRole("button", { name: BOOK })).toBeNull();
    expect(visits().queryByText(BOOKING_WORDS.line.sent)).toBeNull();
    expect(document.querySelectorAll("#jcsec-visits .wb2-mline")).toHaveLength(0);
    expect(document.querySelectorAll("#jcsec-visits .wb2-jcattsave")).toHaveLength(0);
    /* pressed, it says what it is, with neither door */
    const d = await openVisit(/^Wed7Oct/, "Wed 7 Oct, 8am to 10am");
    expect(d.queryByRole("button")).toBeNull();
    expect(bk.readBookingStates).not.toHaveBeenCalled();
    expect(bk.readBookInContext).not.toHaveBeenCalled();
  });
});

describe("Book a visit on the card (D-1)", () => {
  it("(F) heads the visits where the record offers it, and opens the Visit form with the job filled in", async () => {
    readMirrorJob.mockResolvedValue({ detail: detail({ booked: [entry()] }), focusRemoteId: null });
    readJobRecord.mockResolvedValue(record(bookings()));
    await open();
    const book = await visits().findByRole("button", { name: BOOK });
    expect(book).toHaveClass("pt-btn--main");
    expect(book.compareDocumentPosition(card(/^Wed7Oct/)!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await userEvent.click(book);
    await visitForm();
    expect(bk.readBookInContext).toHaveBeenCalledWith(expect.objectContaining({ jobUuid: JOB }));
  });

  it("names nobody on a booking with no person in the words' own fill", async () => {
    readMirrorJob.mockResolvedValue({ detail: detail({ booked: [entry({ staffUuid: null, staffName: null })] }), focusRemoteId: null });
    readJobRecord.mockResolvedValue(record(bookings()));
    await open();
    expect(await visits().findByRole("img", { name: BOOKING_WORDS.fill.person })).toBeInTheDocument();
  });

  it("(F) is absent where the record doesn't offer it, and so is Change visit", async () => {
    readMirrorJob.mockResolvedValue({ detail: detail({ booked: [entry()] }), focusRemoteId: null });
    readJobRecord.mockResolvedValue(record(bookings({ canBook: false })));
    await open();
    const d = await openVisit(/^Wed7Oct/, "Wed 7 Oct, 8am to 10am");
    expect(visits().queryByRole("button", { name: BOOK })).toBeNull();
    expect(d.queryByRole("button", { name: "Change visit" })).toBeNull();
  });

  it("(F) Change visit opens Book a visit on the visit, everyone going in it", async () => {
    readMirrorJob.mockResolvedValue({
      detail: detail({ booked: [entry(), entry({ uuid: MINE, staffUuid: ALEX, staffName: "Alex Sample" })] }),
      focusRemoteId: null,
    });
    readJobRecord.mockResolvedValue(record(bookings()));
    bk.readBookInContext.mockResolvedValue({
      ok: true,
      offered: true,
      trial: false,
      hold: null,
      zone: "Australia/Sydney",
      today: "2026-10-06",
      job: { uuid: JOB, number: "3342", status: "Work Order", editDate: "2026-10-01 10:00:00" },
      bookings: [],
      days: { "2026-10-07": [] },
      jobNumbers: {},
      staff: [
        { uuid: SAM, name: "Sam Tester", you: false, linked: true },
        { uuid: ALEX, name: "Alex Sample", you: false, linked: true },
      ],
      readAt: "2026-10-05T22:00:00.000Z",
      off: {},
    } as never);
    await open();
    /* two people at one time are one visit */
    const d = await openVisit(/^Wed7Oct/, "Wed 7 Oct, 8am to 10am");
    expect(within(d.getByRole("list", { name: "Who's going" })).getAllByRole("listitem")).toHaveLength(2);
    await userEvent.click(d.getByRole("button", { name: "Change visit" }));
    const form = await visitForm();
    await waitFor(() => expect(within(form).getByRole("combobox", { name: BOOKING_WORDS.panel.who })).toHaveTextContent("Sam Tester and Alex Sample"));
    expect(within(form).getByText("1 visit, Wed 7 Oct, 8am to 10am")).toBeInTheDocument();
  });
});

describe("each booking drawn once (D-15)", () => {
  it("(F) a standing booking of ours carries its line in its visit's dialog, never also above the visits, and Cancel visit is its Undo", async () => {
    readMirrorJob.mockResolvedValue({
      detail: detail({ booked: [entry(), entry({ uuid: MINE, staffUuid: ALEX, staffName: "Alex Sample", start: "2026-10-07 13:00:00", end: "2026-10-07 15:00:00", ourRow: "c-2" })] }),
      focusRemoteId: null,
    });
    readJobRecord.mockResolvedValue(record(bookings({ verbs: [ourVerb()], lines: { [MINE]: sentLine } })));
    await open();
    /* the status change is said once, above */
    expect(await visits().findAllByText(BOOKING_WORDS.line.statusSent)).toHaveLength(1);
    expect(visits().queryByText(BOOKING_WORDS.line.sent)).toBeNull();
    expect(visits().queryByRole("button", { name: BOOKING_WORDS.door.undo })).toBeNull();
    const d = await openVisit(/^Wed7Oct1pm to 3pm/, "Wed 7 Oct, 1pm to 3pm");
    expect(d.getAllByText(BOOKING_WORDS.line.sent)).toHaveLength(1);
    expect(d.getByRole("link", { name: BOOKING_WORDS.door.openInSm8 })).toHaveAttribute("href", `https://go.servicem8.com/OpenJob/${JOB}`);
    expect(d.queryByRole("button", { name: BOOKING_WORDS.door.undo })).toBeNull();
    expect(d.getByRole("button", { name: "Cancel visit" })).toHaveClass("pt-btn--delete");
  });

  it("(F) a booking made in ServiceM8 says it is booked there, with no Cancel visit", async () => {
    readMirrorJob.mockResolvedValue({ detail: detail({ booked: [entry()] }), focusRemoteId: null });
    readJobRecord.mockResolvedValue(record(bookings()));
    await open();
    const d = await openVisit(/^Wed7Oct/, "Wed 7 Oct, 8am to 10am");
    expect(d.getByText(BOOKING_WORDS.line.sent)).toHaveClass("sw-state", "ok");
    expect(d.queryByRole("button", { name: "Cancel visit" })).toBeNull();
  });

  it("(F) ...and so while it is taken out: Taking it out of ServiceM8 sits in its dialog", async () => {
    const taking: BookingState = { key: "line.takingOut", text: BOOKING_WORDS.line.takingOut, tone: null, acts: [] };
    readMirrorJob.mockResolvedValue({
      detail: detail({ booked: [entry({ uuid: MINE, staffUuid: ALEX, staffName: "Alex Sample", start: "2026-10-07 13:00:00", end: "2026-10-07 15:00:00", ourRow: "c-2" })] }),
      focusRemoteId: null,
    });
    readJobRecord.mockResolvedValue(record(bookings({ verbs: [ourVerb(taking)], lines: { [MINE]: taking } })));
    await open();
    await waitFor(() => expect(card(/^Wed7Oct/)).toBeDefined());
    expect(visits().queryByText(BOOKING_WORDS.line.takingOut)).toBeNull();
    const d = await openVisit(/^Wed7Oct/, "Wed 7 Oct, 1pm to 3pm");
    expect(d.getAllByText(BOOKING_WORDS.line.takingOut)).toHaveLength(1);
    expect(d.queryByRole("button", { name: "Cancel visit" })).toBeNull();
  });

  it("(F) a booking pressed after the card loaded — a line of its own, but not on the list yet — is drawn once, above the visits", async () => {
    readMirrorJob.mockResolvedValue({ detail: detail({ booked: [entry()] }), focusRemoteId: null });
    readJobRecord.mockResolvedValue(record(bookings({ verbs: [ourVerb()], lines: { [MINE]: sentLine } })));
    await open();
    const face = visits();
    expect(await face.findAllByText(BOOKING_WORDS.line.sent)).toHaveLength(1);
    expect(face.getAllByRole("button", { name: BOOKING_WORDS.door.undo })).toHaveLength(1);
    expect(face.getByText(BOOKING_WORDS.line.sent).compareDocumentPosition(card(/^Wed7Oct/)!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("(F) a booking the list doesn't hold is drawn once, above the visits, with its line", async () => {
    const moved: BookingState = { key: "line.keptOther", text: BOOKING_WORDS.line.keptOther, tone: "bad", acts: ["undo", "open_in_sm8"] };
    const v = ourVerb(moved);
    v.bookings[0] = { ...v.bookings[0], uuid: NOT_YET, standing: false };
    readMirrorJob.mockResolvedValue({ detail: detail({ booked: [entry()] }), focusRemoteId: null });
    readJobRecord.mockResolvedValue(record(bookings({ verbs: [v], lines: {} })));
    await open();
    const face = visits();
    expect(await face.findAllByText(BOOKING_WORDS.line.keptOther)).toHaveLength(1);
    const line = face.getByText(BOOKING_WORDS.line.keptOther);
    expect(line).toHaveClass("sw-state", "bad");
    expect(line.compareDocumentPosition(card(/^Wed7Oct/)!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(face.getByRole("link", { name: BOOKING_WORDS.door.openInSm8 })).toHaveAttribute("href", `https://go.servicem8.com/OpenJob/${JOB}`);
  });
});

describe("a line's doors (D-5)", () => {
  it("(F) Cancel visit takes every booking of it this viewer may back by its row, and the card reads its lines again", async () => {
    readMirrorJob.mockResolvedValue({
      detail: detail({ booked: [entry({ uuid: MINE, staffUuid: ALEX, staffName: "Alex Sample", ourRow: "c-2" }), entry()] }),
      focusRemoteId: null,
    });
    readJobRecord.mockResolvedValue(record(bookings({ verbs: [ourVerb()], lines: { [MINE]: sentLine } })));
    await open();
    const d = await openVisit(/^Wed7Oct/, "Wed 7 Oct, 8am to 10am");
    /* one of ours, one made in ServiceM8: each says where it stands */
    expect(d.getByText("Alex Sample", { selector: ".jv-whose b" })).toBeInTheDocument();
    await userEvent.click(d.getByRole("button", { name: "Cancel visit" }));
    expect(bk.takeBackBooking.mock.calls).toEqual([[{ jobUuid: JOB, rowId: "c-2" }]]);
    await waitFor(() => expect(bk.readBookingStates).toHaveBeenCalledWith({ jobUuid: JOB }));
  });

  it("(F) Try again goes again by its row; Look again opens the Visit form on the booking", async () => {
    const failed: BookingState = { key: "line.notSent", text: "Not booked. ServiceM8 refused the booking.", tone: "bad", acts: ["try_again", "cancel"] };
    const look: BookingState = { key: "line.notSent", text: "Not booked. Changed in ServiceM8. Look again.", tone: null, acts: ["look_again"] };
    const v = ourVerb(failed);
    v.bookings[0] = { ...v.bookings[0], uuid: NOT_YET, standing: false };
    v.bookings.push({ ...v.bookings[0], rowId: "c-3", uuid: LEFT, start: "2026-10-08 11:00:00", end: "2026-10-08 14:00:00", state: look });
    readJobRecord.mockResolvedValue(record(bookings({ verbs: [v] })));
    await open();
    await userEvent.click(await visits().findByRole("button", { name: BOOKING_WORDS.door.tryAgain }));
    expect(bk.retryBooking).toHaveBeenCalledWith({ jobUuid: JOB, rowId: "c-2" });
    await userEvent.click(visits().getByRole("button", { name: BOOKING_WORDS.door.cancel }));
    expect(bk.takeBackBooking).toHaveBeenCalledWith({ jobUuid: JOB, rowId: "c-2" });
    await userEvent.click(visits().getByRole("button", { name: BOOKING_WORDS.door.lookAgain }));
    await visitForm();
    expect(bk.readBookInContext).toHaveBeenCalledWith({ jobUuid: JOB, days: ["2026-10-08"] });
  });

  /* The walk of 2026-09-28: a tab open across a deploy pressed Cancel, the
     server had no such action any more, and the card said "couldn't queue
     it. Try again", which no try could make true. */
  it("(F) a Cancel from a tab older than the deploy says to reload, never to try again", async () => {
    const failed: BookingState = { key: "line.notSent", text: "Not booked. ServiceM8 refused the booking.", tone: "bad", acts: ["try_again", "cancel"] };
    const v = ourVerb(failed);
    v.bookings[0] = { ...v.bookings[0], uuid: NOT_YET, standing: false };
    readJobRecord.mockResolvedValue(record(bookings({ verbs: [v] })));
    bk.takeBackBooking.mockRejectedValue(
      new UnrecognizedActionError('Server Action "7f00" was not found on the server. \nRead more: https://nextjs.org/docs/messages/failed-to-find-server-action')
    );
    const onToast = jest.fn();
    await open({ onToast });
    await userEvent.click(await visits().findByRole("button", { name: BOOKING_WORDS.door.cancel }));
    await waitFor(() => expect(onToast).toHaveBeenCalledWith(STALE_DEPLOY_WORDS));
    expect(onToast).not.toHaveBeenCalledWith(BOOKING_WORDS.press.unqueued);
  });

  it("a Cancel that fails any other way still says it couldn't queue it", async () => {
    const failed: BookingState = { key: "line.notSent", text: "Not booked. ServiceM8 refused the booking.", tone: "bad", acts: ["try_again", "cancel"] };
    const v = ourVerb(failed);
    v.bookings[0] = { ...v.bookings[0], uuid: NOT_YET, standing: false };
    readJobRecord.mockResolvedValue(record(bookings({ verbs: [v] })));
    bk.takeBackBooking.mockRejectedValue(new Error("fetch failed"));
    const onToast = jest.fn();
    await open({ onToast });
    await userEvent.click(await visits().findByRole("button", { name: BOOKING_WORDS.door.cancel }));
    await waitFor(() => expect(onToast).toHaveBeenCalledWith(BOOKING_WORDS.press.unqueued));
    expect(onToast).not.toHaveBeenCalledWith(STALE_DEPLOY_WORDS);
  });

  it("a refused press says why, and a Try again answered Look again opens the Visit form", async () => {
    const failed: BookingState = { key: "line.notSent", text: "Not booked. ServiceM8 refused the booking.", tone: "bad", acts: ["try_again"] };
    const v = ourVerb(failed);
    v.bookings[0] = { ...v.bookings[0], uuid: NOT_YET, standing: false };
    readJobRecord.mockResolvedValue(record(bookings({ verbs: [v] })));
    bk.retryBooking.mockResolvedValue({ ok: false, error: BOOKING_WORDS.press.tooSoon, lookAgain: true });
    await open();
    await userEvent.click(await visits().findByRole("button", { name: BOOKING_WORDS.door.tryAgain }));
    await waitFor(() => expect(props.onToast).toHaveBeenCalledWith(BOOKING_WORDS.press.tooSoon));
    await visitForm();
  });
});

describe("a leftover (D-7)", () => {
  /** The leftover's visit, Thu 8 Oct, pressed. */
  const openLeftover = () => openVisit(/^Thu8Oct/, "Thu 8 Oct, 9am to 11am");
  const leftover = (status: string) => {
    readMirrorJob.mockResolvedValue({
      detail: detail({ status, booked: [entry(), entry({ uuid: LEFT, start: "2026-10-08 09:00:00", end: "2026-10-08 11:00:00", leftover: true })] }),
      focusRemoteId: null,
    });
  };

  it("(F) says it is finished but still booked, with Clear booking, asked in place with the focus on Keep", async () => {
    leftover("Completed");
    readJobRecord.mockResolvedValue(record(bookings({ canBook: false })));
    await open();
    const face = await openLeftover();
    expect(face.getByText(BOOKING_WORDS.line.leftover)).toBeInTheDocument();
    await userEvent.click(face.getByRole("button", { name: BOOKING_WORDS.door.clearBooking }));
    const question = "Take Sam Tester's booking on Thu 8 Oct, 9:00 am off job 3342 in ServiceM8? The job is Completed. HeyTiff can't put it back.";
    expect(face.getByRole("group", { name: question })).toBeInTheDocument();
    expect(face.getByRole("button", { name: BOOKING_WORDS.door.keep })).toHaveFocus();
    await userEvent.click(face.getByRole("button", { name: BOOKING_WORDS.door.clearBooking }));
    expect(bk.clearLeftoverBooking).toHaveBeenCalledWith({
      jobUuid: JOB,
      activityUuid: LEFT,
      seen: { staffUuid: SAM, start: "2026-10-08 09:00:00" },
      pressId: expect.stringMatching(/^[0-9a-f-]{36}$/),
    });
  });

  it("(F) on an Unsuccessful job too, in its words", async () => {
    leftover("Unsuccessful");
    readJobRecord.mockResolvedValue(record(bookings({ canBook: false })));
    await open();
    const d = await openLeftover();
    expect(d.getByText(BOOKING_WORDS.line.leftoverUnsuccessful)).toBeInTheDocument();
    expect(d.getByRole("button", { name: BOOKING_WORDS.door.clearBooking })).toBeInTheDocument();
  });

  it("(F) offers no Clear to a viewer who may not press", async () => {
    leftover("Completed");
    readJobRecord.mockResolvedValue(record(bookings({ canBook: false, canClear: false })));
    await open();
    const d = await openLeftover();
    expect(d.getByText(BOOKING_WORDS.line.leftover)).toBeInTheDocument();
    expect(d.queryByRole("button", { name: BOOKING_WORDS.door.clearBooking })).toBeNull();
  });

  /** A Clear of the leftover, above the list, with its line. */
  const clearVerb = (state: BookingState): VerbView => ({
    verbId: "press-clear",
    presses: ["press-clear"],
    at: "2026-10-05T21:30:00.000Z",
    status: null,
    bookings: [
      { rowId: "d-1", op: "clear", uuid: LEFT, staffUuid: SAM, name: "Sam Tester", start: "2026-10-08 09:00:00", end: "2026-10-08 11:00:00", state, standing: false },
    ],
  });
  const clearDoors = () => screen.queryAllByRole("button", { name: BOOKING_WORDS.door.clearBooking });

  it.each([
    ["a trial", { key: "line.clearTrial", text: BOOKING_WORDS.line.clearTrial, tone: null, acts: [] }, 1],
    ["one that asks for a fresh look", { key: "line.notCleared", text: "Not cleared. Changed in ServiceM8. Look again.", tone: null, acts: ["look_again"] }, 1],
    ["one on its way", { key: "line.clearing", text: BOOKING_WORDS.line.clearing, tone: null, acts: [] }, 0],
    ["one waiting", { key: "line.clearWaiting", text: "Not cleared yet. Sending is paused.", tone: null, acts: [] }, 0],
    ["one with its own Try again", { key: "line.notCleared", text: "Not cleared. ServiceM8 refused to remove the booking.", tone: "bad", acts: ["try_again"] }, 0],
  ] as const)("(F) after %s, the leftover's own Clear door is there %i time(s)", async (_what, state, doors) => {
    leftover("Completed");
    readJobRecord.mockResolvedValue(record(bookings({ canBook: false, verbs: [clearVerb({ ...state, acts: [...state.acts] })] })));
    await open();
    const d = await openLeftover();
    d.getByText(BOOKING_WORDS.line.leftover);
    expect(clearDoors()).toHaveLength(doors);
  });

  it("(F) Look again on a Clear reads the card again and asks again while it is still a leftover", async () => {
    leftover("Completed");
    const look: BookingState = { key: "line.notCleared", text: "Not cleared. Changed in ServiceM8. Look again.", tone: null, acts: ["look_again"] };
    readJobRecord.mockResolvedValue(record(bookings({ canBook: false, verbs: [clearVerb(look)] })));
    await open();
    const reads = readMirrorJob.mock.calls.length;
    await userEvent.click(await visits().findByRole("button", { name: BOOKING_WORDS.door.lookAgain }));
    await waitFor(() => expect(readMirrorJob.mock.calls.length).toBe(reads + 1));
    const d = await openLeftover();
    expect(await d.findByRole("button", { name: BOOKING_WORDS.door.keep })).toBeInTheDocument();
  });

  it("Keep backs out", async () => {
    leftover("Completed");
    readJobRecord.mockResolvedValue(record(bookings({ canBook: false })));
    await open();
    const d = await openLeftover();
    await userEvent.click(d.getByRole("button", { name: BOOKING_WORDS.door.clearBooking }));
    const keep = await d.findByRole("button", { name: BOOKING_WORDS.door.keep });
    await userEvent.click(keep);
    expect(d.queryByRole("button", { name: BOOKING_WORDS.door.keep })).toBeNull();
    expect(bk.clearLeftoverBooking).not.toHaveBeenCalled();
  });
});

describe("the poll (D-11)", () => {
  it("(F) asks every 10 s while a line is on its way, at most 6 times, and hides a booking a read says we took out", async () => {
    jest.useFakeTimers({ doNotFake: ["queueMicrotask", "nextTick", "setImmediate"] });
    const sending: BookingState = { key: "line.sending", text: BOOKING_WORDS.line.sending, tone: null, acts: ["cancel"] };
    const v = ourVerb(sending);
    v.bookings[0] = { ...v.bookings[0], uuid: NOT_YET, standing: false };
    readMirrorJob.mockResolvedValue({ detail: detail({ booked: [entry()] }), focusRemoteId: null });
    readJobRecord.mockResolvedValue(record(bookings({ verbs: [v] })));
    bk.readBookingStates.mockResolvedValue({ verbs: [v], lines: {}, gone: [THEIRS.toUpperCase()] });
    render(<Job row={row()} {...props} />);
    await act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });
    expect(visits().getByText(BOOKING_WORDS.line.sending)).toBeInTheDocument();
    expect(card(/^Wed7Oct/)).toBeDefined();
    expect(bk.readBookingStates).not.toHaveBeenCalled();

    await act(async () => {
      await jest.advanceTimersByTimeAsync(10_000);
    });
    expect(bk.readBookingStates).toHaveBeenCalledTimes(1);
    /* the one we took out leaves the list */
    expect(card(/^Wed7Oct/)).toBeUndefined();

    for (let i = 0; i < 10; i++) {
      await act(async () => {
        await jest.advanceTimersByTimeAsync(10_000);
      });
    }
    expect(bk.readBookingStates).toHaveBeenCalledTimes(6);
  });

  it("(F) stops once nothing is waiting", async () => {
    jest.useFakeTimers({ doNotFake: ["queueMicrotask", "nextTick", "setImmediate"] });
    const sending: BookingState = { key: "line.sending", text: BOOKING_WORDS.line.sending, tone: null, acts: [] };
    const v = ourVerb(sending);
    v.bookings[0] = { ...v.bookings[0], uuid: NOT_YET, standing: false };
    readJobRecord.mockResolvedValue(record(bookings({ verbs: [v] })));
    bk.readBookingStates.mockResolvedValue({ verbs: [ourVerb()], lines: {}, gone: [] });
    render(<Job row={row()} {...props} />);
    await act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(10_000);
    });
    expect(bk.readBookingStates).toHaveBeenCalledTimes(1);
    for (let i = 0; i < 5; i++) {
      await act(async () => {
        await jest.advanceTimersByTimeAsync(10_000);
      });
    }
    expect(bk.readBookingStates).toHaveBeenCalledTimes(1);
  });

  it("(F) a trial Book in that makes a Quote a Work Order stops asking once a read has answered", async () => {
    jest.useFakeTimers({ doNotFake: ["queueMicrotask", "nextTick", "setImmediate"] });
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    /* a trial's status change has no line to say; its booking says Trial run */
    const trial: VerbView = {
      ...ourVerb({ key: "line.trial", text: BOOKING_WORDS.line.trial, tone: null, acts: ["cancel"] }),
      status: null,
    };
    trial.bookings[0] = { ...trial.bookings[0], uuid: NOT_YET, standing: false };
    readMirrorJob.mockResolvedValue({ detail: detail({ booked: [] }), focusRemoteId: null });
    readJobRecord.mockResolvedValue(record(bookings()));
    bk.readBookInContext.mockResolvedValue({
      ok: true,
      offered: true,
      trial: true,
      hold: null,
      zone: "Australia/Sydney",
      today: "2026-10-06",
      job: { uuid: JOB, number: "3342", status: "Quote", editDate: "2026-10-01 10:00:00" },
      bookings: [],
      days: { "2026-10-07": [] },
      jobNumbers: {},
      staff: [{ uuid: SAM, name: "Sam Tester", you: true, linked: true }],
      readAt: "2026-10-05T22:00:00.000Z",
    } as never);
    bk.bookJobIn.mockResolvedValue({ ok: true, verb: trial, rowIds: ["s-1", "c-2"] } as never);
    bk.readBookingStates.mockResolvedValue({ verbs: [trial], lines: {}, gone: [] });
    render(<Job row={row()} {...props} />);
    await act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });
    fireEvent.click(visits().getByRole("button", { name: BOOK }));
    const who = await screen.findByRole("combobox", { name: BOOKING_WORDS.panel.who });
    await waitFor(() => expect(who).toBeEnabled());
    fireEvent.click(who);
    fireEvent.click(within(screen.getByRole("listbox")).getByRole("option", { name: BOOKING_WORDS.panel.you }));
    fireEvent.keyDown(screen.getByRole("listbox"), { key: "Escape" });
    await user.click(screen.getByRole("button", { name: "Book visit" }));
    await act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });
    expect(bk.bookJobIn).toHaveBeenCalledTimes(1);
    for (let i = 0; i < 6; i++) {
      await act(async () => {
        await jest.advanceTimersByTimeAsync(10_000);
      });
    }
    expect(bk.readBookingStates).toHaveBeenCalledTimes(1);
  });

  it("(F) asks nothing where nothing is on its way", async () => {
    jest.useFakeTimers({ doNotFake: ["queueMicrotask", "nextTick", "setImmediate"] });
    readJobRecord.mockResolvedValue(record(bookings({ verbs: [ourVerb()] })));
    render(<Job row={row()} {...props} />);
    for (let i = 0; i < 3; i++) {
      await act(async () => {
        await jest.advanceTimersByTimeAsync(10_000);
      });
    }
    expect(bk.readBookingStates).not.toHaveBeenCalled();
  });
});
