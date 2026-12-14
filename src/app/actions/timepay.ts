"use server";

import { revalidatePath } from "next/cache";
import { auth0 } from "@/lib/auth0";
import { supabaseAdmin } from "@/lib/supabase-server";
import { can } from "@/lib/permissions-server";
import { staffProfileIdFor } from "@/lib/fleet/query";
import { auMinutesNow, todayInAu } from "@/lib/au-dates";
import {
  dateOfDay,
  isIsoDate,
  periodConfig,
  periodDays,
  periodLength,
  periodStartFor,
  type PeriodConfig,
} from "@/lib/timepay/period";
import { getPaySettings } from "@/lib/timepay/query";
import { hasPassed, submitMomentOf } from "@/lib/timepay/auto-submit";
import { materialise, rowFor, writeSubmitted } from "@/lib/timepay/submit";
import { validateBlock } from "@/lib/timepay/availability";
import { sm8LeaveAllowed } from "@/lib/integrations/sm8-kinds";
import {
  cycleNoun,
  parseClock,
  spanHours,
  type DayEntry,
  type Settings,
} from "@/components/timepay/logic";

/* Time & Pay mutations.

   Two tiers, and the boundary between them is whose sheet it is:

     OWN     enter/clear a day, submit the week. No capability — your own
             timesheet is intrinsic. You may only ever touch your own rows,
             and a submitted or approved week is closed to you.
     REVIEW  approve, send back. Needs `approvals`. Never usable on your own
             sheet: approving your own hours is the thing approval exists to
             prevent.

   No action here writes a wage. Changing a rate is a Team action requiring
   `financials`; this module never names the column. */

export type TimepayResult = { ok: true } | { ok: false; error: string };

type Ctx = { orgId: string; staffId: string | null };

async function context(): Promise<Ctx | null> {
  const session = await auth0.getSession();
  const orgId = session?.orgId as string | undefined;
  const userId = session?.user?.sub as string | undefined;
  if (!orgId || !userId) return null;
  return { orgId, staffId: await staffProfileIdFor(orgId, userId) };
}

function refresh() {
  revalidatePath("/dashboard/my-timesheet");
  revalidatePath("/dashboard/team");
}

async function statusOf(orgId: string, staffId: string, periodStart: string): Promise<string> {
  const { data } = await supabaseAdmin
    .from("timesheets")
    .select("status")
    .eq("org_id", orgId)
    .eq("staff_profile_id", staffId)
    .eq("period_start", periodStart)
    .maybeSingle();
  return (data?.status as string) ?? "draft";
}

/** A week you may still edit: never once it's gone for review or been signed
    off. "Sent back" is editable again — that is what sending it back means. */
function editable(status: string): boolean {
  return status === "draft" || status === "sent_back";
}

/* The client NAMES a period; only the server decides where periods begin. A
   forged mid-week "period start" would carry days that belong to someone
   else's real period, while its own timesheets row doesn't exist — so its
   status reads as a fresh draft and every lock above silently passes. Every
   action that receives a period start re-derives the boundary and refuses any
   date the org's pay cycle wouldn't produce. */
async function guardPeriod(
  orgId: string,
  periodStart: string,
): Promise<{ ok: true; cfg: PeriodConfig; settings: Settings } | { ok: false; error: string }> {
  if (!isIsoDate(periodStart)) return { ok: false, error: "That pay period isn't a real date." };
  const { settings } = await getPaySettings(orgId);
  const cfg = periodConfig(settings);
  if (periodStartFor(periodStart, cfg) !== periodStart)
    return { ok: false, error: "That date doesn't start a pay period for this organisation." };
  return { ok: true, cfg, settings };
}

/* ---------------- your own sheet ---------------- */

