import "server-only";

import { supabaseAdmin } from "@/lib/supabase-server";
import { bookingZone } from "@/lib/integrations/sm8-booking-zone";
import { wallInstant } from "@/lib/integrations/sm8-booking-plan";
import { sm8NotesAllowed } from "@/lib/integrations/sm8-kinds";
import { sm8Ours, withoutOurs } from "@/lib/integrations/sm8-echo";
import { staffProfileIdFor } from "@/lib/fleet/query";
import { streetLine } from "@/lib/studio/job-link";
import { writeJobNote } from "@/lib/workboard/job-note-write";
import type { MobileCtx } from "./auth";
import { wallMinute } from "./clock";
import { readDay } from "./day";
import { dayAsked } from "./day-asked";
import { headOf, jobsOfDay } from "./day-writeup";
import { hear, keptHeard, NOTHING_HEARD, type Heard, type HeardNote } from "./heard";
import { putUsedFromWrapup, readUsed } from "./used";
import { keyOf } from "./used-plan";
import { keptFromBefore, type Ending } from "./visit-ending-plan";
import { applyWrapOps } from "./wrapups-store";
import type { Owed, WrapOp } from "./wrapups";
import { endingDetail, isWrapNote, notesPrint, sm8Spans, wrapNote, wrapPenId, type SendJob, type Span, type WrapEnding, type WrapSend } from "./wrapup-day-plan";

/* THE WRAP-UP, ONE SCREEN FOR THE DAY (wrapup-day-plan says the rules; boards
   S7 to S11 of https://claude.ai/artifact/Jb8CygWnZxu15SwQwa6LUc, Isaac,
   18 December 2026: "Yes, build it").

   READ: every job the person was on that day, the ones they checked in to
   in HeyTiff and the ones they checked in to in ServiceM8 (the ServiceM8
   job activities they recorded, kept in sm8_job_activities); each with their
   time there, their photos, their notes that day as they wrote them (in
   HeyTiff and in ServiceM8), and what Tiff heard in them (lib/mobile/heard),
   kept so it's read once. Plus what's on the day's used list already, the
   quote's parts not on it, and how anyone said it ended.

   SEND: the whole day at once, safe to send twice. Per job: how it ended
   (visit_endings), what was used (the day's used list), what's to order
   (on the ending, for the office's Parts on order), and ONE note: the line
   ServiceM8 gets once, "Sam, 7:52 to 3:00 · 6 photos · Coming back, waiting
   on parts", with any words added under it. The person's own notes are
   already on the job and in ServiceM8, so nothing of theirs is sent again.
   Then the day is settled in day_wrapups. Nothing is drafted: there is no
   AI note any more. */

export type WrapNote = HeardNote;
export type WrapJob = {
  jobUuid: string;
  number: string | null;
  client: string | null;
  where: string;
  colour: string | null;
  status: string | null;
  /** where the person checked in: HeyTiff, or only ServiceM8 */
  via: "heytiff" | "servicem8";
  spans: Span[];
  /** "Sam, 7:52 to 3:00": the line ServiceM8 gets opens with it */
  head: string;
  photos: number;
  photoIds: string[];
  notes: WrapNote[];
  heard: Heard;
  /** how the visit ended, as anyone said it that day */
  said: (WrapEnding & { by: string | null; mine: boolean }) | null;
  /** already on the day's used list, anyone's */
  onList: { id: string; name: string; qty: number; unit: string | null; by: string }[];
  /** the parts of the option the client took, not on the list yet */
  quoted: { key: string; name: string; qty: number; unit: string | null; supplierKey: string | null; code: string }[];
  /** what this person sent for it already, once it all went */
  sent: SendJob | null;
};
export type WrapDay = { on: string; name: string | null; day: { workDate: string; onAt: string; offAt: string | null; minutes: number } | null; jobs: WrapJob[] };

type DayJob = { jobUuid: string; spans: Span[]; via: "heytiff" | "servicem8" };
type Facts = { number: string | null; client: string | null; where: string; colour: string | null; status: string | null };
type Base = { zone: string; day: string; name: string | null; staffId: string | null; from: string; until: string; summary: Awaited<ReturnType<typeof readDay>> };

const either = (uuids: readonly string[]) => [...new Set(uuids.flatMap((u) => [u, u.toLowerCase()]))];

