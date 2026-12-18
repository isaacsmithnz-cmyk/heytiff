/* A TASK KEEPS EVERY WORD IT WAS GIVEN (the notes and wrap-up mock, row 3,
   trip 9: "A long list is cut at 200 letters and the rest is gone"; Isaac,
   "Yes, build it", 18 December 2026). A task's title is what a list row
   shows, so it stays short; words longer than a title are never cut off,
   they become the task's detail, whole, and the title is a short name for
   them: "Order for 3612" for "Order for 3612: 2 drain traps, 2 return air
   plenums… 20 cable ties". Pure, so every door that files a task (New,
   Tiff's cards, the note router, an ask from a note) keeps words one way. */

/** The longest title a list row is given. Longer words go whole into the detail. */
export const TITLE_MAX = 200;

/** A short title, at most `max`, for words too long to be one: the words before a colon when they make a name of
    their own ("Order for 3612"), else the first sentence, else the first line, else the words up to a word break with
    "…" on the end, so it never reads as if that were all of it. Words that fit are returned as they are. */
export function shortTitle(words: string, max = TITLE_MAX): string {
  const text = words.trim();
  if (text.length <= max && !text.includes("\n")) return text;
  const head = /^([^:\n]{3,}):/.exec(text)?.[1]?.trim();
  if (head && head.length <= max) return head;
  const first = text.split("\n")[0].trim();
  const stop = first.search(/[.!?](\s|$)/);
  if (stop >= 12 && stop < max) return first.slice(0, stop + 1).trim();
  if (first.length <= max && first.length < text.length) return `${first}…`;
  const cut = first.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > max / 2 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

/** A task's title and detail, nothing lost: a title that fits stays the title, with the detail as given; a longer
    one, or one of several lines (a list), gets a short title (`shortTitle`) and goes whole at the head of the
    detail, the given detail after it. */
export function taskWords(title: string, detail?: string | null): { title: string; detail: string | null } {
  const t = (title ?? "").trim();
  const d = (detail ?? "").trim();
  if (t.length <= TITLE_MAX && !t.includes("\n")) return { title: t, detail: d || null };
  const whole = d && !d.includes(t) ? `${t}\n\n${d}` : d || t;
  return { title: shortTitle(t), detail: whole };
}
