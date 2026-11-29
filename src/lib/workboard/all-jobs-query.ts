/* The whole book of jobs, loaded once — the flat side of the Workboard.

   ONE LOADER, NO PER-TAB FETCHING, like both boards beside it. The decisions
   about what goes where live in all-jobs.ts (pure, tested); this file only
   fetches, joins the names, and hands over slim rows. The job SHEET fetches
   its own detail on open, so a list of 1,500 never carries 1,500 descriptions
   in full.

   NAMES ARE JOINED IN APP CODE, not SQL. The mirror has no foreign keys by
   doctrine — nothing may FK into a disposable cache — so a job's client and
   category are looked up through their own tables and matched here, exactly
   as searchMirrorJobs already does.

   DATES ARE STRINGS. ServiceM8 timestamps are naive local text in the
   account's zone; comparisons are lexicographic against a constructed floor,
   never a Date. That is the house pattern and it is correct: the zone cancels
   out on both sides.

   NO SESSION HERE — callers establish the right to ask. `includeMoney` is
   handed in, and when it is false the money columns are never selected. */

import { readCheckInFixes, withFix } from "./check-in-fixes";
import { REASON_WORDS } from "./job-check-ins";
import { supabaseAdmin } from "@/lib/supabase-server";
import { inChunks } from "@/lib/in-chunks";
import { sm8BookingsAllowed, sm8NotesAllowed } from "@/lib/integrations/sm8-kinds";
import { sm8Ours, withoutOurs } from "@/lib/integrations/sm8-echo";
import {
  readBookingOverlay,
  type BookingOverlayAsk,
  type BookingOverlayRow,
  type SentNotMirrored,
} from "@/lib/integrations/sm8-booking-overlay";
import { readBookingWriteState, readBookingZone } from "@/lib/integrations/sm8-booking-request";
import { isLeftover } from "@/lib/integrations/sm8-booking-plan";
import type { Sm8WriteState } from "@/lib/integrations/sm8-write-plan";
import {
  readJobMediaGroups,
  type JobMediaGroupsRead,
  type MediaSource,
} from "./job-media-query";
import { plusDays } from "./dates";
import { readJobCheckInSessions } from "./job-check-ins-server";
import { countedSessions } from "./job-check-ins";
import { summariseQuoteLines, type QuoteLine } from "./quote-worklist";
import { crewOf } from "./jobs-list";
import { sm8Handle } from "./sm8-mentions";
import { jobMoneyOf, parseSm8AmountToCents, SM8_JOB_MONEY_COLUMNS } from "./job-money";
import { materialLineOf, type JobMaterialLine, type JobPaymentEntry } from "./job-ledger";
import {
  deriveFamilyMoney,
  familyNumbersFor,
  isFamilyMember,
  isPartialInvoiceLine,
  isPartialInvoiceStubNote,
  splitJobNumber,
  type FamilyLines,
  type FamilyMoney,
} from "./job-family";
import {
  ALL_JOBS_HORIZON_DAYS,
  sm8CategoryColour,
  sm8CheckInLeftOpen,
  sm8DateFacts,
  sm8MinutesBetween,
  type AllJobRow,
  type AllJobsMirrorJob,
  type JobChecklistItem,
} from "./all-jobs";

/** How many open jobs one board load will carry. Far above anything a real
    account has open (the live workspace: 841), and the panel SAYS when it
    binds — a silent truncation reads as "that's everything" when it isn't. */
export const ALL_JOBS_OPEN_CAP = 1500;

/** How much of one job family's ledger a single read will carry. Live the
    busiest family holds 36 material lines and 7 payments across its members;
    these are the walls, not the working numbers — see readJobFamily. */
const MAX_FAMILY_LINES = 600;
const MAX_FAMILY_PAYMENTS = 300;

export type AllJobsData = {
  jobs: AllJobsMirrorJob[];
  /** True when the cap bound — the panel says so out loud. */
  truncated: boolean;
  /** ServiceM8 job uuid → the project that links it, for the tracked chip. */
  projectLinks: { remoteId: string; projectId: string }[];
  /** Asked for with `crew`: who is on each job's bookings, by job uuid. */
  crew?: Record<string, string[]>;
  /** Asked for with `crew`: the day each work order was won, by job uuid. */
  wonOn?: Record<string, string>;
  /** Asked for with `address`: each job's written address on one line, by
      job uuid, where it has one (the Schedule's Jobs panel searches it, as
      ⌘K does; bug 133) */
  addresses?: Record<string, string>;
};

export const EMPTY_ALL_JOBS: AllJobsData = { jobs: [], truncated: false, projectLinks: [] };

type JobRow = {
  uuid: string;
  generated_job_id: string | null;
  status: string | null;
  company_uuid: string | null;
  geo_city: string | null;
  category_uuid: string | null;
  job_description: string | null;
  date: string | null;
  quote_date: string | null;
  completion_date: string | null;
  /** read for the Jobs list's won date only */
  work_order_date?: string | null;
  /** read for the Schedule's Jobs panel search only */
  job_address?: string | null;
  total_invoice_amount?: string | null;
  invoice_sent?: number | null;
  invoice_date?: string | null;
  quote_sent?: number | null;
  quote_sent_stamp?: string | null;
  payment_received?: number | null;
  payment_received_stamp?: string | null;
};

/** One line of a description, capped — the list shows a glance, the sheet
    shows the whole thing. Newlines collapse so a multi-line note can't take
    six rows' worth of height. Home's list builds the same row for a won job,
    so it cuts the same way. */
export function oneLine(text: string | null, max = 160): string | null {
  if (!text) return null;
  const flat = text.replace(/\s+/g, " ").trim();
  if (!flat) return null;
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}


/* ── our bookings over the mirror (two-way phase 3, PR D) ──

   HEYTIFF NEVER WRITES ITS COPY OF SERVICEM8, so between a booking going
   and the next sync the readers that draw bookings ask the overlay: a
   booking we sent that the mirror doesn't hold yet IS in ServiceM8 and is
   drawn, and one we took out is hidden. Only where the deployment books
   (SM8_WRITES names `booking`): anywhere else this reads nothing at all, and
   every reader is exactly what it was. */

/** What the overlay says for one reader, with the account's zone. */
export type BookingsOver = {
  /** Lower case: of the uuids asked, the ones we took out. */
  gone: ReadonlySet<string>;
  sentNotMirrored: SentNotMirrored[];
  rows: BookingOverlayRow[];
  /** The account's own zone; null when HeyTiff doesn't know it. */
  zone: string | null;
  /** The ServiceM8 account connected now, whose rows the overlay read;
      null with none. */
  tenantId: string | null;
};

/** The overlay for a reader, read once with the write state and the zone.
    Null where the deployment books nothing: no read of any kind is made. A
    caller that has read the write state already hands it in. */
export async function readBookingsOver(
  orgId: string,
  ask: BookingOverlayAsk,
  now: number,
  known?: Pick<Sm8WriteState, "linked" | "tenantId">
): Promise<BookingsOver | null> {
  if (!sm8BookingsAllowed()) return null;
  /* the state a caller already read, or the request's (sm8-booking-request):
     Home asks for today's day and the next, and its list and bell ask the
     same two rows, once per request */
  const [state, zone] = await Promise.all([known ?? readBookingWriteState(orgId), readBookingZone(orgId)]);
  const over = await readBookingOverlay(orgId, state, ask, now);
  return {
    gone: over.gone,
    sentNotMirrored: over.sentNotMirrored,
    rows: over.rows,
    zone: zone.zone,
    tenantId: state.linked ? state.tenantId : null,
  };
}

/** Our sent bookings on one job, for the account connected now: which row
    made each booking, by lower-case uuid — two columns, nothing more. A read
    that fails names none (logged): the list then draws them as anyone's. */
async function ourSentBookings(orgId: string, tenantId: string | null, jobUuid: string): Promise<Map<string, string>> {
  const ours = new Map<string, string>();
  if (!tenantId) return ours;
  const { data, error } = await supabaseAdmin
    .from("sm8_writes")
    .select("id, remote_uuid")
    .eq("org_id", orgId)
    .eq("tenant_id", tenantId)
    .eq("kind", "booking")
    .eq("op", "create")
    .eq("status", "sent")
    .in("sm8_job_uuid", [...new Set([jobUuid, jobUuid.toLowerCase(), jobUuid.toUpperCase()])]);
  if (error) {
    console.error(`[sm8] couldn't read org ${orgId}'s bookings on job ${jobUuid}:`, error);
    return ours;
  }
  for (const r of (data ?? []) as { id: string; remote_uuid: string | null }[]) if (r.remote_uuid) ours.set(lowUuid(r.remote_uuid), r.id);
  return ours;
}

/** A uuid as the overlay keys it: ServiceM8 and the mirror may case it. */
export const lowUuid = (u: string | null | undefined) => (u ?? "").trim().toLowerCase();

/** Each job's soonest booking from today on, by the job's uuid as `jobIds`
    spell it: the mirror's scheduled rows, less the ones we took out, plus
    the ones we sent that the mirror doesn't hold yet. Without bookings, the
    mirror's first row per job, as it always was. */
export async function nextBookingOf(
  orgId: string,
  jobIds: readonly string[],
  acts: readonly { uuid?: string | null; job_uuid: string; start_date: string | null }[],
  today: string,
  /** Only these jobs' bookings of ours: a read of a few rows (a search, one
      card's row) never asks about the whole workspace's. The board's whole
      book leaves it out. */
  only?: { jobUuids: readonly string[] }
): Promise<Map<string, string>> {
  const next = new Map<string, string>();
  const over = await readBookingsOver(
    orgId,
    {
      uuids: acts.map((a) => a.uuid ?? "").filter(Boolean),
      from: today,
      rows: false,
      ...(only ? { jobUuids: only.jobUuids } : {}),
    },
    Date.now()
  );
  if (!over) {
    for (const a of acts) if (a.start_date && !next.has(a.job_uuid)) next.set(a.job_uuid, a.start_date);
    return next;
  }
  const spelled = new Map(jobIds.map((id) => [lowUuid(id), id]));
  const floor = `${today} 00:00:00`;
  const offer = (job: string, start: string) => {
    const id = spelled.get(lowUuid(job));
    if (!id || start < floor) return;
    const seen = next.get(id);
    if (seen === undefined || start < seen) next.set(id, start);
  };
  for (const a of acts) if (a.start_date && !over.gone.has(lowUuid(a.uuid))) offer(a.job_uuid, a.start_date);
  for (const s of over.sentNotMirrored) if (!over.gone.has(lowUuid(s.uuid))) offer(s.jobUuid, s.start);
  return next;
}

