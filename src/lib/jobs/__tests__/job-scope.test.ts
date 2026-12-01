import type { StoryEntry } from "@/lib/workboard/job-story";
import { SCOPE_SCHEMA, changingWords, descriptionOf, ledeAfterDescription, intoVersion, newlyAdded, sinceRows, versionFrom, pastQuote, points, priceThemWords, quotedLine, sentVersion, scopeMoved, scopeOf, scopePrompt, scopeStamp, scopeWanted, stillAdded, wordsWithoutMoney } from "../job-scope";

/* A job's scope, as Tiff's written brief (Isaac, 28 October 2026: "a common
   point where a quote can get built from"): what she's handed, and how her
   answer is read back. */

const brief = {
  description: "Four systems for the Larkspur Residence.",
  lede: "Four systems for the Larkspur Residence, from Anna Kettlewell Architects' tender set.",
  systems: [
    { area: "Ground floor", kind: "ducted, under the floor", text: "Living/Dining, Kids Play and Guest Bed.", from: ["A200", "A202", ""] },
    { area: "", kind: "", text: "", from: [] },
  ],
  added: [{ text: "Exhaust fans in the three bathrooms", from: "The builder's call, 28 Oct" }, { text: " ", from: "x" }],
  notOurs: ["Solar panels off and back on", 7],
  clarify: [{ q: "Who removes the old units?", who: "Builder" }],
  updates: [{ on: "Wed 28 Oct", from: "Isaac Smith's note", said: "Added the exhaust fans." }],
};

describe("reading Tiff's brief back", () => {
  it("keeps what she wrote and drops what's empty", () => {
    expect(scopeOf(brief)).toEqual({
      description: "Four systems for the Larkspur Residence.",
      lede: brief.lede,
      systems: [{ area: "Ground floor", kind: "ducted, under the floor", text: "Living/Dining, Kids Play and Guest Bed.", from: ["A200", "A202"] }],
      added: [{ text: "Exhaust fans in the three bathrooms", from: "The builder's call, 28 Oct" }],
      notOurs: ["Solar panels off and back on"],
      clarify: [{ q: "Who removes the old units?", who: "Builder" }],
      updates: [{ on: "Wed 28 Oct", from: "Isaac Smith's note", said: "Added the exhaust fans." }],
      undoSaid: "",
    });
  });

  it("is no scope at all when she wrote nothing, or something that isn't one", () => {
    expect(scopeOf({ lede: "", systems: [], added: [], notOurs: [], clarify: [], updates: [] })).toBeNull();
    expect(scopeOf(null)).toBeNull();
    expect(scopeOf("a paragraph")).toBeNull();
  });

  it("keeps at most four latest updates and squeezes the spaces out", () => {
    const updates = Array.from({ length: 6 }, (_, i) => ({ on: `${i}`, from: "x", said: `  said\n ${i} ` }));
    const read = scopeOf({ ...brief, updates })!;
    expect(read.updates.map((u) => u.said)).toEqual(["said 0", "said 1", "said 2", "said 3"]);
  });
});

describe("what Tiff is handed", () => {
  it("is the job's own words and its record, newest first", () => {
    const p = scopePrompt({
      status: "Quote",
      clientName: "Tangent Projects",
      scope: "Fw: Quote 6 Nostrud avenue, Madeupton",
      workDone: null,
      lines: ['2026-10-28 14:40 — note by Isaac Smith: "Builder rang"', "2026-10-08 — 1 document added"],
    });
    expect(p).toContain("Client: Tangent Projects");
    expect(p).toContain("The job, in the office's own words:\nFw: Quote 6 Nostrud avenue, Madeupton");
    expect(p).toContain('newest first:\n2026-10-28 14:40 — note by Isaac Smith: "Builder rang"\n2026-10-08');
    expect(p).not.toContain("invoice description");
  });

  it("asks for no nullable field, so the schema stays within what structured outputs take", () => {
    expect(JSON.stringify(SCOPE_SCHEMA)).not.toContain("null");
  });

  /* the description under the job's name, in the same read (Isaac, 14 November 2026, call 22) */
  it("asks for the description as its own field, the lede's first sentence word for word", () => {
    expect(SCOPE_SCHEMA.required).toContain("description");
    expect(SCOPE_SCHEMA.properties.description).toEqual({ type: "string" });
  });

  it("hands over the brief as it stands with its description, one written before it had one with its first sentence", () => {
    const read = { status: "Quote", clientName: "C", scope: null, workDone: null, lines: [] };
    const was = { description: "", lede: "A ducted system at 125 Exemplar St, Fakewood. Scope from Luke's note.", systems: [], added: [], notOurs: [], clarify: [], updates: [], undoSaid: "" };
    expect(scopePrompt({ ...read, previous: was })).toContain('"description":"A ducted system at 125 Exemplar St, Fakewood."');
  });
});