async function firstNameOf(ctx: MobileCtx): Promise<string | null> {
  const { data } = await supabaseAdmin.from("staff_profiles").select("first_name, full_name").eq("org_id", ctx.orgId).eq("user_id", ctx.userId).maybeSingle();
  const row = data as { first_name: string | null; full_name: string | null } | null;
  return row?.first_name?.trim() || row?.full_name?.trim().split(/\s+/)[0] || null;
}

/** The person's ServiceM8 staff member, by their link. */
async function sm8StaffOf(orgId: string, staffId: string | null): Promise<string | null> {
  if (!staffId) return null;
  const { data } = await supabaseAdmin.from("integration_links").select("remote_id").eq("org_id", orgId).eq("provider", "servicem8").eq("kind", "staff").eq("staff_profile_id", staffId).limit(1);
  return ((data ?? []) as { remote_id: string | null }[])[0]?.remote_id ?? null;
}

/** The day asked for (any day gone by, however long ago: no limit), its bounds as instants, and its HeyTiff day. */
async function baseOf(ctx: MobileCtx, on: string | null | undefined, now: number): Promise<Base> {
  const zone = (await bookingZone(ctx.orgId)).zone ?? "Australia/Sydney";
  const realToday = wallMinute(new Date(now).toISOString(), zone)?.slice(0, 10) ?? new Date(now).toISOString().slice(0, 10);
  const day = dayAsked(on, realToday);
  const [summary, name, staffId] = await Promise.all([readDay(ctx, now, null, day), firstNameOf(ctx), staffProfileIdFor(ctx.orgId, ctx.userId).catch(() => null)]);
  const from = new Date(wallInstant(`${day} 00:00:00`, zone, "earliest") ?? Date.parse(`${day}T00:00:00Z`)).toISOString();
  const until = new Date(wallInstant(`${day} 23:59:59`, zone, "latest") ?? Date.parse(`${day}T23:59:59Z`)).toISOString();
  return { zone, day, name, staffId, from, until, summary };
}

/** Every job the person was on that day: HeyTiff's, from the day's sheet, then ServiceM8's own check-ins on others. */
async function jobsOn(ctx: MobileCtx, b: Base): Promise<DayJob[]> {
  const own = b.summary.day && b.summary.summary && b.summary.day.workDate === b.day ? jobsOfDay(b.summary.summary) : [];
  const out: DayJob[] = own.map((j) => ({ jobUuid: j.jobUuid, spans: j.spans, via: "heytiff" }));
  const sm8Staff = await sm8StaffOf(ctx.orgId, b.staffId);
  if (!sm8Staff) return out;
  const { data } = await supabaseAdmin
    .from("sm8_job_activities")
    .select("job_uuid, start_date, end_date")
    .eq("org_id", ctx.orgId)
    .eq("staff_uuid", sm8Staff)
    .eq("active", 1)
    .eq("activity_was_scheduled", 0)
    .gte("start_date", `${b.day} 00:00:00`)
    .lte("start_date", `${b.day} 23:59:59`)
    .order("start_date", { ascending: true });
  const known = new Set(out.map((j) => j.jobUuid.toLowerCase()));
  const theirs = sm8Spans((data ?? []) as { job_uuid: string; start_date: string; end_date: string | null }[], known, (s, w) => wallInstant(s, b.zone, w));
  return [...out, ...[...theirs.values()].map((j) => ({ jobUuid: j.jobUuid, spans: j.spans, via: "servicem8" as const }))];
}

