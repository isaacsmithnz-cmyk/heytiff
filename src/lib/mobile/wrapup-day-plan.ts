import { createHash } from "node:crypto";

import { qtyOf, unitOf } from "./used-plan";
import { ANSWERS, REASONS, WAITING, endingWords, type Answer, type Detail, type Reason, type ToOrderKept, type Waiting } from "./visit-ending-plan";

/* THE WRAP-UP, ONE SCREEN FOR THE DAY (Isaac, 18 December 2026: "Yes, build
   it", boards S7 to S11 of https://claude.ai/artifact/Jb8CygWnZxu15SwQwa6LUc):
   a card per job the person was on that day, checked in to in HeyTiff or in
   ServiceM8, filled from what Tiff heard in their notes; one Send for the
   lot. What the send may say, and how it's said. Pure. */

export const DAY = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f-]{36}$/i;
const MOST_JOBS = 30;
const MOST_LINES = 60;

export type WrapEnding = { answer: Answer; waiting?: Waiting; reason?: Reason };
export type SendUsed = { name: string; qty: number; unit: string | null; supplierKey: string | null; code: string | null; words: string };
export type SendOrder = { what: string; words: string; items: string[] };
export type SendJob = { jobUuid: string; ending: WrapEnding | null; used: SendUsed[]; toOrder: SendOrder[]; words: string };
/** `whole`: the whole day, which settles it; false for one job wrapped up on its own (the job page's), which doesn't */
export type WrapSend = { on: string; jobs: SendJob[]; whole: boolean };

const str = (v: unknown, n: number) => (typeof v === "string" ? v.trim().slice(0, n) : "");
const oneOf = <T extends string>(list: readonly T[], v: unknown): T | undefined => ((list as readonly unknown[]).includes(v) ? (v as T) : undefined);

/** The phone's ending: one of the four, with what it's waiting on or why it can't go ahead where said; null when
    none was chosen, or it isn't one. */
export function wrapEndingOf(raw: unknown): WrapEnding | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const answer = oneOf(ANSWERS, r.answer);
  if (!answer) return null;
  const out: WrapEnding = { answer };
  const waiting = answer === "coming_back" ? oneOf(WAITING, r.waiting) : undefined;
  const reason = answer === "cant" ? oneOf(REASONS, r.reason) : undefined;
  if (waiting) out.waiting = waiting;
  if (reason) out.reason = reason;
  return out;
}

/** The whole day's send as the phone made it, or null when any of it isn't one. */
export function sendOf(raw: unknown): WrapSend | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const on = typeof r.on === "string" && DAY.test(r.on) && !Number.isNaN(Date.parse(`${r.on}T12:00:00Z`)) ? r.on : null;
  if (!on || !Array.isArray(r.jobs) || r.jobs.length > MOST_JOBS) return null;
  const jobs: SendJob[] = [];
  const seen = new Set<string>();
  for (const raw of r.jobs) {
    const j = raw as Record<string, unknown> | null;
    const jobUuid = str(j?.jobUuid, 64);
    if (!j || !UUID.test(jobUuid) || seen.has(jobUuid.toLowerCase())) return null;
    seen.add(jobUuid.toLowerCase());
    const used: SendUsed[] = [];
    for (const u of (Array.isArray(j.used) ? j.used : []).slice(0, MOST_LINES) as Record<string, unknown>[]) {
      const name = str(u?.name, 200);
      const qty = qtyOf(u?.qty);
      if (!name || qty === null) return null;
      const supplierKey = str(u.supplierKey, 120) || null;
      const code = supplierKey ? str(u.code, 120) || null : null;
      used.push({ name, qty, unit: unitOf(u.unit), supplierKey: code ? supplierKey : null, code, words: str(u.words, 2000) });
    }
    const toOrder: SendOrder[] = [];
    for (const o of (Array.isArray(j.toOrder) ? j.toOrder : []).slice(0, MOST_LINES) as Record<string, unknown>[]) {
      const words = str(o?.words, 4000);
      if (!words) return null;
      const items = (Array.isArray(o.items) ? o.items : []).map((i) => str(i, 120)).filter(Boolean).slice(0, 60);
      toOrder.push({ what: str(o.what, 200) || words.slice(0, 200), words, items });
    }
    jobs.push({ jobUuid, ending: wrapEndingOf(j.ending), used, toOrder, words: str(j.words, 4000) });
  }
  return { on, jobs, whole: r.whole !== false };
}

