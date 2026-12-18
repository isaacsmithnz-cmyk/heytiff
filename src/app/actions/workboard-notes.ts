"use server";

import { taskWords } from "@/lib/dashboard/task-words";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { projectHref } from "@/lib/shell/links";
import { revalidateHome } from "@/lib/shell/revalidate-home";
import { auth0 } from "@/lib/auth0";
import { ringForTasks } from "@/lib/mobile/task-push";
import { supabaseAdmin } from "@/lib/supabase-server";
import { can, getDbRole } from "@/lib/permissions-server";
import type { Capability } from "@/lib/permissions";
import { staffIdFor } from "@/lib/workboard/projects-query";
import {
  clean,
  isAnyone,
  isEmptyProposal,
  isSeverity,
  peopleNamed,
  readNote,
  whoOptions,
  type NoteContext,
  type NoteFollow,
  type NoteProposal,
  type NoteStaff,
  type Severity,
  type WhoAsk,
} from "@/lib/workboard/note-brain";
import { findNamedJobs } from "@/lib/workboard/note-job-server";
import { foundJobLine, namedJobLabel, notFoundLine, pickNamedJob, type JobNamed, type JobPick, type JobsFound } from "@/lib/workboard/note-job";
import { todayInZone } from "@/lib/workboard/dates";
import { getSm8Timezone } from "@/lib/workboard/query";
import { fullNameOf } from "@/lib/staff/name";
import { aliasFromAnswer, normAlias } from "@/lib/staff/aliases";
import { aliasesByStaff, learnAlias } from "@/lib/staff/aliases-query";
import { NAME_COLUMNS } from "@/lib/dashboard/tasks-query";
import { ACTED_KINDS } from "@/lib/dashboard/task-events";
import { nextDayFor, remindAtFrom, isRemindKind } from "@/lib/dashboard/reminders";
import { workdayHours } from "@/lib/dashboard/reminders-query";
import { jobCandidates } from "@/lib/dashboard/job-candidates";
import { fmtAuWeekdayDayMonth } from "@/lib/au-dates";
import { publishFieldNote } from "@/lib/tiff/field-notes";
import { jobHistory } from "@/lib/brain/tools";
import { fromLines } from "@/lib/workboard/note-lines";
import { describeJob, matchedJobs } from "@/lib/workboard/note-match";
import {
  jobBound,
  filesNothing,
  onlyMoves,
  planRows,
  storedProposal,
  toConfirmed,
  toDraft,
  withoutRows,
} from "@/lib/workboard/note-draft";
import {
  APPLIED_V,
  appliedOf,
  onlyTodos,
  bookedVisits,
  doorsOf,
  filedCosts,
  freshIssueIds,
  movedBookings,
  startedOn,
  stillThere,
  takesBack,
  textKey,
  undoBlocked,
  undoSummary,
  type IssueBump,
  type NoteDoor,
  type NowRow,
  type TextWrite,
} from "@/lib/workboard/note-applied";
import {
  KEPT_AS_SAID,
  REPLIES_MAX,
  NO_JOB,
  WHICH_JOB,
  sayWithoutQuestion,
  doneLine,
  earlierTurns,
  isTiffRoom,
  repliesIn,
  roomOf,
  turn,
  turnsOf,
  withTurns,
  type EarlierTurn,
  type TiffRoom,
  type Turn,
} from "@/lib/workboard/note-turns";
import { sm8NotesAllowed } from "@/lib/integrations/sm8-kinds";
import { fmtTime } from "@/lib/integrations/sm8-booking-plan";
import {
  ANOTHER_TIME,
  VISIT_ASIDE,
  WHAT_TIME,
  bookTaskDetail,
  bookTaskTitle,
  lengthOf,
  startFromWords,
  visitCards,
  visitDayQuestion,
  visitDoneLine,
  visitQuestion,
  visitRefusedLine,
  visitUndoneLine,
  workTitle,
  type ProposedVisit,
  type VisitCard,
  type VisitMade,
} from "@/lib/workboard/note-visit";
import { bookVisit, crewStarts, visitRoute, type VisitRoute } from "@/lib/workboard/note-visit-book";
import { takeBackBooking } from "./booking-sm8";
import {
  costCards,
  costDoneLine,
  costGap,
  costQuestion,
  costRefusedLine,
  costTaskDetail,
  costTaskTitle,
  costUndoneLine,
  effectiveCost,
  receiptOf,
  RECEIPT_COST,
  type CostCard,
  type CostMade,
  type NoteReceipt,
  type ProposedCost,
} from "@/lib/workboard/note-cost";
import { claimCost, costRoute, readNoteReceipt, type ClaimJob } from "@/lib/workboard/note-cost-file";
import { cancelClaim } from "./expenses";
import { isCancellable, isExpenseStatus } from "@/lib/expenses/claim";
import {
  variationCards,
  variationDoneLine,
  variationRefusedLine,
  variationTaskDetail,
  variationTaskTitle,
  variationUndoneLine,
  type ProposedVariation,
  type VariationCard,
  type VariationMade,
} from "@/lib/workboard/note-variation";
import { startNoteVariation, variationRoute } from "@/lib/workboard/note-variation-start";
import { VARIATION_KEPT, dropVariation, readByHand, variationDraft } from "@/lib/quotes/lines-job-server";
import { UNDO_HOLD_COLUMNS, undoHeldBySm8, type CreateRow } from "@/lib/integrations/sm8-note-plan";
import { sm8PressFromSession } from "@/lib/integrations/sm8-press";
import { queueNoteTakeBack } from "./sm8-note-queue";
import { sendNoteOnToSm8 } from "@/lib/integrations/sm8-note-send-on";
import { sm8Roster, staffDisplayNames } from "@/lib/workboard/job-notes-query";
import { jobNoteWords } from "@/lib/workboard/note-tidy";
import {
  LEFT_LINE,
  MOVE_IT,
  MOVE_PICKS,
  NEITHER,
  NOT_NOW,
  bookingLabel,
  bookingsThatFit,
  isSelf,
  moveAnswer,
  moveAskOf,
  moveQuestion,
  moveTo,
  movedLine,
  whenWords,
  whichQuestion,
  noneFitLine,
  type MoveAsk,
  type MoveMade,
  type ProposedMove,
} from "@/lib/workboard/note-move";
import { comingBookingsOf, sm8StaffOfCard } from "@/lib/workboard/note-move-read";
import { changeSchedule } from "@/lib/mobile/schedule-change";
import { changeAllowed } from "@/lib/mobile/schedule-gate";
import type { MobileCtx } from "@/lib/mobile/auth";
import { findCustomers } from "@/lib/customers/find-server";
import { checkPlace } from "@/lib/address/places-proxy";
import type { PlaceCheck } from "@/lib/address/place-check";
import { mapAsked, newJobStep, type NewJobStep } from "@/lib/workboard/new-job-check";
import { FUEL_RECEIPT, NO_RECEIPT, confirmAsk, confirms, skillGap, skillsToTakeBack, type ProposedSkill, type SkillMade } from "@/lib/workboard/note-skills";
import { addToQuote, doSkill, undoSkill } from "@/lib/workboard/note-skills-file";

/* Smart Notes — capture, route, file, take back.

   THE SHAPE OF THE SAFETY MODEL: `routeNote` only ever WRITES THE NOTE and
   returns a proposal. `applyConfirmed` is the single writer that turns a
   proposal into tasks, flags and entries, and it is only ever handed what
   `fileNote` builds from the proposal STORED on the note, minus the rows the
   person took off — never a payload the model or a browser shaped. Nothing
   reviews what it files (Isaac, 2026-09-25: filing live, with Undo as the
   safety net), so the questions Tiff asks when a person or a job is unclear,
   and `undoNote`, are what stand between a misheard word and work assigned
   to the wrong person.

   TWO TIERS, both capabilities (house doctrine, never a role check):
     `workboard`         dictate a note, file your own, clear a flag.
                         Capturing your own day is the whole feature.
     `workboard_manage`  nothing extra here yet — deliberately. Everything a
                         note applies (a task, a bullet, a flag) is something
                         the person on site is entitled to record.

   THE TIFF MODAL IS THE ONE DOOR. Its notes are conversations — `turns` —
   and it reaches this file through `routeNote` (a new note), `continueNote`
   (a reply routes the whole note again), `fileNote` (files the stored
   proposal the moment nothing is left to ask), `undoNote` (takes back what
   a note filed), `keepWords` (the plain Save), `publishNoteKb` (the one row
   that waits for a press) and `dismissNote` (walking away). The review
   card's door — `applyNote`, `answerClarify`, `keepNoteOnJob` and
   `keepNoteForMe` — went with the old capture UI (2026-09-27); the rows it
   filed read as they always did. */

export type NoteTarget = {
  /** `job` is a SERVICEM8 job, and it is the odd one out: the other three are
      HeyTiff rows with a `notes` column a note can be appended to, and the
      mirror is read-only by charter. So a note written on a job stays in
      `workboard_notes` and the job card's DIARY reads it back — the job's
      written record is the feed, not a column. */
  kind: "none" | "project" | "visit" | "agreement" | "job";
  id?: string | null;
};

export type RouteResult =
  | {
      ok: true;
      noteId: string;
      proposal: NoteProposal;
      staff: NoteStaff[];
      /** The conversation so far, Tiff's line last. */
      turns: Turn[];
    }
  | {
      ok: false;
      error: string;
      /** Routing failed and the words were filed as they were said, so they
          are in the diary and nothing is lost. */
      kept?: boolean;
      /** With `kept`: the note they were filed as, so the diary lands it
          lit, as it does every other note the modal filed. */
      noteId?: string;
    };

export type ApplyResult = { ok: true; summary: string } | { ok: false; error: string };

/** A question `fileNote` asks instead of filing. A job answer carries the
    job, so the modal can file it straight back; a person is a reply. */
export type FileAsk = {
  question: string;
  /** `visit`: an answer to "which time?" (note-visit). The start it books,
      or null for "Another time", which asks for one. Sent back to
      `answerVisit` as its label, the words the button showed. */
  options: { label: string; target?: NoteTarget; visit?: { index: number; start: string | null } }[];
  /** The answers are people, drawn as one dropdown (bug 88; note-brain's
      `WHO_LABEL`): "Anyone" first for someone to go, then the team. */
  who?: WhoAsk;
};

export type FileResult =
  /** `visits`: the cards of the visits it made, each with its own Undo
      (`undoVisit`). `ask`: a visit with no clear time, asked once the rest
      is filed (decision 13); its answer goes to `answerVisit`. */
  /** `costs`: the cards of the costs it recorded, each with its own Undo
      (`undoCost`). `variations`: the variations it started, each with Open
      (the quote page on it) and its own Undo (`undoVariation`). */
  | {
      ok: true;
      summary: string;
      doors: NoteDoor[];
      turns: Turn[];
      visits?: VisitCard[];
      costs?: CostCard[];
      variations?: VariationCard[];
      /** What Tiff's skills did (note-skills). */
      skills?: SkillMade[];
      ask?: FileAsk;
      /** Filed with `library` (the phone): each "For everyone" entry, by its
          place in the plan, and whether it is in the Library now. */
      library?: { index: number; added: boolean }[];
    }
  /** `turns` when it asked: the conversation with the question on the end. */
  | { ok: false; error: string; ask?: FileAsk; turns?: Turn[] };

export type UndoResult =
  | { ok: true; summary: string; turns: Turn[] }
  /** `turns` when it had been taken back already: the conversation as it
      now stands, Tiff's "taken back" line on the end. */
  | { ok: false; error: string; turns?: Turn[] };

export type KeepResult = { ok: true; noteId: string } | { ok: false; error: string };

export type PublishKbResult =
  | { ok: true; documentId: string; summary: string }
  | { ok: false; error: string };

const NOT_SIGNED_IN = "Not signed in.";
const IN_LIBRARY_ALREADY = "That's already in the Library.";
const NO_ACCESS = "You don't have access to Jobs.";
const GONE = "That note is no longer here.";
const NOT_YOURS = "That note isn't yours.";

/** Why a note can't be answered or filed any more, by where it ended up. */
const SETTLED: Record<string, string> = {
  applied: "That note has already been filed.",
  dismissed: "That note was set aside.",
  undone: "That note was taken back.",
};

type Ctx = { orgId: string; userId: string; staffId: string | null };

async function context(): Promise<Ctx | null> {
  const session = await auth0.getSession();
  const orgId = session?.orgId as string | undefined;
  const userId = session?.user?.sub as string | undefined;
  if (!orgId || !userId) return null;
  return { orgId, userId, staffId: await staffIdFor(orgId, userId) };
}

function refresh(target?: NoteTarget) {
  revalidatePath("/dashboard/jobs");
  if (target?.kind === "project" && target.id) {
    revalidatePath(projectHref(target.id));
  }
  /* Agreement and visit notes need nothing beyond the board: an agreement now
     opens in a sheet ON the board rather than at a route of its own, so the
     path this used to revalidate no longer exists. */
}

/** The modal's writes land on Home as well — the diary, the tasks, the list —
    so Home is refreshed with the board. */
function refreshHome(target?: NoteTarget) {
  refresh(target);
  revalidateHome();
}

/* The shaper's own trimmer — same rule on the browser's payload as on the
   model's, which is the point of importing it rather than restating it. */
const trim = clean;

/** The people a note may assign work to — first names are how it will say
    them, so the full name is what the matcher needs.

    Resolved through `fullNameOf`, not by reading `full_name` directly:
    first/last are the source of truth and `full_name` is a DERIVED column, so
    a row whose derived copy is blank or stale would otherwise be dropped here
    and that person could never be given work by voice. */
async function assignableStaff(orgId: string): Promise<NoteStaff[]> {
  const [{ data }, learned] = await Promise.all([
    supabaseAdmin
      .from("staff_profiles")
      .select(NAME_COLUMNS)
      .eq("org_id", orgId)
      .limit(200),
    aliasesByStaff(orgId),
  ]);
  return ((data ?? []) as Record<string, unknown>[])
    .map((s) => ({ id: String(s.id), fullName: fullNameOf(s), aliases: namesGoneBy(s, learned.get(String(s.id)) ?? []) }))
    .filter((s) => s.fullName);
}

/** THE NAMES A PERSON GOES BY, for the router: the preferred name on their
    card, where it isn't just their first name, then every nickname Tiff has
    learned or the card lists — each once. */
function namesGoneBy(row: Record<string, unknown>, learned: readonly string[]): string[] {
  const first = normAlias(fullNameOf(row).split(" ")[0] ?? "");
  const preferred = typeof row.preferred_name === "string" ? row.preferred_name.trim() : "";
  const all = [...(preferred && normAlias(preferred) !== first ? [preferred] : []), ...learned];
  return all.filter((n, i) => all.findIndex((m) => normAlias(m) === normAlias(n)) === i);
}

/** The author of a note, as the router needs to see them, plus the working day
    a vague time resolves against.

    ONE READ FOR BOTH BECAUSE THEY ARE ONE FACT: "remind me" and "morning" are
    both statements about the person holding the phone. Every routing call makes
    it — the first pass and every clarify round — or answering "which Lyle?"
    would quietly cost the note its author and turn a saved reminder back into
    the unassignable task this feature exists to fix. */
async function authorContext(
  orgId: string,
  staffId: string | null,
  staff: NoteStaff[],
): Promise<{ author?: NoteStaff; dayStart: string; dayEnd: string }> {
  const day = await workdayHours(orgId, staffId);
  /* Taken from the roster rather than read separately, so the name the model is
     told is speaking is exactly the name it can assign work to. A staff member
     with no readable name is not in `staff` and gets no author line — the
     router falls back to its old behaviour rather than to a wrong person. */
  const author = staffId ? staff.find((s) => s.id === staffId) : undefined;
  return { author, dayStart: day.start, dayEnd: day.end };
}

/** The row a target names, and the column that names it. Three call sites had
    this ternary written out by hand, which is three chances for one of them
    to disagree about where a visit lives.

    A ServiceM8 job is keyed by `uuid`, not `id` — its table is somebody
    else's, mirrored. Writing that difference down HERE is the whole reason
    this map exists: the moment a job became a target, every hand-written
    `.eq("id", …)` would have quietly matched nothing. */
const TARGETS = {
  project: { table: "projects", id: "id" },
  visit: { table: "maintenance_visits", id: "id" },
  agreement: { table: "maintenance_agreements", id: "id" },
  job: { table: "sm8_jobs", id: "uuid" },
} satisfies Record<Exclude<NoteTarget["kind"], "none">, { table: string; id: string }>;

/** The three targets that own a `notes` column a note can be appended to.
    A ServiceM8 job is NOT one of them — see the type's own note. */
function writableNotesTable(kind: NoteTarget["kind"]): string | null {
  return kind === "project" || kind === "visit" || kind === "agreement"
    ? TARGETS[kind].table
    : null;
}

/** Resolve a note's target inside the caller's org. An id from a browser
    names a CHOICE; this decides whether it's a real one. */
async function resolveTarget(orgId: string, target: NoteTarget): Promise<NoteTarget | null> {
  if (target.kind === "none" || !target.id) return { kind: "none", id: null };
  const { table, id } = TARGETS[target.kind];
  const { data } = await supabaseAdmin
    .from(table)
    .select(id)
    .eq("org_id", orgId)
    .eq(id, target.id)
    .maybeSingle();
  return data ? target : null;
}

/* ---------------- capture + route ---------------- */

/** Everything the router is told about a note besides its words: who can be
    given work, who is speaking, the job and what the workspace already knows
    about it. One function because every read of a note makes it — the first
    pass and every reply — and an answer to "which Lyle?" must not cost the
    model everything it knew about the job.

    Four independent reads against a remote database, so they go together
    rather than one after another — the person is watching a spinner. The
    history read is the router's MEMORY: what this job's issues are already
    called, what's flagged, what was said last visit. Before it, "tripped
    again" reached the model with no again. */
