"use server";

import { revalidatePath } from "next/cache";
import { supabaseAdmin } from "@/lib/supabase-server";
import { requireOrg } from "@/lib/permissions-server";
import { displayNameOf } from "@/lib/staff/name";
import { emailsByUser } from "@/lib/staff/query";
import { EMPLOYMENT_TYPES, isPayBasis, payBasisOf } from "@/lib/staff/employment";
import { getConnectionView } from "@/lib/integrations/store";
import {
  getOrdinaryPayLine,
  listEarningsRates,
  listPayCalendars,
  listPayrollEmployees,
} from "@/lib/integrations/xero-read";
import { countDrifting, countUnreadable } from "@/lib/integrations/drift";
import { clearDrift, compareWages, recordDrift } from "@/lib/integrations/drift-sweep";
import {
  isPlausibleHourly,
  resolveXeroPay,
  type WageDrift,
} from "@/lib/integrations/wage";
import {
  countLinksElsewhere,
  linkPayrollEmployee,
  listPayrollLinks,
  unlinkPayrollEmployee,
} from "@/lib/integrations/links";
import {
  buildLinkingRows,
  calendarAdvisory,
  unaccountedEmployees,
  type CalendarAdvisory,
  type LinkingRow,
  type LinkingStaff,
} from "@/lib/integrations/linking";
import { getPaySettings } from "@/lib/timepay/query";
import type { XeroEmployee } from "@/lib/integrations/xero-shape";

/* Linking HeyTiff staff to Xero payroll employees.

   `financials` on EVERY function, including the read. Two reasons, and the
   second is the real one: linking decides whose pay attaches to which payroll
   record, which is the same class of decision as setting a wage; and the drift
   this screen reports is drift in pay-adjacent fields. A Server Function is
   reachable by direct POST, so the gate is re-checked here rather than trusted
   from the settings modal that renders it.

   NOTHING HERE WRITES TO XERO. The only local write is a link row, plus the
   one deliberate adoption of an employment type — and that goes into the same
   column, under the same capability, that the staff card's payroll section
   already uses. Xero remains a thing we read.

   No org id is ever taken from the client: it comes from the session, so a
   call can only ever reach the caller's own workspace. */

export type LinkingData = {
  connected: boolean;
  tenantName: string | null;
  /** Rows for every active staff member, with link state and drift. */
  rows: LinkingRow[];
  /** People in Xero who aren't accounted for here. */
  unaccounted: XeroEmployee[];
  calendar: CalendarAdvisory | null;
  /** Links recorded against a DIFFERENT Xero organisation — so a tenant switch
      reads as "parked", not "lost". */
  elsewhere: number;
  /** Links whose person has been ARCHIVED here. The roster above is
      Active-only, so without this list these links were invisible and could
      never be unmatched — while still holding their Xero employee claimed. */
  archived: ArchivedLink[];
  /** Set when Xero couldn't be read; the section shows this instead of an
      empty roster, which would look like nobody is on payroll. */
  error: string | null;
};

export type ArchivedLink = {
  staffProfileId: string;
  name: string;
  remoteLabel: string | null;
};

const EMPTY: LinkingData = {
  connected: false,
  tenantName: null,
  rows: [],
  unaccounted: [],
  calendar: null,
  elsewhere: 0,
  archived: [],
  error: null,
};

/** Active staff, with only what matching needs.

    Deliberately its own narrow select rather than a shared roster helper: the
    roster reads used elsewhere carry `hourly_wage`, and this payload crosses to
    a client component. Nothing that isn't needed to identify a person is here.
    (The money rule, lib/timepay/query.ts, applied by omission as usual.) */