export async function saveDay(
  periodStart: string,
  dayIndex: number,
  entry: DayEntry,
): Promise<TimepayResult> {
  const ctx = await context();
  if (!ctx?.staffId) return { ok: false, error: "No staff record for this account." };
  const period = await guardPeriod(ctx.orgId, periodStart);
  if (!period.ok) return period;
  // the period is 7, 14 or a calendar month long depending on the pay cycle,
  // so the bound is not "6" — a fortnightly day 9 is perfectly valid
  if (!Number.isInteger(dayIndex) || dayIndex < 0 || dayIndex >= periodLength(periodStart, period.cfg))
    return { ok: false, error: "That day isn't in this pay period." };

  const workDate = dateOfDay(periodStart, dayIndex);
  // the lock is read off the WORK DATE's own period — equal to periodStart
  // after the guards above, but the day being written is what must be open
  const dayPeriod = periodStartFor(workDate, period.cfg);
  const status = await statusOf(ctx.orgId, ctx.staffId, dayPeriod);
  const { settings } = period;
  const today = todayInAu();

  /* WITH THE LOCK OFF, A SENT WEEK STAYS OPEN UNTIL IT ENDS. The pay settings
     promise it — "Staff can keep correcting a submitted sheet until the period
     closes" — and nothing ever kept it: a submitted week refused every save,
     lock or no lock. A correction to a sent week is a row like any other, and
     the approver reads the rows, so it is there when they review. Approval
     still closes it: a sign-off is a record. */
  const openAfterSending =
    !settings.lock && status === "submitted" && periodStartFor(today, period.cfg) === dayPeriod;
  if (!editable(status) && !openAfterSending)
    return {
      ok: false,
      error:
        status === "approved"
          ? "This week has been approved and can't be changed."
          : "This week is with your manager — ask them to send it back to edit it.",
    };

  /* IT LOCKS AT THE MOMENT, NOT AT THE NEXT PAGE LOAD — when the workspace
     locks. The send time sends a draft and closes it (lib/timepay/auto-submit),
     but a screen left open across that minute still offers the editor, so the
     lock lives here as well as on the screen. With the lock off, the moment
     sends the week and leaves it open. A sent-back sheet is exempt: the
     approver reopened it on purpose, after the moment. */
  if (settings.lock && status === "draft" && hasPassed(submitMomentOf(dayPeriod, period.cfg, settings), today, auMinutesNow()))
    return {
      ok: false,
      error: `This ${cycleNoun(settings.cycle)} locked at ${settings.submitDay} ${settings.submitTime} — ask your manager to send it back to change it.`,
    };

  /* The screen offers exactly two statements — "worked" and "didn't work".
     Leave, sick and public holidays arrive on the sheet from the leave module
     and the org calendar, already marked; accepting them here would be a
     second way to record the same day, with no request, no balance drawdown
     and no approver. The UI not offering them is convenience — this refusal
     is the control. (`materialise` writes those kinds through rowFor from the
     presumption, which is the one legitimate author.) */
  if (entry.t === "leave" || entry.t === "sick" || entry.t === "ph")
    return {
      ok: false,
      error:
        entry.t === "ph"
          ? "Public holidays come from the organisation's calendar, not the timesheet."
          : "Leave and sick days are booked in My leave, not typed onto the timesheet.",
    };

  if (entry.t === "empty") {
    await supabaseAdmin
      .from("time_entries")
      .delete()
      .eq("org_id", ctx.orgId)
      .eq("staff_profile_id", ctx.staffId)
      .eq("work_date", workDate);
    /* A SENT WEEK IS STORED ROWS AND NOTHING ELSE — nothing is presumed under
       it — so clearing a day on one would leave a hole where the normal day
       was. It is written back down as it presumes now: "Back to normal" means
       the normal day, not a missing one. */
    if (status === "submitted") await materialise(ctx.orgId, ctx.staffId, dayPeriod, period.cfg);
    refresh();
    return { ok: true };
  }

  if (entry.t === "work") {
    if (!entry.in.trim() || !entry.out.trim())
      return { ok: false, error: "A worked day needs a start and finish time." };
    /* HOURS ARE DERIVED, NEVER TYPED — and the server proves it against the
       clocks rather than trusting the client's arithmetic. The bound is the
       span, not equality with span-minus-org-break, because a day's own break
       lives only as span − hours (seedBreakMinutes recovers it from exactly
       that). What can no longer happen is a 9-to-5 row carrying 24 paid
       hours, or times no clock can read. */
    const span = spanHours(entry.in, entry.out);
    if (span === null)
      return { ok: false, error: "Those times couldn't be read as clock times." };
    if (!(Number.isFinite(entry.h) && entry.h >= 0 && entry.h <= span))
      return { ok: false, error: "Hours don't fit between those times." };
  }

  const { error } = await supabaseAdmin.from("time_entries").upsert(
    rowFor(ctx.orgId, ctx.staffId, workDate, entry),
    { onConflict: "org_id,staff_profile_id,work_date" },
  );
  if (error) return { ok: false, error: "Couldn't save that day." };
  refresh();
  return { ok: true };
}

