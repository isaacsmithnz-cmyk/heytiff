import { askLine, calendarRows, firstName, lastTiff, filedSaid, planView, tiffSince, whenOf } from "../plan-view";
import type { NoteProposal } from "@/lib/workboard/note-brain";

/* The plan as Tiff says it: who, then what, then when. The words are the
   spec's ("**{First}**, {title}{, Fri 7:00}", "**Who** {title}" with "Needs
   an answer", and each lane named by where it lands); the keys are the
   server's, so a cross names exactly one row. */

const base: NoteProposal = {
  tasks: [],
  visits: [],
  costs: [],
  variations: [],
  bringItems: [],
  flags: [],
  progressBullets: [],
  commissioningEntries: [],
  issueEntries: [],
  kbEntries: [],
  plainNote: "",
  jobNote: "",
  say: "",
  clarify: null,
};
const task = (title: string, assigneeId: string | null, dueDate = "", remindTime = "") => ({
  title,
  detail: "",
  assigneeId,
  assigneeHint: "",
  dueHint: "",
  dueDate,
  remindTime,
  remindKind: "at" as const,
});
const staff = [{ id: "s1", fullName: "Callum  Reid" }];

describe("planView", () => {
  it("leads a task with the first name and ends it with when", () => {
    const rows = planView({ ...base, tasks: [task("The filters from Reece", "s1", "2026-09-25", "07:00")] }, staff, false);
    expect(rows).toEqual([
      {
        key: "tasks:0",
        lane: "tasks",
        index: 0,
        lead: "Callum",
        join: ", ",
        text: "The filters from Reece, Fri 7:00",
        needs: false,
      },
    ]);
  });

  it("asks who, only while Tiff is still asking", () => {
    const p = { ...base, tasks: [task("Book 3323 in", null)] };
    expect(planView(p, staff, true)[0]).toMatchObject({ lead: "Who", join: " ", needs: true });
    expect(planView(p, staff, false)[0]).toMatchObject({ lead: "Who", needs: false });
  });

  it("names every other lane by where it lands, keyed by its place in the plan", () => {
    const rows = planView(
      {
        ...base,
        flags: [{ message: "Isolator loose", severity: "warn" }],
        issueEntries: [{ body: "E6 again", equipmentHint: "" }],
        bringItems: ["3.5 kW head"],
        progressBullets: ["Pipework run"],
        commissioningEntries: [{ body: "Vacuum held", equipmentHint: "" }],
        kbEntries: [{ title: "E6 clears on the outdoor board", body: "b" }],
      },
      staff,
      false
    );
    expect(rows.map((r) => [r.key, r.lead, r.text, r.kb ?? null])).toEqual([
      ["flags:0", "To follow up", "Isolator loose", null],
      ["issueEntries:0", "Logged", "E6 again", null],
      ["bringItems:0", "Bring", "3.5 kW head", null],
      ["progressBullets:0", "On the job", "Pipework run", null],
      ["commissioningEntries:0", "On the job", "Vacuum held", null],
      ["kbEntries:0", "For everyone", "E6 clears on the outdoor board", "ready"],
    ]);
  });
});

describe("the words around it", () => {
  it("reads a day as a calendar date, whatever the zone", () => {
    expect(whenOf("2026-09-28", "")).toBe("Mon");
    expect(whenOf("", "16:30")).toBe("16:30");
    expect(whenOf("2026-09-25", "07:05")).toBe("Fri 7:05");
    expect(whenOf("", "")).toBe("");
  });

  it("says the question once", () => {
    expect(askLine("Lyle has it. Who books 3323?", "Who books 3323?")).toBe("Lyle has it. Who books 3323?");
    expect(askLine("Lyle has it.", "Who books 3323?")).toBe("Lyle has it. Who books 3323?");
    expect(askLine("", "Who books 3323?")).toBe("Who books 3323?");
  });

  it("reads Tiff's lines off what the server returned", () => {
    const t = (who: "you" | "tiff", text: string) => ({ who, text, at: "" });
    const turns = [t("you", "a"), t("tiff", "Old."), t("you", "b"), t("tiff", "Lyle has it."), t("tiff", "Who books it?")];
    expect(tiffSince(turns)).toBe("Lyle has it. Who books it?");
    expect(lastTiff(turns)).toBe("Who books it?");
    expect(tiffSince([t("you", "a")])).toBe("");
    expect(lastTiff(undefined)).toBe("");
  });

  it("takes the first name however the name is spaced", () => {
    expect(firstName(staff[0]!.fullName)).toBe("Callum");
  });
});

