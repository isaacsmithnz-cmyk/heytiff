import "server-only";

import { supabaseAdmin } from "@/lib/supabase-server";
import { resolve } from "@/lib/permissions";
import type { Role } from "@/lib/roles-shared";
import { firstNameOf, fullNameOf } from "@/lib/staff/name";
import { logTaskEvent, missingTable } from "@/lib/dashboard/task-events";
import { pushToStaff } from "@/lib/mobile/push";
import {
  answeredPush,
  askedPush,
  askRoleOf,
  askTask,
  askViews,
  orderAskPeople,
  type AskPerson,
  type AskRole,
  type AskRow,
  type AskViews,
} from "./note-asks-shape";

/* AN ASK IS A NOTE WITH A PERSON — the reads and writes (the words and the
   order are ./note-asks-shape). The notes and wrap-up mock, row 9 (Isaac,
   "Yes, build it", 18 December 2026): "Ask is part of the note: pick who,
   the note goes to ServiceM8 as written and onto their list. You see when
   it's seen and answered. Answering ticks it off."

   THE NOTE goes as any note goes (lib/workboard/job-note-write, then on to
   ServiceM8 behind the usual gate): an ask adds nothing to its words.

   THEIR LIST is their to-dos: a task assigned to the person asked, made by
   the asker (so it reads "From Sam"), on the note's job. That is where the
   office already reads its work, on the web's Home and the phone's To do,
   and it rings their phone as a task given does. Its title is the note's
   words where they fit, a short name where they don't, with every word as
   its detail (lib/dashboard/task-words).

   ONE ASK PER NOTE (note_asks, docs/migrations/note_asks.sql): the row is
   the lease, so a resend of the same note (the phone's outbox, the same pen
   id) makes no second task.

   SEEN when the person asked opens the job's notes; ANSWERED when they
   answer on the note (it ticks the task) or tick the task; and the asker's
   phone hears "Jordan answered on 3620" (told_at, when a phone took it).

   Without the table nothing is made, and the note still goes: the caller
   says the ask couldn't be made. Nothing here writes to ServiceM8. */

const ASK_COLUMNS = "note_id, asked_by, asked_to, task_id, seen_at, answered_at, answer_note_id, told_at";

type Staff = { id: string; user_id: string | null; first_name: string | null; last_name: string | null; full_name: string | null; preferred_name: string | null; status: string | null };
const ROLES: readonly Role[] = ["owner", "admin", "staff"];
const roleOf = (v: unknown): Role | null => (ROLES.includes(v as Role) ? (v as Role) : null);

const iso = () => new Date().toISOString();

/** The people an ask may go to: every active member of the workspace with a staff card, the office first, then the
    owner, then the team (./note-asks-shape), never the asker. A read that fails is nobody. */
export async function askPeople(orgId: string, asker: string | null): Promise<AskPerson[]> {
  const [{ data: staff, error }, { data: members, error: memberErr }] = await Promise.all([
    supabaseAdmin.from("staff_profiles").select("id, user_id, first_name, last_name, full_name, preferred_name, status").eq("org_id", orgId),
    supabaseAdmin.from("memberships").select("user_id, role, permissions").eq("org_id", orgId),
  ]);
  if (error || memberErr) {
    console.error(`[asks] couldn't read who may be asked in org ${orgId}:`, error ?? memberErr);
    return [];
  }
  const member = new Map(((members ?? []) as { user_id: string; role: unknown; permissions: unknown }[]).map((m) => [m.user_id, m]));
  const out: AskPerson[] = [];
  for (const s of (staff ?? []) as Staff[]) {
    if (!s.user_id || (s.status && s.status !== "Active")) continue;
    const m = member.get(s.user_id);
    if (!m) continue;
    const role = roleOf(m.role);
    const name = fullNameOf(s) || firstNameOf(s);
    if (!name) continue;
    out.push({ id: s.id, name, first: firstNameOf(s) || name, role: askRoleOf(role, resolve(role, m.permissions)) });
  }
  return orderAskPeople(out, asker);
}

