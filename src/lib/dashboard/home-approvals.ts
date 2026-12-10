import "server-only";

import { pendingRequests } from "@/lib/timepay/leave-query";
import { loadTimepay } from "@/lib/timepay/page-data";
import { approveSheet } from "@/lib/mobile/approve-sheet";
import { teamClaims } from "@/lib/expenses/query";

/* HOME'S APPROVALS, down its right (Isaac, 10 December 2026, "Yes, build it"
   to https://claude.ai/artifact/TUJMwUrhpqMa3EoqDZ1Pi5): what the phone's
   Approvals reads (app/api/mobile/approvals), on the web's own session, for
   whoever holds `approvals`; never your own.

   - Hours to check: each day of a timesheet sent and waiting that has
     something to check on it (lib/mobile/approve-sheet, from the day checks
     the phone shows the approver), this period and the one before.
   - Timesheets: those sheets, to approve.
   - Leave asked for, and expense claims sent and waiting, to approve.
   Reading is the Team screen's own loaders, so every rule they keep is
   kept the same way. */

export type HomeCheckDay = { staffId: string; name: string; period: string; date: string; word: string; checks: string[] };
export type HomeSheet = { staffId: string; name: string; period: string; range: string; worked: number; ot: number; toCheck: number };
export type HomeLeave = { id: string; name: string; kind: string; startDate: string; endDate: string; hours: number | null };
export type HomeClaim = { id: string; name: string; amount: number; supplier: string | null; description: string | null; expenseDate: string; jobLabel: string | null };
export type HomeApprovals = { days: HomeCheckDay[]; sheets: HomeSheet[]; leave: HomeLeave[]; claims: HomeClaim[] };

export async function readHomeApprovals(orgId: string, me: string | null): Promise<HomeApprovals> {
  const [leaveRaw, sheetsRead, claimsRaw] = await Promise.all([
    pendingRequests(orgId).catch(() => []),
    (async () => {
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
          .map((s) => approveSheet(t, s, { start: period.start, range: period.range }, "submitted"));
      });
    })().catch(() => []),
    teamClaims(orgId).catch(() => []),
  ]);

  const first = (name: string | null | undefined) => (name ?? "Someone").trim().split(/\s+/)[0] || "Someone";
  const days: HomeCheckDay[] = sheetsRead.flatMap((s) =>
    s.days
      .filter((d) => d.checks.length > 0)
      .map((d) => ({ staffId: s.staffId, name: first(s.name), period: s.period.start, date: d.date, word: d.word, checks: d.checks }))
  );
  return {
    days: days.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.name.localeCompare(b.name))),
    sheets: sheetsRead.map((s) => ({
      staffId: s.staffId,
      name: first(s.name),
      period: s.period.start,
      range: s.period.range,
      worked: s.totals.worked,
      ot: s.totals.ot + s.totals.ot2,
      toCheck: s.toCheck,
    })),
    leave: leaveRaw
      .filter((r) => r.staffId !== me)
      .map((r) => ({ id: r.id, name: first(r.staffName), kind: r.kind, startDate: r.startDate, endDate: r.endDate, hours: r.hours ?? null })),
    claims: claimsRaw
      .filter((c) => c.status === "pending" && c.paidWith === "own" && c.staffProfileId !== me)
      .map((c) => ({
        id: c.id,
        name: first(c.staffName),
        amount: c.amount,
        supplier: c.supplier ?? null,
        description: c.description ?? null,
        expenseDate: c.expenseDate,
        jobLabel: c.job?.label ?? null,
      })),
  };
}
