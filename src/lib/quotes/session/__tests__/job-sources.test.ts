/* Read the job (slice 4.5): every note whole and once, oldest first, each a
   source to untick; past the budget the oldest give way, and it says so. */
import type { ReadSpace, SheetReading } from "@/lib/studio/reading";
import type { JobPlan, JobPlanPage } from "@/lib/jobs/plans";
import { BRIEF_BUDGET, briefOf, dayOf, jobSources, planWords } from "../job-sources";

const note = (id: string, at: string, text: string, by: string | null = "Luke Bennett") => ({ id, at, text, by });

it("lists the description, ServiceM8's quote and every note, oldest first and each once", () => {
  const { sources, left } = jobSources({
    description: "Ducted upstairs and down",
    sm8Quote: "As quoted in ServiceM8:\n1 × PEA-M125HAA",
    notes: [
      note("b", "2026-10-06 10:00:00", "Six floor grilles 350 x 150."),
      note("a", "2026-10-05 09:00:00", "Single phase, western side."),
      /* a HeyTiff note sent to ServiceM8 is both, word for word */
      note("c", "2026-10-06 10:01:00", "Six floor grilles  350 x 150.", null),
      note("d", "2026-10-06 11:00:00", "   "),
    ],
  });
  expect(sources.map((s) => s.label)).toEqual(["The job's description", "ServiceM8's quote", "Note, 5 Oct 2026, Luke Bennett", "Note, 6 Oct 2026, Luke Bennett"]);
  expect(left).toBe(0);
  expect(briefOf(sources, new Set(["description", "note:b"]))).toBe("[The job's description]\nDucted upstairs and down\n\n[Note, 6 Oct 2026, Luke Bennett]\nSix floor grilles 350 x 150.");
});

it("keeps the newest notes within the budget and counts the oldest left out", () => {
  const big = "x".repeat(BRIEF_BUDGET / 4);
  const { sources, left } = jobSources({ description: null, sm8Quote: null, notes: ["1", "2", "3", "4"].map((d) => note(d, `2026-10-0${d} 09:00:00`, `${d}${big}`)) });
  expect(sources.map((s) => s.id)).toEqual(["note:2", "note:3", "note:4"]);
  expect(left).toBe(1);
});

it("says a day as people do", () => {
  expect(dayOf("2026-10-06 09:12:00")).toBe("6 Oct 2026");
  expect(dayOf(null)).toBe("");
});

/* Isaac, 2026-10-17: Tiff couldn't see the job's Studio design */
it("lists the job's Studio design as a source, saying read_design reads it", () => {
  const { sources } = jobSources({
    description: "Three bedrooms on a multi",
    sm8Quote: null,
    notes: [],
    designs: [
      { id: "dsn_new", name: "12 Example St", saved: "15 Oct 2026", systems: 2 },
      { id: "dsn_old", name: "12 Example St, first go", saved: "2 Oct 2026", systems: 1 },
    ],
  });
  expect(sources.map((s) => s.id)).toEqual(["description", "design"]);
  expect(sources[1]).toEqual({
    id: "design",
    kind: "design",
    label: "The Studio designs",
    text: "The business's own design of this job, newest first; read_design reads one by its id:\n- 12 Example St (dsn_new), saved 15 Oct 2026, 2 systems\n- 12 Example St, first go (dsn_old), saved 2 Oct 2026, 1 system",
    at: null,
  });
  const one = jobSources({ description: null, sm8Quote: null, notes: [], designs: [{ id: "dsn_new", name: "12 Example St", saved: "15 Oct 2026", systems: 1 }] }).sources;
  expect(one).toEqual([{ id: "design", kind: "design", label: "The Studio design", text: "The business's own design of this job; read_design reads it:\n- 12 Example St (dsn_new), saved 15 Oct 2026, 1 system", at: null }]);
  expect(jobSources({ description: null, sm8Quote: null, notes: [] }).sources).toEqual([]);
});

/* Isaac, 2026-10-11 (3343): quoted again with Tiff, nothing he told the old builder asked again */
it("brings what the person answered on the old builder, question by question", () => {
  const { sources } = jobSources({
    description: null,
    sm8Quote: null,
    notes: [],
    earlier: [
      { question: "Which outside wall do the outdoor unit brackets go on?", answer: "Rear wall, longer run" },
      { question: "How are the pipes concealed?", answer: "Under the floor" },
      { question: "", answer: "dropped" },
    ],
  });
  expect(sources).toEqual([
    { id: "earlier", kind: "earlier", label: "Your answers to the old builder", text: "- Which outside wall do the outdoor unit brackets go on? Rear wall, longer run\n- How are the pipes concealed? Under the floor", at: null },
  ]);
});

