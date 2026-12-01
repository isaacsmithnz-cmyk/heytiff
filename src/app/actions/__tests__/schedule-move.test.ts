/**
 * @jest-environment node
 */

/* A booking moved from the web's Schedule (Isaac, 29 November 2026: "also
   drag jobs to change timing"): the action names bookings and where they
   go, and the phone's engine does the rest. What the browser sent is read
   for its names only; the press and what the presser may do come from the
   session; and the engine's answer comes back in its own words. */

const changeSchedule = jest.fn();
jest.mock("@/lib/mobile/schedule-change", () => ({ SHIFT_MAX: 12, changeSchedule: (...a: unknown[]) => changeSchedule(...a) }));
const sm8PressFromSession = jest.fn();
jest.mock("@/lib/integrations/sm8-press", () => ({ sm8PressFromSession: () => sm8PressFromSession() }));
const can = jest.fn();
const getDbRole = jest.fn();
jest.mock("@/lib/permissions-server", () => ({ can: (...a: unknown[]) => can(...a), getDbRole: () => getDbRole() }));
const revalidatePath = jest.fn();
jest.mock("next/cache", () => ({ revalidatePath: (...a: unknown[]) => revalidatePath(...a) }));

import { BOOKING_WORDS } from "@/lib/integrations/sm8-booking-plan";
import { cancelBookings, moveBookings, undoCancelBookings, undoMoveBookings } from "../schedule-move";

const PRESS = { orgId: "org-1", userId: "auth0|sam", staffId: "staff-sam", at: 1 };
const one = { activity: "a-1", to: "s-2", start: "2026-11-30 13:00:00", end: "2026-11-30 15:00:00" };
const undo = { do: "shift" as const, bookings: [{ activity: "new-1", to: "s-1", start: "2026-11-30 07:00:00", end: "2026-11-30 09:00:00" }] };

beforeEach(() => {
  changeSchedule.mockReset().mockResolvedValue({ ok: true, state: "sent", said: "Alex is on 9002 1:00 to 3:00 now", undo });
  sm8PressFromSession.mockReset().mockResolvedValue(PRESS);
  can.mockReset().mockResolvedValue(true);
  getDbRole.mockReset().mockResolvedValue("owner");
  revalidatePath.mockClear();
});

it("moves what's named as one press of the engine's, for whoever is signed in, telling those moved, and answers with what it said and its Undo", async () => {
  const r = await moveBookings({ bookings: [{ ...one, extra: "ignored" } as never, { activity: " a-2 ", start: one.start, end: one.end }] });
  expect(r).toEqual({ ok: true, said: "Alex is on 9002 1:00 to 3:00 now", state: "sent", undo });
  const [ctx, press, input] = changeSchedule.mock.calls[0];
  expect(press).toBe(PRESS);
  expect(ctx).toMatchObject({ userId: "auth0|sam", orgId: "org-1", role: "owner", orgIds: ["org-1"] });
  expect([...ctx.caps]).toEqual(["workboard_manage"]);
  /* only the names it was sent, trimmed; no one named where the booking stays theirs */
  expect(input).toEqual({ change: { do: "shift", bookings: [one, { activity: "a-2", start: one.start, end: one.end }] }, tell: true });
  expect(can).toHaveBeenCalledWith("workboard_manage");
  expect(revalidatePath.mock.calls.map((c) => c[0])).toEqual(["/dashboard/schedule", "/dashboard/workboard", "/dashboard"]);
});

it("someone who can't manage the Workboard goes to the engine with nothing it lets through, and its refusal comes back in its words", async () => {
  can.mockResolvedValue(false);
  changeSchedule.mockResolvedValue({ ok: false, error: BOOKING_WORDS.press.noManage, status: 403 });
  expect(await moveBookings({ bookings: [one] })).toEqual({ ok: false, error: BOOKING_WORDS.press.noManage });
  expect([...changeSchedule.mock.calls[0][0].caps]).toEqual([]);
  expect(revalidatePath).not.toHaveBeenCalled();
});