async function factsOf(orgId: string, uuids: readonly string[]): Promise<Map<string, Facts>> {
  const out = new Map<string, Facts>();
  if (!uuids.length) return out;
  const { data } = await supabaseAdmin.from("sm8_jobs").select("uuid, generated_job_id, job_address, geo_city, status, company_uuid, category_uuid").eq("org_id", orgId).in("uuid", either(uuids));
  const rows = (data ?? []) as { uuid: string; generated_job_id: string | null; job_address: string | null; geo_city: string | null; status: string | null; company_uuid: string | null; category_uuid: string | null }[];
  const companies = [...new Set(rows.map((r) => r.company_uuid).filter((c): c is string => !!c))];
  const cats = [...new Set(rows.map((r) => r.category_uuid).filter((c): c is string => !!c))];
  const [{ data: co }, { data: ca }] = await Promise.all([
    companies.length ? supabaseAdmin.from("sm8_companies").select("uuid, name").eq("org_id", orgId).in("uuid", companies) : Promise.resolve({ data: [] }),
    cats.length ? supabaseAdmin.from("sm8_categories").select("uuid, colour").eq("org_id", orgId).in("uuid", cats) : Promise.resolve({ data: [] }),
  ]);
  const names = new Map(((co ?? []) as { uuid: string; name: string | null }[]).map((c) => [c.uuid, c.name?.trim() || null]));
  const colours = new Map(((ca ?? []) as { uuid: string; colour: string | null }[]).map((c) => [c.uuid, c.colour ?? null]));
  for (const r of rows) {
    out.set(r.uuid.toLowerCase(), {
      number: r.generated_job_id,
      client: (r.company_uuid && names.get(r.company_uuid)) || null,
      where: [streetLine(r.job_address), r.geo_city?.trim()].filter(Boolean).join(", "),
      colour: (r.category_uuid && colours.get(r.category_uuid)) || null,
      status: r.status,
    });
  }
  return out;
}

/** The person's photos on the jobs that day, by job. */
async function photosOn(ctx: MobileCtx, b: Base, uuids: readonly string[]): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  if (!b.staffId || !uuids.length) return out;
  const { data } = await supabaseAdmin
    .from("documents")
    .select("id, sm8_job_uuid, created_at")
    .eq("org_id", ctx.orgId)
    .eq("uploaded_by", b.staffId)
    .eq("kind", "job_photo")
    .in("sm8_job_uuid", either(uuids))
    .gte("created_at", b.from)
    .lte("created_at", b.until);
  for (const p of (data ?? []) as { id: string; sm8_job_uuid: string | null }[]) {
    const k = p.sm8_job_uuid?.toLowerCase();
    if (k) out.set(k, [...(out.get(k) ?? []), p.id]);
  }
  return out;
}

/** The person's own notes on the jobs that day, as they wrote them, by job: HeyTiff's, and their ServiceM8 diary
    notes that aren't HeyTiff's own sent on. A wrap-up's line is never one of them. */
async function notesOn(ctx: MobileCtx, b: Base, uuids: readonly string[]): Promise<Map<string, WrapNote[]>> {
  const out = new Map<string, WrapNote[]>();
  if (!uuids.length) return out;
  const sm8Staff = await sm8StaffOf(ctx.orgId, b.staffId);
  const [ours, theirs] = await Promise.all([
    b.staffId
      ? supabaseAdmin
          .from("workboard_notes")
          .select("target_id, transcript, created_at")
          .eq("org_id", ctx.orgId)
          .eq("author_id", b.staffId)
          .eq("target_kind", "job")
          .in("target_id", uuids.map((u) => u.toLowerCase()))
          .gte("created_at", b.from)
          .lte("created_at", b.until)
          .is("removed_at", null)
          .order("created_at", { ascending: true })
      : Promise.resolve({ data: [] }),
    sm8Staff
      ? supabaseAdmin
          .from("sm8_job_notes")
          .select("uuid, related_object_uuid, note, create_date")
          .eq("org_id", ctx.orgId)
          .in("related_object_uuid", either(uuids))
          .eq("edit_by_staff_uuid", sm8Staff)
          .eq("active", 1)
          .gte("create_date", `${b.day} 00:00:00`)
          .lte("create_date", `${b.day} 23:59:59`)
      : Promise.resolve({ data: [] }),
  ]);
  const add = (job: string, n: WrapNote) => {
    if (!n.text || isWrapNote(n.text, b.name)) return;
    const k = job.toLowerCase();
    out.set(k, [...(out.get(k) ?? []), n]);
  };
  const mine = (ours.data ?? []) as { target_id: string; transcript: string | null; created_at: string }[];
  for (const n of mine) add(n.target_id, { at: n.created_at, text: (n.transcript ?? "").trim(), from: "heytiff" });
  let sm8 = (theirs.data ?? []) as { uuid: string; related_object_uuid: string; note: string | null; create_date: string }[];
  /* HeyTiff's own notes, mirrored back, are HeyTiff's rows already */
  if (sm8.length && sm8NotesAllowed()) sm8 = withoutOurs(sm8, (r) => r.uuid, await sm8Ours(ctx.orgId, sm8.map((r) => r.uuid)));
  const said = new Set(mine.map((n) => (n.transcript ?? "").trim()));
  for (const n of sm8) {
    const text = (n.note ?? "").trim();
    const at = wallInstant(n.create_date, b.zone, "earliest");
    if (said.has(text) || at === null) continue;
    add(n.related_object_uuid, { at: new Date(at).toISOString(), text, from: "servicem8" });
  }
  for (const [k, list] of out) out.set(k, list.sort((x, y) => x.at.localeCompare(y.at)));
  return out;
}

