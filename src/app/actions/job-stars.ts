"use server";

import { auth0 } from "@/lib/auth0";
import { can } from "@/lib/permissions-server";
import { isStarred, setStar, type StarResult } from "@/lib/jobs/job-stars";

/* STAR A JOB from the web: the job page's Actions › Star the job (rule 53:
   Actions holds what's done to the record itself, its pin among them).
   Yours alone, as the phone's (lib/jobs/job-stars), behind the job page's
   own gate. */
export async function starJob(jobUuid: string, on: boolean): Promise<StarResult> {
  if (!(await can("workboard"))) return { ok: false, error: "You don't have access to jobs." };
  const session = await auth0.getSession();
  const orgId = session?.orgId as string | undefined;
  const userId = session?.user?.sub as string | undefined;
  if (!orgId || !userId) return { ok: false, error: "Sign in again to star it." };
  if (typeof jobUuid !== "string" || typeof on !== "boolean") return { ok: false, error: "Which job?" };
  return setStar({ orgId, userId }, jobUuid, on);
}

/** Whether you starred a job, for a place that shows its star without having read it (the Schedule's pop-up, bug 154):
    false where it can't be read, so the star is offered rather than hidden. */
export async function jobStarred(jobUuid: string): Promise<boolean> {
  if (!(await can("workboard"))) return false;
  const session = await auth0.getSession();
  const orgId = session?.orgId as string | undefined;
  const userId = session?.user?.sub as string | undefined;
  if (!orgId || !userId || typeof jobUuid !== "string" || !jobUuid.trim()) return false;
  return isStarred({ orgId, userId }, jobUuid.trim()).catch(() => false);
}
