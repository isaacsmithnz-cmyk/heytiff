/* Reading FROM Xero — server only, and the first thing in HeyTiff that spends
   the grant rather than just creating it.

   THREE RULES, all inherited from src/lib/integrations/xero.ts:

   1. A FRESH CLIENT PER CALL. XeroClient carries its token set on the instance,
      so a shared one is a cross-request token leak waiting to happen.
   2. NOTHING FROM XERO IS FORWARDED VERBATIM. Every failure becomes one of our
      own sentences; an upstream body can name the tenant, the client id, or the
      reason a token was refused, and none of that belongs on a screen.
   3. RESPONSES ARE SHAPED AT THE BOUNDARY (xero-shape.ts), so a generated model
      with a home address and bank accounts on it never reaches a component.

   ONE MORE, SPECIFIC TO READING: a 401 here means the grant died between
   `xeroAccess()` handing us a token and us using it — revoked from Xero's own
   Connected Apps screen, most likely. That is exactly `needs_reauth`, so we say
   so, and the next render of the integrations screen tells the owner to
   reconnect instead of showing an empty payroll as though it were the truth.

   EVERY CALL IS USER-INITIATED. There are no background jobs here on purpose:
   Xero allows 60 calls/minute/tenant and 1,000/day on the starter tier, and a
   poller is how you spend that on nobody's behalf. */

import { XeroClient } from "xero-node";
import { xeroConfig } from "./xero";
import { markNeedsReauth, xeroAccess, type XeroAccess } from "./store";
import {
  shapeAccounts,
  shapeCalendars,
  shapeEarningsRates,
  shapeEmployees,
  shapeOrdinaryLine,
  type XeroAccount,
  type XeroEmployee,
  type XeroPayCalendar,
} from "./xero-shape";
import {
  coverageFrom,
  finalMonthOf,
  mapProfitAndLoss,
  MONTHLY_PERIODS,
  type Coverage,
  type Period,
  type ProfitAndLoss,
} from "./xero-pl";
import type { EarningsRate, OrdinaryLine } from "./wage";
import { mapIncomeAndProfit, type MoneyColumn } from "./xero-money";

/** Every read answers with this: the caller gets data, or a sentence it can
    show, and never has to catch anything. */
export type ReadResult<T> = { ok: true; data: T } | { ok: false; error: string };

const NOT_CONNECTED = "Xero isn't connected.";
const UNAVAILABLE = "Xero didn't answer. Try again in a moment.";
const REAUTH = "The Xero connection needs reconnecting.";

/** Xero returns AU payroll employees 100 at a time. Ten pages is a thousand
    employees — far past any trade business, and a hard stop so a paging bug
    upstream can't turn one screen into an unbounded spend of the daily quota. */
const PAGE_SIZE = 100;
const MAX_PAGES = 10;

function client(access: XeroAccess): XeroClient | null {
  const cfg = xeroConfig();
  if (!cfg) return null;
  const xero = new XeroClient({
    clientId: cfg.clientId,
    clientSecret: cfg.clientSecret,
    redirectUris: [cfg.redirectUri],
    // Reads never redirect anyone, so no scopes/state are needed here — the
    // token already carries what was consented to.
    scopes: [],
  });
  // The access token is enough for the API surface; setTokenSet would throw on
  // a missing access_token, which xeroAccess() has already guaranteed.
  xero.setTokenSet({ access_token: access.accessToken });
  return xero;
}

/** True when the failure is Xero telling us the grant is gone. */
function isAuthFailure(err: unknown): boolean {
  const status = (err as { response?: { status?: unknown } })?.response?.status;
  return status === 401 || status === 403;
}

/** The shared body of every read: resolve a usable token, build a client, run
    the call, and turn every failure into one of our sentences. */
async function read<T>(
  orgId: string,
  run: (xero: XeroClient, tenantId: string) => Promise<T>
): Promise<ReadResult<T>> {
  const access = await xeroAccess(orgId);
  // Null already means "not connected, or the grant is dead" — xeroAccess has
  // marked the row itself in the cases it can diagnose.
  if (!access) return { ok: false, error: NOT_CONNECTED };

  const xero = client(access);
  if (!xero) return { ok: false, error: NOT_CONNECTED };

  try {
    return { ok: true, data: await run(xero, access.tenantId) };
  } catch (err) {
    if (isAuthFailure(err)) {
      await markNeedsReauth(orgId, "Xero refused the connection. Reconnect Xero.");
      return { ok: false, error: REAUTH };
    }
    // No console.error with the response body: the point of a generic message
    // is defeated if the detail lands in a log line instead.
    return { ok: false, error: UNAVAILABLE };
  }
}

