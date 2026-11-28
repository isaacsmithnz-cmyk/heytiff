/* READ THE JOB (slice 4.5, mock-up screen 1) — what Tiff is given to
   start from: the job's description, ServiceM8's quote when it has one, and
   every note on the job, each whole (not the 8 newest cut at 600
   characters, as the old builder reads them). Each is a source the person
   can untick before she reads; nothing is judged for them here, because a
   rule that guesses which note is about the work is the kind of rule that
   missed the ones that were.

   A quote first drafted on the old builder brings what the person answered
   there too (Isaac, 2026-10-11, on 3343: quoted again with Tiff, nothing he
   told the old one is asked again).

   The brief is the ticked sources, oldest note first, each marked with what
   it is, when and who. A whole job's notes are bounded: past the budget the
   oldest notes give way, and the person is told how many. Pure. */

export type JobSource = {
  id: string;
  kind: "description" | "scope" | "sm8_quote" | "note" | "earlier" | "design";
  /** what it is, as the list shows it: "Note, 6 Oct, Luke" */
  label: string;
  text: string;
  at: string | null;
};

/** The brief's budget, characters: a long job's notes, not a novel. */
export const BRIEF_BUDGET = 40_000;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "2026-10-06 09:12:00" → "6 Oct 2026"; whatever else, as it came. */
export function dayOf(at: string | null): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(at ?? "");
  return m ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}` : "";
}

const squash = (t: string) => t.replace(/\r/g, "").replace(/\n{3,}/g, "\n\n").trim();
const same = (t: string) => t.replace(/\s+/g, " ").trim().toLowerCase();

export function jobSources(input: {
  description: string | null;
  /** the brief at the top of the job's Overview, as it stands */
  scope?: string | null;
  sm8Quote: string | null;
  notes: readonly { id: string; text: string; at: string | null; by: string | null }[];
  /** what the person answered on the old builder, question by question */
  earlier?: readonly { question: string; answer: string }[];
  /** the job's asks answered on its To ask (lib/jobs/job-asks.ts), each with who said it, how and when */
  answered?: readonly { question: string; answer: string }[];
  /** the Studio designs linked to the job, newest first */
  designs?: readonly { id: string; name: string; saved: string; systems: number }[];
}): { sources: JobSource[]; left: number } {
  const out: JobSource[] = [];
  const description = squash(input.description ?? "");
  if (description) out.push({ id: "description", kind: "description", label: "The job's description", text: description, at: null });
  const scope = squash(input.scope ?? "");
  if (scope) out.push({ id: "scope", kind: "scope", label: "The job's scope", text: scope, at: null });
  const quote = squash(input.sm8Quote ?? "");
  if (quote) out.push({ id: "sm8_quote", kind: "sm8_quote", label: "ServiceM8's quote", text: quote, at: null });
  /* the business's own design of the job (Isaac, 2026-10-17): that there is
     one, for her to read whole with read_design */
  const designs = input.designs ?? [];
  if (designs.length) {
    const several = designs.length > 1;
    const each = designs.map((d) => `- ${d.name} (${d.id}), saved ${d.saved}, ${d.systems} ${d.systems === 1 ? "system" : "systems"}`);
    out.push({
      id: "design",
      kind: "design",
      label: several ? "The Studio designs" : "The Studio design",
      text: [several ? "The business's own design of this job, newest first; read_design reads one by its id:" : "The business's own design of this job; read_design reads it:", ...each].join("\n"),
      at: null,
    });
  }
  const earlier = (input.earlier ?? []).filter((a) => a.question.trim() && a.answer.trim());
  if (earlier.length) out.push({ id: "earlier", kind: "earlier", label: "Your answers to the old builder", text: earlier.map((a) => `- ${a.question.trim()} ${a.answer.trim()}`).join("\n"), at: null });
  const answered = (input.answered ?? []).filter((a) => a.question.trim() && a.answer.trim());
  if (answered.length) out.push({ id: "answered", kind: "earlier", label: "Answered on the job's To ask", text: answered.map((a) => `- ${a.question.trim()} ${a.answer.trim()}`).join("\n"), at: null });

  /* every note, oldest first, once: a HeyTiff note sent to ServiceM8 is
     both, word for word */
  const seen = new Set<string>([same(description)]);
  const notes = [...input.notes]
    .filter((n) => n.text.trim())
    .sort((a, b) => ((a.at ?? "") < (b.at ?? "") ? -1 : (a.at ?? "") > (b.at ?? "") ? 1 : 0))
    .filter((n) => {
      const k = same(n.text);
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  /* the newest kept within the budget; the oldest give way */
  let room = BRIEF_BUDGET - out.reduce((n, s) => n + s.text.length, 0);
  const kept: typeof notes = [];
  for (let i = notes.length - 1; i >= 0; i--) {
    const t = squash(notes[i]!.text);
    if (t.length > room) break;
    room -= t.length;
    kept.unshift(notes[i]!);
  }
  for (const n of kept) {
    const day = dayOf(n.at);
    out.push({ id: `note:${n.id}`, kind: "note", label: ["Note", day, n.by].filter(Boolean).join(", "), text: squash(n.text), at: n.at });
  }
  return { sources: out, left: notes.length - kept.length };
}

/** The brief from the sources left ticked, each marked with what it is. */
export function briefOf(sources: readonly JobSource[], ticked: ReadonlySet<string>): string {
  return sources
    .filter((s) => ticked.has(s.id))
    .map((s) => `[${s.label}]\n${s.text}`)
    .join("\n\n");
}