/* Submitting writes the presumed days down first — see `materialise` in
   lib/timepay/submit, which the loaders and the approver share. */
export async function submitWeek(periodStart: string): Promise<TimepayResult> {
  const ctx = await context();
  if (!ctx?.staffId) return { ok: false, error: "No staff record for this account." };
  const period = await guardPeriod(ctx.orgId, periodStart);
  if (!period.ok) return period;

  const status = await statusOf(ctx.orgId, ctx.staffId, periodStart);
  if (!editable(status)) return { ok: false, error: "This week has already been sent." };

  await materialise(ctx.orgId, ctx.staffId, periodStart, period.cfg);

  const { error } = await writeSubmitted(ctx.orgId, ctx.staffId, periodStart, new Date().toISOString());
  if (error) return { ok: false, error: "Couldn't submit this week." };
  refresh();
  return { ok: true };
}

/* ---------------- review ---------------- */

async function review(
  staffProfileId: string,
  periodStart: string,
  patch: { status: "approved" | "sent_back"; review_note: string | null; review_days: string[] | null },
): Promise<TimepayResult> {
  const ctx = await context();
  if (!ctx) return { ok: false, error: "Not signed in." };
  if (!(await can("approvals"))) return { ok: false, error: "You can't approve timesheets." };
  // the whole point of approval — you don't sign off your own hours
  if (ctx.staffId && ctx.staffId === staffProfileId)
    return { ok: false, error: "You can't review your own timesheet." };
  const period = await guardPeriod(ctx.orgId, periodStart);
  if (!period.ok) return period;
  /* a send-back's days are kept to the sheet's own dates */
  const own = new Set(periodDays(periodStart, period.cfg).map((_, i) => dateOfDay(periodStart, i)));
  const days = [...new Set((patch.review_days ?? []).filter((d) => own.has(d)))].sort();

  const { data: target } = await supabaseAdmin
    .from("staff_profiles")
    .select("id")
    .eq("org_id", ctx.orgId)
    .eq("id", staffProfileId)
    .maybeSingle();
  if (!target) return { ok: false, error: "That person isn't in this organisation." };

  /* APPROVING WRITES THE WEEK DOWN FIRST, when nobody else has. An approved
     sheet is frozen — stored rows only (presumeFor `frozen`) — and a week its
     owner never sent has presumed days with no rows behind them. Approving one
     as it stood turned an ordinary 40-hour week into whatever had been typed
     by hand, which for an ordinary week is nothing. Submitting materialises;
     approving a sheet that skipped submitting has to do the same. */
  if (patch.status === "approved" && editable(await statusOf(ctx.orgId, staffProfileId, periodStart)))
    await materialise(ctx.orgId, staffProfileId, periodStart, period.cfg);

  const { error } = await supabaseAdmin.from("timesheets").upsert(
    {
      org_id: ctx.orgId,
      staff_profile_id: staffProfileId,
      period_start: periodStart,
      ...patch,
      review_days: days.length ? days : null,
      reviewed_by: ctx.staffId,
      reviewed_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    },
    { onConflict: "org_id,staff_profile_id,period_start" },
  );
  if (error) return { ok: false, error: "Couldn't record that decision." };
  refresh();
  return { ok: true };
}

export async function approveWeek(
  staffProfileId: string,
  periodStart: string,
): Promise<TimepayResult> {
  return review(staffProfileId, periodStart, { status: "approved", review_note: null, review_days: null });
}

export async function sendBackWeek(
  staffProfileId: string,
  periodStart: string,
  question: string,
  /** the days the question is about, as the phone's Send back ticks them:
      dates inside the period, kept so the person's sheet marks those days */
  days: readonly string[] = [],
): Promise<TimepayResult> {
  if (!question.trim())
    return { ok: false, error: "Say what needs changing — a sent-back sheet without a reason is a dead end." };
  return review(staffProfileId, periodStart, {
    status: "sent_back",
    review_note: question.trim().slice(0, 500),
    review_days: [...days],
  });
}