async function routingContext(
  ctx: Ctx,
  target: NoteTarget,
  extra: Pick<NoteContext, "room" | "askWho" | "speak" | "earlier" | "receipt">,
): Promise<{ note: NoteContext; staff: NoteStaff[] }> {
  const [staff, label, tz, history, roster] = await Promise.all([
    assignableStaff(ctx.orgId),
    targetLabel(ctx.orgId, target),
    getSm8Timezone(ctx.orgId),
    jobHistory(ctx.orgId, target),
    /* the ServiceM8 handles a job's note may mention */
    target.kind === "job" ? sm8Roster(ctx.orgId).catch(() => []) : Promise.resolve([]),
  ]);
  const who = await authorContext(ctx.orgId, ctx.staffId, staff);
  return {
    staff,
    note: {
      staff,
      ...who,
      targetLabel: label ?? undefined,
      todayISO: todayInZone(tz),
      equipment: history.equipment.length ? history.equipment : undefined,
      ...(roster.length ? { handles: roster.map((p) => ({ name: p.name, handle: p.handle })) } : {}),
      history: {
        issues: history.issues.map((i) => ({
          summary: i.summary,
          occurrences: i.occurrences,
          lastSeen: i.lastSeen,
        })),
        flags: history.flags.map((f) => f.message),
        recentNotes: history.recentNotes,
      },
      /* What the modal's reads turn on: a task with nobody on it is asked
         about, Tiff says her line, and where it was said is a hint. */
      ...(extra.room ? { room: extra.room } : {}),
      ...(extra.askWho ? { askWho: true } : {}),
      ...(extra.speak ? { speak: true } : {}),
      ...(extra.earlier?.length ? { earlier: extra.earlier } : {}),
      ...(extra.receipt ? { receipt: true } : {}),
    },
  };
}

/** Store the note, then ask the brain what it means. The note row is written
    BEFORE the model runs and kept whatever the model says, because the words
    someone spoke are the valuable thing — routing is an enhancement on top.

    Every note is the Tiff modal's: it keeps `turns` (your words, then Tiff's
    line: `speak`), a task with nobody on it becomes a question rather than a
    row for a dropdown the modal doesn't have (`askWho`), `room` is a hint
    about what a bare instruction means, and a routing failure files the
    words as they were said instead of leaving them pending where nothing
    reads them. (The review card's door routed without any of that, and went
    with the old capture UI, 2026-09-27.)

    `before` is the modal's conversation ahead of these words, when Tiff has
    already answered or filed something in it: the router reads the new note
    by it and files nothing from it. Shaped here again (`earlierTurns`), as
    the browser sent it.

    `receiptId` is a receipt photo sent with the words (v2 step 6, slice C):
    a `documents` row of kind `receipt` the speaker uploaded, as the expense
    form uploads one (`uploadFile(file, "receipt")`). It is read by today's
    receipt reader while the router reads the words, and kept on the note's
    proposal as `receipt`, so the cost lane files with the receipt's figures
    and the photo on the claim (note-cost). */
export async function routeNote(input: {
  transcript: string;
  target: NoteTarget;
  source?: "text" | "voice";
  room?: TiffRoom;
  before?: readonly EarlierTurn[];
  receiptId?: string;
}): Promise<RouteResult> {
  const ctx = await context();
  if (!ctx) return { ok: false, error: NOT_SIGNED_IN };
  if (!(await can("workboard"))) return { ok: false, error: NO_ACCESS };

  const transcript = trim(input.transcript, 8000);
  if (!transcript) return { ok: false, error: "There was nothing in that note." };

  const target = await resolveTarget(ctx.orgId, input.target);
  if (!target) return { ok: false, error: "That isn't something in this workspace." };

  const room = isTiffRoom(input.room) ? input.room : undefined;
  const said: Turn = { ...turn("you", transcript), ...(room ? { room } : {}) };

  const { data, error } = await supabaseAdmin
    .from("workboard_notes")
    .insert({
      org_id: ctx.orgId,
      author_id: ctx.staffId,
      target_kind: target.kind,
      target_id: target.id ?? null,
      transcript,
      source: input.source === "voice" ? "voice" : "text",
      /* NO `is_debrief`. There is one door now (Isaac, 2026-09-24: "the
         diary, tasks and HeyTiff chat window should assist with that"), so
         there is nothing to record about which one the words came through.
         The column is gone (note_is_debrief_drop.sql, applied 2026-09-27),
         and a `debrief` key that a stale page or a direct POST still sends
         is read by nothing here. */
      turns: [said],
    })
    .select("id")
    .single();
  if (error || !data) return { ok: false, error: "Couldn't save that note." };
  const noteId = (data as { id: string }).id;

  /* the receipt is read beside the words, never after them */
  const receiptId = typeof input.receiptId === "string" ? input.receiptId.trim().slice(0, 64) : "";
  const reading = receiptId ? readNoteReceipt(ctx.orgId, ctx.staffId, receiptId) : null;
  const routing = await routingContext(ctx, target, {
    room,
    askWho: true,
    speak: true,
    earlier: earlierTurns(input.before),
    ...(receiptId ? { receipt: true } : {}),
  });
  const read = await readNote(transcript, routing.note);
  const receipt = reading ? await reading : null;

  if (!read.ok) {
    /* The router failed, the note did not. Its words are filed as said —
       the same row `keepWords` writes — and Tiff says so. Only with a staff
       card: the diary reads by author, and a row with none is a diary entry
       nobody can see, so that note stays pending with no proposal. */
    if (ctx.staffId) {
      const turns = [said, turn("tiff", KEPT_AS_SAID)];
      await supabaseAdmin
        .from("workboard_notes")
        .update({ status: "applied", applied: {}, applied_at: new Date().toISOString(), turns })
        .eq("org_id", ctx.orgId)
        .eq("id", noteId);
      refreshHome(target);
      return { ok: false, error: KEPT_AS_SAID, kept: true, noteId };
    }
    refresh(target);
    return { ok: false, error: read.error };
  }

  const landed = await landOnNamedJob(ctx.orgId, target, read.proposal);
  const proposal = landed.proposal;
  /* a photo that couldn't be found is said, never dropped in silence */
  const turns = withTurns(
    [said],
    turn("tiff", proposal.say),
    ...(receipt && !receipt.ok ? [turn("tiff", receipt.error)] : []),
  );
  await supabaseAdmin
    .from("workboard_notes")
    .update({
      proposal: withNoteReceipt(proposal, receipt?.ok ? receipt.receipt : null),
      status: proposal.clarify ? "clarifying" : "pending",
      turns,
      ...(landed.target !== target ? { target_kind: landed.target.kind, target_id: landed.target.id ?? null } : {}),
    })
    .eq("org_id", ctx.orgId)
    .eq("id", noteId);

  refresh(landed.target);
  return { ok: true, noteId, proposal, staff: routing.staff, turns };
}

/** The jobs the words name, and which one that is (note-job). A failed
    read finds nothing, and the note goes on as it was said. */
async function namedJob(orgId: string, named: JobNamed): Promise<{ found: JobsFound; pick: JobPick }> {
  const found = await findNamedJobs(orgId, named).catch((): JobsFound => ({ jobs: [], noClient: false }));
  return { found, pick: pickNamedJob(found.jobs, named) };
}

/** A NOTE SAID ON NO JOB THAT NAMES ONE LANDS ON IT as it is read (bugs 77,
    87, 88): the job is found among the business's ServiceM8 jobs, finished
    ones too, and her line starts with which it is, so she says the job
    before she asks anything. Several or none are left to `fileNote`, which
    asks which, or says what she looked for. */
async function landOnNamedJob(
  orgId: string,
  target: NoteTarget,
  proposal: NoteProposal,
): Promise<{ target: NoteTarget; proposal: NoteProposal }> {
  if ((target.kind !== "none" && target.id) || !proposal.jobNamed || isEmptyProposal(proposal) || onlyMoves(proposal)) {
    return { target, proposal };
  }
  const { pick } = await namedJob(orgId, proposal.jobNamed);
  if (pick.kind !== "one") return { target, proposal };
  return {
    target: { kind: "job", id: pick.job.uuid },
    proposal: { ...proposal, say: [foundJobLine(pick.job), proposal.say].filter((w) => w.trim()).join(" ") },
  };
}

/** The proposal as it is stored, with the note's receipt beside its lanes
    (as `visitAsks` sits): a reply routes the note again and must not lose it. */
const withNoteReceipt = (p: NoteProposal, receipt: NoteReceipt | null): NoteProposal | (NoteProposal & { receipt: NoteReceipt }) =>
  receipt ? { ...p, receipt } : p;

async function targetLabel(orgId: string, target: NoteTarget): Promise<string | null> {
  if (target.kind === "project" && target.id) {
    const { data } = await supabaseAdmin
      .from("projects")
      .select("name, client_name")
      .eq("org_id", orgId)
      .eq("id", target.id)
      .maybeSingle();
    const row = data as { name: string; client_name: string | null } | null;
    return row ? [row.name, row.client_name].filter(Boolean).join(" — ") : null;
  }
  if (target.kind === "agreement" && target.id) {
    const { data } = await supabaseAdmin
      .from("maintenance_agreements")
      .select("label, client_name")
      .eq("org_id", orgId)
      .eq("id", target.id)
      .maybeSingle();
    const row = data as { label: string; client_name: string } | null;
    return row ? `${row.label} — ${row.client_name}` : null;
  }
  if (target.kind === "job" && target.id) {
    /* The job's own number is what a tradesperson calls it, so it leads.
       The client name comes off the mirror's company row, and a job with no
       readable company is still perfectly nameable by its number. */
    const { data } = await supabaseAdmin
      .from("sm8_jobs")
      .select("generated_job_id, company_uuid")
      .eq("org_id", orgId)
      .eq("uuid", target.id)
      .maybeSingle();
    const row = data as { generated_job_id: string | null; company_uuid: string | null } | null;
    if (!row) return null;
    const number = row.generated_job_id ? `#${row.generated_job_id}` : "ServiceM8 job";
    if (!row.company_uuid) return number;
    const { data: co } = await supabaseAdmin
      .from("sm8_companies")
      .select("name")
      .eq("org_id", orgId)
      .eq("uuid", row.company_uuid)
      .maybeSingle();
    const name = (co as { name: string | null } | null)?.name?.trim();
    return name ? `${number} — ${name}` : number;
  }
  return null;
}

/** Route a note again with what was said since, and store what came back:
    the reply (`continueNote`), read by the plan it has, the conversation
    since and the rows taken off (`NoteFollow`), with Tiff's line on the end
    of the turns. */
async function reread(
  ctx: Ctx,
  note: NoteRow,
  follow: NoteFollow,
  talk: { turns: Turn[]; reply: Turn },
  /** A receipt photo that came with the reply: kept on the note when it
      has none yet, or Tiff's words for why it couldn't be. */
  sent?: { ok: true; receipt: NoteReceipt } | { ok: false; error: string } | null,
): Promise<RouteResult> {
  const target: NoteTarget = { kind: note.target_kind, id: note.target_id };
  const receipt = receiptOf(note.proposal) ?? (sent?.ok ? sent.receipt : null);
  const routing = await routingContext(ctx, target, {
    room: roomOf(talk.turns),
    askWho: true,
    speak: true,
    ...(receipt ? { receipt: true } : {}),
  });
  const read = await readNote(note.transcript, routing.note, follow);
  if (!read.ok) return { ok: false, error: read.error };
  const landed = await landOnNamedJob(ctx.orgId, target, read.proposal);
  const proposal = landed.proposal;

  const turns = withTurns(
    talk.turns,
    talk.reply,
    turn("tiff", proposal.say),
    ...(sent && !sent.ok ? [turn("tiff", sent.error)] : []),
  );
  /* ONLY A NOTE STILL WAITING TAKES WHAT CAME BACK. A reply that crossed a
     Save or an Undo in flight must not drag a settled note back to pending,
     and a Server Function is reachable by direct POST: nor may it rewrite
     the words of a note that may be in ServiceM8 (two-way phase 2). So the
     write is held to a note still waiting, and asks whether it landed. */
  const { data } = await supabaseAdmin
    .from("workboard_notes")
    .update({
      proposal: withNoteReceipt(proposal, receipt),
      status: proposal.clarify ? "clarifying" : "pending",
      turns,
      ...(landed.target !== target ? { target_kind: landed.target.kind, target_id: landed.target.id ?? null } : {}),
    })
    .eq("org_id", ctx.orgId)
    .eq("id", note.id)
    .in("status", WAITING)
    .select("id");
  if (!((data ?? []) as unknown[]).length) return { ok: false, error: SETTLED.applied };

  refresh(landed.target);
  return { ok: true, noteId: note.id, proposal, staff: routing.staff, turns };
}

/** A reply to Tiff, in the modal. It answers her question, or changes who
    does something, or drops or adds a row: the whole note is routed again
    with the plan it has, the conversation since and the rows `leftOut` took
    off (keys from `planRows` of the plan the modal is showing, which is the
    one stored last), and the new plan is stored with the turns.

    Refused on a note that is filed, set aside or taken back, on somebody
    else's note, and past six replies. The author's own, because a note is
    somebody's conversation.

    `receiptId`: a receipt photo sent with the reply, as `routeNote` takes
    one ("How much was it?" answered with the receipt). Read by today's
    receipt reader beside the words, and kept on the note only when it has
    no receipt yet: the first photo is the one the cost lane files. */
export async function continueNote(
  noteId: string,
  reply: string,
  leftOut: string[] = [],
  receiptId?: string,
): Promise<RouteResult> {
  const ctx = await context();
  if (!ctx) return { ok: false, error: NOT_SIGNED_IN };
  if (!(await can("workboard"))) return { ok: false, error: NO_ACCESS };

  const note = await noteIn(ctx.orgId, noteId);
  if (!note) return { ok: false, error: GONE };
  if (SETTLED[note.status]) return { ok: false, error: SETTLED[note.status] };
  if ((note.author_id ?? null) !== ctx.staffId) return { ok: false, error: NOT_YOURS };

  const words = trim(reply, 500);
  if (!words) return { ok: false, error: "Type an answer first." };

  const plan = storedProposal(note.proposal);
  if (!plan) return { ok: false, error: "There's nothing on that note to answer yet." };

  /* A note from before the modal, or one the old review card started, has
     no turns: its words, and Tiff's question if she asked one, are the
     conversation so far. */
  let turns = turnsOf(note.turns);
  if (turns.length === 0) {
    turns = [turn("you", note.transcript)];
    const asked = plan.say || plan.clarify?.question;
    if (asked) turns.push(turn("tiff", asked));
  }
  if (repliesIn(turns) >= REPLIES_MAX) {
    return { ok: false, error: "That's six replies on one note. Close it and start a new one." };
  }

  /* Keys, not words: the browser names which rows, never what they said. A
     key that names no row of the stored plan is dropped here. */
  const keys = new Set(planRows(plan).map((r) => r.key));
  const gone = (Array.isArray(leftOut) ? leftOut : []).filter(
    (k): k is string => typeof k === "string" && keys.has(k),
  );

  /* WHO A NAME IS, KEPT. When her plan had a name nobody here goes by
     ("Bobo") and the reply names one person ("Leonardo"), that is who Bobo
     is — for everyone, from now on — so it is kept against him BEFORE the
     note is read again, and this very read resolves it too. One unknown
     name and one person named, or nothing is learned (aliasFromAnswer). A
     failed write only means Tiff asks again next time. */
  const photo = typeof receiptId === "string" ? receiptId.trim().slice(0, 64) : "";
  const reading = photo && !receiptOf(note.proposal) ? readNoteReceipt(ctx.orgId, ctx.staffId, photo) : null;
  await learnFromAnswer(ctx, plan, words);
  const sent = reading ? await reading : null;

  const said = turn("you", words);
  return reread(ctx, note, { plan, turns: [...turns, said], leftOut: gone }, { turns, reply: said }, sent);
}

async function learnFromAnswer(ctx: Ctx, plan: NoteProposal, reply: string): Promise<void> {
  const unknown = plan.tasks.filter((t) => !t.assigneeId && t.assigneeHint).map((t) => t.assigneeHint);
  if (unknown.length === 0) return;
  const staff = await assignableStaff(ctx.orgId);
  const taught = aliasFromAnswer(unknown, peopleNamed(reply, staff, ctx.staffId), staff);
  if (!taught) return;
  try {
    await learnAlias(ctx.orgId, taught.staffId, taught.alias, ctx.staffId);
  } catch {
    /* the note goes on; the name is asked again next time */
  }
}

type NoteRow = {
  id: string;
  transcript: string;
  status: string;
  target_kind: NoteTarget["kind"];
  target_id: string | null;
  proposal: unknown;
  author_id?: string | null;
  applied?: unknown;
  turns?: unknown;
};

const NOTE_COLUMNS = "id, transcript, status, target_kind, target_id, proposal, author_id, applied, turns";

/* ONLY A NOTE STILL WAITING CAN BE ANSWERED OR SET ASIDE. A reply and a
   walk-away update a row by id, and a Server Function is reachable by
   direct POST: pointed at an APPLIED row — a reply, a Done or a pen entry
   that may be in ServiceM8 (two-way phase 2) — they would hide it from the
   diary while its note still went, rewrite the words that go, or put it
   back to waiting. So they act only on a `pending` or `clarifying` row, and
   each update is conditional on it too, so a row applied in between is
   left alone. */
const WAITING = ["pending", "clarifying"];
const ALREADY_APPLIED = "That note was already applied.";
const waiting = (note: NoteRow) => WAITING.includes(note.status);

async function noteIn(orgId: string, noteId: string): Promise<NoteRow | null> {
  const { data } = await supabaseAdmin
    .from("workboard_notes")
    .select(NOTE_COLUMNS)
    .eq("org_id", orgId)
    .eq("id", noteId)
    .maybeSingle();
  return (data as NoteRow | null) ?? null;
}

/* ---------------- apply ---------------- */

/** What is filed: the stored proposal as `toConfirmed(toDraft(…))` reads
    it, minus the rows the person took off (`fileNote`). Deliberately NOT the
    model's proposal as it came back: this is the shape the writer checks
    field by field. A library entry is never in it: each waits for its own
    press (`publishNoteKb`), since its reach is the whole workspace. */
export type ConfirmedNote = {
  tasks: {
    title: string;
    detail: string;
    assigneeId: string | null;
    dueDate: string | null;
    /** "HH:MM" on the workspace's clock, or null for an ordinary task.

        A TIME, NOT AN INSTANT, and deliberately so: a Server Function is
        reachable by direct POST, so a timestamp arriving from a browser is a
        claim about a moment that nobody here can check. The server composes the
        instant itself from this and the due date, on the account's own zone. */
    remindTime?: string | null;
    /** "at" or "by" — be doing it then, or be finished by then. Validated on
        arrival like everything else on this shape; anything else becomes
        "at", which is also what no time at all means. */
    remindKind?: string | null;
  }[];
  bringItems: string[];
  flags: { message: string; severity: string }[];
  progressBullets: string[];
  commissioningEntries: string[];
  issueEntries: { summary: string; equipmentRef: string }[];
};

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

const MOVED = "That job isn't on this workspace's board any more.";

/** The note's target, or the job an answer is pinning it to — re-validated
    like any other target, since a Server Function is reachable by direct
    POST. Null when the new one is not in this workspace. Written nowhere
    yet: `fileNote` moves the note only when it files, so a refused filing
    leaves the note where it was. */