/** Everyone on the connected organisation's AU payroll.

    Terminated employees are INCLUDED: someone who left is still the right
    answer for "who was this link pointing at?", and the linking screen wants to
    say "no longer in Xero" rather than have the row vanish.

    `since` becomes Xero's `If-Modified-Since`, which is what makes the
    scheduled drift sweep affordable: a quiet week answers with an empty list
    for ONE call, instead of one call per employee to learn nothing. */
export async function listPayrollEmployees(
  orgId: string,
  since?: Date
): Promise<ReadResult<XeroEmployee[]>> {
  return read(orgId, async (xero, tenantId) => {
    const all: XeroEmployee[] = [];
    for (let page = 1; page <= MAX_PAGES; page++) {
      const res = await xero.payrollAUApi.getEmployees(tenantId, since, undefined, undefined, page);
      const batch = shapeEmployees(res.body?.employees);
      all.push(...batch);
      // A short page is the last page. Shaping can drop rows, so the raw length
      // is what decides — using the shaped count would stop early on one junk
      // record and silently hide everyone after it.
      if ((res.body?.employees?.length ?? 0) < PAGE_SIZE) break;
    }
    return all;
  });
}

/** The organisation's pay calendars — weekly, fortnightly, whatever they run.
    Advisory only: this is compared against `pay_settings`, never written into
    it. */
export async function listPayCalendars(orgId: string): Promise<ReadResult<XeroPayCalendar[]>> {
  return read(orgId, async (xero, tenantId) => {
    const res = await xero.payrollAUApi.getPayrollCalendars(tenantId);
    return shapeCalendars(res.body?.payrollCalendars);
  });
}

/** The profit & loss for one window, already mapped to cost lines, plus how
    much of that window the books actually cover.

    Mapping happens here rather than in the caller so the generated report
    model — a tree of sections, cells and attributes — never leaves this
    module. `standardLayout: true` asks Xero for the report as its own UI shows
    it, which is the layout `mapProfitAndLoss` understands.

    TWO CALLS, AND WHICH ONE IS AUTHORITATIVE. The first is the single window,
    unchanged, and every AMOUNT comes from it — it is the one whose output has
    been reconciled line-by-line against a real Xero P&L. The second asks for
    the same window as twelve monthly columns and is used for ONE thing:
    counting the months that have activity, so a five-month-old business isn't
    handed a five-month total labelled as a year. If the two don't add up to the
    same number, the monthly one is discarded and coverage is reported as
    unknown. The amounts can never regress on the strength of it.

    The second call is skipped entirely when the first found nothing — there is
    no coverage to measure in an empty window, and no reason to spend the quota.

    Xero allows 60 calls/minute/tenant; this whole function is one press of a
    button, so two is affordable where a poller would not be. */
export async function getProfitAndLoss(
  orgId: string,
  period: Period
): Promise<ReadResult<ProfitAndLoss & Coverage>> {
  return read(orgId, async (xero, tenantId) => {
    const pl = async (from: string, to: string, periods?: number) => {
      const res = await xero.accountingApi.getReportProfitAndLoss(
        tenantId,
        from,
        to,
        periods, // prior periods to return alongside this window
        periods === undefined ? undefined : "MONTH", // timeframe of those periods
        undefined, // trackingCategoryID
        undefined, // trackingCategoryID2
        undefined, // trackingOptionID
        undefined, // trackingOptionID2
        true // standardLayout
      );
      return mapProfitAndLoss(res.body);
    };

    const whole = await pl(period.from, period.to);
    const windowTotal =
      whole.lines.reduce((a, l) => a + l.amount, 0) +
      whole.excluded.reduce((a, l) => a + l.amount, 0);
    if (windowTotal === 0) return { ...whole, monthsCovered: null, columns: 0 };

    /* A failure here must not fail the import: coverage is an improvement on
       the amounts, never a precondition for them. */
    try {
      const last = finalMonthOf(period);
      const monthly = await pl(last.from, last.to, MONTHLY_PERIODS);
      return { ...whole, ...coverageFrom(monthly, windowTotal) };
    } catch {
      return { ...whole, monthsCovered: null, columns: 0 };
    }
  });
}

/** Income and profit before tax for each month of one year, through `month`
    (1 to 12), from ONE call: the last month asked for with the months before
    it as comparatives, so the answer is latest first (xero-money.ts). Home's
    money card, under the profit & loss scope the grant already carries. */
