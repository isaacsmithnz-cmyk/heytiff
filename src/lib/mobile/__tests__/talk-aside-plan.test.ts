import { jobLines, keepAsides, MOST_ASIDES } from "../talk-aside-plan";

/* Talk that isn't the job, marked in a job's Notes box (the notes and wrap-up mock, row 10, 18 December 2026): only
   stretches that stand word for word in what was heard come back, once each, in order. */

const HEARD = "Yeah he reckons Saturday's no good so we'll do the barbecue Sunday, tell your mum. Unit's in, just need to gas it.";

describe("keepAsides", () => {
  it("keeps a stretch that is in the words as it stands", () => {
    expect(keepAsides(HEARD, ["Yeah he reckons Saturday's no good so we'll do the barbecue Sunday, tell your mum."])).toEqual([
      "Yeah he reckons Saturday's no good so we'll do the barbecue Sunday, tell your mum.",
    ]);
  });

  it("drops a stretch that was reworded, never guessing where it was", () => {
    expect(keepAsides(HEARD, ["He reckons Saturday is no good"])).toEqual([]);
  });

  it("trims each stretch, and drops blanks, single letters and what isn't words", () => {
    expect(keepAsides(HEARD, ["  tell your mum.  ", "", "a", 7, null])).toEqual(["tell your mum."]);
  });

  it("puts them in the order they were said, once each, the longer of two that overlap", () => {
    expect(keepAsides(HEARD, ["tell your mum.", "we'll do the barbecue Sunday, tell your mum.", "Yeah he reckons", "tell your mum."])).toEqual([
      "Yeah he reckons",
      "we'll do the barbecue Sunday, tell your mum.",
    ]);
  });

  it("is nothing for an answer that isn't a list", () => {
    expect(keepAsides(HEARD, "tell your mum.")).toEqual([]);
    expect(keepAsides(HEARD, undefined)).toEqual([]);
  });

  it("marks no more than its most in one go", () => {
    const words = Array.from({ length: 20 }, (_, i) => `word${i}.`).join(" ");
    expect(keepAsides(words, words.split(" "))).toHaveLength(MOST_ASIDES);
  });
});

describe("jobLines", () => {
  it("says the job in a few lines, leaving out what it hasn't got", () => {
    expect(jobLines({ number: "3620", description: "Replace  split\nsystem", workDone: null, status: "Work Order" })).toBe(
      "Job 3620\nStatus: Work Order\nThe job: Replace split system"
    );
    expect(jobLines({})).toBe("");
  });
});