async function linkingStaff(orgId: string): Promise<LinkingStaff[]> {
  const { data } = await supabaseAdmin
    .from("staff_profiles")
    .select("id, user_id, first_name, last_name, full_name, preferred_name, contact_email, employment_type, pay_basis")
    .eq("org_id", orgId)
    .eq("status", "Active");

  const rows = (data ?? []) as Record<string, unknown>[];
  const userIds = rows.map((r) => r.user_id).filter((v): v is string => typeof v === "string");
  // Emails live on `profiles`, keyed by Auth0 sub — null until an invite is
  // accepted, which is the ordinary case for a card made ahead of onboarding.
  // Those cards fall back to contact_email below: the address they were
  // imported or pre-seeded with, so email can still say who they are.
  const emails = await emailsByUser(userIds);

  return rows.map((r) => {
    const first = (r.first_name as string | null) ?? null;
    const last = (r.last_name as string | null) ?? null;
    const full = (r.full_name as string | null) ?? null;
    return {
      staffProfileId: String(r.id),
      firstName: first,
      lastName: last,
      fullName: full,
      email:
        (typeof r.user_id === "string" ? (emails.get(r.user_id) ?? null) : null) ??
        ((r.contact_email as string | null) || null),
      name: displayNameOf({
        first_name: first,
        last_name: last,
        full_name: full,
        preferred_name: (r.preferred_name as string | null) ?? null,
      }),
      employmentType: (r.employment_type as string | null) ?? null,
      payBasis: payBasisOf(r.pay_basis as string | null),
    };
  });
}

export async function getLinkingData(): Promise<LinkingData> {
  const { orgId } = await requireOrg("financials");

  const connection = await getConnectionView(orgId, "xero");
  if (!connection || !connection.tenantId) return EMPTY;

  const tenantId = connection.tenantId;
  const base = { ...EMPTY, connected: true, tenantName: connection.tenantName };

  const [staff, employeesRead, links, elsewhere] = await Promise.all([
    linkingStaff(orgId),
    listPayrollEmployees(orgId),
    listPayrollLinks(orgId, tenantId),
    countLinksElsewhere(orgId, tenantId),
  ]);

  if (!employeesRead.ok) return { ...base, elsewhere, error: employeesRead.error };

  const employees = employeesRead.data;

  /* Links whose person isn't on the Active roster. They deliberately survive
     archival (like they survive disconnect) so a restore brings the match
     back — but they must stay VISIBLE and unmatchable, or they'd silently
     hold a Xero employee claimed forever. The comparison layer already
     excludes them from sweeps and counts. ALL links still go to the row
     builder: an archived person's employee stays claimed, so it can't be
     suggested to somebody else while the match exists. */
  const rosterIds = new Set(staff.map((s) => s.staffProfileId));
  const orphaned = links.filter((l) => !rosterIds.has(l.staffProfileId));
  const archived = orphaned.length ? await archivedNames(orgId, orphaned) : [];
  const heldByArchived = new Set(orphaned.map((o) => o.remoteId));

  const rows = buildLinkingRows(staff, employees, links);

  /* Calendars are only worth a call once something is actually linked — the
     advisory compares LINKED people's calendars, so with no links there is
     nothing to say and no reason to spend a request. */
  let calendar: CalendarAdvisory | null = null;
  if (rows.some((r) => r.state.kind === "linked")) {
    const [calendars, pay] = await Promise.all([listPayCalendars(orgId), getPaySettings(orgId)]);
    if (calendars.ok) {
      calendar = calendarAdvisory(rows, employees, calendars.data, pay.settings.cycle);
    }
  }

  return {
    ...base,
    rows,
    // an employee held by an archived person's link is accounted for — offering
    // them in the picker would only earn a "already linked" refusal from the
    // unique index
    unaccounted: unaccountedEmployees(rows, employees).filter(
      (e) => !heldByArchived.has(e.employeeId)
    ),
    calendar,
    elsewhere,
    archived,
  };
}

/** Names for archived-but-linked people — any status, exactly these ids. */
async function archivedNames(
  orgId: string,
  orphaned: { staffProfileId: string; remoteLabel: string | null }[]
): Promise<ArchivedLink[]> {
  const { data } = await supabaseAdmin
    .from("staff_profiles")
    .select("id, first_name, last_name, full_name, preferred_name")
    .eq("org_id", orgId)
    .in("id", orphaned.map((o) => o.staffProfileId));
  const nameById = new Map(
    ((data ?? []) as Record<string, unknown>[]).map((r) => [
      String(r.id),
      displayNameOf({
        first_name: (r.first_name as string | null) ?? null,
        last_name: (r.last_name as string | null) ?? null,
        full_name: (r.full_name as string | null) ?? null,
        preferred_name: (r.preferred_name as string | null) ?? null,
      }),
    ])
  );
  return orphaned.map((o) => ({
    staffProfileId: o.staffProfileId,
    name: nameById.get(o.staffProfileId) ?? "An archived staff member",
    remoteLabel: o.remoteLabel,
  }));
}

