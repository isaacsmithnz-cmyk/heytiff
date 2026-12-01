import { leaveOn } from "@/lib/mobile/leave-span";

describe("someone's leave on the Schedule (bug 162)", () => {
  it("a whole day's leave, 00:00 to 23:59 as ServiceM8 keeps it, is all day", () => {
    expect(leaveOn({ name: "SICK Leave", start: "2026-12-01 00:00:00", end: "2026-12-01 23:59:00" }, "2026-12-01")).toEqual({ word: "SICK Leave", until: null, from: null, to: null });
  });
  it("to midnight is all day too, as it was", () => {
    expect(leaveOn({ name: "Annual Leave", start: "2026-12-01 00:00:00", end: "2026-12-02 00:00:00" }, "2026-12-01")).toMatchObject({ until: null, from: null, to: null });
  });
  it("leave running on to 23:59 of a later day says until that day", () => {
    expect(leaveOn({ name: "Annual Leave", start: "2026-12-01 00:00:00", end: "2026-12-04 23:59:00" }, "2026-12-01")).toMatchObject({ until: "2026-12-04", from: null, to: null });
  });
  it("part of the day keeps its hours", () => {
    expect(leaveOn({ name: "Personal", start: "2026-12-01 12:00:00", end: "2026-12-01 15:00:00" }, "2026-12-01")).toMatchObject({ from: "2026-12-01 12:00:00", to: "2026-12-01 15:00:00" });
  });
});
