import { after } from "next/server";
import { resolveJobCard } from "@/lib/workboard/all-jobs-query";
import { sendNoteOnToSm8 } from "@/lib/integrations/sm8-note-send-on";
import { sm8PressFromMobile } from "@/lib/integrations/sm8-press";
import { ok, requireMobile } from "@/lib/mobile/auth";
import { dayFor, jobHeld } from "@/lib/mobile/used";
import { readEnding, sayEnding } from "@/lib/mobile/visit-ending";
import { tellOthersWrapped } from "@/lib/mobile/wrapped-others";
import { quoterToTell, tellQuoter } from "@/lib/mobile/quote-who";
import { dropQuoteJob, openQuoteJob, reviveQuoteJob, sayQuoteWords } from "@/lib/mobile/quote-job";
import { endingOf, quoteMove } from "@/lib/mobile/visit-ending-plan";

/* HOW THE VISIT ENDED (lib/mobile/visit-ending): GET is the answer already
   given for the job that day, the next visit booked and how the job is
   charged; POST says it, and it goes into the first line of the stretch's
   note. The job sheet's own tier, `workboard`, as a note on the job. The job
   is a choice the phone hands in, so it's only ever the caller's own
   workspace's, and one its mirror holds. */

const no = (status: number, error: string) => Response.json({ error }, { status, headers: { "cache-control": "no-store" } });

async function jobOf(orgId: string, raw: string): Promise<string | null> {
  const id = raw.trim().slice(0, 80);
  if (!id) return null;
  const { parentRemoteId } = await resolveJobCard(orgId, id);
  return (await jobHeld(orgId, parentRemoteId)) ? parentRemoteId : null;
}

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireMobile(request, "workboard");
  if (ctx instanceof Response) return ctx;
  const job = await jobOf(ctx.orgId, (await params).id);
  if (!job) return no(404, "That job isn't here.");
  const day = await dayFor(ctx.orgId, new URL(request.url).searchParams.get("day"));
  if (!day) return no(400, "Which day?");
  return ok(await readEnding(ctx.orgId, job, day));
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireMobile(request, "workboard");
  if (ctx instanceof Response) return ctx;
  const job = await jobOf(ctx.orgId, (await params).id);
  if (!job) return no(404, "That job isn't here.");
  const input = (await request.json().catch(() => null)) as { day?: unknown; line?: unknown; ending?: unknown; sendOn?: unknown } | null;
  const day = await dayFor(ctx.orgId, input?.day);
  if (!day) return no(400, "Which day?");
  const ending = endingOf(input?.ending);
  if (!ending) return no(400, "How did it end?");
  const line = typeof input?.line === "string" ? input.line.trim().slice(0, 300) : "";
  if (!line) return no(400, "Which visit?");
  try {
    const said = await sayEnding(ctx, job, day, line, ending);
    /* the note with the ending on to ServiceM8, as the wrap-up's own Save sends one: after the answer */
    if (said.written && input?.sendOn === true) after(() => sendNoteOnToSm8(() => sm8PressFromMobile(ctx), ctx.orgId, said.written!, job));
    /* the job's first wrap-up of the day: everyone else on it is asked if they've anything to add */
    if (said.first) after(() => tellOthersWrapped(ctx.orgId, job, day, said.by.staff, said.by.name).then(() => undefined));
    /* Quote needed first: whoever was picked to quote it hears so, once (lib/mobile/quote-who) */
    const quoter = quoterToTell(said.before, ending);
    if (quoter) after(() => tellQuoter(ctx.orgId, job, quoter, ending.detail.quoteWords, said.by.staff, said.by.name).then(() => undefined));
    /* Finished with something to quote: a Quote job of its own, the same client and site, once a job a day
       (lib/mobile/quote-job); taken off, it's stopped or ServiceM8 is told; new words, told those */
    const move = quoteMove(said.before, ending);
    const press = () => sm8PressFromMobile(ctx);
    if (move?.kind === "open")
      after(async () => {
        const r = await openQuoteJob(await press(), ctx.orgId, job, day, ending.detail.quoteWords);
        if (!r.ok) console.warn(`[mobile] no quote job from ${job} on ${day}: ${r.error}`);
        else if (move.revive && r.jobUuid) await reviveQuoteJob(press, ctx.orgId, ctx.userId, r.jobUuid, ending.detail.quoteWords);
      });
    if (move?.kind === "drop") after(() => dropQuoteJob(press, ctx.orgId, ctx.userId, job, day).then(() => undefined));
    if (move?.kind === "words") after(() => sayQuoteWords(press, ctx.orgId, ctx.userId, job, day, move.quoteJob, move.words));
    return ok(said.read);
  } catch (err) {
    return no(400, err instanceof Error ? err.message : "Couldn’t keep that. Try again.");
  }
}