describe("the description under the job's name", () => {
  it("is the brief's own", () => {
    expect(descriptionOf({ description: "Clean and assess the AC.", lede: "Something else. More." })).toBe("Clean and assess the AC.");
  });

  it("is the lede's first sentence for a brief written before it had one, never cut at a street or a title", () => {
    expect(descriptionOf({ description: "", lede: "Sharon Ironside wants a detailed clean of the AC system. Scope is from the office's description." })).toBe(
      "Sharon Ironside wants a detailed clean of the AC system."
    );
    expect(descriptionOf({ description: "", lede: "Ducted at 4 Smith St. Fakewood for Dr. Lee, quoted as two options. Scope from Luke." })).toBe(
      "Ducted at 4 Smith St. Fakewood for Dr. Lee, quoted as two options."
    );
    expect(descriptionOf({ description: "", lede: "A Mitsubishi 7.1kW single zone." })).toBe("A Mitsubishi 7.1kW single zone.");
  });

  it("is left off the Scope tab's lede, which starts from its second sentence", () => {
    expect(ledeAfterDescription({ description: "Clean the AC.", lede: "Clean the AC. Scope is from the office." })).toBe("Scope is from the office.");
    expect(ledeAfterDescription({ description: "", lede: "Clean the AC. Scope is from the office." })).toBe("Scope is from the office.");
    /* a lede that doesn't open with it is shown whole */
    expect(ledeAfterDescription({ description: "Clean the AC.", lede: "A clean. Scope is from the office." })).toBe("A clean. Scope is from the office.");
  });
});

describe("whose jobs get one", () => {
  it("a job being quoted or worked, made since the first of October", () => {
    expect(scopeWanted("Quote", "2026-10-01 00:00:00")).toBe(true);
    expect(scopeWanted(" work order ", "2026-10-29")).toBe(true);
    expect(scopeWanted("Quote", "2026-09-30 00:00:00")).toBe(false);
    expect(scopeWanted("Quote", null)).toBe(false);
    expect(scopeWanted("Completed", "2026-10-29")).toBe(false);
    expect(scopeWanted("Unsuccessful", "2026-10-29")).toBe(false);
    expect(scopeWanted(null, "2026-10-29")).toBe(false);
  });

  /* Isaac, 14 November 2026, call 23: "Yes" */
  it("a finished job while it has a quote awaiting approval or a visit booked", () => {
    expect(scopeWanted("Completed", "2026-10-08", { visitBooked: true })).toBe(true);
    expect(scopeWanted("Completed", "2026-10-08", { quoteSentOn: "2026-11-12 09:00:00", completedOn: "2026-11-11 22:31:33" })).toBe(true);
    /* a quote sent before it was finished is the one it was done to */
    expect(scopeWanted("Completed", "2026-10-08", { quoteSentOn: "2026-10-09", completedOn: "2026-11-11 22:31:33" })).toBe(false);
    expect(scopeWanted("Completed", "2026-10-08", { quoteSentOn: null, completedOn: "2026-11-11", visitBooked: false })).toBe(false);
    /* still never one made before October, nor a lost job */
    expect(scopeWanted("Completed", "2026-09-30", { visitBooked: true })).toBe(false);
    expect(scopeWanted("Unsuccessful", "2026-10-08", { visitBooked: true })).toBe(false);
  });
});

