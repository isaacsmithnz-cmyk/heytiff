import "server-only";

import { supabaseAdmin } from "@/lib/supabase-server";
import { bookingZone } from "@/lib/integrations/sm8-booking-zone";
import { readSm8WriteState } from "@/lib/integrations/sm8-writes";
import { listSm8StaffLinks } from "@/lib/integrations/links";
import { plusDays } from "@/lib/workboard/dates";
import { wallMinute } from "./clock";
import { actualOn } from "./schedule-actual";
import { streetLine } from "@/lib/studio/job-link";
import { bookedLines, dayLines, type BookedLine, type BookedPiece, type DayLine, type DayPiece } from "./approve-day-plan";

/* ONE PERSON'S DAY, read for the approver (lib/mobile/approve-day-plan says
   it): their day clock from the phone (staff_days: on, off, the office),
   their time on jobs as the schedule's Actual reads it (schedule-actual:
   ServiceM8's check-ins and the phone's stints, joined), and their bookings
   on the day for where a job ran over. A read only, and only for the
   approver's route, which holds `approvals`. Nothing kept is an empty list. */

const low = (v: string) => v.toLowerCase();

export async function approverDay(orgId: string, staffProfileId: string, day: string): Promise<DayLine[]> {
  return (await approverDayFull(orgId, staffProfileId, day)).lines;
}

/** The day's lines, and what was booked on it with what went wrong with
    each (Home's timesheet review). */
export async function approverDayFull(orgId: string, staffProfileId: string, day: string): Promise<{ lines: DayLine[]; booked: BookedLine[] }> {
  const [{ data: card }, zone, state] = await Promise.all([
    supabaseAdmin.from("staff_profiles").select("user_id").eq("org_id", orgId).eq("id", staffProfileId).maybeSingle(),
    bookingZone(orgId),
    readSm8WriteState(orgId).catch(() => null),
  ]);
  const z = zone.zone;
  if (!z) return { lines: [], booked: [] };
  const userId = (card as { user_id: string | null } | null)?.user_id ?? null;
  const tenant = state?.tenantId ?? null;
  const links = tenant ? await listSm8StaffLinks(orgId, tenant).catch(() => []) : [];
  const staffUuid = links.find((l) => l.staffProfileId === staffProfileId)?.remoteId ?? null;

  const [{ data: dayRow }, spans, { data: booked }] = await Promise.all([
    userId
      ? supabaseAdmin.from("staff_days").select("on_at, off_at, office").eq("org_id", orgId).eq("user_id", userId).eq("work_date", day).maybeSingle()
      : Promise.resolve({ data: null }),
    staffUuid ? actualOn(orgId, day, staffUuid).catch(() => []) : Promise.resolve([]),
    staffUuid
      ? supabaseAdmin
          .from("sm8_job_activities")
          .select("job_uuid, start_date, end_date")
          .eq("org_id", orgId)
          .eq("active", 1)
          .eq("activity_was_scheduled", 1)
          .in("staff_uuid", [...new Set([staffUuid, low(staffUuid), staffUuid.toUpperCase()])])
          .gte("start_date", `${day} 00:00:00`)
          .lt("start_date", `${plusDays(day, 1)} 00:00:00`)
      : Promise.resolve({ data: [] }),
  ]);

  /* each job's booking ends latest at */
  const bookedTo = new Map<string, string>();
  const bookings = (booked ?? []) as { job_uuid: string | null; start_date: string | null; end_date: string | null }[];
  for (const b of bookings) {
    if (!b.job_uuid || !b.end_date) continue;
    const k = low(b.job_uuid);
    if ((bookedTo.get(k) ?? "") < b.end_date) bookedTo.set(k, b.end_date);
  }

  const pieces: DayPiece[] = [];
  const row = dayRow as { on_at: string; off_at: string | null; office: { from: string; until: string | null }[] | null } | null;
  if (row) {
    const on = wallMinute(row.on_at, z);
    if (on) pieces.push({ kind: "on", at: on });
    for (const o of row.office ?? []) {
      const from = wallMinute(o.from, z);
      if (from) pieces.push({ kind: "office", from, until: o.until ? wallMinute(o.until, z) : null });
    }
    const off = row.off_at ? wallMinute(row.off_at, z) : null;
    if (off) pieces.push({ kind: "off", at: off });
  }
  for (const s of spans) pieces.push({ kind: "job", number: s.number, where: s.where, from: s.start, until: s.end, bookedTo: bookedTo.get(low(s.jobUuid)) ?? null });

  /* each booked job's number and street, for one they put no time on */
  const bookedUuids = [...new Set(bookings.flatMap((b) => (b.job_uuid ? [b.job_uuid, low(b.job_uuid), b.job_uuid.toUpperCase()] : [])))];
  const { data: jobRows } = bookedUuids.length
    ? await supabaseAdmin.from("sm8_jobs").select("uuid, generated_job_id, job_address, geo_city").eq("org_id", orgId).in("uuid", bookedUuids)
    : { data: [] };
  const jobOf = new Map(((jobRows ?? []) as { uuid: string; generated_job_id: string | null; job_address: string | null; geo_city: string | null }[]).map((j) => [low(j.uuid), j]));
  const bookedPieces: BookedPiece[] = bookings.flatMap((b) => {
    if (!b.job_uuid || !b.start_date) return [];
    const j = jobOf.get(low(b.job_uuid));
    return [{ jobUuid: b.job_uuid, number: j?.generated_job_id ?? null, where: j ? [streetLine(j.job_address), j.geo_city?.trim()].filter(Boolean).join(", ") : "", from: b.start_date, until: b.end_date }];
  });
  return { lines: dayLines(pieces), booked: bookedLines(bookedPieces, spans.map((s) => ({ jobUuid: s.jobUuid, until: s.end }))) };
}