/** What Tiff heard on each job, read once and kept while the notes are the same. */
async function heardOn(ctx: MobileCtx, day: string, notes: ReadonlyMap<string, WrapNote[]>, titles: ReadonlyMap<string, string>): Promise<Map<string, Heard>> {
  const out = new Map<string, Heard>();
  const jobs = [...notes.keys()].filter((k) => notes.get(k)!.length);
  if (!jobs.length) return out;
  const { data, error } = await supabaseAdmin.from("wrapup_heard").select("sm8_job_uuid, print, heard").eq("org_id", ctx.orgId).eq("user_id", ctx.userId).eq("day", day).in("sm8_job_uuid", jobs);
  const kept = new Map(((error ? [] : (data ?? [])) as { sm8_job_uuid: string; print: string; heard: unknown }[]).map((r) => [r.sm8_job_uuid.toLowerCase(), r]));
  await Promise.all(
    jobs.map(async (k) => {
      const list = notes.get(k)!;
      const print = notesPrint(list);
      const had = kept.get(k);
      if (had && had.print === print) return void out.set(k, keptHeard(had.heard));
      const heard = await hear(list, titles.get(k));
      out.set(k, heard);
      const { error: put } = await supabaseAdmin
        .from("wrapup_heard")
        .upsert({ org_id: ctx.orgId, user_id: ctx.userId, sm8_job_uuid: k, day, print, heard, created_at: new Date().toISOString() }, { onConflict: "org_id,user_id,sm8_job_uuid,day" });
      if (put && !error) console.warn(`[mobile] couldn't keep what was heard on ${k}: ${put.message}`);
    })
  );
  return out;
}

async function namesByStaff(orgId: string, ids: readonly string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!ids.length) return out;
  const { data } = await supabaseAdmin.from("staff_profiles").select("id, first_name, full_name").eq("org_id", orgId).in("id", [...new Set(ids)]);
  for (const r of (data ?? []) as { id: string; first_name: string | null; full_name: string | null }[]) {
    const n = r.first_name?.trim() || r.full_name?.trim().split(/\s+/)[0];
    if (n) out.set(r.id, n);
  }
  return out;
}