/** The ending as visit_endings keeps it: its detail, with what's to order beside whoever else's is there that day
    (each person's own, put again, takes the place of their last), and, waiting on parts, the parts as the office's
    Parts on order list reads them. The office's own marks are kept by the caller (keptFromBefore). */
export function endingDetail(before: unknown, e: WrapEnding, staff: string | null, by: string | null, orders: readonly SendOrder[]): Detail {
  const b = (before && typeof before === "object" ? before : {}) as Record<string, unknown>;
  const theirs = (Array.isArray(b.toOrder) ? (b.toOrder as ToOrderKept[]) : []).filter((o) => o && typeof o.words === "string" && o.staff !== staff);
  const mine: ToOrderKept[] = orders.map((o) => ({ staff, by, what: o.what, words: o.words, items: o.items }));
  const toOrder = [...theirs, ...mine];
  const detail: Detail = {};
  if (e.waiting) detail.waiting = e.waiting;
  if (e.reason) detail.reason = e.reason;
  if (toOrder.length) {
    detail.toOrder = toOrder;
    if (e.answer === "coming_back" && e.waiting === "parts") detail.needed = toOrder.map((o) => o.words).join("; ");
  }
  return detail;
}

/** "Coming back, waiting on parts", "Finished", "Can’t go ahead, unsafe": the line's last part. The parts themselves
    aren't in it: the person's own words for them are on the job already. */
export function endingLine(e: WrapEnding): string {
  return endingWords({ answer: e.answer, detail: { ...(e.waiting ? { waiting: e.waiting } : {}), ...(e.reason ? { reason: e.reason } : {}) }, charge: { kind: "job" } });
}

/** ServiceM8's one line for the job: "Sam, 7:52 to 3:00 · 6 photos · Coming back, waiting on parts"; then the
    person's "Anything to add?" words, as they wrote them, under it. */
export function wrapNote(head: string, photos: number, ending: WrapEnding | null, words: string): string {
  const line = [head, photos ? `${photos} photo${photos === 1 ? "" : "s"}` : null, ending ? endingLine(ending) : null].filter(Boolean).join(" · ");
  return words.trim() ? `${line}\n\n${words.trim()}` : line;
}

/** A wrap-up's own note, this one's or an older one's, by its first line ("Sam, 7:52 to 3:00 · …"): never read
    again as something the person said on the job. */
export function isWrapNote(text: string, name: string | null): boolean {
  const first = (text.split("\n")[0] ?? "").trim();
  const times = /^\d{1,2}:\d{2} to \d{1,2}:\d{2}(, \d{1,2}:\d{2} to \d{1,2}:\d{2})*( · |\.?$)/;
  if (name && first.startsWith(`${name}, `)) return times.test(first.slice(name.length + 2));
  return times.test(first);
}

/** The pen's id for a person's wrap-up of a job on a day: the same every send, so a send twice is one note. */
export function wrapPenId(orgId: string, userId: string, jobUuid: string, day: string): string {
  const h = createHash("sha256").update(`wrapup:${orgId}:${userId}:${jobUuid.toLowerCase()}:${day}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/** What's in a person's notes on a job, as a fingerprint: a kept read stands while it's the same. */
export function notesPrint(notes: readonly { at: string; text: string }[]): string {
  return createHash("sha256").update(JSON.stringify(notes.map((n) => [n.at, n.text]))).digest("hex").slice(0, 32);
}

export type Span = { from: string; until: string };

/** The person's own check-ins in ServiceM8 that day, by job, for the jobs HeyTiff has no time on: their stretches,
    earliest first. A stretch with no end yet is to its start. `at` turns ServiceM8's wall clock into an instant. Pure. */
export function sm8Spans(
  acts: readonly { job_uuid: string; start_date: string; end_date: string | null }[],
  known: ReadonlySet<string>,
  at: (stamp: string, which: "earliest" | "latest") => number | null
): Map<string, { jobUuid: string; spans: Span[] }> {
  const out = new Map<string, { jobUuid: string; spans: Span[] }>();
  const sorted = [...acts].sort((a, b) => a.start_date.localeCompare(b.start_date));
  for (const a of sorted) {
    const k = a.job_uuid.toLowerCase();
    if (known.has(k)) continue;
    const from = at(a.start_date, "earliest");
    const until = at(a.end_date ?? a.start_date, "latest");
    if (from === null || until === null || until < from) continue;
    const span = { from: new Date(from).toISOString(), until: new Date(until).toISOString() };
    const had = out.get(k);
    if (had) had.spans.push(span);
    else out.set(k, { jobUuid: a.job_uuid, spans: [span] });
  }
  return out;
}