export async function loadAllJobs(
  orgId: string,
  today: string,
  opts: {
    includeMoney?: boolean;
    /** the Jobs list's crew and won dates, read in the same waits as the
        rest rather than after them */
    crew?: boolean;
    /** each job's written address, for a search that reaches the street
        and the town as ⌘K's does (the Schedule's Jobs panel, bug 133) */
    address?: boolean;
  } = {}
): Promise<AllJobsData> {
  const includeMoney = opts.includeMoney ?? true;
  const withCrew = opts.crew === true;
  const withAddress = opts.address === true;
  const base =
    "uuid, generated_job_id, status, company_uuid, geo_city, category_uuid, " +
    "job_description, date, quote_date, completion_date" +
    (withCrew ? ", work_order_date" : "") +
    (withAddress ? ", job_address" : "");
  const columns = includeMoney ? `${base}, ${SM8_JOB_MONEY_COLUMNS}` : base;

  /* ASKED NOW, BESIDE THE LISTS, because nothing about them waits on the
     jobs: the booking overlay's write state and zone (both cached for the
     request, so nextBookingOf's own ask finds them answered), and, for the
     crew, every staff name, a short list read whole. Each was a wait of its
     own after the jobs landed (the Jobs list's timing, 26 October 2026). */
  if (sm8BookingsAllowed()) {
    void readBookingWriteState(orgId).catch(() => {});
    void readBookingZone(orgId).catch(() => {});
  }
  const staffNamesP = withCrew ? readStaffNames(orgId) : Promise.resolve(new Map<string, string>());

  /* Open work is unbounded in age — a work order raised two years ago and
     never closed is exactly the row this tab exists to surface. Finished work
     is windowed to the same 56 days the boards use; older than that is found
     through search, which reaches the whole mirror. */
  const doneFloor = `${plusDays(today, -ALL_JOBS_HORIZON_DAYS)} 00:00:00`;

  const [{ data: openRows }, { data: doneRows }, { data: projectJobRows }] = await Promise.all([
    supabaseAdmin
      .from("sm8_jobs")
      .select(columns)
      .eq("org_id", orgId)
      .eq("active", 1)
      .not("status", "in", '("Completed","Unsuccessful")')
      .order("date", { ascending: false })
      .limit(ALL_JOBS_OPEN_CAP + 1),
    supabaseAdmin
      .from("sm8_jobs")
      .select(columns)
      .eq("org_id", orgId)
      .eq("active", 1)
      .in("status", ["Completed", "Unsuccessful"])
      .gte("completion_date", doneFloor)
      .order("completion_date", { ascending: false })
      .limit(ALL_JOBS_OPEN_CAP),
    supabaseAdmin
      .from("project_jobs")
      .select("project_id, remote_id")
      .eq("org_id", orgId)
      .eq("provider", "servicem8")
      .not("remote_id", "is", null),
  ]);

  const openAll = (openRows ?? []) as unknown as JobRow[];
  const truncated = openAll.length > ALL_JOBS_OPEN_CAP;
  const rows = [...openAll.slice(0, ALL_JOBS_OPEN_CAP), ...((doneRows ?? []) as unknown as JobRow[])];

  if (rows.length === 0) {
    return {
      ...EMPTY_ALL_JOBS,
      projectLinks: ((projectJobRows ?? []) as { project_id: string; remote_id: string }[]).map(
        (r) => ({ remoteId: r.remote_id, projectId: r.project_id })
      ),
    };
  }

  const companyIds = [...new Set(rows.map((r) => r.company_uuid).filter(Boolean) as string[])];
  const categoryIds = [...new Set(rows.map((r) => r.category_uuid).filter(Boolean) as string[])];
  const jobIds = rows.map((r) => r.uuid);
  const quoteIds = rows.filter((r) => r.status === "Quote").map((r) => r.uuid);

  const [companies, categories, activities, payments, quoteLines] = await Promise.all([
    inChunks(companyIds, 200, async (chunk) => {
      const { data } = await supabaseAdmin
        .from("sm8_companies")
        .select("uuid, name")
        .eq("org_id", orgId)
        .in("uuid", chunk);
      return (data ?? []) as { uuid: string; name: string | null }[];
    }),
    inChunks(categoryIds, 200, async (chunk) => {
      const { data } = await supabaseAdmin
        .from("sm8_categories")
        .select("uuid, name, colour")
        .eq("org_id", orgId)
        .in("uuid", chunk);
      return (data ?? []) as { uuid: string; name: string | null; colour: string | null }[];
    }),
    /* The next diary block per job. Floored at today so a booking from last
       March can't read as "booked"; ordered ascending so the FIRST row seen
       for a job is its soonest. Only scheduled diary blocks count — recorded
       time-on-site sessions (activity_was_scheduled=0) are not bookings.
       With the crew, the same read reaches back to the board's window, with
       who each block is for: the next booking is the part from today on,
       and the crew is all of it. A hundred jobs a chunk then, so a busy
       window stays under the API's thousand rows a request. */
    inChunks(jobIds, withCrew ? 100 : 200, async (chunk) => {
      const { data } = await supabaseAdmin
        .from("sm8_job_activities")
        /* with its uuid where the deployment books: the overlay is asked
           which of these we took out */
        .select(
          [sm8BookingsAllowed() ? "uuid" : null, "job_uuid", "start_date", withCrew ? "staff_uuid" : null].filter(Boolean).join(", ")
        )
        .eq("org_id", orgId)
        .eq("active", 1)
        .eq("activity_was_scheduled", 1)
        .in("job_uuid", chunk)
        .gte("start_date", withCrew ? doneFloor : `${today} 00:00:00`)
        .order("start_date", { ascending: true });
      return (data ?? []) as unknown as { uuid?: string; job_uuid: string; start_date: string | null; staff_uuid?: string | null }[];
    }),
    /* WHAT HAS ACTUALLY BEEN PAID, per job. This is the collection story —
       the flags are not. `payment_received` is set on 45 jobs while 1,819
       completed ones carry payment rows, so a flag read would call 1,774 paid
       jobs unpaid. Deposits count: money in the bank is money in the bank.
       Skipped entirely without the money grant, like every other money read. */
    includeMoney
      ? inChunks(jobIds, 200, async (chunk) => {
          const { data } = await supabaseAdmin
            .from("sm8_job_payments")
            .select("job_uuid, amount")
            .eq("org_id", orgId)
            .eq("active", 1)
            .in("job_uuid", chunk);
          return (data ?? []) as { job_uuid: string; amount: string | null }[];
        })
      : Promise.resolve([] as { job_uuid: string; amount: string | null }[]),
    /* WHAT EACH OPEN QUOTE SAYS WAS QUOTED, for the Quotes worklist: its
       lines' names, and whether any carries a price. The price is read to
       find the system lines and to tell priced from not, and never leaves
       here — the summary holds names only, so it rides without the money
       grant. Quotes only: 341 jobs live, a few lines each. */
    inChunks(quoteIds, 200, async (chunk) => {
      const { data } = await supabaseAdmin
        .from("sm8_job_materials")
        .select("job_uuid, name, quantity, price")
        .eq("org_id", orgId)
        .eq("active", 1)
        .in("job_uuid", chunk);
      return (data ?? []) as { job_uuid: string; name: string | null; quantity: string | null; price: string | null }[];
    }),
  ]);

  const linesByQuote = new Map<string, QuoteLine[]>();
  for (const l of quoteLines) {
    const list = linesByQuote.get(l.job_uuid) ?? [];
    list.push({ name: l.name, quantity: l.quantity == null ? null : Number(l.quantity), price: l.price == null ? null : Number(l.price) });
    linesByQuote.set(l.job_uuid, list);
  }

  const companyName = new Map(companies.map((c) => [c.uuid, c.name]));
  /* Live category names carry trailing spaces ("Annual Maintenance "). Trim
     at the boundary so nothing downstream has to remember. Colours arrive as
     bare hex and are sanitised here for the same reason. */
  const categoryInfo = new Map(
    categories.map((c) => [
      c.uuid,
      { name: c.name?.trim() || null, colour: sm8CategoryColour(c.colour) },
    ])
  );

  const fromToday = `${today} 00:00:00`;
  const upcoming = withCrew ? activities.filter((a) => a.start_date != null && a.start_date >= fromToday) : activities;
  const [nextBooking, staffNames] = await Promise.all([nextBookingOf(orgId, jobIds, upcoming, today), staffNamesP]);

  /* Summed here rather than in SQL, through the same parser the rest of the
     money uses — an amount is a ServiceM8 string, and one place reads them. */
  const paidByJob = new Map<string, number>();
  for (const p of payments) {
    const cents = parseSm8AmountToCents(p.amount);
    if (cents === null) continue;
    paidByJob.set(p.job_uuid, (paidByJob.get(p.job_uuid) ?? 0) + cents);
  }

  const jobs: AllJobsMirrorJob[] = rows.map((r) => ({
    remoteId: r.uuid,
    jobNumber: r.generated_job_id,
    status: r.status,
    clientName: r.company_uuid ? companyName.get(r.company_uuid) ?? null : null,
    description: oneLine(r.job_description),
    suburb: r.geo_city,
    categoryName: r.category_uuid ? categoryInfo.get(r.category_uuid)?.name ?? null : null,
    categoryColour: r.category_uuid ? categoryInfo.get(r.category_uuid)?.colour ?? null : null,
    date: r.date,
    quoteDate: r.quote_date,
    completionDate: r.completion_date,
    nextBooking: nextBooking.get(r.uuid) ?? null,
    money: includeMoney ? jobMoneyOf(r) : null,
    paidCents: includeMoney ? paidByJob.get(r.uuid) ?? 0 : 0,
    quote: r.status === "Quote" ? summariseQuoteLines(linesByQuote.get(r.uuid) ?? []) : null,
  }));

  const wonOn: Record<string, string> = {};
  if (withCrew) {
    for (const r of rows) {
      const won = r.work_order_date;
      if (r.status === "Work Order" && won && won.length >= 10) wonOn[r.uuid] = won.slice(0, 10);
    }
  }

  return {
    jobs,
    truncated,
    projectLinks: ((projectJobRows ?? []) as { project_id: string; remote_id: string }[]).map(
      (r) => ({ remoteId: r.remote_id, projectId: r.project_id })
    ),
    ...(withCrew
      ? {
          crew: crewOf(
            activities.map((a) => ({ job_uuid: a.job_uuid, staff_uuid: a.staff_uuid ?? null, start_date: a.start_date })),
            staffNames,
            today,
          ),
          wonOn,
        }
      : {}),
    ...(withAddress
      ? {
          addresses: Object.fromEntries(
            rows.flatMap((r) => {
              const line = oneLine(r.job_address ?? null, 300);
              return line ? [[r.uuid, line]] : [];
            })
          ),
        }
      : {}),
  };
}

/** Every staff member's name in the mirror, by uuid: a short list, read
    whole rather than asked for once the bookings name them. */
async function readStaffNames(orgId: string): Promise<Map<string, string>> {
  const names = new Map<string, string>();
  const { data, error } = await supabaseAdmin.from("sm8_staff").select("uuid, first, last").eq("org_id", orgId);
  if (error) console.error(`[jobs] couldn't read org ${orgId}'s staff names for the list:`, error);
  for (const s of (data ?? []) as { uuid: string; first: string | null; last: string | null }[]) {
    const name = [s.first, s.last].filter(Boolean).join(" ").trim();
    if (name) names.set(s.uuid, name);
  }
  return names;
}

/* ── one job, in full, for the sheet ── */