/** The job's number, as the pushes say it: "3620". */
async function jobNumber(orgId: string, jobUuid: string): Promise<string | null> {
  const { data } = await supabaseAdmin.from("sm8_jobs").select("generated_job_id").eq("org_id", orgId).eq("uuid", jobUuid).maybeSingle();
  const n = (data as { generated_job_id: string | number | null } | null)?.generated_job_id;
  return n != null && String(n).trim() ? String(n).trim() : null;
}

async function firstNames(orgId: string, ids: readonly string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (ids.length === 0) return out;
  const { data } = await supabaseAdmin.from("staff_profiles").select("id, first_name, last_name, full_name, preferred_name").eq("org_id", orgId).in("id", [...new Set(ids)]);
  for (const s of (data ?? []) as Staff[]) out.set(s.id, firstNameOf(s) || fullNameOf(s));
  return out;
}

export type AskResult = { ok: true } | { ok: false; error: string };

/** Put a saved note's ask on the person's list: the row (the lease), then their task, then their phone hears it.
    Again for the same note is the one ask. `to` must be someone `askPeople` offers the asker. */
export async function askOnNote(input: {
  orgId: string;
  noteId: string;
  jobUuid: string;
  asker: string;
  to: string;
  words: string;
}): Promise<AskResult> {
  const { orgId, noteId, jobUuid, asker, to, words } = input;
  const people = await askPeople(orgId, asker);
  const person = people.find((p) => p.id === to);
  if (!person) return { ok: false, error: "That person can't be asked here." };

  const { data: held, error: holdErr } = await supabaseAdmin
    .from("note_asks")
    .insert({ org_id: orgId, note_id: noteId, sm8_job_uuid: jobUuid, asked_by: asker, asked_to: to })
    .select("id")
    .single();
  if (holdErr || !held) {
    if (missingTable((holdErr as { code?: unknown } | null)?.code)) return { ok: false, error: "Asking isn't on yet. The note is saved." };
    /* the same note again: its ask stands, with its task, or this makes the task it is still missing */
    const { data: was } = await supabaseAdmin.from("note_asks").select("id, task_id, asked_to").eq("org_id", orgId).eq("note_id", noteId).maybeSingle();
    const row = was as { id: string; task_id: string | null; asked_to: string } | null;
    if (!row) return { ok: false, error: "Couldn't ask them. The note is saved." };
    if (row.task_id) return { ok: true };
    return putOnList(orgId, row.id, { noteId, jobUuid, asker, to: row.asked_to, words });
  }
  return putOnList(orgId, String((held as { id: string }).id), { noteId, jobUuid, asker, to, words });
}

async function putOnList(
  orgId: string,
  askId: string,
  a: { noteId: string; jobUuid: string; asker: string; to: string; words: string },
): Promise<AskResult> {
  const { title, detail } = askTask(a.words);
  const { data: task, error } = await supabaseAdmin
    .from("tasks")
    .insert({ org_id: orgId, title, detail, assigned_to: a.to, created_by: a.asker, status: "open", sm8_job_uuid: a.jobUuid })
    .select("id")
    .single();
  if (error || !task) return { ok: false, error: "Couldn't put it on their list. The note is saved." };
  const taskId = String((task as { id: string }).id);
  /* the pair: the row takes the task, or the task goes back out, so a resend makes it once */
  const { data: marked } = await supabaseAdmin
    .from("note_asks")
    .update({ task_id: taskId })
    .eq("org_id", orgId)
    .eq("id", askId)
    .is("task_id", null)
    .select("id");
  if ((marked ?? []).length !== 1) {
    await supabaseAdmin.from("tasks").delete().eq("org_id", orgId).eq("id", taskId);
    return { ok: true };
  }
  await logTaskEvent(orgId, taskId, a.asker, { kind: "created", to: a.to });
  const [names, job] = await Promise.all([firstNames(orgId, [a.asker]), jobNumber(orgId, a.jobUuid)]);
  await pushToStaff(orgId, [a.to], {
    ...askedPush(names.get(a.asker) ?? "", job, a.words),
    path: `/job?id=${encodeURIComponent(a.jobUuid)}&note=${encodeURIComponent(a.noteId)}`,
  });
  return { ok: true };
}