/* bug 138, Isaac, 27 November 2026: "its not reading plans?". Read the job
   listed the description, the scope and the notes, and never the job's
   Plans the Scope tab shows; she's given each set with what was read off it */
describe("the job's plans", () => {
  const box = (x: number, y: number, w: number, h: number) => [
    { x, y },
    { x: x + w, y },
    { x: x + w, y: y + h },
    { x, y: y + h },
  ];
  const room = (name: string, outline: { x: number; y: number }[]): ReadSpace => ({ name, named: true, kind: "room", outline, written: "", existing: false, openTo: "", stair: "" });
  const floor = (n: number, over: Partial<JobPlanPage> = {}): JobPlanPage => ({ n, kind: "floor", name: "Ground floor", level: 0, ref: `org/o1/p${n}.png`, preview: null, width: 1600, height: 900, mmPerPx: null, scale: null, ...over });
  const sheet = (spaces: ReadSpace[]): SheetReading => ({ sheetId: "p1", spaces, openings: [], marks: [], furniture: [], checklist: [], flags: [], planUp: "" });
  const plan = (over: Partial<JobPlan>): JobPlan => ({
    id: "jplan_a",
    jobUuid: "job-1",
    documentId: "doc-1",
    attachmentId: null,
    name: "14 Sample Rd, Rev B.pdf",
    sourceRef: null,
    sourceKind: "pdf",
    pageCount: 1,
    pages: [],
    reading: null,
    state: "read",
    said: null,
    addedBy: null,
    addedAt: "2026-11-20T00:00:00Z",
    readAt: "2026-11-20T00:05:00Z",
    ...over,
  });
  const measured = { mmPerPx: 24.4, from: "the 7440 and 3300 mm printed on it", sure: true };
  const read = plan({
    id: "jplan_b",
    pages: [floor(1, { measured })],
    reading: { at: "2026-11-20T00:05:00Z", model: "claude-opus-5-5", floors: { p1: [sheet([room("BED 1", box(100, 100, 205, 167)), room("LIVING", box(400, 100, 100, 180))])] }, failed: [] },
    addedAt: "2026-11-21T00:00:00Z",
  });
  /* an earlier issue of the same floor, which the later one replaces */
  const older = { ...read, id: "jplan_old", name: "14 Sample Rd, Rev A.pdf", addedAt: "2026-11-01T00:00:00Z" };
  const reading = plan({ id: "jplan_c", name: "Garage sketch.jpg", state: "reading", readAt: null });
  const failed = plan({ id: "jplan_d", name: "Site photos.pdf", state: "failed", said: "The plans couldn't be read: no pages", readAt: null });

  it("lists each set in the job's Plans, named as Scope names it, with the rooms read off it", () => {
    const { sources } = jobSources({ description: "Ducted, three bedrooms", sm8Quote: null, notes: [], plans: [older, read, reading, failed] });
    expect(sources.map((s) => [s.id, s.kind, s.label])).toEqual([
      ["description", "description", "The job's description"],
      ["plan:jplan_b", "plan", "Plan, 14 Sample Rd, Rev B.pdf"],
      ["plan:jplan_c", "plan", "Plan, Garage sketch.jpg"],
      ["plan:jplan_d", "plan", "Plan, Site photos.pdf"],
    ]);
    const brief = briefOf(sources, new Set(sources.map((s) => s.id)));
    expect(brief).toContain("[Plan, 14 Sample Rd, Rev B.pdf]\nRead on ");
    expect(brief).toContain("Ground floor, page 1 (sizes off the 7440 and 3300 mm printed on it):\n- BED 1, 20.4 m², about 5 × 4.1 m\n- LIVING, 10.7 m², about 4.4 × 2.4 m");
    expect(brief).not.toContain("Rev A");
  });

  it("says plainly what happens to a set not read yet, or that couldn't be", () => {
    expect(planWords(reading)).toBe("Tiff is reading the plans: its rooms aren't in yet. plan_rooms gives them once it's read, in a minute or two.");
    expect(planWords(failed)).toBe("Couldn't be read: no pages. It can be read again from Read again on the job's Plans, on its Scope tab; till then, ask for the room sizes.");
  });

  it("gives a specification's words on the air, as they were read", () => {
    const spec = plan({ id: "jplan_s", name: "Spec.pdf", kind: "spec", spec: { pages: [4], words: "Exhaust fans ducted to outside." } });
    const { sources } = jobSources({ description: null, sm8Quote: null, notes: [], plans: [spec] });
    expect(sources).toHaveLength(1);
    expect(sources[0]!.label).toBe("Specification, Spec.pdf");
    expect(sources[0]!.text).toMatch(/\nExhaust fans ducted to outside\.$/);
  });
});
