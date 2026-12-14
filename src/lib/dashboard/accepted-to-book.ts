import "server-only";

import { supabaseAdmin } from "@/lib/supabase-server";
import { bookingZone } from "@/lib/integrations/sm8-booking-zone";
import { byHandOf, linesHours, type ByHand } from "@/lib/quotes/lines-job";
import { lineFromRow, sortLines, type QuoteLine } from "@/lib/quotes/lines";
import { priceLines } from "@/lib/quotes/lines-price";
import { buildSettingsOf } from "@/lib/quotes/build-settings";
import { readQuoteSettings } from "@/lib/quotes/settings-query";
import { readOrgDay } from "@/lib/quotes/org-day-server";
import { daySide, hourCostCentsOf, sideOfRole } from "@/lib/quotes/org-day";
import { readAnalyticsSettings, readCategories } from "@/lib/analytics/analytics-query";
import { roleOf } from "@/lib/analytics/settings";
import { acceptedMilestoneAt, acceptedStamp, acceptedToBook, jobOpen, type AcceptedQuote, type AcceptedRow } from "./accepted-to-book-plan";

/* ACCEPTED TO BOOK, READ (accepted-to-book-plan decides, and says why).
   Every quote with an option accepted in HeyTiff, what ServiceM8's mirror
   says of its job, its booked visits, and for those still to book the
   accepted option's price and hours.

   Reads go by the list, never job by job: the marks alone, not whole
   drafts; the jobs, threads and visits in pieces; the accepted option's
   lines alone. The price is worked out as the quote page's is
   (quote-price-server readQuotePrice): the business's settings and day read
   once, each job on its side (install or service) by its category. Not by
   calling it, as that read also writes the price book's Most used, which a
   page load mustn't, and reads the business's day again for every job. A
   price that can't be worked out leaves the value blank, never the row
   off. The hours are the accepted option's labour lines, as the job's money
   and its tracker read them (job-money allowedOf). Service role, by org. */

const PAGE = 1000;
const MAX_PAGES = 20;
/** ids a query asks about at once, so no piece nears the 1000 rows a read returns */
const CHUNK = 40;
/** jobs whose lines are read at once: a big option runs to ~100 lines */
const LINE_CHUNK = 8;
const LINE_COLS =
  "sm8_job_uuid, id, option_index, system, grp, position, name, code, supplier_key, kind, qty, unit, cost_cents, sell_cents, source, why, duct, visit, estimate, version, updated_at, updated_by, design_unit, choice";

const low = (s: string) => s.toLowerCase();
/** a uuid as kept and lower-cased: ServiceM8's mirror and HeyTiff's rows don't always agree */
const both = (ids: readonly string[]) => [...new Set(ids.flatMap((id) => [id, low(id)]))];
function pieces<T>(all: readonly T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < all.length; i += n) out.push(all.slice(i, i + n));
  return out;
}
const failed = (what: string, e: { message: string }) => new Error(`accepted to book, ${what}: ${e.message}`);

type Mark = { jobUuid: string; option: number; markAt: string | null; savedAt: string | null; loading: ByHand["loading"] };
type JobRow = { uuid: string; status: string | null; active: number | null; category_uuid: string | null };

/** Every quote built on its lines with an option accepted. Only the marks are read. */
async function acceptedMarks(orgId: string): Promise<Mark[]> {
  const out: Mark[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const { data, error } = await supabaseAdmin
      .from("quote_drafts")
      .select("sm8_job_uuid, updated_at, accepted:draft->byHand->accepted, mark:draft->byHand->acceptedMark, loading:draft->byHand->loading")
      .eq("org_id", orgId)
      .eq("engine", "lines")
      .order("sm8_job_uuid", { ascending: true })
      .range(page * PAGE, page * PAGE + PAGE - 1);
    if (error) throw failed("quotes", error);
    const rows = (data ?? []) as unknown as { sm8_job_uuid: string; updated_at: string | null; accepted: unknown; mark: unknown; loading: unknown }[];
    for (const r of rows) {
      const b = byHandOf({ byHand: { accepted: r.accepted, acceptedMark: r.mark, loading: r.loading } });
      const option = b.accepted[0];
      if (option !== undefined) out.push({ jobUuid: r.sm8_job_uuid, option, markAt: b.acceptedMark?.at ?? null, savedAt: r.updated_at, loading: b.loading });
    }
    if (rows.length < PAGE) break;
  }
  return out;
}