export type MirrorJobDetail = {
  remoteId: string;
  jobNumber: string | null;
  status: string | null;
  clientName: string | null;
  description: string | null;
  workDone: string | null;
  address: string | null;
  suburb: string | null;
  /** "Example Bay NSW 2029" — the geo columns joined, for a job with no written
      address. Never appended to one that has: job_address usually already
      carries the suburb line, and doubling it would read as two addresses. */
  geoLine: string | null;
  categoryName: string | null;
  categoryColour: string | null;
  purchaseOrder: string | null;
  date: string | null;
  /** When ServiceM8 became a Quote — NOT when one was sent. */
  quoteDate: string | null;
  /** The day the quote was SENT (quote_sent_stamp), or null: a job made a
      Quote has a quote_date from the start, priced or not (#3387, 10-03). */
  quoteSentOn?: string | null;
  workOrderDate: string | null;
  completionDate: string | null;
  nextBooking: {
    start: string;
    end: string | null;
    staffName: string | null;
    /** The booked tech's title, same source and same rule as a visit's crew. */
    staffTitle: string | null;
  } | null;
  /** EVERY STANDING BOOKING from today on, in start order — the mirror's
      scheduled bookings less the ones we took out, plus the ones we sent that
      the mirror doesn't hold yet (two-way phase 3). `nextBooking` is its
      first. Present only where the deployment books: without it the key is
      absent and the detail is exactly what it was. */
  booked?: BookedEntry[];
  /** Recorded time across the job — the sum of NON-scheduled activity rows,
      which is what ServiceM8's own billing tab calls Job Time. Validated
      against the live account: job #3137 sums to exactly its 18h 30m. LESS
      ANY CHECK-IN LEFT OPEN (sm8CheckInLeftOpen), which ServiceM8 still
      counts: there the tally falls short of Job Time on purpose, because
      Job Time on #3237 includes one check-in's 47 hours. */
  timeOnSite: { minutes: number; sessions: number } | null;
  /** WHICH DAY THIS CARD IS SHOWN BY, and what to call it — derived here,
      where the account's own clock is known. The sheet cannot compute it: a
      clock read in a render body breaks hydration for the whole tree, and the
      row it was opened from may belong to a different job entirely (a clone
      opens its parent). Same helper the board row uses. */
  dateOn: string | null;
  dateLabel: string;
  /** The same sessions, UNAGGREGATED — one row per day somebody was on site,
      with who went. The card shows the last three and opens the rest in
      place; the tally above them is `timeOnSite`. Newest first. */
  visits: JobVisit[];
  /** The dispatch queue this job sits in, if any — mirrored since day one,
      rendered here first. */
  queue: { name: string; expiry: string | null; staffName: string | null } | null;
  checklist: JobChecklistItem[];
  contacts: {
    /** The contact's ServiceM8 uuid, so the phone can change or remove them. */
    id: string;
    name: string;
    type: string | null;
    /** The number to ring first — the mobile when there is one. */
    phone: string | null;
    /** The OTHER number, when the contact has two and they differ. The sheet
        used to keep only the mobile and drop the landline silently. */
    altPhone: string | null;
    email: string | null;
  }[];
  money: ReturnType<typeof jobMoneyOf> | null;
  /** Studio designs started FROM this job. Empty for a reader without
      `studio` — the caller decides, the same way money does. */
  designs: JobDesign[];
  /** The account's own IANA zone, for the diary's handful of timestamptz
      inputs (designs, picklist). ServiceM8's stamps are already naive
      account-local strings and never need it. */
  timezone: string | null;
};

/** One standing booking on the Visits face (two-way phase 3). */
export type BookedEntry = {
  /** The booking in ServiceM8, as the mirror (or our row) spells it. */
  uuid: string;
  staffUuid: string | null;
  staffName: string | null;
  staffTitle: string | null;
  /** The account's wall clock, "YYYY-MM-DD HH:MM:SS". */
  start: string;
  end: string | null;
  /** Our sent create's row, when the booking is ours: its doors name it. */
  ourRow: string | null;
  /** A future booking on a Completed or Unsuccessful job (isLeftover). */
  leftover: boolean;
  /** The day it was booked, as near as the mirror knows: ServiceM8's last
      edit of it (a booking moved later reads as booked then). Null for one
      of ours the mirror doesn't hold yet. */
  bookedOn?: string | null;
};

/** One day somebody was on site, as the Visits list renders it. */
export type JobVisit = {
  /** The day itself — ServiceM8's naive stamp, sliced. */
  day: string;
  /** Minutes recorded across every session that day, less any check-in
      left open — those add a name and no minutes. */
  minutes: number;
  /** Who went, in the order they first clocked on — and WHAT THEY ARE, off
      the staff mirror's own `job_title` (18 of the 21 live staff carry one;
      the words are the account's own free text, trimmed and never re-titled
      by us). The title rides HERE and nowhere else: this is the one place
      the card introduces people rather than just naming them. TRAVEL TIME IS
      ABSENT ON PURPOSE: ServiceM8's own diary shows it, but
      `sm8_job_activities` has no travel column, so there is nothing here to
      say. `leftOpen` marks someone who left a check-in open that day: on
      site, and their time for it unknown. */
  crew: { name: string; title: string | null; leftOpen?: true; onSite?: true; reason?: string }[];
};

/** A Studio design that names this job, slimmed to what a row says. */
export type JobDesign = {
  id: string;
  name: string;
  mode: "plan" | "blank";
  floorCount: number;
  systemCount: number;
  /** ISO — the row says how long ago, the studio says the rest. */
  updatedAt: string;
};

/** Naive stamp → its date part, without parsing a wall clock into a Date. */
const dateOf = (stamp: string | null | undefined): string | null =>
  typeof stamp === "string" && stamp.length >= 10 ? stamp.slice(0, 10) : null;

/* ── the job's written record, and its ledger ── */

export type JobNoteEntry = {
  remoteId: string;
  text: string;
  writtenOn: string | null;
  /** The whole naive stamp, to the minute — the diary orders a day by it. */
  writtenAt: string | null;
  writtenBy: string | null;
  /** ServiceM8's own "action required" flag on the note. */
  actionRequired: boolean;
  /** The claim's job number when this was written on a clone, null on the
      job's own notes — the diary badge that says where a note was filed. */
  fromClaim: string | null;
  /* ── what a reply and a Mark done need (two-way phase 2, PR B) ──
     Optional so a reader that predates them (a fixture, the claim modal's
     own shape) still types; readJobNotes always sets them. */
  /** ServiceM8's `edit_date` exactly as the mirror holds it: the edit time
      a Mark done is checked against. */
  editedAt?: string | null;
  /** Who wrote it in ServiceM8, by their ServiceM8 uuid — the last editor
      (the only author column ServiceM8 has), or who it was before our own
      Mark done made the presser the last editor. */
  authorSm8Uuid?: string | null;
  /** That person's @handle, for a reply that addresses them. */
  authorHandle?: string | null;
  /** Who marked the flag done in ServiceM8, by name. */
  doneBy?: string | null;
  /** ServiceM8's own "action required", whether or not anyone has marked it
      done since (`actionRequired` is the open half). */
  flagged?: boolean;
  /** The object the note hangs off: the job, or one of its claims. */
  relatedUuid?: string;
};

export type JobLedgerRead = {
  materials: JobMaterialLine[];
  payments: JobPaymentEntry[];
};

/** What was written on the job. NOT money-gated — a note is the work's own
    record, and the same reader who sees the description should see it.
    Notes hang off related_object_uuid, not job_uuid.

    HANDED THE CLAIMS, it reads the family's writing as one stream — a note
    typed while a progress invoice was open is about the WORK, exactly like
    the photos the gallery already lifts, and each one says which claim it
    was filed against. Callers that want one job's own notes (the claim
    modal) simply pass none. */
export async function readJobNotes(
  orgId: string,
  jobUuid: string,
  claims: readonly { remoteId: string; claimNumber: string | null }[] = []
): Promise<JobNoteEntry[]> {
  const sources = [
    { remoteId: jobUuid, claimNumber: null },
    ...claims.filter((c) => c.remoteId !== jobUuid),
  ];
  const claimOf = new Map(sources.map((c) => [c.remoteId, c.claimNumber]));

  const { data } = await supabaseAdmin
    .from("sm8_job_notes")
    .select(
      "uuid, note, create_date, action_required, action_completed_by_staff_uuid, edit_date, edit_by_staff_uuid, related_object_uuid"
    )
    .eq("org_id", orgId)
    .in(
      "related_object_uuid",
      sources.map((c) => c.remoteId)
    )
    .eq("active", 1)
    .order("create_date", { ascending: false })
    .limit(60);

  const rows = (data ?? []) as {
    uuid: string;
    note: string | null;
    create_date: string | null;
    action_required: string | null;
    action_completed_by_staff_uuid: string | null;
    edit_date: string | null;
    edit_by_staff_uuid: string | null;
    related_object_uuid: string;
  }[];
  let withText = rows.filter((r) => !!r.note?.trim());
  if (withText.length === 0) return [];

  /* OUR OWN NOTES, MIRRORED BACK, are HeyTiff's rows already (the diary
     draws those): the twin is left out, by its uuid (sm8-echo). Only where
     the deployment sends notes — before that there is no note of ours to
     echo, so a files-only deployment makes no new read. A read that fails
     shows everything: a duplicate beats a diary that won't open. */
  if (sm8NotesAllowed()) {
    const ours = await sm8Ours(
      orgId,
      withText.map((r) => r.uuid)
    );
    withText = withoutOurs(withText, (r) => r.uuid, ours);
    if (withText.length === 0) return [];
  }

  /* THE AUTHOR AFTER OUR OWN MARK DONE. ServiceM8 has no author column,
     only its last editor, and marking a flag done may make the presser that
     editor — so the note would read as the presser's, and a reply to it
     would address the wrong person. Where one of our marks went (or is
     going) and the mirror's editor is now whoever it went as, the author is
     who it was when we marked it. Only where the deployment sends notes:
     before that there is no mark of ours, and no read is added. */
  const authorOf = new Map<string, string>();
  if (sm8NotesAllowed()) {
    const flagged = withText.filter((r) => r.action_required === "1").map((r) => r.uuid);
    if (flagged.length > 0) {
      const { data: ops } = await supabaseAdmin
        .from("sm8_writes")
        .select("target_uuid, seen_edit_by, as_staff_uuid, created_at")
        .eq("org_id", orgId)
        .eq("kind", "note")
        .eq("op", "update")
        .eq("flag_done", true)
        .in("status", ["sending", "sent"])
        .in("target_uuid", flagged.slice(0, 100))
        .order("created_at", { ascending: false })
        .limit(200);
      const editorOf = new Map(withText.map((r) => [r.uuid, r.edit_by_staff_uuid]));
      for (const op of (ops ?? []) as {
        target_uuid: string | null;
        seen_edit_by: string | null;
        as_staff_uuid: string | null;
      }[]) {
        if (!op.target_uuid || !op.seen_edit_by || authorOf.has(op.target_uuid)) continue;
        const editor = editorOf.get(op.target_uuid) ?? null;
        /* the mark made its presser the editor (or hasn't said who yet) */
        if (editor !== op.seen_edit_by && (!op.as_staff_uuid || editor === op.as_staff_uuid)) {
          authorOf.set(op.target_uuid, op.seen_edit_by);
        }
      }
    }
  }

  const staff = await namesForStaff(orgId, [
    ...withText.map((r) => authorOf.get(r.uuid) ?? r.edit_by_staff_uuid),
    ...withText.map((r) => r.action_completed_by_staff_uuid),
  ]);

  return withText.map((r) => {
    const author = authorOf.get(r.uuid) ?? r.edit_by_staff_uuid ?? null;
    const who = author ? staff.get(author) : undefined;
    const completer = r.action_completed_by_staff_uuid || null;
    return {
      remoteId: r.uuid,
      text: r.note!.trim(),
      writtenOn: dateOf(r.create_date),
      writtenAt: r.create_date,
      writtenBy: who?.name ?? null,
      /* ServiceM8 sends the flag as "1"/"0" text, like every boolean it owns.
         A flag somebody marked done keeps "1" and gains a completer: it is
         answered, not open. */
      actionRequired: r.action_required === "1" && !completer,
      fromClaim: claimOf.get(r.related_object_uuid) ?? null,
      editedAt: r.edit_date ?? null,
      authorSm8Uuid: author,
      authorHandle: who?.handle ?? null,
      doneBy: completer ? (staff.get(completer)?.name ?? null) : null,
      flagged: r.action_required === "1",
      relatedUuid: r.related_object_uuid,
    };
  });
}

