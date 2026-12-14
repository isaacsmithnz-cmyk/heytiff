/**
 * @jest-environment node
 */
jest.mock("@/lib/supabase-server", () => ({ supabaseAdmin: {} }));

import { ACT_TOOLS, runActTool, type TurnState } from "../tools";
import { cardActions, cardFrom, cardLines } from "../cards";
import type { JobBook } from "../find-job";
import type { Viewer } from "@/lib/tiff/registry";

/* FAKE DATA ONLY: a bakery with one shop */
const book: JobBook = {
  companies: [
    { uuid: "0000aaaa-0000-4000-8000-000000000001", name: "Rivers Bakery", parentUuid: null, address: "" },
    { uuid: "0000aaaa-0000-4000-8000-000000000002", name: "Rivers Bakery (Lorem St)", parentUuid: "0000aaaa-0000-4000-8000-000000000001", address: "5A Lorem St, Sampleton NSW 2095" },
  ],
  jobs: [{ uuid: "j1", number: "1001", address: "5A Lorem St, Sampleton NSW 2095", status: "Completed", companyUuid: "0000aaaa-0000-4000-8000-000000000002", date: "2026-05-01" }],
};
const ME = "0000bbbb-0000-4000-8000-000000000001";
const state = (): TurnState => ({
  viewer: { today: "2026-12-07", staffId: ME } as Viewer,
  nowTime: "09:34",
  book: async () => book,
  team: async () => [{ id: ME, name: "Sam Rivers", preferred: null, aliases: [], active: true }],
  customers: async () => [],
  screenJob: null,
  cards: [],
  cardBase: 0,
  pick: null,
  seen: new Map(),
});
const tool = (n: string) => ACT_TOOLS.find((t) => t.name === n)!;

describe("a new job, then its booking", () => {
  it("goes on the new job's card, one card for both", async () => {
    const st = state();
    await runActTool(st, tool("propose_new_job"), { client: "Rivers Bakery", address: "5A Lorem St", work: "Service call", stage: "Work Order" });
    const r = await runActTool(st, tool("propose_booking"), { on_new_job: "c1", people: ["me"], day: "2026-12-07", start: "09:45" });
    expect(r.ok).toBe(true);
    expect(st.cards).toHaveLength(1);
    expect(st.cards[0]!.then).toMatchObject({ kind: "book", day: "2026-12-07", start: "09:45", people: [{ id: ME }] });
    expect(cardLines(st.cards[0]!).at(-1)).toMatch(/^then book Sam Rivers, Mon 7 Dec 09:45 on it$/);
    expect(cardActions(st.cards[0]!).map((a) => a.kind)).toEqual(["new_job", "book"]);
  });
  it("refuses a card that isn't a new job from this turn", async () => {
    const st = state();
    const r = await runActTool(st, tool("propose_booking"), { on_new_job: "c7", people: ["me"], day: "2026-12-07", start: "09:45" });
    expect(r.ok).toBe(false);
    expect(st.cards).toHaveLength(0);
  });
  it("keeps its booking through the phone and back, and only a booking", () => {
    const c = {
      id: "c1",
      kind: "new_job",
      existingClient: { uuid: "0000aaaa-0000-4000-8000-000000000001", name: "Rivers Bakery" },
      address: "5A Lorem St",
      status: "Work Order",
      then: { id: "x", kind: "book", people: [{ id: ME, name: "Sam Rivers" }], day: "2026-12-07", start: "09:45", minutes: 60, job: { uuid: "0000cccc-0000-4000-8000-000000000001" } },
      notes: [],
    };
    const back = cardFrom(JSON.parse(JSON.stringify(c)))!;
    expect(back.then).toMatchObject({ id: "c1b", kind: "book", day: "2026-12-07", start: "09:45", minutes: 60 });
    expect(back.then?.job).toBeUndefined();
    expect(cardFrom({ ...c, then: { ...c.then, kind: "note" } })?.then).toBeUndefined();
    expect(cardFrom({ ...c, kind: "book", job: { uuid: "0000cccc-0000-4000-8000-000000000001" } })?.then).toBeUndefined();
  });
});