/** The person asked has opened the job's notes: each ask of theirs on it is seen, and its task has their "Got it". */
export async function asksSeen(orgId: string, jobUuid: string, staffId: string): Promise<number> {
  const at = iso();
  const { data, error } = await supabaseAdmin
    .from("note_asks")
    .update({ seen_at: at })
    .eq("org_id", orgId)
    .eq("sm8_job_uuid", jobUuid)
    .eq("asked_to", staffId)
    .is("seen_at", null)
    .select("task_id");
  if (error) return 0;
  const tasks = ((data ?? []) as { task_id: string | null }[]).map((r) => r.task_id).filter((t): t is string => !!t);
  if (tasks.length) {
    await supabaseAdmin.from("tasks").update({ acknowledged_at: at }).eq("org_id", orgId).in("id", tasks).is("acknowledged_at", null);
  }
  return (data ?? []).length;
}

/** Tell the asker it's answered, and say so on the ask when a phone took it. */
async function tellAsker(orgId: string, row: { note_id: string; asked_by: string; asked_to: string; sm8_job_uuid: string }, words: string, at: string, opens: string) {
  const [names, job] = await Promise.all([firstNames(orgId, [row.asked_to]), jobNumber(orgId, row.sm8_job_uuid)]);
  const took = await pushToStaff(orgId, [row.asked_by], {
    ...answeredPush(names.get(row.asked_to) ?? "", job, words),
    path: `/job?id=${encodeURIComponent(row.sm8_job_uuid)}&note=${encodeURIComponent(opens)}`,
  });
  if (took > 0) await supabaseAdmin.from("note_asks").update({ told_at: at }).eq("org_id", orgId).eq("note_id", row.note_id);
}

type HeldAsk = { note_id: string; asked_by: string; asked_to: string; sm8_job_uuid: string; task_id: string | null; answered_at: string | null };
const HELD_COLUMNS = "note_id, asked_by, asked_to, sm8_job_uuid, task_id, answered_at";

/** The person asked answered on the note: the ask is answered by that note, its task is ticked off, and the asker hears
    it. Only the person asked answers an ask, on its own job; anyone else's words are a note like any other. */
export async function answerOnNote(input: { orgId: string; askNoteId: string; answerNoteId: string; jobUuid: string; by: string; words: string }): Promise<boolean> {
  const { orgId, askNoteId, answerNoteId, jobUuid, by, words } = input;
  const { data } = await supabaseAdmin.from("note_asks").select(HELD_COLUMNS).eq("org_id", orgId).eq("note_id", askNoteId).maybeSingle();
  const row = data as HeldAsk | null;
  if (!row || row.asked_to !== by || row.sm8_job_uuid !== jobUuid || row.answered_at) return false;
  const at = iso();
  const { data: won } = await supabaseAdmin
    .from("note_asks")
    .update({ answered_at: at, answer_note_id: answerNoteId, seen_at: at })
    .eq("org_id", orgId)
    .eq("note_id", askNoteId)
    .is("answered_at", null)
    .select("note_id");
  if ((won ?? []).length !== 1) return false;
  /* the seen time stays the first one: only an ask never seen takes the answer's */
  await supabaseAdmin.from("note_asks").update({ seen_at: at }).eq("org_id", orgId).eq("note_id", askNoteId).is("seen_at", null);
  if (row.task_id) {
    const { data: ticked } = await supabaseAdmin
      .from("tasks")
      .update({ status: "done", done_at: at, done_by: by, updated_at: at })
      .eq("org_id", orgId)
      .eq("id", row.task_id)
      .eq("status", "open")
      .select("id");
    if ((ticked ?? []).length) await logTaskEvent(orgId, row.task_id, by, { kind: "done" });
  }
  await tellAsker(orgId, row, words, at, answerNoteId);
  return true;
}

