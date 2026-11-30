const query = { select: jest.fn(), eq: jest.fn(), in: jest.fn() };
let answer: { data: { org_id: string }[] | null; error: unknown } = { data: [], error: null };
query.select.mockReturnValue(query);
query.eq.mockReturnValue(query);
query.in.mockImplementation(() => Promise.resolve(answer));
jest.mock("@/lib/supabase-server", () => ({ supabaseAdmin: { from: () => query } }));

import { leftIn, stillIn } from "../left-team";

describe("someone who has left", () => {
  it("is found by their Inactive card in each business asked about", async () => {
    answer = { data: [{ org_id: "a" }], error: null };
    expect(await leftIn("u", ["a", "b"])).toEqual(new Set(["a"]));
    expect(query.eq).toHaveBeenCalledWith("status", "Inactive");
  });

  it("shuts nobody out when the card can't be read", async () => {
    answer = { data: null, error: { message: "down" } };
    expect(await leftIn("u", ["a"])).toEqual(new Set());
  });

  it("keeps every seat but a non-owner's in a business they've left", () => {
    const seats = [{ org_id: "a", role: "staff" }, { org_id: "b", role: "staff" }, { org_id: "c", role: "owner" }];
    expect(stillIn(seats, new Set(["a", "c"])).map((s) => s.org_id)).toEqual(["b", "c"]);
  });
});
