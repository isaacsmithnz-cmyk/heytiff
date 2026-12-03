/* SENT BACK BEFORE SHE ANSWERS. A rule in her prompt is weighed against
   everything else she's working through; a few she's skipped even when
   told, so the turn checks them in code as she goes to answer, and sends
   her back once with what she missed. What a person reads never shows it.

   Asked about the heat load, she runs room_load. On 3465 (re-run 10
   November 2026) Isaac said "have a look at the heat load"; twice she
   looked at the plan close, called it "a sketch with no scale" though it
   prints a 7440 along the bottom, and answered without a load (Isaac, 10
   November 2026: "Yes", to sending her back when asked about the heat load
   and she hasn't run it). The rooms now come off the job's plan, read once
   (plan_rooms, 11 November). Pure. */

/** The person asked about the load, or whether a size covers it. */
const ASKED_LOAD =
  /\b(heat|cooling|room)[ -]?loads?\b|\bload calc|\b(big|large) enough\b|\benough (kw|kilowatts?|capacity)\b|\b(check|confirm|work out)\b[^.?!\n]{0,40}\b(sizing|capacity)\b|\bwill (it|that|the [\w.]+ ?(kw|kilowatt)s?) (cover|handle)\b/i;

export const LOAD_SEND_BACK =
  "Before you answer: you were asked about the heat load and haven't run room_load. Run it now on the rooms the system serves: their sizes from plan_rooms (the job's plan, read once and kept; where none is read yet and one of the job's files is its floor plan, have it read with add), or as the person gave them. Only where there's no plan and no sizes, say which room sizes you need instead. Then answer as you would have, with what the load says. Don't mention this note.";

/** What sends her back as she goes to answer `message`, having run `ran` this turn; none, she answers. */
export function sendBack(message: string, ran: readonly string[]): string | null {
  /* only what the person said: the job's brief rides with the first message */
  const said = message.includes("says:\n") ? message.slice(message.lastIndexOf("says:\n")) : message;
  if (ASKED_LOAD.test(said) && !ran.includes("room_load")) return LOAD_SEND_BACK;
  return null;
}

/* A QUESTION IN HER WORDS ALONE (3581, 2 December 2026). Three replies
   running ended "1. Is 2 people right for the 1.5 day return visit?" and
   she'd never asked it (ask), so it wasn't on the job's questions: "it says
   you have another question", Isaac asked, and only then did she put it
   there. Her rule says every question goes through ask; as she goes to
   answer, each question her words put that isn't open is sent back once. */

const CONTENT_STOP = new Set(["the", "a", "an", "of", "to", "for", "and", "or", "is", "it", "be", "on", "in", "at", "do", "you", "your", "this", "that", "what", "which", "how", "many", "much", "are", "did", "does", "with", "now", "quote", "has", "have", "right", "mean", "meant"]);
const contentWords = (s: string) => new Set(s.toLowerCase().replace(/[’']/g, "").split(/[^a-z0-9.]+/).filter((w) => w.length > 1 && !CONTENT_STOP.has(w)));

/** The questions her words put: each sentence ending "?", outside quote
    marks (what the person said, said back). */
export function questionsSaid(said: string): string[] {
  const bare = said.replace(/[“"][^”"\n]*[”"]/g, "…");
  const out: string[] = [];
  for (const line of bare.split("\n")) {
    const body = line.replace(/^\s*(?:\d+[.)]|[-*•])\s+/, "");
    /* sentences end at a stop and a space, never inside "1.5" */
    for (const sentence of body.split(/(?<=[.?!])\s+/)) {
      const q = sentence.replace(/\*\*/g, "").trim();
      if (q.endsWith("?") && contentWords(q).size >= 2) out.push(q);
    }
  }
  return out;
}

/** One question the same as another: most of the shorter's words are the other's. */
function sameQuestion(a: string, b: string): boolean {
  const x = contentWords(a);
  const y = contentWords(b);
  const [small, big] = x.size <= y.size ? [x, y] : [y, x];
  if (small.size === 0) return false;
  let hit = 0;
  for (const w of small) if (big.has(w)) hit++;
  return hit / small.size >= 0.6;
}

/** The questions her words put that aren't open on the job. */
export function unasked(said: string, open: readonly { question: string; put?: string }[]): string[] {
  return questionsSaid(said).filter((q) => !open.some((o) => sameQuestion(q, o.question)));
}

export const unaskedSendBack = (qs: readonly string[]) =>
  `Before you answer: your words put ${qs.length === 1 ? "this question" : "these questions"} to them without asking (ask), so ${qs.length === 1 ? "it isn't" : "they aren't"} on the job's questions to answer: ${qs.map((q) => `"${q}"`).join(" ")} Ask each that still matters through ask now, with what the quote has in put, or take it out of your words. Then answer as you would have. Don't mention this note.`;