export async function getMoneyByMonth(
  orgId: string,
  year: number,
  month: number
): Promise<ReadResult<MoneyColumn[]>> {
  return read(orgId, async (xero, tenantId) => {
    const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const mm = String(month).padStart(2, "0");
    const res = await xero.accountingApi.getReportProfitAndLoss(
      tenantId,
      `${year}-${mm}-01`,
      `${year}-${mm}-${last}`,
      month > 1 ? month - 1 : undefined, // the months before it, as comparatives
      month > 1 ? "MONTH" : undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      true // standardLayout
    );
    return mapIncomeAndProfit(res.body);
  });
}

/** Income and profit before tax for one window of days, `from` and `to`
    inclusive (YYYY-MM-DD): a week, or the part of a month so far to set
    beside this one. One call. */
export async function getMoneyForDays(
  orgId: string,
  from: string,
  to: string
): Promise<ReadResult<{ income: number; profit: number }>> {
  return read(orgId, async (xero, tenantId) => {
    const res = await xero.accountingApi.getReportProfitAndLoss(
      tenantId, from, to, undefined, undefined, undefined, undefined, undefined, undefined, true
    );
    const [col] = mapIncomeAndProfit(res.body);
    return { income: col?.income ?? 0, profit: col?.profit ?? 0 };
  });
}

/** The organisation's chart of accounts.

    WHY THIS EXISTS. A profit & loss only reports accounts that had a
    transaction. An account that exists and sat idle for the window is invisible
    in the report — so the import can't warn about it, and nobody reviewing the
    import can miss what they can't see. That is exactly how `Income Tax
    Expense` went unnoticed: typed `EXPENSE`, it renders under Operating
    Expenses and would be imported as an overhead, but it was nil in every
    period we looked at.

    One call, no paging — Xero returns the whole chart at once, and a trade
    business has tens of accounts, not thousands. Costs the `accounting.settings
    .read` scope, which the grant already carries. */
export async function listAccounts(orgId: string): Promise<ReadResult<XeroAccount[]>> {
  return read(orgId, async (xero, tenantId) => {
    const res = await xero.accountingApi.getAccounts(tenantId);
    return shapeAccounts(res.body?.accounts);
  });
}

/** The organisation's own financial year end, so the default period is theirs
    rather than an assumed Australian July–June. Null when Xero doesn't say. */
export async function getFinancialYearEnd(
  orgId: string
): Promise<ReadResult<{ day: number | null; month: number | null; name: string | null }>> {
  return read(orgId, async (xero, tenantId) => {
    const res = await xero.accountingApi.getOrganisations(tenantId);
    const org = res.body?.organisations?.[0];
    const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
    return {
      day: num(org?.financialYearEndDay),
      month: num(org?.financialYearEndMonth),
      name: typeof org?.name === "string" ? org.name : null,
    };
  });
}

/** One employee's ordinary-hours pay line.

    THE EXPENSIVE READ: one call PER PERSON, where everything else here is one
    call per organisation. Xero allows 60 calls a minute per tenant and 1,000 a
    day on the starter tier, so this is never called across a whole roster on
    page load — it runs only when somebody asks for pay rates, for LINKED staff
    only, and the screen says how many calls that will be first. */
export async function getOrdinaryPayLine(
  orgId: string,
  employeeId: string
): Promise<ReadResult<OrdinaryLine | null>> {
  return read(orgId, async (xero, tenantId) => {
    const res = await xero.payrollAUApi.getEmployee(tenantId, employeeId);
    // The single-employee endpoint still answers with the plural wrapper.
    return shapeOrdinaryLine(res.body?.employees?.[0]);
  });
}

/** The organisation's earnings rates. One call for everyone — it resolves the
    USEEARNINGSRATE case, where the rate lives on the org rather than the
    person. */
export async function listEarningsRates(orgId: string): Promise<ReadResult<EarningsRate[]>> {
  return read(orgId, async (xero, tenantId) => {
    const res = await xero.payrollAUApi.getPayItems(tenantId);
    return shapeEarningsRates(res.body?.payItems?.earningsRates);
  });
}

/** How many employees the grant can see. The cheapest possible proof that the
    connection actually works — one call, one number, no data held. */
export async function countPayrollEmployees(orgId: string): Promise<ReadResult<number>> {
  const result = await listPayrollEmployees(orgId);
  return result.ok ? { ok: true, data: result.data.length } : result;
}
