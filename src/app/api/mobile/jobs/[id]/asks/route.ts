import { resolveJobCard } from "@/lib/workboard/all-jobs-query";
import { staffProfileIdFor } from "@/lib/fleet/query";
import { ok, requireMobile } from "@/lib/mobile/auth";
import { asksSeen } from "@/lib/workboard/note-asks";

/* THE ASKS ON A JOB'S NOTES, SEEN (the notes and wrap-up mock, board S13:
   "Asked Jordan · seen 2:05 pm"). The phone's Notes says so when it shows
   the person asked a note that asks them: each such ask on the job is seen
   now, and its task has their "Got it" (lib/workboard/note-asks). Only
   your own asks: the job is a choice the phone hands in, read inside your
   workspace. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireMobile(request, "workboard");
  if (ctx instanceof Response) return ctx;
  const id = (await params).id.trim().slice(0, 80);
  if (!id) return Response.json({ error: "Which job?" }, { status: 400, headers: { "cache-control": "no-store" } });
  const [{ parentRemoteId }, me] = await Promise.all([resolveJobCard(ctx.orgId, id), staffProfileIdFor(ctx.orgId, ctx.userId).catch(() => null)]);
  const seen = me ? await asksSeen(ctx.orgId, parentRemoteId, me) : 0;
  return ok({ seen });
}