/** A task ticked off (lib/dashboard/task-actions tickTask): the ask it came from is answered, and the asker hears it.
    Best effort, never in the way of the tick. */
export async function answeredByTick(orgId: string, taskId: string, by: string | null): Promise<void> {
  try {
    const { data } = await supabaseAdmin.from("note_asks").select(HELD_COLUMNS).eq("org_id", orgId).eq("task_id", taskId).maybeSingle();
    const row = data as HeldAsk | null;
    if (!row || row.answered_at) return;
    const at = iso();
    const { data: won } = await supabaseAdmin
      .from("note_asks")
      .update({ answered_at: at })
      .eq("org_id", orgId)
      .eq("note_id", row.note_id)
      .is("answered_at", null)
      .select("note_id");
    if ((won ?? []).length !== 1) return;
    const { data: t } = await supabaseAdmin.from("tasks").select("title").eq("org_id", orgId).eq("id", taskId).maybeSingle();
    const named = by && by !== row.asked_to ? { ...row, asked_to: by } : row;
    await tellAsker(orgId, named, String((t as { title?: string } | null)?.title ?? ""), at, row.note_id);
  } catch (err) {
    console.error(`[asks] couldn't answer the ask of task ${taskId}: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/** A task opened again: an ask its tick answered is asked again. One answered on the note stays answered. */
export async function reopenedTask(orgId: string, taskId: string): Promise<void> {
  try {
    await supabaseAdmin
      .from("note_asks")
      .update({ answered_at: null, told_at: null })
      .eq("org_id", orgId)
      .eq("task_id", taskId)
      .is("answer_note_id", null);
  } catch (err) {
    console.error(`[asks] couldn't reopen the ask of task ${taskId}: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/** Each note's ask or answer, for one viewer (./note-asks-shape askViews). Empty when the table isn't there or can't
    be read: the notes are drawn as they were. */
export async function asksOnNotes(orgId: string, jobUuid: string, viewer: string | null): Promise<AskViews> {
  const { data, error } = await supabaseAdmin.from("note_asks").select(ASK_COLUMNS).eq("org_id", orgId).eq("sm8_job_uuid", jobUuid);
  if (error || !data?.length) return new Map();
  const rows = data as AskRow[];
  const people = [...new Set(rows.flatMap((r) => [r.asked_by, r.asked_to]))];
  const taskIds = rows.map((r) => r.task_id).filter((t): t is string => !!t);
  const [names, everyone, { data: tasks }] = await Promise.all([
    firstNames(orgId, people),
    askPeople(orgId, null),
    taskIds.length
      ? supabaseAdmin.from("tasks").select("id, title, status, done_at").eq("org_id", orgId).in("id", taskIds)
      : Promise.resolve({ data: [] as unknown[] }),
  ]);
  const roles = new Map<string, AskRole>(everyone.map((p) => [p.id, p.role]));
  const byTask = new Map(((tasks ?? []) as { id: string; title: string; status: string; done_at: string | null }[]).map((t) => [t.id, t]));
  return askViews(rows, viewer, names, roles, byTask);
}

/** The asking note of each task an ask made, for the phone's To do to open the job at it. Empty where it can't be read. */
export async function askNotesOfTasks(orgId: string, taskIds: readonly string[]): Promise<Map<string, { jobUuid: string; noteId: string }>> {
  const out = new Map<string, { jobUuid: string; noteId: string }>();
  if (taskIds.length === 0) return out;
  const { data, error } = await supabaseAdmin.from("note_asks").select("task_id, note_id, sm8_job_uuid").eq("org_id", orgId).in("task_id", [...taskIds]);
  if (error) return out;
  for (const r of (data ?? []) as { task_id: string; note_id: string; sm8_job_uuid: string }[]) out.set(r.task_id, { jobUuid: r.sm8_job_uuid, noteId: r.note_id });
  return out;
}
