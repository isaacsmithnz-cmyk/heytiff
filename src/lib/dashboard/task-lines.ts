/* New › Task's words (v2): one task a line, so a list makes several at
   once (Isaac, 18 October). Pure, so the form can count what a save will
   make and the action can make exactly that. Nothing is cut: a line too
   long for a title keeps a short one with the whole line as its detail
   (./task-words), and more lines than TASKS_AT_ONCE are refused by the
   action, never dropped (the notes and wrap-up mock, row 3, trip 9). */

import { taskWords } from "./task-words";

/** The most tasks one save makes: a list, not a document. */
export const TASKS_AT_ONCE = 20;

/** The lines a form's words make: one a line, trimmed, blank lines dropped,
    each whole, however long and however many. */
export function taskLinesOf(text: string): string[] {
  return (typeof text === "string" ? text.split(/\r?\n/) : []).map((l) => l.trim()).filter(Boolean);
}

/** Each line as a task's title and detail, nothing lost (./task-words). */
export function tasksOfLines(text: string): { title: string; detail: string | null }[] {
  return taskLinesOf(text).map((l) => taskWords(l));
}

/** Words that a reader of the save should hear: more lines than one save makes. Null when it can go. */
export function tooManyLines(text: string): string | null {
  const n = taskLinesOf(text).length;
  return n > TASKS_AT_ONCE ? `That's ${n} lines, and one save makes at most ${TASKS_AT_ONCE} tasks. Put the list in one task, or save it in parts.` : null;
}