describe("what a rewrite is due on", () => {
  const note = (key: string, removed = false) => ({ kind: "note", key, day: "2026-10-28", at: "2026-10-28 14:40:00", text: "x", removed }) as unknown as StoryEntry;
  const booking = { kind: "booking", key: "booking:1", day: "2026-11-04", at: null, start: "2026-11-04 11:30:00", crew: [] } as unknown as StoryEntry;
  const photos = { kind: "photos", key: "photos:1", day: "2026-11-01", at: null, count: 2, shown: [] } as unknown as StoryEntry;

  it("moves on a new note and not on a booking or a photo", () => {
    const stamp = scopeStamp([note("a")]);
    expect(scopeStamp([booking, photos, note("a")])).toBe(stamp);
    expect(scopeStamp([note("b"), note("a")])).not.toBe(stamp);
  });

  it("moves when a note is taken back off the job", () => {
    expect(scopeStamp([note("b", true), note("a")])).toBe(scopeStamp([note("a")]));
    expect(scopeStamp([note("b", true), note("a")])).not.toBe(scopeStamp([note("b"), note("a")]));
  });

  it("still gives a job with no note its first brief, and nothing without a story", () => {
    expect(scopeStamp([booking])).toBe("no-notes");
    expect(scopeStamp([])).toBeNull();
  });
});

describe("whether a rewrite changed anything", () => {
  const base = { description: "", lede: "L", systems: [], added: [], notOurs: [], clarify: [], updates: [], undoSaid: "" };
  it("doesn't count its words on the change itself", () => {
    expect(scopeMoved(base, { ...base, undoSaid: "Took it out.", updates: [{ on: "x", from: "y", said: "z" }] })).toBe(false);
    expect(scopeMoved(base, { ...base, added: [{ text: "Exhaust fans", from: "a note" }] })).toBe(true);
  });
});

describe("the brief as it stands", () => {
  const was = { description: "", lede: "As it stands.", systems: [], added: [], notOurs: [], clarify: [], updates: [], undoSaid: "Took it out." };
  const read = { status: "Quote", clientName: "C", scope: null, workDone: null, lines: [] };
  it("is handed over with what was taken out", () => {
    const p = scopePrompt({ ...read, previous: was, setAside: [{ on: "Sun 1 Nov", said: "Added exhaust fans." }] });
    expect(p).toContain("As it stands.");
    expect(p).toContain("Sun 1 Nov: Added exhaust fans.");
    expect(p).not.toContain("undoSaid");
  });
  it("never hands over a priced line of the quote's scope", () => {
    const p = scopePrompt({ ...read, workDone: "Slab penetrations.\nTotal: $55,011.00 + GST\nOption: decommissioning." });
    expect(p).toContain("Slab penetrations.");
    expect(p).toContain("Option: decommissioning.");
    expect(p).not.toContain("55,011");
  });
});

describe("the scope on the quote", () => {
  const scope = (added: string[]) => ({ description: "", lede: "A job.", systems: [], added: added.map((text) => ({ text, from: "A note" })), notOurs: [], clarify: [], updates: [], undoSaid: "" });

  it("finds what a rewrite added, however it's spaced or cased", () => {
    expect(newlyAdded(scope(["New trunking"]), scope(["new  trunking", "A pump"])).map((a) => a.text)).toEqual(["A pump"]);
  });

  it("keeps waiting only what the brief still has", () => {
    expect(stillAdded(scope(["A pump", "Gone", "A pump"]).added, scope(["A pump"])).map((a) => a.text)).toEqual(["A pump"]);
  });

  it("drops a person's line that names a price", () => {
    expect(wordsWithoutMoney("Unit 2 gets trunking\n$85 for it\n350 ex for the removal\nUnit 12 too")).toBe("Unit 2 gets trunking\nUnit 12 too");
  });

  it("says what Price them asks for", () => {
    expect(priceThemWords(scope(["New trunking", "A pump"]).added)).toBe("Price what's been added: New trunking; A pump.");
  });
});

