/**
 * @jest-environment node
 */
jest.mock("@/lib/supabase-server", () => ({ supabaseAdmin: {} }));

import { firstFree, fitFrom } from "../fit";
import { ACT_TOOLS, runActTool, type DayBooking, type TurnState } from "../tools";
import type { Viewer } from "@/lib/tiff/registry";
import type { JobBook } from "../find-job";

describe("first free time", () => {
  it("an empty day starts where fitting starts", () => {
    expect(firstFree([], 60, "07:00")).toBe("07:00");
    expect(fitFrom("2026-12-08", "2026-12-08", "07:18")).toBe("07:30");
    expect(fitFrom("2026-12-09", "2026-12-08", "15:00")).toBe("07:00");
  });
  it("goes after what's booked, with time to get there", () => {
    expect(firstFree([{ start: "07:30", end: "09:00" }], 60, "07:00")).toBe("09:30");
  });
  it("takes a gap that's big enough, and skips one that isn't", () => {
    const day = [{ start: "09:00", end: "10:00" }, { start: "12:00", end: "13:00" }];
    expect(firstFree(day, 60, "09:00")).toBe("10:30");
    expect(firstFree(day, 120, "09:00")).toBe("13:30");
    expect(firstFree([{ start: "08:00", end: "09:00" }], 60, "07:00")).toBe("09:30");
  });
  it("has no room after 5", () => {
    expect(firstFree([{ start: "07:00", end: "16:00" }], 60, "07:00")).toBeNull();
  });
});

describe("visits fitted in, in the order said", () => {
  /* FAKE DATA ONLY */
  const book: JobBook = {
    companies: [{ uuid: "co", name: "Rivers Bakery", parentUuid: null, address: "5A Lorem St, Sampleton NSW 2095" }],
    jobs: [
      { uuid: "11111111-0000-4000-8000-000000000001", number: "1001", address: "5A Lorem St, Sampleton NSW 2095", status: "Work Order", companyUuid: "co", date: "2026-12-01" },
      { uuid: "11111111-0000-4000-8000-000000000002", number: "1002", address: "9 Ipsum Ln, Sampleton NSW 2095", status: "Work Order", companyUuid: "co", date: "2026-12-01" },
    ],
  };
  const booked: DayBooking[] = [{ job: "900", start: "08:00", end: "09:00" }];
  const state = (): TurnState => ({
    viewer: { today: "2026-12-08", staffId: "me" } as Viewer,
    nowTime: "07:18",
    book: async () => book,
    team: async () => [{ id: "me", name: "Sam Rivers", preferred: null, aliases: [], active: true }],
    customers: async () => [],
    bookings: async () => booked,
    screenJob: null,
    cards: [],
    cardBase: 0,
    pick: null,
    seen: new Map(book.jobs.map((j) => [j.number!, { uuid: j.uuid, number: j.number!, client: "Rivers Bakery", address: j.address }])),
  });
  const booking = ACT_TOOLS.find((t) => t.name === "propose_booking")!;

  it("each goes in the next free time after the bookings and the one before", async () => {
    const st = state();
    await runActTool(st, booking, { job: "1001", day: "2026-12-08", fit: true });
    await runActTool(st, booking, { job: "1002", day: "2026-12-08", fit: true, minutes: 30 });
    expect(st.cards.map((c) => [c.job?.number, c.start, c.minutes ?? null])).toEqual([
      ["1001", "09:30", null],
      ["1002", "11:00", 30],
    ]);
    expect(st.cards[0]!.notes.join(" ")).toMatch(/next free time/);
  });
  it("a time said is kept, and no time without fit is asked", async () => {
    const st = state();
    await runActTool(st, booking, { job: "1001", day: "2026-12-08", start: "14:00", fit: true });
    const r = await runActTool(st, booking, { job: "1002", day: "2026-12-08" });
    expect(st.cards[0]!.start).toBe("14:00");
    expect(r.ok).toBe(false);
  });
});