export type LinkActionResult = { ok: true } | { ok: false; error: string };

function refresh() {
  revalidatePath("/dashboard/team");
  revalidatePath("/dashboard/admin/integrations/xero");
}

/** Confirm one person ↔ one Xero employee.

    `matchedBy` records provenance, not confidence: 'auto' means a human
    accepted a suggestion, 'manual' means they picked from the list. Both are
    human decisions — nothing in this codebase links anybody on its own. */
export async function linkEmployee(
  staffProfileId: string,
  remoteId: string,
  matchedBy: "auto" | "manual"
): Promise<LinkActionResult> {
  const { orgId, userId } = await requireOrg("financials");

  const connection = await getConnectionView(orgId, "xero");
  if (!connection?.tenantId) return { ok: false, error: "Xero isn't connected." };

  /* Both ids arrive from a browser, so both are checked against what actually
     exists rather than trusted. The employee list is re-read for that: an id
     that isn't in the connected tenant's payroll right now names nothing we
     could ever sync, and a staff id outside this org must not resolve at all.
     (Same posture as setXeroTenant — an id from a client names a CHOICE, not a
     target.) */
  const [employees, staffCheck] = await Promise.all([
    listPayrollEmployees(orgId),
    supabaseAdmin
      .from("staff_profiles")
      .select("id, status")
      .eq("org_id", orgId)
      .eq("id", staffProfileId)
      .maybeSingle(),
  ]);

  if (!staffCheck.data) return { ok: false, error: "That person isn't in this workspace." };
  /* The linking screen lists Active staff only, so an Inactive id here is a
     crafted call — and a link on an archived person is exactly the
     invisible, sweep-costing state the archived list below exists to drain. */
  if (staffCheck.data.status !== "Active")
    return { ok: false, error: "They're archived here — restore them in Team before matching." };
  if (!employees.ok) return { ok: false, error: employees.error };

  const employee = employees.data.find((e) => e.employeeId === remoteId);
  if (!employee) return { ok: false, error: "That employee isn't in the connected Xero organisation." };

  const result = await linkPayrollEmployee({
    orgId,
    tenantId: connection.tenantId,
    staffProfileId,
    remoteId,
    remoteLabel: employee.name,
    matchedBy,
    userId,
  });
  if (!result.ok) return result;

  refresh();
  return { ok: true };
}

export async function unlinkEmployee(staffProfileId: string): Promise<LinkActionResult> {
  const { orgId } = await requireOrg("financials");

  const connection = await getConnectionView(orgId, "xero");
  if (!connection?.tenantId) return { ok: false, error: "Xero isn't connected." };

  const result = await unlinkPayrollEmployee(orgId, connection.tenantId, staffProfileId);
  if (!result.ok) return result;

  /* The stored drift count may have included this person. The rates aren't
     kept (count only, deliberately), so it can't be decremented — it is
     forgotten, and the next check or Monday sweep recomputes from scratch. */
  await clearDrift(orgId);

  refresh();
  return { ok: true };
}

/* ── pay rates ────────────────────────────────────────────────────────────

   ON DEMAND, AND ITS OWN ACTION, for two separate reasons.

   COST: reading a pay rate is one Xero call PER PERSON, where every other read
   here is one per organisation. Xero allows 60 a minute per tenant and 1,000 a
   day on the starter tier. Doing this on every open of the settings modal
   would spend somebody's quota on a screen they came to for break rules, so it
   runs only when asked, for LINKED staff only, and the screen says how many
   calls it will make first.

   MONEY: keeping it out of getLinkingData means the default payload for this
   screen contains no wages at all. The capability gate is the guarantee; not
   sending the data unless it was asked for is the belt. */

export type WagePayRow = {
  staffProfileId: string;
  drift: WageDrift;
};

export type PayRatesResult =
  | { ok: true; rows: WagePayRow[]; unreadable: number }
  | { ok: false; error: string };

