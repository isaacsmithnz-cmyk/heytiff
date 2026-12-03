import "server-only";

/* THE DOORS TIFF'S NEW BRAIN READS OTHER SECTIONS THROUGH — server only.

   One thin wrapper per thing she reads from another section, and nothing
   else in lib/tiff/act reaches into one. Sections are getting front doors
   of their own (one module each, with a ratchet on back-door imports that
   only goes down, and per-plan switches); when a section's door opens, its
   wrapper here becomes a one-line change and nothing else moves.

   Reads only. The writers (Book in, the new ServiceM8 job, tasks) come
   through here too once Approve is wired (step 5), and not before. */

import { supabaseAdmin } from "@/lib/supabase-server";
import { findCustomers } from "@/lib/customers/find-server";
import type { CustomerHit } from "@/lib/customers/find";
import { NAME_COLUMNS } from "@/lib/dashboard/tasks-query";
import { fullNameOf } from "@/lib/staff/name";
import { aliasesByStaff } from "@/lib/staff/aliases-query";
import type { BookCompany, BookJob } from "./find-job";
import type { TeamMember } from "./people";
import type { DayBooking, UsedFound } from "./tools";

const PAGE = 1000;
const MOST = 20_000;

/** Every row a query gives, a page at a time. */
async function allRows<T>(page: (from: number, to: number) => PromiseLike<{ data: unknown; error: unknown }>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; from < MOST; from += PAGE) {
    const { data, error } = await page(from, from + PAGE - 1);
    if (error) throw new Error("couldn't read the book");
    const rows = (data ?? []) as T[];
    out.push(...rows);
    if (rows.length < PAGE) break;
  }
  return out;
}

/** JOBS: the ServiceM8 mirror's live jobs, every status. */
export async function jobsOf(orgId: string): Promise<BookJob[]> {
  const rows = await allRows<{ uuid: string; generated_job_id: string | null; job_address: string | null; status: string | null; company_uuid: string | null; date: string | null; job_description: string | null }>(
    (from, to) =>
      supabaseAdmin
        .from("sm8_jobs")
        .select("uuid, generated_job_id, job_address, status, company_uuid, date, job_description")
        .eq("org_id", orgId)
        .eq("active", 1)
        .order("uuid")
        .range(from, to)
  );
  return rows.map((r) => ({
    uuid: r.uuid,
    number: r.generated_job_id,
    address: r.job_address,
    status: r.status,
    companyUuid: r.company_uuid,
    date: r.date,
    description: (r.job_description ?? "").slice(0, 300),
  }));
}

/** CLIENTS: the mirror's live clients and their sites. */
export async function clientsOf(orgId: string): Promise<BookCompany[]> {
  const rows = await allRows<{ uuid: string; name: string | null; parent_company_uuid: string | null; address: string | null }>((from, to) =>
    supabaseAdmin.from("sm8_companies").select("uuid, name, parent_company_uuid, address").eq("org_id", orgId).eq("active", 1).order("uuid").range(from, to)
  );
  return rows.map((r) => ({ uuid: r.uuid, name: r.name, parentUuid: r.parent_company_uuid, address: r.address }));
}

/** CUSTOMERS: a name looked for among clients, their contacts and jobs' contacts. */
export const customersNamed = (orgId: string, name: string): Promise<CustomerHit[]> => findCustomers(orgId, name);

/** TEAM: the business's people with the names they are called by. */
export async function teamOf(orgId: string): Promise<TeamMember[]> {
  const [{ data }, learned] = await Promise.all([
    supabaseAdmin.from("staff_profiles").select(`${NAME_COLUMNS}, status, employment_type`).eq("org_id", orgId).limit(300),
    aliasesByStaff(orgId),
  ]);
  return ((data ?? []) as Record<string, unknown>[])
    .map((s) => ({
      id: String(s.id),
      name: fullNameOf(s as never),
      preferred: typeof s.preferred_name === "string" ? s.preferred_name : null,
      aliases: learned.get(String(s.id)) ?? [],
      active: !/inactive|left|terminated|archived/i.test(`${s.status ?? ""} ${s.employment_type ?? ""}`),
    }))
    .filter((m) => m.name);
}

/** A person's bookings on one day, from the ServiceM8 mirror, with each job's number. */
export async function bookingsOn(orgId: string, staffId: string, day: string): Promise<DayBooking[]> {
  /* the staff link through note-move-read's door, loaded when asked: its chain reaches the session, which the
     eval runner (no session) can't load, so there a booking card says nothing about what it runs into */
  const { sm8StaffOfCard } = await import("@/lib/workboard/note-move-read");
  const staffUuid = await sm8StaffOfCard(orgId, staffId);
  if (!staffUuid) return [];
  const { data, error } = await supabaseAdmin
    .from("sm8_job_activities")
    .select("job_uuid, start_date, end_date")
    .eq("org_id", orgId)
    .eq("active", 1)
    .eq("activity_was_scheduled", 1)
    .in("staff_uuid", [...new Set([staffUuid, staffUuid.toLowerCase(), staffUuid.toUpperCase()])])
    .gte("start_date", `${day} 00:00:00`)
    .lte("start_date", `${day} 23:59:59`)
    .limit(30);
  if (error || !data?.length) return [];
  const rows = data as { job_uuid: string | null; start_date: string | null; end_date: string | null }[];
  const uuids = [...new Set(rows.map((r) => r.job_uuid).filter((u): u is string => !!u))];
  const { data: jobs } = await supabaseAdmin.from("sm8_jobs").select("uuid, generated_job_id").eq("org_id", orgId).in("uuid", uuids);
  const number = new Map(((jobs ?? []) as { uuid: string; generated_job_id: string | null }[]).map((j) => [j.uuid.toLowerCase(), j.generated_job_id]));
  return rows.flatMap((r) =>
    r.start_date && r.end_date && r.end_date.slice(0, 10) === day
      ? [{ job: number.get((r.job_uuid ?? "").toLowerCase()) ?? null, start: r.start_date.slice(11, 16), end: r.end_date.slice(11, 16) }]
      : [],
  );
}

/** What was said used, found in the price book through the phone's Used finder (loaded when asked, as above). */
export async function usedFound(orgId: string, words: string, jobUuid: string): Promise<UsedFound[] | null> {
  const { readUsedWords } = await import("@/lib/mobile/used-read");
  return readUsedWords(orgId, words, jobUuid);
}