/** The job's line items and payments. MONEY — the caller must hold
    `workboard_money`, and this is never called without it. */
export async function readJobLedger(orgId: string, jobUuid: string): Promise<JobLedgerRead> {
  const [{ data: matRows }, { data: payRows }] = await Promise.all([
    supabaseAdmin
      .from("sm8_job_materials")
      .select(
        "uuid, name, quantity, price, displayed_amount, displayed_amount_is_tax_inclusive, sort_order"
      )
      .eq("org_id", orgId)
      .eq("job_uuid", jobUuid)
      .eq("active", 1)
      .order("sort_order", { ascending: true })
      .limit(200),
    supabaseAdmin
      .from("sm8_job_payments")
      .select("uuid, amount, method, note, actioned_by_uuid, is_deposit, timestamp")
      .eq("org_id", orgId)
      .eq("job_uuid", jobUuid)
      .eq("active", 1)
      .order("timestamp", { ascending: false })
      .limit(60),
  ]);

  const pays = (payRows ?? []) as {
    uuid: string;
    amount: string | null;
    method: string | null;
    note: string | null;
    actioned_by_uuid: string | null;
    is_deposit: number | null;
    timestamp: string | null;
  }[];

  const staff = await namesForStaff(
    orgId,
    pays.map((p) => p.actioned_by_uuid)
  );

  return {
    materials: ((matRows ?? []) as Parameters<typeof materialLineOf>[0][]).map(materialLineOf),
    payments: pays.map((p) => ({
      remoteId: p.uuid,
      amountCents: parseSm8AmountToCents(p.amount),
      method: p.method?.trim() || null,
      note: p.note?.trim() || null,
      takenOn: dateOf(p.timestamp),
      takenAt: p.timestamp,
      isDeposit: p.is_deposit === 1,
      takenBy: p.actioned_by_uuid ? staff.get(p.actioned_by_uuid)?.name ?? null : null,
    })),
  };
}

/** One staff read for a set of uuids — the same batching the detail read
    does, so a page of notes costs one query rather than one per author.
    Each person's name, with their @handle beside it (sm8-mentions' one
    rule) for a reply that addresses them. */
async function namesForStaff(
  orgId: string,
  ids: readonly (string | null)[]
): Promise<Map<string, { name: string; handle: string | null }>> {
  const wanted = [...new Set(ids.filter((id): id is string => !!id))];
  const out = new Map<string, { name: string; handle: string | null }>();
  if (wanted.length === 0) return out;
  const { data } = await supabaseAdmin
    .from("sm8_staff")
    .select("uuid, first, last")
    .eq("org_id", orgId)
    .in("uuid", wanted);
  for (const s of (data ?? []) as { uuid: string; first: string | null; last: string | null }[]) {
    const name = [s.first, s.last].filter(Boolean).join(" ").trim();
    if (name) out.set(s.uuid, { name, handle: sm8Handle(s.first, s.last) });
  }
  return out;
}

/** The sheet's read. The uuid is a CHOICE handed in by a client, so it is
    re-resolved inside this org's mirror — a foreign id finds nothing. */
