import { splitFuel } from "../receipt";

/* Bug 187: a servo receipt with the shop on it logs the fuel alone, and
   says what else was on it. */
describe("splitFuel", () => {
  it("takes the fuel alone off a receipt with the shop on it (BP Mosman, 14 Dec)", () => {
    expect(splitFuel({ fuel: 88.6, total: 105.15, gst: 9.56, other: 16.55, otherItems: 4 })).toEqual({
      cost: 88.6,
      gst: 8.05,
      notFuel: { total: 16.55, items: 4 },
    });
  });

  it("is the receipt as it was when there's only fuel on it", () => {
    expect(splitFuel({ fuel: 121.5, total: 121.5, gst: 11.05, other: 0, otherItems: 0 })).toEqual({ cost: 121.5, gst: 11.05, notFuel: null });
    expect(splitFuel({ fuel: 121.5, total: null, gst: 11.05, other: null, otherItems: null })).toEqual({ cost: 121.5, gst: 11.05, notFuel: null });
  });

  it("keeps the total when the split doesn't add up, rather than a wrong split", () => {
    expect(splitFuel({ fuel: 80, total: 105.15, gst: 9.56, other: 16.55, otherItems: 4 })).toEqual({ cost: 105.15, gst: 9.56, notFuel: null });
  });

  it("never puts more GST on the fuel than the receipt prints", () => {
    expect(splitFuel({ fuel: 88.6, total: 105.15, gst: 7, other: 16.55, otherItems: 4 }).gst).toBe(7);
    expect(splitFuel({ fuel: 88.6, total: 105.15, gst: null, other: 16.55, otherItems: 4 }).gst).toBeNull();
  });

  it("drops a GST that can't be one on the whole", () => {
    expect(splitFuel({ fuel: 50, total: 50, gst: 30, other: 0, otherItems: 0 }).gst).toBeNull();
  });
});
