import { after } from "next/server";
import { resolveJobCard } from "@/lib/workboard/all-jobs-query";
import { writeJobNote } from "@/lib/workboard/job-note-write";
import { ok, requireMobile } from "@/lib/mobile/auth";
import { sendNoteOnToSm8 } from "@/lib/integrations/sm8-note-send-on";
import { sm8PressFromMobile } from "@/lib/integrations/sm8-press";
import { replaceWrapupNote } from "@/lib/mobile/wrapup-replace";
import { sm8NotesAllowed } from "@/lib/integrations/sm8-kinds";
import { readSm8WriteState } from "@/lib/integrations/sm8-writes";
import { offersSend } from "@/lib/integrations/sm8-write-plan";
import { NOTE_WORDS } from "@/lib/integrations/sm8-note-plan";
import { staffProfileIdFor } from "@/lib/fleet/query";
import { answerOnNote, askOnNote } from "@/lib/workboard/note-asks";
import { keepTiffLine } from "@/lib/mobile/tiff-line";

/* WRITING A NOTE ON A JOB from the phone: the job sheet's pen, on the
   phone's token (lib/workboard/job-note-write, which actions/job-notes
   addJobNote shares). The same tier as the sheet, `workboard`: writing on
   the job you are standing on is the whole feature. It lands in HeyTiff's
   diary for the job, and goes on to ServiceM8 only when the box's Save asks
   (`sendOn`).

   The job is a CHOICE the phone hands in, so it is only ever written on
   inside the caller's own workspace (a clone writes on the job it claims
   against, where the phone read it), and the write itself refuses a job the
   workspace's mirror doesn't hold. The phone mints the pen's id when it
   opens the box, so a double press, or a retry after a lost answer, is one
   note.

   `replaces: { on }`, from the day's wrap-up gone back to: the note already
   in for that stretch is taken back first, so the changed words are the one
   note (lib/mobile/wrapup-replace); the same words again change nothing.

   `replyTo`, a ServiceM8 note's uuid: the words are a REPLY to that note,
   which must mention you, and go to ServiceM8 as the job sheet's Reply goes
   (lib/integrations/sm8-note-entry replyToNote), behind the same gates
   (Isaac, 16 November 2026, bug 2: "Unable to reply to comments on this
   job"). The job route's `replyable` says which notes offer it.

   `askTo`, a staff card: the note ASKS that person (the notes and wrap-up
   mock, board S12 "Ask who?"): it is saved and goes to ServiceM8 as any
   note does, and the ask lands on their list (lib/workboard/note-asks).
   The note stands if the ask can't be made; `askError` says why.

   `answers`, one of our notes that asked you: these words answer it
   (board S13). They are a note like any other, and the ask is answered:
   its task ticked off, and the asker told.

   TIFF'S LINE (the notes and wrap-up mock, board S1; Isaac, 19 December
   2026: "just the symbol and her summary in bold"): once Saved has gone
   back, Tiff reads the note alone and keeps her one line on it, what she
   took from it (lib/mobile/tiff-line). The note stays as written. Not for
   a reply to ServiceM8 or a wrap-up's note, which say what they are. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireMobile(request, "workboard");
  if (ctx instanceof Response) return ctx;
  const no = (status: number, error: string) => Response.json({ error }, { status, headers: { "cache-control": "no-store" } });

  const id = (await params).id.trim().slice(0, 80);
  const input = (await request.json().catch(() => null)) as {
    body?: unknown;
    id?: unknown;
    sendOn?: unknown;
    replaces?: unknown;
    replyTo?: unknown;
    spoken?: unknown;
    askTo?: unknown;
    answers?: unknown;
  } | null;
  const body = typeof input?.body === "string" ? input.body : "";
  if (!id) return no(400, "Which job?");
  if (!body.trim()) return no(400, "Nothing to write.");
  if (input?.id !== undefined && typeof input.id !== "string") return no(400, "Couldn't save that note.");

  const { parentRemoteId } = await resolveJobCard(ctx.orgId, id);
  if (typeof input?.replyTo === "string") {
    const startedAt = Date.now();
    if (!sm8NotesAllowed()) return no(400, NOTE_WORDS.card.notesUnavailable);
    const press = await sm8PressFromMobile(ctx);
    if (!press) return no(401, "Not signed in.");
    const [state, { notOffered, replyToNote }] = await Promise.all([readSm8WriteState(ctx.orgId), import("@/lib/integrations/sm8-note-entry")]);
    if (!offersSend(state, "note")) return no(400, notOffered(state));
    const replied = await replyToNote(
      press,
      state,
      { jobUuid: parentRemoteId, sourceNoteUuid: input.replyTo, words: body, spoken: input.spoken === true, composeId: typeof input.id === "string" ? input.id : "" },
      startedAt
    );
    return replied.ok ? ok(replied.note) : no(400, replied.error);
  }
  const replacesOn = (input?.replaces as { on?: unknown } | null | undefined)?.on;
  try {
    if (typeof replacesOn === "string" && (await replaceWrapupNote(ctx, parentRemoteId, body, replacesOn)) === "same") return ok({ same: true });
    const note = await writeJobNote({
      orgId: ctx.orgId,
      userId: ctx.userId,
      jobUuid: parentRemoteId,
      body,
      composeId: input?.id as string | undefined,
    });
    /* Save, from the phone's box: the words as written, and on to ServiceM8
       as any job note goes, behind the same gate Tiff's filing has. The
       day's wrap-up asks for it here too, a note the person ticked for
       ServiceM8 (8 November 2026). The send goes after the answer: Saved never waits on ServiceM8 (Isaac,
       6 November 2026: "it should be instant if it's just writing it
       straight away"). */
    if (input?.sendOn === true) after(() => sendNoteOnToSm8(() => sm8PressFromMobile(ctx), ctx.orgId, note.id, parentRemoteId));
    if (typeof replacesOn !== "string") after(() => keepTiffLine(ctx.orgId, note.id, note.text, note.at));
    const askTo = typeof input?.askTo === "string" ? input.askTo.trim() : "";
    const answers = typeof input?.answers === "string" ? input.answers.trim() : "";
    if (askTo || answers) {
      const me = await staffProfileIdFor(ctx.orgId, ctx.userId).catch(() => null);
      if (askTo) {
        const asked = me
          ? await askOnNote({ orgId: ctx.orgId, noteId: note.id, jobUuid: parentRemoteId, asker: me, to: askTo, words: note.text })
          : { ok: false as const, error: "You need a staff card in HeyTiff to ask someone. The note is saved." };
        return ok(asked.ok ? note : { ...note, askError: asked.error });
      }
      if (me) await answerOnNote({ orgId: ctx.orgId, askNoteId: answers, answerNoteId: note.id, jobUuid: parentRemoteId, by: me, words: note.text });
    }
    return ok(note);
  } catch (err) {
    return no(400, err instanceof Error ? err.message : "Couldn't save that note.");
  }
}
