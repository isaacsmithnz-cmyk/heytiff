import type { Heard, HeardEnding, HeardOrder, HeardUsed } from "./heard";
import { endingWords } from "./visit-ending-plan";

/* TIFF'S LINE UNDER A NOTE (the notes and wrap-up mock, board S1; Isaac, 19 December 2026: "not tiff heard. just the
   symbol and her summary in bold"). Under a note written in HeyTiff, when Tiff took something from it, one line: her
   mark and what she took, "Coming back Thursday to run the new duct", "9 things to order, all kept". A note with
   nothing to act on ("Gate code 4821") has none.

   Tiff reads, never writes: the note stays as written. The line is made from what lib/mobile/heard read in the one
   note, never a sentence the model wrote, so it can't say what the note didn't: an ending only when the person's own
   words for it were found in the note, and each part from heard's checked read. At most two parts, " · " between,
   and only as many as fit one line. Pure. */

/** About as much as one line holds under a note on a phone, in bold at 14. */
export const LINE_FITS = 42;

/** "Back Thursday to run the new duct" said as "Coming back Thursday to run the new duct": what follows the person's
    "back", in their words, when the words open with it ("Back Thursday", "Need to come back tomorrow", "I'll be back
    Monday") and something follows it; never a "back" that isn't coming back ("spigots on the back"). */
function backWhen(words: string): string | null {
  const m = /^(?:(?:[\p{L}'’]+\s+){0,2}?(?:come|coming|be|go|going|head|heading|get|getting|pop|popping)\s+)?back\b[\s,.:;-]*(.+?)[\s.!;,]*$/iu.exec(words.trim().replace(/\s+/g, " "));
  return m && m[1] ? m[1] : null;
}

/** How the note says the visit ended, in the words the job note's first line uses ("Coming back, waiting on parts");
    for a coming back with the person's when, theirs ("Coming back Thursday to run the new duct"). Null when the ending
    couldn't be quoted from the note. */
export function endingPart(e: HeardEnding | null): string | null {
  if (!e || !e.words.trim()) return null;
  const plain = endingWords({ answer: e.answer, detail: { ...(e.waiting ? { waiting: e.waiting } : {}), ...(e.reason ? { reason: e.reason } : {}) }, charge: { kind: "job" } });
  if (e.answer !== "coming_back") return plain;
  const when = backWhen(e.words);
  if (!when) return plain;
  const theirs = `Coming back ${when}`;
  const withWhy = e.waiting ? `${theirs}, ${plain.slice("Coming back, ".length)}` : theirs;
  return withWhy.length <= LINE_FITS ? withWhy : theirs.length <= LINE_FITS ? theirs : plain;
}

/** "9 things to order, all kept", "Compressor contactor to order", "1 thing to order". */
export function orderPart(toOrder: readonly HeardOrder[]): string | null {
  if (!toOrder.length) return null;
  const count = toOrder.reduce((n, o) => n + Math.max(1, o.items.length), 0);
  if (count > 1) return `${count} things to order, all kept`;
  const o = toOrder[0]!;
  const name = (o.items[0] ?? (o.what !== o.words ? o.what : "")).trim();
  return name ? `${name} to order` : "1 thing to order";
}

/** A name as it reads mid-sentence: "Drain trap" as "drain trap", "R32 refrigerant" and "PVC" as they are. */
const midSentence = (name: string) => (/^\p{Lu}\p{Ll}/u.test(name) ? name[0]!.toLowerCase() + name.slice(1) : name);
const amount = (u: HeardUsed) => (u.qty === null ? midSentence(u.name) : u.unit ? `${u.qty} ${u.unit} ${midSentence(u.name)}` : `${u.qty} x ${midSentence(u.name)}`);

/** "Used 2 kg R32 refrigerant, 5 m copper pipe"; "Used 4 things" when their names don't fit. */
export function usedPart(used: readonly HeardUsed[]): string | null {
  if (!used.length) return null;
  const named = `Used ${used.map(amount).join(", ")}`;
  return named.length <= LINE_FITS ? named : `Used ${used.length} ${used.length === 1 ? "thing" : "things"}`;
}

/** Tiff's one line for what she heard in one note: the ending, what's to order, what was used, the first two that
    fit one line together; null when she heard nothing in it. */
export function tiffLineOf(heard: Heard): string | null {
  const parts = [endingPart(heard.ending), orderPart(heard.toOrder), usedPart(heard.used)].filter((p): p is string => !!p);
  if (!parts.length) return null;
  const [first, second] = parts as [string, string | undefined];
  return second && `${first} · ${second}`.length <= LINE_FITS ? `${first} · ${second}` : first;
}