export async function readMirrorJobDetail(
  orgId: string,
  remoteId: string,
  today: string,
  opts: { includeMoney?: boolean; includeDesigns?: boolean; timezone?: string | null } = {}
): Promise<MirrorJobDetail | null> {
  const includeMoney = opts.includeMoney ?? true;
  const includeDesigns = opts.includeDesigns ?? false;
  const bookingsOn = sm8BookingsAllowed();
  const base =
    "uuid, generated_job_id, status, company_uuid, job_address, geo_city, geo_state, geo_postcode, " +
    "category_uuid, queue_uuid, queue_expiry_date, queue_assigned_staff_uuid, " +
    "job_description, work_done_description, purchase_order_number, " +
    /* aliased: the money columns select quote_sent_stamp too, and a sent
       quote's DAY is the progress line's, money grant or not */
    "date, quote_date, work_order_date, completion_date, quote_sent_on:quote_sent_stamp";

  const { data } = await supabaseAdmin
    .from("sm8_jobs")
    .select(includeMoney ? `${base}, ${SM8_JOB_MONEY_COLUMNS}` : base)
    .eq("org_id", orgId)
    .eq("uuid", remoteId)
    .eq("active", 1)
    .maybeSingle();

  const job = data as (JobRow & {
    job_address: string | null;
    geo_state: string | null;
    geo_postcode: string | null;
    queue_uuid: string | null;
    queue_expiry_date: string | null;
    queue_assigned_staff_uuid: string | null;
    work_done_description: string | null;
    purchase_order_number: string | null;
    work_order_date: string | null;
    quote_sent_on: string | null;
  }) | null;
  if (!job) return null;

  /* Activities arrive WHOLE, not just the next one: the past, non-scheduled
     rows are the recorded on-site time, and the future, scheduled ones hold
     the next booking. One ordered read serves both. */
  const [
    { data: companyRow },
    { data: categoryRow },
    { data: actRows },
    { data: contactRows },
    { data: checkRows },
    { data: queueRow },
    { data: designRows },
  ] = await Promise.all([
    job.company_uuid
      ? supabaseAdmin
          .from("sm8_companies")
          .select("name")
          .eq("org_id", orgId)
          .eq("uuid", job.company_uuid)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    job.category_uuid
      ? supabaseAdmin
          .from("sm8_categories")
          .select("name, colour")
          .eq("org_id", orgId)
          .eq("uuid", job.category_uuid)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    supabaseAdmin
      .from("sm8_job_activities")
      /* each booking's uuid and edit time too, where the deployment books:
         the overlay is asked about it, and a line compares its edit time */
      .select(
        bookingsOn
          ? "uuid, start_date, end_date, staff_uuid, activity_was_scheduled, edit_date"
          : "uuid, start_date, end_date, staff_uuid, activity_was_scheduled"
      )
      .eq("org_id", orgId)
      .eq("active", 1)
      .eq("job_uuid", remoteId)
      .order("start_date", { ascending: true }),
    supabaseAdmin
      .from("sm8_job_contacts")
      .select("uuid, first, last, type, mobile, phone, email")
      .eq("org_id", orgId)
      .eq("active", 1)
      .eq("job_uuid", remoteId),
    supabaseAdmin
      .from("sm8_job_checklists")
      .select("name, item_type, section_name, sort_order, completed_timestamp, completed_by_staff_uuid")
      .eq("org_id", orgId)
      .eq("active", 1)
      .eq("job_uuid", remoteId)
      .order("sort_order", { ascending: true }),
    job.queue_uuid
      ? supabaseAdmin
          .from("sm8_queues")
          .select("name")
          .eq("org_id", orgId)
          .eq("uuid", job.queue_uuid)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    /* The other direction of the studio's job link. `sm8_job_uuid` is written
       out of the design document on every save precisely so this is an index
       hit rather than a scan of every jsonb blob in the table — see
       studio_designs_sm8_job.sql. Rides the existing Promise.all, so a reader
       with `studio` waits no longer than one without. */
    includeDesigns
      ? supabaseAdmin
          .from("studio_designs")
          .select("id, name, mode, floor_count, system_count, updated_at")
          .eq("org_id", orgId)
          .eq("sm8_job_uuid", remoteId)
          .order("updated_at", { ascending: false })
          .limit(12)
      : Promise.resolve({ data: [] }),
  ]);

  const actsRead = (actRows ?? []) as unknown as {
    uuid?: string;
    start_date: string | null;
    end_date: string | null;
    staff_uuid: string | null;
    activity_was_scheduled: number | null;
    edit_date?: string | null;
  }[];
  /* a check-in left on that someone has since fixed ends where they said (check-in-fixes) */
  const fixes = await readCheckInFixes(
    orgId,
    actsRead.filter((a) => a.activity_was_scheduled === 0 && a.uuid).map((a) => a.uuid!)
  );
  const acts = actsRead.map((a) => (a.activity_was_scheduled === 0 ? withFix(a, fixes) : a));
  const todayFloor = `${today} 00:00:00`;
  /* Only a dispatched booking may say "next on site". A recorded session
     (activity_was_scheduled=0) can share the same day — and its clock-off
     end time reads as nonsense in a booking line. */
  const mirrorNext =
    acts.find(
      (a) =>
        a.activity_was_scheduled === 1 && a.start_date !== null && a.start_date >= todayFloor
    ) ?? null;

  /* EVERY STANDING BOOKING, worked out here and nowhere else (two-way phase
     3): the mirror's scheduled bookings from today on, less the ones we took
     out, plus the ones we sent that the mirror doesn't hold yet, in start
     order — each with whether it is a leftover (isLeftover, by the account's
     clock) and the row that made it when it is ours. Only where the
     deployment books; without it `next` is the mirror's, as it always was. */
  const now = Date.now();
  /* only what the list can draw is asked about: the scheduled bookings from
     today on. The job's lines are the record read's, so no row is read for
     them here */
  const over = bookingsOn
    ? await readBookingsOver(
        orgId,
        {
          jobUuids: [remoteId],
          uuids: acts
            .filter((a) => a.activity_was_scheduled === 1 && a.uuid && a.start_date !== null && a.start_date >= todayFloor)
            .map((a) => a.uuid!),
          rows: false,
        },
        now
      )
    : null;
  const standing: { uuid: string; staffUuid: string | null; start: string; end: string | null; ourRow: string | null; bookedOn: string | null }[] = [];
  if (over) {
    const ours = await ourSentBookings(orgId, over.tenantId, remoteId);
    for (const a of acts) {
      if (a.activity_was_scheduled !== 1 || !a.uuid || a.start_date === null || a.start_date < todayFloor) continue;
      if (over.gone.has(lowUuid(a.uuid))) continue;
      standing.push({ uuid: a.uuid, staffUuid: a.staff_uuid, start: a.start_date, end: a.end_date, ourRow: ours.get(lowUuid(a.uuid)) ?? null, bookedOn: a.edit_date ? a.edit_date.slice(0, 10) : null });
    }
    const listed = new Set(standing.map((b) => lowUuid(b.uuid)));
    for (const s of over.sentNotMirrored) {
      if (lowUuid(s.jobUuid) !== lowUuid(remoteId) || s.start < todayFloor) continue;
      if (over.gone.has(lowUuid(s.uuid)) || listed.has(lowUuid(s.uuid))) continue;
      standing.push({ uuid: s.uuid, staffUuid: s.staffUuid, start: s.start, end: s.end, ourRow: s.rowId, bookedOn: null });
    }
    standing.sort((x, y) => x.start.localeCompare(y.start) || lowUuid(x.uuid).localeCompare(lowUuid(y.uuid)));
  }
  const next: { start_date: string | null; end_date: string | null; staff_uuid: string | null } | null = over
    ? standing[0]
      ? { start_date: standing[0].start, end_date: standing[0].end, staff_uuid: standing[0].staffUuid }
      : null
    : mirrorNext;

  /* The sessions, counted AND kept. The tally is what the header says; the
     per-day rows are the Visits list, which is the same read the sheet was
     already paying for and then throwing away. Two techs on one day are ONE
     visit with two names on it — that is how a job is talked about. A
     check-in left open puts its person on the day and adds no minutes to
     either figure: the story the summary is written from repeats these, and
     it must not repeat 47 hours nobody worked. */
  /* CHECK-INS PRESSED ON THE CARD count as sessions, and on a day a person
     has one, their ServiceM8 sessions on this job that day give way to it
     (lib/workboard/job-check-ins). A stint still open is counted to now. */
  const ours = await readJobCheckInSessions(orgId, remoteId, opts.timezone ?? null, new Date());
  /* why someone was there, from the phone's buttons: on the day, by person (Isaac, 28 October 2026) */
  const reasonOn = new Map<string, string>();
  for (const o of ours.sessions) if (o.reason && REASON_WORDS[o.reason]) reasonOn.set(`${o.start.slice(0, 10)}|${o.staffId}`, REASON_WORDS[o.reason]!);
  const liveOn = new Map<string, Set<string>>();
  for (const o of ours.sessions)
    if (o.live) liveOn.set(o.start.slice(0, 10), (liveOn.get(o.start.slice(0, 10)) ?? new Set()).add(o.staffId));
  const sessionsRead = countedSessions(acts, ours.sessions);

  let minutes = 0;
  let sessions = 0;
  const byDay = new Map<string, { minutes: number; crew: string[]; leftOpen: Set<string> }>();
  for (const a of sessionsRead) {
    if (a.activity_was_scheduled !== 0 || !a.start_date || !a.end_date) continue;
    const m = sm8MinutesBetween(a.start_date, a.end_date);
    if (m === null || m <= 0) continue;
    const open = sm8CheckInLeftOpen(a.start_date, a.end_date);
    if (!open) {
      minutes += m;
      sessions += 1;
    }
    const day = dateOf(a.start_date);
    if (!day) continue;
    const entry = byDay.get(day) ?? { minutes: 0, crew: [], leftOpen: new Set<string>() };
    if (open) entry.leftOpen.add(a.staff_uuid ?? "");
    else entry.minutes += m;
    entry.crew.push(a.staff_uuid ?? "");
    byDay.set(day, entry);
  }

  const checks = (checkRows ?? []) as {
    name: string | null;
    item_type: string | null;
    section_name: string | null;
    sort_order: number | null;
    completed_timestamp: string | null;
    completed_by_staff_uuid: string | null;
  }[];

  /* One staff read for every name the sheet will say — the booking's tech,
     the queue's assignee, whoever ticked each checklist item. */
  const staffIds = [
    ...new Set(
      [
        next?.staff_uuid ?? null,
        job.queue_assigned_staff_uuid,
        ...checks.map((c) => c.completed_by_staff_uuid),
        ...acts.map((a) => a.staff_uuid),
        ...standing.map((b) => b.staffUuid),
      ].filter((id): id is string => !!id)
    ),
  ];
  const staffName = new Map<string, string>();
  /* The titles ride the SAME read — one column more on a query that was
     already running, which is the whole cost of naming what a person is. */
  const staffTitle = new Map<string, string>();
  /* ...and by lower-case uuid, where the deployment books */
  const staffNameLow = new Map<string, string>();
  const staffTitleLow = new Map<string, string>();
  if (staffIds.length) {
    const { data: staffRows } = await supabaseAdmin
      .from("sm8_staff")
      .select("uuid, first, last, job_title")
      .eq("org_id", orgId)
      /* every spelling of a person where the deployment books: a booking of
         ours names them as it was pressed */
      .in("uuid", over ? [...new Set(staffIds.flatMap((u) => [u, u.toLowerCase(), u.toUpperCase()]))] : staffIds);
    for (const s of (staffRows ?? []) as {
      uuid: string;
      first: string | null;
      last: string | null;
      job_title: string | null;
    }[]) {
      const name = [s.first, s.last].filter(Boolean).join(" ").trim();
      if (name) staffName.set(s.uuid, name);
      if (name && over) staffNameLow.set(lowUuid(s.uuid), name);
      /* Live titles arrive with trailing spaces ("HVAC ", "Apprentice ") —
         trim, and an empty one is simply no title. */
      const title = s.job_title?.trim();
      if (title) staffTitle.set(s.uuid, title);
      if (title && over) staffTitleLow.set(lowUuid(s.uuid), title);
    }
  }

  const geoLine =
    [job.geo_city, job.geo_state, job.geo_postcode]
      .map((part) => part?.trim())
      .filter(Boolean)
      .join(" ") || null;

  const queueName = (queueRow as { name: string | null } | null)?.name?.trim() || null;
  const category = categoryRow as { name: string | null; colour: string | null } | null;

  return {
    remoteId: job.uuid,
    jobNumber: job.generated_job_id,
    status: job.status,
    clientName: (companyRow as { name: string | null } | null)?.name ?? null,
    description: job.job_description,
    workDone: job.work_done_description,
    address: job.job_address,
    suburb: job.geo_city,
    geoLine,
    categoryName: category?.name?.trim() || null,
    categoryColour: sm8CategoryColour(category?.colour ?? null),
    purchaseOrder: job.purchase_order_number,
    date: job.date,
    quoteDate: job.quote_date,
    quoteSentOn: job.quote_sent_on ? job.quote_sent_on.slice(0, 10) : null,
    workOrderDate: job.work_order_date,
    completionDate: job.completion_date,
    nextBooking: next?.start_date
      ? {
          start: next.start_date,
          end: next.end_date,
          staffName: next.staff_uuid ? (over ? staffNameLow.get(lowUuid(next.staff_uuid)) : staffName.get(next.staff_uuid)) ?? null : null,
          staffTitle: next.staff_uuid ? (over ? staffTitleLow.get(lowUuid(next.staff_uuid)) : staffTitle.get(next.staff_uuid)) ?? null : null,
        }
      : null,
    timeOnSite: sessions > 0 ? { minutes, sessions } : null,
    ...(() => {
      const facts = sm8DateFacts(
        {
          status: job.status,
          date: job.date,
          quoteDate: job.quote_date,
          completionDate: job.completion_date,
          nextBooking: next?.start_date ?? null,
        },
        today
      );
      return { dateOn: facts.date, dateLabel: facts.label };
    })(),
    visits: [...byDay.entries()]
      .sort((a, b) => b[0].localeCompare(a[0]))
      .map(([day, v]) => ({
        day,
        minutes: v.minutes,
        /* Two sessions by one person on one day are ONE name on the visit —
           deduped by the STAFF ID now the row carries a title as well, so a
           namesake can never collapse two people into one. */
        crew: [...new Set(v.crew.filter((id) => !!id && (staffName.has(id) || ours.names.has(id))))].map((id) => ({
          name: staffName.get(id) ?? ours.names.get(id)!,
          title: staffTitle.get(id) ?? null,
          ...(v.leftOpen.has(id) ? { leftOpen: true as const } : liveOn.get(day)?.has(id) ? { onSite: true as const } : {}),
          ...(reasonOn.has(`${day}|${id}`) ? { reason: reasonOn.get(`${day}|${id}`)! } : {}),
        })),
      })),
    queue: queueName
      ? {
          name: queueName,
          expiry: dateOf(job.queue_expiry_date),
          staffName: job.queue_assigned_staff_uuid
            ? staffName.get(job.queue_assigned_staff_uuid) ?? null
            : null,
        }
      : null,
    checklist: checks
      .filter((c) => !!c.name?.trim())
      .map((c) => {
        const done = !!c.completed_timestamp?.trim();
        return {
          name: c.name!.trim(),
          itemType: c.item_type,
          section: c.section_name?.trim() || null,
          done,
          doneOn: done ? dateOf(c.completed_timestamp) : null,
          doneAt: done ? c.completed_timestamp!.trim() : null,
          doneBy:
            done && c.completed_by_staff_uuid
              ? staffName.get(c.completed_by_staff_uuid) ?? null
              : null,
        };
      }),
    contacts: ((contactRows ?? []) as {
      uuid: string;
      first: string | null;
      last: string | null;
      type: string | null;
      mobile: string | null;
      phone: string | null;
      email: string | null;
    }[])
      .map((c) => {
        const mobile = c.mobile?.trim() || null;
        const landline = c.phone?.trim() || null;
        return {
          id: c.uuid,
          name: [c.first, c.last].filter(Boolean).join(" ").trim(),
          type: c.type,
          phone: mobile || landline,
          altPhone: mobile && landline && mobile !== landline ? landline : null,
          email: c.email?.trim() || null,
        };
      })
      .filter((c) => c.name || c.phone || c.email),
    money: includeMoney ? jobMoneyOf(job) : null,
    ...(over
      ? {
          booked: standing.map((b) => ({
            uuid: b.uuid,
            staffUuid: b.staffUuid,
            staffName: b.staffUuid ? staffNameLow.get(lowUuid(b.staffUuid)) ?? null : null,
            staffTitle: b.staffUuid ? staffTitleLow.get(lowUuid(b.staffUuid)) ?? null : null,
            start: b.start,
            end: b.end,
            ourRow: b.ourRow,
            bookedOn: b.bookedOn,
            leftover: isLeftover(
              { scheduled: 1, active: 1, start: b.start, end: b.end, staffUuid: b.staffUuid },
              job.status,
              over.zone,
              now
            ),
          })),
        }
      : {}),
    designs: ((designRows ?? []) as {
      id: string;
      name: string | null;
      mode: string | null;
      floor_count: number | null;
      system_count: number | null;
      updated_at: string;
    }[]).map((d) => ({
      id: d.id,
      /* A design is always named — `createDesign` defaults it — but the
         column is the document's copy and a blank one would render as a row
         you cannot read. */
      name: d.name?.trim() || "Untitled design",
      mode: d.mode === "plan" ? ("plan" as const) : ("blank" as const),
      floorCount: d.floor_count ?? 0,
      systemCount: d.system_count ?? 0,
      updatedAt: d.updated_at,
    })),
    timezone: opts.timezone ?? null,
  };
}

/* ── the family behind one job ── */

/** HOW MANY CARDS ServiceM8 bills this job across, itself included: the
    family's members by name, as readJobFamily finds them, and nothing of
    their money. One is a job on its own card, whose figure on the Overview
    is its own `total_invoice_amount` until something is paid, so the page
    can show it before the family's read lands (the walk of 25 October 2026:
    Money waited 20 seconds; "a figure must never be replaced by a different
    one"). Null when it can't be told. */
