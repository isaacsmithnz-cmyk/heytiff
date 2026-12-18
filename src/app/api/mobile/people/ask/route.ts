import { staffProfileIdFor } from "@/lib/fleet/query";
import { ok, requireMobile } from "@/lib/mobile/auth";
import { askPeople } from "@/lib/workboard/note-asks";

/* WHO A NOTE CAN ASK (the notes and wrap-up mock, board S12 "Ask who?"):
   the workspace's members, the office first, then the owner, then the
   team, each with what they are, and never you (lib/workboard/note-asks).
   Names only, nothing to reach them by. Any member who may write on a job
   may read it. */
export async function GET(request: Request) {
  const ctx = await requireMobile(request, "workboard");
  if (ctx instanceof Response) return ctx;
  const me = await staffProfileIdFor(ctx.orgId, ctx.userId).catch(() => null);
  return ok({ people: await askPeople(ctx.orgId, me) });
}
