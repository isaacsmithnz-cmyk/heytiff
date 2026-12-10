"use server";

import { after } from "next/server";
import { can, requireOrg } from "@/lib/permissions-server";
import { staffProfileIdFor } from "@/lib/fleet/query";
import { sm8PressFromSession } from "@/lib/integrations/sm8-press";
import { completeChecked } from "@/lib/mobile/complete-checked";
import { moveOn } from "@/lib/mobile/office-lists";
import { todayOf } from "@/lib/mobile/used";
import { readMoneyWeeks } from "@/lib/dashboard/money-server";
import type { Money } from "@/lib/dashboard/money-periods";
import { approverDayFull } from "@/lib/mobile/approve-day";
import type { BookedLine, DayLine } from "@/lib/mobile/approve-day-plan";

/* HOME'S PRESSES (lib/dashboard/home-dash).

   CHECKED, on Completed: the office has looked a finished job over, as the
   phone's Ready to invoice does it (app/api/mobile/office): the visit's
   answer says so, and the Work Order goes to ServiceM8 as Completed, as
   whoever pressed it. ServiceM8 can't take that back, so it has no Undo.

   WEEK, on the money card: 28 windows from Xero, asked only when Week is
   pressed (lib/dashboard/money-server). */

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export async function markJobChecked(job: string, day: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const id = typeof job === "string" ? job.trim().slice(0, 80) : "";
  if (!id || typeof day !== "string" || !DAY.test(day)) return { ok: false, error: "Which job?" };
  let orgId: string, userId: string;
  try {
    ({ orgId, userId } = await requireOrg("workboard_manage"));
  } catch {
    return { ok: false, error: "Only someone who runs the board can check a job." };
  }
  const staff = await staffProfileIdFor(orgId, userId).catch(() => null);
  if (!(await moveOn(orgId, userId, staff, id, day, "checked"))) return { ok: false, error: "That job isn't finished." };
  const press = await sm8PressFromSession();
  after(async () => {
    const r = await completeChecked(press, orgId, id);
    if (!r.queued) console.warn(`[home] ${id} checked, not completed in ServiceM8: ${r.why}`);
  });
  // the row leaves on the page that pressed it; nothing else is read again
  return { ok: true };
}

export async function loadMoneyWeeks(): Promise<{ ok: true; today: string; weeks: Record<string, Money> } | { ok: false; error: string }> {
  let orgId: string;
  try {
    ({ orgId } = await requireOrg());
  } catch {
    return { ok: false, error: "Sign in again to see the money." };
  }
  if (!(await can("workboard_money")) && !(await can("financials"))) return { ok: false, error: "The money isn't yours to see here." };
  const today = await todayOf(orgId);
  const r = await readMoneyWeeks(orgId, today);
  return r.ok ? { ok: true, today, weeks: r.weeks } : r;
}

/* HOW SOMEONE'S DAY WENT, read when Home's review of their timesheet or
   expense claim opens on it (Isaac, 11 December 2026, "Build" to
   https://claude.ai/artifact/15zHb2otVwSo133xSYmigE): clocked on, the
   office, each job with its times, clocked off, and what was booked with
   what went wrong with it (lib/mobile/approve-day). People's hours, so only
   for whoever holds `approvals`, and never your own, as the phone's. */
export async function approvalDay(
  staffId: string,
  day: string,
): Promise<{ ok: true; lines: DayLine[]; booked: BookedLine[] } | { ok: false; error: string }> {
  const who = typeof staffId === "string" ? staffId.trim().slice(0, 80) : "";
  if (!who || typeof day !== "string" || !DAY.test(day)) return { ok: false, error: "Whose day?" };
  let orgId: string, userId: string;
  try {
    ({ orgId, userId } = await requireOrg("approvals"));
  } catch {
    return { ok: false, error: "You don't approve timesheets here." };
  }
  const me = await staffProfileIdFor(orgId, userId).catch(() => null);
  if (who === me) return { ok: false, error: "Your own day is yours on Today." };
  const read = await approverDayFull(orgId, who, day).catch((err) => {
    console.error(`[home] someone's day for approvals in org ${orgId} wasn't read: ${err instanceof Error ? err.message : String(err)}`);
    return null;
  });
  return read ? { ok: true, ...read } : { ok: false, error: "Couldn't read that day. Try again." };
}
