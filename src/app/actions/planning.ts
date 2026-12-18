"use server";

/* PLANNING'S WRITES: a job's months (docs/migrations/job_months.sql). A drop
   from To plan onto a month, the form's stage and months, and taking a
   stretch off. Gated as making and changing jobs is (`workboard_manage`).
   Every stretch is kept to halves (tidyStretch); a stage is one of a
   project's, or none. */

import { revalidatePath } from "next/cache";
import { auth0 } from "@/lib/auth0";
import { supabaseAdmin } from "@/lib/supabase-server";
import { can } from "@/lib/permissions-server";
import { tidyStretch } from "@/lib/planning/year";
import { PLAN_STAGES } from "@/lib/planning/stages";

export type PlanResult = { ok: true; id: string } | { ok: false; error: string };

const NO_TABLE = new Set(["42P01", "PGRST205"]);

async function context(): Promise<{ orgId: string; userId: string } | { error: string }> {
  const session = await auth0.getSession();
  const orgId = session?.orgId as string | undefined;
  const userId = session?.user?.sub as string | undefined;
  if (!orgId || !userId) return { error: "Not signed in." };
  if (!(await can("workboard_manage"))) return { error: "You can't plan jobs." };
  return { orgId, userId };
}

const stageOf = (s: unknown): string | null | undefined =>
  s === null || s === "" || s === undefined ? null : typeof s === "string" && (PLAN_STAGES as readonly string[]).includes(s) ? s : undefined;

const failed = (error: { code?: string } | null): PlanResult => ({
  ok: false,
  error: error && NO_TABLE.has(error.code ?? "") ? "Planning isn't set up on this account yet." : "That didn't save. Try again.",
});

/** Plan a job: a stretch of its year, with a stage or none. */
export async function planJob(input: { jobUuid: string; startsOn: string; endsOn: string; stage?: string | null }): Promise<PlanResult> {
  const ctx = await context();
  if ("error" in ctx) return { ok: false, error: ctx.error };
  const stretch = tidyStretch(input.startsOn, input.endsOn);
  const stage = stageOf(input.stage);
  if (!stretch || stage === undefined || typeof input.jobUuid !== "string" || !input.jobUuid) return { ok: false, error: "Those months don't make a plan." };

  const { data: job } = await supabaseAdmin.from("sm8_jobs").select("uuid").eq("org_id", ctx.orgId).eq("uuid", input.jobUuid).maybeSingle();
  if (!job) return { ok: false, error: "That job is no longer here." };

  const { data, error } = await supabaseAdmin
    .from("job_months")
    .insert({
      org_id: ctx.orgId,
      job_remote_id: input.jobUuid,
      stage,
      starts_on: stretch.startsOn,
      ends_on: stretch.endsOn,
      created_by_user_id: ctx.userId,
    })
    .select("id")
    .single();
  if (error || !data) return failed(error);
  revalidatePath("/dashboard/planning");
  return { ok: true, id: (data as { id: string }).id };
}

/** Change a stretch: its months and its stage. */
export async function changePlan(input: { id: string; startsOn: string; endsOn: string; stage?: string | null }): Promise<PlanResult> {
  const ctx = await context();
  if ("error" in ctx) return { ok: false, error: ctx.error };
  const stretch = tidyStretch(input.startsOn, input.endsOn);
  const stage = stageOf(input.stage);
  if (!stretch || stage === undefined) return { ok: false, error: "Those months don't make a plan." };
  const { data, error } = await supabaseAdmin
    .from("job_months")
    .update({ stage, starts_on: stretch.startsOn, ends_on: stretch.endsOn, updated_at: new Date().toISOString() })
    .eq("org_id", ctx.orgId)
    .eq("id", input.id)
    .select("id")
    .maybeSingle();
  if (error) return failed(error);
  if (!data) return { ok: false, error: "That plan is no longer here." };
  revalidatePath("/dashboard/planning");
  return { ok: true, id: input.id };
}

/** Take a stretch off; what it was comes back, for Undo. */
export async function removePlan(id: string): Promise<PlanResult & { was?: { jobUuid: string; stage: string | null; startsOn: string; endsOn: string } }> {
  const ctx = await context();
  if ("error" in ctx) return { ok: false, error: ctx.error };
  const { data, error } = await supabaseAdmin
    .from("job_months")
    .delete()
    .eq("org_id", ctx.orgId)
    .eq("id", id)
    .select("job_remote_id, stage, starts_on, ends_on")
    .maybeSingle();
  if (error) return failed(error);
  if (!data) return { ok: false, error: "That plan is no longer here." };
  const row = data as { job_remote_id: string; stage: string | null; starts_on: string; ends_on: string };
  revalidatePath("/dashboard/planning");
  return { ok: true, id, was: { jobUuid: row.job_remote_id, stage: row.stage, startsOn: row.starts_on, endsOn: row.ends_on } };
}
