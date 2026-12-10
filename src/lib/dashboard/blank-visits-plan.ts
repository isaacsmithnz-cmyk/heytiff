/* SITE VISITS WITH NO INFORMATION, decided (lib/dashboard/blank-visits reads).

   A visit the office can't see anything of is a visit nobody can quote,
   invoice or come back to with confidence, so Home lists every one of the
   last fortnight's (to yesterday) that left nothing behind: no notes, no
   photos and/or no outcome. One row a person a job a day, because a crew of
   two on one job are asked separately; the outcome is the job's for the day
   (visit_endings keeps one answer a job a day), so it is missing for both.

   WHAT COUNTS AS LEFT BEHIND runs from the visit's day until that person's
   next visit to the same job, not only the day itself. Asked to fill a
   visit in, the person does it later, and that has to clear the row; a
   later visit's notes are that visit's, so they stop at its start.

   Times are ServiceM8's wall clock in the account's zone ("2026-12-07
   08:30:00"), the reader having turned HeyTiff's own instants into the
   same, so they compare as text. Pure. */

export type Missing = "notes" | "photos" | "outcome";

export type BlankVisit = {
  jobUuid: string;
  staffId: string;
  /** first name */
  first: string;
  /** YYYY-MM-DD */
  day: string;
  missing: Missing[];
};

/** A booking a known person was on. `end` null reads as `start`. */
export type PlanVisit = { jobUuid: string; staffId: string; first: string; start: string; end: string | null };
/** Something a person left on a job, at a wall-clock time. */
export type PlanTrace = { jobUuid: string; staffId: string; at: string; kind: "notes" | "photos" };
/** A job's day with an outcome said. */
export type PlanEnding = { jobUuid: string; day: string };

/** How many days back the list reaches, yesterday being the first. */
export const BACK_DAYS = 14;

const ORDER: readonly Missing[] = ["notes", "photos", "outcome"];
const DAY = /^\d{4}-\d{2}-\d{2}/;
const low = (s: string) => s.trim().toLowerCase();

/** A day `by` days on (or back) from an ISO day. */
export const shiftDay = (day: string, by: number) => new Date(Date.parse(`${day}T00:00:00Z`) + by * 86_400_000).toISOString().slice(0, 10);

/** The fortnight's visits that left something missing, newest day first. */
export function blankVisits(input: {
  today: string;
  visits: readonly PlanVisit[];
  traces: readonly PlanTrace[];
  endings: readonly PlanEnding[];
}): BlankVisit[] {
  const { today } = input;
  const from = shiftDay(today, -BACK_DAYS);
  const midnight = `${today} 00:00:00`;

  /* each person's visits to each job, every start, for where a visit's record stops */
  const starts = new Map<string, string[]>();
  for (const v of input.visits) {
    if (!DAY.test(v.start)) continue;
    const k = `${low(v.jobUuid)}|${v.staffId}`;
    starts.set(k, [...(starts.get(k) ?? []), v.start]);
  }

  /* one candidate a person a job a day: a fortnight's day, and over by today */
  const picked = new Map<string, PlanVisit & { day: string }>();
  for (const v of input.visits) {
    if (!DAY.test(v.start)) continue;
    const day = v.start.slice(0, 10);
    if (day < from || day >= today || (v.end ?? v.start) > midnight) continue;
    const k = `${low(v.jobUuid)}|${v.staffId}|${day}`;
    if (!picked.has(k)) picked.set(k, { ...v, day });
  }

  const traces = new Map<string, PlanTrace[]>();
  for (const t of input.traces) {
    const k = `${low(t.jobUuid)}|${t.staffId}`;
    traces.set(k, [...(traces.get(k) ?? []), t]);
  }
  const ended = new Set(input.endings.map((e) => `${low(e.jobUuid)}|${e.day.slice(0, 10)}`));

  const out: BlankVisit[] = [];
  for (const v of picked.values()) {
    const k = `${low(v.jobUuid)}|${v.staffId}`;
    const until = (starts.get(k) ?? []).filter((s) => s.slice(0, 10) > v.day).sort()[0] ?? null;
    const left = (traces.get(k) ?? []).filter((t) => t.at >= `${v.day} 00:00:00` && (until === null || t.at < until));
    const missing = ORDER.filter((m) => (m === "outcome" ? !ended.has(`${low(v.jobUuid)}|${v.day}`) : !left.some((t) => t.kind === m)));
    if (missing.length) out.push({ jobUuid: v.jobUuid, staffId: v.staffId, first: v.first, day: v.day, missing });
  }
  return out.sort((a, b) => b.day.localeCompare(a.day) || a.first.localeCompare(b.first) || a.jobUuid.localeCompare(b.jobUuid));
}

/** "a", "a and b", "a, b and c". */
const listed = (words: readonly string[]) => (words.length < 2 ? (words[0] ?? "") : `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`);
const inOrder = (missing: readonly Missing[]) => ORDER.filter((m) => missing.includes(m));

/** What the row says is missing: "no notes and no photos", "no outcome", "no notes, no photos and no outcome". */
export function missingWords(missing: readonly Missing[]): string {
  return listed(inOrder(missing).map((m) => `no ${m}`));
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "Mon 7 Dec" for "2026-12-07". */
export function dayWords(day: string): string {
  const d = new Date(`${day.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return day;
  return `${WEEKDAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}

/** The task a person is asked with: "Fill in your visit to 3566 on Mon 7 Dec: notes and photos". */
export function fillInTitle(number: string | null, day: string, missing: readonly Missing[]): string {
  const to = number?.trim() ? ` to ${number.trim()}` : "";
  const what = listed(inOrder(missing));
  return `Fill in your visit${to} on ${dayWords(day)}${what ? `: ${what}` : ""}`;
}
