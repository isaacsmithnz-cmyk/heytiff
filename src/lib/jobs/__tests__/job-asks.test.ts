import {
  replyLine,
  repliesOf,
  repliesPrompt,
  withReplies,
  askDraft,
  askedLine,
  peopleOfEmails,
  toAskBy,
  withAsked,
  askId,
  openWords,
  answerLine,
  answerOf,
  answersWords,
  askKey,
  askWhere,
  asksOf,
  asksStamp,
  keptOf,
  likeness,
  SAME_ASK,
  sayerFor,
  sayersFor,
  withAnswer,
  withoutAnswer,
  type KeptAsk,
} from "../job-asks";

/* A JOB'S ASKS (join 3): one list, the supplied scope's questions first and
   the brief's that aren't one of them, answered once. The questions are a
   builder's set's, as the supplied scope and the brief each put them. */

const supplied = [
  {
    q: "The mechanical engineer's design and specification is referred to but not supplied. Can we have it, with unit models, capacities and outdoor unit locations?",
    who: "Architect",
  },
  {
    q: "A102 shows 20 L/s and 40 L/s exhaust to PWD rooms. Which room gets which rate?",
    who: "Architect",
  },
  {
    q: "Which rooms count as living and bedroom areas for the air conditioning, and is it ducted or split?",
    who: "Architect",
  },
  {
    q: "Is kitchen and laundry exhaust to be supplied by us, and what rates apply to them and to the bathrooms?",
    who: "Builder",
  },
];
const brief = [
  {
    q: "Which living and bedroom rooms get air conditioning, and where do the indoor and outdoor units go?",
    who: "Architect",
  },
  {
    q: "Is there a mechanical engineer's design and specification for the ventilation and air conditioning, and can we have it?",
    who: "Architect",
  },
  {
    q: "Which PWD gets 20 L/s and which gets 40 L/s, and where are the bathrooms and laundries that need exhaust?",
    who: "Architect",
  },
];
const answer = {
  text: "Bedrooms 1 to 8, the living, dining, kitchen and family, the study and the game room. Ducted.",
  said: "Architect",
  how: "call" as const,
  at: "2026-11-28T03:00:00.000Z",
  by: "Sam",
};

describe("the job's To ask", () => {
  it("is the supplied scope's four, the brief's three found among them and said as both", () => {
    const asks = asksOf(supplied, brief, []);
    expect(asks.map((a) => [a.q.slice(0, 24), a.source])).toEqual([
      ["The mechanical engineer'", "both"],
      ["A102 shows 20 L/s and 40", "both"],
      ["Which rooms count as liv", "both"],
      ["Is kitchen and laundry e", "supplied"],
    ]);
    expect(asks.every((a) => a.answer === null)).toBe(true);
  });

  it("keeps a brief's question that the supplied scope doesn't ask, after its own", () => {
    const asks = asksOf(
      supplied.slice(0, 1),
      [
        ...brief.slice(1, 2),
        {
          q: "Where do the outdoor units go? The drawings show none.",
          who: "",
        },
      ],
      [],
    );
    expect(asks.map((a) => a.source)).toEqual(["both", "brief"]);
    expect(asks[1].q).toMatch(/^Where do the outdoor units go/);
  });

  it("tells two questions apart that only share a word or two", () => {
    expect(likeness(supplied[1].q, supplied[3].q)).toBeLessThan(SAME_ASK);
    expect(likeness(supplied[2].q, brief[0].q)).toBeGreaterThanOrEqual(
      SAME_ASK,
    );
  });

  it("shows an answer against its ask, and keeps it there once the brief stops asking", () => {
    const kept: KeptAsk[] = [
      {
        key: askKey(brief[0].q),
        q: brief[0].q,
        who: "Architect",
        from: "",
        answer,
      },
    ];
    const now = asksOf(supplied, brief, kept);
    expect(now.find((a) => a.q === supplied[2].q)?.answer?.text).toMatch(
      /^Bedrooms 1 to 8/,
    );
    /* the brief, read again, asks it no more: the supplied scope's still does, and it's answered */
    const after = asksOf(
      supplied,
      brief.filter((_, i) => i !== 0),
      kept,
    );
    expect(after).toHaveLength(4);
    expect(after.filter((a) => a.answer)).toHaveLength(1);
    /* asked by neither any more, it stays answered at the foot */
    const gone = asksOf([], [], kept);
    expect(gone).toEqual([expect.objectContaining({ q: brief[0].q, answer })]);
  });

  it("says where an ask rests and who asks it", () => {
    expect(askWhere({ from: "A102", source: "both" })).toBe(
      "A102, in the supplied scope and the brief",
    );
    expect(askWhere({ from: "", source: "supplied" })).toBe(
      "In the supplied scope",
    );
    expect(askWhere({ from: "", source: "brief" })).toBe("In the brief");
  });
});

