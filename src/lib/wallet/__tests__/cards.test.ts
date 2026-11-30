import { cardWord, holderLine, monthBox, monthWords, parseCardInput, parseCardMonth } from "@/lib/wallet/cards";

/* The company cards' rules (lib/wallet/cards): the last four and never more,
   refused with a sentence rather than cut down; the month on a card; and the
   words the Wallet shows. Drawn on Diamond Air's own: the fuel card with Sam
   for Van 2, the company Visa, the Reece trade account. */

describe("parseCardInput", () => {
  const good = { kind: "fuel", label: "Fuel card", last4: "4821", usedFor: "Van 2, Hiace", expires: "08/28", holder: "card-sam" };

  it("takes a card as typed", () => {
    expect(parseCardInput(good)).toEqual({
      ok: true,
      value: { kind: "fuel", label: "Fuel card", last4: "4821", usedFor: "Van 2, Hiace", expiresOn: "2028-08-01", holder: "card-sam" },
    });
  });

  it("refuses a whole card number, and keeps none of it", () => {
    const r = parseCardInput({ ...good, last4: "4111 1111 1111 4821" });
    expect(r).toEqual({ ok: false, error: "Only the last four digits. The whole number isn't kept, so it wasn't saved.", field: "last4" });
  });

  it("refuses a card number put in the name or in what it's for", () => {
    expect(parseCardInput({ ...good, label: "Visa 4111 1111 1111 1093" })).toMatchObject({ ok: false, field: "label" });
    expect(parseCardInput({ ...good, usedFor: "4111111111111093" })).toMatchObject({ ok: false, field: "usedFor" });
  });

  it("wants all four, and only digits", () => {
    expect(parseCardInput({ ...good, last4: "482" })).toMatchObject({ ok: false, field: "last4" });
    expect(parseCardInput({ ...good, last4: "48a1" })).toMatchObject({ ok: false, field: "last4" });
    expect(parseCardInput({ ...good, last4: "•• 0077" })).toMatchObject({ ok: true, value: { last4: "0077" } });
  });

  it("needs a name; a missing kind is a card; no holder is the whole team", () => {
    expect(parseCardInput({ ...good, label: "  " })).toMatchObject({ ok: false, field: "label" });
    expect(parseCardInput({ label: "Reece trade account", last4: "0077" })).toEqual({
      ok: true,
      value: { kind: "card", label: "Reece trade account", last4: "0077", usedFor: null, expiresOn: null, holder: null },
    });
  });

  it("refuses a month it can't read", () => {
    expect(parseCardInput({ ...good, expires: "13/28" })).toMatchObject({ ok: false, field: "expiresOn" });
    expect(parseCardInput({ ...good, expires: "soon" })).toMatchObject({ ok: false, field: "expiresOn" });
  });
});

describe("the month on a card", () => {
  it("reads the ways it's typed", () => {
    expect(parseCardMonth("8/2028")).toBe("2028-08-01");
    expect(parseCardMonth("08 / 28")).toBe("2028-08-01");
    expect(parseCardMonth("2028-08")).toBe("2028-08-01");
    expect(parseCardMonth("")).toBeNull();
  });
  it("says it back", () => {
    expect(monthWords("2028-08-01")).toBe("August 2028");
    expect(monthBox("2028-08-01")).toBe("08/28");
    expect(monthBox(null)).toBe("");
  });
});

describe("cardWord", () => {
  const today = "2026-11-30";
  it("says lost before anything else", () => {
    expect(cardWord({ status: "lost", expiresOn: "2028-08-01" }, today)).toEqual({ text: "Lost", tone: "wrong" });
  });
  it("runs a card to the end of its month", () => {
    expect(cardWord({ status: "active", expiresOn: "2026-11-01" }, today)).toEqual({ text: "Expires this month", tone: "look" });
    expect(cardWord({ status: "active", expiresOn: "2026-10-01" }, today)).toEqual({ text: "Expired", tone: "wrong" });
    expect(cardWord({ status: "active", expiresOn: "2026-12-01" }, today)).toBeNull();
    expect(cardWord({ status: "active", expiresOn: null }, today)).toBeNull();
  });
});

describe("holderLine", () => {
  it("names who has it, by first name", () => {
    expect(holderLine("Sam Lee", false, "Van 2")).toBe("With Sam, for Van 2");
    expect(holderLine("Isaac Smith", true, null)).toBe("With you");
    expect(holderLine(null, false, null)).toBe("The whole team");
  });
});
