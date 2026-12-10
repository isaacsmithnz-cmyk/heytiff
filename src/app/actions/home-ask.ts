"use server";

import { auth0 } from "@/lib/auth0";
import { can } from "@/lib/permissions-server";
import { staffProfileIdFor } from "@/lib/fleet/query";
import { supabaseAdmin } from "@/lib/supabase-server";
import { bookingZone } from "@/lib/integrations/sm8-booking-zone";
import { localNow } from "@/lib/integrations/sm8-booking-plan";
import { readBlankVisits } from "@/lib/dashboard/blank-visits";
import { fillInTitle } from "@/lib/dashboard/blank-visits-plan";
import { ringForTasks } from "@/lib/mobile/task-push";
import { makeTasks } from "./dashboard";

/* HOME'S "ASK <NAME>" on a site visit with no information: a task for the
   person who made the visit, on that job, saying what to fill in, and their
   phone rings with it.

   Asking someone else is giving them work, so it needs `team`, the gate
   makeTasks and giveTask hold (Isaac, 2026-09-25: only managers give a task
   away). The task is made by makeTasks itself, so it is saved, kept on the
   job and recorded in its history exactly as New › Task's is; the ring is
   ringForTasks', the same "<name> gave you a task" giveTask sends.

   Nothing in the request is taken on trust: the visit is read again, and
   only one that is on the list now, with what is missing now, is asked
   about. Asking twice gives back the task already open rather than a
   second one, since the row stays on Home until the visit is filled in. */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isRealDay(s: unknown): s is string {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

export async function askToFillIn(input: {
  jobUuid: string;
  staffId: string;
  day: string;
}): Promise<{ ok: true; taskId: string | null } | { ok: false; error: string }> {
  const jobUuid = typeof input?.jobUuid === "string" ? input.jobUuid.trim() : "";
  const staffId = typeof input?.staffId === "string" ? input.staffId.trim() : "";
  if (!UUID.test(jobUuid) || !UUID.test(staffId) || !isRealDay(input?.day)) return { ok: false, error: "That visit can't be found." };

  const session = await auth0.getSession();
  const orgId = session?.orgId as string | undefined;
  const userId = session?.user?.sub as string | undefined;
  if (!orgId || !userId) return { ok: false, error: "Not signed in." };
  const me = await staffProfileIdFor(orgId, userId);
  if (!me) return { ok: false, error: "Not signed in." };
  if (!(await can("team"))) return { ok: false, error: "You can't give tasks to other people." };

  /* today on the account's own clock, as the list was read */
  const zone = await bookingZone(orgId);
  const today = (zone.zone ? localNow(zone.zone, Date.now())?.slice(0, 10) : null) ?? new Date().toISOString().slice(0, 10);
  let visit;
  try {
    visit = (await readBlankVisits(orgId, today)).find((v) => v.jobUuid.toLowerCase() === jobUuid.toLowerCase() && v.staffId === staffId && v.day === input.day);
  } catch (err) {
    console.error(`[home-ask] couldn't read the visits for org ${orgId}: ${err instanceof Error ? err.message : String(err)}`);
    return { ok: false, error: "Couldn't check that visit. Try again." };
  }
  if (!visit) return { ok: false, error: "That visit isn't missing anything now." };

  const { data: jobRow } = await supabaseAdmin
    .from("sm8_jobs")
    .select("uuid, generated_job_id")
    .eq("org_id", orgId)
    .in("uuid", [...new Set([visit.jobUuid, visit.jobUuid.toLowerCase()])])
    .limit(1)
    .maybeSingle();
  const job = (jobRow as { uuid: string; generated_job_id: string | number | null } | null) ?? null;
  const jobKey = job?.uuid ?? visit.jobUuid;
  const title = fillInTitle(job?.generated_job_id != null ? String(job.generated_job_id) : null, visit.day, visit.missing);

  /* asked already and not done: that task, not another */
  const { data: open, error: openError } = await supabaseAdmin
    .from("tasks")
    .select("id")
    .eq("org_id", orgId)
    .eq("assigned_to", visit.staffId)
    .eq("sm8_job_uuid", jobKey)
    .eq("title", title)
    .eq("status", "open")
    .limit(1);
  const already = !openError ? ((open ?? []) as { id: string }[])[0] : undefined;
  if (already) return { ok: true, taskId: String(already.id) };

  const made = await makeTasks({ text: title, jobUuid: jobKey, forStaffId: visit.staffId });
  if (!made.ok) return made;
  await ringForTasks(orgId, me, [{ assigned_to: visit.staffId, title }]);
  return { ok: true, taskId: made.taskIds[0] ?? null };
}
