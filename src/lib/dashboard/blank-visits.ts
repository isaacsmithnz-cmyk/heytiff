import "server-only";

import { supabaseAdmin } from "@/lib/supabase-server";
import { bookingZone } from "@/lib/integrations/sm8-booking-zone";
import { localNow } from "@/lib/integrations/sm8-booking-plan";
import { jobMediaKind } from "@/lib/workboard/job-media";
import { firstNameOf } from "@/lib/staff/name";
import { BACK_DAYS, blankVisits, shiftDay, type BlankVisit, type PlanEnding, type PlanTrace, type PlanVisit } from "./blank-visits-plan";

/* SITE VISITS WITH NO INFORMATION, read (blank-visits-plan decides).

   The visits are ServiceM8's bookings (sm8_job_activities, active and
   scheduled) from the fortnight back to the end of today: today's only to
   say where yesterday's record stops. A booking counts only for a person
   HeyTiff knows: a ServiceM8 staff uuid linked to a staff card
   (integration_links, servicem8/staff), the card still Active.

   What a person leaves is read where it is kept, from both sides, because
   the team works in both apps: HeyTiff's notes (workboard_notes) and photos
   (documents, job_photo, finished uploads), and the notes and photos they
   put straight into ServiceM8 (sm8_job_notes, sm8_attachments). The
   outcome is visit_endings', one a job a day. HeyTiff's instants are put on
   the account's wall clock so the plan compares one kind of time.

   Every read is this workspace's, a long `in` list goes 100 at a time, a
   long answer is read a page at a time, and a read that fails throws: a
   list that quietly missed a table would accuse someone of a blank visit. */

const CHUNK = 100;
const PAGE = 1000;

type Page = PromiseLike<{ data: unknown; error: { message: string } | null }>;

async function pages<T>(read: (from: number, to: number) => Page, what: string): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await read(from, from + PAGE - 1);
    if (error) throw new Error(`[blank-visits] couldn't read ${what}: ${error.message}`);
    const got = (data ?? []) as T[];
    out.push(...got);
    if (got.length < PAGE) return out;
  }
}

const chunks = <T>(list: readonly T[]): T[][] => {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += CHUNK) out.push(list.slice(i, i + CHUNK));
  return out;
};

const low = (s: string | null | undefined) => (s ?? "").trim().toLowerCase();
const said = (s: string | null | undefined) => !!s?.trim();