/* UNDO, from the phone's toast: a sheet you sent back a moment ago goes back
   to waiting for you, as it was, while its person hasn't touched it. Only
   your own decision, only while it is still sent back. */
export async function undoSendBack(staffProfileId: string, periodStart: string): Promise<TimepayResult> {
  return undoReview(staffProfileId, periodStart, "sent_back");
}

/* UNDO an approval, from Home's toast (Isaac, 11 December 2026, "Build" to
   https://claude.ai/artifact/15zHb2otVwSo133xSYmigE): a sheet that was sent
   and waiting, approved a moment ago, goes back to waiting. Approving one
   that was sent changes nothing but its state, so nothing else needs
   taking back. Only your own approval, only while it is still approved. */
export async function undoApproveWeek(staffProfileId: string, periodStart: string): Promise<TimepayResult> {
  return undoReview(staffProfileId, periodStart, "approved");
}

async function undoReview(staffProfileId: string, periodStart: string, was: "sent_back" | "approved"): Promise<TimepayResult> {
  const ctx = await context();
  if (!ctx) return { ok: false, error: "Not signed in." };
  if (!(await can("approvals"))) return { ok: false, error: "You can't approve timesheets." };
  const { data: row } = await supabaseAdmin
    .from("timesheets")
    .select("status, reviewed_by")
    .eq("org_id", ctx.orgId)
    .eq("staff_profile_id", staffProfileId)
    .eq("period_start", periodStart)
    .maybeSingle();
  if (!row || row.status !== was || (row.reviewed_by ?? null) !== (ctx.staffId ?? null))
    return { ok: false, error: "That sheet has moved on since, so it can't be taken back." };
  const { error } = await supabaseAdmin
    .from("timesheets")
    .update({ status: "submitted", review_note: null, review_days: null, reviewed_by: null, reviewed_at: null, updated_at: new Date().toISOString() })
    .eq("org_id", ctx.orgId)
    .eq("staff_profile_id", staffProfileId)
    .eq("period_start", periodStart)
    .eq("status", was);
  if (error) return { ok: false, error: "Couldn't take that back." };
  refresh();
  return { ok: true };
}

/* ---------------- unavailability (casuals) ---------------- */

/* THE SERVICEM8 BOARD, loaded only where the deployment sends leave
   (SM8_WRITES names `leave`): anywhere else not a module of it is read, and
   nothing about a decision changes. A press is minted here, from the
   signed-in session, so only a person's decision reaches the queue. */
async function sm8Board() {
  if (!sm8LeaveAllowed()) return null;
  const [{ sm8PressFromSession }, queue] = await Promise.all([
    import("@/lib/integrations/sm8-press"),
    import("@/app/actions/sm8-leave-queue"),
  ]);
  const press = await sm8PressFromSession().catch(() => null);
  return press ? { press, ...queue } : null;
}


/* OWN tier, like your own hours and for a stronger reason: this is a person
   telling the business when they can't work. There is no capability to hold
   and nothing to approve — see lib/timepay/availability.ts for why it isn't a
   request. You may only ever write your own rows. */

export async function markUnavailable(
  from: string,
  to: string,
  note?: string,
): Promise<TimepayResult> {
  const ctx = await context();
  if (!ctx?.staffId) return { ok: false, error: "No staff record for this account." };

  const check = validateBlock(from, to, todayInAu());
  if (!check.ok) return { ok: false, error: check.error };

  const { data: made, error } = await supabaseAdmin
    .from("staff_unavailability")
    .insert({
      org_id: ctx.orgId,
      staff_profile_id: ctx.staffId,
      from_date: from,
      to_date: to,
      note: note?.trim().slice(0, 200) || null,
    })
    .select("id")
    .maybeSingle();
  if (error) return { ok: false, error: "Couldn't save that." };
  refresh();
  /* the day off goes onto their day on the ServiceM8 board, as Leave. What
     keeps it off (a link to make) is the owner's to fix, not theirs, so
     nothing is said here */
  const id = (made as { id?: unknown } | null)?.id;
  if (typeof id === "string") {
    const board = await sm8Board();
    if (board) await board.queueLeaveOnBoard(board.press, { source: "dayoff", id, staffProfileId: ctx.staffId, kind: null, from, to });
  }
  return { ok: true };
}