async function pickTarget(
  ctx: Ctx,
  note: NoteRow,
  retarget?: NoteTarget,
): Promise<{ target: NoteTarget; moved: boolean } | null> {
  if (!retarget || retarget.kind === "none" || !retarget.id) {
    return { target: { kind: note.target_kind, id: note.target_id }, moved: false };
  }
  const resolved = await resolveTarget(ctx.orgId, retarget);
  if (!resolved || resolved.kind === "none") return null;
  return { target: resolved, moved: true };
}

type Applied =
  | { ok: true; summary: string; applied: Record<string, unknown> }
  | { ok: false; error: string };

/** THE ONE WRITER. Turns a confirmation into rows and returns the record of
    them, for `fileNote` (what the stored proposal confirms, minus what the
    person took off). Everything is re-validated here, because a Server
    Function is reachable by direct POST. It writes everything but the
    note's own status: `fileNote` settles its note.

    THE RECORD IS v2 (lib/workboard/note-applied): every row it makes, by id,
    and every append with what the column said before — what Undo needs to
    take the note back. The journal's groups go through `record` as they
    always did; what only Undo reads is set on the record beside them. */
async function applyConfirmed(
  ctx: Ctx,
  note: Pick<NoteRow, "id" | "transcript"> & { jobNote?: string },
  confirmed: ConfirmedNote,
  target: NoteTarget,
): Promise<Applied> {
  const noteId = note.id;

  /* WHICH ROWS ACTUALLY NEED A JOB — the cascade, re-decided server-side.

     This used to refuse EVERY targetless note (Isaac, 2026-08-02: "every note
     goes on a job"), and that rule was right about the thing it was written
     for. A flag with no job renders a row on Needs attention that names a
     problem and then refuses to open anything; a bring-item with no job has
     no visit to be brought to. Those are dead ends and they stay refused.

     But it was too broad: a task from a note can stand on its own, and
     always lands on the assignee's dashboard. (`tasks` has since gained
     `sm8_job_uuid`, and a note said on a job's card puts its tasks on that
     job, below; one with no job is still a good task.)
     The only thing insisting otherwise was this guard and the review card's
     Save rule, which is why "tell Lyle to ring the wholesaler" — a perfectly
     good task about no job in particular — could not be saved at all.

     So the question is per bucket, not per note (Isaac, 2026-08-05). A
     Server Function is reachable by direct POST, so `fileNote` asking
     "Which job is this for?" off the same buckets (`jobBound`) is the
     courtesy, and THIS is the enforcement. */
  const needsJob =
    (confirmed.bringItems ?? []).some((b) => trim(b, 1000)) ||
    (confirmed.flags ?? []).some((f) => trim(f.message, 200)) ||
    (confirmed.progressBullets ?? []).some((b) => trim(b, 1000)) ||
    (confirmed.commissioningEntries ?? []).some((b) => trim(b, 1000)) ||
    (confirmed.issueEntries ?? []).some((i) => trim(i.summary, 1000));

  if (needsJob && (target.kind === "none" || !target.id)) {
    return {
      ok: false,
      error:
        "Flags, bring-items, progress, commissioning and issues all hang off a job — say which one, or untick them.",
    };
  }

  const applied: Record<string, unknown> = {};
  const counts: string[] = [];
  applied.v = APPLIED_V;

  /** Record one group's ids and its line of the "Saved — …" summary. Six
      groups wrote these same three lines by hand; the plural is the only part
      that ever differs. */
  const record = (key: string, ids: string[], one: string, many = `${one}s`) => {
    if (!ids.length) return;
    applied[key] = ids;
    counts.push(`${ids.length} ${ids.length === 1 ? one : many}`);
  };

  /* WHAT ONLY UNDO READS, kept beside the groups and never counted: they are
     the same work the groups already say, told the way Undo needs it. */
  const textWrites: TextWrite[] = [];
  const keep = (key: "checklistIds" | "picklistIds" | "issueBumps" | "textWrites", v: unknown[]) => {
    if (v.length) applied[key] = v;
  };

  /* tasks — through the EXISTING tasks table, so assignment and the
     dashboard's own notifications come free. An assignee must be a real
     member of this org; anything else is refused rather than silently
     dropped, because an unassigned task is a task nobody does.

     "Refused" is now literal. This comment said it before and the code did
     the opposite — it FILTERED, so a task with no person on it disappeared
     without a word and the summary counted what was left. That is how two of
     Isaac's tasks evaporated between the review card and the database.

     The org check is ONE query for all assignees rather than one each: this
     runs at the end of a flow the person is waiting on, and a four-task note
     was eight sequential round trips to a remote database. */
  /* every word kept: a title too long for one keeps a short one, the whole going into the detail, and the detail is
     never cut (lib/dashboard/task-words; row 3's trip 9, "A long list is cut at 200 letters and the rest is gone") */
  const namedTasks = (confirmed.tasks ?? [])
    .map((t) => ({ ...t, ...taskWords(typeof t.title === "string" ? t.title : "", typeof t.detail === "string" ? t.detail : null) }))
    .filter((t) => t.title);
  if (namedTasks.some((t) => !t.assigneeId)) {
    return {
      ok: false,
      error: "A task needs a person on it before it can be saved. Assign it, or untick it.",
    };
  }
  const wanted = namedTasks;
  if (wanted.length) {
    const { data: people } = await supabaseAdmin
      .from("staff_profiles")
      .select("id")
      .eq("org_id", ctx.orgId)
      .in("id", [...new Set(wanted.map((t) => t.assigneeId as string))]);
    const real = new Set(((people ?? []) as { id: string }[]).map((p) => p.id));

    if (wanted.some((t) => !real.has(t.assigneeId as string))) {
      return { ok: false, error: "That person isn't on this workspace any more." };
    }

    /* The account's own clock, because "Monday 6:30" is a different instant in
       Perth than in Sydney and the server runs in neither. Read once for the
       whole batch, and only when there are tasks to write. */
    const tz = await getSm8Timezone(ctx.orgId);

    /* A TIME WITH NO DAY is the next time that clock comes round: "remind me"
       at 9:37 on a Sunday is 7:00 on Monday, and "by 6 pm" is tonight. Given
       a day, the day stands (Isaac, 8 November 2026: "Not having a day in it
       shouldn't hold it out"). */
    const dated = wanted.map((t) => ({
      ...t,
      dueDate: t.dueDate || (t.remindTime ? nextDayFor(t.remindTime, tz) : null),
    }));

    /* ONE TASK FOR TWO PEOPLE. The plan lists a task once per person, so
       "Luke and Isaac, order the pump" arrives as two rows with the same
       words. Rows that agree on title, detail, day and time share a group, and
       completing any of them completes all (see completeTask). */
    const sameJob = (t: (typeof dated)[number]) =>
      JSON.stringify([t.title, t.detail ?? null, t.dueDate ?? null, t.remindTime ?? null, t.remindKind ?? null]);
    const heads = new Map<string, number>();
    for (const t of dated) heads.set(sameJob(t), (heads.get(sameJob(t)) ?? 0) + 1);
    const groups = new Map<string, string>();

    const rows = dated.map((t) => {
      const key = sameJob(t);
      let groupId: string | null = null;
      if ((heads.get(key) ?? 0) > 1) {
        groupId = groups.get(key) ?? crypto.randomUUID();
        groups.set(key, groupId);
      }
      /* The nudge, composed here and nowhere else. Null unless the task
         carries BOTH a day and a time — `remindAtFrom` returns null for
         either half missing, which is exactly "this is an ordinary task". */
      const remindAt = remindAtFrom(t.dueDate, t.remindTime, tz);
      return {
        org_id: ctx.orgId,
        title: t.title,
        detail: t.detail || null,
        assigned_to: t.assigneeId,
        created_by: ctx.staffId,
        due_date: typeof t.dueDate === "string" && ISO_DATE.test(t.dueDate) ? t.dueDate : null,
        remind_at: remindAt,
        /* ONLY EVER "by" OR NULL, for two reasons that point the same way.
           The database refuses a kind with no moment to qualify (see
           docs/migrations/task_remind_kind.sql), and a null already reads as
           "at" everywhere through `remindKindOf` — so storing the word "at"
           would add a second way to say the identical thing, and a row that
           could one day disagree with itself. */
        remind_kind:
          remindAt !== null && isRemindKind(t.remindKind) && t.remindKind === "by" ? "by" : null,
        status: "open",
        group_id: groupId,
        /* THE JOB THE NOTE WAS SAID ON. Left off, the task form went looking
           for a job in the task's own words and found "140" in "140
           single-phase outdoor": job #140, a 2024 job in Fakehill, on a
           task about #2845 (Isaac, 28 October 2026). */
        sm8_job_uuid: target.kind === "job" ? (target.id ?? null) : null,
      };
    });

    if (rows.length) {
      const { data } = await supabaseAdmin.from("tasks").insert(rows).select("id");
      record("taskIds", ((data ?? []) as { id: string }[]).map((r) => r.id), "task");
      /* someone else's task rings their phone, as Add task's does */
      if (data?.length) await ringForTasks(ctx.orgId, ctx.staffId, rows);
    }
  }

  /* flags — what pulses on the board until someone deals with it */
  const flagRows = (confirmed.flags ?? [])
    .map((f) => ({ message: trim(f.message, 200), severity: f.severity }))
    .filter((f) => f.message)
    .map((f) => ({
      org_id: ctx.orgId,
      target_kind: target.kind,
      target_id: target.id ?? null,
      message: f.message,
      severity: isSeverity(f.severity) ? f.severity : ("warn" satisfies Severity),
      note_id: noteId,
    }));
  if (flagRows.length) {
    const { data } = await supabaseAdmin.from("workboard_flags").insert(flagRows).select("id");
    record("flagIds", ((data ?? []) as { id: string }[]).map((r) => r.id), "flag");
  }

  /* progress + commissioning — WHERE THEY LAND DEPENDS ON THE JOB.

     A project has a journal of its own: `project_entries`, dated, told apart
     by `kind`, rendered on the project sheet. Visits and agreements have no
     such table, and this block used to be written `if (target.kind ===
     "project")` and nothing else — so a note pinned to a visit with a
     reading ticked wrote its flags, said "Saved — 1 flag." and dropped the
     reading without a word. The guard above accepts ANY job for these
     buckets and the review card's Save rule said the same, so nothing
     anywhere warned; that is the exact silent drop the rest of this function
     exists to prevent, and the card's picker offered visits and agreements,
     so it was reachable from the board in two clicks.

     Refusing (the answer bring-items get) would have been honest and still
     wrong. Readings taken on a maintenance visit are the most ordinary
     commissioning there is, and maintenance work is never a project — so a
     project-only rule doesn't send anyone somewhere better, it just makes
     the maintenance half of the board unable to record what it measured.
     Refusal is for a bucket with NOWHERE to go, and this one has somewhere.

     Visits and agreements own a `notes` column (the one the old review
     card's "keep it on the job" appended to), where a LINE IS A BULLET
     (lib/workboard/note-lines) and the sheet already reads it back. So the
     lines go there — the same shape as bring-items, which have gone to
     whichever list the target owns since the day they were written.

     The kind is the one thing a text column can't carry, so commissioning
     says what it is. Progress needs no label: "what was done today" is what
     a visit note already is. */
  const progress = (confirmed.progressBullets ?? []).map((b) => trim(b, 1000)).filter(Boolean);
  const commissioning = (confirmed.commissioningEntries ?? [])
    .map((b) => trim(b, 1000))
    .filter(Boolean);

  if ((progress.length || commissioning.length) && target.kind !== "none" && target.id) {
    if (target.kind === "project") {
      const rows = [
        ...progress.map((body) => ({ kind: "progress" as const, body })),
        ...commissioning.map((body) => ({ kind: "commissioning" as const, body })),
      ];
      const { data } = await supabaseAdmin
        .from("project_entries")
        .insert(
          rows.map((r) => ({
            org_id: ctx.orgId,
            project_id: target.id,
            kind: r.kind,
            body: r.body,
            note_id: noteId,
            created_by: ctx.staffId,
          }))
        )
        .select("id");
      record("entryIds", ((data ?? []) as { id: string }[]).map((r) => r.id), "entry", "entries");
    } else if (target.kind === "job") {
      /* A JOB'S JOURNAL IS ITS DIARY, and the note is already in it.

         Every other target owns a `notes` column these lines are appended
         to; a ServiceM8 job owns nothing we may write, so the note row
         itself is the record — and the transcript these bullets were
         distilled FROM lands there whole, a few lines further down. Writing
         them anywhere as well would put the same sentence in the feed twice.

         Recorded all the same, so the journal counts the work: the words,
         not ids, exactly like bring-items and for the same reason. */
      record(
        "entryLines",
        [...progress, ...commissioning.map((b) => `Commissioning: ${b}`)],
        "entry",
        "entries"
      );
    } else {
      const lines = [...progress, ...commissioning.map((b) => `Commissioning: ${b}`)];
      const table = writableNotesTable(target.kind)!;
      const { data } = await supabaseAdmin
        .from(table)
        .select("notes")
        .eq("org_id", ctx.orgId)
        .eq("id", target.id)
        .maybeSingle();
      const before = (data as { notes: string | null } | null)?.notes ?? null;
      const current = (before ?? "").trim();
      const after = fromLines([current, ...lines]).slice(0, 8000);
      await supabaseAdmin
        .from(table)
        .update({
          notes: after,
          updated_at: new Date().toISOString(),
        })
        .eq("org_id", ctx.orgId)
        .eq("id", target.id);
      /* Words, not ids — these become text on the job's own row, so there is
         nothing to point back at. Same record as bring-items, same reason. */
      record("entryLines", lines, "entry", "entries");
      textWrites.push({ table: table as TextWrite["table"], id: target.id, column: "notes", before, after });
    }
  }

  /* issues — the "this keeps happening" memory. A repeat of something
     already logged bumps the existing row rather than making a second one,
     because two rows is exactly how a pattern stops being visible.

     One lookup covers every summary at once, and the timezone read only
     happens when there is actually an issue to date — it was being paid on
     every apply for the common case of none. */
  const issues = (confirmed.issueEntries ?? [])
    .map((i) => ({ summary: trim(i.summary, 1000), equipmentRef: trim(i.equipmentRef, 200) || null }))
    .filter((i) => i.summary);

  if (issues.length) {
    const today = todayInZone(await getSm8Timezone(ctx.orgId));
    const { data: priors } = await supabaseAdmin
      .from("workboard_issues")
      .select("id, summary, occurrences, last_seen")
      .eq("org_id", ctx.orgId)
      .eq("target_kind", target.kind)
      .eq("resolved", false)
      .in("summary", issues.map((i) => i.summary));

    const seen = new Map(
      (
        (priors ?? []) as { id: string; summary: string; occurrences: number; last_seen?: string | null }[]
      ).map((p) => [p.summary, p])
    );

    const fresh = issues.filter((i) => !seen.has(i.summary));
    const bumps = issues.filter((i) => seen.has(i.summary));
    const issueIds = bumps.map((i) => seen.get(i.summary)!.id);

    /* A BUMP IS PUT BACK, NEVER DELETED: the row was there before this note
       and is somebody else's record too. So what it said before is kept, one
       entry per row however many times the note repeated it. */
    const before = new Map<string, IssueBump>();
    for (const i of bumps) {
      const p = seen.get(i.summary)!;
      before.set(p.id, { id: p.id, occurrences: p.occurrences, lastSeen: p.last_seen ?? null });
    }
    keep("issueBumps", [...before.values()]);

    await Promise.all(
      bumps.map((i) => {
        const prior = seen.get(i.summary)!;
        return supabaseAdmin
          .from("workboard_issues")
          .update({ occurrences: prior.occurrences + 1, last_seen: today })
          .eq("org_id", ctx.orgId)
          .eq("id", prior.id);
      })
    );

    if (fresh.length) {
      const { data } = await supabaseAdmin
        .from("workboard_issues")
        .insert(
          fresh.map((i) => ({
            org_id: ctx.orgId,
            target_kind: target.kind,
            target_id: target.id ?? null,
            equipment_ref: i.equipmentRef,
            summary: i.summary,
            first_seen: today,
            last_seen: today,
          }))
        )
        .select("id");
      issueIds.push(...((data ?? []) as { id: string }[]).map((r) => r.id));
    }
    record("issueIds", issueIds, "issue");
  }

  /* bring-items — onto the agreement's bring list where there is one, so the
     next visit's prep sheet already has them */
  /* each item whole: never cut */
  const bring = (confirmed.bringItems ?? []).map((b) => (typeof b === "string" ? b.trim() : "")).filter(Boolean);
  let bringSaved = false;
  if (bring.length && target.id) {
    let saved = false;

    if (target.kind === "agreement" || target.kind === "visit") {
      const agreementId =
        target.kind === "agreement" ? target.id : await agreementOfVisit(ctx.orgId, target.id);
      if (agreementId) {
        const { data } = await supabaseAdmin
          .from("maintenance_agreements")
          .select("bring_list")
          .eq("org_id", ctx.orgId)
          .eq("id", agreementId)
          .maybeSingle();
        const before = (data as { bring_list: string | null } | null)?.bring_list ?? null;
        const current = before ?? "";
        const merged = [current.trim(), ...bring].filter(Boolean).join(", ").slice(0, 2000);
        await supabaseAdmin
          .from("maintenance_agreements")
          .update({ bring_list: merged, updated_at: new Date().toISOString() })
          .eq("org_id", ctx.orgId)
          .eq("id", agreementId);
        saved = true;
        textWrites.push({
          table: "maintenance_agreements",
          id: agreementId,
          column: "bring_list",
          before,
          after: merged,
        });
      }
    } else if (target.kind === "project") {
      const { data } = await supabaseAdmin
        .from("project_checklist_items")
        .select("sort")
        .eq("org_id", ctx.orgId)
        .eq("project_id", target.id)
        .order("sort", { ascending: false })
        .limit(1)
        .maybeSingle();
      const base = ((data as { sort: number } | null)?.sort ?? -1) + 1;
      const { data: made } = await supabaseAdmin
        .from("project_checklist_items")
        .insert(
          bring.map((label, i) => ({
            org_id: ctx.orgId,
            project_id: target.id,
            section: "Bring next visit",
            label,
            sort: base + i,
          }))
        )
        .select("id");
      saved = true;
      keep("checklistIds", ((made ?? []) as { id: string }[]).map((r) => r.id));
    } else if (target.kind === "job") {
      /* A JOB HAS ITS OWN RUNNING LIST since slice 3 — the picklist
         generalised — and "bring the 1060 grille" is a MATERIAL on it, which
         is the same thing an agreement's bring-list is. So bring-items land
         there and the card shows them the moment it opens, rather than being
         refused for want of an agreement the job may not have.

         Appended after the tail, the same law `addJobPicklistItem` follows,
         and never onto a design: these are typed, not pushed. */
      const { data: tail } = await supabaseAdmin
        .from("job_picklist_items")
        .select("position")
        .eq("org_id", ctx.orgId)
        .eq("sm8_job_uuid", target.id)
        .order("position", { ascending: false })
        .limit(1);
      const base = ((tail ?? [])[0]?.position as number | undefined) ?? -1;
      const { data: made, error: bringErr } = await supabaseAdmin
        .from("job_picklist_items")
        .insert(
          bring.map((name, i) => ({
            org_id: ctx.orgId,
            sm8_job_uuid: target.id,
            design_id: null,
            kind: "material",
            name,
            sub: "",
            qty: "",
            position: base + 1 + i,
            added_by: ctx.userId,
          }))
        )
        .select("id");
      saved = !bringErr;
      keep("picklistIds", ((made ?? []) as { id: string }[]).map((r) => r.id));
    }

    // `applied` records ids everywhere else; bring-items have none of their
    // own — they become text on somebody else's row — so the words are what
    // gets recorded.
    if (saved) record("bringItems", bring, "bring-item");
    bringSaved = saved;
  }
  /* A bring-list is text on somebody else's row — an agreement's or a
     project's. With nothing to hang it off it used to be dropped in silence
     from a note that had already said "Saved". Say it instead. */
  if (bring.length && !bringSaved) {
    return {
      ok: false,
      error:
        "A bring-list needs a job to sit on. Say what this note is against, or untick the bring items.",
    };
  }

  /* ── the words themselves, when the target is a JOB ──
     Every other target has somewhere for the transcript to go and a sheet
     that reads it back; a ServiceM8 job's written record is its DIARY, and
     the diary reads this row. So a note dictated on a job card lands there
     whatever else it did — "get Lyle to order the grilles" is a task AND a
     thing that was said on this job, and the feed would be lying if it only
     showed the half that grew a row of its own.

     `jobNotes` is the group the old review card's "keep it on the job"
     wrote, and the journal still counts, which is exactly what it means
     here. The words are the note Tiff tidied from it where the filer
     worked them out (note-tidy's `jobNoteWords`), the same words ServiceM8
     gets; as said otherwise. */
  if (target.kind === "job") {
    const words = trim(note.jobNote || note.transcript, 4000);
    if (words) record("jobNotes", [words], "note on the job", "notes on the job");
  }

  /* NOTHING SILENTLY VANISHES. Isaac dictated two tasks and two bring-items
     from the board header, pressed Save, and got "Saved as a note." — while
     `applied` went to the database as `{}`. Both tasks were dropped because
     neither had a person on it, and both bring-items were dropped because a
     general note has no job to hang them off. Every one of those drops was
     silent, and the summary said the reassuring thing.

     So: if the confirmation asked for work and NONE of it could be done, this
     refuses. The note keeps its words and stays waiting rather than being
     marked applied over an empty object. `fileNote`'s questions are supposed
     to stop this ever reaching here — this is the backstop that makes "saved"
     mean saved. */
  const asked =
    (confirmed.tasks?.length ?? 0) +
    (confirmed.bringItems?.length ?? 0) +
    (confirmed.flags?.length ?? 0) +
    (confirmed.progressBullets?.length ?? 0) +
    (confirmed.commissioningEntries?.length ?? 0) +
    (confirmed.issueEntries?.length ?? 0);
  /* Everything that needs a job was refused by the per-bucket guard near the
     top, and a bring-list with nowhere to sit was refused just above. So by
     the time we are here the only way to drop every row is a task with
     nobody on it — which the earlier `namedTasks` check also refuses. This
     is the net under both of them, and it stays because "Saved" writing an
     empty `applied` object is the specific bug this whole run of guards
     exists to prevent. */
  if (asked > 0 && counts.length === 0) {
    return {
      ok: false,
      error: "None of that could be saved — a task needs a person on it. Assign it or untick it.",
    };
  }

  keep("textWrites", textWrites);
  return {
    ok: true,
    summary: counts.length ? `Saved — ${counts.join(", ")}.` : "Saved as a note.",
    applied,
  };
}

