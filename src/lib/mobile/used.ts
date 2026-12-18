import "server-only";

import { supabaseAdmin } from "@/lib/supabase-server";
import { staffProfileIdFor } from "@/lib/fleet/query";
import { bookingZone } from "@/lib/integrations/sm8-booking-zone";
import { localNow } from "@/lib/integrations/sm8-booking-plan";
import { readLines } from "@/lib/quotes/lines-server";
import { byHandOf } from "@/lib/quotes/lines-job";
import { engineOf } from "@/lib/quotes/lines";
import type { MobileCtx } from "./auth";
import { quotedItems, quoteWon, takenOptions, type QuotedItem, type Sm8OptionLine } from "./used-quoted";
import {
  amount,
  askOf,
  changeFrom,
  dayAllowed,
  keyOf,
  keyOfRow,
  peopleOf,
  planAdd,
  settle,
  stepsOf,
  tripsOf,
  viewOf,
  type Ask,
  type Choice,
  type Ready,
  type Settle,
  type Step,
  type UsedLine,
  type UsedRow,
  type UsedTotal,
  type UsedTrip,
} from "./used-plan";

/* WHAT WAS USED ON A JOB TODAY, read and written (used-plan has the rules,
   docs/migrations/job_materials_used.sql the table). One list per job per
   day, shared by everyone on it; the check for a repeat runs at Add, here,
   against the list as it is then, so two people pressing Add in the same
   second both get it right: the table holds one live line per thing, and
   the second insert becomes the question. Quantities only: no price is
   read or shown here, those stay on the Job tracker. */

const COLUMNS = "id, sm8_job_uuid, day, supplier_key, code, name, qty, unit, choices, added_by, added_by_staff, words, open_repeat, history, removed_at, created_at, updated_at";

/** `quoted`: the quote's parts not on the list yet (used-quoted.ts) */
export type UsedList = { day: string; lines: UsedLine[]; quoted: QuotedItem[] };
export type Wrong = { error: string; status: number };

/** Today on the account's own clock. */
export async function todayOf(orgId: string, now: number = Date.now()): Promise<string> {
  const zone = await bookingZone(orgId);
  return (zone.zone ? localNow(zone.zone, now)?.slice(0, 10) : null) ?? new Date(now).toISOString().slice(0, 10);
}

/** The day asked for, when the list may be kept for it. */
export async function dayFor(orgId: string, day: unknown, now: number = Date.now()): Promise<string | null> {
  const today = await todayOf(orgId, now);
  if (day === undefined || day === null || day === "") return today;
  return dayAllowed(day, today) ? day : null;
}