describe("an answer", () => {
  it("needs its words, who said it and how", () => {
    expect(answerOf({ ...answer, text: "  " })).toBeNull();
    expect(answerOf({ ...answer, how: "fax" })).toBeNull();
    expect(answerOf(answer)).toEqual(answer);
  });

  it("is kept once an ask, a second answer giving way, and Undo takes it back", () => {
    const ask = {
      key: askKey(supplied[2].q),
      q: supplied[2].q,
      who: "Architect",
      from: "",
    };
    const one = withAnswer([], ask, answer);
    const two = withAnswer(one, ask, { ...answer, text: "Ducted, all rooms." });
    expect(two).toHaveLength(1);
    expect(two[0].answer?.text).toBe("Ducted, all rooms.");
    expect(withoutAnswer(two, ask.key)).toEqual([]);
    expect(keptOf(JSON.parse(JSON.stringify(two)))).toEqual(two);
    expect(keptOf([{ q: "", answer }, { q: "x" }])).toEqual([]);
  });

  it("moves the stamp the brief reads, so the brief takes it", () => {
    const ask = { key: "k", q: "q", who: "", from: "" };
    expect(asksStamp([])).toBe("");
    expect(asksStamp(withAnswer([], ask, answer))).not.toBe(
      asksStamp(
        withAnswer([], ask, { ...answer, at: "2026-11-29T00:00:00.000Z" }),
      ),
    );
  });

  it("reads as who said it, how and when, and so the brief's writer is told", () => {
    expect(answerLine(answer, "Australia/Sydney")).toBe(
      "Architect, by phone, Sat 28 Nov",
    );
    const kept = withAnswer(
      [],
      { key: "k", q: "Ducted or split?", who: "Architect", from: "" },
      answer,
    );
    expect(answersWords(kept, "Australia/Sydney")).toBe(
      `- Ducted or split? Answer: ${answer.text} (Architect, by phone, Sat 28 Nov)`,
    );
  });

  it("offers the three who say, and the ask's own when it's another", () => {
    expect(sayersFor("Builder")).toEqual(["Architect", "Builder", "Customer"]);
    expect(sayersFor("Engineer")).toEqual([
      "Architect",
      "Builder",
      "Customer",
      "Engineer",
    ]);
    expect(sayerFor("Client")).toBe("Customer");
    expect(sayerFor("")).toBe("Architect");
  });
});

describe("on the quote (slice 2)", () => {
  it("hands Tiff each open ask by its id, and none answered", () => {
    const asks = asksOf(supplied.slice(1, 2), [], [{ key: "x", q: "Done?", who: "", from: "", answer }]);
    expect(openWords(asks)).toBe(`- [${askId(asks[0].key)}] ${supplied[1].q} (Architect)`);
  });

  it("keeps an answer picked on the quote, said as on the quote", () => {
    const a = answerOf({ ...answer, how: "quote", said: "Isaac Smith" });
    expect(a && answerLine(a, "Australia/Sydney")).toBe("Isaac Smith, on the quote, Sat 28 Nov");
  });
});