async function agreementOfVisit(orgId: string, visitId: string): Promise<string | null> {
  const { data } = await supabaseAdmin
    .from("maintenance_visits")
    .select("agreement_id")
    .eq("org_id", orgId)
    .eq("id", visitId)
    .maybeSingle();
  return (data as { agreement_id: string } | null)?.agreement_id ?? null;
}

/* ---------------- the Tiff modal: file, undo, save, publish ---------------- */

/** File a modal note — the moment nothing is left to ask (Isaac, 2026-09-25:
    filing live, with Undo as the safety net).

    FROM THE STORED PROPOSAL, NEVER THE BROWSER'S. What is filed is
    `toConfirmed(toDraft(stored))`, the rules the review card ran, minus the
    rows `leaveOut` names (keys from `planRows`) and minus every library
    entry: those wait for their own press (`publishNoteKb`). The browser names
    only rows to drop and the job; it cannot add a row, reword one or put a
    person on a task.

    WHEN SOMETHING IS STILL UNCLEAR IT ASKS INSTEAD, and files nothing: Tiff's
    own pending question, then a task with nobody on it ("Who should do this:
    …?"), then a row that needs a job and has none ("Which job is this for?",
    with up to three jobs the words match as answers that carry the job).
    A question it asks is kept on the note (`askFirst`), so the reply is read
    as the answer to it. A job the answer carries files straight past its
    own question, and the conversation keeps the pick as your turn (`answer`,
    the words the answer showed; the job's own name where none came), so
    opened again from the diary it reads as it was said: her question, your
    job, "Done. …". Only words: the job itself is `retarget`, checked here.

    CLAIMED BEFORE IT WRITES. Nothing reviews this, so two presses must not
    file twice: the note moves to `applied` only if it is still waiting, and
    goes back to where it was if the write is refused part-way. */
export async function fileNote(
  noteId: string,
  opts: { leaveOut?: string[]; retarget?: NoteTarget; answer?: string; library?: boolean } = {},
): Promise<FileResult> {
  const ctx = await context();
  if (!ctx) return { ok: false, error: NOT_SIGNED_IN };
  if (!(await can("workboard"))) return { ok: false, error: NO_ACCESS };

  const note = await noteIn(ctx.orgId, noteId);
  if (!note) return { ok: false, error: GONE };
  if (SETTLED[note.status]) return { ok: false, error: SETTLED[note.status] };
  if ((note.author_id ?? null) !== ctx.staffId) return { ok: false, error: NOT_YOURS };

  const plan = storedProposal(note.proposal);
  if (!plan) return { ok: false, error: "There's nothing on that note to file yet." };
  /* "Which job is this for?" is the one question a pick answers rather than
     a reply, so it is asked afresh below (its answers carry their jobs, which
     a stored option cannot) and a job it was answered with files past it. */
  const jobAsked = plan.clarify?.question === WHICH_JOB;
  if (plan.clarify && !jobAsked) {
    return {
      ok: false,
      error: plan.clarify.question,
      ask: {
        question: plan.clarify.question,
        options: plan.clarify.options.map((label) => ({ label })),
        ...(plan.clarify.who ? { who: plan.clarify.who } : {}),
      },
    };
  }

  const leaveOut = Array.isArray(opts.leaveOut) ? opts.leaveOut : [];
  const draft = withoutRows(toDraft({ ...plan, kbEntries: [] }), leaveOut);
  const turns = turnsOf(note.turns);
  /* EVERY WORD THEY SAID: the note, then each reply after it (the first
     "you" turn IS the note). The quick answers come off this, never off the
     note alone, or a reply that names what was missing ("it's the Meridian
     job") could never become one: the reply changes the plan, never the
     transcript, and the same question came back with the same answers. */
  const said = [note.transcript, ...turns.filter((t) => t.who === "you").slice(1).map((t) => t.text)].join("\n");

  /* Who, before which job: a person is the likelier gap, and the answer is a
     reply the router reads, where a job is a pick. */
  const nobody = draft.tasks.find((t) => t.on && t.title.trim() && !t.assigneeId);
  if (nobody) {
    const staff = await assignableStaff(ctx.orgId);
    const question = `Who should do this: ${nobody.title.trim()}?`;
    return askFirst(ctx, note, turns, { question, options: whoOptions(staff, "do").map((label) => ({ label })), who: "do" });
  }
  /* A visit with nobody going is asked about the same way, "Anyone" an
     answer; one with no day has no free starts to offer, so its day is a
     reply too. */
  const going = draft.visits.find((v) => v.on && !v.assigneeId && !isAnyone(v.assigneeHint));
  if (going) {
    const staff = await assignableStaff(ctx.orgId);
    return askFirst(ctx, note, turns, {
      question: `Who's going: ${going.work.trim()}?`,
      options: whoOptions(staff, "go").map((label) => ({ label })),
      who: "go",
    });
  }
  const dayless = draft.visits.find((v) => v.on && !v.day);
  if (dayless) {
    const q = visitDayQuestion(dayless.work);
    return askFirst(ctx, note, turns, { question: q.question, options: [] });
  }
  /* A cost short of its amount, or said only before GST, is asked about
     the same way, in words (v2 step 6, slice C). The receipt's figures
     count first: a photo with the total on it needs no question. */
  const receipt = receiptOf(note.proposal);
  for (const [index, c] of draft.costs.entries()) {
    if (!c.on) continue;
    const owed = effectiveCost(c, index, receipt);
    const gap = costGap(owed);
    if (gap) return askFirst(ctx, note, turns, { question: costQuestion(owed, gap), options: [] });
  }

  /* A SKILL SHORT OF SOMETHING (note-skills) asks the same way: how many
     were used, and the fuel's receipt (Isaac, 17 November 2026: "it should
     ask you for a receipt still"), answered with a photo or "No receipt". */
  for (const sk of draft.skills) {
    if (!sk.on) continue;
    if (sk.kind === "fuel" && (sk.litres || sk.amount) && !sk.noReceipt && !receipt) {
      return askFirst(ctx, note, turns, { question: FUEL_RECEIPT, options: [{ label: NO_RECEIPT }] });
    }
    const gap = skillGap(sk);
    if (gap && sk.kind !== "fuel") return askFirst(ctx, note, turns, { question: gap, options: [] });
  }
  /* A NEW JOB IS OFFERED ONLY ONCE IT'S LOOKED INTO (workboard/new-job-check;
     Isaac's first hands-free talk, 26 November 2026): the client looked up
     and what was found said, the site's address asked for when none was
     said, and the address said found on the map, the job offered at the
     place the map gives. */
  const newJobLeads = new Map<number, string>();
  for (const [index, sk] of draft.skills.entries()) {
    if (!sk.on || sk.kind !== "new_job") continue;
    const step = await newJobCheck(ctx.orgId, sk, turns);
    const lead = turns.some((t) => t.who === "tiff" && t.text === step.lead) ? "" : step.lead;
    if (step.kind === "ask") return askFirst(ctx, note, turns, { question: step.question, options: [] }, lead);
    newJobLeads.set(index, lead);
    if (step.address !== sk.address) {
      const was = plan.skills?.[index];
      if (was?.kind === "new_job") plan.skills![index] = { ...was, address: step.address };
      const raw = note.proposal as Record<string, unknown>;
      if (Array.isArray(raw.skills)) {
        raw.skills = raw.skills.map((r: Record<string, unknown>) =>
          r && r.kind === "new_job" && r.address === sk.address && r.work === sk.work ? { ...r, address: step.address } : r,
        );
      }
    }
  }

  const picked = await pickTarget(ctx, note, opts.retarget);
  if (!picked) return { ok: false, error: MOVED };
  /* A NOTE THAT ONLY MOVES A BOOKING IS NO NOTE ON A JOB (note-move): it
     lands on no job's diary and nothing goes to ServiceM8 but the move. */
  const movesOnly = onlyMoves(plan);
  let target: NoteTarget = movesOnly ? { kind: "none" } : picked.target;
  /* a cost is a cost ON a job: one said with no job asks which, as a flag does */
  const costsOn = draft.costs.some((c) => c.on);
  /* and a variation is a change to a job's quote: the same */
  const variationsOn = draft.variations.some((v) => v.on);
  /* and a skill done on a job, as the job's Used, time or list are */
  const skillsOnJob = draft.skills.some((k) => k.on && ON_A_JOB.has(k.kind));
  /* and a visit is a booking on a job (bug 112): one said on no job asks
     which, rather than becoming a task to book it */
  const visitsOn = draft.visits.some((v) => v.on);
  const needsJob = jobBound(draft) || costsOn || variationsOn || skillsOnJob || visitsOn;

  /* THE JOB THE WORDS NAME (note-job; bugs 77, 87, 88): said on no job,
     a note that names one, by its client, its address or its number, lands
     on it, a finished job too. Several places fit and she asks which; none
     fits and she says what she looked for. Asked once: an answer, "No job"
     too, files past it. */
  let lead = "";
  let landed = false;
  if ((target.kind === "none" || !target.id) && plan.jobNamed && !jobAsked && !movesOnly) {
    const named = await namedJob(ctx.orgId, plan.jobNamed);
    if (named.pick.kind === "one") {
      target = { kind: "job", id: named.pick.job.uuid };
      landed = true;
    } else if (named.pick.kind === "several") {
      const others = needsJob ? matchedJobs(said, await jobCandidates(ctx.orgId), 3) : [];
      return askFirst(ctx, note, turns, {
        question: WHICH_JOB,
        options: [
          ...named.pick.jobs.map((j) => ({ label: namedJobLabel(j), target: { kind: "job" as const, id: j.uuid } })),
          ...others.map((j) => ({ label: describeJob(j), target: { kind: j.kind, id: j.id } })),
          ...(needsJob ? [] : [{ label: NO_JOB, target: { kind: "none" as const } }]),
        ],
      });
    } else {
      lead = notFoundLine(plan.jobNamed, named.found.noClient);
    }
  }

  if (needsJob && (target.kind === "none" || !target.id)) {
    const jobs = matchedJobs(said, await jobCandidates(ctx.orgId), 3);
    const ask: FileAsk = {
      question: WHICH_JOB,
      options: jobs.map((j) => ({ label: describeJob(j), target: { kind: j.kind, id: j.id } })),
    };
    /* Asked once: pressed again, the question is already Tiff's last turn. */
    return jobAsked ? { ok: false, error: WHICH_JOB, ask, turns } : askFirst(ctx, note, turns, ask, lead);
  }

  const { data: claimed } = await supabaseAdmin
    .from("workboard_notes")
    .update({ status: "applied", applied_at: new Date().toISOString() })
    .eq("org_id", ctx.orgId)
    .eq("id", noteId)
    .in("status", WAITING)
    .select("id");
  if (!((claimed ?? []) as unknown[]).length) return { ok: false, error: SETTLED.applied };

  /* THE ONE NOTE (Isaac, 26 October 2026): on a job, the note Tiff tidied,
     its mentions the roster's own handles, unless it lost a figure said */
  const jobNote =
    target.kind === "job" && plan.jobNote.trim()
      ? jobNoteWords(said, plan.jobNote, new Set((await sm8Roster(ctx.orgId).catch(() => [])).map((p) => p.handle)))
      : undefined;
  const done = await applyConfirmed(ctx, { ...note, jobNote }, toConfirmed(draft), target);
  if (!done.ok) {
    await supabaseAdmin
      .from("workboard_notes")
      .update({ status: note.status, applied_at: null })
      .eq("org_id", ctx.orgId)
      .eq("id", noteId);
    return { ok: false, error: done.error };
  }

  /* The job that answered "Which job is this for?" is your turn in the
     conversation, as the modal showed it. */
  const jobWords =
    jobAsked && picked.moved
      ? trim(opts.answer, 300) || ((await targetLabel(ctx.orgId, target)) ?? "")
      : "";
  /* THE VISITS, once the rest is in (v2 step 6, slice B): each with a clear
     time is booked through Book in's gate, or made the task its gate says
     it must be; each with no clear time is asked about, one at a time,
     with the person's free starts that day (decision 13). */
  const today = todayInZone(await getSm8Timezone(ctx.orgId));
  const visitStaff = draft.visits.some((v) => v.on) ? await assignableStaff(ctx.orgId) : [];
  const made: VisitMade[] = [];
  const visitTaskIds: string[] = [];
  const visitLines: string[] = [];
  const asks: number[] = [];
  for (const [index, v] of draft.visits.entries()) {
    if (!v.on) continue;
    const r = await makeVisit(ctx, note, target, v, index, v.start || null, today, visitStaff);
    if ("made" in r) {
      made.push(r.made);
      if (r.made.taskId) visitTaskIds.push(r.made.taskId);
      visitLines.push(r.line);
    } else if ("refused" in r) {
      visitLines.push(visitRefusedLine(v.work, r.refused));
      /* refused at its time (taken, or past): offer the others that day */
      if (r.askAgain) asks.push(index);
    } else {
      asks.push(index);
    }
  }
  if (made.length) {
    done.applied.visits = made;
    if (visitTaskIds.length) done.applied.taskIds = [...appliedOf(done.applied).taskIds, ...visitTaskIds];
  }

  /* THE COSTS (v2 step 6, slice C), each through the expense form's own
     action, or made the task its route says it must be (note-cost-file).
     Decision 13: a cost just happens; its amount was settled above. */
  const costStaff = costsOn ? await assignableStaff(ctx.orgId) : [];
  const jobLabel = costsOn ? await targetLabel(ctx.orgId, target) : null;
  const costsMade: CostMade[] = [];
  const costTaskIds: string[] = [];
  const costLines: string[] = [];
  for (const [index, c] of draft.costs.entries()) {
    if (!c.on) continue;
    const r = await makeCost(ctx, note, target, c, index, receipt, { today, staff: costStaff, jobLabel });
    if ("made" in r) {
      costsMade.push(r.made);
      if (r.made.taskId) costTaskIds.push(r.made.taskId);
    }
    costLines.push(r.line);
  }
  if (costsMade.length) {
    done.applied.costs = costsMade;
    if (costTaskIds.length) done.applied.taskIds = [...appliedOf(done.applied).taskIds, ...costTaskIds];
  }

  /* THE VARIATIONS (v2 step 6, slice D): each started as a draft on the
     job's accepted quote through the quote page's own action, behind its
     money gate, or made the task its route says it must be
     (note-variation-start). Decision 13: a price change is drafted, never
     priced or sent from here. */
  const money = variationsOn ? await can("financials") : false;
  const varJob = variationsOn ? (jobLabel ?? (await targetLabel(ctx.orgId, target))) : null;
  const variationsMade: VariationMade[] = [];
  const linesMade: SkillMade[] = [];
  const variationTaskIds: string[] = [];
  const variationLines: string[] = [];
  for (const [index, v] of draft.variations.entries()) {
    if (!v.on) continue;
    /* WITH ITS LINES (Isaac, 17 November 2026, Dan Moorcroft's job: "Allow 1
       hour for the tap and 2 hours for the ceiling fans as a variation"):
       on a quote nothing's accepted on yet, they go on the quote itself;
       on a variation started, onto its draft. Still to price either way. */
    const lines = v.lines ?? [];
    const jobUuid = target.kind === "job" ? (target.id ?? null) : null;
    if (lines.length && jobUuid && !(await readByHand(ctx.orgId, jobUuid)).accepted.length) {
      const q = await addToQuote(await skillCtx(ctx), jobUuid, v.what, lines, LINES_INDEX + index, "quote_add");
      if (q.made) linesMade.push(q.made);
      variationLines.push(q.line);
      continue;
    }
    const r = await makeVariation(ctx, note, target, v, index, { money, jobLabel: varJob });
    if ("made" in r) {
      variationsMade.push(r.made);
      if (r.made.taskId) variationTaskIds.push(r.made.taskId);
    }
    variationLines.push(r.line);
    if ("made" in r && r.made.how === "started" && r.made.option !== null && lines.length && jobUuid) {
      const q = await addToQuote(await skillCtx(ctx), jobUuid, v.what, lines, LINES_INDEX + index, "quote_add", r.made.option);
      if (q.made) linesMade.push(q.made);
      variationLines.push(q.line);
    }
  }
  if (variationsMade.length) {
    done.applied.variations = variationsMade;
    if (variationTaskIds.length) done.applied.taskIds = [...appliedOf(done.applied).taskIds, ...variationTaskIds];
  }

  /* TIFF'S SKILLS (note-skills, Isaac, 17 November 2026), each through
     the app's own action for it (note-skills-file). A job's status and a
     new job are asked first, since ServiceM8 can't take them back. */
  const skillsMade: SkillMade[] = [...linesMade];
  const skillLines: string[] = [];
  const skillAsks: number[] = [];
  if (draft.skills.some((k) => k.on)) {
    const label = jobLabel ?? (await targetLabel(ctx.orgId, target));
    const staff = await assignableStaff(ctx.orgId);
    const sctx = await skillCtx(ctx);
    for (const [index, k] of draft.skills.entries()) {
      if (!k.on) continue;
      if (confirms(k)) {
        skillAsks.push(index);
        continue;
      }
      const who = k.whoId ? (staff.find((p) => p.id === k.whoId)?.fullName.split(" ")[0] ?? "") : "";
      const r = await doSkill(sctx, k, index, target, { today, jobLabel: label, receipt, who });
      if (r.made) skillsMade.push(r.made);
      skillLines.push(r.line);
    }
  }
  if (skillsMade.length) done.applied.skills = skillsMade;

  /* THE MOVES (note-move), asked once the rest is in: the booking found,
     and "Move the visit?" asked before anything moves. A move asked goes
     ahead of a visit's time; the visit is asked once the moves are done.
     A skill asked first goes ahead of both. */
  const moving = await moveAskFrom(ctx, plan.moves ?? [], 0, today);
  const skillAsk = skillAsks.length
    ? skillFileAsk(plan.skills![skillAsks[0]!]!, skillAsks[0]!, (await targetLabel(ctx.orgId, target)) ?? "", newJobLeads.get(skillAsks[0]!) ?? "")
    : null;
  const ask = skillAsk ?? moving.ask ?? (asks.length ? await visitAsk(ctx, target, plan.visits[asks[0]!]!, asks[0]!, today, visitStaff) : null);
  /* "Done." only over something done: a note whose one row is a visit
     still to be timed says the question alone, and so does a move */
  const didSomething =
    takesBack(appliedOf(done.applied)) || made.length > 0 || costsMade.length > 0 || variationsMade.length > 0 || skillLines.length > 0 || (!ask && !movesOnly);

  const filed = withTurns(
    turns.length ? turns : [turn("you", note.transcript)],
    ...(jobWords ? [turn("you", jobWords)] : []),
    ...(didSomething ? [turn("tiff", [doneLine(plan.say), lead].filter(Boolean).join(" "))] : []),
    ...visitLines.map((l) => turn("tiff", l)),
    ...costLines.map((l) => turn("tiff", l)),
    ...variationLines.map((l) => turn("tiff", l)),
    ...skillLines.map((l) => turn("tiff", l)),
    ...moving.lines.map((l) => turn("tiff", l)),
    ...(ask ? [turn("tiff", ask.question)] : []),
  );
  const proposal = note.proposal as Record<string, unknown>;
  await supabaseAdmin
    .from("workboard_notes")
    .update({
      turns: filed,
      /* The job the answer carried: the note remembers where it ended up. */
      ...(picked.moved || movesOnly || landed ? { target_kind: target.kind, target_id: target.id ?? null } : {}),
      /* The question a job answered is answered: nothing is waiting on it.
         A visit's "which time?" waits on the filed note, with the visits
         still to time in the order they were said. */
      ...(plan.clarify || ask
        ? {
            proposal: {
              ...proposal,
              clarify: ask ? { question: ask.question, options: ask.options.map((o) => o.label) } : null,
              ...(ask ? { visitAsks: asks } : {}),
              ...(skillAsks.length ? { skillAsks } : {}),
              moveAsk: moving.store,
            },
          }
        : {}),
    })
    .eq("org_id", ctx.orgId)
    .eq("id", noteId);

  /* THE RECORD IS MERGED IN THE DATABASE, NEVER WRITTEN BACK FROM A COPY.
     A Library press can land while this note is filing (the entry sits in
     the same plan), and each used to write the whole column from what it
     had read: the press's stale copy then wiped this record, or this record
     wiped the press's entry. One statement each now (tiff_modal_record.sql),
     so an entry published before or during filing stays on the record and
     Undo finds it with everything else. */
  await supabaseAdmin.rpc("workboard_note_file_record", {
    p_org: ctx.orgId,
    p_note: noteId,
    p_applied: done.applied,
  });

  /* AND ON TO SERVICEM8, with no Send (Isaac, 26 October 2026: "It should
     automatically go to sm8, no need for extra send option"): a note filed
     on a job goes as its author, through the job sheet's own send.
     AFTER THE ANSWER, as Save's does: Tiff's reply never waits on
     ServiceM8, which could hold it up to the send's whole budget (Isaac, 8
     November 2026, on the wrap-up's own wait: "a freeze on the screen for
     probably 3 or 4 seconds, which looked like a bug"). after() keeps the
     phone's session (Next binds the callback to its caller's context), so
     the note still goes as whoever said it. */
  /* ...unless it was only a reminder: a note that made To dos and nothing
     else stays ours, and its To dos are on the job (Isaac, 14 November
     2026, call 9: only a fact about the job goes to ServiceM8) */
  if (target.kind === "job" && target.id && !onlyTodos(appliedOf(done.applied))) {
    const jobUuid = target.id;
    after(() => sendOnToSm8(ctx, noteId, jobUuid));
  }

  /* THE LIBRARY, FILED WITH THE NOTE ON THE PHONE (bug 97, Isaac, 25
     November 2026: "where it says for everyone... Put in brackets saying,
     'Added to library'"; 27 November: "Yes" to it going in with the note).
     The web's row waits for its own press; the phone has no press, so
     `library` puts each entry in as that press does (publishNoteKb: on the
     note's record, so Undo takes it back with the rest), and says which
     went in, so the phone only says added of the ones that did. A row
     taken off stays out. */
  const library = opts.library ? await libraryWithNote(noteId, plan.kbEntries.length, leaveOut) : [];

  refreshHome(target);
  return {
    ok: true,
    summary: done.summary,
    doors: doorsOf(appliedOf(done.applied)),
    turns: filed,
    ...(library.length ? { library } : {}),
    ...(made.length ? { visits: visitCards(made, today) } : {}),
    ...(costsMade.length ? { costs: costCards(costsMade) } : {}),
    ...(variationsMade.length ? { variations: variationCards(variationsMade) } : {}),
    ...(skillsMade.length ? { skills: skillsMade } : {}),
    ...(ask ? { ask } : {}),
  };
}

