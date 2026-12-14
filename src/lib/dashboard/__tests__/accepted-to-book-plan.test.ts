import { acceptedMilestoneAt, acceptedStamp, acceptedToBook, type AcceptedQuote } from "../accepted-to-book-plan";

/* Home's Accepted to book list comes from HeyTiff's own yes, and only
   ServiceM8 taking the job off (ended, deleted, a visit booked since) moves
   it. Pinned here: a booking from the yes on clears it and one before it
   doesn't, by the minute; an ended job is off; the yes is the mark, else
   the thread's milestone, else the draft's last save, else the job is left
   out; oldest first; price and hours carried as read. Sydney is UTC+11 in
   December. */

const ZONE = "Australia/Sydney";
const TODAY = "2026-12-10";

const quote = (over: Partial<AcceptedQuote> = {}): AcceptedQuote => ({
  jobUuid: "job-a",
  markAt: "2026-12-01T02:00:00.000Z", // 1 December, 1 pm in Sydney
  milestoneAt: null,
  savedAt: null,
  job: { status: "Quote", active: true },
  visits: [],
  valueCents: null,
  labourHours: null,
  ...over,
});

describe("what's still to book", () => {
  it("lists a yes with nothing booked, from its day in the account's zone", () => {
    expect(acceptedToBook([quote()], TODAY, ZONE)).toEqual([{ jobUuid: "job-a", acceptedOn: "2026-12-01", days: 9, valueCents: null, labourHours: null }]);
  });

  it("takes it off once a visit is booked from the yes on", () => {
    expect(acceptedToBook([quote({ visits: ["2026-12-16 07:30:00"] })], TODAY, ZONE)).toEqual([]);
    expect(acceptedToBook([quote({ visits: ["2026-12-01 13:00:00"] })], TODAY, ZONE)).toEqual([]);
  });

  it("keeps it where the only visit was before the yes, the same morning included", () => {
    const rows = acceptedToBook([quote({ visits: ["2026-11-20 09:00:00", "2026-12-01 09:30:00"] })], TODAY, ZONE);
    expect(rows.map((r) => r.jobUuid)).toEqual(["job-a"]);
  });

  it("ignores a start ServiceM8 left blank", () => {
    expect(acceptedToBook([quote({ visits: ["0000-00-00 00:00:00", ""] })], TODAY, ZONE)).toHaveLength(1);
  });

  it("takes it off when the job is Completed, Unsuccessful, deleted, or not in the mirror", () => {
    for (const job of [{ status: "Completed", active: true }, { status: "Unsuccessful", active: true }, { status: "Work Order", active: false }, null]) {
      expect(acceptedToBook([quote({ job })], TODAY, ZONE)).toEqual([]);
    }
  });

  it("keeps a Work Order: ServiceM8's status alone never decides", () => {
    expect(acceptedToBook([quote({ job: { status: "Work Order", active: true } })], TODAY, ZONE)).toHaveLength(1);
  });
});

describe("when the yes was said", () => {
  it("is the mark first, then the thread's milestone, then the draft's last save", () => {
    expect(acceptedStamp({ markAt: "2026-12-01T02:00:00Z", milestoneAt: "2026-11-01T02:00:00Z", savedAt: "2026-12-05T02:00:00Z" }, ZONE)).toBe("2026-12-01 13:00:00");
    expect(acceptedStamp({ markAt: null, milestoneAt: "2026-11-12T20:08:36.178+00:00", savedAt: "2026-11-30T02:40:46Z" }, ZONE)).toBe("2026-11-13 07:08:36");
    expect(acceptedStamp({ markAt: null, milestoneAt: null, savedAt: "2026-11-30 02:40:46.718+00" }, ZONE)).toBe("2026-11-30 13:40:46");
  });

  it("measures an older yes from the milestone, so a visit between it and a later save still counts", () => {
    const q = quote({ markAt: null, milestoneAt: "2026-11-12T20:08:36Z", savedAt: "2026-11-30T02:40:46Z", visits: ["2026-11-16 07:00:00"] });
    expect(acceptedToBook([q], TODAY, ZONE)).toEqual([]);
  });

  it("leaves a yes out when nothing says when it was", () => {
    expect(acceptedToBook([quote({ markAt: null, milestoneAt: null, savedAt: null })], TODAY, ZONE)).toEqual([]);
    expect(acceptedToBook([quote({ markAt: "not a time" })], TODAY, ZONE)).toEqual([]);
  });

  it("reads UTC where no zone is synced", () => {
    expect(acceptedStamp({ markAt: "2026-12-01T02:00:00.000Z", milestoneAt: null, savedAt: null }, null)).toBe("2026-12-01 02:00:00");
  });

  it("takes the latest milestone for the option accepted, never another's or a take-back", () => {
    const events = [
      { text: "Option 1 accepted", at: "2026-11-01T00:00:00Z" },
      { text: "Option 1 no longer accepted", at: "2026-11-02T00:00:00Z" },
      { text: "Option 2 accepted", at: "2026-11-03T00:00:00Z" },
      { text: "Option 1 accepted", at: "2026-11-04T00:00:00Z" },
      { text: "Variation 1 accepted", at: "2026-11-05T00:00:00Z" },
    ];
    expect(acceptedMilestoneAt(events, 0)).toBe("2026-11-04T00:00:00Z");
    expect(acceptedMilestoneAt(events, 1)).toBe("2026-11-03T00:00:00Z");
    expect(acceptedMilestoneAt(events, 2)).toBeNull();
  });
});

describe("the list as it's shown", () => {
  it("puts the oldest yes first, and counts days to today", () => {
    const rows = acceptedToBook(
      [
        quote({ jobUuid: "new", markAt: "2026-12-09T22:00:00Z" }),
        quote({ jobUuid: "old", markAt: "2026-10-21T01:22:00Z" }),
        quote({ jobUuid: "mid", markAt: "2026-11-17T01:37:00Z" }),
      ],
      TODAY,
      ZONE
    );
    expect(rows.map((r) => [r.jobUuid, r.acceptedOn, r.days])).toEqual([
      ["old", "2026-10-21", 50],
      ["mid", "2026-11-17", 23],
      ["new", "2026-12-10", 0],
    ]);
  });

  it("carries the accepted option's value and hours as read", () => {
    const [row] = acceptedToBook([quote({ valueCents: 1_234_500, labourHours: 16.5 })], TODAY, ZONE);
    expect(row).toMatchObject({ valueCents: 1_234_500, labourHours: 16.5 });
  });
});