it("refuses before the engine: no session, nothing named, too many, or a booking with a piece missing", async () => {
  for (const bookings of [[], Array.from({ length: 13 }, () => one), [{ ...one, start: "" }], [{ ...one, activity: 7 }], "a-1"]) {
    expect(await moveBookings({ bookings: bookings as never })).toEqual({ ok: false, error: BOOKING_WORDS.press.unqueued });
  }
  expect(await moveBookings(undefined as never)).toMatchObject({ ok: false });
  sm8PressFromSession.mockResolvedValue(null);
  expect(await moveBookings({ bookings: [one] })).toEqual({ ok: false, error: BOOKING_WORDS.press.noManage });
  expect(changeSchedule).not.toHaveBeenCalled();
});

it("Undo sends back the move the engine answered with, and only a move", async () => {
  expect(await undoMoveBookings({ undo })).toMatchObject({ ok: true });
  expect(changeSchedule.mock.calls[0][2]).toEqual({ change: undo, tell: true });
  changeSchedule.mockClear();
  expect(await undoMoveBookings({ undo: { do: "off", activity: "a-1" } as never })).toEqual({ ok: false, error: BOOKING_WORDS.press.unqueued });
  expect(changeSchedule).not.toHaveBeenCalled();
});

it("an Undo of another kind from the engine isn't handed on, and a throw is said, not thrown", async () => {
  changeSchedule.mockResolvedValue({ ok: true, state: "waiting", said: "On its way", undo: { do: "time", activity: "x", start: one.start, end: one.end } });
  expect(await moveBookings({ bookings: [one] })).toEqual({ ok: true, said: "On its way", state: "waiting", undo: null });
  changeSchedule.mockRejectedValue(new Error("boom"));
  expect(await moveBookings({ bookings: [one] })).toEqual({ ok: false, error: BOOKING_WORDS.press.unqueued });
});

/* Cancel booking on a booking's card (Isaac, 1 December 2026) */
describe("Cancel booking", () => {
  const back = (a: string) => ({ do: "book" as const, staff: `s-${a}`, job: "j-1", start: "2026-11-30 07:00:00", end: "2026-11-30 09:00:00" });
  it("takes each booking named off through the engine, telling whoever was on it, and answers with the bookings that put them back", async () => {
    changeSchedule.mockImplementation(async (_c, _p, input: { change: { activity: string } }) => ({ ok: true, state: "sent", said: "off", undo: back(input.change.activity) }));
    const r = await cancelBookings({ activities: ["a-1", " a-2 "] });
    expect(r).toEqual({ ok: true, state: "sent", undo: [back("a-1"), back("a-2")] });
    expect(changeSchedule.mock.calls.map((c) => c[2])).toEqual([
      { change: { do: "off", activity: "a-1" }, tell: true },
      { change: { do: "off", activity: "a-2" }, tell: true },
    ]);
    expect(revalidatePath).toHaveBeenCalledWith("/dashboard/schedule");
  });

  it("stops at a refusal, in the engine's words; nothing named, or too many, never reaches it", async () => {
    changeSchedule.mockResolvedValue({ ok: false, error: BOOKING_WORDS.press.changed, status: 409 });
    expect(await cancelBookings({ activities: ["a-1", "a-2"] })).toEqual({ ok: false, error: BOOKING_WORDS.press.changed });
    expect(changeSchedule).toHaveBeenCalledTimes(1);
    changeSchedule.mockClear();
    for (const activities of [[], Array.from({ length: 13 }, () => "a"), "a-1"]) {
      expect(await cancelBookings({ activities: activities as never })).toEqual({ ok: false, error: BOOKING_WORDS.press.unqueued });
    }
    expect(changeSchedule).not.toHaveBeenCalled();
  });

  it("Undo books each back as it was, and only bookings", async () => {
    changeSchedule.mockResolvedValue({ ok: true, state: "sent", said: "on", undo: { do: "off", activity: "" } });
    expect(await undoCancelBookings({ undo: [back("a-1")] })).toEqual({ ok: true });
    expect(changeSchedule.mock.calls[0][2]).toEqual({ change: back("a-1"), tell: true });
    changeSchedule.mockClear();
    expect(await undoCancelBookings({ undo: [{ do: "off", activity: "a-1" } as never] })).toEqual({ ok: false, error: BOOKING_WORDS.press.unqueued });
    expect(changeSchedule).not.toHaveBeenCalled();
  });
});