/** The jobs in ServiceM8's mirror, by lower-cased uuid. */
async function jobsOf(orgId: string, ids: readonly string[]): Promise<Map<string, JobRow>> {
  const read = await Promise.all(
    pieces(both(ids), CHUNK).map(async (part) => {
      const { data, error } = await supabaseAdmin.from("sm8_jobs").select("uuid, status, active, category_uuid").eq("org_id", orgId).in("uuid", part);
      if (error) throw failed("jobs", error);
      return (data ?? []) as JobRow[];
    })
  );
  return new Map(read.flat().map((j) => [low(j.uuid), j]));
}

/** Each job's "… accepted" milestones in Tiff's thread on its quote, by lower-cased uuid. */
async function milestonesOf(orgId: string, ids: readonly string[]): Promise<Map<string, { text: string | null; at: string }[]>> {
  const out = new Map<string, { text: string | null; at: string }[]>();
  if (ids.length === 0) return out;
  const sessions = (
    await Promise.all(
      pieces(both(ids), CHUNK).map(async (part) => {
        const { data, error } = await supabaseAdmin.from("quote_sessions").select("id, sm8_job_uuid").eq("org_id", orgId).in("sm8_job_uuid", part);
        if (error) throw failed("quote threads", error);
        return (data ?? []) as { id: string; sm8_job_uuid: string }[];
      })
    )
  ).flat();
  const jobOf = new Map(sessions.map((s) => [s.id, low(s.sm8_job_uuid)]));
  await Promise.all(
    pieces([...jobOf.keys()], CHUNK).map(async (part) => {
      const { data, error } = await supabaseAdmin
        .from("quote_session_events")
        .select("session_id, at, text:body->>text")
        .eq("org_id", orgId)
        .in("session_id", part)
        .eq("kind", "milestone")
        .like("body->>text", "Option % accepted");
      if (error) throw failed("quote milestones", error);
      for (const e of (data ?? []) as unknown as { session_id: string; at: string; text: string | null }[]) {
        const k = jobOf.get(e.session_id);
        if (k) out.set(k, [...(out.get(k) ?? []), { text: e.text, at: e.at }]);
      }
    })
  );
  return out;
}

/** The starts of each job's booked visits from `from` on (the account's wall clock), by lower-cased uuid. */
async function visitsOf(orgId: string, ids: readonly string[], from: string): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  await Promise.all(
    pieces(both(ids), CHUNK).map(async (part) => {
      const { data, error } = await supabaseAdmin
        .from("sm8_job_activities")
        .select("job_uuid, start_date")
        .eq("org_id", orgId)
        .in("job_uuid", part)
        .eq("active", 1)
        .eq("activity_was_scheduled", 1)
        .gte("start_date", from);
      if (error) throw failed("bookings", error);
      for (const a of (data ?? []) as { job_uuid: string; start_date: string | null }[]) {
        if (!a.start_date) continue;
        const k = low(a.job_uuid);
        out.set(k, [...(out.get(k) ?? []), a.start_date]);
      }
    })
  );
  return out;
}

/** The accepted option's lines of each job, by lower-cased uuid. */
async function acceptedLines(orgId: string, marks: readonly Mark[]): Promise<Map<string, QuoteLine[]>> {
  const out = new Map<string, QuoteLine[]>();
  const byOption = new Map<number, string[]>();
  for (const m of marks) byOption.set(m.option, [...(byOption.get(m.option) ?? []), m.jobUuid]);
  const parts = [...byOption].flatMap(([option, ids]) => pieces(ids, LINE_CHUNK).map((part) => ({ option, part })));
  await Promise.all(
    parts.map(async ({ option, part }) => {
      const { data, error } = await supabaseAdmin.from("quote_lines").select(LINE_COLS).eq("org_id", orgId).in("sm8_job_uuid", part).eq("option_index", option);
      if (error) throw failed("quote lines", error);
      for (const r of (data ?? []) as Record<string, unknown>[]) {
        const l = lineFromRow(r);
        if (!l) continue;
        const k = low(String(r.sm8_job_uuid));
        out.set(k, [...(out.get(k) ?? []), l]);
      }
    })
  );
  return out;
}

