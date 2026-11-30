/* A NOTE IS A CONVERSATION — the turns, pure.

   The Tiff modal (every Tiff button's, app-wide) talks rather than showing
   a review card: you say it, Tiff answers with what she will file and asks
   what she cannot work out, you reply, and she files the moment nothing is
   left to ask. `workboard_notes.turns` (docs/migrations/tiff_modal_turns.sql)
   is that exchange, in order, and Tiff's last turn is the line the diary
   shows under the words.

   PURE AND SHARED. The server appends and caps; the modal renders; neither
   restates the shape. Nothing here reads a clock it was not handed except
   `turn`'s default, which only the server calls. */

/** Where the words were said: the modal's room or the entry box's. A sheet's
    Tiff button has no room; its note has a target instead. */
export const TIFF_ROOMS = ["home", "diary", "tasks", "calendar"] as const;
export type TiffRoom = (typeof TIFF_ROOMS)[number];

export const isTiffRoom = (v: unknown): v is TiffRoom =>
  (TIFF_ROOMS as readonly unknown[]).includes(v);

export type TurnWho = "you" | "tiff";

export type Turn = {
  who: TurnWho;
  text: string;
  /** ISO instant. */
  at: string;
  /** Only on the first "you" turn: the room the words were said in, so a
      reply routes the whole note again with the same hint. */
  room?: TiffRoom;
};

/** The database's own ceiling (`workboard_notes_turns_array`). Six replies
    make fourteen turns, and Done and Undo two more, so this is a backstop
    rather than a limit anyone meets. */
export const TURNS_MAX = 40;

/** How many times a person may answer Tiff on one note. Every reply is an
    Opus call over the whole note, and a seventh round is a note that should
    have been two. */
export const REPLIES_MAX = 6;

/** One turn's words. The transcript itself is capped at 8,000 where it is
    stored; a turn is never longer than what it repeats. */
export const TURN_TEXT_MAX = 8000;

export function turn(who: TurnWho, text: string, at: string = new Date().toISOString()): Turn {
  return { who, text: text.trim().slice(0, TURN_TEXT_MAX), at };
}

/** What the column holds, shaped. A row written before the column existed
    reads `[]` (the column's default), and anything that is not a turn we
    wrote is dropped rather than rendered. */
export function turnsOf(raw: unknown): Turn[] {
  if (!Array.isArray(raw)) return [];
  const out: Turn[] = [];
  for (const t of raw) {
    const row = (t && typeof t === "object" ? t : {}) as Record<string, unknown>;
    if (row.who !== "you" && row.who !== "tiff") continue;
    const text = typeof row.text === "string" ? row.text.trim().slice(0, TURN_TEXT_MAX) : "";
    if (!text) continue;
    const at = typeof row.at === "string" ? row.at : "";
    out.push(isTiffRoom(row.room) ? { who: row.who, text, at, room: row.room } : { who: row.who, text, at });
  }
  return out;
}

/** Append, keeping the note itself (the first turn) and the newest of the
    rest when the ceiling would be passed. An empty turn is not appended. */
export function withTurns(turns: readonly Turn[], ...more: Turn[]): Turn[] {
  const all = [...turns, ...more.filter((t) => t.text.trim() !== "")];
  if (all.length <= TURNS_MAX) return all;
  return [all[0], ...all.slice(all.length - (TURNS_MAX - 1))];
}

/* THE CONVERSATION BEFORE A NEW NOTE. After Tiff has filed one thing, "and
   the same for Smith St" means nothing on its own, so a new note in the same
   conversation carries the turns ahead of it — as context to read the note
   by, never as more to file. Capped the way the ask route caps its history:
   the last six, 4,000 characters each, you or Tiff only. The browser sends
   them, so the server shapes them again and keeps nothing else. */

/** How many earlier turns a new note carries. */
export const EARLIER_TURNS = 6;
/** Per turn: a long answer is trimmed rather than dropped. */
export const EARLIER_TEXT_MAX = 4000;

export type EarlierTurn = { who: TurnWho; text: string };

export function earlierTurns(raw: unknown): EarlierTurn[] {
  const out: EarlierTurn[] = [];
  for (const t of Array.isArray(raw) ? raw : []) {
    const row = (t && typeof t === "object" ? t : {}) as Record<string, unknown>;
    if (row.who !== "you" && row.who !== "tiff") continue;
    const text = typeof row.text === "string" ? row.text.trim().slice(0, EARLIER_TEXT_MAX) : "";
    if (text) out.push({ who: row.who, text });
  }
  return out.slice(-EARLIER_TURNS);
}

