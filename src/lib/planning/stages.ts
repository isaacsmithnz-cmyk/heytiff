/* The stages a planned stretch of a project can be: a project's own stages
   (lib/workboard/stages) from the work's start to its handover. Before it's
   won and once it's done there is nothing to plan. */

import { PROJECT_STAGES } from "@/lib/workboard/stages";

export const PLAN_STAGES = PROJECT_STAGES.filter((s) => s !== "Quote" && s !== "Approved" && s !== "Complete");
