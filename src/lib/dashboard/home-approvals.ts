import "server-only";

import { supabaseAdmin } from "@/lib/supabase-server";
import { certificatesFor, pendingRequests, balancesFor } from "@/lib/timepay/leave-query";
import { LEAVE_LABEL, balanceView, isBalanceKind, leaveDates, type LeaveRequest } from "@/lib/timepay/leave";
import { loadTimepay } from "@/lib/timepay/page-data";
import { approveSheet } from "@/lib/mobile/approve-sheet";
import { clockWords } from "@/lib/mobile/approve-day-plan";
import { teamClaims } from "@/lib/expenses/query";
import { CATEGORY_LABEL } from "@/lib/expenses/claim";
import { readSm8WriteState } from "@/lib/integrations/sm8-writes";
import { listSm8StaffLinks } from "@/lib/integrations/links";
import { displayNameOf } from "@/lib/staff/name";
import { plusDays } from "@/lib/workboard/dates";
import { dashJobs, type DashJob } from "./dash-jobs";
import { namesFor } from "./approval-names";

/* HOME'S APPROVALS, down its right (Isaac, 10 December 2026, "Yes, build it"
   to https://claude.ai/artifact/TUJMwUrhpqMa3EoqDZ1Pi5): what the phone's
   Approvals reads (app/api/mobile/approvals), on the web's own session, for
   whoever holds `approvals`; never your own.

   EACH ONE IS LOOKED INTO BEFORE IT'S DECIDED (Isaac, 11 December 2026,
   "Build" to https://claude.ai/artifact/15zHb2otVwSo133xSYmigE: "You just
   have to hit approve and you can't even see anything", "you need to be
   able to look into it"). So each comes with what its review shows:
   - a timesheet, its days as their phone shows them with what to check on
     each, and what goes to payroll; how a day went is read when it's opened
     (app/actions/home-dash, lib/mobile/approve-day);
   - leave, their note, the certificate where one's attached, the balance
     before and after, and each day they'd be off with the jobs booked for
     them and who else is off;
   - an expense claim, the receipt, what it was for and how it was paid.
   Reading is the Team screen's own loaders, so every rule they keep is
   kept the same way. */

export type HomeSheetDay = {
  date: string;
  /** the day's word, as their timesheet says it: Normal, Overtime, Leave */
  word: string;
  /** hours on the day, worked or paid away */
  hours: number;
  /** "7:00 am to 3:30 pm" where they worked; null for any other day */
  span: string | null;
  checks: string[];
  /** nothing on it: off, or a day nobody expected them */
  off: boolean;
};
export type HomeSheet = {
  staffId: string;
  name: string;
  period: string;
  range: string;
  worked: number;
  ot: number;
  toCheck: number;
  days: HomeSheetDay[];
  pay: { normal: number; ot15: number; ot2: number; paidAway: number };
};
export type HomeLeaveJob = { jobUuid: string; number: string | null; hue: DashJob["hue"]; place: string; times: string };
export type HomeLeaveDay = { date: string; jobs: HomeLeaveJob[]; off: { name: string; kind: string }[] };
export type HomeLeave = {
  id: string;
  staffId: string;
  name: string;
  kind: string;
  /** "Annual leave", "Personal / carer's" */
  kindWord: string;
  startDate: string;
  endDate: string;
  hours: number | null;
  note: string | null;
  certificate: { fileName: string; url: string | null } | null;
  /** the kind's balance, hours, with this leave in it and without; null where none is kept */
  balance: { now: number; after: number } | null;
  days: HomeLeaveDay[];
  /** jobs booked for them on those days */
  jobs: number;
};
export type HomeClaim = {
  id: string;
  staffId: string;
  name: string;
  amount: number;
  gst: number | null;
  supplier: string | null;
  description: string | null;
  category: string;
  expenseDate: string;
  jobLabel: string | null;
  /** the vehicle, where a fuel log raised it */
  fuel: string | null;
  receipts: { url: string | null; image: boolean }[];
};
export type HomeApprovals = { sheets: HomeSheet[]; leave: HomeLeave[]; claims: HomeClaim[] };

const first = (name: string | null | undefined) => (name ?? "Someone").trim().split(/\s+/)[0] || "Someone";

const low = (s: string) => s.toLowerCase();

