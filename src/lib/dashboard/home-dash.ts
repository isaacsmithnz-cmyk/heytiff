import "server-only";

import { auth0 } from "@/lib/auth0";
import { getCapabilities } from "@/lib/permissions-server";
import { supabaseAdmin } from "@/lib/supabase-server";
import { staffProfileIdFor } from "@/lib/fleet/query";
import { readOfficeLists } from "@/lib/mobile/office-lists";
import { todayOf } from "@/lib/mobile/used";
import { freshenSm8AfterResponse } from "@/lib/integrations/sm8-freshness";
import { dayExtras } from "./event-mobile";
import { birthdayLines } from "./home-today";
import { dashJobs, type DashJob } from "./dash-jobs";
import { readAcceptedToBook } from "./accepted-to-book";
import { readBlankVisits } from "./blank-visits";
import { missingWords } from "./blank-visits-plan";
import { readHomeApprovals, type HomeApprovals } from "./home-approvals";
import { readQuotesWon } from "./quotes-won";
import { loadJobsList } from "@/lib/workboard/jobs-list-query";
import type { JobsListRow } from "@/lib/workboard/jobs-list";
import { plusDays } from "@/lib/workboard/dates";

/* HOME, THE DASHBOARD, READ (Isaac, 10 December 2026, "Yes, build it" to
   the HeyTiff Home mock, https://claude.ai/artifact/TUJMwUrhpqMa3EoqDZ1Pi5):
   four figures, the work as lists, approvals down the right. The money card
   reads Xero on its own (money-server), so Home never waits on Xero.

   EVERY LIST IS HEYTIFF'S OWN (Isaac, 1 December 2026: "only take
   information from tiff regarding booking/rebooking sm8 info will be
   inaacurate", "it will say like 500 jobs to book"):
   - Quotes waiting and Quotes to do, Return visits and Completed: the
     office's lists from how each visit ended (lib/mobile/office-lists), the
     phone's Today's own.
   - Initial bookings: quotes accepted in HeyTiff with no visit since
     (accepted-to-book).
   - Site visits with no information: visits done with no notes, photos or
     outcome left (blank-visits).
   ServiceM8's mirror only names each job (dash-jobs).

   WHO SEES IT. Whoever runs the board (`workboard_manage`); everyone else
   keeps the Home they had. Dollars need `workboard_money`, the money card
   `workboard_money` or `financials` (as Reports), Approvals `approvals`,
   asking someone to fill in a visit `team`. */

export type DashRow = {
  key: string;
  jobUuid: string;
  /** the visit's day, YYYY-MM-DD, where the row is a visit's */
  day: string;
  number: string | null;
  hue: DashJob["hue"];
  /** first line: the client or the suburb, and the value where money shows */
  title: string;
  /** second line, as the phone's lists say it */
  sub: string;
  days: number;
  tone: "late" | "getting" | null;
  value: number | null;
  hours?: number | null;
  /** Site visits: whose visit, to ask */
  staffId?: string;
  first?: string;
  /** Quotes won: still to book (its row in Accepted to book), or finished */
  toBook?: boolean;
  done?: boolean;
};

export type HomeDash = {
  today: string;
  birthdays: string[];
  can: { money: boolean; finance: boolean; approvals: boolean; team: boolean };
  waiting: DashRow[];
  toQuote: DashRow[];
  /** quotes won in the last 30 days, newest first */
  won: DashRow[];
  initial: DashRow[];
  returns: DashRow[];
  done: DashRow[];
  blank: DashRow[];
  approvals: HomeApprovals | null;
  /** the profit the business's rate aims for, per cent (the Rate Calculator's) */
  target: number;
};

/** True when the viewer gets the dashboard rather than the Home they had. */
export async function seesDashboard(): Promise<boolean> {
  return (await getCapabilities()).has("workboard_manage");
}

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
export const dayWords = (day: string) => {
  const d = new Date(`${day}T00:00:00Z`);
  return `${DOW[d.getUTCDay()]} ${d.getUTCDate()} ${MON[d.getUTCMonth()]}`;
};
const money = (v: number) => `$${Math.round(v).toLocaleString("en-AU")}`;
const between = (a: string, b: string) => Math.max(0, Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000));
const tone = (days: number): DashRow["tone"] => (days > 14 ? "late" : days > 7 ? "getting" : null);

/** Which of these ServiceM8 jobs were changed in ServiceM8 on or after
    `since` (YYYY-MM-DD), lower-cased: someone is still at it. */
async function touchedSince(orgId: string, uuids: readonly string[], since: string): Promise<Set<string>> {
  const out = new Set<string>();
  for (let i = 0; i < uuids.length; i += 100) {
    const part = uuids.slice(i, i + 100);
    const { data, error } = await supabaseAdmin
      .from("sm8_jobs")
      .select("uuid, edit_date")
      .eq("org_id", orgId)
      .in("uuid", [...part, ...part.map((u) => u.toLowerCase())])
      .gte("edit_date", since);
    if (error) throw new Error(error.message);
    for (const r of (data ?? []) as { uuid: string; edit_date: string | null }[]) if (r.edit_date && !r.edit_date.startsWith("0000")) out.add(r.uuid.toLowerCase());
  }
  return out;
}

