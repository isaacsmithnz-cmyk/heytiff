import { planRows, type PlanLane } from "@/lib/workboard/note-draft";
import type { NoteProposal, NoteStaff } from "@/lib/workboard/note-brain";
import type { Turn } from "@/lib/workboard/note-turns";
import type { LinePlanRow } from "@/lib/calendar/line";
import type { VariationCard } from "@/lib/workboard/note-variation";
import { skillRow, type SkillMade } from "@/lib/workboard/note-skills";

/* WHAT TIFF WILL FILE, AS SHE SAYS IT — pure.

   The plan is a list inside Tiff's turn, one row per thing, each read the
   way she would say it: who, then what, then when. "**Lyle**, the Bellevue
   Hill head is on the ute". A task with nobody on it is the one thing she
   cannot work out, so its row asks instead: "**Who** books 3323 in" beside
   "Needs an answer". The other lanes name themselves by where they land.

   A row is keyed by its place in the STORED proposal (`planRows`), never by
   its words, so a cross on a row names exactly one row to the server. */

export type PlanRowView = {
  key: string;
  /** Where the row lands: a lane of the note, or the calendar. */
  lane: PlanLane | "calendar";
  index: number;
  /** The bold word that leads the row: a first name, "Who", or the lane. */
  lead: string;
  /** What joins the lead to the rest: "**Lyle**, the head is on the ute"
      reads with a comma, and "**Who** books 3323 in" is one clause. */
  join: ", " | " ";
  /** The rest of the row: the title and, for a task, when. */
  text: string;
  /** Nobody is on this task yet: the row asks "Needs an answer". */
  needs: boolean;
  /** Taken off the plan by its cross. */
  off?: boolean;
  /** A library entry waits for its own press ("Add to the Library"). */
  kb?: "ready" | "busy" | "added";
  /** Once filed, where the thing it made opens: a variation's quote page. */
  open?: string;
};

/** The lane's own word, where a row has no person to lead with. */
const LEAD: Record<Exclude<PlanLane, "tasks" | "visits" | "skills">, string> = {
  costs: "Cost",
  variations: "Variation",
  flags: "To follow up",
  issueEntries: "Logged",
  bringItems: "Bring",
  progressBullets: "On the job",
  commissioningEntries: "On the job",
  kbEntries: "For everyone",
};

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** "Fri 7:00" from the task's day and time; "" when it has neither. The day
    is read as a calendar date, so no zone can move it to the day before. */
export function whenOf(dueDate: string, remindTime: string): string {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dueDate);
  const day = d ? DAYS[new Date(Date.UTC(+d[1], +d[2] - 1, +d[3])).getUTCDay()] : "";
  const t = /^(\d{1,2}):(\d{2})$/.exec(remindTime);
  const time = t ? `${Number(t[1])}:${t[2]}` : "";
  return [day, time].filter(Boolean).join(" ");
}

export const firstName = (fullName: string): string => fullName.trim().split(/\s+/)[0] ?? "";

/** The plan's rows, in the order `planRows` keeps. `asking` is whether Tiff
    is still waiting on something: only then does an unassigned task ask. */
export function planView(
  proposal: NoteProposal,
  staff: readonly NoteStaff[],
  asking: boolean
): PlanRowView[] {
  return planRows(proposal).map((row) => {
    const base = { key: row.key, lane: row.lane, index: row.index };
    if (row.lane === "tasks") {
      const task = proposal.tasks[row.index]!;
      const who = task.assigneeId ? staff.find((s) => s.id === task.assigneeId) : undefined;
      const when = whenOf(task.dueDate, task.remindTime);
      const text = when ? `${task.title.trim()}, ${when}` : task.title.trim();
      if (who) return { ...base, lead: firstName(who.fullName), join: ", ", text, needs: false };
      return { ...base, lead: "Who", join: " ", text, needs: asking };
    }
    if (row.lane === "visits") {
      /* "**Lyle**, commissioning, Fri 14:00"; a visit with no clear time
         says its day alone, and Tiff asks which time once the rest is in */
      const visit = proposal.visits[row.index]!;
      const who = visit.assigneeId ? staff.find((s) => s.id === visit.assigneeId) : undefined;
      const when = whenOf(visit.day, visit.start);
      const text = when ? `${visit.work.trim()}, ${when}` : visit.work.trim();
      if (who) return { ...base, lead: firstName(who.fullName), join: ", ", text, needs: false };
      return { ...base, lead: "Who", join: " ", text, needs: asking };
    }
    if (row.lane === "skills") {
      /* "**Used**, 3/8 5/8 pair coil, 14 m", "**Isaac**, blocked out Fri
         12:00 to 3:30, dentist" (note-skills). A status or a new job waits
         on its answer, and says so. */
      const sk = proposal.skills![row.index]!;
      const who = sk.whoId ? staff.find((s) => s.id === sk.whoId) : undefined;
      const r = skillRow(sk, who ? firstName(who.fullName) : "");
      return { ...base, lead: r.lead, join: ", ", text: r.text, needs: r.needs };
    }
    return {
      ...base,
      lead: LEAD[row.lane],
      join: ", ",
      text: row.text.trim(),
      needs: false,
      ...(row.lane === "kbEntries" ? { kb: "ready" as const } : {}),
    };
  });
}

