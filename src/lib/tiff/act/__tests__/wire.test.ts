/** @jest-environment node */
import { cardFrom, type Card } from "../cards";
import { isActUser } from "../switch";
import { undoFrom, undoToken } from "../undo-token";
import { clashLines } from "../tools";

const who = { orgId: "org-1", userId: "auth0|abc" };
const SECRET = "test-secret";

describe("the switch", () => {
  it("is on only for the ids listed, and fails closed", () => {
    expect(isActUser("auth0|abc", "auth0|abc, google-oauth2|x")).toBe(true);
    expect(isActUser("google-oauth2|x", "auth0|abc, google-oauth2|x")).toBe(true);
    expect(isActUser("auth0|ABC", "auth0|abc")).toBe(false);
    expect(isActUser("auth0|abc", "")).toBe(false);
    expect(isActUser("auth0|abc", undefined)).toBe(false);
    expect(isActUser(null, "auth0|abc")).toBe(false);
  });
});

describe("Undo's signed token", () => {
  it("comes back as it went, for the same person", () => {
    const t = undoToken({ do: "tasks", ids: ["t1"] }, who, SECRET, 1000);
    expect(undoFrom(t, who, SECRET, 2000)).toEqual({ do: "tasks", ids: ["t1"] });
  });
  it("is refused for someone else, another business, a day late, or changed", () => {
    const t = undoToken({ do: "tasks", ids: ["t1"] }, who, SECRET, 1000);
    expect(undoFrom(t, { ...who, userId: "auth0|other" }, SECRET, 2000)).toBeNull();
    expect(undoFrom(t, { ...who, orgId: "org-2" }, SECRET, 2000)).toBeNull();
    expect(undoFrom(t, who, SECRET, 1000 + 25 * 60 * 60 * 1000)).toBeNull();
    expect(undoFrom(t, who, "other-secret", 2000)).toBeNull();
    const [body, mac] = t.split(".");
    const forged = Buffer.from(JSON.stringify({ u: { do: "tasks", ids: ["t2"] }, o: who.orgId, p: who.userId, t: 1000 })).toString("base64url");
    expect(undoFrom(`${forged}.${mac}`, who, SECRET, 2000)).toBeNull();
    expect(undoFrom(`${body}`, who, SECRET, 2000)).toBeNull();
    expect(undoFrom(12, who, SECRET, 2000)).toBeNull();
    expect(undoFrom(t, who, "", 2000)).toBeNull();
  });
});

describe("a card back from the phone", () => {
  const card: Card = {
    id: "c1",
    kind: "book",
    job: { uuid: "0f1e2d3c-aaaa-bbbb-cccc-000000000001", number: "1001", client: "Rivers Building", address: "40 Lorem St, Sampleton" },
    people: [{ id: "11111111-2222-3333-4444-555555555555", name: "Sam Rivers" }],
    day: "2026-12-03",
    start: "08:00",
    minutes: 30,
    notes: ["That time has gone today."],
  };

  it("reads back as drafted, its notes left behind", () => {
    expect(cardFrom(JSON.parse(JSON.stringify(card)))).toEqual({ ...card, notes: [] });
  });

  it("refuses what isn't a card", () => {
    expect(cardFrom(null)).toBeNull();
    expect(cardFrom({ kind: "delete_everything" })).toBeNull();
    expect(cardFrom({ ...card, day: "tomorrow" })).toBeNull();
    expect(cardFrom({ ...card, start: "25:00" })).toBeNull();
  });

  it("drops a job or a person it can't read, and caps the words", () => {
    const c = cardFrom({ ...card, job: { uuid: "x; drop table" }, people: [{ id: "not an id", name: "Nobody" }], text: "a".repeat(9000) })!;
    expect(c.job).toBeUndefined();
    expect(c.people).toBeUndefined();
    expect(c.text).toHaveLength(4000);
  });

  it("keeps what was used, and drops an item with no amount", () => {
    const c = cardFrom({ kind: "used", job: card.job, items: [{ what: "pair coil 1/4 3/8", qty: 3, unit: "m" }, { what: "tape", qty: 0, unit: "" }] })!;
    expect(c.items).toEqual([{ what: "pair coil 1/4 3/8", qty: 3, unit: "m" }]);
  });
});

describe("what a booking runs into", () => {
  const day = [
    { job: "1004", start: "10:00", end: "11:00" },
    { job: "1006", start: "13:00", end: "14:00" },
  ];
  it("says the booking that ends as it starts", () => {
    expect(clashLines("Isaac Smith", true, "11:00", 30, day)).toEqual(["You're on #1004 till 11:00."]);
  });
  it("says an overlap, for someone else by first name", () => {
    expect(clashLines("Leo Ipsum", false, "10:30", 60, day)).toEqual(["Leo's on #1004 10:00 to 11:00 already."]);
  });
  it("says one that starts as it ends, and nothing when it's clear", () => {
    expect(clashLines("Leo Ipsum", false, "12:00", 60, day)).toEqual(["Leo's on #1006 from 13:00."]);
    expect(clashLines("Leo Ipsum", false, "15:00", 60, day)).toEqual([]);
  });
});
