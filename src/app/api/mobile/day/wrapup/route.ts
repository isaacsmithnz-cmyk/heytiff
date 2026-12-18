import { after } from "next/server";
import { notesViewerOf } from "@/lib/workboard/job-notes-query";
import { sm8NotesAllowed } from "@/lib/integrations/sm8-kinds";
import { offersSend } from "@/lib/integrations/sm8-write-plan";
import { senderWords } from "@/lib/integrations/sm8-note-words";
import { sendNoteOnToSm8 } from "@/lib/integrations/sm8-note-send-on";
import { sm8PressFromMobile } from "@/lib/integrations/sm8-press";
import { ok, requireMobile, type MobileCtx } from "@/lib/mobile/auth";
import { readWrapDay, sendWrapDay } from "@/lib/mobile/wrapup-day";
import { sendOf } from "@/lib/mobile/wrapup-day-plan";

/* THE WRAP-UP, ONE SCREEN FOR THE DAY (lib/mobile/wrapup-day). GET reads a
   day (`on`, any day gone by, or today): a card per job the person was on,
   HeyTiff's and ServiceM8's, filled from what Tiff heard in their notes.
   POST sends the whole day once, and settles it; sent twice, it's done once.
   `sm8Notes` says whether the wrap-up's line goes on to ServiceM8, and why
   not, as the job read says it. */

const no = (status: number, error: string) => Response.json({ error }, { status, headers: { "cache-control": "no-store" } });

async function sm8NotesOf(ctx: MobileCtx) {
  const viewer = sm8NotesAllowed() && ctx.caps.has("workboard") ? await notesViewerOf(ctx.orgId, ctx.userId).catch(() => null) : null;
  const sender = viewer?.sender ?? { state: "unknown" as const };
  return viewer && offersSend(viewer.state, "note") ? { ready: sender.state === "ready", why: senderWords(sender) } : null;
}

export async function GET(request: Request) {
  const ctx = await requireMobile(request);
  if (ctx instanceof Response) return ctx;
  const q = new URL(request.url).searchParams;
  const [day, sm8Notes] = await Promise.all([readWrapDay(ctx, q.get("on"), Date.now(), q.get("job")), sm8NotesOf(ctx)]);
  return ok({ ...day, sm8Notes });
}

export async function POST(request: Request) {
  const ctx = await requireMobile(request, "workboard");
  if (ctx instanceof Response) return ctx;
  const send = sendOf(await request.json().catch(() => null));
  if (!send) return no(400, "That wrap-up couldn’t be read.");
  try {
    const [sent, sm8Notes] = await Promise.all([sendWrapDay(ctx, send), sm8NotesOf(ctx)]);
    /* each job's one line on to ServiceM8, once, after the answer: a send twice finds it gone already */
    if (sm8Notes?.ready)
      for (const j of sent.jobs) if (j.noteId && !j.already) after(() => sendNoteOnToSm8(() => sm8PressFromMobile(ctx), ctx.orgId, j.noteId!, j.jobUuid));
    return ok({ ...sent, sm8Notes });
  } catch (err) {
    console.error(`[mobile] couldn't send the wrap-up: ${err instanceof Error ? err.message : String(err)}`);
    return no(500, err instanceof Error && /^Couldn/.test(err.message) ? err.message : "Couldn’t send the wrap-up. Try again.");
  }
}
