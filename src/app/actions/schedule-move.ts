"use server";

/* A BOOKING PICKED UP ON THE SCHEDULE AND PUT DOWN SOMEWHERE ELSE (Isaac, 29
   November 2026: "also drag jobs to change timing"). The web's Schedule
   moves a booking the way the phone's does: through lib/mobile/
   schedule-change, the one engine, whose gates are Book in's (the
   deployment books, Workboard manage, the owner while bookings are the
   owner's, and a press minted from this session). Nothing here writes to
   ServiceM8 and nothing here decides anything: it names bookings and where
   they go, the engine reads each as it is now, books the new one, takes the
   old one off, tells whoever was moved, and answers with the change that
   puts it back. */

import { revalidatePath } from "next/cache";
import { can, getDbRole } from "@/lib/permissions-server";
import type { Capability } from "@/lib/permissions";
import { sm8PressFromSession } from "@/lib/integrations/sm8-press";
import { BOOKING_WORDS } from "@/lib/integrations/sm8-booking-plan";
import { SHIFT_MAX, changeSchedule, type ScheduleChange } from "@/lib/mobile/schedule-change";
import type { MobileCtx } from "@/lib/mobile/auth";

export type BookingMove = { activity: string; to?: string; start: string; end: string };
export type MoveUndo = Extract<ScheduleChange, { do: "shift" }>;
export type MoveResult =
  | { ok: true; said: string; state: "sent" | "waiting" | "trial"; undo: MoveUndo | null }
  | { ok: false; error: string };

const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");

/** What the browser named, and nothing else of what it sent. */
function named(list: unknown): BookingMove[] | null {
  if (!Array.isArray(list) || list.length === 0 || list.length > SHIFT_MAX) return null;
  const out: BookingMove[] = [];
  for (const x of list as Record<string, unknown>[]) {
    const activity = text(x?.activity);
    const start = text(x?.start);
    const end = text(x?.end);
    if (!activity || !start || !end) return null;
    const to = text(x?.to);
    out.push(to ? { activity, to, start, end } : { activity, start, end });
  }
  return out;
}

/** One change through the engine, from this session; null where the press can't be made. */
async function run(change: ScheduleChange) {
  const pressed = await sm8PressFromSession();
  if (!pressed) return null;
  const [role, manage] = await Promise.all([getDbRole(), can("workboard_manage")]);
  const ctx: MobileCtx = {
    userId: pressed.userId,
    orgId: pressed.orgId,
    role,
    caps: new Set<Capability>(manage ? ["workboard_manage"] : []),
    orgIds: [pressed.orgId],
  };
  return changeSchedule(ctx, pressed, { change, tell: true });
}

/* the pages that read the day: the Schedule, the Workboard and Home, as Book in refreshes its own */
const refreshDays = () => {
  for (const path of ["/dashboard/schedule", "/dashboard/workboard", "/dashboard"]) revalidatePath(path);
};

async function press(change: MoveUndo): Promise<MoveResult> {
  try {
    const r = await run(change);
    if (!r) return { ok: false, error: BOOKING_WORDS.press.noManage };
    if (!r.ok) return { ok: false, error: r.error };
    refreshDays();
    return { ok: true, said: r.said, state: r.state, undo: r.undo?.do === "shift" ? r.undo : null };
  } catch {
    return { ok: false, error: BOOKING_WORDS.press.unqueued };
  }
}

/** Move the bookings named: each to its new time, day or person. */
export async function moveBookings(input: { bookings: BookingMove[] }): Promise<MoveResult> {
  const bookings = named(input?.bookings);
  if (!bookings) return { ok: false, error: BOOKING_WORDS.press.unqueued };
  return press({ do: "shift", bookings });
}

/* A BOOKING CANCELLED FROM ITS CARD (Isaac, 1 December 2026, after finding
   only ServiceM8 could take a test booking off: "Yes, mock it", then "Yes,
   build both"): each booking named comes off through the engine's Take
   off, as ServiceM8's Cancel booking does, whoever was on it told; a
   team's booking is one each, and all come off. The answer carries the
   bookings that put them back. */
export type CancelUndo = Extract<ScheduleChange, { do: "book" }>;
export type CancelResult = { ok: true; state: "sent" | "waiting" | "trial"; undo: CancelUndo[] } | { ok: false; error: string };

export async function cancelBookings(input: { activities: string[] }): Promise<CancelResult> {
  const list = Array.isArray(input?.activities) ? input.activities.map(text).filter(Boolean) : [];
  if (list.length === 0 || list.length > SHIFT_MAX) return { ok: false, error: BOOKING_WORDS.press.unqueued };
  try {
    const undo: CancelUndo[] = [];
    let state: "sent" | "waiting" | "trial" = "sent";
    for (const activity of list) {
      const r = await run({ do: "off", activity });
      if (!r) return { ok: false, error: BOOKING_WORDS.press.noManage };
      if (!r.ok) {
        if (undo.length) refreshDays();
        return { ok: false, error: r.error };
      }
      if (r.undo?.do === "book") undo.push(r.undo);
      if (r.state !== "sent") state = r.state;
    }
    refreshDays();
    return { ok: true, state, undo };
  } catch {
    return { ok: false, error: BOOKING_WORDS.press.unqueued };
  }
}

/** Put cancelled bookings back: each booked again as it was. */
export async function undoCancelBookings(input: { undo: CancelUndo[] }): Promise<{ ok: true } | { ok: false; error: string }> {
  const list = Array.isArray(input?.undo) ? input.undo.filter((u) => u?.do === "book") : [];
  if (list.length === 0 || list.length > SHIFT_MAX) return { ok: false, error: BOOKING_WORDS.press.unqueued };
  try {
    for (const u of list) {
      const r = await run({ do: "book", staff: text(u.staff), job: text(u.job), start: text(u.start), end: text(u.end) });
      if (!r) return { ok: false, error: BOOKING_WORDS.press.noManage };
      if (!r.ok) return { ok: false, error: r.error };
    }
    refreshDays();
    return { ok: true };
  } catch {
    return { ok: false, error: BOOKING_WORDS.press.unqueued };
  }
}

/** Put a move back: the change the move answered with, read again as it stands. */
export async function undoMoveBookings(input: { undo: MoveUndo }): Promise<MoveResult> {
  const bookings = input?.undo?.do === "shift" ? named(input.undo.bookings) : null;
  if (!bookings) return { ok: false, error: BOOKING_WORDS.press.unqueued };
  return press({ do: "shift", bookings });
}
