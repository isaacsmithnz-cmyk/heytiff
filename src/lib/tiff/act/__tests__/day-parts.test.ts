/**
 * @jest-environment node
 */
jest.mock("@/lib/supabase-server", () => ({ supabaseAdmin: {} }));

import { partOfDay, untilPartEnds } from "../day-parts";
import { ACT_TOOLS, runActTool, type TurnState } from "../tools";
import type { Viewer } from "@/lib/tiff/registry";

const at = (day: string, now = "09:30") => ({ day, today: "2026-12-08", now });

describe("the parts of a day", () => {
  it("morning is 7, tonight is 7 pm, an afternoon is 1 till 5", () => {
    expect(partOfDay("morning", at("2026-12-09"))).toEqual({ start: "07:00", minutes: 300 });
    expect(partOfDay("afternoon", at("2026-12-09"))).toEqual({ start: "13:00", minutes: 240 });
    expect(partOfDay("tonight", at("2026-12-09"))).toEqual({ start: "19:00" });
  });
  it("today, once begun, starts at the next quarter hour and keeps its end", () => {
    expect(partOfDay("afternoon", at("2026-12-08", "14:10"))).toEqual({ start: "14:15", minutes: 165 });
    expect(partOfDay("afternoon", at("2026-12-08", "12:40"))).toEqual({ start: "13:00", minutes: 240 });
    expect(partOfDay("tonight", at("2026-12-08", "20:00"))).toEqual({ start: "20:15" });
  });
  it("a time said with a part runs till the part ends", () => {
    expect(untilPartEnds("afternoon", "14:00")).toBe(180);
    expect(untilPartEnds("tonight", "19:00")).toBeUndefined();
  });
});

describe("the tools keep them", () => {
  const tool = (name: string) => ACT_TOOLS.find((t) => t.name === name)!;
  const state = (): TurnState => ({
    viewer: { today: "2026-12-08", staffId: "me" } as Viewer,
    nowTime: "09:30",
    book: async () => ({ companies: [], jobs: [] }),
    team: async () => [{ id: "me", name: "Sam Rivers", preferred: null, aliases: [], active: true }],
    customers: async () => [],
    screenJob: null,
    cards: [],
    cardBase: 0,
    pick: null,
    seen: new Map(),
  });

  it("a reminder for tonight rings at 7 pm", async () => {
    const st = state();
    const r = await runActTool(st, tool("propose_reminder"), { day: "2026-12-08", part: "tonight", text: "Send the quote" });
    expect(r.ok).toBe(true);
    expect(st.cards[0]).toMatchObject({ kind: "reminder", day: "2026-12-08", start: "19:00" });
  });
  it("a time said beats the part", async () => {
    const st = state();
    await runActTool(st, tool("propose_reminder"), { day: "2026-12-09", start: "08:30", part: "morning", text: "Ring the builder" });
    expect(st.cards[0]).toMatchObject({ start: "08:30" });
  });
  it("Friday afternoon blocked out is 1 till 5; from 2 is 2 till 5", async () => {
    const st = state();
    await runActTool(st, tool("propose_block_out"), { day: "2026-12-11", part: "afternoon", what: "Admin" });
    await runActTool(st, tool("propose_block_out"), { day: "2026-12-11", part: "afternoon", start: "14:00", what: "Admin" });
    expect(st.cards.map((c) => [c.start, c.minutes])).toEqual([["13:00", 240], ["14:00", 180]]);
  });
  it("blocking out with no time or no length asks", async () => {
    const st = state();
    const r1 = await runActTool(st, tool("propose_block_out"), { day: "2026-12-11", what: "Dentist" });
    const r2 = await runActTool(st, tool("propose_block_out"), { day: "2026-12-11", part: "tonight", what: "Dentist" });
    expect([r1.ok, r2.ok]).toEqual([false, false]);
    expect(String(r2.value)).toMatch(/How long/);
    expect(st.cards).toHaveLength(0);
  });
});
