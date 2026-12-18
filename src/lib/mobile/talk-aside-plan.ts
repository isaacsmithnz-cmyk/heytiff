/* TALK THAT ISN'T THE JOB, FOUND IN WHAT WAS SAID (the notes and wrap-up mock, row 10, Isaac, 18 December 2026:
   "Yes, build it"). A voice note picks up whoever is talking nearby ("we'll do the barbecue Sunday, tell your mum"),
   and until now that went to ServiceM8 as the note. The words land in the job's Notes box first; the stretches read
   as not about the job come back here to be marked in red, for the person to wipe or keep. Nothing is taken out
   here: the box decides, and nothing goes until Save.

   The pure half: what the model said is kept only where it is the person's own words, exactly as they stand in what
   was heard, so the phone can find each one and mark it. No imports, so the tests run on it alone. */

/** As many stretches as are marked in one go. */
export const MOST_ASIDES = 12;
/** What's read at most: four minutes of talk is about 4,000 letters. */
export const MOST_LETTERS = 6000;

/** The model's stretches kept as they stand in `text`, each once, in the order they come, longest first where two
    overlap. A stretch that isn't word for word in what was heard is dropped, never guessed at. */
export function keepAsides(text: string, said: unknown): string[] {
  if (!Array.isArray(said)) return [];
  const found: { at: number; end: number; words: string }[] = [];
  for (const s of said) {
    if (typeof s !== "string") continue;
    const words = s.trim();
    if (words.length < 2) continue;
    const at = text.indexOf(words);
    if (at < 0) continue;
    found.push({ at, end: at + words.length, words });
  }
  found.sort((a, b) => a.at - b.at || b.end - a.end);
  const kept: typeof found = [];
  for (const f of found) {
    const last = kept[kept.length - 1];
    if (last && f.at < last.end) continue;
    kept.push(f);
  }
  return kept.slice(0, MOST_ASIDES).map((f) => f.words);
}

/** The job as the read is told it: its number, what it is and where things stand, in a few lines. */
export function jobLines(job: { number?: string | null; description?: string | null; workDone?: string | null; status?: string | null }): string {
  const cut = (s: string | null | undefined, n: number) => (s ?? "").replace(/\s+/g, " ").trim().slice(0, n);
  return [
    job.number ? `Job ${cut(job.number, 20)}` : "",
    job.status ? `Status: ${cut(job.status, 40)}` : "",
    job.description ? `The job: ${cut(job.description, 800)}` : "",
    job.workDone ? `Work done or quoted: ${cut(job.workDone, 800)}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}