/** The skills done on a job: its Used, its time, its status, its list, its
    site, its contacts, its quote (note-skills). */
const ON_A_JOB = new Set<ProposedSkill["kind"]>(["used", "stock_taken", "time_on_job", "job_status", "photo_request", "site_note", "job_contact", "quote_add", "star_job"]);
/** Where a variation's lines sit among the record's skills: past any skill. */
const LINES_INDEX = 1000;
/** A skill's own question's answers carry the visit marker past the moves'
    (100 on), so both apps send a tap back to `answerVisit`, which hands it
    to `answerSkill`. */
const SKILL_MARK = 200;

function skillFileAsk(k: ProposedSkill, index: number, job: string, lead = ""): FileAsk | null {
  const c = confirmAsk(k, job);
  return c
    ? { question: [lead, c.question].filter(Boolean).join(" "), options: [c.yes, c.no].map((label) => ({ label, visit: { index: SKILL_MARK + index, start: null } })) }
    : null;
}

/** What a new job wants before it's offered (workboard/new-job-check): the
    client looked up and the address looked for on the map, at once. A
    lookup that fails asks nothing: the job is offered as said. */
async function newJobCheck(orgId: string, k: Extract<ProposedSkill, { kind: "new_job" }>, turns: Turn[]): Promise<NewJobStep> {
  const [customers, place] = await Promise.all([
    k.client ? findCustomers(orgId, k.client).catch(() => null) : null,
    k.address ? checkPlace(k.address).catch((): PlaceCheck => ({ kind: "off" })) : null,
  ]);
  return newJobStep(k, { customers, place, askedOnMap: mapAsked(turns.filter((t) => t.who === "tiff").map((t) => t.text)) });
}

/** The filer's own context for a skill, with the session's press. */
const skillCtx = async (ctx: Ctx) => ({ ...ctx, press: await sm8PressFromSession().catch(() => null) });

const norm = (v: string) => v.trim().toLowerCase().replace(/\s+/g, " ");

const skillAsksOf = (proposal: unknown): number[] => {
  const raw = (proposal && typeof proposal === "object" ? proposal : {}) as Record<string, unknown>;
  return Array.isArray(raw.skillAsks) ? raw.skillAsks.filter((i): i is number => Number.isInteger(i)) : [];
};

/** THE ANSWER TO A SKILL ASKED FIRST: its yes does it, anything else
    leaves it. Then the next skill, a move or a visit's time is asked. */
async function answerSkill(ctx: Ctx, note: NoteRow, asks: number[], answer: string): Promise<VisitResult> {
  const words = trim(answer, 300);
  if (!words) return { ok: false, error: "Type an answer first." };
  const plan = storedProposal(note.proposal);
  const index = asks[0]!;
  const k = plan?.skills?.[index];
  const target: NoteTarget = { kind: note.target_kind, id: note.target_id };
  const job = (await targetLabel(ctx.orgId, target)) ?? "";
  const c = k ? confirmAsk(k, job) : null;
  const turns = turnsOf(note.turns);
  let line = "Left as it is.";
  if (k && c) {
    const yes = norm(words) === norm(c.yes) || /^(?:y(?:es|eah|ep|up)?|ok(?:ay)?|sure|do it|go(?: ahead)?|please)\b/i.test(words.trim());
    if (yes) {
      const today = todayInZone(await getSm8Timezone(ctx.orgId));
      const r = await doSkill(await skillCtx(ctx), k, index, target, { today, jobLabel: job || null, receipt: null, who: "" });
      line = r.line;
      if (r.made) {
        const a = appliedOf(note.applied);
        await supabaseAdmin.rpc("workboard_note_file_record", { p_org: ctx.orgId, p_note: note.id, p_applied: { skills: [...(a.skills ?? []), r.made] } });
      }
    }
  }
  const rest = asks.slice(1);
  const nextSkill = rest.length && plan?.skills?.[rest[0]!] ? skillFileAsk(plan.skills[rest[0]!]!, rest[0]!, job) : null;
  const pendingMove = moveAskOf(note.proposal);
  const visitsLeft = visitAsksOf(note.proposal);
  const ask =
    nextSkill ??
    (pendingMove
      ? moveFileAsk(pendingMove)
      : visitsLeft.length && plan?.visits[visitsLeft[0]!]
        ? await visitAsk(ctx, target, plan.visits[visitsLeft[0]!]!, visitsLeft[0]!, todayInZone(await getSm8Timezone(ctx.orgId)), await assignableStaff(ctx.orgId))
        : null);
  const next = withTurns(turns, turn("you", words), turn("tiff", line), ...(ask ? [turn("tiff", ask.question)] : []));
  await supabaseAdmin
    .from("workboard_notes")
    .update({
      turns: next,
      proposal: {
        ...(note.proposal as Record<string, unknown>),
        skillAsks: rest,
        clarify: ask ? { question: ask.question, options: ask.options.map((o) => o.label) } : null,
      },
    })
    .eq("org_id", ctx.orgId)
    .eq("id", note.id)
    .eq("status", "applied");
  refreshHome(target);
  return { ok: true, visit: null, turns: next, ...(ask ? { ask } : {}) };
}

/** A note just filed on a job, sent on to ServiceM8 as the person who said
    it: the gate every way a note lands on a job shares
    (lib/integrations/sm8-note-send-on). */
async function sendOnToSm8(ctx: Ctx, noteId: string, jobUuid: string): Promise<void> {
  await sendNoteOnToSm8(sm8PressFromSession, ctx.orgId, noteId, jobUuid);
}

/* ── VISITS (v2 step 6, slice B) ─────────────────────────────────────────

   A visit said in a job's conversation. `fileNote` makes the ones with a
   clear time and asks about the rest; `answerVisit` takes the answer;
   `undoVisit` is a visit card's own Undo. Which way each goes, and the
   booking itself, is note-visit-book's: Book in's own read, press and gate. */

type VisitStep =
  | { made: VisitMade; line: string }
  | { refused: string; askAgain: boolean }
  | { ask: true };

/** Make one visit, or say why not: booked through Book in, or the task its
    gate makes it (the speaker's "Book commissioning Friday" when they may
    not book or there is no job; the person's own task at the visit's time
    when bookings don't go to ServiceM8). With no `start` it asks, unless it
    is the speaker's task, which needs no time. A task goes through the one
    writer, `applyConfirmed`, like every other task a note makes. */
async function makeVisit(
  ctx: Ctx,
  note: Pick<NoteRow, "id" | "transcript">,
  target: NoteTarget,
  v: ProposedVisit,
  index: number,
  start: string | null,
  today: string,
  staff: readonly NoteStaff[],
): Promise<VisitStep> {
  /* "Anyone" going (bug 88): nobody to book it to, so it is the speaker's
     task to book, as a visit on no job is */
  const anyone = !v.assigneeId && isAnyone(v.assigneeHint);
  const route: VisitRoute = anyone ? { kind: "task", why: "anyone" } : await visitRoute(ctx.orgId, target, v.assigneeId);
  const name = anyone ? "" : ((staff.find((s) => s.id === v.assigneeId)?.fullName ?? v.assigneeHint).split(" ")[0] ?? "");
  const base = {
    index,
    work: v.work,
    staffId: v.assigneeId,
    name,
    day: v.day,
    start: route.kind === "task" ? v.start : (start ?? ""),
    minutes: lengthOf(v),
    jobUuid: target.kind === "job" ? (target.id ?? null) : null,
    rowIds: [] as string[],
    taskId: null as string | null,
    undone: false,
  };

  const asTask = async (task: ConfirmedNote["tasks"][number]): Promise<string | { error: string }> => {
    const res = await applyConfirmed(ctx, note, { ...NO_ROWS, tasks: [task] }, target);
    if (!res.ok) return { error: res.error };
    return appliedOf(res.applied).taskIds[0] ?? { error: "That task couldn't be saved." };
  };

  if (route.kind === "task") {
    if (!ctx.staffId) return { refused: "Your staff profile isn't set up yet.", askAgain: false };
    const id = await asTask({
      title: bookTaskTitle(v, today),
      detail: bookTaskDetail(v, name, today),
      assigneeId: ctx.staffId,
      dueDate: null,
    });
    if (typeof id !== "string") return { refused: id.error, askAgain: false };
    const made: VisitMade = { ...base, how: "task", taskId: id };
    return { made, line: visitDoneLine(made, route.why, today) };
  }

  if (!start) return { ask: true };

  if (route.kind === "heytiff") {
    const id = await asTask({
      title: workTitle(v.work),
      detail: `A visit, ${lengthOf(v) % 60 === 0 ? `${lengthOf(v) / 60} h` : `${lengthOf(v)} min`}, in HeyTiff only.`,
      assigneeId: v.assigneeId,
      dueDate: v.day,
      remindTime: start,
      remindKind: "at",
    });
    if (typeof id !== "string") return { refused: id.error, askAgain: false };
    const made: VisitMade = { ...base, how: "heytiff", taskId: id };
    return { made, line: visitDoneLine(made, route.why, today) };
  }

  const booked = await bookVisit(route, v, start, `${note.id}:${index}:${v.day} ${start}`);
  if (!booked.ok) return { refused: booked.error, askAgain: true };
  const made: VisitMade = { ...base, how: booked.trial ? "trial" : "booked", rowIds: booked.rowIds };
  return { made, line: visitDoneLine(made, null, today) };
}

/** A confirmation with no rows, for a visit's one task. */
const NO_ROWS: ConfirmedNote = {
  tasks: [],
  bringItems: [],
  flags: [],
  progressBullets: [],
  commissioningEntries: [],
  issueEntries: [],
};

/** "Commissioning on Friday: which time? Lyle's free at both.", with the
    person's free starts that day as answers, then "Another time". */
async function visitAsk(
  ctx: Ctx,
  target: NoteTarget,
  v: ProposedVisit,
  index: number,
  today: string,
  staff: readonly NoteStaff[],
): Promise<FileAsk> {
  const route = await visitRoute(ctx.orgId, target, v.assigneeId);
  const { starts, read } = route.kind === "task" ? { starts: [], read: false } : await crewStarts(ctx.orgId, route, v);
  const name = (staff.find((s) => s.id === v.assigneeId)?.fullName ?? v.assigneeHint).split(" ")[0] ?? "";
  const q = visitQuestion({ work: v.work, day: v.day, today, name, part: v.part, starts, read });
  return {
    question: q.question,
    options: [
      ...starts.map((start) => ({ label: fmtTime(start), visit: { index, start } })),
      { label: ANOTHER_TIME, visit: { index, start: null } },
    ],
  };
}

