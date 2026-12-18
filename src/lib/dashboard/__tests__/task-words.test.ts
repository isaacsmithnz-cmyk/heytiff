import { shortTitle, taskWords, TITLE_MAX } from "../task-words";
import { taskLinesOf, tasksOfLines, tooManyLines, TASKS_AT_ONCE } from "../task-lines";

/* A TASK KEEPS EVERY WORD (the notes and wrap-up mock, row 3, trip 9: "A long
   list is cut at 200 letters and the rest is gone"). Made-up jobs and parts. */

const ORDER =
  "Order for 3612: 2 drain traps, 2 return air plenums with 16 inch spigots and a filter trap, 4 branches 16/12/12, " +
  "2 bags of 12 inch duct, 1 Linear 4-zone kit, 2 wireless receivers, 6 ceiling spigots 12 inch, 1 roll of foil tape, 20 cable ties";

describe("a task's words", () => {
  it("keep a title that fits as it is, with the detail as given", () => {
    expect(taskWords("Ring the client about Thursday", "Before 10")).toEqual({ title: "Ring the client about Thursday", detail: "Before 10" });
    expect(taskWords("Ring the client")).toEqual({ title: "Ring the client", detail: null });
  });

  it("give a long one a short title and keep every word as the detail", () => {
    expect(ORDER.length).toBeGreaterThan(TITLE_MAX);
    const kept = taskWords(ORDER);
    expect(kept.title).toBe("Order for 3612");
    expect(kept.detail).toBe(ORDER);
  });

  it("put the whole words before a detail it already had, and never twice", () => {
    expect(taskWords(ORDER, "From the van").detail).toBe(`${ORDER}\n\nFrom the van`);
    expect(taskWords(ORDER, `${ORDER}\n\nFrom the van`).detail).toBe(`${ORDER}\n\nFrom the van`);
  });

  it("keep a list of lines whole, under its first line", () => {
    const list = "2 drain traps\n4 branches\n20 cable ties";
    expect(taskWords(list)).toEqual({ title: "2 drain traps…", detail: list });
    expect(taskWords("Parts for 3612:\n2 drain traps\n4 branches")).toEqual({ title: "Parts for 3612", detail: "Parts for 3612:\n2 drain traps\n4 branches" });
  });

  it("never give a short title that reads as if it were all of it", () => {
    const long = "word ".repeat(80).trim();
    const t = shortTitle(long);
    expect(t.length).toBeLessThanOrEqual(TITLE_MAX);
    expect(t.endsWith("…")).toBe(true);
    expect(shortTitle("The unit's in but it needs gas. Then the controller goes in the hall, and the old one comes off the wall, and " + "x ".repeat(80))).toBe(
      "The unit's in but it needs gas.",
    );
  });
});

describe("New › Task's lines", () => {
  it("are each whole, however long", () => {
    expect(taskLinesOf(`${ORDER}\n\n  Ring the client  `)).toEqual([ORDER, "Ring the client"]);
    expect(tasksOfLines(`${ORDER}\nRing the client`)).toEqual([
      { title: "Order for 3612", detail: ORDER },
      { title: "Ring the client", detail: null },
    ]);
  });

  it("are never dropped past the most one save makes: the save is refused, saying why", () => {
    const many = Array.from({ length: TASKS_AT_ONCE + 5 }, (_, i) => `Task ${i + 1}`).join("\n");
    expect(taskLinesOf(many)).toHaveLength(TASKS_AT_ONCE + 5);
    expect(tooManyLines(many)).toMatch(/25 lines/);
    expect(tooManyLines("one\ntwo")).toBeNull();
  });
});
