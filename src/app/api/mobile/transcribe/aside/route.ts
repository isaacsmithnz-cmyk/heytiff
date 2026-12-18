import { ok, requireMobile } from "@/lib/mobile/auth";
import { readAsides } from "@/lib/mobile/talk-aside";

/* WHAT WAS HEARD, READ FOR TALK THAT ISN'T THE JOB (lib/mobile/talk-aside): beside the dictation door, for a job's
   Notes box. The words heard and the job in, the stretches that aren't about the job back, as they stand in the
   words, for the phone to mark in red. Nothing is written or kept; a read that fails marks nothing, and the words
   are in the box all the same. The job sheet's tier, as a note on the job is. */

export const maxDuration = 60;

export async function POST(request: Request) {
  const ctx = await requireMobile(request, "workboard");
  if (ctx instanceof Response) return ctx;
  const input = (await request.json().catch(() => null)) as { job?: unknown; text?: unknown } | null;
  const job = typeof input?.job === "string" ? input.job.trim() : "";
  const text = typeof input?.text === "string" ? input.text : "";
  if (!job || !text.trim()) return Response.json({ error: "Which job, and what was heard?" }, { status: 400, headers: { "cache-control": "no-store" } });
  const r = await readAsides(ctx.orgId, job, text);
  if (!r.ok) return Response.json({ error: r.error }, { status: r.status, headers: { "cache-control": "no-store" } });
  return ok({ aside: r.aside });
}