export async function familyCardCount(orgId: string, remoteId: string): Promise<number | null> {
  const { data: self } = await supabaseAdmin
    .from("sm8_jobs")
    .select("generated_job_id")
    .eq("org_id", orgId)
    .eq("uuid", remoteId)
    .eq("active", 1)
    .maybeSingle();
  const parts = splitJobNumber((self as { generated_job_id: string | null } | null)?.generated_job_id);
  if (!parts) return null;
  const { data, error } = await supabaseAdmin
    .from("sm8_jobs")
    .select("generated_job_id")
    .eq("org_id", orgId)
    .eq("active", 1)
    .in("generated_job_id", familyNumbersFor(parts.base));
  if (error) return null;
  return ((data ?? []) as { generated_job_id: string | null }[]).filter((r) => isFamilyMember(parts.base, r.generated_job_id)).length;
}

/** Every job row ServiceM8 cloned out of this one, read as ONE ledger.

    THE FAMILY IS ASKED FOR BY NAME, not by prefix. `ilike '15%'` would ask
    for #15, #150–#159 and every #15xx in the account — hundreds of rows — and
    a capped window over them can return without one of #15's own members in
    it, so the family would read as empty or, worse, partial. The twenty-seven
    numbers this family could wear are enumerated instead (familyNumbersFor),
    which has no window to overflow and cannot drag a longer number in.
    isFamilyMember still re-tests every row, as defence in depth.

    A HEADLESS FAMILY IS STILL A FAMILY. Live, 42 variants have no active
    parent — deleted, or never mirrored — and the derivation is built to
    tolerate it: the members it can see are the claims it speaks for.

    MONEY, so the caller must hold `workboard_money` — the same gate the
    ledger read is behind, and for the same reason. */
export async function readJobFamily(
  orgId: string,
  remoteId: string,
  today: string,
  termsDays: number | null
): Promise<FamilyMoney | null> {
  /* The NUMBER is resolved here rather than handed in: the caller holds a
     uuid the client chose, and a job number arriving from a browser would
     let someone ask for a family they aren't looking at. */
  const { data: self } = await supabaseAdmin
    .from("sm8_jobs")
    .select("generated_job_id")
    .eq("org_id", orgId)
    .eq("uuid", remoteId)
    .eq("active", 1)
    .maybeSingle();

  const parts = splitJobNumber((self as { generated_job_id: string | null } | null)?.generated_job_id);
  if (!parts) return null;

  const { data: jobRows } = await supabaseAdmin
    .from("sm8_jobs")
    .select("uuid, generated_job_id, total_invoice_amount, invoice_date, date")
    .eq("org_id", orgId)
    .eq("active", 1)
    .in("generated_job_id", familyNumbersFor(parts.base));

  const members = ((jobRows ?? []) as {
    uuid: string;
    generated_job_id: string | null;
    total_invoice_amount: string | null;
    invoice_date: string | null;
    date: string | null;
  }[]).filter((r) => isFamilyMember(parts.base, r.generated_job_id));
  if (members.length === 0) return null;

  const ids = members.map((m) => m.uuid);
  const [{ data: matRows }, { data: payRows }] = await Promise.all([
    supabaseAdmin
      .from("sm8_job_materials")
      .select("uuid, name, quantity, price, displayed_amount, displayed_amount_is_tax_inclusive, job_uuid")
      .eq("org_id", orgId)
      .eq("active", 1)
      .in("job_uuid", ids)
      .limit(MAX_FAMILY_LINES),
    supabaseAdmin
      .from("sm8_job_payments")
      .select("amount, timestamp, job_uuid")
      .eq("org_id", orgId)
      .eq("active", 1)
      .in("job_uuid", ids)
      .limit(MAX_FAMILY_PAYMENTS),
  ]);

  /* One member's lines, netted — and NULL the moment they can't honestly be
     added: an unpriced line, or two lines that disagree about tax.

     THE PARENT'S NEGATIVE ROWS STAY IN. Dropping them here would be the whole
     bug back again: "Partial invoice #2380A × −1" is what turns the parent's
     $27,960 quote into the $6,268 BALANCE, and the balance is exactly what
     the parent's claim is worth. They are hidden from the materials LIST on
     the card, which is a different question — see isPartialInvoiceLine. */
  /* A CAP THAT IS REACHED IS A NUMBER THAT IS WRONG. Live the busiest family
     holds 36 material lines and 7 payments across its members, so these walls
     sit at twenty-fold headroom — but if one is ever hit, the rows that went
     unread are money that went uncounted, and every figure below would be
     quietly short.

     THE ANSWER IS TO SAY NOTHING, not to patch the inputs. Nulling the lines
     was tried and is worse: `lines === null` means "this claim has no lines",
     which lets a PART payment stand as the claim's whole value — the exact
     misread amountOf exists to prevent. Declining outright drops the sheet
     back to the job's own labelled total, which is what it showed for two
     years and cannot be a new wrong number. */
  if ((matRows ?? []).length >= MAX_FAMILY_LINES || (payRows ?? []).length >= MAX_FAMILY_PAYMENTS) {
    return null;
  }

  /* "UNREADABLE" IS NOT "NONE". A member with an unpriced row or two rows
     disagreeing about tax is a member we cannot price; a member with no rows
     is one ServiceM8 never itemised. amountOf treats the second as "nothing
     to check a payment against" and lets the payment stand as the claim — so
     handing it the first under the same name turned a part payment into a
     claim's whole value, the very misread the cap below declines a read to
     avoid. */
  const linesByJob = new Map<string, Exclude<FamilyLines, null>>();
  /* EX GST, from each line's own ex-GST `price`: null once a line has none */
  const exByJob = new Map<string, number | null>();
  for (const raw of (matRows ?? []) as (Parameters<typeof materialLineOf>[0] & {
    job_uuid: string;
  })[]) {
    const line = materialLineOf(raw);
    const exSoFar = exByJob.get(raw.job_uuid);
    exByJob.set(
      raw.job_uuid,
      exSoFar === null || line.exLineCents == null ? null : (exSoFar ?? 0) + line.exLineCents
    );
    const soFar = linesByJob.get(raw.job_uuid);
    if (soFar === "unreadable") continue; // already so
    if (line.lineCents === null) {
      linesByJob.set(raw.job_uuid, "unreadable");
      continue;
    }
    if (soFar === undefined) {
      linesByJob.set(raw.job_uuid, { cents: line.lineCents, taxInclusive: line.taxInclusive });
      continue;
    }
    if (soFar.taxInclusive !== line.taxInclusive) {
      linesByJob.set(raw.job_uuid, "unreadable");
      continue;
    }
    linesByJob.set(raw.job_uuid, {
      cents: soFar.cents + line.lineCents,
      taxInclusive: soFar.taxInclusive,
    });
  }

  const paidByJob = new Map<string, { cents: number; lastOn: string | null }>();
  for (const p of (payRows ?? []) as {
    amount: string | null;
    timestamp: string | null;
    job_uuid: string;
  }[]) {
    const cents = parseSm8AmountToCents(p.amount);
    if (cents === null) continue;
    const day = dateOf(p.timestamp);
    const soFar = paidByJob.get(p.job_uuid);
    paidByJob.set(p.job_uuid, {
      cents: (soFar?.cents ?? 0) + cents,
      lastOn:
        day && (!soFar?.lastOn || day > soFar.lastOn) ? day : soFar?.lastOn ?? null,
    });
  }

  return deriveFamilyMoney({
    members: members.map((m) => {
      const paid = paidByJob.get(m.uuid);
      return {
        remoteId: m.uuid,
        jobNumber: m.generated_job_id,
        totalCents: parseSm8AmountToCents(m.total_invoice_amount),
        paidCents: paid?.cents ?? 0,
        lastPaidOn: paid?.lastOn ?? null,
        lines: linesByJob.get(m.uuid) ?? null,
        exCents: exByJob.get(m.uuid) ?? null,
        /* A clone carries no invoice_date of its own (14 of 478 live), and
           the day it was created IS the day the progress invoice went out. */
        raisedOn: dateOf(m.invoice_date) ?? (splitJobNumber(m.generated_job_id)?.suffix
          ? dateOf(m.date)
          : null),
      };
    }),
    today,
    termsDays,
  });
}

/* ── which card a job row opens ── */

export type JobCardTarget = {
  /** The card to open — the job itself, or the parent it is a claim of. */
  parentRemoteId: string;
  /** The claim to land on, when the row asked for was one. */
  focusRemoteId: string | null;
};

/** A ServiceM8 clone is a CLAIM, not a job, so opening #2380A opens #2380
    with that claim named in the header.

    AN ORPHAN KEEPS ITS CARD. 44 clones live have no active parent — deleted,
    or never mirrored — and they are not empty: 674 files sit on them, 92 on
    #1243A alone. There is nothing to be a claim OF, so they open as
    themselves and the family derivation already tolerates the headless shape.

    Never throws and never returns nothing: a number this can't read, or a
    parent that isn't there, both fall back to "this row opens itself", which
    is exactly today's behaviour. */
export async function resolveJobCard(orgId: string, remoteId: string): Promise<JobCardTarget> {
  const here: JobCardTarget = { parentRemoteId: remoteId, focusRemoteId: null };

  const { data: self } = await supabaseAdmin
    .from("sm8_jobs")
    .select("generated_job_id")
    .eq("org_id", orgId)
    .eq("uuid", remoteId)
    .eq("active", 1)
    .maybeSingle();

  const parts = splitJobNumber((self as { generated_job_id: string | null } | null)?.generated_job_id);
  if (!parts || parts.suffix === null) return here;

  const { data: parent } = await supabaseAdmin
    .from("sm8_jobs")
    .select("uuid")
    .eq("org_id", orgId)
    .eq("active", 1)
    .eq("generated_job_id", parts.base)
    .maybeSingle();

  const parentId = (parent as { uuid: string } | null)?.uuid;
  return parentId ? { parentRemoteId: parentId, focusRemoteId: remoteId } : here;
}

/** The job's claims, as the media read needs them — uuid and number, nothing
    else. Its own read rather than a slice of readJobFamily, because the files
    arrive on their own clock and are NOT money: a reader without
    `workboard_money` still sees the photographs of their own work. */
export async function familyMediaSources(
  orgId: string,
  remoteId: string
): Promise<MediaSource[]> {
  const { data: self } = await supabaseAdmin
    .from("sm8_jobs")
    .select("generated_job_id")
    .eq("org_id", orgId)
    .eq("uuid", remoteId)
    .eq("active", 1)
    .maybeSingle();

  const parts = splitJobNumber((self as { generated_job_id: string | null } | null)?.generated_job_id);
  if (!parts) return [];

  const { data } = await supabaseAdmin
    .from("sm8_jobs")
    .select("uuid, generated_job_id")
    .eq("org_id", orgId)
    .eq("active", 1)
    .in("generated_job_id", familyNumbersFor(parts.base));

  return ((data ?? []) as { uuid: string; generated_job_id: string | null }[])
    .filter((r) => r.uuid !== remoteId && isFamilyMember(parts.base, r.generated_job_id))
    .map((r) => ({ remoteId: r.uuid, claimNumber: r.generated_job_id }));
}

/* ── one claim, for the modal that opens on it ── */

export type ClaimDetailRead = {
  ledger: JobLedgerRead;
  notes: JobNoteEntry[];
  media: JobMediaGroupsRead;
};

/** What a progress claim knows about itself — and NOTHING the job owns.

    The modal is deliberately small: lines, money, writing, paper. The moment
    it grows a description or a visits list it has become a card again, which
    is the thing this whole slice exists to stop.

    MONEY, so the caller must hold `workboard_money`. */