describe("asking them by email (slice 3)", () => {
  const asked = { at: "2026-11-28T22:00:00.000Z", to: "Jo Bloggs", by: "Sam" };
  const refs = supplied.slice(0, 2).map((q) => ({ key: askKey(q.q), q: q.q, who: q.who, from: "" }));

  it("keeps an ask asked, answered or both, and Undo of an answer leaves it asked", () => {
    const one = withAsked([], refs, asked);
    expect(one.map((k) => [k.key, k.asked?.to, k.answer])).toEqual([
      [refs[0].key, "Jo Bloggs", undefined],
      [refs[1].key, "Jo Bloggs", undefined],
    ]);
    const both = withAnswer(one, refs[0], answer);
    expect(both.find((k) => k.key === refs[0].key)).toMatchObject({ asked, answer });
    expect(withoutAnswer(both, refs[0].key).find((k) => k.key === refs[0].key)).toEqual({ ...refs[0], asked });
    expect(keptOf(JSON.parse(JSON.stringify(both)))).toEqual(both);
    /* asking moves nothing the brief reads: only an answer does */
    expect(asksStamp(one)).toBe("");
  });

  it("says when and to whom, and offers each person's open asks once", () => {
    const asks = asksOf(supplied, brief, withAsked([], refs.slice(0, 1), asked));
    expect(asks[0].asked).toEqual(asked);
    expect(askedLine(asked, "Australia/Sydney")).toBe("Asked Sun 29 Nov, by email, to Jo Bloggs");
    expect(toAskBy(asks).map((g) => [g.who, g.asks.length])).toEqual([
      ["Architect", 2],
      ["Builder", 1],
    ]);
  });

  it("drafts one email of them, numbered with their sheets", () => {
    const d = askDraft({ asks: [{ q: "Which room gets which rate?", from: "A102" }, { q: "Ducted or split?", from: "" }], number: "3570", site: "1 Test Street", sender: "Sam", business: "Test Air" });
    expect(d.subject).toBe("Job 3570: two questions, 1 Test Street");
    expect(d.message).toBe("Hi,\n\nPricing job 3570 at 1 Test Street, we have two questions:\n\n1. Which room gets which rate? (A102)\n\n2. Ducted or split?\n\nThanks,\nSam\nTest Air");
  });

  it("finds the people on the job's filed emails, newest first, never the business's own", () => {
    const rows = [
      { at: "2026-11-10T00:00:00Z", forwarder: "sam@testair.com.au", body: "---------- Forwarded message ---------\nFrom: Jo Bloggs <jo@archi.test>\nTo: sam@testair.com.au\nCc: \"Lee, Pat\" <pat@build.test>, kim@testair.com.au", contact: { first: "Jo", last: "Bloggs", email: "jo@archi.test" } },
      { at: "2026-11-20T00:00:00Z", forwarder: "sam@testair.com.au", body: "> From: site@build.test", contact: null },
    ];
    expect(peopleOfEmails(rows, ["sam@testair.com.au"], "Australia/Sydney")).toEqual([
      { name: null, email: "site@build.test", role: "On the email of Fri 20 Nov" },
      { name: "Jo Bloggs", email: "jo@archi.test", role: "On the email of Tue 10 Nov" },
      { name: "Lee, Pat", email: "pat@build.test", role: "On the email of Tue 10 Nov" },
    ]);
    /* a forward from webmail leaves webmail people in */
    expect(peopleOfEmails([{ at: "2026-11-10T00:00:00Z", forwarder: "sam@gmail.com", body: "From: arch@gmail.com", contact: null }], ["sam@gmail.com"]).map((p) => p.email)).toEqual(["arch@gmail.com"]);
  });
});

describe("take the answer (slice 4)", () => {
  const asks = asksOf(supplied, [], []);
  const emails = [{ id: "e1", at: "2026-12-01T23:00:00.000Z", from: "Jo Bloggs", subject: "Re: Job 3570", body: "PWD 1 gets 20 L/s, PWD 2 gets 40 L/s." }];

  it("hands her the open asks and the new emails by id", () => {
    const p = repliesPrompt(asks.slice(1, 2), emails);
    expect(p).toBe(`The job's open questions:\n- [${askId(asks[1].key)}] ${supplied[1].q} (for the architect)\n\n## Email [e1], 2026-12-01, from Jo Bloggs\nSubject: Re: Job 3570\nPWD 1 gets 20 L/s, PWD 2 gets 40 L/s.`);
  });

  it("keeps only an open ask and an email she was handed, once each", () => {
    const answered = asksOf(supplied, [], [{ key: asks[0].key, q: asks[0].q, who: "", from: "", answer }]);
    const found = repliesOf(
      {
        found: [
          { ask: askId(asks[1].key), email: "e1", answer: "PWD 1 gets 20 L/s, PWD 2 gets 40 L/s." },
          { ask: askId(asks[1].key), email: "e1", answer: "again" },
          { ask: askId(asks[0].key), email: "e1", answer: "answered already" },
          { ask: "ask-nope", email: "e1", answer: "x" },
          { ask: askId(asks[2].key), email: "e9", answer: "not handed" },
        ],
      },
      answered,
      emails,
    );
    expect(found).toEqual([{ ask: answered[1], reply: { text: "PWD 1 gets 20 L/s, PWD 2 gets 40 L/s.", email: "e1", at: emails[0].at, from: "Jo Bloggs" } }]);
  });

  it("puts what it says on the ask, gone once it's answered", () => {
    const reply = { text: "PWD 1 gets 20 L/s.", email: "e1", at: emails[0].at, from: "Jo Bloggs" };
    const kept = withReplies([], [{ ask: asks[1], reply }]);
    expect(asksOf(supplied, [], kept)[1].reply).toEqual(reply);
    expect(replyLine(reply, "Australia/Sydney")).toBe("Jo Bloggs's email of Wed 2 Dec answers this");
    expect(replyLine({ ...reply, from: "" }, "Australia/Sydney")).toBe("An email of Wed 2 Dec answers this");
    const taken = withAnswer(kept, asks[1], { ...answer, how: "email" });
    expect(taken[0]).not.toHaveProperty("reply");
    /* an answered ask isn't given a reply */
    expect(withReplies(taken, [{ ask: asks[1], reply }])[0]).not.toHaveProperty("reply");
    expect(keptOf(JSON.parse(JSON.stringify(kept)))).toEqual(kept);
  });
});
