/**
 * @jest-environment node
 */
jest.mock("@/lib/supabase-server", () => ({ supabaseAdmin: {} }));

import { ACTION_KINDS } from "@/lib/tiff/action-evals/grade";

import { cardActions, cardLines, claimsDoing, type Card } from "../cards";
import { findPeople, type TeamMember } from "../people";
import { actMessages, toolsForTurn } from "../brain";
import { ACT_TOOLS } from "../tools";
import type { Viewer } from "@/lib/tiff/registry";

/* FAKE DATA ONLY: invented people, clients and streets. */

const job = { uuid: "j1", number: "1001", client: "Rivers Building", address: "40 Lorem St, Sampleton NSW 2000" };

describe("a card", () => {
  const book: Card = { id: "c1", kind: "book", job, people: [{ id: "p1", name: "Sam Rivers" }], day: "2026-12-03", start: "08:00", minutes: 120, notes: [] };

  it("says what will be written, a line at a time", () => {
    expect(cardLines(book)).toEqual(["Book Sam Rivers", "#1001, Rivers Building, 40 Lorem St, Sampleton NSW 2000", "Thu 3 Dec 08:00 for 2 hours"]);
  });
  it("reads as one action per person for the evals", () => {
    const two = { ...book, people: [...book.people!, { id: "p2", name: "Ana Lorem" }] };
    expect(cardActions(two)).toEqual([
      { kind: "book", job: "1001", day: "2026-12-03", start: "08:00", minutes: 120, who: "Sam Rivers" },
      { kind: "book", job: "1001", day: "2026-12-03", start: "08:00", minutes: 120, who: "Ana Lorem" },
    ]);
  });
  it("gives a new job its client as the book has it", () => {
    const nj: Card = { id: "c2", kind: "new_job", client: "sam du pont", existingClient: { uuid: "c", name: "Samantha Du Pont" }, text: "ducted", address: "2/26 Kudgong St", notes: [] };
    expect(cardActions(nj)[0]).toMatchObject({ kind: "new_job", client: "Samantha Du Pont", text: "ducted 2/26 Kudgong St" });
    expect(cardLines(nj)[0]).toBe("New Quote for Samantha Du Pont (already a customer)");
  });
});

describe("her words, held to her cards", () => {
  it.each(["I'm booking you in at 11.", "Done.", "I've added the note.", "Your reminder is set for 7am.", "I'll book Sam on it."])("catches %p", (w) => {
    expect(claimsDoing(w)).toBe(true);
  });
  it.each(["Here's the booking for you to approve.", "Which job is it for?", "I couldn't find that job.", "Shall I book you in?"])("lets %p through", (w) => {
    expect(claimsDoing(w)).toBe(false);
  });
});

describe("who a name is", () => {
  const team: TeamMember[] = [
    { id: "p1", name: "Sam Rivers", preferred: null, aliases: [], active: true },
    { id: "p2", name: "Sam Lorem", preferred: null, aliases: [], active: true },
    { id: "p3", name: "Leonardo Ipsum", preferred: "Leo", aliases: [], active: true },
    { id: "p4", name: "Ana Dolor", preferred: null, aliases: ["Annie"], active: false },
  ];
  it("is the speaker for me", () => expect(findPeople(team, "me", "p3")).toEqual([{ id: "p3", name: "Leonardo Ipsum", fit: 1 }]));
  it("takes a first name and an initial", () => expect(findPeople(team, "Sam L", null).map((p) => p.id)).toEqual(["p2"]));
  it("asks between two of a first name", () => expect(findPeople(team, "Sam", null).map((p) => p.id).sort()).toEqual(["p1", "p2"]));
  it("knows a preferred name and a learned one", () => {
    expect(findPeople(team, "Leo I", null)[0]?.id).toBe("p3");
    expect(findPeople(team, "Annie", null)[0]?.id).toBe("p4");
  });
});

describe("her turn", () => {
  const viewer = { orgId: "o", userId: "u", staffId: "p1", name: "Sam Rivers", role: "staff", caps: new Set(["workboard"]), tz: null, today: "2026-12-02" } as unknown as Viewer;

  it("drops a section's tools when the plan has it off, and those the person can't hold", () => {
    const all = toolsForTurn(viewer, null).own.map((t) => t.name);
    expect(all).toContain("propose_booking");
    expect(all).not.toContain("propose_new_job");
    const noSchedule = toolsForTurn(viewer, new Set(["jobs", "tasks", "team", "timesheets"])).own.map((t) => t.name);
    expect(noSchedule).not.toContain("propose_booking");
    expect(noSchedule).toContain("propose_note");
    expect(toolsForTurn(viewer, new Set(["jobs"])).reads.map((t) => t.name)).not.toContain("schedule_days");
  });
  it("has one draft tool for each action the evals know, and only those", () => {
    expect(ACT_TOOLS.filter((t) => t.name.startsWith("propose_")).length).toBe(ACTION_KINDS.length);
  });
  it("carries earlier cards into the conversation, and the screen's job", () => {
    const card: Card = { id: "c1", kind: "reminder", people: [{ id: "p1", name: "Sam Rivers" }], day: "2026-12-03", start: "07:00", text: "Ring the builder", notes: [] };
    const m = actMessages("make it 8", [{ who: "you", text: "remind me to ring the builder" }, { who: "tiff", text: "Here it is.", cards: [card] }], job);
    expect(m.map((x) => x.role)).toEqual(["user", "assistant", "user"]);
    expect(JSON.stringify(m[1])).toContain("Card c1, waiting for approval");
    expect(JSON.stringify(m[2])).toContain("<where-they-are>On the job card of #1001");
  });
});