/** Replies so far: every "you" turn after the first, which is the note. */
export function repliesIn(turns: readonly Turn[]): number {
  return Math.max(0, turns.filter((t) => t.who === "you").length - 1);
}

/* TWO OF TIFF'S SENTENCES, ONCE, because both sides of the wire say them.
   The server writes them into the conversation; the modal says the first
   itself when the words never reached the server at all, and recognises the
   second as the one question a pick answers rather than a reply. */

/** Tiff's line when routing fails and the words are filed as they were said. */
export const KEPT_AS_SAID = "I couldn't sort that out just now, so it's in your diary as you said it.";

/** The question a pick answers: its options carry their jobs. */
export const WHICH_JOB = "Which job is this for?";

/** The answer to "Which job is this for?" that files it on none. */
export const NO_JOB = "No job";

/** Which person a who-question asks for: one to go somewhere, or one to do
    something (or who paid, or who a name is). Its answers are drawn as one
    dropdown (bug 88). */
export type WhoAsk = "go" | "do";

/** The label a who-question's dropdown wears. */
export const WHO_LABEL: Record<WhoAsk, string> = { go: "Who goes", do: "Who" };

/** The answer to "who goes?" that names nobody in particular. */
export const ANYONE = "Anyone";

/** The room the note was first said in, if it said. */
export const roomOf = (turns: readonly Turn[]): TiffRoom | undefined =>
  turns.find((t) => t.who === "you")?.room;

/* ── A FILED NOTE, SAID BACK ─────────────────────────────────────────────

   Filing ends a note on Tiff's "Done." turn, which repeats the line she
   said her plan in: "Lyle puts the head on the ute." then "Done. Lyle puts
   the head on the ute." The modal only ever showed the second, and the
   diary says it under the words ("Tiff: Done. …"). One shape, here, for the
   server that writes it and the pages that read it back. */

/** Tiff's turn when a note is filed: "Done." and her plan's line. */
export const doneLine = (say: string): string => (say.trim() ? `Done. ${say.trim()}` : "Done.");

/** Tiff's last word in a conversation: the diary's line under the words.
    "" when she has said nothing (a Save, or a note from before the modal). */
export function lastTiff(turns: readonly EarlierTurn[] | undefined): string {
  for (let i = (turns?.length ?? 0) - 1; i >= 0; i--) if (turns![i]!.who === "tiff") return turns![i]!.text;
  return "";
}

/** Her "Done." line: its own turn in the modal, and so is what follows it. */
const isDone = (text: string): boolean => text === "Done." || text.startsWith("Done. ");

/** The conversation as the modal said it, to open it again. Every turn, in
    order, but:
      - the plan's line goes where a "Done." after it, before you speak
        again, says it again (with a question between, when a job answered
        one before the pick was kept: "Which job is this for?");
      - her line and the question she asked after it are ONE turn, as the
        modal joined them (`tiffSince`): "A task for Lyle. Which job is this
        for?". A "Done." stands alone, and so does what came after it (Undo's
        "1 task taken back."), as they did there. */
export function conversationOf(turns: readonly EarlierTurn[]): EarlierTurn[] {
  const out: EarlierTurn[] = [];
  turns.forEach((t, i) => {
    if (t.who === "tiff") {
      for (let j = i + 1; j < turns.length && turns[j]!.who === "tiff"; j++) {
        /* "Done." may say more after it: the job she couldn't find */
        const done = doneLine(t.text);
        if (turns[j]!.text === done || turns[j]!.text.startsWith(`${done} `)) return;
      }
      const last = out.at(-1);
      if (last?.who === "tiff" && !isDone(last.text) && !isDone(t.text)) {
        out[out.length - 1] = { who: "tiff", text: `${last.text} ${t.text}` };
        return;
      }
    }
    out.push({ who: t.who, text: t.text });
  });
  return out;
}

/** Her line with the question she ended it on taken off (the note prompt ends `say` with it, note-brain's
    sayBlock): "I'm filing the leak. Who redoes the gyprock is the one thing I need from you." is "I'm filing the
    leak.". A line that is only a question is "". For a note filed without its answer (leaveNote). */
export function sayWithoutQuestion(say: string, question: string): string {
  const line = say.trim();
  const q = question.trim();
  if (!line) return "";
  if (q && line.endsWith(q)) return line.slice(0, -q.length).trim();
  const sentences = line.match(/[^.!?]+[.!?]+|[^.!?]+$/g)?.map((x) => x.trim()).filter(Boolean) ?? [line];
  if (sentences.length > 1) return sentences.slice(0, -1).join(" ");
  return line.endsWith("?") ? "" : line;
}