/* What went on the calendar, as the same rows (H22): already on, so nothing
   asks and nothing waits for a press, and each row is its own key. */
describe("calendar rows", () => {
  it("leads each line with its day or its repeat, and asks nothing", () => {
    const rows = calendarRows([
      { lead: "Thu 1 Oct", text: "toolbox talk, 6:45 am" },
      { lead: "Every month", text: "the first Thursday, until Aug 2027" },
    ]);
    expect(rows).toEqual([
      { key: "calendar:0", lane: "calendar", index: 0, lead: "Thu 1 Oct", join: ", ", text: "toolbox talk, 6:45 am", needs: false },
      {
        key: "calendar:1",
        lane: "calendar",
        index: 1,
        lead: "Every month",
        join: ", ",
        text: "the first Thursday, until Aug 2027",
        needs: false,
      },
    ]);
    expect(rows.some((r) => "kb" in r)).toBe(false);
  });
});

describe("filedSaid", () => {
  const t = (who: "you" | "tiff", text: string) => ({ who, text, at: "2026-11-29T01:00:00Z" });

  /* Isaac's walk, 29 November 2026: "Mark it Unsuccessful?" drawn twice */
  it("leaves out the question she ends on, which the ask draws", () => {
    const turns = [t("you", "3611 lost it, and 2 m of conduit used"), t("tiff", "On the job's Used: Conduit, 2 m."), t("tiff", "Mark it Unsuccessful?")];
    expect(filedSaid(turns, "Mark it Unsuccessful?")).toBe("On the job's Used: Conduit, 2 m.");
  });

  it("says her last line only, never her plan and its Done again", () => {
    const turns = [
      t("you", "mark 3612 unsuccessful, and 1 m of conduit"),
      t("tiff", "I'm marking 3612 as unsuccessful and logging 1 m of conduit."),
      t("tiff", "Done. I'm marking 3612 as unsuccessful and logging 1 m of conduit."),
      t("tiff", "On the job's Used: Conduit 20 mm, 1 m."),
      t("tiff", "Mark #3612 Unsuccessful?"),
    ];
    expect(filedSaid(turns, "Mark #3612 Unsuccessful?")).toBe("On the job's Used: Conduit 20 mm, 1 m.");
  });

  it("says every part filed after her Done, a part refused too", () => {
    const turns = [
      t("you", "On 3612 I spent 45 minutes measuring up and used 2 m of conduit"),
      t("tiff", "I'm logging 45 minutes and 2 m of conduit on 3612."),
      t("tiff", "Done. I'm logging 45 minutes and 2 m of conduit on 3612."),
      t("tiff", "Your time wasn't added: Your day isn't on. Clock on first."),
      t("tiff", "On the job's Used: Conduit 20 mm, 2 m."),
    ];
    expect(filedSaid(turns)).toBe("Your time wasn't added: Your day isn't on. Clock on first. On the job's Used: Conduit 20 mm, 2 m.");
  });

  it("is her Done line when nothing follows it", () => {
    expect(filedSaid([t("you", "remind me at 9"), t("tiff", "I'm setting a reminder."), t("tiff", "Done. A reminder at 9.")])).toBe("Done. A reminder at 9.");
  });

  it("is nothing when the question is all she said, and only says since the person spoke", () => {
    expect(filedSaid([t("tiff", "Earlier."), t("you", "make the job"), t("tiff", "Make the job?")], "Make the job?")).toBe("");
    expect(filedSaid(undefined, "Make the job?")).toBe("");
  });
});