async function profitTarget(orgId: string): Promise<number> {
  const { data } = await supabaseAdmin.from("rate_calc_state").select("state").eq("org_id", orgId).maybeSingle();
  const m = Number((data?.state as { profit?: { margin?: unknown } } | null)?.profit?.margin);
  return Number.isFinite(m) && m > 0 && m < 100 ? m : 20;
}

export async function loadHomeDash(): Promise<{ orgId: string; dash: HomeDash } | null> {
  const session = await auth0.getSession();
  const orgId = session?.orgId as string | undefined;
  const userId = session?.user?.sub as string | undefined;
  if (!orgId || !userId) return null;
  freshenSm8AfterResponse(orgId);

  const [caps, me, today] = await Promise.all([getCapabilities(), staffProfileIdFor(orgId, userId).catch(() => null), todayOf(orgId)]);
  const can = {
    money: caps.has("workboard_money"),
    finance: caps.has("workboard_money") || caps.has("financials"),
    approvals: caps.has("approvals"),
    team: caps.has("team"),
  };

  const [jobsList, lists, accepted, blank, approvals, extras, target, wonRead] = await Promise.all([
    loadJobsList().catch(() => null),
    readOfficeLists(orgId).catch(() => []),
    readAcceptedToBook(orgId, today).catch(() => []),
    readBlankVisits(orgId, today).catch(() => []),
    can.approvals ? readHomeApprovals(orgId, me).catch(() => null) : Promise.resolve(null),
    dayExtras(orgId, me, today).catch(() => ({ events: [], birthdays: [] })),
    profitTarget(orgId).catch(() => 20),
    readQuotesWon(orgId, today).catch(() => []),
  ]);

  const rowsOf = (name: string) => lists.find((l) => l.list === name)?.rows ?? [];
  const jobs = await dashJobs(orgId, [
    ...lists.flatMap((l) => l.rows.map((r) => r.jobUuid)),
    ...accepted.map((a) => a.jobUuid),
    ...blank.map((b) => b.jobUuid),
    ...wonRead.map((w) => w.jobUuid),
  ]);
  const job = (uuid: string) => jobs.get(uuid.toLowerCase());
  const place = (j: DashJob | undefined) => j?.client || j?.suburb || "A job";
  const titled = (j: DashJob | undefined, value: number | null) => (can.money && value ? `${place(j)}, ${money(value)}` : place(j));
  /* the phone's second line, its value taken out where money doesn't show */
  const subOf = (sub: string) => (can.money ? sub : sub.replace(/,?\s*(as quoted, )?\$[\d,]+(\.\d+)?/g, "").replace(/^,\s*/, ""));

  const office = (name: string, value: (j: DashJob | undefined) => number | null): DashRow[] =>
    rowsOf(name)
      .filter((r) => job(r.jobUuid))
      .map((r) => {
        const j = job(r.jobUuid);
        const v = value(j);
        return {
          key: `${name}:${r.jobUuid}:${r.day}`,
          jobUuid: r.jobUuid,
          day: r.day,
          number: j?.number ?? null,
          hue: j?.hue ?? "grey",
          title: titled(j, v),
          sub: subOf(r.sub.replace(/^\$[\d,.]+, /, "")),
          days: r.days,
          tone: r.tone,
          value: v,
        };
      });

  /* THE QUOTES ARE THE JOBS PAGE'S (Isaac, 10 December 2026, on the first
     build, which read them from how the phone's visits ended and so showed
     one to write and none sent: "Even the quotes section, it's got one to
     quote, like it literally hasn't got anything right"). Quotes to do is
     Jobs ▸ Quotes' Quote to write and Ready to send; Quotes waiting is the
     rest of it sent in the last six months, as Jobs ▸ Quotes says each is
     up to. The value is the Jobs page's, ServiceM8's total. */
  const ID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
  const TO_DO = new Set(["Quote to write", "Ready to send"]);
  const LATE = new Set(["Going cold", "Follow up again"]);
  const fromJobs = (list: string, r: JobsListRow): DashRow[] => {
    const id = ID.exec(r.key)?.[0] ?? ID.exec(r.href)?.[0];
    if (!id) return [];
    const v = can.money && r.valueCents != null ? r.valueCents / 100 : null;
    const days = r.on ? between(r.on, today) : 0;
    return [
      {
        key: `${list}:${id}`,
        jobUuid: id,
        day: r.on ?? today,
        number: r.number,
        hue: r.hue,
        title: r.client,
        sub: [TO_DO.has(r.state) ? r.state : null, r.next, r.kind, r.site].filter(Boolean).join(", "),
        days,
        tone: LATE.has(r.state) ? "late" : r.tone === "look" ? "getting" : TO_DO.has(r.state) ? tone(days) : null,
        value: v,
      },
    ];
  };
  /* THE CUTOFF (Isaac, 10 December 2026: "keep it to the last 60 days ...
     set the cutoff date so that anything after that date is valid. Anything
     before that date you can decide for us"). On that day every quote raised
     or sent from the week of 9 November had been touched in ServiceM8 in
     the last 30 days, most made in Tiff; before it, almost none had. So a
     quote shows when it was raised or sent on or after 9 November 2026 and
     in the last 60 days; one older shows only while someone is still at it,
     touched in ServiceM8 in the last 30 days. The rest stay on Jobs ▸ Quotes. */
  const CUTOFF = "2026-11-09";
  const WINDOW_DAYS = 60;
  const ALIVE_DAYS = 30;
  const from = [CUTOFF, plusDays(today, -WINDOW_DAYS)].sort().at(-1)!;
  const allQuotes = (jobsList?.rows ?? []).filter((r) => r.views.includes("quotes") && r.state !== "Over 6 months");
  const older = allQuotes.filter((r) => !r.on || r.on < from).flatMap((r) => ID.exec(r.key)?.[0] ?? []);
  const alive = await touchedSince(orgId, older, plusDays(today, -ALIVE_DAYS)).catch(() => new Set<string>());
  const quoteRows = allQuotes.filter((r) => (r.on && r.on >= from) || alive.has((ID.exec(r.key)?.[0] ?? "").toLowerCase()));

  /* ACCEPTED TO BOOK, the Jobs page's To book won in the last 30 days
     (Isaac, 10 December 2026, "Won in last 30 days", over only the quotes
     accepted in Tiff, which were 2): a work order with no day, won when
     ServiceM8 made it one. Its hours are the quoted labour of the option
     taken where the quote was accepted in Tiff. */
  const WON_DAYS = 30;
  const hoursOf = new Map(accepted.map((a) => [a.jobUuid.toLowerCase(), a.labourHours]));
  const wonRows: DashRow[] = (jobsList?.rows ?? [])
    .filter((r) => r.views.includes("to-book") && r.next.startsWith("Won") && r.on && between(r.on, today) <= WON_DAYS)
    .flatMap((r) =>
      fromJobs("initial", r).map((d) => ({
        ...d,
        sub: [r.next, r.kind, r.site].filter(Boolean).join(", "),
        tone: tone(d.days),
        hours: hoursOf.get(d.jobUuid.toLowerCase()) ?? null,
      }))
    );

  /* QUOTES WON (Isaac, 11 December 2026: "shows jobs that we've just won.
     They must have been a quote first to have won it. Work orders don't
     really count."): won in the last 30 days and a quote first
     (lib/dashboard/quotes-won-plan). One the Jobs page still has To book
     says Book, with its quoted labour where it was accepted in Tiff. */
  const toBook = new Set(
    (jobsList?.rows ?? []).filter((r) => r.views.includes("to-book")).flatMap((r) => (ID.exec(r.key)?.[0] ?? ID.exec(r.href)?.[0] ?? "").toLowerCase() || []),
  );
  const won: DashRow[] = wonRead
    .filter((w) => job(w.jobUuid))
    .map((w) => {
      const j = job(w.jobUuid);
      const v = can.money ? (j?.total ?? null) : null;
      return {
        key: `won:${w.jobUuid}`,
        jobUuid: w.jobUuid,
        day: w.wonOn,
        number: j?.number ?? null,
        hue: j?.hue ?? "grey",
        title: titled(j, v),
        sub: [`Won ${dayWords(w.wonOn)}`, w.sentOn ? `quote sent ${dayWords(w.sentOn)}` : "quoted in Tiff"].join(", "),
        days: between(w.wonOn, today),
        tone: null,
        value: v,
        toBook: toBook.has(w.jobUuid.toLowerCase()),
        hours: hoursOf.get(w.jobUuid.toLowerCase()) ?? null,
        done: w.done,
      };
    });

  const dash: HomeDash = {
    today,
    birthdays: birthdayLines(extras.birthdays),
    can,
    waiting: quoteRows.filter((r) => !TO_DO.has(r.state)).flatMap((r) => fromJobs("waiting", r)),
    toQuote: quoteRows.filter((r) => TO_DO.has(r.state)).flatMap((r) => fromJobs("toQuote", r)),
    won,
    initial: wonRows,
    returns: office("book", () => null),
    done: office("ready", (j) => j?.total ?? null),
    blank: blank
      .filter((b) => job(b.jobUuid))
      .map((b) => {
        const j = job(b.jobUuid);
        return {
          key: `blank:${b.jobUuid}:${b.staffId}:${b.day}`,
          jobUuid: b.jobUuid,
          day: b.day,
          number: j?.number ?? null,
          hue: j?.hue ?? "grey",
          title: `${place(j)}, ${b.first}`,
          sub: `${dayWords(b.day)}, ${missingWords(b.missing)}`,
          days: between(b.day, today),
          tone: null,
          value: null,
          staffId: b.staffId,
          first: b.first,
        };
      }),
    approvals,
    target,
  };
  return { orgId, dash };
}