export async function clearUnavailable(id: string): Promise<TimepayResult> {
  const ctx = await context();
  if (!ctx?.staffId) return { ok: false, error: "No staff record for this account." };

  // scoped to YOUR row: an id alone must never be enough to clear someone
  // else's block off the roster
  const { error } = await supabaseAdmin
    .from("staff_unavailability")
    .delete()
    .eq("org_id", ctx.orgId)
    .eq("staff_profile_id", ctx.staffId)
    .eq("id", id);
  if (error) return { ok: false, error: "Couldn't remove that." };
  refresh();
  /* and off the board, if it went there */
  const board = await sm8Board();
  if (board) await board.queueLeaveOffBoard(board.press, { source: "dayoff", id });
  return { ok: true };
}

/* ---------------- pay settings (owner-tier: it defines how pay is computed) ---------------- */

export async function savePaySettings(settings: Settings): Promise<TimepayResult> {
  const ctx = await context();
  if (!ctx) return { ok: false, error: "Not signed in." };
  if (!(await can("financials")))
    return { ok: false, error: "Only someone with financial access can change pay settings." };

  const { error } = await supabaseAdmin.from("pay_settings").upsert({
    org_id: ctx.orgId,
    cycle: settings.cycle,
    week_start: settings.weekStart,
    fortnight_anchor: settings.fortnightAnchor,
    month_start_day: settings.monthStartDay,
    standard: settings.standard,
    ot_after: settings.otAfter,
    ot_unit: settings.otUnit,
    rules: settings.paidTime ? { ...settings.rules, paidTime: settings.paidTime } : settings.rules,
    dbl_after: settings.dblAfter,
    break_minutes: settings.breakMinutes,
    break_paid: settings.breakPaid,
    default_start: settings.defaultStart,
    default_end: settings.defaultEnd,
    work_days: settings.workDays,
    submit_day: settings.submitDay,
    submit_time: settings.submitTime,
    lock: settings.lock,
    export_detail: settings.exportDetail,
    super_pct: settings.superPct ?? null,
    salaried_ot_paid: settings.salariedOtPaid ?? true,
    certificate_after_days: settings.certAfterDays ?? null,
    configured: true,
    updated_at: new Date().toISOString(),
  });
  if (error) return { ok: false, error: "Couldn't save pay settings." };
  refresh();
  // the rules are set in Settings › Pay and holidays, which redraws with them
  revalidatePath("/dashboard/admin/pay");
  return { ok: true };
}

/* ---------------- your own normal hours ---------------- */

/** Change the hours your week is presumed to be.

    OWN tier, deliberately: the org names a default, but the times you start
    and finish are a fact about your job, not a pay decision — an early start
    doesn't change a rate, it changes which hours get presumed onto YOUR
    timesheet. Requiring `financials` for it would mean every tradesperson on
    a different start had to ask the owner.

    Passing null for both clears the override and puts you back on the org's
    hours. Both times must be readable: half an override would presume your
    start against the workspace's finish. */
export async function saveMyHours(
  start: string | null,
  end: string | null,
  /** which days you normally work (Mon 0 … Sun 6). Undefined leaves the
      pattern alone; null clears it back to the workspace's. */
  workDays?: number[] | null,
): Promise<TimepayResult> {
  const ctx = await context();
  if (!ctx?.staffId) return { ok: false, error: "No staff record for this account." };

  const clearing = !start && !end;
  if (!clearing && (parseClock(start ?? "") == null || parseClock(end ?? "") == null))
    return { ok: false, error: "Pick a start and a finish." };
  if (Array.isArray(workDays) && workDays.some((d) => !Number.isInteger(d) || d < 0 || d > 6))
    return { ok: false, error: "That isn't a day of the week." };

  const { error } = await supabaseAdmin
    .from("staff_profiles")
    .update({
      default_start: clearing ? null : start,
      default_end: clearing ? null : end,
      ...(workDays === undefined
        ? {}
        : { work_days: workDays === null ? null : Array.from(new Set(workDays)).sort() }),
      updated_at: new Date().toISOString(),
    })
    .eq("org_id", ctx.orgId)
    .eq("id", ctx.staffId);
  if (error) return { ok: false, error: "Couldn't save your normal hours." };
  refresh();
  return { ok: true };
}