/** The day's wrap-up, read: a card per job, filled from what was heard. */
export async function readWrapDay(ctx: MobileCtx, on: string | null | undefined, now: number = Date.now(), job?: string | null): Promise<WrapDay> {
  const b = await baseOf(ctx, on, now);
  let jobs = await jobsOn(ctx, b);
  if (job) jobs = jobs.filter((j) => j.jobUuid.toLowerCase() === job.toLowerCase());
  const uuids = jobs.map((j) => j.jobUuid);
  const day = b.summary.day && b.summary.summary && b.summary.day.workDate === b.day ? { workDate: b.day, onAt: b.summary.day.onAt, offAt: b.summary.day.offAt, minutes: b.summary.summary.minutes } : null;
  if (!uuids.length) return { on: b.day, name: b.name, day, jobs: [] };

  const [facts, photos, notes, endings, sends, lists] = await Promise.all([
    factsOf(ctx.orgId, uuids),
    photosOn(ctx, b, uuids),
    notesOn(ctx, b, uuids),
    supabaseAdmin.from("visit_endings").select("sm8_job_uuid, answer, detail, said_by, said_by_staff").eq("org_id", ctx.orgId).eq("day", b.day).in("sm8_job_uuid", either(uuids)),
    supabaseAdmin.from("wrapup_sends").select("sm8_job_uuid, sent, done_at").eq("org_id", ctx.orgId).eq("user_id", ctx.userId).eq("day", b.day).in("sm8_job_uuid", uuids.map((u) => u.toLowerCase())),
    Promise.all(uuids.map((u) => readUsed(ctx, u, b.day).catch(() => null))),
  ]);
  const titles = new Map(uuids.map((u) => {
    const f = facts.get(u.toLowerCase());
    return [u.toLowerCase(), [f?.number, f?.client ?? f?.where].filter(Boolean).join(", ")];
  }));
  const heard = await heardOn(ctx, b.day, notes, titles);
  const endingRows = (endings.data ?? []) as { sm8_job_uuid: string; answer: WrapEnding["answer"]; detail: Record<string, unknown> | null; said_by: string; said_by_staff: string | null }[];
  const sayers = await namesByStaff(ctx.orgId, endingRows.map((r) => r.said_by_staff).filter((s): s is string => !!s));
  const sendRows = ((sends.error ? [] : (sends.data ?? [])) as { sm8_job_uuid: string; sent: SendJob; done_at: string | null }[]).filter((r) => r.done_at);

  return {
    on: b.day,
    name: b.name,
    day,
    jobs: jobs.map((j, i) => {
      const k = j.jobUuid.toLowerCase();
      const f = facts.get(k);
      const e = endingRows.find((r) => r.sm8_job_uuid.toLowerCase() === k);
      const list = lists[i];
      const onList = (list?.lines ?? []).map((l) => ({ id: l.id, key: l.key, name: l.name, qty: l.qty, unit: l.unit, by: l.steps[0]?.mine ? "You" : (l.steps[0]?.by ?? "Someone") }));
      const keys = new Set(onList.map((l) => l.key));
      const h = heard.get(k) ?? NOTHING_HEARD;
      const ids = photos.get(k) ?? [];
      return {
        jobUuid: j.jobUuid,
        number: f?.number ?? null,
        client: f?.client ?? null,
        where: f?.where ?? "",
        colour: f?.colour ?? null,
        status: f?.status ?? null,
        via: j.via,
        spans: j.spans,
        head: headOf(b.name, j.spans, b.zone),
        photos: ids.length,
        photoIds: ids,
        notes: notes.get(k) ?? [],
        /* a thing heard that's on the list already is shown there, never twice */
        heard: { ...h, used: h.used.filter((u) => !keys.has(keyOf({ supplierKey: null, code: null, name: u.name }))) },
        said: e
          ? {
              answer: e.answer,
              ...(typeof e.detail?.waiting === "string" ? { waiting: e.detail.waiting as WrapEnding["waiting"] } : {}),
              ...(typeof e.detail?.reason === "string" ? { reason: e.detail.reason as WrapEnding["reason"] } : {}),
              by: (e.said_by_staff && sayers.get(e.said_by_staff)) || null,
              mine: e.said_by === ctx.userId,
            }
          : null,
        onList: onList.map(({ key: _key, ...l }) => l),
        quoted: (list?.quoted ?? []).map((q) => ({ key: q.key, name: q.name, qty: q.qty, unit: q.unit, supplierKey: q.supplierKey, code: q.code })),
        sent: sendRows.find((r) => r.sm8_job_uuid.toLowerCase() === k)?.sent ?? null,
      };
    }),
  };
}

/** How it ended, kept: the person's answer over anyone's earlier one that day (that one kept in its history), what
    they've to order beside everyone else's, and the office's own marks and the charge left as they were. */
async function keepEnding(ctx: MobileCtx, job: string, day: string, e: WrapEnding, staffId: string | null, name: string | null, orders: SendJob["toOrder"]): Promise<void> {
  const { data: was } = await supabaseAdmin.from("visit_endings").select("id, answer, detail, charge, said_by, said_by_staff, updated_at, history").eq("org_id", ctx.orgId).eq("sm8_job_uuid", job).eq("day", day).maybeSingle();
  const w = was as { id: string; answer: string; detail: unknown; charge: unknown; said_by: string; said_by_staff: string | null; updated_at: string; history: unknown[] } | null;
  const now = new Date().toISOString();
  const detail = endingDetail(w?.detail, e, staffId, name, orders);
  const charge = (w?.charge as Ending["charge"] | undefined) ?? { kind: "job" as const };
  const row = { answer: e.answer, detail: { ...detail, ...keptFromBefore(w?.detail, { answer: e.answer, detail, charge }) }, charge, said_by: ctx.userId, said_by_staff: staffId, updated_at: now };
  if (w) {
    const history = [...(Array.isArray(w.history) ? w.history : []), { at: w.updated_at, by: w.said_by, staff: w.said_by_staff, answer: w.answer, detail: w.detail, charge: w.charge }];
    const { error } = await supabaseAdmin.from("visit_endings").update({ ...row, history }).eq("org_id", ctx.orgId).eq("id", w.id);
    if (error) throw new Error("Couldn’t keep how it ended.");
    return;
  }
  const { error } = await supabaseAdmin.from("visit_endings").insert({ org_id: ctx.orgId, sm8_job_uuid: job, day, ...row });
  /* someone's answer went in a moment ago: this one goes over it, as an edit */
  if (error?.code === "23505") return keepEnding(ctx, job, day, e, staffId, name, orders);
  if (error) throw new Error("Couldn’t keep how it ended.");
}

