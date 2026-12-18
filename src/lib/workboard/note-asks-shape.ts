/* AN ASK IS A NOTE WITH A PERSON — the pure half (the server half is
   ./note-asks). The notes and wrap-up mock, row 9, boards S12 "Ask who?" and
   S13 "asked, seen, answered" (Isaac, "Yes, build it", 18 December 2026).

   WHO MAY BE ASKED: the workspace's members, each by what they are to the
   person asking: the office first (an admin, or staff who approve or run the
   team), then the owner, then the team, by name in each. Never yourself.

   WHAT THE NOTES SAY OF AN ASK, read for one viewer: the person asked and
   whether it's them, when they saw it, when it was answered and whether the
   asker was told; and on the note that answered it, whose ask it answered. */

import { taskWords } from "@/lib/dashboard/task-words";

export type AskRole = "Office" | "Owner" | "Team";

/** What a member is to someone choosing whom to ask (the S12 board's grey second line). */
export function askRoleOf(role: string | null | undefined, caps: ReadonlySet<string>): AskRole {
  if (role === "owner") return "Owner";
  if (role === "admin" || caps.has("approvals") || caps.has("team")) return "Office";
  return "Team";
}

export type AskPerson = { id: string; name: string; first: string; role: AskRole };

const ROLE_ORDER: Record<AskRole, number> = { Office: 0, Owner: 1, Team: 2 };

/** The office first, then the owner, then the team; by name in each; never the person asking. */
export function orderAskPeople(people: readonly AskPerson[], asker: string | null): AskPerson[] {
  return people
    .filter((p) => p.id !== asker)
    .slice()
    .sort((a, b) => ROLE_ORDER[a.role] - ROLE_ORDER[b.role] || a.name.localeCompare(b.name));
}

/** The task an ask puts on the person's list: the note's words, every one (lib/dashboard/task-words). */
export function askTask(words: string): { title: string; detail: string | null } {
  return taskWords(words);
}

/** A note_asks row as the notes read it. */
export type AskRow = {
  note_id: string;
  asked_by: string;
  asked_to: string;
  task_id: string | null;
  seen_at: string | null;
  answered_at: string | null;
  answer_note_id: string | null;
  told_at: string | null;
};

/** What an asking note carries for the viewer. */
export type NoteAsk = {
  /** the person asked: their id, first name and what they are to the workspace */
  to: { id: string; first: string; role: AskRole | null };
  /** it's the viewer who was asked: they may answer it */
  toYou: boolean;
  seenAt: string | null;
  answeredAt: string | null;
  /** the note that answered it, when it was answered on the note rather than by a tick */
  answerId: string | null;
  /** the task it put on their list, and whether it's done */
  task: { id: string; title: string; done: boolean; doneAt: string | null } | null;
};

/** What an answering note carries: whose ask it answered, and whether they were told. */
export type NoteAnswer = { askId: string; asker: string; told: boolean };

export type AskViews = Map<string, { ask?: NoteAsk; answers?: NoteAnswer }>;

/** Each note's ask or answer, for one viewer. `firsts` is staff id → first name, `roles` staff id → role, `tasks` task
    id → the task now. A row whose person isn't known still says the ask, with no name. */
export function askViews(
  rows: readonly AskRow[],
  viewer: string | null,
  firsts: ReadonlyMap<string, string>,
  roles: ReadonlyMap<string, AskRole>,
  tasks: ReadonlyMap<string, { title: string; status: string; done_at: string | null }>,
): AskViews {
  const out: AskViews = new Map();
  for (const r of rows) {
    const t = r.task_id ? tasks.get(r.task_id) : undefined;
    out.set(r.note_id, {
      ...out.get(r.note_id),
      ask: {
        to: { id: r.asked_to, first: firsts.get(r.asked_to) ?? "", role: roles.get(r.asked_to) ?? null },
        toYou: !!viewer && viewer === r.asked_to,
        seenAt: r.seen_at,
        answeredAt: r.answered_at,
        answerId: r.answer_note_id,
        task: t && r.task_id ? { id: r.task_id, title: t.title, done: t.status === "done", doneAt: t.done_at } : null,
      },
    });
    if (r.answer_note_id) {
      out.set(r.answer_note_id, {
        ...out.get(r.answer_note_id),
        answers: { askId: r.note_id, asker: firsts.get(r.asked_by) ?? "", told: !!r.told_at },
      });
    }
  }
  return out;
}

/** The push the asker's phone hears when it's answered: "Jordan answered on 3620". */
export function answeredPush(answerer: string, job: string | null, words: string): { title: string; body: string } {
  const who = answerer || "Your ask";
  return { title: job ? `${who} answered on ${job}` : `${who} answered`, body: words };
}

/** The push the person asked hears: "Sam asked you on 3620", with the note's words. */
export function askedPush(asker: string, job: string | null, words: string): { title: string; body: string } {
  const who = asker || "Someone";
  return { title: job ? `${who} asked you on ${job}` : `${who} asked you`, body: words };
}
