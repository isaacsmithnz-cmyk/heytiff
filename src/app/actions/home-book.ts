"use server";

import { revalidatePath } from "next/cache";
import { can, getDbRole } from "@/lib/permissions-server";
import type { Capability } from "@/lib/permissions";
import { sm8PressFromSession } from "@/lib/integrations/sm8-press";
import { BOOKING_WORDS } from "@/lib/integrations/sm8-booking-plan";
import { changeSchedule, type ScheduleChange } from "@/lib/mobile/schedule-change";
import { readCrewWeek } from "@/lib/mobile/crew-days";
import { todayOf } from "@/lib/mobile/used";
import { plusDays } from "@/lib/workboard/dates";
import type { MobileCtx } from "@/lib/mobile/auth";

/* BOOK, FROM HOME'S JOBS TO BOOK (Isaac, 8 December 2026, the gallery's 18,
   "who's free next six weeks", drag to book; 10 December 2026, "Yes, build
   it" to https://claude.ai/artifact/TUJMwUrhpqMa3EoqDZ1Pi5).

   The week of who's free is the phone's Book a visit's own read (lib/mobile/
   crew-days: Schedule capacity's people, their bookings, the gaps in their
   normal day, their time off), six weeks of it from this week's Monday. The
   booking is the phone's and the Schedule's own engine (lib/mobile/schedule-
   change, the `book` change), from this session's press, so a Completed job
   is booked as it is, the person booked is told, and Undo takes it off. */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STAMP = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/;
const WEEKS = 6;

async function sessionCtx(): Promise<{ ctx: MobileCtx; pressed: NonNullable<Awaited<ReturnType<typeof sm8PressFromSession>>> } | null> {
  const pressed = await sm8PressFromSession();
  if (!pressed) return null;
  const [role, manage] = await Promise.all([getDbRole(), can("workboard_manage")]);
  if (!manage) return null;
  return {
    pressed,
    ctx: { userId: pressed.userId, orgId: pressed.orgId, role, caps: new Set<Capability>(["workboard_manage"]), orgIds: [pressed.orgId] },
  };
}

export type BookPerson = { uuid: string; name: string; days: { day: string; work: boolean; off: string | null; free: { start: string; end: string }[]; freeMin: number }[] };
export type BookWeek = { from: string; today: string; people: BookPerson[]; bookable: boolean; why: string | null };

export async function readBookWeek(job: string, hours: number): Promise<{ ok: true; week: BookWeek } | { ok: false; error: string }> {
  if (typeof job !== "string" || !UUID.test(job)) return { ok: false, error: "Which job?" };
  const s = await sessionCtx();
  if (!s) return { ok: false, error: BOOKING_WORDS.press.noManage };
  const today = await todayOf(s.ctx.orgId);
  const dow = (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7;
  const from = plusDays(today, -dow);
  const minutes = Number.isFinite(hours) && hours > 0 ? Math.round(hours * 60) : null;
  const week = await readCrewWeek(s.ctx, { from, count: WEEKS * 7, job, skip: [], minutes }).catch(() => null);
  if (!week) return { ok: false, error: "The team's weeks couldn't be read. Try again in a moment." };
  const first = (n: string) => n.trim().split(/\s+/)[0] || n;
  return {
    ok: true,
    week: {
      from,
      today,
      people: week.crew.map((p) => ({
        uuid: p.uuid,
        name: first(p.name),
        days: p.days.map((d) => ({ day: d.day, work: d.work, off: d.off, free: d.free, freeMin: d.freeMin })),
      })),
      bookable: week.job ? week.job.bookable : true,
      why: week.job && !week.job.bookable ? `${week.job.status ?? "This job"} can't be booked from here.` : null,
    },
  };
}

type Booked = { ok: true; said: string; undo: ScheduleChange | null } | { ok: false; error: string };

async function run(change: ScheduleChange): Promise<Booked> {
  const s = await sessionCtx();
  if (!s) return { ok: false, error: BOOKING_WORDS.press.noManage };
  try {
    const r = await changeSchedule(s.ctx, s.pressed, { change, tell: true });
    if (!r.ok) return { ok: false, error: r.error };
    for (const path of ["/dashboard/schedule", "/dashboard/workboard"]) revalidatePath(path);
    return { ok: true, said: r.said, undo: r.undo };
  } catch {
    return { ok: false, error: BOOKING_WORDS.press.unqueued };
  }
}

export async function bookFromHome(input: { staff: string; job: string; start: string; end: string }): Promise<Booked> {
  const { staff, job, start, end } = input ?? ({} as typeof input);
  if (!UUID.test(String(staff)) || !UUID.test(String(job)) || !STAMP.test(String(start)) || !STAMP.test(String(end))) return { ok: false, error: BOOKING_WORDS.press.unqueued };
  return run({ do: "book", staff, job, start, end });
}

/** Undo: the change the booking answered with, and only a taking-off. */
export async function undoHomeBooking(change: ScheduleChange): Promise<Booked> {
  if (!change || change.do !== "off" || typeof change.activity !== "string" || !UUID.test(change.activity)) return { ok: false, error: BOOKING_WORDS.press.unqueued };
  return run({ do: "off", activity: change.activity });
}