async function liveRows(orgId: string, job: string, day: string): Promise<UsedRow[]> {
  const { data, error } = await supabaseAdmin
    .from("job_materials_used")
    .select(COLUMNS)
    .eq("org_id", orgId)
    .eq("sm8_job_uuid", job)
    .eq("day", day)
    .is("removed_at", null)
    .order("created_at", { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []) as UsedRow[];
}

/** First names by auth user id. */
async function namesOf(orgId: string, users: readonly string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (users.length === 0) return out;
  const { data } = await supabaseAdmin.from("staff_profiles").select("user_id, first_name, full_name").eq("org_id", orgId).in("user_id", [...new Set(users)]);
  for (const r of (data ?? []) as { user_id: string | null; first_name: string | null; full_name: string | null }[]) {
    const n = r.first_name?.trim() || r.full_name?.trim().split(/\s+/)[0];
    if (r.user_id && n) out.set(r.user_id, n);
  }
  return out;
}

async function view(ctx: MobileCtx, rows: readonly UsedRow[], more: readonly UsedRow[] = []): Promise<{ names: Map<string, string>; lines: UsedLine[] }> {
  const names = await namesOf(ctx.orgId, peopleOf([...rows, ...more]));
  return { names, lines: rows.map((r) => viewOf(r, names, ctx.userId)) };
}

/** The job's list for the day. */
export async function readUsed(ctx: MobileCtx, job: string, day: string): Promise<UsedList> {
  const [rows, quote] = await Promise.all([liveRows(ctx.orgId, job, day), readQuoteParts(ctx.orgId, job)]);
  const onList = new Set(rows.map(keyOfRow));
  return { day, lines: (await view(ctx, rows)).lines, quoted: quote ? quotedItems(quote.lines, quote.taken, onList) : [] };
}

/* THE JOB'S QUOTE, AS THE DAY'S LIST OFFERS IT (bug 109, Isaac, 26 November
   2026: "Isn't show suggested items from quote"): its lines, and the options
   the client took, from HeyTiff's mark or ServiceM8's job, once it's won
   (quoteWon, bug 184). A quote kept as
   words only (the old engine) has no parts to offer. A read that fails
   offers nothing, never stops the list. */
async function readQuoteParts(orgId: string, job: string) {
  try {
    const [draft, lines, sm8, card] = await Promise.all([
      supabaseAdmin.from("quote_drafts").select("engine, draft").eq("org_id", orgId).eq("sm8_job_uuid", job).maybeSingle(),
      readLines(orgId, job),
      supabaseAdmin.from("sm8_job_materials").select("name, active").eq("org_id", orgId).eq("job_uuid", job),
      supabaseAdmin.from("sm8_jobs").select("status, work_done_description").eq("org_id", orgId).eq("uuid", job).maybeSingle(),
    ]);
    const row = draft.data as { engine: unknown; draft: unknown } | null;
    if (!row || engineOf(row.engine) !== "lines" || lines.length === 0) return null;
    const jobRow = card.data as { status: string | null; work_done_description: string | null } | null;
    const accepted = byHandOf(row.draft).accepted;
    if (!quoteWon({ accepted, status: jobRow?.status ?? null })) return null;
    const taken = takenOptions({
      accepted,
      options: [...new Set(lines.map((l) => l.optionIndex))],
      sm8: (sm8.data ?? []) as Sm8OptionLine[],
      workDone: jobRow?.work_done_description ?? null,
    });
    return { lines, taken };
  } catch (err) {
    console.error(`[mobile] couldn't read the quote for the list: ${err instanceof Error ? err.message : String(err)}`);
    return null;
  }
}

export type UsedTrips = { today: string; from: string; trips: UsedTrip[]; total: UsedTotal[] };

/** The job's earlier trips, each its own list, and the job so far (today's list is read on its own, as the wrap-up does). */
export async function readTrips(ctx: MobileCtx, job: string, now: number = Date.now()): Promise<UsedTrips> {
  const today = await todayOf(ctx.orgId, now);
  const { data, error } = await supabaseAdmin
    .from("job_materials_used")
    .select(COLUMNS)
    .eq("org_id", ctx.orgId)
    .eq("sm8_job_uuid", job)
    .is("removed_at", null)
    .order("day", { ascending: false })
    .limit(1000);
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as UsedRow[];
  const { names } = await view(ctx, rows);
  return { today, from: changeFrom(today), ...tripsOf(rows, names, ctx.userId, today) };
}

/** What was said goes on the list: the new things as lines, a repeat as a question. */
export async function addUsed(ctx: MobileCtx, job: string, day: string, words: string, found: readonly Ready[]): Promise<{ added: UsedLine[]; asks: Ask[]; lines: UsedLine[] }> {
  const staff = await staffProfileIdFor(ctx.orgId, ctx.userId).catch(() => null);
  const at = new Date().toISOString();
  const { add, asks } = planAdd(await liveRows(ctx.orgId, job, day), found);
  const added: UsedRow[] = [];
  const asked = [...asks];
  for (const f of add) {
    const step: Step = { at, by: ctx.userId, staff, kind: "said", qty: f.qty };
    const { data, error } = await supabaseAdmin
      .from("job_materials_used")
      .insert({
        org_id: ctx.orgId,
        sm8_job_uuid: job,
        day,
        supplier_key: f.supplierKey,
        code: f.code,
        name: f.name.trim().slice(0, 200),
        qty: f.qty,
        unit: f.unit,
        choices: f.supplierKey ? null : f.choices,
        added_by: ctx.userId,
        added_by_staff: staff,
        words: words.slice(0, 2000),
        history: [step],
      })
      .select(COLUMNS)
      .single();
    if (!error && data) {
      added.push(data as UsedRow);
      continue;
    }
    /* someone put it on a moment ago: theirs stands, and this is the question */
    if (error?.code === "23505") {
      const now = await liveRows(ctx.orgId, job, day);
      const row = now.find((r) => keyOf({ supplierKey: r.supplier_key, code: r.code, name: r.name }) === keyOf(f));
      if (row) {
        asked.push({ row, said: f.qty });
        continue;
      }
    }
    throw new Error(error?.message ?? "Couldn't add that to the list.");
  }
  const rows = await liveRows(ctx.orgId, job, day);
  const { names, lines } = await view(ctx, rows, asked.map((a) => a.row));
  return { added: added.map((r) => viewOf(r, names, ctx.userId)), asks: asked.map((a) => askOf(a.row, a.said, names, ctx.userId)), lines };
}

export type Change =
  | { do: "settle"; said: number; how: Settle }
  | { do: "amount"; qty: number }
  | { do: "pick"; supplierKey: string; code: string }
  | { do: "off" };

/** A line changed by anyone on the job: a repeat settled, its figure, which of the book's items it is, or off the list.
    Read and written on its last change, so two at once don't undo each other. */
export async function changeUsed(ctx: MobileCtx, job: string, lineId: string, change: Change): Promise<{ line: UsedLine | null; lines: UsedLine[] } | Wrong> {
  const staff = await staffProfileIdFor(ctx.orgId, ctx.userId).catch(() => null);
  for (let attempt = 0; attempt < 3; attempt++) {
    const { data } = await supabaseAdmin.from("job_materials_used").select(COLUMNS).eq("org_id", ctx.orgId).eq("sm8_job_uuid", job).eq("id", lineId).is("removed_at", null).maybeSingle();
    const row = data as UsedRow | null;
    if (!row) return { error: "That's no longer on the list.", status: 404 };
    /* a trip's list is yours to change for two weeks, as it is to add to; past that it only reads */
    if (!dayAllowed(row.day, await todayOf(ctx.orgId))) return { error: "That list is more than two weeks old, so it stays as it is.", status: 409 };
    const who = { by: ctx.userId, staff, at: new Date().toISOString() };
    let patch: Record<string, unknown>;
    if (change.do === "settle") patch = settle(row, change.said, change.how, who);
    else if (change.do === "amount") patch = amount(row, change.qty, who);
    else if (change.do === "off") patch = { removed_at: who.at, history: [...stepsOf(row.history), { ...who, kind: "off", qty: Number(row.qty) } satisfies Step] };
    else {
      const choice = (Array.isArray(row.choices) ? (row.choices as Choice[]) : []).find((c) => c.supplierKey === change.supplierKey && c.code === change.code);
      if (!choice) return { error: "That isn't one of its choices.", status: 400 };
      patch = {
        supplier_key: choice.supplierKey,
        code: choice.code,
        name: choice.name,
        choices: null,
        history: [...stepsOf(row.history), { ...who, kind: "picked", qty: Number(row.qty), item: choice.name } satisfies Step],
      };
    }
    const { data: done, error } = await supabaseAdmin
      .from("job_materials_used")
      .update({ ...patch, updated_at: who.at })
      .eq("org_id", ctx.orgId)
      .eq("id", lineId)
      .eq("updated_at", row.updated_at)
      .select(COLUMNS);
    if (error?.code === "23505") return { error: `${(patch.name as string) ?? row.name} is already on that list. Change its amount there.`, status: 409 };
    if (error) throw new Error(error.message);
    if (!done?.length) continue;
    const after = done[0] as UsedRow;
    const rows = await liveRows(ctx.orgId, job, row.day);
    const { names, lines } = await view(ctx, rows, [after]);
    return { line: after.removed_at ? null : viewOf(after, names, ctx.userId), lines };
  }
  return { error: "Someone else is changing it. Try again.", status: 409 };
}

/** Whether the workspace's mirror holds this job. */
export async function jobHeld(orgId: string, uuid: string): Promise<boolean> {
  const { data } = await supabaseAdmin.from("sm8_jobs").select("uuid").eq("org_id", orgId).in("uuid", [uuid, uuid.toLowerCase()]).limit(1);
  return !!data?.length;
}

/* THE WRAP-UP'S USED, PUT ON THE DAY'S LIST AT ITS SEND (wrapup-day): each thing ticked goes on as a line, any day
   however far back (an owed day has no two-week limit). Something already on it is left as it is: yours stands, and
   someone else's at another figure keeps theirs with yours beside it, not settled, for the office to read
   ("Two people's amounts, nothing says which is right": now it says both). Safe to send twice. */
export async function putUsedFromWrapup(
  ctx: MobileCtx,
  job: string,
  day: string,
  lines: readonly { name: string; qty: number; unit: string | null; supplierKey: string | null; code: string | null; words: string }[]
): Promise<number> {
  if (!lines.length) return 0;
  const staff = await staffProfileIdFor(ctx.orgId, ctx.userId).catch(() => null);
  const at = new Date().toISOString();
  let put = 0;
  for (const l of lines) {
    const key = keyOf(l);
    let row = (await liveRows(ctx.orgId, job, day)).find((r) => keyOfRow(r) === key) ?? null;
    if (!row) {
      const step: Step = { at, by: ctx.userId, staff, kind: "said", qty: l.qty };
      const { error } = await supabaseAdmin.from("job_materials_used").insert({
        org_id: ctx.orgId,
        sm8_job_uuid: job,
        day,
        supplier_key: l.code ? l.supplierKey : null,
        code: l.supplierKey ? l.code : null,
        name: l.name.trim().slice(0, 200),
        qty: l.qty,
        unit: l.unit,
        choices: null,
        added_by: ctx.userId,
        added_by_staff: staff,
        words: l.words.slice(0, 2000),
        history: [step],
      });
      if (!error) {
        put += 1;
        continue;
      }
      if (error.code !== "23505") throw new Error(error.message);
      row = (await liveRows(ctx.orgId, job, day)).find((r) => keyOfRow(r) === key) ?? null;
      if (!row) throw new Error("Couldn't put that on the list.");
    }
    /* on already: yours, or theirs at the same figure, stands; theirs at another has yours beside it */
    if (row.added_by === ctx.userId || Number(row.qty) === l.qty) continue;
    const patch = settle(row, l.qty, "open", { by: ctx.userId, staff, at });
    await supabaseAdmin.from("job_materials_used").update({ ...patch, updated_at: at }).eq("org_id", ctx.orgId).eq("id", row.id).eq("updated_at", row.updated_at);
  }
  return put;
}
