import { pendingRequests } from "@/lib/timepay/leave-query";
import { loadTimepay } from "@/lib/timepay/page-data";
import { staffIdFor } from "@/lib/workboard/projects-query";
import { approveSheet } from "@/lib/mobile/approve-sheet";
import { approveLeave, declineLeave } from "@/app/actions/leave";
import { approveWeek, sendBackWeek, undoSendBack } from "@/app/actions/timepay";
import { approveClaim, declineClaim } from "@/app/actions/expenses";
import { CATEGORY_LABEL } from "@/lib/expenses/claim";
import { teamClaims } from "@/lib/expenses/query";
import { actAsPhoneUser, ok, requireMobile } from "@/lib/mobile/auth";

/* APPROVALS ON THE PHONE (Isaac, 28 October 2026): leave asked for, and
   timesheets sent for this period or the one before, for whoever holds
   `approvals`; never your own. Reading them is the Team screen's own
   loaders, and deciding is the web's own actions (approveLeave, declineLeave,
   approveWeek, sendBackWeek) run as the phone's verified person
   (actAsPhoneUser), so every rule they keep is kept the same way: no
   approving your own, a decline and a send-back each need their reason,
   approved leave clashing with a sent sheet is refused.

   EXPENSE CLAIMS joined them (Isaac, 28 October 2026, "Looks good" on the
   phone's expense claims): someone else's, sent and waiting, with the
   receipt to look at first; approved (approveClaim) or declined with the
   reason (declineClaim). Paying one stays on the web, beside Xero.

   A TIMESHEET OPENS (Isaac, 28 November 2026, "Yes, build it" to
   https://claude.ai/artifact/8yn1TWAa6Tna6DUZxXpSg9): each one in the list
   says how many of its days have something to check, or that it's ready;
   asked with `staff` and `period`, one sheet comes back whole, its days as
   their own phone shows them with what to check on each (lib/mobile/
   approve-sheet). Sending it back can name the days the question is about,
   and Undo takes a send-back back while the sheet is still as you left it. */

const no = (status: number, error: string) => Response.json({ error }, { status, headers: { "cache-control": "no-store" } });

export async function GET(request: Request) {
  const ctx = await requireMobile(request);
  if (ctx instanceof Response) return ctx;
  if (!ctx.caps.has("approvals")) return no(403, "You don't approve leave, timesheets or claims here.");
  const me = await staffIdFor(ctx.orgId, ctx.userId).catch(() => null);

  const url = new URL(request.url);
  const staffId = url.searchParams.get("staff");
  const periodStart = url.searchParams.get("period");
  if (staffId || periodStart) {
    if (!staffId || !periodStart || !/^\d{4}-\d{2}-\d{2}$/.test(periodStart)) return no(400, "Say whose timesheet, and which period.");
    if (staffId === me) return no(403, "You don't approve your own timesheet.");
    const sheet = await actAsPhoneUser(ctx, async () => {
      const t = await loadTimepay({ pay: false }, periodStart);
      const period = t?.periods[t.periodIndex];
      /* the loader falls back to the current period for one it doesn't offer */
      if (!t || !period || period.start !== periodStart) return null;
      const s = t.staff.find((x) => x.id === staffId);
      return s ? approveSheet(t, s, { start: period.start, range: period.range }, t.sheets[s.id]?.status ?? "draft") : null;
    });
    return sheet ? ok({ sheet }) : no(404, "That timesheet isn't here.");
  }

  const leave = (await pendingRequests(ctx.orgId))
    .filter((r) => r.staffId !== me)
    .map((r) => ({
      id: r.id,
      staffName: r.staffName ?? "Someone",
      kind: r.kind,
      startDate: r.startDate,
      endDate: r.endDate,
      hours: r.hours,
      note: r.note ?? null,
      certExpected: !!r.certExpected,
    }));

  /* timesheets sent and waiting: this period, and the one before (a week sends itself on its last day) */
  const sheets = await actAsPhoneUser(ctx, async () => {
    const now = await loadTimepay({ pay: false });
    if (!now) return [];
    const before = now.periods[now.periodIndex + 1];
    const then = before ? await loadTimepay({ pay: false }, before.start) : null;
    return [now, then].flatMap((t) => {
      if (!t) return [];
      const period = t.periods[t.periodIndex];
      if (!period) return [];
      return t.staff
        .filter((s) => s.id !== me && t.sheets[s.id]?.status === "submitted")
        .map((s) => {
          const d = approveSheet(t, s, { start: period.start, range: period.range }, "submitted");
          return {
            staffId: s.id,
            name: s.name,
            period: d.period,
            ...d.totals,
            ready: d.ready,
            toCheck: d.toCheck,
          };
        });
    });
  });
  const claims = (await teamClaims(ctx.orgId).catch(() => []))
    .filter((c) => c.status === "pending" && c.paidWith === "own" && c.staffProfileId !== me)
    .map((c) => ({
      id: c.id,
      staffName: c.staffName,
      description: c.description,
      supplier: c.supplier,
      expenseDate: c.expenseDate,
      categoryLabel: CATEGORY_LABEL[c.category],
      amount: c.amount,
      gstAmount: c.gstAmount,
      jobLabel: c.job?.label ?? null,
      fromFuel: c.fuelLog ? (c.fuelLog.vehicle ?? "") : null,
      receipts: c.receipts ?? [],
    }));
  return ok({ leave, sheets, claims });
}

