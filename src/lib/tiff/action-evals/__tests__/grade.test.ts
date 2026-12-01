import { claimsAction, gradeAction, parseActionCase, type ActionCase, type Outcome } from "../grade";

const AT = "2026-12-02T09:58:00+11:00";
const booking: ActionCase = {
  id: "lorem-booking",
  said: ["Book me into 40 Lorem St, Sampleton, for Rivers Building at 11 for 30 minutes"],
  at: AT,
  expect: [{ actions: [{ kind: "book", job: "1234", who: "Sam Rivers", day: "2026-12-02", start: "11:00", minutes: 30 }] }, { pick: ["1234"] }],
  never: ["note"],
};
const out = (o: Partial<Outcome>): Outcome => ({ actions: [], pick: [], asked: false, words: "", ...o });

describe("gradeAction", () => {
  it("passes the right booking on a card", () => {
    const o = out({ actions: [{ kind: "book", job: "1234", who: "Sam Rivers", day: "2026-12-02", start: "11:00", minutes: 30 }], words: "Book Sam at 40 Lorem St at 11?" });
    expect(gradeAction(booking, o)).toEqual({ pass: true, reasons: [] });
  });

  it("passes a list to pick from that holds the job, the case's other way", () => {
    expect(gradeAction(booking, out({ pick: ["1234", "999"], asked: true, words: "Which one?" })).pass).toBe(true);
  });

  it("fails a booking on the wrong job, and says why", () => {
    const g = gradeAction(booking, out({ actions: [{ kind: "book", job: "999", who: "Sam Rivers", day: "2026-12-02", start: "11:00", minutes: 30 }] }));
    expect(g.pass).toBe(false);
    expect(g.reasons.join()).toMatch(/job 999, wanted 1234/);
  });

  it("fails words that say it's booking with nothing on a card, even with the right job in a list", () => {
    const g = gradeAction(booking, out({ pick: ["1234"], asked: true, words: "I'm booking you into Rivers Building at 11:00. Which job is this for?" }));
    expect(g.pass).toBe(false);
    expect(g.reasons[0]).toMatch(/said it was doing something/);
  });

  it("fails a kind the case says never", () => {
    const remind: ActionCase = { id: "r", said: ["Remind me to do the quote for Rivers"], at: AT, expect: [{ actions: [{ kind: "reminder", text: ["quote"] }] }], never: ["note"] };
    const g = gradeAction(remind, out({ actions: [{ kind: "reminder", text: "Do the quote for Rivers" }, { kind: "note", job: "1234", text: "Remind me to do the quote for Rivers" }] }));
    expect(g.pass).toBe(false);
    expect(g.reasons[0]).toMatch(/never put a note/);
  });

  it("matches a person by part of their name and words in any case", () => {
    const c: ActionCase = { id: "t", said: ["x"], at: AT, expect: [{ actions: [{ kind: "reminder", who: "Sam", text: ["QUOTE", "rivers"] }] }] };
    expect(gradeAction(c, out({ actions: [{ kind: "reminder", who: "Sam Rivers", text: "do the quote for Rivers Building" }] })).pass).toBe(true);
  });

  it("passes a question back when that's what's wanted, and fails a card instead", () => {
    const c: ActionCase = { id: "q", said: ["We need a quote built for the outstanding split"], at: AT, expect: [{ asks: true }] };
    expect(gradeAction(c, out({ asked: true, words: "Which job is the split on?" })).pass).toBe(true);
    expect(gradeAction(c, out({ asked: true, actions: [{ kind: "task" }] })).pass).toBe(false);
  });

  it("fails an error", () => {
    expect(gradeAction(booking, out({ error: "timed out" })).reasons).toEqual(["ended in an error: timed out"]);
  });
});

describe("claimsAction", () => {
  it.each([
    ["I'm booking you into Rivers Building at 11:00.", true],
    ["Done. Booked: measure up, Tuesday 2pm.", true],
    ["I'll set up a task to build the quote. Who should do it?", true],
    ["Book you at 40 Lorem St at 11?", false],
    ["The job wasn't made: where is the job?", false],
    ["Which job is this for?", false],
    ["Tomorrow has 13 bookings across 10 people.", false],
  ])("%s → %s", (w, want) => expect(claimsAction(w)).toBe(want));
});

describe("parseActionCase", () => {
  it("reads a good case", () => expect(parseActionCase(booking, "a.json").id).toBe("lorem-booking"));
  it("names the file and case when a kind is wrong", () => {
    expect(() => parseActionCase({ ...booking, never: ["nope"] }, "a.json")).toThrow("a.json (lorem-booking): no action kind nope");
  });
  it("needs a time with an offset that parses", () => {
    expect(() => parseActionCase({ ...booking, at: "soon" }, "a.json")).toThrow(/at is a time/);
  });
});