/** The plan's rows once filed, with what a variation became laid over its
    row: "Started variation 1: return grille in Bed 2", and the quote page
    on it as the row's Open (note-variation). A task it became says so. */
export function withVariationCards(rows: readonly PlanRowView[], cards: readonly VariationCard[] | undefined): PlanRowView[] {
  if (!cards?.length) return [...rows];
  return rows.map((r) => {
    const card = r.lane === "variations" ? cards.find((c) => c.index === r.index) : undefined;
    return card ? { ...r, text: card.title, ...(card.href ? { open: card.href } : {}) } : r;
  });
}

/** The plan's rows once filed, with what a skill did laid over its row:
    the line it said, and where it opens. A skill still waiting on its
    answer keeps asking; one done no longer does. */
export function withSkillsMade(rows: readonly PlanRowView[], made: readonly SkillMade[] | undefined): PlanRowView[] {
  if (!made?.length) return [...rows];
  return rows.map((r) => {
    const m = r.lane === "skills" ? made.find((x) => x.index === r.index && !x.undone) : undefined;
    return m ? { ...r, needs: false, ...(m.open ? { open: m.open } : {}) } : r;
  });
}

/** What she put on the calendar, as the same rows: "**Thu 1 Oct**, toolbox
    talk, 6:45 am", "**Every month**, the first Thursday, until Aug 2027". It
    is already on, so nothing asks and nothing waits for a press. */
export function calendarRows(plan: readonly LinePlanRow[]): PlanRowView[] {
  return plan.map((row, index) => ({
    key: `calendar:${index}`,
    lane: "calendar",
    index,
    lead: row.lead,
    join: ", ",
    text: row.text,
    needs: false,
  }));
}

/** Tiff's question, said once: her line already ends with it when the model
    followed the brief, and when it did not the question is added.

    A LINE THAT ASKS ALREADY ASKS IT (bug 87, Isaac, 24 November 2026: "Who
    should go to Exampleton to move it, and when? Who should go to Exampleton
    to move the master bedroom grille, and when?"). Her line asked the
    question in her own words and the question asked it in the record's, so
    the two never matched letter for letter and both were said. A line with
    a question in it is her question, in the language she spoke. */
export function askLine(say: string, question: string): string {
  const s = say.trim();
  const q = question.trim();
  if (!s) return q;
  if (!q || s.includes(q) || s.includes("?")) return s;
  return `${s} ${q}`;
}

/** What Tiff has said since you last spoke, as one line — the turns a
    server call returned end with it. */
export function tiffSince(turns: readonly Turn[] | undefined): string {
  if (!turns?.length) return "";
  const out: string[] = [];
  for (let i = turns.length - 1; i >= 0 && turns[i]!.who === "tiff"; i--) out.unshift(turns[i]!.text);
  return out.join(" ");
}

/** What she says filed, since the person last spoke: each line after her
    "Done." (what each part came to), or her last line when nothing follows
    it. Her last line alone hid a part refused: "On 3612 I spent 45 minutes
    measuring up and used 2 m of conduit" said only the conduit, with "Your
    time wasn't added: Your day isn't on" kept and never shown (the second
    walk, 29 November 2026). A question she ends on (Make the job? Move the
    visit? Mark it Unsuccessful?) is left out: the ask draws it, and said here
    too it was drawn twice. "" when the question is all she said. */
export function filedSaid(turns: readonly Turn[] | undefined, question?: string): string {
  const all = turns ?? [];
  const last = all.at(-1);
  const upTo = question && last?.who === "tiff" && last.text === question ? all.slice(0, -1) : all;
  const since: string[] = [];
  for (let i = upTo.length - 1; i >= 0 && upTo[i]!.who === "tiff"; i--) since.unshift(upTo[i]!.text);
  const done = since.findLastIndex((t) => t === "Done." || t.startsWith("Done. "));
  const after = done >= 0 ? since.slice(done + 1) : [];
  return after.length ? after.join(" ") : (since.at(-1) ?? "");
}

/** Tiff's last line in what a server call returned — the diary's line under
    the words too, so it is said once, with the turns (note-turns). */
export { lastTiff } from "@/lib/workboard/note-turns";