export async function checkPayRates(): Promise<PayRatesResult> {
  const { orgId } = await requireOrg("financials");

  const connection = await getConnectionView(orgId, "xero");
  if (!connection?.tenantId) return { ok: false, error: "Xero isn't connected." };

  /* The ONE comparison implementation — the same `compareWages` the weekly
     sweep runs. This action used to re-implement it line for line, which is
     exactly the two-paths-eventually-disagree failure the module header warns
     about. The wage read inside it is reached only behind the `financials`
     gate above (or the cron's shared secret). */
  const compared = await compareWages(orgId, connection.tenantId);
  if (!compared) return { ok: false, error: "Couldn't read pay rates." };

  const rows: WagePayRow[] = [...compared.byStaff].map(([staffProfileId, drift]) => ({
    staffProfileId,
    drift,
  }));
  const unreadable = countUnreadable(compared.drifts);

  /* Leave the stored flag accurate — but only when every read answered. A
     count computed over failed rows would be missing them, and a deflated
     count reads as "all good". On a partial read the honest flag is none. */
  if (unreadable === 0) await recordDrift(orgId, countDrifting(compared.drifts));
  else await clearDrift(orgId);
  // the Time & Pay banner behind this modal shows the flag — keep it current
  revalidatePath("/dashboard/team");

  return { ok: true, rows, unreadable };
}

/** Take Xero's hourly rate as this workspace's wage.

    Writes `staff_profiles.hourly_wage` — the same column, under the same
    `financials` capability, that the staff card's payroll section already
    writes. The rate is re-derived from Xero here rather than trusted from the
    client: the browser is telling us WHICH person to update, not what they
    earn. */
export async function adoptWage(staffProfileId: string): Promise<LinkActionResult> {
  const { orgId } = await requireOrg("financials");

  const connection = await getConnectionView(orgId, "xero");
  if (!connection?.tenantId) return { ok: false, error: "Xero isn't connected." };

  const links = await listPayrollLinks(orgId, connection.tenantId);
  const link = links.find((l) => l.staffProfileId === staffProfileId);
  if (!link) return { ok: false, error: "They aren't matched to a Xero employee." };

  const [line, rates] = await Promise.all([
    getOrdinaryPayLine(orgId, link.remoteId),
    listEarningsRates(orgId),
  ]);
  if (!line.ok) return { ok: false, error: line.error };

  const pay = resolveXeroPay(line.data, rates.ok ? rates.data : []);
  if (pay.kind !== "hourly") {
    /* A salary WITH stated weekly hours arrives as kind "hourly" (annual ÷ 52
       ÷ hours — the same arithmetic Xero pays from) and adopts normally. What
       lands here is a salary with no stated hours (no denominator), a
       multiplier, or nothing readable — cases with no honest number to write. */
    return { ok: false, error: "Xero doesn't have an hourly rate for them." };
  }
  if (!isPlausibleHourly(pay.rate)) {
    return { ok: false, error: "That rate doesn't look right — set it on their staff card instead." };
  }

  const { error } = await supabaseAdmin
    .from("staff_profiles")
    .update({ hourly_wage: pay.rate })
    .eq("org_id", orgId)
    .eq("id", staffProfileId);

  if (error) return { ok: false, error: "Couldn't save that." };

  /* Adopting removes a drift, so the stored count is now one too high. Left
     alone it would keep nagging about a difference the person just resolved —
     the fastest way to teach someone to ignore a flag. Same partial-read rule
     as everywhere: a recompute with failures records nothing (clears instead),
     because a count missing the failed rows would deflate. */
  const after = await compareWages(orgId, connection.tenantId);
  if (after && countUnreadable(after.drifts) === 0)
    await recordDrift(orgId, countDrifting(after.drifts));
  else await clearDrift(orgId);

  refresh();
  // Every charge-out rate is derived from this column.
  revalidatePath("/dashboard/team");
  revalidatePath("/dashboard/admin/rate-calculator");
  return { ok: true };
}

/** Take Xero's word for someone's employment type — the ONE place this screen
    writes a HeyTiff field.

    It writes `staff_profiles.employment_type`, the same column the staff card's
    payroll section writes under the same `financials` capability, so this is a
    shortcut to an existing decision rather than a second way in. The value is
    validated against the roster's own vocabulary, never passed through from
    Xero: their labels are theirs, and `classifyEmployment` must keep seeing
    strings it recognises. */