export async function POST(request: Request) {
  const ctx = await requireMobile(request);
  if (ctx instanceof Response) return ctx;
  if (!ctx.caps.has("approvals")) return no(403, "You don't approve leave or timesheets here.");
  const body = (await request.json().catch(() => null)) as {
    do?: unknown;
    id?: unknown;
    decision?: unknown;
    reason?: unknown;
    staffId?: unknown;
    period?: unknown;
    question?: unknown;
    days?: unknown;
  } | null;
  const text = (v: unknown) => (typeof v === "string" ? v : "");

  if (body?.do === "leave" && text(body.id)) {
    const r =
      body.decision === "approve"
        ? await actAsPhoneUser(ctx, () => approveLeave(text(body.id)))
        : body.decision === "decline"
          ? await actAsPhoneUser(ctx, () => declineLeave(text(body.id), text(body.reason)))
          : null;
    if (!r) return no(400, "Approve or decline.");
    return r.ok ? ok({ ok: true }) : no(400, r.error);
  }
  if (body?.do === "sheet" && text(body.staffId) && text(body.period)) {
    const r =
      body.decision === "approve"
        ? await actAsPhoneUser(ctx, () => approveWeek(text(body.staffId), text(body.period)))
        : body.decision === "send_back"
          ? await actAsPhoneUser(ctx, () =>
              sendBackWeek(text(body.staffId), text(body.period), text(body.question), Array.isArray(body.days) ? body.days.filter((d): d is string => typeof d === "string") : []),
            )
          : body.decision === "undo"
            ? await actAsPhoneUser(ctx, () => undoSendBack(text(body.staffId), text(body.period)))
            : null;
    if (!r) return no(400, "Approve or send back.");
    return r.ok ? ok({ ok: true }) : no(400, r.error);
  }
  if (body?.do === "claim" && text(body.id)) {
    const r =
      body.decision === "approve"
        ? await actAsPhoneUser(ctx, () => approveClaim(text(body.id)))
        : body.decision === "decline"
          ? await actAsPhoneUser(ctx, () => declineClaim(text(body.id), text(body.reason)))
          : null;
    if (!r) return no(400, "Approve or decline.");
    return r.ok ? ok({ ok: true }) : no(400, r.error);
  }
  return no(400, "Say which leave, timesheet or claim.");
}