/** What the business prices by, read once; null when it can't be read (the values go blank). */
async function pricing(orgId: string) {
  try {
    const [settings, day, categories, analytics] = await Promise.all([readQuoteSettings(orgId), readOrgDay(orgId), readCategories(orgId), readAnalyticsSettings(orgId)]);
    return { settings, day, categories: new Map(categories.map((c) => [c.uuid, c.name])), analytics: analytics.settings };
  } catch (e) {
    console.error(`[dashboard] couldn't read org ${orgId}'s quote pricing for Accepted to book:`, e);
    return null;
  }
}

/** Each standing job's accepted option, priced ex GST, and its labour hours. */
async function moneyOf(orgId: string, marks: readonly Mark[], jobs: ReadonlyMap<string, JobRow>): Promise<Map<string, { valueCents: number | null; labourHours: number | null }>> {
  const [linesBy, base] = await Promise.all([acceptedLines(orgId, marks), pricing(orgId)]);
  const out = new Map<string, { valueCents: number | null; labourHours: number | null }>();
  for (const m of marks) {
    const lines = sortLines(linesBy.get(low(m.jobUuid)) ?? []);
    if (lines.length === 0) {
      out.set(m.jobUuid, { valueCents: null, labourHours: null });
      continue;
    }
    let valueCents: number | null = null;
    if (base) {
      /* the job's side, as readOrgDay(orgId, job) takes it (org-day-server jobSideOf) */
      const cat = jobs.get(low(m.jobUuid))?.category_uuid ?? null;
      const side = cat ? sideOfRole(roleOf(base.analytics, cat, base.categories.get(cat) ?? null)) : "install";
      const day = daySide(base.day, side);
      const built = buildSettingsOf(base.settings, day);
      if (built.ok) {
        const priced = priceLines(lines, [], built.settings, { pct: base.settings.profitTargetPct, labourCostCents: hourCostCentsOf(day) }, m.loading);
        valueCents = priced[m.option]?.build.exGstCents ?? null;
      }
    }
    out.set(m.jobUuid, { valueCents, labourHours: linesHours(lines) || null });
  }
  return out;
}

export async function readAcceptedToBook(orgId: string, today: string): Promise<AcceptedRow[]> {
  const marks = await acceptedMarks(orgId);
  if (marks.length === 0) return [];
  const [zone, jobs] = await Promise.all([bookingZone(orgId), jobsOf(orgId, marks.map((m) => m.jobUuid))]);
  /* a read that failed is not an account with no zone: a day out either way would be wrong */
  if (zone.zone === null && zone.why === "unread") throw new Error("accepted to book: ServiceM8's time zone couldn't be read");
  const tz = zone.zone;
  const jobOf = (m: Mark): AcceptedQuote["job"] => {
    const j = jobs.get(low(m.jobUuid));
    return j ? { status: j.status, active: j.active !== 0 } : null;
  };

  /* a finished job is off whatever its thread says: its thread isn't read */
  const open = marks.filter((m) => jobOpen(jobOf(m)));
  if (open.length === 0) return [];
  const said = await milestonesOf(
    orgId,
    open.filter((m) => !m.markAt).map((m) => m.jobUuid)
  );
  const quotes: AcceptedQuote[] = open.map((m) => ({
    jobUuid: m.jobUuid,
    markAt: m.markAt,
    milestoneAt: m.markAt ? null : acceptedMilestoneAt(said.get(low(m.jobUuid)) ?? [], m.option),
    savedAt: m.savedAt,
    job: jobOf(m),
    visits: [],
    valueCents: null,
    labourHours: null,
  }));

  /* only visits from the earliest yes on can take a job off */
  const stamps = quotes.map((q) => acceptedStamp(q, tz)).filter((s): s is string => !!s).sort();
  if (stamps.length === 0) return [];
  const visits = await visitsOf(orgId, quotes.map((q) => q.jobUuid), stamps[0]!);
  const booked = quotes.map((q) => ({ ...q, visits: visits.get(low(q.jobUuid)) ?? [] }));

  /* priced only once it's known which stand */
  const standing = new Set(acceptedToBook(booked, today, tz).map((r) => r.jobUuid));
  if (standing.size === 0) return [];
  const money = await moneyOf(orgId, open.filter((m) => standing.has(m.jobUuid)), jobs);
  return acceptedToBook(
    booked.map((q) => ({ ...q, ...(money.get(q.jobUuid) ?? {}) })),
    today,
    tz
  );
}