export type SentJob = { jobUuid: string; noteId: string | null; already: boolean };
export type SendAnswer = { on: string; jobs: SentJob[]; owed: Owed[] };

/** The day's wrap-up, sent: each job once (a send twice finds it done and leaves it), then the day settled. The note
    ids are for the route to send on to ServiceM8 after its answer. */
export async function sendWrapDay(ctx: MobileCtx, send: WrapSend, now: number = Date.now()): Promise<SendAnswer> {
  const b = await baseOf(ctx, send.on, now);
  const jobs = await jobsOn(ctx, b);
  const day = b.day;
  const byUuid = new Map(jobs.map((j) => [j.jobUuid.toLowerCase(), j]));
  const wanted = send.jobs.filter((j) => byUuid.has(j.jobUuid.toLowerCase()));
  const photos = await photosOn(ctx, b, wanted.map((j) => j.jobUuid));
  const out: SentJob[] = [];
  const ops: WrapOp[] = [];
  for (const s of wanted) {
    const dj = byUuid.get(s.jobUuid.toLowerCase())!;
    const job = dj.jobUuid;
    const k = job.toLowerCase();
    const { data: had, error: readErr } = await supabaseAdmin.from("wrapup_sends").select("done_at, note_id").eq("org_id", ctx.orgId).eq("user_id", ctx.userId).eq("sm8_job_uuid", k).eq("day", day).maybeSingle();
    if (readErr) throw new Error("Couldn’t send the wrap-up. Try again.");
    const done = had as { done_at: string | null; note_id: string | null } | null;
    /* one job on its own is done without settling the day (no jobs: wrapups.ts never settles on it) */
    ops.push({ do: "wrapped", on: day, job: k, jobs: send.whole ? jobs.map((j) => j.jobUuid.toLowerCase()) : [] });
    if (done?.done_at) {
      out.push({ jobUuid: job, noteId: done.note_id, already: true });
      continue;
    }
    const penId = wrapPenId(ctx.orgId, ctx.userId, job, day);
    const { error: claim } = await supabaseAdmin
      .from("wrapup_sends")
      .upsert({ org_id: ctx.orgId, user_id: ctx.userId, sm8_job_uuid: k, day, sent: s, note_id: penId }, { onConflict: "org_id,user_id,sm8_job_uuid,day" });
    if (claim) throw new Error("Couldn’t send the wrap-up. Try again.");

    if (s.ending) await keepEnding(ctx, job, day, s.ending, b.staffId, b.name, s.toOrder);
    await putUsedFromWrapup(ctx, job, day, s.used);
    const body = wrapNote(headOf(b.name, dj.spans, b.zone), (photos.get(k) ?? []).length, s.ending, s.words);
    const note = await writeJobNote({ orgId: ctx.orgId, userId: ctx.userId, jobUuid: job, body, composeId: penId });
    await supabaseAdmin.from("wrapup_sends").update({ done_at: new Date().toISOString(), note_id: note.id }).eq("org_id", ctx.orgId).eq("user_id", ctx.userId).eq("sm8_job_uuid", k).eq("day", day);
    out.push({ jobUuid: job, noteId: note.id, already: false });
  }
  /* the whole day, sent: settled, with every job on it done */
  const owed = await applyWrapOps(ctx.orgId, ctx.userId, send.whole ? [...ops, { do: "settle", on: day }] : ops);
  return { on: day, jobs: out, owed };
}