export async function readBlankVisits(orgId: string, today: string): Promise<BlankVisit[]> {
  const from = shiftDay(today, -BACK_DAYS);
  /* a day before the fortnight in UTC covers any zone's morning */
  const since = `${shiftDay(from, -1)}T00:00:00Z`;

  const [zone, links, acts] = await Promise.all([
    bookingZone(orgId),
    pages<{ staff_profile_id: string | null; remote_id: string | null }>(
      (a, b) =>
        supabaseAdmin
          .from("integration_links")
          .select("staff_profile_id, remote_id")
          .eq("org_id", orgId)
          .eq("provider", "servicem8")
          .eq("kind", "staff")
          .order("id")
          .range(a, b),
      "the staff links"
    ),
    pages<{ job_uuid: string | null; staff_uuid: string | null; start_date: string | null; end_date: string | null }>(
      (a, b) =>
        supabaseAdmin
          .from("sm8_job_activities")
          .select("job_uuid, staff_uuid, start_date, end_date")
          .eq("org_id", orgId)
          .eq("active", 1)
          .eq("activity_was_scheduled", 1)
          .gte("start_date", `${from} 00:00:00`)
          .lt("start_date", `${shiftDay(today, 1)} 00:00:00`)
          .order("uuid")
          .range(a, b),
      "the bookings"
    ),
  ]);

  /* ServiceM8 person (lower case) to staff card */
  const cardOf = new Map<string, string>();
  for (const l of links) if (l.remote_id && l.staff_profile_id && !cardOf.has(low(l.remote_id))) cardOf.set(low(l.remote_id), l.staff_profile_id);
  const booked = acts.filter((a) => a.job_uuid && a.start_date && cardOf.has(low(a.staff_uuid)));
  if (booked.length === 0) return [];

  const cardIds = [...new Set(booked.map((a) => cardOf.get(low(a.staff_uuid))!))];
  const people = new Map<string, string>();
  for (const part of chunks(cardIds)) {
    const { data, error } = await supabaseAdmin
      .from("staff_profiles")
      .select("id, first_name, last_name, full_name, preferred_name, status")
      .eq("org_id", orgId)
      .in("id", part);
    if (error) throw new Error(`[blank-visits] couldn't read the team: ${error.message}`);
    for (const p of (data ?? []) as { id: string; status: string | null; first_name: string | null; last_name: string | null; full_name: string | null; preferred_name: string | null }[]) {
      if (p.status !== "Inactive") people.set(String(p.id), firstNameOf(p) || "them");
    }
  }

  const visits: PlanVisit[] = booked.flatMap((a) => {
    const staffId = cardOf.get(low(a.staff_uuid))!;
    const first = people.get(staffId);
    return first ? [{ jobUuid: a.job_uuid!, staffId, first, start: a.start_date!, end: a.end_date }] : [];
  });
  /* only jobs with a visit that may be listed are read further */
  const listable = visits.filter((v) => v.start.slice(0, 10) < today);
  if (listable.length === 0) return [];

  const staffIds = [...new Set(visits.map((v) => v.staffId))];
  const sm8People = [...cardOf.entries()].filter(([, id]) => staffIds.includes(id));
  const sm8Uuids = [...new Set(sm8People.flatMap(([uuid]) => [uuid, uuid.toUpperCase()]))];
  /* the mirror keeps ServiceM8's uuids as text: either case finds them */
  const jobs = [...new Set(listable.flatMap((v) => [v.jobUuid, v.jobUuid.toLowerCase()]))];
  const wall = (iso: string) => (zone.zone ? localNow(zone.zone, Date.parse(iso)) : null) ?? new Date(iso).toISOString().slice(0, 19).replace("T", " ");

  const traces: PlanTrace[] = [];
  const endings: PlanEnding[] = [];
  for (const part of chunks(jobs)) {
    const [notes, photos, ends, sm8Notes, sm8Files] = await Promise.all([
      pages<{ target_id: string; author_id: string | null; created_at: string; transcript: string | null }>(
        (a, b) =>
          supabaseAdmin
            .from("workboard_notes")
            .select("target_id, author_id, created_at, transcript")
            .eq("org_id", orgId)
            .eq("target_kind", "job")
            .in("target_id", part)
            .in("author_id", staffIds)
            .gte("created_at", since)
            .is("removed_at", null)
            .order("id")
            .range(a, b),
        "the notes"
      ),
      pages<{ sm8_job_uuid: string | null; uploaded_by: string | null; created_at: string }>(
        (a, b) =>
          supabaseAdmin
            .from("documents")
            .select("sm8_job_uuid, uploaded_by, created_at")
            .eq("org_id", orgId)
            .eq("kind", "job_photo")
            .in("sm8_job_uuid", part)
            .in("uploaded_by", staffIds)
            .not("uploaded_at", "is", null)
            .gte("created_at", since)
            .order("id")
            .range(a, b),
        "the photos"
      ),
      pages<{ sm8_job_uuid: string; day: string }>(
        (a, b) =>
          supabaseAdmin
            .from("visit_endings")
            .select("sm8_job_uuid, day")
            .eq("org_id", orgId)
            .in("sm8_job_uuid", part)
            .gte("day", from)
            .lt("day", today)
            .order("id")
            .range(a, b),
        "the outcomes"
      ),
      sm8Uuids.length
        ? pages<{ related_object_uuid: string | null; edit_by_staff_uuid: string | null; create_date: string | null; note: string | null }>(
            (a, b) =>
              supabaseAdmin
                .from("sm8_job_notes")
                .select("related_object_uuid, edit_by_staff_uuid, create_date, note")
                .eq("org_id", orgId)
                .eq("active", 1)
                .in("related_object_uuid", part)
                .in("edit_by_staff_uuid", sm8Uuids)
                .gte("create_date", `${from} 00:00:00`)
                .order("uuid")
                .range(a, b),
            "ServiceM8's notes"
          )
        : Promise.resolve([]),
      sm8Uuids.length
        ? pages<{ related_object_uuid: string | null; created_by_staff_uuid: string | null; timestamp: string | null; file_type: string | null }>(
            (a, b) =>
              supabaseAdmin
                .from("sm8_attachments")
                .select("related_object_uuid, created_by_staff_uuid, timestamp, file_type")
                .eq("org_id", orgId)
                .eq("active", 1)
                .in("related_object_uuid", part)
                .in("created_by_staff_uuid", sm8Uuids)
                .gte("timestamp", `${from} 00:00:00`)
                .order("uuid")
                .range(a, b),
            "ServiceM8's photos"
          )
        : Promise.resolve([]),
    ]);

    for (const n of notes) if (n.author_id && said(n.transcript)) traces.push({ jobUuid: n.target_id, staffId: n.author_id, at: wall(n.created_at), kind: "notes" });
    for (const p of photos) if (p.sm8_job_uuid && p.uploaded_by) traces.push({ jobUuid: p.sm8_job_uuid, staffId: p.uploaded_by, at: wall(p.created_at), kind: "photos" });
    for (const e of ends) endings.push({ jobUuid: e.sm8_job_uuid, day: String(e.day) });
    for (const n of sm8Notes) {
      const staffId = cardOf.get(low(n.edit_by_staff_uuid));
      if (staffId && n.related_object_uuid && n.create_date && said(n.note)) traces.push({ jobUuid: n.related_object_uuid, staffId, at: n.create_date, kind: "notes" });
    }
    for (const f of sm8Files) {
      const staffId = cardOf.get(low(f.created_by_staff_uuid));
      const kind = jobMediaKind(f.file_type);
      if (staffId && f.related_object_uuid && f.timestamp && (kind === "photo" || kind === "video")) traces.push({ jobUuid: f.related_object_uuid, staffId, at: f.timestamp, kind: "photos" });
    }
  }

  return blankVisits({ today, visits, traces, endings });
}