describe("after it's sent", () => {
  it("is past the quote once ServiceM8 sent it or the job's accepted", () => {
    expect(pastQuote({ quoted: null, accepted: false })).toBe(false);
    expect(pastQuote({ quoted: { on: "Wed 28 Oct", version: 1 }, accepted: false })).toBe(true);
    expect(pastQuote({ quoted: null, accepted: true })).toBe(true);
    expect(pastQuote({})).toBe(false);
  });

  it("names the version ServiceM8 sent: one more than those kept before it went", () => {
    const sent = Date.parse("2026-11-04T01:00:00Z");
    expect(sentVersion(sent, [])).toBe(1);
    expect(sentVersion(sent, ["2026-11-03T22:00:00Z"])).toBe(2);
    /* version 2 started after the send: version 1 is still the one sent */
    expect(sentVersion(sent, ["2026-11-04T03:00:00Z"])).toBe(1);
  });

  it("says when it went, and which version once there's more than one", () => {
    expect(quotedLine({ on: "Wed 28 Oct", version: 1 })).toBe("Sent from ServiceM8, Wed 28 Oct");
    expect(quotedLine({ on: "Wed 4 Nov", version: 2 })).toBe("Version 2 sent from ServiceM8, Wed 4 Nov");
  });

  it("writes what's changing in the brief's words, with where each came from", () => {
    expect(changingWords([{ text: "Concealed fan coil unit next to the Study", from: "Anna Kettlewell's email, Tue 3 Nov" }])).toBe(
      "Concealed fan coil unit next to the Study (Anna Kettlewell's email, Tue 3 Nov).",
    );
    expect(changingWords([{ text: "New trunking.", from: "" }, { text: "A pump", from: "Isaac's note" }])).toBe("New trunking; A pump (Isaac's note).");
    expect(changingWords([])).toBe("");
  });

  describe("taken into a version", () => {
    const study = { text: "Concealed fan coil unit next to the Study", from: "Anna Kettlewell's email" };
    const pump = { text: "A condensate pump", from: "Isaac's note" };

    it("marks what's taken with the version's number and keeps the rest open", () => {
      expect(intoVersion([study, pump], ["concealed fan coil unit  next to the study"], 2)).toEqual([{ ...study, version: 2 }, pump]);
    });

    it("is in version 2 until ServiceM8 sends it, then it went", () => {
      const list = [{ ...study, version: 2 }, pump];
      expect(sinceRows({ sincePriced: list, quoted: { on: "Wed 28 Oct", version: 1 }, accepted: false })).toEqual({ open: [pump], inVersion: [{ ...study, version: 2 }], sent: [] });
      expect(sinceRows({ sincePriced: list, quoted: { on: "Wed 4 Nov", version: 2 }, accepted: false })).toEqual({ open: [pump], inVersion: [], sent: [{ ...study, version: 2 }] });
      /* accepted: whichever version the client said yes to went */
      expect(sinceRows({ sincePriced: list, quoted: null, accepted: true }).sent).toEqual([{ ...study, version: 2 }]);
    });

    it("says on Added which version it went in", () => {
      expect(versionFrom({ ...study, version: 2 })).toBe("Version 2, from Anna Kettlewell's email");
      expect(versionFrom({ text: "x", from: "", version: 3 })).toBe("Version 3");
      expect(versionFrom(pump)).toBe("Isaac's note");
    });
  });
});

describe("a lede cut off by a cap (3533, 15 November 2026)", () => {
  it("ends at its last full sentence, never mid-word", () => {
    const { wholeSentences } = jest.requireActual("../supplied-scope") as typeof import("../supplied-scope");
    expect(wholeSentences("Whole-house ducted air at 2 Tempor Street, Demoford. The scope comes from QX Construct's request, so there is no room list or outdoor unit locati", 700)).toBe(
      "Whole-house ducted air at 2 Tempor Street, Demoford.",
    );
    expect(wholeSentences("One sentence. Two sentences.", 700)).toBe("One sentence. Two sentences.");
    expect(wholeSentences("No stop at all here", 700)).toBe("No stop at all here");
  });
});

describe("a system's words as points (Isaac, 1 December 2026: \"scope can be bullet points\")", () => {
  it("is a sentence a point, without its full stop, and a figure or an abbreviation stays whole", () => {
    expect(points("Three heads, about 8.5 kW. Rooms upstairs: the study. Approx. 8 m of pipe. Each head needs a pump.")).toEqual([
      "Three heads, about 8.5 kW",
      "Rooms upstairs: the study",
      "Approx. 8 m of pipe",
      "Each head needs a pump",
    ]);
    expect(points("")).toEqual([]);
  });

  it("cuts a long system at the last sentence that fits, never mid-word (3581: \"Each head needs a condensat\")", () => {
    const text = `${"Pipes run through the walls. ".repeat(50)}Each head needs a condensate pump.`;
    const read = scopeOf({ ...brief, systems: [{ area: "First floor", kind: "multi", text, from: [] }] });
    const said = read!.systems[0].text;
    expect(said.length).toBeLessThanOrEqual(1200);
    expect(said.endsWith("walls.")).toBe(true);
  });
});