/** The visits a filed note is still asking the time of, in order. */
const visitAsksOf = (proposal: unknown): number[] => {
  const raw = (proposal && typeof proposal === "object" ? proposal : {}) as Record<string, unknown>;
  return Array.isArray(raw.visitAsks) ? raw.visitAsks.filter((i): i is number => Number.isInteger(i)) : [];
};

export type VisitResult =
  | { ok: true; visit: VisitCard | null; turns: Turn[]; ask?: FileAsk }
  /** `ask` when it still needs a time ("What time?") or offers others. */
  | { ok: false; error: string; turns?: Turn[]; ask?: FileAsk };

/** THE ANSWER TO "WHICH TIME?" — a tapped start ("2:00 pm") or typed words
    ("half past three" won't do; "3:30" will). It books the visit the note
    is asking about through the same gate `fileNote` would have, on the
    filed note, and then asks about the next one if another waits.
    "Another time", or words that name no time, are asked again: "What
    time?". The author's own, as every answer on a note is. */
export async function answerVisit(noteId: string, answer: string): Promise<VisitResult> {
  const ctx = await context();
  if (!ctx) return { ok: false, error: NOT_SIGNED_IN };
  if (!(await can("workboard"))) return { ok: false, error: NO_ACCESS };

  const note = await noteIn(ctx.orgId, noteId);
  if (!note) return { ok: false, error: GONE };
  if ((note.author_id ?? null) !== ctx.staffId) return { ok: false, error: NOT_YOURS };
  if (note.status !== "applied") return { ok: false, error: SETTLED[note.status] ?? "That note isn't filed yet." };

  /* a skill asked first goes ahead of a move and a visit's time */
  const skillAsks = skillAsksOf(note.proposal);
  if (skillAsks.length) return answerSkill(ctx, note, skillAsks, answer);
  /* a move asked about goes ahead of a visit's time (note-move) */
  const pendingMove = moveAskOf(note.proposal);
  if (pendingMove) return answerMove(ctx, note, pendingMove, answer);

  const asks = visitAsksOf(note.proposal);
  const plan = storedProposal(note.proposal);
  const index = asks[0];
  const v = index === undefined ? undefined : plan?.visits[index];
  if (index === undefined || !v) return { ok: false, error: "There's no visit waiting on a time." };
  const a = appliedOf(note.applied);
  if (a.visits.some((m) => m.index === index && !m.undone)) return { ok: false, error: "That visit is booked already." };

  const words = trim(answer, 300);
  if (!words) return { ok: false, error: "Type an answer first." };
  const turns = turnsOf(note.turns);
  const target: NoteTarget = { kind: note.target_kind, id: note.target_id };
  const save = async (next: Turn[], proposal?: Record<string, unknown>) => {
    await supabaseAdmin
      .from("workboard_notes")
      .update({ turns: next, ...(proposal ? { proposal } : {}) })
      .eq("org_id", ctx.orgId)
      .eq("id", noteId)
      .eq("status", "applied");
  };

  const start = startFromWords(words);
  if (!start) {
    const next = withTurns(turns, turn("you", words), turn("tiff", WHAT_TIME));
    await save(next);
    return { ok: false, error: WHAT_TIME, turns: next, ask: { question: WHAT_TIME, options: [] } };
  }

  const today = todayInZone(await getSm8Timezone(ctx.orgId));
  const staff = await assignableStaff(ctx.orgId);
  const step = await makeVisit(ctx, note, target, v, index, start, today, staff);
  if (!("made" in step)) {
    /* refused at that time: said, and asked again with the starts as they
       read now */
    const error = "refused" in step ? visitRefusedLine(v.work, step.refused) : WHAT_TIME;
    const again = await visitAsk(ctx, target, v, index, today, staff);
    const next = withTurns(turns, turn("you", words), turn("tiff", error), turn("tiff", again.question));
    await save(next, {
      ...(note.proposal as Record<string, unknown>),
      clarify: { question: again.question, options: again.options.map((o) => o.label) },
    });
    return { ok: false, error, turns: next, ask: again };
  }

  /* the record, merged in the database as fileNote's is */
  const visits = [...a.visits.filter((m) => m.index !== index), step.made];
  await supabaseAdmin.rpc("workboard_note_file_record", {
    p_org: ctx.orgId,
    p_note: noteId,
    p_applied: {
      visits,
      ...(step.made.taskId ? { taskIds: [...a.taskIds, step.made.taskId] } : {}),
    },
  });

  const rest = asks.slice(1);
  const ask = rest.length ? await visitAsk(ctx, target, plan!.visits[rest[0]!]!, rest[0]!, today, staff) : null;
  const next = withTurns(
    turns,
    turn("you", words),
    turn("tiff", step.line),
    ...(ask ? [turn("tiff", ask.question)] : []),
  );
  await save(next, {
    ...(note.proposal as Record<string, unknown>),
    clarify: ask ? { question: ask.question, options: ask.options.map((o) => o.label) } : null,
    visitAsks: rest,
  });
  refreshHome(target);
  return { ok: true, visit: visitCards([step.made], today)[0] ?? null, turns: next, ...(ask ? { ask } : {}) };
}

/* ── MOVES (note-move) ────────────────────────────────────────────────────

   "Move my 3pm to Friday 7am": the booking found among the person's own
   (or the named person's), asked about, and moved through the phone
   Schedule's own change of time once they say so, with its gates, its
   refusals and its Tell. `fileNote` asks; `answerMove` (through
   `answerVisit`, the "which time?" door both apps already route a tapped
   answer to) moves it; `undoNote` moves it back. */

/** The schedule's context for whoever's signed in: Book in's gates read
    the role and whether they may manage the board. */
async function scheduleCtx(ctx: Ctx): Promise<MobileCtx> {
  const [role, manage] = await Promise.all([getDbRole(), can("workboard_manage")]);
  return {
    userId: ctx.userId,
    orgId: ctx.orgId,
    role,
    caps: new Set<Capability>(manage ? ["workboard_manage"] : []),
    orgIds: [ctx.orgId],
  };
}

/** The answers a move is asked with. Each carries the visit marker, so both
    apps send a tap back to `answerVisit`, which hands it on to `answerMove`. */
const moveFileAsk = (store: MoveAsk): FileAsk => ({
  question: store.question,
  options: store.options.map((o) => ({ label: o.label, visit: { index: 100 + store.index, start: null } })),
});

type OneMove = { line: string } | { ask: FileAsk; store: MoveAsk };

/** One move: the booking that fits, asked about; or why nothing moves. */
async function oneMoveAsk(ctx: Ctx, m: ProposedMove, index: number, today: string): Promise<OneMove> {
  const mine = !m.whoId;
  if (mine && m.whoHint && !isSelf(m.whoHint)) return { line: `I don't know who ${m.whoHint} is, so nothing's moved.` };
  const card = m.whoId ?? ctx.staffId;
  if (!card) return { line: "Your staff profile isn't set up yet, so nothing's moved." };
  const name = mine ? "" : ((await staffDisplayNames(ctx.orgId, [card]).catch(() => new Map<string, string>())).get(card) ?? m.whoHint).split(" ")[0] ?? "";
  const staffUuid = await sm8StaffOfCard(ctx.orgId, card);
  if (!staffUuid) {
    return { line: mine ? "You're not linked to a ServiceM8 staff member, so I can't find your bookings." : `${name || "They"} isn't linked to a ServiceM8 staff member, so I can't find their bookings.` };
  }
  const all = await comingBookingsOf(ctx.orgId, staffUuid, name, today);
  if (!all) return { line: "I couldn't read the bookings just now, so nothing's moved. Try again in a moment." };
  const fit = bookingsThatFit(m, all);
  if (fit.length === 0 || fit.length > MOVE_PICKS) return { line: noneFitLine(m, mine, name) };
  if (fit.length === 1) {
    const b = fit[0]!;
    const to = moveTo(b, m);
    if (!to) return { line: `It's ${whenWords(b.start, b.end, today)} already, so nothing's moved.` };
    const store: MoveAsk = {
      index,
      question: moveQuestion(b, to, mine, today),
      options: [
        { label: MOVE_IT, booking: b, to },
        { label: NOT_NOW, booking: null, to: null },
      ],
    };
    return { ask: moveFileAsk(store), store };
  }
  const picks = fit.flatMap((b) => {
    const to = moveTo(b, m);
    return to ? [{ label: bookingLabel(b, today), booking: b, to }] : [];
  });
  if (picks.length === 0) return { line: "They're all then already, so nothing's moved." };
  /* one place to go for them all only when a day and a start were said */
  const store: MoveAsk = {
    index,
    question: whichQuestion(m.toDay && m.toStart ? picks[0]!.to : null, today, picks.length),
    options: [...picks, { label: NEITHER, booking: null, to: null }],
  };
  return { ask: moveFileAsk(store), store };
}

/** The first move from `from` on that has something to ask, and what the
    ones before it said. Nobody who may not change the schedule is asked. */
async function moveAskFrom(
  ctx: Ctx,
  moves: readonly ProposedMove[],
  from: number,
  today: string,
): Promise<{ lines: string[]; ask: FileAsk | null; store: MoveAsk | null }> {
  const lines: string[] = [];
  if (from >= moves.length) return { lines, ask: null, store: null };
  const gate = await changeAllowed(await scheduleCtx(ctx));
  if (!gate.ok) return { lines: [`I can't move a booking for you: ${gate.error}`], ask: null, store: null };
  for (let i = from; i < moves.length; i++) {
    const r = await oneMoveAsk(ctx, moves[i]!, i, today);
    if ("line" in r) {
      lines.push(r.line);
      continue;
    }
    return { lines, ask: r.ask, store: r.store };
  }
  return { lines, ask: null, store: null };
}

/** THE ANSWER TO A MOVE ASKED: Move the visit (or the booking tapped)
    moves it, through the Schedule's own change; Not now or Neither leaves
    it. Then the next move, or a visit's time, is asked. */
async function answerMove(ctx: Ctx, note: NoteRow, pending: MoveAsk, answer: string): Promise<VisitResult> {
  const words = trim(answer, 300);
  if (!words) return { ok: false, error: "Type an answer first." };
  const noteId = note.id;
  const turns = turnsOf(note.turns);
  const plan = storedProposal(note.proposal);
  const proposal = note.proposal as Record<string, unknown>;
  const save = async (next: Turn[], patch: Record<string, unknown>) => {
    await supabaseAdmin
      .from("workboard_notes")
      .update({ turns: next, proposal: { ...proposal, ...patch } })
      .eq("org_id", ctx.orgId)
      .eq("id", noteId)
      .eq("status", "applied");
  };
  const pick = moveAnswer(pending, words);
  if (!pick) {
    const next = withTurns(turns, turn("you", words), turn("tiff", pending.question));
    await save(next, {});
    return { ok: false, error: pending.question, turns: next, ask: moveFileAsk(pending) };
  }

  const today = todayInZone(await getSm8Timezone(ctx.orgId));
  const mine = !plan?.moves?.[pending.index]?.whoId;
  let line = LEFT_LINE;
  let card: VisitCard | null = null;
  let failed = false;
  if (pick.booking && pick.to) {
    const b = pick.booking;
    const to = pick.to;
    const r = await changeSchedule(await scheduleCtx(ctx), await sm8PressFromSession(), {
      change: { do: "time", activity: b.uuid, start: to.start, end: to.end },
      tell: true,
    });
    if (!r.ok) {
      line = `It didn't move: ${r.error}`;
      failed = true;
    } else {
      line = r.state === "trial" ? `${movedLine(b, to, mine, today, false)} ${VISIT_ASIDE.trial}` : movedLine(b, to, mine, today, r.state === "waiting");
      const undo = r.undo?.do === "time" ? r.undo : null;
      const made: MoveMade = { index: pending.index, from: { uuid: b.uuid, start: b.start, end: b.end }, to, undo, line, undone: false };
      const a = appliedOf(note.applied);
      await supabaseAdmin.rpc("workboard_note_file_record", {
        p_org: ctx.orgId,
        p_note: noteId,
        p_applied: { moves: [...(a.moves ?? []).filter((x) => x.index !== pending.index), made] },
      });
      card = {
        index: 100 + pending.index,
        how: r.state === "trial" ? "trial" : "booked",
        title: "Moved",
        line: [b.staffName, b.place, whenWords(to.start, to.end, today)].filter(Boolean).join(", "),
        aside: r.state === "trial" ? VISIT_ASIDE.trial : "",
        undo: !!undo,
      };
    }
  }

  /* then the next move, or the first visit still to time */
  const target: NoteTarget = { kind: note.target_kind, id: note.target_id };
  const next = await moveAskFrom(ctx, plan?.moves ?? [], pending.index + 1, today);
  const visitsLeft = visitAsksOf(note.proposal);
  const ask =
    next.ask ??
    (visitsLeft.length && plan?.visits[visitsLeft[0]!]
      ? await visitAsk(ctx, target, plan.visits[visitsLeft[0]!]!, visitsLeft[0]!, today, await assignableStaff(ctx.orgId))
      : null);
  const said = withTurns(
    turns,
    turn("you", words),
    turn("tiff", line),
    ...next.lines.map((l) => turn("tiff", l)),
    ...(ask ? [turn("tiff", ask.question)] : []),
  );
  await save(said, {
    moveAsk: next.store,
    clarify: ask ? { question: ask.question, options: ask.options.map((o) => o.label) } : null,
  });
  refreshHome(target);
  if (failed) return { ok: false, error: line, turns: said, ...(ask ? { ask } : {}) };
  return { ok: true, visit: card, turns: said, ...(ask ? { ask } : {}) };
}

/** A VISIT CARD'S OWN UNDO. A booking is taken back the way the job card's
    Undo takes one back (takeBackBooking, with its gate and its refusals in
    its own words); a visit that became a task goes as a note's task goes,
    unless someone has acted on it. The rest of the note stands, and the
    note's own Undo no longer counts it. */
export async function undoVisit(noteId: string, index: number): Promise<UndoResult> {
  const ctx = await context();
  if (!ctx) return { ok: false, error: NOT_SIGNED_IN };

  const note = await noteIn(ctx.orgId, noteId);
  if (!note) return { ok: false, error: GONE };
  const mine = !!ctx.staffId && note.author_id === ctx.staffId;
  if (!mine && !(await can("team"))) return { ok: false, error: UNDO.notYours };
  if (note.status !== "applied") return { ok: false, error: note.status === "undone" ? UNDO.undone : UNDO.notFiled };

  const a = appliedOf(note.applied);
  const v = a.visits.find((m) => m.index === index);
  if (!v) return { ok: false, error: UNDO.notFiled };
  if (v.undone) return { ok: false, error: UNDO.undone, turns: turnsOf(note.turns) };

  if (v.rowIds.length) {
    for (const rowId of v.rowIds) {
      const r = await takeBackBooking({ jobUuid: v.jobUuid ?? "", rowId });
      if (!r.ok) return { ok: false, error: r.error };
    }
  } else if (v.taskId) {
    if (!(await takeBackTask(ctx, v.taskId))) return { ok: false, error: UNDO.acted };
  }

  await supabaseAdmin.rpc("workboard_note_file_record", {
    p_org: ctx.orgId,
    p_note: noteId,
    p_applied: {
      visits: a.visits.map((m) => (m.index === index ? { ...m, undone: true } : m)),
      ...(v.taskId ? { taskIds: a.taskIds.filter((id) => id !== v.taskId) } : {}),
    },
  });
  const summary = visitUndoneLine(v);
  const turns = withTurns(turnsOf(note.turns), turn("tiff", summary));
  await supabaseAdmin
    .from("workboard_notes")
    .update({ turns })
    .eq("org_id", ctx.orgId)
    .eq("id", noteId)
    .eq("status", "applied");
  refreshHome({ kind: note.target_kind, id: note.target_id });
  return { ok: true, summary, turns };
}

/** A task a visit or a cost became, taken back as a note's task goes:
    unless someone has acted on it (ticked, answered, given or moved). False
    when they have, and it stays. One that is gone already is taken back. */
async function takeBackTask(ctx: Ctx, taskId: string): Promise<boolean> {
  const [{ data: row }, { data: acted }] = await Promise.all([
    supabaseAdmin
      .from("tasks")
      .select("id, status, acknowledged_at")
      .eq("org_id", ctx.orgId)
      .eq("id", taskId)
      .maybeSingle(),
    supabaseAdmin
      .from("task_events")
      .select("task_id")
      .eq("org_id", ctx.orgId)
      .in("task_id", [taskId])
      .in("kind", ACTED_KINDS)
      .limit(1),
  ]);
  const t = row as { status: string; acknowledged_at: string | null } | null;
  if (t && (t.status !== "open" || t.acknowledged_at != null || ((acted ?? []) as unknown[]).length > 0)) return false;
  if (t) {
    await supabaseAdmin
      .from("tasks")
      .delete()
      .eq("org_id", ctx.orgId)
      .in("id", [taskId])
      .eq("status", "open")
      .is("acknowledged_at", null);
  }
  return true;
}

/* ── COSTS (v2 step 6, slice C) ──────────────────────────────────────────

   A cost said in a job's conversation. `fileNote` records each once its
   amount is known; `undoCost` is a cost card's own Undo. Which way each
   goes, the receipt and the claim itself are note-cost-file's: the
   expense form's own action and its rules. */

type CostStep = { made: CostMade; line: string } | { line: string };

/** Record one cost, or say why not: an expense claim or a company-card
    receipt through `submitClaim`, with the receipt photo on the first; or
    the task its route makes it (the payer's own "Claim $85.00 at Reece",
    the speaker's "Log fuel: …"), through the one writer like every other
    task a note makes. */
