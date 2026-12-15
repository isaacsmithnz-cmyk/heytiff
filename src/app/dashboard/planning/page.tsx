import { redirect } from "next/navigation";
import { auth0 } from "@/lib/auth0";
import { can } from "@/lib/permissions-server";
import { loadPlanningYear } from "@/lib/planning/year-query";
import { YearBoard } from "@/components/planning/year-board";

/* PLANNING, the year (Isaac, 15 December 2026, B on
   https://claude.ai/artifact/MiEVqUSPtcWQdndRVUqsLq): Jobs' place in the
   sidebar, its List the Jobs table. Gated as Jobs is, by `workboard`;
   planning a job is making and changing jobs (`workboard_manage`). */

export default async function PlanningPage() {
  if (!(await can("workboard"))) redirect("/dashboard");
  const session = await auth0.getSession();
  const orgId = session?.orgId as string | undefined;
  if (!orgId) redirect("/dashboard");
  const [data, canPlan] = await Promise.all([loadPlanningYear(orgId), can("workboard_manage").catch(() => false)]);
  return <YearBoard data={data} canPlan={canPlan} />;
}