export async function readClaimDetail(
  orgId: string,
  remoteId: string
): Promise<ClaimDetailRead> {
  const [ledger, notes, media] = await Promise.all([
    readJobLedger(orgId, remoteId),
    readJobNotes(orgId, remoteId),
    /* No claims handed in: this reads the claim's OWN files, which is where
       its "Partial Invoice #2380A" PDF lives — the one file the job's gallery
       deliberately left behind. */
    readJobMediaGroups(orgId, remoteId),
  ]);

  return {
    ledger: {
      /* The parent is a claim too, and its lines carry ServiceM8's netting
         rows. They are bookkeeping about the OTHER claims, so they no more
         belong in this modal than in the job's materials list. */
      materials: ledger.materials.filter((m) => !isPartialInvoiceLine(m)),
      payments: ledger.payments,
    },
    /* 406 of the 618 notes on clones are ServiceM8 announcing that it made a
       clone. The claim ledger says it better. */
    notes: notes.filter((n) => !isPartialInvoiceStubNote(n.text)),
    media,
  };
}

/* ── search, reaching past the loaded window ── */

/** The whole mirror, not just what's on screen — this is how a job finished
    six months ago is found. Deliberately literal about typed words, like the
    ledger searches: someone typing "medical" means medical. */
export async function searchAllMirrorJobs(
  orgId: string,
  query: string,
  today: string,
  opts: {
    includeMoney?: boolean;
    limit?: number;
    /** only jobs in these states: the phone's Move looks at open Work Orders
        and Quotes alone, so finished jobs never crowd them out of the limit */
    statuses?: readonly string[];
  } = {}
): Promise<AllJobsMirrorJob[]> {
  const q = query.trim();
  if (q.length < 2) return [];
  const limit = opts.limit ?? 30;
  const statuses = opts.statuses?.length ? [...opts.statuses] : null;
  const includeMoney = opts.includeMoney ?? true;
  const base =
    "uuid, generated_job_id, status, company_uuid, geo_city, category_uuid, " +
    "job_description, date, quote_date, completion_date";
  const columns = includeMoney ? `${base}, ${SM8_JOB_MONEY_COLUMNS}` : base;
  const safe = q.replace(/[%,()"\\]/g, " ").trim();
  if (!safe) return [];

  /* the jobs searched: active ones, in the states asked for, if any */
  const own = () => {
    const base = supabaseAdmin.from("sm8_jobs").select(columns).eq("org_id", orgId).eq("active", 1);
    return statuses ? base.in("status", statuses) : base;
  };

  const words = withoutStreetTypes([...new Set(safe.toLowerCase().split(/\s+/).filter(Boolean))]);
  if (words.length > 1) {
    const { rows, names } = await searchMirrorByWords(orgId, words, columns, limit, statuses);
    const folded = await foldClaimsIntoParents(orgId, rows, columns, statuses);
    return hydrateMirrorJobs(orgId, folded, today, includeMoney, names);
  }
  const word = words[0] ?? safe;

  const [{ data: byNumber }, { data: companyRows }] = await Promise.all([
    /* In number order, which puts the number typed FIRST: a prefix sorts
       before everything it starts. Unordered, "23" could hand back thirty of
       the hundred-odd jobs from 230 to 2399 and leave out job 23 itself. */
    own()
      .ilike("generated_job_id", `${word}%`)
      .order("generated_job_id", { ascending: true })
      .limit(limit),
    supabaseAdmin
      .from("sm8_companies")
      .select("uuid, name")
      .eq("org_id", orgId)
      .eq("active", 1)
      .ilike("name", `%${word}%`)
      .limit(20),
  ]);

  const companies = (companyRows ?? []) as { uuid: string; name: string | null }[];
  const [{ data: byClient }, { data: byText }] = await Promise.all([
    companies.length
      ? own()
          .in("company_uuid", companies.map((c) => c.uuid))
          .order("date", { ascending: false })
          .limit(limit)
      : Promise.resolve({ data: [] }),
    own()
      .or(`job_description.ilike.%${word}%,geo_city.ilike.%${word}%,job_address.ilike.%${word}%`)
      .order("date", { ascending: false })
      .limit(limit),
  ]);

  const seen = new Set<string>();
  const rows: JobRow[] = [];
  for (const list of [byNumber, byClient, byText]) {
    for (const r of (list ?? []) as unknown as JobRow[]) {
      if (seen.has(r.uuid)) continue;
      seen.add(r.uuid);
      rows.push(r);
    }
  }
  const found = await foldClaimsIntoParents(orgId, rows.slice(0, limit), columns, statuses);
  return hydrateMirrorJobs(
    orgId,
    found,
    today,
    includeMoney,
    new Map(companies.map((c) => [c.uuid, c.name]))
  );
}

/* ── the phone's Jobs: every job by number, and the ones opened last ──

   Isaac, 8 November 2026: "start the list in numerical order from most
   recent to earliest". ServiceM8 keeps the number as text, which sorts 999
   above 3518, so the order is the mirror's `job_number`: the digits as an
   integer, worked out by Postgres (docs/migrations/sm8_jobs_job_number.sql).
   A family's claims (3323A, 3323B) are not listed: they are the parent's card
   (Isaac, 11 November 2026: "it's showing the A and B versions of the job,
   which are just the payments. I thought it was all supposed to be compiled
   in one"). */

/** How many jobs one page of the phone's All jobs carries. */
export const JOBS_BY_NUMBER_PAGE = 50;

const MIRROR_LIST_COLUMNS =
  "uuid, generated_job_id, status, company_uuid, geo_city, category_uuid, " +
  "job_description, date, quote_date, completion_date";

/** One page of every active job, newest number first, from `from` on. */
export async function listMirrorJobsByNumber(
  orgId: string,
  today: string,
  opts: { includeMoney?: boolean; from?: number; limit?: number } = {}
): Promise<AllJobsMirrorJob[]> {
  const includeMoney = opts.includeMoney ?? true;
  const limit = Math.min(Math.max(opts.limit ?? JOBS_BY_NUMBER_PAGE, 1), 100);
  const from = Math.max(opts.from ?? 0, 0);
  const columns = includeMoney ? `${MIRROR_LIST_COLUMNS}, ${SM8_JOB_MONEY_COLUMNS}` : MIRROR_LIST_COLUMNS;
  const { data, error } = await supabaseAdmin
    .from("sm8_jobs")
    .select(columns)
    .eq("org_id", orgId)
    .eq("active", 1)
    /* a claim (2845A) is part of its parent's card, never a row of its own:
       left out here, in the query, because the phone pages by how many came */
    .not("generated_job_id", "match", CLAIM_NUMBER)
    .order("job_number", { ascending: false, nullsFirst: false })
    .order("generated_job_id", { ascending: true })
    .range(from, from + limit - 1);
  if (error) {
    console.error(`[jobs] couldn't list org ${orgId}'s jobs by number:`, error);
    return [];
  }
  return hydrateMirrorJobs(orgId, (data ?? []) as unknown as JobRow[], today, includeMoney);
}

/** The jobs named, in the order named: the phone's Recent, read fresh so a
    job's state is today's, not the day it was opened. A job gone from the
    mirror is left out. */
export async function readMirrorJobsByIds(
  orgId: string,
  ids: readonly string[],
  today: string,
  opts: { includeMoney?: boolean } = {}
): Promise<AllJobsMirrorJob[]> {
  const asked = [...new Set(ids.map((id) => id.trim()).filter(Boolean))].slice(0, 20);
  if (asked.length === 0) return [];
  const includeMoney = opts.includeMoney ?? true;
  const columns = includeMoney ? `${MIRROR_LIST_COLUMNS}, ${SM8_JOB_MONEY_COLUMNS}` : MIRROR_LIST_COLUMNS;
  const { data, error } = await supabaseAdmin
    .from("sm8_jobs")
    .select(columns)
    .eq("org_id", orgId)
    .eq("active", 1)
    .in("uuid", asked);
  if (error) {
    console.error(`[jobs] couldn't read org ${orgId}'s recent jobs:`, error);
    return [];
  }
  const byId = new Map(((data ?? []) as unknown as JobRow[]).map((r) => [lowUuid(r.uuid), r]));
  const rows = asked.map((id) => byId.get(lowUuid(id))).filter((r): r is JobRow => !!r);
  return hydrateMirrorJobs(orgId, await foldClaimsIntoParents(orgId, rows, columns), today, includeMoney);
}

/* ── a claim is its parent's card ──

   ServiceM8 bills a progress claim by cloning the job: 2845's deposit is
   2845A (job-family.ts). Found by search, the claim stood in the list as a
   job of its own beside its parent (Isaac, 11 November 2026, searching "JT
   construct": 2845A and 2845 one under the other, "which are just the
   payments. I thought it was all supposed to be compiled in one"). A claim
   found is answered by its parent, in the claim's place, once. A claim whose
   parent isn't there (deleted, never mirrored, or not in the states asked
   for) keeps its own row, as its card does (resolveJobCard). */

/** A job number that ends in a claim's letter: 2845A. */
const CLAIM_NUMBER = "[A-Z]$";

async function foldClaimsIntoParents(
  orgId: string,
  rows: JobRow[],
  columns: string,
  statuses: readonly string[] | null = null
): Promise<JobRow[]> {
  const bases = new Set<string>();
  for (const r of rows) {
    const parts = splitJobNumber(r.generated_job_id);
    if (parts?.suffix) bases.add(parts.base);
  }
  if (bases.size === 0) return rows;

  const parentOf = new Map<string, JobRow>();
  for (const r of rows) {
    const parts = splitJobNumber(r.generated_job_id);
    if (parts && parts.suffix === null && bases.has(parts.base)) parentOf.set(parts.base, r);
  }
  const missing = [...bases].filter((b) => !parentOf.has(b));
  if (missing.length) {
    let q = supabaseAdmin
      .from("sm8_jobs")
      .select(columns)
      .eq("org_id", orgId)
      .eq("active", 1)
      .in("generated_job_id", missing);
    if (statuses) q = q.in("status", [...statuses]);
    const { data, error } = await q;
    if (error) console.error(`[jobs] couldn't read org ${orgId}'s parents of claims found:`, error);
    for (const r of (data ?? []) as unknown as JobRow[]) {
      if (r.generated_job_id && bases.has(r.generated_job_id)) parentOf.set(r.generated_job_id, r);
    }
  }

  const seen = new Set<string>();
  const out: JobRow[] = [];
  for (const r of rows) {
    const parts = splitJobNumber(r.generated_job_id);
    const shown = (parts?.suffix ? parentOf.get(parts.base) : undefined) ?? r;
    if (seen.has(shown.uuid)) continue;
    seen.add(shown.uuid);
    out.push(shown);
  }
  return out;
}

/* ── the kind of street is not a word to find ──

   "7 ipsum street" found nothing: 2845 is at 7 Ipsum Rd, and every word
   typed has to land, "street" with them (Isaac, 11 November 2026). Which
   kind of street it is says nothing the number and the name don't, and is
   as often written short (St, Rd) or misremembered, so beside other words
   it is left out. Typed alone it is still looked for. */
const STREET_TYPES = new Set([
  "street", "st", "road", "rd", "avenue", "ave", "av", "lane", "ln", "drive", "dr",
  "place", "pl", "crescent", "cres", "court", "ct", "parade", "pde", "close", "cl",
  "terrace", "tce", "highway", "hwy", "boulevard", "blvd", "circuit", "cct",
  "grove", "gr", "way", "esplanade", "esp", "square", "sq",
]);

export function withoutStreetTypes(words: string[]): string[] {
  const kept = words.filter((w) => !STREET_TYPES.has(w.replace(/\.$/, "")));
  return kept.length ? kept : words;
}

/* ── several words: every one has to land ──

   "hr contracting sampleton" is a client's name and a suburb. Asked as one
   phrase it matched nothing, because no one field holds all three words: the
   name lives on the client, the suburb on the job. So each word has to land
   in SOME field — the rule the board's own box has always run
   (`matchesWords`):

   - clients are found by the words their names START with. "hr" anywhere in
     a name is forty-seven clients live; "hr" as a word is one. Every client
     whose name covers ALL the words is asked for first, apart, so a word as
     common as "pty" cannot crowd the one being named out of the pool;
   - each client's jobs are then asked for whatever words its name left
     over, in the job's own number, description and suburb — one question
     per set of words left, not one per client;
   - and the jobs are asked on their own, every word in their own fields,
     for work whose client the words don't name at all.

   A client that covers more of the words answers first. */

/** Per typed word, how many clients whose name has a word starting with it
    are read. A word common enough to pass this ("pty": 161 live) is never
    the one that names the client — the rarer words beside it do that. */
const WORD_POOL = 60;
/** How many sets of left-over words are asked about. */
const MAX_CLIENT_GROUPS = 8;

/** A name has the word when one of its words starts with it. */
const nameStartsWord = (w: string) => `name.ilike.${w}%,name.ilike.% ${w}%`;
/** The job's own fields, where a word the client's name did not cover must be:
    its number, what it is, its suburb, and its street (Isaac, 28 October
    2026: "19 fiction" found nothing, though 3260 is at 19 Fiction St). */
const jobFieldsHold = (w: string) =>
  `generated_job_id.ilike.${w}%,job_description.ilike.%${w}%,geo_city.ilike.%${w}%,job_address.ilike.%${w}%`;

async function searchMirrorByWords(
  orgId: string,
  words: string[],
  columns: string,
  limit: number,
  statuses: string[] | null = null
): Promise<{ rows: JobRow[]; names: Map<string, string | null> }> {
  const clients = () =>
    supabaseAdmin.from("sm8_companies").select("uuid, name").eq("org_id", orgId).eq("active", 1);
  let whole = clients();
  for (const w of words) whole = whole.or(nameStartsWord(w));
  const pools = await Promise.all([
    whole.limit(WORD_POOL),
    ...words.map((w) => clients().or(nameStartsWord(w)).limit(WORD_POOL)),
  ]);

  const names = new Map<string, string | null>();
  const groups = new Map<string, { left: string[]; ids: string[] }>();
  for (const { data } of pools) {
    for (const c of (data ?? []) as { uuid: string; name: string | null }[]) {
      if (names.has(c.uuid)) continue;
      names.set(c.uuid, c.name);
      const own = (c.name ?? "").toLowerCase().split(/\s+/);
      const left = words.filter((w) => !own.some((o) => o.startsWith(w)));
      if (left.length === words.length) continue;
      const key = left.join(" ");
      const group = groups.get(key) ?? { left, ids: [] };
      group.ids.push(c.uuid);
      groups.set(key, group);
    }
  }

  const jobs = (left: readonly string[], ids: string[] | null) => {
    let q = supabaseAdmin.from("sm8_jobs").select(columns).eq("org_id", orgId).eq("active", 1);
    if (statuses) q = q.in("status", statuses);
    if (ids) q = q.in("company_uuid", ids.slice(0, 200));
    for (const w of left) q = q.or(jobFieldsHold(w));
    return q.order("date", { ascending: false }).limit(limit);
  };
  const answers = await Promise.all([
    ...[...groups.values()]
      .sort((a, b) => a.left.length - b.left.length)
      .slice(0, MAX_CLIENT_GROUPS)
      .map((g) => jobs(g.left, g.ids)),
    jobs(words, null),
  ]);

  const seen = new Set<string>();
  const rows: JobRow[] = [];
  for (const { data } of answers) {
    for (const r of (data ?? []) as unknown as JobRow[]) {
      if (seen.has(r.uuid)) continue;
      seen.add(r.uuid);
      rows.push(r);
    }
  }
  return { rows: rows.slice(0, limit), names };
}

/** One job from the whole mirror, by its uuid, in the shape the board's rows
    take. This is how a link to a job past the loaded window still opens its
    card: the palette finds a job finished last year, and the board it lands
    on only ever loaded 56 days of finished work. */
export async function readMirrorJobRow(
  orgId: string,
  remoteId: string,
  today: string,
  opts: { includeMoney?: boolean } = {}
): Promise<AllJobsMirrorJob | null> {
  const includeMoney = opts.includeMoney ?? true;
  const base =
    "uuid, generated_job_id, status, company_uuid, geo_city, category_uuid, " +
    "job_description, date, quote_date, completion_date";
  const { data } = await supabaseAdmin
    .from("sm8_jobs")
    .select(includeMoney ? `${base}, ${SM8_JOB_MONEY_COLUMNS}` : base)
    .eq("org_id", orgId)
    .eq("uuid", remoteId)
    .eq("active", 1)
    .maybeSingle();
  if (!data) return null;
  const [job] = await hydrateMirrorJobs(orgId, [data as unknown as JobRow], today, includeMoney);
  return job ?? null;
}

/** WHAT ONE JOB IS TRACKED AS, for a card opened by its uuid alone. The board
    works this out from everything it loaded (all-jobs-board's
    `trackedByJob`); a door that holds only the uuid has nothing loaded, so
    without this read its card never wore the chip. The board's precedence
    holds: a project link wins over a maintenance visit. An open visit wins
    over a finished one, and the newest over the oldest. */
export async function readJobTracked(orgId: string, remoteId: string): Promise<AllJobRow["tracked"]> {
  const [{ data: links }, { data: visits }] = await Promise.all([
    supabaseAdmin
      .from("project_jobs")
      .select("project_id")
      .eq("org_id", orgId)
      .eq("provider", "servicem8")
      .eq("remote_id", remoteId)
      .limit(1),
    supabaseAdmin
      .from("maintenance_visits")
      .select("id, agreement_id, status, due_date")
      .eq("org_id", orgId)
      .eq("remote_id", remoteId)
      .order("due_date", { ascending: false })
      .limit(10),
  ]);
  const projectId = (links as { project_id: string }[] | null)?.[0]?.project_id;
  if (projectId) {
    const { data: project } = await supabaseAdmin
      .from("projects")
      .select("id, name")
      .eq("org_id", orgId)
      .eq("id", projectId)
      .maybeSingle();
    const p = project as { id: string; name: string | null } | null;
    if (p) return { kind: "project", label: p.name ?? "Project", id: p.id };
  }
  const rows = (visits ?? []) as { id: string; agreement_id: string; status: string }[];
  const visit = rows.find((v) => v.status === "upcoming" || v.status === "booked") ?? rows[0];
  if (!visit) return null;
  const { data: agreement } = await supabaseAdmin
    .from("maintenance_agreements")
    .select("client_name")
    .eq("org_id", orgId)
    .eq("id", visit.agreement_id)
    .maybeSingle();
  const label = (agreement as { client_name: string | null } | null)?.client_name ?? "Service visit";
  return { kind: "visit", label, id: visit.id };
}

/** Slim rows become board rows: the client's name, the category, the next
    booking and — for a reader who holds money — what has been paid. ONE
    DOOR for the search and the single read, so a job never reports two
    states depending on how it was reached. `nameById` carries the names a
    caller already looked up. */
async function hydrateMirrorJobs(
  orgId: string,
  found: JobRow[],
  today: string,
  includeMoney: boolean,
  nameById: Map<string, string | null> = new Map()
): Promise<AllJobsMirrorJob[]> {
  if (found.length === 0) return [];

  const missing = [
    ...new Set(
      found
        .map((r) => r.company_uuid)
        .filter((id): id is string => !!id && !nameById.has(id))
    ),
  ];
  if (missing.length) {
    const extra = await inChunks(missing, 200, async (chunk) => {
      const { data } = await supabaseAdmin
        .from("sm8_companies")
        .select("uuid, name")
        .eq("org_id", orgId)
        .in("uuid", chunk);
      return (data ?? []) as { uuid: string; name: string | null }[];
    });
    for (const c of extra) nameById.set(c.uuid, c.name);
  }

  const categoryIds = [...new Set(found.map((r) => r.category_uuid).filter(Boolean) as string[])];
  const cats = await inChunks(categoryIds, 200, async (chunk) => {
    const { data } = await supabaseAdmin
      .from("sm8_categories")
      .select("uuid, name, colour")
      .eq("org_id", orgId)
      .in("uuid", chunk);
    return (data ?? []) as { uuid: string; name: string | null; colour: string | null }[];
  });
  const catById = new Map(
    cats.map((c) => [c.uuid, { name: c.name?.trim() || null, colour: sm8CategoryColour(c.colour) }])
  );

  const { data: actRows } = await supabaseAdmin
    .from("sm8_job_activities")
    .select(sm8BookingsAllowed() ? "uuid, job_uuid, start_date" : "job_uuid, start_date")
    .eq("org_id", orgId)
    .eq("active", 1)
    .eq("activity_was_scheduled", 1)
    .in("job_uuid", found.map((r) => r.uuid))
    .gte("start_date", `${today} 00:00:00`)
    .order("start_date", { ascending: true });
  const nextBooking = await nextBookingOf(
    orgId,
    found.map((r) => r.uuid),
    (actRows ?? []) as unknown as { uuid?: string; job_uuid: string; start_date: string | null }[],
    today,
    { jobUuids: found.map((r) => r.uuid) }
  );

  /* Payments here too, or the same job would report a different collection
     state depending on whether it was scrolled to or searched for. */
  const paidByJob = new Map<string, number>();
  if (includeMoney) {
    const { data: payRows } = await supabaseAdmin
      .from("sm8_job_payments")
      .select("job_uuid, amount")
      .eq("org_id", orgId)
      .eq("active", 1)
      .in("job_uuid", found.map((r) => r.uuid));
    for (const p of (payRows ?? []) as { job_uuid: string; amount: string | null }[]) {
      const cents = parseSm8AmountToCents(p.amount);
      if (cents === null) continue;
      paidByJob.set(p.job_uuid, (paidByJob.get(p.job_uuid) ?? 0) + cents);
    }
  }

  return found.map((r) => ({
    remoteId: r.uuid,
    jobNumber: r.generated_job_id,
    status: r.status,
    clientName: r.company_uuid ? nameById.get(r.company_uuid) ?? null : null,
    description: oneLine(r.job_description),
    suburb: r.geo_city,
    categoryName: r.category_uuid ? catById.get(r.category_uuid)?.name ?? null : null,
    categoryColour: r.category_uuid ? catById.get(r.category_uuid)?.colour ?? null : null,
    date: r.date,
    quoteDate: r.quote_date,
    completionDate: r.completion_date,
    nextBooking: nextBooking.get(r.uuid) ?? null,
    money: includeMoney ? jobMoneyOf(r) : null,
    paidCents: includeMoney ? paidByJob.get(r.uuid) ?? 0 : 0,
  }));
}