async function makeCost(
  ctx: Ctx,
  note: Pick<NoteRow, "id" | "transcript">,
  target: NoteTarget,
  c: ProposedCost,
  index: number,
  receipt: NoteReceipt | null,
  input: { today: string; staff: readonly NoteStaff[]; jobLabel: string | null },
): Promise<CostStep> {
  if (!ctx.staffId) return { line: costRefusedLine(c, "Your staff profile isn't set up yet.") };
  const cost = effectiveCost(c, index, receipt);
  const photo = index === RECEIPT_COST ? receipt : null;
  const first = (id: string | null) => (input.staff.find((s) => s.id === id)?.fullName ?? "").split(" ")[0] ?? "";
  const base: CostMade = {
    index,
    how: "claim",
    why: null,
    amount: cost.amount,
    gst: cost.gst,
    supplier: cost.supplier,
    whatFor: cost.whatFor,
    day: cost.day || input.today,
    staffId: null,
    name: "",
    claimId: null,
    taskId: null,
    receiptId: photo?.documentId ?? null,
    fromReceipt: !!photo?.read,
    undone: false,
  };
  const unread = !!photo && !photo.read;
  const route = costRoute(cost, ctx.staffId);

  if (route.kind === "task") {
    const made: CostMade = { ...base, how: "task", why: route.why, staffId: route.staffId, name: first(route.staffId) };
    const res = await applyConfirmed(
      ctx,
      note,
      {
        ...NO_ROWS,
        tasks: [
          {
            title: costTaskTitle(made, route.why),
            detail: costTaskDetail(made, route.why, { job: input.jobLabel, saidBy: first(ctx.staffId), today: input.today }),
            assigneeId: route.staffId,
            dueDate: null,
          },
        ],
      },
      target,
    );
    const taskId = res.ok ? appliedOf(res.applied).taskIds[0] : undefined;
    if (!taskId) return { line: costRefusedLine(cost, res.ok ? "That task couldn't be saved." : res.error) };
    const filed = { ...made, taskId };
    return { made: filed, line: costDoneLine(filed, c.amount, unread) };
  }

  /* the job the claim's column can hold; a ServiceM8 job is named in its words */
  const job: ClaimJob =
    target.id && (target.kind === "project" || target.kind === "visit" || target.kind === "agreement")
      ? { kind: target.kind, id: target.id }
      : null;
  const res = await claimCost(cost, {
    today: input.today,
    job,
    unlinkedJob: job ? null : input.jobLabel,
    receiptId: photo?.documentId ?? null,
  });
  if (!res.ok) return { line: costRefusedLine(cost, res.error) };
  const filed: CostMade = { ...base, how: cost.paidWith === "company" ? "company" : "claim", claimId: res.claimId };
  return { made: filed, line: costDoneLine(filed, c.amount, unread) };
}

/** Why a cost's Undo is refused, beside Undo's own words. */
const DECIDED = "That expense claim has been decided since, so nothing was taken back.";

/** A COST CARD'S OWN UNDO. A claim is cancelled the way its author cancels
    one in Expense claims (`cancelClaim`: their own, and only while nobody
    has decided it; a company-card receipt at any time); a cost that became
    a task goes as a note's task goes, unless someone has acted on it. The
    rest of the note stands, and the note's own Undo no longer counts it. */
export async function undoCost(noteId: string, index: number): Promise<UndoResult> {
  const ctx = await context();
  if (!ctx) return { ok: false, error: NOT_SIGNED_IN };

  const note = await noteIn(ctx.orgId, noteId);
  if (!note) return { ok: false, error: GONE };
  const mine = !!ctx.staffId && note.author_id === ctx.staffId;
  if (!mine && !(await can("team"))) return { ok: false, error: UNDO.notYours };
  if (note.status !== "applied") return { ok: false, error: note.status === "undone" ? UNDO.undone : UNDO.notFiled };

  const a = appliedOf(note.applied);
  const c = a.costs.find((m) => m.index === index);
  if (!c) return { ok: false, error: UNDO.notFiled };
  if (c.undone) return { ok: false, error: UNDO.undone, turns: turnsOf(note.turns) };

  if (c.claimId) {
    const r = await cancelClaim(c.claimId);
    if (!r.ok) return { ok: false, error: r.error };
  } else if (c.taskId) {
    if (!(await takeBackTask(ctx, c.taskId))) return { ok: false, error: UNDO.acted };
  }

  await supabaseAdmin.rpc("workboard_note_file_record", {
    p_org: ctx.orgId,
    p_note: noteId,
    p_applied: {
      costs: a.costs.map((m) => (m.index === index ? { ...m, undone: true } : m)),
      ...(c.taskId ? { taskIds: a.taskIds.filter((id) => id !== c.taskId) } : {}),
    },
  });
  const summary = costUndoneLine(c);
  const turns = withTurns(turnsOf(note.turns), turn("tiff", summary));
  await supabaseAdmin
    .from("workboard_notes")
    .update({ turns })
    .eq("org_id", ctx.orgId)
    .eq("id", noteId)
    .eq("status", "applied");
  refreshHome({ kind: note.target_kind, id: note.target_id });
  return { ok: true, summary, turns };
}

/* ── VARIATIONS (v2 step 6, slice D) ─────────────────────────────────────

   A change the client wants to the job's accepted quote, said in its
   conversation. `fileNote` starts each as a draft; `undoVariation` is a
   variation card's own Undo. Which way each goes, and the start itself, is
   note-variation-start's: the quote page's own `startVariation` and gate. */

type VariationStep = { made: VariationMade; line: string } | { line: string };

/** Start one variation, or say why not: the draft on the accepted quote,
    or the task its route makes it (no accepted quote, or no money access),
    through the one writer like every other task a note makes. */
async function makeVariation(
  ctx: Ctx,
  note: Pick<NoteRow, "id" | "transcript">,
  target: NoteTarget,
  v: ProposedVariation,
  index: number,
  input: { money: boolean; jobLabel: string | null },
): Promise<VariationStep> {
  const route = await variationRoute(ctx.orgId, target, input.money);
  const base: VariationMade = { index, how: "started", why: null, what: v.what, jobUuid: route.jobUuid, n: null, option: null, taskId: null, undone: false };

  if (route.kind === "task") {
    if (!ctx.staffId) return { line: variationRefusedLine(v.what, "Your staff profile isn't set up yet.") };
    const res = await applyConfirmed(
      ctx,
      note,
      {
        ...NO_ROWS,
        tasks: [
          {
            title: variationTaskTitle(v.what, route.why),
            detail: variationTaskDetail(route.why, input.jobLabel),
            assigneeId: ctx.staffId,
            dueDate: null,
          },
        ],
      },
      target,
    );
    const taskId = res.ok ? appliedOf(res.applied).taskIds[0] : undefined;
    if (!taskId) return { line: variationRefusedLine(v.what, res.ok ? "That task couldn't be saved." : res.error) };
    const made: VariationMade = { ...base, how: "task", why: route.why, taskId };
    return { made, line: variationDoneLine(made) };
  }

  const started = await startNoteVariation(ctx.orgId, route.jobUuid, v.what, ctx.userId);
  if (!started.ok) return { line: variationRefusedLine(v.what, started.error) };
  const made: VariationMade = { ...base, n: started.n, option: started.option };
  return { made, line: variationDoneLine(made) };
}

/** A VARIATION CARD'S OWN UNDO. A variation started is taken back as the
    empty draft it still is (`dropVariation`: its copied lines off, each kept
    in the quote's history, then its record); one changed, approved or sent
    since stays, and says so. A variation that became a task goes as a
    note's task goes, unless someone has acted on it. The rest of the note
    stands, and the note's own Undo no longer counts it. */
export async function undoVariation(noteId: string, index: number): Promise<UndoResult> {
  const ctx = await context();
  if (!ctx) return { ok: false, error: NOT_SIGNED_IN };

  const note = await noteIn(ctx.orgId, noteId);
  if (!note) return { ok: false, error: GONE };
  const mine = !!ctx.staffId && note.author_id === ctx.staffId;
  if (!mine && !(await can("team"))) return { ok: false, error: UNDO.notYours };
  if (note.status !== "applied") return { ok: false, error: note.status === "undone" ? UNDO.undone : UNDO.notFiled };

  const a = appliedOf(note.applied);
  const v = a.variations.find((m) => m.index === index);
  if (!v) return { ok: false, error: UNDO.notFiled };
  if (v.undone) return { ok: false, error: UNDO.undone, turns: turnsOf(note.turns) };

  if (v.how === "started" && v.jobUuid && v.option !== null) {
    /* the quote page's own gate: a variation is a money op there */
    if (!(await can("financials"))) return { ok: false, error: VARIATION_MONEY };
    const r = await dropVariation(ctx.orgId, v.jobUuid, v.option, ctx.userId);
    /* one taken off the quote since is taken back already */
    if (!r.ok && r.reason !== VARIATION_KEPT.gone) return { ok: false, error: r.reason };
  } else if (v.taskId) {
    if (!(await takeBackTask(ctx, v.taskId))) return { ok: false, error: UNDO.acted };
  }

  await supabaseAdmin.rpc("workboard_note_file_record", {
    p_org: ctx.orgId,
    p_note: noteId,
    p_applied: {
      variations: a.variations.map((m) => (m.index === index ? { ...m, undone: true } : m)),
      ...(v.taskId ? { taskIds: a.taskIds.filter((id) => id !== v.taskId) } : {}),
    },
  });
  const summary = variationUndoneLine(v);
  const turns = withTurns(turnsOf(note.turns), turn("tiff", summary));
  await supabaseAdmin
    .from("workboard_notes")
    .update({ turns })
    .eq("org_id", ctx.orgId)
    .eq("id", noteId)
    .eq("status", "applied");
  refreshHome({ kind: note.target_kind, id: note.target_id });
  return { ok: true, summary, turns };
}

/** Why a variation's Undo is refused to someone without money access. */
const VARIATION_MONEY = "Taking a variation back needs money access, as starting one does.";

/** Ask instead of filing, and KEEP THE QUESTION ON THE NOTE: Tiff's turn in
    the conversation, so the diary's last line is the question and the reply
    that follows it reads as its answer, and the proposal's `clarify`, so the
    next read is told what was asked and a tapped option is a plain answer
    ("Do not ask again"). The note is `clarifying` until it is answered.

    Only onto a note still waiting: a question must not reopen one that was
    filed or taken back in the moment since. Nothing else changes, and `say`
    stays the plan's own line, which is what "Done." repeats. */
async function askFirst(
  ctx: Ctx,
  note: NoteRow,
  turns: Turn[],
  ask: FileAsk,
  /** what she says ahead of the question: what she looked for and didn't find */
  lead = "",
): Promise<FileResult> {
  const asked = withTurns(turns.length ? turns : [turn("you", note.transcript)], ...(lead ? [turn("tiff", lead)] : []), turn("tiff", ask.question));
  await supabaseAdmin
    .from("workboard_notes")
    .update({
      proposal: {
        ...(note.proposal as Record<string, unknown>),
        clarify: { question: ask.question, options: ask.options.map((o) => o.label), ...(ask.who ? { who: ask.who } : {}) },
      },
      status: "clarifying",
      turns: asked,
    })
    .eq("org_id", ctx.orgId)
    .eq("id", note.id)
    .in("status", WAITING);
  return { ok: false, error: ask.question, ask, turns: asked };
}

/** Why Undo is refused, in the spec's words where it has them. */
const UNDO = {
  notFiled: "There's nothing filed on that note to take back.",
  undone: "That was already taken back.",
  old: "That one was filed before Undo existed, so it can't be taken back.",
  notYours: "That note isn't yours to take back.",
  text: "That job's notes have changed since, so nothing was taken back.",
  acted: "Someone has already acted on one of those, so nothing was taken back.",
  ticked: (first: string) => `${first} has already ticked off one of those, so nothing was taken back.`,
  sm8: "That note went to ServiceM8 and couldn't be taken out of it, so nothing was taken back. Remove it from the job's diary first.",
  gone: "Those have all been deleted since, so nothing was taken back.",
};

/* A NOTE QUEUED FOR SERVICEM8 IS TAKEN BACK FROM THE JOB'S DIARY, NOT HERE
   (two-way phase 2). A note filed on a job is its author's diary entry, and
   its author can send it to ServiceM8. Undo moves it to `undone`, which the
   job's diary never reads: while something of it can still go or may be in
   ServiceM8, HeyTiff would lose its record of it and nobody could take it
   out. The job diary's Remove takes it back whatever state it is in
   (decision 8), and once that has closed the create Undo goes as ever. The
   rule is sm8-note-plan's `undoHeldBySm8`, the one the Home's diary offers
   its Undo by (journal-query), so the two never disagree.

   Read after the claim as well as before it (decision 11): a Send reads the
   note again once it has queued, and gives its create back when the note is
   no longer `applied`, so whichever reads second sees the other. Only where
   this deployment sends notes, so production gains no read; a read that
   fails holds the Undo. */
async function heldBySm8(orgId: string, note: NoteRow): Promise<boolean> {
  if (note.target_kind !== "job" || !sm8NotesAllowed()) return false;
  const { data, error } = await supabaseAdmin
    .from("sm8_writes")
    .select(UNDO_HOLD_COLUMNS)
    .eq("org_id", orgId)
    .eq("kind", "note")
    .eq("op", "create")
    .eq("note_id", note.id)
    .maybeSingle();
  if (error) return true;
  return undoHeldBySm8(data as CreateRow | null, Date.now());
}

type Rows = Record<string, unknown>[];

/** Take back what a note filed: its tasks, flags, entries, fresh issues,
    checklist and picklist rows and library entries go; a bumped issue's
    count and day are put back; an append to a job's notes or bring list is
    restored to what the column said before.

    ALL OR NOTHING, CHECKED FIRST. Undo lasts until someone acts on a filed
    row (the spec's call): a task ticked off, given to someone else, moved to
    another day, reopened or answered "Got it", a flag cleared, an issue
    counted again, a line bought, the job's notes edited since. Any one of
    those and nothing is taken back, and the sentence says why — a
    half-undone note is worse than either. A task still open says only some
    of that on its row; the rest is its history (task_events), read with it.
    The rule is note-applied's `undoBlocked`, the one the diary draws its
    Undo by, so the two never disagree about what a press would do.

    WHAT IT SAYS IT TOOK is what was still there: a row somebody deleted
    since stops nothing and is not counted, and a note whose every row has
    gone is refused rather than said to have taken something back.

    TAKEN BACK ALREADY — the first press landed and its answer was lost, or
    somebody else pressed it — is refused with the conversation as it now
    stands, so the page that asked can say what went rather than offer Undo
    on rows that have gone.

    For the author, or anyone with `team` (deleteTask's rule), on a `v: 2`
    note that is still `applied`. The words stay, and so does `applied`: it is
    the record of what existed. The bell needs nothing — it is derived when
    it is read. */