/** "07:00" → "7:00 am" */
export function clock12(hhmm: string): string {
  const m = /^(\d{1,2}):(\d{2})/.exec(hhmm.trim());
  return m ? clockWords(`2000-01-01 ${m[1].padStart(2, "0")}:${m[2]}:00`) : hhmm;
}

/* ── leave: the days they'd be off ── */

/** Their ServiceM8 staff uuid, for the bookings on their days off. */
async function sm8StaffOf(orgId: string): Promise<Map<string, string>> {
  const state = await readSm8WriteState(orgId).catch(() => null);
  const tenant = state?.tenantId ?? null;
  const links = tenant ? await listSm8StaffLinks(orgId, tenant).catch(() => []) : [];
  return new Map(links.flatMap((l) => (l.staffProfileId && l.remoteId ? [[l.staffProfileId, l.remoteId] as [string, string]] : [])));
}

async function leaveDetail(orgId: string, leave: LeaveRequest[]): Promise<HomeLeave[]> {
  if (leave.length === 0) return [];
  const from = leave.reduce((m, r) => (r.startDate < m ? r.startDate : m), leave[0].startDate);
  const to = leave.reduce((m, r) => (r.endDate > m ? r.endDate : m), leave[0].endDate);
  const staffOf = await sm8StaffOf(orgId);
  const uuids = [...new Set(leave.flatMap((r) => (staffOf.get(r.staffId) ? [staffOf.get(r.staffId)!] : [])))];

  const [certs, booked, others, balances] = await Promise.all([
    certificatesFor(orgId, leave.filter((r) => r.kind === "personal").map((r) => r.id)).catch(() => new Map()),
    uuids.length
      ? supabaseAdmin
          .from("sm8_job_activities")
          .select("job_uuid, staff_uuid, start_date, end_date")
          .eq("org_id", orgId)
          .eq("active", 1)
          .eq("activity_was_scheduled", 1)
          .in("staff_uuid", [...new Set(uuids.flatMap((u) => [u, low(u), u.toUpperCase()]))])
          .gte("start_date", `${from} 00:00:00`)
          .lt("start_date", `${plusDays(to, 1)} 00:00:00`)
          .then((r) => (r.data ?? []) as { job_uuid: string | null; staff_uuid: string; start_date: string; end_date: string | null }[])
      : Promise.resolve([]),
    supabaseAdmin
      .from("leave_requests")
      .select("id, staff_profile_id, kind, start_date, end_date, status")
      .eq("org_id", orgId)
      .in("status", ["approved", "pending"])
      .lte("start_date", to)
      .gte("end_date", from)
      .then((r) => (r.data ?? []) as { id: string; staff_profile_id: string; kind: string; start_date: string; end_date: string; status: string }[]),
    Promise.all(leave.map((r) => balancesFor(orgId, r.staffId).catch(() => null))),
  ]);

  const otherIds = [...new Set(others.map((o) => o.staff_profile_id))];
  const { data: people } = otherIds.length
    ? await supabaseAdmin.from("staff_profiles").select("id, first_name, last_name, full_name, preferred_name").eq("org_id", orgId).in("id", otherIds)
    : { data: [] };
  const nameOf = new Map(
    ((people ?? []) as { id: string; first_name: string | null; last_name: string | null; full_name: string | null; preferred_name: string | null }[]).map((p) => [p.id, first(displayNameOf(p, "Someone"))]),
  );
  const jobs = await dashJobs(orgId, booked.flatMap((b) => (b.job_uuid ? [b.job_uuid] : [])));

  return leave.map((r, i) => {
    const mine = staffOf.get(r.staffId);
    const theirs = mine ? booked.filter((b) => low(b.staff_uuid) === low(mine) && b.job_uuid) : [];
    const days: HomeLeaveDay[] = leaveDates(r).flatMap((date) => {
      const on = theirs.filter((b) => b.start_date.slice(0, 10) === date);
      const dow = new Date(`${date}T00:00:00Z`).getUTCDay();
      /* a weekend shows only where something's on it */
      if ((dow === 0 || dow === 6) && on.length === 0) return [];
      return [
        {
          date,
          jobs: on
            .sort((a, b) => (a.start_date < b.start_date ? -1 : 1))
            .map((b) => {
              const j = jobs.get(low(b.job_uuid!));
              const until = b.end_date && b.end_date.slice(0, 10) === date ? ` to ${clockWords(b.end_date)}` : "";
              return { jobUuid: b.job_uuid!, number: j?.number ?? null, hue: j?.hue ?? "grey", place: j?.client || j?.suburb || "A job", times: `${clockWords(b.start_date)}${until}` };
            }),
          off: others
            .filter((o) => o.staff_profile_id !== r.staffId && o.start_date.slice(0, 10) <= date && o.end_date.slice(0, 10) >= date)
            .map((o) => ({ name: nameOf.get(o.staff_profile_id) ?? "Someone", kind: `${LEAVE_LABEL[o.kind as keyof typeof LEAVE_LABEL] ?? "Leave"}${o.status === "pending" ? ", asked for" : ""}` })),
        },
      ];
    });
    /* the balance counts leave asked for too, so this one is already out of it */
    const b = balances[i];
    const kept = b && isBalanceKind(r.kind) ? b.balances.find((x) => x.kind === r.kind) : null;
    const view = kept && b ? balanceView(kept, b.requests) : null;
    const counted = !!kept && r.startDate >= kept.asAt;
    const now = view ? Math.round((view.available + (counted ? r.hours : 0)) * 100) / 100 : null;
    const cert = certs.get(r.id);
    return {
      id: r.id,
      staffId: r.staffId,
      name: first(r.staffName),
      kind: r.kind,
      kindWord: LEAVE_LABEL[r.kind] ?? "Leave",
      startDate: r.startDate,
      endDate: r.endDate,
      hours: r.hours ?? null,
      note: r.note ?? null,
      certificate: cert ? { fileName: cert.fileName, url: cert.url } : null,
      balance: now == null ? null : { now, after: Math.round((now - r.hours) * 100) / 100 },
      days,
      jobs: days.reduce((a, d) => a + d.jobs.length, 0),
    };
  });
}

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

  const leave = await leaveDetail(
    orgId,
    leaveRaw.filter((r) => r.staffId !== me),
  ).catch(() => []);
  const claims = claimsRaw.filter((c) => c.status === "pending" && c.paidWith === "own" && c.staffProfileId !== me);
  const named = namesFor([
    ...sheetsRead.map((s) => ({ staffId: s.staffId, name: s.name })),
    ...leaveRaw.map((r) => ({ staffId: r.staffId, name: r.staffName })),
    ...claims.map((c) => ({ staffId: c.staffProfileId, name: c.staffName })),
  ]);
  const nameOf = (staffId: string, name: string | null | undefined) => named.get(staffId) ?? first(name);

  return {
    sheets: sheetsRead
      .map((s) => ({
        staffId: s.staffId,
        name: nameOf(s.staffId, s.name),
        period: s.period.start,
        range: s.period.range,
        worked: s.totals.worked,
        ot: s.totals.ot + s.totals.ot2,
        toCheck: s.toCheck,
        days: s.days.map((d) => {
          const e = d.entry;
          const hours = e.t === "work" || e.t === "leave" || e.t === "sick" || e.t === "ph" ? e.h : 0;
          return {
            date: d.date,
            word: d.word,
            hours,
            span: e.t === "work" && e.in && e.out ? `${clock12(e.in)} to ${clock12(e.out)}` : null,
            checks: d.checks,
            off: (e.t === "off" || e.t === "empty") && d.checks.length === 0,
          };
        }),
        pay: { normal: s.totals.normal, ot15: s.totals.ot, ot2: s.totals.ot2, paidAway: s.totals.paidAbsence },
      }))
      /* the ones with most to check first, then by name */
      .sort((a, b) => b.toCheck - a.toCheck || a.name.localeCompare(b.name) || (a.period < b.period ? -1 : 1)),
    leave: leave.map((l) => ({ ...l, name: named.get(l.staffId) ?? l.name })),
    claims: claims.map((c) => ({
      id: c.id,
      staffId: c.staffProfileId,
      name: nameOf(c.staffProfileId, c.staffName),
      amount: c.amount,
      gst: c.gstAmount,
      supplier: c.supplier ?? null,
      description: c.description ?? null,
      category: CATEGORY_LABEL[c.category] ?? "Other",
      expenseDate: c.expenseDate,
      jobLabel: c.job?.label ?? null,
      fuel: c.fuelLog ? (c.fuelLog.vehicle ?? "a vehicle") : null,
      receipts: c.receipts ?? [],
    })),
  };
}