/** Take Xero's word for the pay BASIS — the second (and last) adopt on this
    screen, and the same doctrine as employment type: HeyTiff owns the column,
    Xero's pay template is evidence, and a person presses the button.

    It matters more than it looks: pay_basis decides what someone's own
    timesheet asks them for every week, so it is never written from a sweep. */
export async function adoptPayBasis(
  staffProfileId: string,
  value: string
): Promise<LinkActionResult> {
  const { orgId } = await requireOrg("financials");

  if (!isPayBasis(value)) return { ok: false, error: "That isn't a pay basis." };

  const { error } = await supabaseAdmin
    .from("staff_profiles")
    .update({ pay_basis: value })
    .eq("org_id", orgId)
    .eq("id", staffProfileId);

  if (error) return { ok: false, error: "Couldn't save that." };

  refresh();
  // their own timesheet changes shape on this column
  revalidatePath("/dashboard/team");
  revalidatePath("/dashboard/my-timesheet");
  return { ok: true };
}

export async function adoptEmploymentType(
  staffProfileId: string,
  value: string
): Promise<LinkActionResult> {
  const { orgId } = await requireOrg("financials");

  if (!(EMPLOYMENT_TYPES as readonly string[]).includes(value)) {
    return { ok: false, error: "That isn't an employment type." };
  }

  const { error } = await supabaseAdmin
    .from("staff_profiles")
    .update({ employment_type: value })
    .eq("org_id", orgId)
    .eq("id", staffProfileId);

  if (error) return { ok: false, error: "Couldn't save that." };

  refresh();
  // The staff card and every timesheet presumption read this column.
  revalidatePath("/dashboard/team");
  revalidatePath("/dashboard/my-timesheet");
  return { ok: true };
}

/* ── wages from Xero, in the rate calculator ─────────────────────────────

   The calculator's Team step offers one press: link everyone Xero's payroll
   has by the same email, and give each of them with no wage here Xero's
   hourly rate (Isaac, 30 November 2026, "Yes, build it" to
   https://claude.ai/artifact/RXJeZCNBuFe5obpF3q8yrX). Before it, the same
   took Link on Integrations and Use Xero's on Pay and holidays, a person at a
   time. A wage already set here is never overwritten: that stays adoptWage,
   one person, one press.

   Only an EMAIL suggestion counts: a name match is a guess, and the linking
   screen leaves those to a person. Reading the rates is one Xero call per
   person, so it happens when the Team step opens, for the matched people
   only, never in a sweep. */

export type XeroWageRow = {
  staffProfileId: string;
  /** Already linked, or matched by email and waiting for the press. */
  linked: boolean;
  /** Xero's hourly rate, or null when Xero has none to offer (a salary with no
      hours, nothing on the template, or a read that failed). */
  xero: number | null;
};

export type XeroWagesView = { ok: true; rows: XeroWageRow[] } | { ok: false; error: string };

type Candidate = { staffProfileId: string; employee: XeroEmployee; linked: boolean };

async function wageCandidates(orgId: string, tenantId: string): Promise<{ ok: true; list: Candidate[] } | { ok: false; error: string }> {
  const [staff, employeesRead, links] = await Promise.all([
    linkingStaff(orgId),
    listPayrollEmployees(orgId),
    listPayrollLinks(orgId, tenantId),
  ]);
  if (!employeesRead.ok) return { ok: false, error: employeesRead.error };
  const list: Candidate[] = [];
  for (const row of buildLinkingRows(staff, employeesRead.data, links)) {
    if (row.state.kind === "linked") list.push({ staffProfileId: row.staffProfileId, employee: row.state.employee, linked: true });
    else if (row.state.kind === "suggested" && row.state.reason === "email")
      list.push({ staffProfileId: row.staffProfileId, employee: row.state.employee, linked: false });
  }
  return { ok: true, list };
}

/** Each candidate's hourly rate in Xero, in the order given. */
async function xeroRates(orgId: string, list: Candidate[]): Promise<(number | null)[]> {
  const rates = await listEarningsRates(orgId);
  const earnings = rates.ok ? rates.data : [];
  const out: (number | null)[] = [];
  // one at a time: Xero allows 60 calls a minute per organisation
  for (const c of list) {
    const line = await getOrdinaryPayLine(orgId, c.employee.employeeId);
    const pay = line.ok ? resolveXeroPay(line.data, earnings) : null;
    out.push(pay && pay.kind === "hourly" && isPlausibleHourly(pay.rate) ? pay.rate : null);
  }
  return out;
}

