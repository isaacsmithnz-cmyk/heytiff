import { answeredPush, askedPush, askRoleOf, askTask, askViews, orderAskPeople, type AskPerson, type AskRow } from "../note-asks-shape";

/* AN ASK IS A NOTE WITH A PERSON (the notes and wrap-up mock, boards S12 and S13). Made-up people: Sam asks Jordan. */

describe("who may be asked", () => {
  it("says what each member is: the owner, the office, the team", () => {
    expect(askRoleOf("owner", new Set())).toBe("Owner");
    expect(askRoleOf("admin", new Set())).toBe("Office");
    expect(askRoleOf("staff", new Set(["approvals"]))).toBe("Office");
    expect(askRoleOf("staff", new Set(["workboard"]))).toBe("Team");
  });

  it("lists the office first, then the owner, then the team, by name, and never the person asking", () => {
    const p = (id: string, name: string, role: AskPerson["role"]): AskPerson => ({ id, name, first: name.split(" ")[0], role });
    const people = [p("s-alex", "Alex Example", "Team"), p("s-chris", "Chris Example", "Owner"), p("s-sam", "Sam Example", "Team"), p("s-jordan", "Jordan Example", "Office"), p("s-ash", "Ash Example", "Team")];
    expect(orderAskPeople(people, "s-sam").map((x) => x.first)).toEqual(["Jordan", "Chris", "Alex", "Ash"]);
  });
});

describe("the task an ask makes", () => {
  it("is the note's words, every one", () => {
    expect(askTask("Can you quote the second unit upstairs, 7 kW, same as this one?")).toEqual({
      title: "Can you quote the second unit upstairs, 7 kW, same as this one?",
      detail: null,
    });
    const long = `Can you quote the second unit upstairs. ${"It needs a longer run of pipe and a new isolator. ".repeat(6)}`.trim();
    const t = askTask(long);
    expect(t.title).toBe("Can you quote the second unit upstairs.");
    expect(t.detail).toBe(long);
  });
});

describe("what the notes say of an ask", () => {
  const row: AskRow = {
    note_id: "n-ask",
    asked_by: "s-sam",
    asked_to: "s-jordan",
    task_id: "t-1",
    seen_at: "2026-12-16T03:05:00Z",
    answered_at: "2026-12-16T03:20:00Z",
    answer_note_id: "n-answer",
    told_at: "2026-12-16T03:20:01Z",
  };
  const firsts = new Map([
    ["s-sam", "Sam"],
    ["s-jordan", "Jordan"],
  ]);
  const roles = new Map([["s-jordan", "Office" as const]]);
  const tasks = new Map([["t-1", { title: "Quote the second unit", status: "done", done_at: "2026-12-16T03:20:00Z" }]]);

  it("says who was asked, when it was seen and answered, and its task, on the asking note", () => {
    const v = askViews([row], "s-sam", firsts, roles, tasks);
    expect(v.get("n-ask")?.ask).toEqual({
      to: { id: "s-jordan", first: "Jordan", role: "Office" },
      toYou: false,
      seenAt: row.seen_at,
      answeredAt: row.answered_at,
      answerId: "n-answer",
      task: { id: "t-1", title: "Quote the second unit", done: true, doneAt: "2026-12-16T03:20:00Z" },
    });
  });

  it("says whose ask a note answered, and that they were told", () => {
    const v = askViews([row], "s-jordan", firsts, roles, tasks);
    expect(v.get("n-answer")?.answers).toEqual({ askId: "n-ask", asker: "Sam", told: true });
    expect(v.get("n-ask")?.ask?.toYou).toBe(true);
  });

  it("says an ask not yet seen or answered, and one whose task is gone", () => {
    const v = askViews([{ ...row, seen_at: null, answered_at: null, answer_note_id: null, told_at: null, task_id: null }], null, firsts, roles, tasks);
    expect(v.get("n-ask")?.ask).toMatchObject({ seenAt: null, answeredAt: null, answerId: null, task: null, toYou: false });
    expect(v.has("n-answer")).toBe(false);
  });
});

describe("the pushes", () => {
  it("tell the person asked, and the asker when it's answered, by the job's number", () => {
    expect(askedPush("Sam", "3620", "Can you quote the second unit?")).toEqual({ title: "Sam asked you on 3620", body: "Can you quote the second unit?" });
    expect(answeredPush("Jordan", "3620", "Quote's going out tonight")).toEqual({ title: "Jordan answered on 3620", body: "Quote's going out tonight" });
    expect(answeredPush("Jordan", null, "Done").title).toBe("Jordan answered");
  });
});