export async function undoNote(noteId: string): Promise<UndoResult> {
  const ctx = await context();
  if (!ctx) return { ok: false, error: NOT_SIGNED_IN };

  const note = await noteIn(ctx.orgId, noteId);
  if (!note) return { ok: false, error: GONE };
  const mine = !!ctx.staffId && note.author_id === ctx.staffId;
  if (!mine && !(await can("team"))) return { ok: false, error: UNDO.notYours };
  if (note.status === "undone") return { ok: false, error: UNDO.undone, turns: turnsOf(note.turns) };
  if (note.status !== "applied") return { ok: false, error: UNDO.notFiled };

  const a = appliedOf(note.applied);
  if (a.v !== APPLIED_V) return { ok: false, error: UNDO.old };

  const fresh = freshIssueIds(a);
  const read = async (table: string, columns: string, ids: string[]): Promise<Rows> => {
    if (!ids.length) return [];
    const { data } = await supabaseAdmin
      .from(table)
      .select(columns)
      .eq("org_id", ctx.orgId)
      .in("id", ids);
    return (data ?? []) as unknown as Rows;
  };
  const byId = (rows: Rows) => new Map(rows.map((r): [string, NowRow] => [String(r.id), r]));

  /* ── every check, before a single write: the rows as they read now,
     judged by the one rule the diary's Undo is drawn by (note-applied) ── */
  const [tasks, flags, issues, checklist, picklist, entries, kb, history, text] = await Promise.all([
    read("tasks", "id, status, assigned_to, done_by, acknowledged_at", a.taskIds),
    read("workboard_flags", "id, active", a.flagIds),
    read("workboard_issues", "id, occurrences, resolved", a.issueIds),
    read("project_checklist_items", "id, done", a.checklistIds),
    read("job_picklist_items", "id, picked", a.picklistIds),
    read("project_entries", "id", a.entryIds),
    read("kb_documents", "id, category", a.kbIds),
    /* What an open task's row cannot say: it was given, moved, or ticked
       and reopened since. One is enough. */
    a.taskIds.length
      ? supabaseAdmin
          .from("task_events")
          .select("task_id")
          .eq("org_id", ctx.orgId)
          .in("task_id", a.taskIds)
          .in("kind", ACTED_KINDS)
          .limit(1)
          .then(({ data }) => (data ?? []) as unknown as Rows)
      : Promise.resolve([] as Rows),
    Promise.all(
      a.textWrites.map(async (w): Promise<[string, NowRow] | null> => {
        const { data } = await supabaseAdmin
          .from(w.table)
          .select(w.column)
          .eq("org_id", ctx.orgId)
          .eq("id", w.id)
          .maybeSingle();
        return data ? [textKey(w.table, w.id), data as unknown as NowRow] : null;
      }),
    ),
  ]);
  const found = {
    tasks: byId(tasks),
    taskHistory: new Set(history.map((e) => String(e.task_id))),
    flags: byId(flags),
    issues: byId(issues),
    checklist: byId(checklist),
    picklist: byId(picklist),
    entries: new Set(entries.map((e) => String(e.id))),
    kb: new Set(kb.filter((d) => d.category === "field").map((d) => String(d.id))),
    /* two writes to one row (its notes and its bring list) read one column
       each: merged, so each check sees its own */
    text: text.reduce((m, hit) => {
      if (hit) m.set(hit[0], { ...m.get(hit[0]), ...hit[1] });
      return m;
    }, new Map<string, NowRow>()),
  };

  const blocked = undoBlocked(a, found);
  if (blocked?.why === "ticked") {
    const t = found.tasks.get(blocked.taskId);
    const who = String(t?.done_by ?? t?.assigned_to ?? "");
    const { data: person } = who
      ? await supabaseAdmin
          .from("staff_profiles")
          .select(NAME_COLUMNS)
          .eq("org_id", ctx.orgId)
          .eq("id", who)
          .maybeSingle()
      : { data: null };
    const first = person ? fullNameOf(person as Record<string, unknown>).split(" ")[0] : "";
    return { ok: false, error: first ? UNDO.ticked(first) : UNDO.acted };
  }
  if (blocked) return { ok: false, error: blocked.why === "text" ? UNDO.text : UNDO.acted };

  /* What is still there to take back, counted: a row somebody deleted
     since is not said to have been taken back, and a note whose every row
     has gone takes nothing back at all. A note that never made a row (only
     words kept) is taken back as it always was: "Taken back." */
  const left = stillThere(a, found);
  if (takesBack(a) && !takesBack(left)) return { ok: false, error: UNDO.gone };
  const held = await heldBySm8(ctx.orgId, note);

  /* ITS COSTS' CLAIMS, CHECKED BEFORE ANYTHING GOES: a claim somebody has
     approved or declined since is theirs now, and stops the Undo as a
     ticked task does. Cancelled below, after the bookings, through the
     expense form's own `cancelClaim`. */
  const claimIds = filedCosts(a).map((c) => c.claimId!);
  const { data: claimRows } = claimIds.length
    ? await supabaseAdmin.from("expense_claims").select("id, status").eq("org_id", ctx.orgId).in("id", claimIds)
    : { data: [] };
  const claimsNow = (claimRows ?? []) as { id: string; status: string }[];
  if (claimsNow.some((r) => r.status !== "cancelled" && !(isExpenseStatus(r.status) && isCancellable(r.status)))) {
    return { ok: false, error: DECIDED };
  }
  /* one cancelled in Expense claims since is taken back already */
  const claims = claimsNow.filter((r) => r.status !== "cancelled").map((r) => r.id);

  /* ITS VARIATIONS, CHECKED BEFORE ANYTHING GOES: one changed, approved or
     sent since is somebody's work now, and stops the Undo as a ticked task
     does; one taken off the quote since is taken back already. Taken back
     below, after the claims, as the empty drafts they still are. */
  const varied = startedOn(a);
  if (varied.length && !(await can("financials"))) return { ok: false, error: VARIATION_MONEY };
  const drafts: VariationMade[] = [];
  for (const v of varied) {
    const d = await variationDraft(ctx.orgId, v.jobUuid!, v.option!);
    if (d.state === "touched") return { ok: false, error: VARIATION_KEPT.touched };
    if (d.state === "empty") drafts.push(v);
  }

  /* A NOTE GONE TO SERVICEM8 COMES OUT OF IT FIRST (bugs 160, 161, Isaac, 30 November 2026: "She didn't undo a task
     after she said she did"; then "Take it all back" on 1 December). Tiff's reminder on 2863 had filed a note that went
     on to ServiceM8, and Undo refused the lot, "Remove it from the job's diary first", so the reminder stayed. Every
     check above has passed, so nothing else can stop it now: the note is taken out the way the diary's Remove takes
     it out (sm8-note-queue's queueNoteTakeBack: its create stopped, the row a tombstone, ServiceM8's copy deleted),
     then everything else goes as ever. Only if that can't be done (someone else's send, or the queue unreadable) is
     nothing taken back. */
  if (held) {
    const press = await sm8PressFromSession();
    const out = press ? await queueNoteTakeBack(press, { noteId: note.id }) : null;
    if (!out || (!out.ok && !out.removed) || (await heldBySm8(ctx.orgId, note))) return { ok: false, error: UNDO.sm8 };
  }

  /* ITS MOVES PUT BACK FIRST (note-move), each through the Schedule's own
     change, as its Undo there does: ServiceM8's to refuse, so a refused one
     stops the Undo with nothing else taken back. */
  const moved = movedBookings(a);
  if (moved.length) {
    const sctx = await scheduleCtx(ctx);
    let moves = a.moves ?? [];
    for (const m of moved) {
      const r = await changeSchedule(sctx, await sm8PressFromSession(), { change: m.undo!, tell: true });
      if (!r.ok) return { ok: false, error: r.error };
      /* put back is put back, whatever stops the Undo after it */
      moves = moves.map((x) => (x.index === m.index ? { ...x, undone: true } : x));
      await supabaseAdmin.rpc("workboard_note_file_record", { p_org: ctx.orgId, p_note: noteId, p_applied: { moves } });
    }
  }
  /* ITS VISITS' BOOKINGS, the way the job card's Undo takes one back
     (takeBackBooking: its gate, its queue, its refusals in its own words).
     They are ServiceM8's to refuse, so they go before anything here is
     claimed: a refused one stops the Undo with nothing else taken back. */
  for (const v of bookedVisits(a)) {
    for (const rowId of v.rowIds) {
      const r = await takeBackBooking({ jobUuid: v.jobUuid ?? "", rowId });
      if (!r.ok) return { ok: false, error: r.error };
    }
  }
  /* then its claims, each the way its author cancels one */
  for (const id of claims) {
    const r = await cancelClaim(id);
    if (!r.ok) return { ok: false, error: r.error };
  }
  /* then its variations, each the empty draft it was checked to be */
  for (const v of drafts) {
    const r = await dropVariation(ctx.orgId, v.jobUuid!, v.option!, ctx.userId);
    if (!r.ok && r.reason !== VARIATION_KEPT.gone) return { ok: false, error: r.reason };
  }

  /* then what its skills did, each through its own action's Undo
     (note-skills-file): refused, it stops the Undo there */
  let skills = a.skills ?? [];
  for (const m of skillsToTakeBack(skills)) {
    const why = await undoSkill(await skillCtx(ctx), m);
    if (why) return { ok: false, error: why };
    skills = skills.map((x) => (x.index === m.index ? { ...x, undone: true } : x));
    await supabaseAdmin.rpc("workboard_note_file_record", { p_org: ctx.orgId, p_note: noteId, p_applied: { skills } });
  }

  /* ── claimed: only one Undo lands ── */
  const summary = undoSummary(left);
  const so = turnsOf(note.turns);
  const turns = withTurns(so.length ? so : [turn("you", note.transcript)], turn("tiff", summary));
  const { data: claimed } = await supabaseAdmin
    .from("workboard_notes")
    .update({ status: "undone", undone_at: new Date().toISOString(), turns })
    .eq("org_id", ctx.orgId)
    .eq("id", noteId)
    .eq("status", "applied")
    .select("id");
  if (!((claimed ?? []) as unknown[]).length) {
    /* Somebody else's press claimed it first: answered as a press on a
       note taken back already is, with the conversation as it now stands,
       so the page that pressed can show what went rather than offer Undo
       beside rows that have gone. */
    const again = await noteIn(ctx.orgId, noteId);
    return again?.status === "undone"
      ? { ok: false, error: UNDO.undone, turns: turnsOf(again.turns) }
      : { ok: false, error: UNDO.undone };
  }
  /* a Send that queued in the moment since: the note goes back as it was */
  if (await heldBySm8(ctx.orgId, note)) {
    await supabaseAdmin
      .from("workboard_notes")
      .update({ status: "applied", undone_at: null, turns: so })
      .eq("org_id", ctx.orgId)
      .eq("id", noteId)
      .eq("status", "undone");
    return { ok: false, error: UNDO.sm8 };
  }

  /* ── taken back. Each delete still names the state it checked, so a row
     acted on in the moment since is left alone rather than destroyed. ── */
  const gone = (table: string, ids: string[]) =>
    supabaseAdmin.from(table).delete().eq("org_id", ctx.orgId).in("id", ids);
  const now = new Date().toISOString();
  await Promise.all([
    a.taskIds.length ? gone("tasks", a.taskIds).eq("status", "open").is("acknowledged_at", null) : null,
    a.flagIds.length ? gone("workboard_flags", a.flagIds).eq("active", true) : null,
    a.entryIds.length ? gone("project_entries", a.entryIds) : null,
    fresh.length ? gone("workboard_issues", fresh).eq("occurrences", 1).eq("resolved", false) : null,
    a.checklistIds.length ? gone("project_checklist_items", a.checklistIds).eq("done", false) : null,
    a.picklistIds.length ? gone("job_picklist_items", a.picklistIds).eq("picked", false) : null,
    a.kbIds.length ? gone("kb_documents", a.kbIds).eq("category", "field") : null,
    ...a.issueBumps.map((b) =>
      supabaseAdmin
        .from("workboard_issues")
        .update({ occurrences: b.occurrences, ...(b.lastSeen ? { last_seen: b.lastSeen } : {}) })
        .eq("org_id", ctx.orgId)
        .eq("id", b.id)
        .eq("occurrences", b.occurrences + 1),
    ),
    ...a.textWrites.map((w) =>
      supabaseAdmin
        .from(w.table)
        .update({ [w.column]: w.before, updated_at: now })
        .eq("org_id", ctx.orgId)
        .eq("id", w.id),
    ),
  ]);

  refreshHome({ kind: note.target_kind, id: note.target_id });
  return { ok: true, summary, turns };
}

/** THE PLAIN SAVE. The words, filed as they were typed, with nothing routed
    and nothing made — the diary box's Save, and where a modal note lands
    when routing fails.

    The row the journal already reads: `applied` with an empty record, so the
    diary shows the words and says nothing about what they became, because
    they became nothing but themselves. No `workboard` capability: your own
    words in your own diary is the least privileged thing in the app. It does
    need a staff card — the diary reads by author, and a row with none is an
    entry nobody can see. */
export async function keepWords(text: string, room?: TiffRoom): Promise<KeepResult> {
  const ctx = await context();
  if (!ctx) return { ok: false, error: NOT_SIGNED_IN };
  if (!ctx.staffId) return { ok: false, error: "Your staff profile isn't set up yet." };

  const words = trim(text, 8000);
  if (!words) return { ok: false, error: "There's nothing to save." };

  const said: Turn = { ...turn("you", words), ...(isTiffRoom(room) ? { room } : {}) };
  const { data, error } = await supabaseAdmin
    .from("workboard_notes")
    .insert({
      org_id: ctx.orgId,
      author_id: ctx.staffId,
      target_kind: "none",
      target_id: null,
      transcript: words,
      source: "text",
      status: "applied",
      applied: {},
      applied_at: new Date().toISOString(),
      turns: [said],
    })
    .select("id")
    .single();
  if (error || !data) return { ok: false, error: "Couldn't save that." };

  refreshHome();
  return { ok: true, noteId: (data as { id: string }).id };
}

/** Each of a filed note's library entries put in, as its press would (an entry already in counts as in). */
async function libraryWithNote(noteId: string, count: number, leaveOut: readonly string[]): Promise<{ index: number; added: boolean }[]> {
  const out: { index: number; added: boolean }[] = [];
  for (let index = 0; index < Math.min(count, 10); index++) {
    if (leaveOut.includes(`kbEntries:${index}`)) continue;
    const r = await publishNoteKb(noteId, index).catch(() => ({ ok: false as const, error: "" }));
    out.push({ index, added: r.ok || r.error === IN_LIBRARY_ALREADY });
  }
  return out;
}

/** "Add to the Library" — the one row of a plan that waits for a press,
    because its reach is the whole workspace rather than a job or a person.

    Publishes the stored proposal's `kbEntries[index]` as a field note
    (`publishFieldNote`), and adds it to the note's record so Undo takes it
    back with the rest. Once per entry: pressing it again says
    it is already there. A note set aside or taken back publishes nothing. */
export async function publishNoteKb(noteId: string, index: number): Promise<PublishKbResult> {
  const ctx = await context();
  if (!ctx) return { ok: false, error: NOT_SIGNED_IN };
  if (!(await can("workboard"))) return { ok: false, error: NO_ACCESS };

  const note = await noteIn(ctx.orgId, noteId);
  if (!note) return { ok: false, error: GONE };
  if (note.status === "dismissed" || note.status === "undone") {
    return { ok: false, error: SETTLED[note.status] };
  }
  if ((note.author_id ?? null) !== ctx.staffId) return { ok: false, error: NOT_YOURS };

  const entry = Number.isInteger(index) ? storedProposal(note.proposal)?.kbEntries[index] : undefined;
  const title = entry ? trim(entry.title, 200) || trim(entry.body, 80) : "";
  const body = entry ? trim(entry.body, 4000) : "";
  if (!title || !body) return { ok: false, error: "There's no library entry there." };

  const before = appliedOf(note.applied);
  if (before.kbTitles.includes(title)) return { ok: false, error: IN_LIBRARY_ALREADY };

  const target: NoteTarget = { kind: note.target_kind, id: note.target_id };
  const [author, tz, jobLabel] = await Promise.all([
    ctx.staffId
      ? supabaseAdmin
          .from("staff_profiles")
          .select(NAME_COLUMNS)
          .eq("org_id", ctx.orgId)
          .eq("id", ctx.staffId)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    getSm8Timezone(ctx.orgId),
    target.kind !== "none" && target.id ? targetLabel(ctx.orgId, target) : Promise.resolve(null),
  ]);
  const res = await publishFieldNote({
    orgId: ctx.orgId,
    authorId: ctx.staffId,
    /* Provenance from the session, never from a POST body. */
    authorName: author.data ? fullNameOf(author.data as Record<string, unknown>) : "the crew",
    title,
    body,
    jobLabel,
    dayLabel: fmtAuWeekdayDayMonth(todayInZone(tz)),
    noteId,
  });
  if (!res.ok) return { ok: false, error: res.error };

  /* ONTO THE RECORD AS IT STANDS NOW, not as it was read before the entry
     was embedded: the note may have filed in the meantime, and writing the
     column back from that copy wiped the whole record Undo needs. One
     statement in the database (tiff_modal_record.sql) appends the entry, and
     refuses a note set aside or taken back since, or a second press that
     already added this title. */
  const { data: added, error: addErr } = await supabaseAdmin.rpc("workboard_note_add_kb", {
    p_org: ctx.orgId,
    p_note: noteId,
    p_kb_id: res.documentId,
    p_title: title,
  });
  if (addErr || added !== true) {
    /* Not on the record means nothing could take it back: so it comes out
       of the Library again rather than staying there with no note behind
       it. Its chunk goes with it (kb_chunks cascades). */
    await supabaseAdmin.from("kb_documents").delete().eq("org_id", ctx.orgId).eq("id", res.documentId);
    const now = addErr ? undefined : await noteIn(ctx.orgId, noteId);
    if (now === null) return { ok: false, error: GONE };
    if (now?.status === "dismissed" || now?.status === "undone") {
      return { ok: false, error: SETTLED[now.status] };
    }
    if (now && appliedOf(now.applied).kbTitles.includes(title)) {
      return { ok: false, error: IN_LIBRARY_ALREADY };
    }
    return { ok: false, error: "Couldn't add that to the Library." };
  }

  refreshHome(target);
  return { ok: true, documentId: res.documentId, summary: "Added to the Library." };
}

/** Keep the words, apply none of it. */
export async function dismissNote(noteId: string): Promise<ApplyResult> {
  const ctx = await context();
  if (!ctx) return { ok: false, error: NOT_SIGNED_IN };
  if (!(await can("workboard"))) return { ok: false, error: NO_ACCESS };

  const note = await noteIn(ctx.orgId, noteId);
  if (!note) return { ok: false, error: GONE };
  if (!waiting(note)) return { ok: false, error: ALREADY_APPLIED };

  /* ONLY A NOTE STILL WAITING. Walking away sets aside what was never filed,
     and the Tiff modal cannot always know whether it was: a filing whose
     answer was lost may have landed. Setting an `applied` note aside would
     take it off the diary while its tasks and flags stay live, where Undo —
     which needs `applied` — could never reach them. Held the way every other
     write on a note here is held. */
  await supabaseAdmin
    .from("workboard_notes")
    .update({ status: "dismissed" })
    .eq("org_id", ctx.orgId)
    .eq("id", noteId)
    .in("status", WAITING);
  refresh({ kind: note.target_kind, id: note.target_id });
  /* NOT "Kept as a note." — this is the ABANDON path (Escape, ×, walking
     away), and a dismissed row is read by nothing: the journal lists `applied`
     rows, so that summary promised a note the reader could never find. It is
     never displayed either — the one caller `void`s the result. Saying what
     actually happened costs nothing and stops the next person believing the
     old sentence.

     AND IT STAYS THAT WAY. The other endings (`fileNote`, `keepWords`)
     record what they did, which is what puts them on the journal; this one
     has nothing to record, because nothing happened. Filing an abandonment
     as applied would make walking away from a half-sentence look exactly
     like filing it. */
  return { ok: true, summary: "Discarded." };
}

/* LEFT WITH HER QUESTION UNANSWERED, WHAT SHE ALREADY HAD IS FILED (Alex, job 3586, 30 November 2026). He wrote a
   coil leak on the job, with the ceiling to cut and the unit to drop; she said she was filing it, warning flag and
   all, and asked one thing more, who redoes the gyprock. He went back to work, and walking away set the whole note
   aside: no note on the job, nothing in ServiceM8, no flag, the leak only in the building's Site notes where he wrote
   it again. Her question was the one thing she lacked, never the note.

   So leaving a question files the rest, as she said she would: the question comes off, her line loses the sentence
   that asked it (the prompt ends `say` with it), and `fileNote` files the note as if it had never been asked, its
   rules and its ServiceM8 send unchanged. Only her own question: "Which job is this for?" is the note's place, and
   without it there is nowhere to file. And only when something is left to file; anything `fileNote` still has to
   ask (a task with nobody on it, a cost with no amount) means it can't go as it is, and the note is set aside, as
   leaving always did. */
export async function leaveNote(noteId: string, opts: { leaveOut?: string[] } = {}): Promise<ApplyResult> {
  const ctx = await context();
  if (!ctx) return { ok: false, error: NOT_SIGNED_IN };
  if (!(await can("workboard"))) return { ok: false, error: NO_ACCESS };

  const note = await noteIn(ctx.orgId, noteId);
  if (!note) return { ok: false, error: GONE };
  if (!waiting(note)) return { ok: false, error: ALREADY_APPLIED };
  const plan = storedProposal(note.proposal);
  const asked = plan?.clarify?.question;
  const fileable =
    plan && asked && asked !== WHICH_JOB && (note.author_id ?? null) === ctx.staffId && !filesNothing({ ...plan, clarify: null });
  if (!fileable) return dismissNote(noteId);

  const raw = note.proposal as Record<string, unknown>;
  const { data: cleared } = await supabaseAdmin
    .from("workboard_notes")
    .update({ proposal: { ...raw, clarify: null, say: sayWithoutQuestion(plan.say, asked) } })
    .eq("org_id", ctx.orgId)
    .eq("id", noteId)
    .in("status", WAITING)
    .select("id");
  if (!cleared?.length) return { ok: false, error: ALREADY_APPLIED };
  const res = await fileNote(noteId, { leaveOut: opts.leaveOut ?? [] }).catch(() => null);
  if (res?.ok) return { ok: true, summary: res.summary };
  return dismissNote(noteId);
}

/** Stop a flag pulsing. Whoever dealt with it can clear it. */
export async function clearFlag(flagId: string): Promise<ApplyResult> {
  const ctx = await context();
  if (!ctx) return { ok: false, error: NOT_SIGNED_IN };
  if (!(await can("workboard"))) return { ok: false, error: NO_ACCESS };

  const { data } = await supabaseAdmin
    .from("workboard_flags")
    .select("id")
    .eq("org_id", ctx.orgId)
    .eq("id", flagId)
    .maybeSingle();
  if (!data) return { ok: false, error: "That flag is no longer here." };

  await supabaseAdmin
    .from("workboard_flags")
    .update({ active: false, cleared_by: ctx.staffId, cleared_at: new Date().toISOString() })
    .eq("org_id", ctx.orgId)
    .eq("id", flagId);
  refresh();
  return { ok: true, summary: "Cleared." };
}