export async function readXeroWages(): Promise<XeroWagesView> {
  const { orgId } = await requireOrg("financials");
  const connection = await getConnectionView(orgId, "xero");
  if (!connection?.tenantId || connection.status !== "connected") return { ok: true, rows: [] };
  const found = await wageCandidates(orgId, connection.tenantId);
  if (!found.ok) return found;
  const rates = await xeroRates(orgId, found.list);
  return {
    ok: true,
    rows: found.list.map((c, i) => ({ staffProfileId: c.staffProfileId, linked: c.linked, xero: rates[i] ?? null })),
  };
}

export type XeroWagesTaken =
  | { ok: true; linked: string[]; wages: { staffProfileId: string; rate: number }[] }
  | { ok: false; error: string };

/** The one press. Everything is re-derived here: the browser says nothing
    about who matches whom or what anyone earns. */
export async function takeXeroWages(): Promise<XeroWagesTaken> {
  const { orgId, userId } = await requireOrg("financials");
  const connection = await getConnectionView(orgId, "xero");
  if (!connection?.tenantId) return { ok: false, error: "Xero isn't connected." };
  const tenantId = connection.tenantId;

  const found = await wageCandidates(orgId, tenantId);
  if (!found.ok) return found;
  if (found.list.length === 0) return { ok: true, linked: [], wages: [] };

  const linked: string[] = [];
  for (const c of found.list.filter((x) => !x.linked)) {
    const r = await linkPayrollEmployee({
      orgId, tenantId, staffProfileId: c.staffProfileId, remoteId: c.employee.employeeId,
      remoteLabel: c.employee.name, matchedBy: "auto", userId,
    });
    if (r.ok) linked.push(c.staffProfileId);
  }
  const usable = found.list.filter((c) => c.linked || linked.includes(c.staffProfileId));

  const { data } = await supabaseAdmin
    .from("staff_profiles")
    .select("id, hourly_wage")
    .eq("org_id", orgId)
    .in("id", usable.map((c) => c.staffProfileId));
  const hasWage = new Set(
    ((data ?? []) as { id: string; hourly_wage: number | string | null }[])
      .filter((r) => Number(r.hourly_wage) > 0)
      .map((r) => String(r.id))
  );
  const empty = usable.filter((c) => !hasWage.has(c.staffProfileId));
  const rates = await xeroRates(orgId, empty);

  const wages: { staffProfileId: string; rate: number }[] = [];
  for (const [i, c] of empty.entries()) {
    const rate = rates[i];
    if (rate == null) continue;
    const { error } = await supabaseAdmin
      .from("staff_profiles")
      .update({ hourly_wage: rate })
      .eq("org_id", orgId)
      .eq("id", c.staffProfileId);
    if (!error) wages.push({ staffProfileId: c.staffProfileId, rate });
  }

  // the stored drift count is stale now; the next check or sweep recounts
  await clearDrift(orgId);
  refresh();
  revalidatePath("/dashboard/admin/rate-calculator");
  return { ok: true, linked, wages };
}

/** Undo the press: the wages it filled go back to empty, the links it made
    come off. Ids from the browser are only ever matched inside this org. */
export async function undoXeroWages(input: { linked: string[]; wages: string[] }): Promise<LinkActionResult> {
  const { orgId } = await requireOrg("financials");
  const connection = await getConnectionView(orgId, "xero");
  if (!connection?.tenantId) return { ok: false, error: "Xero isn't connected." };

  if (input.wages.length > 0) {
    const { error } = await supabaseAdmin
      .from("staff_profiles")
      .update({ hourly_wage: null })
      .eq("org_id", orgId)
      .in("id", input.wages);
    if (error) return { ok: false, error: "Couldn't put the wages back." };
  }
  for (const id of input.linked) await unlinkPayrollEmployee(orgId, connection.tenantId, id);

  await clearDrift(orgId);
  refresh();
  revalidatePath("/dashboard/admin/rate-calculator");
  return { ok: true };
}
