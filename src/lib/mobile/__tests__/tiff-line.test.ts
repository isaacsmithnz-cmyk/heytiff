/**
 * @jest-environment node
 */

/* Tiff's line kept on the note's row and read back by the job (lib/mobile/tiff-line): nothing heard keeps nothing, and
   before the column is there (docs/migrations/tiff_line.sql) every note reads as having no line. */

const heard = jest.fn();
jest.mock("@/lib/mobile/heard", () => ({ hear: (...a: unknown[]) => heard(...a) }));

let answer: { data: unknown; error: { code?: string; message?: string } | null } = { data: [], error: null };
const updates: unknown[] = [];
jest.mock("@/lib/supabase-server", () => ({
  supabaseAdmin: {
    from: () => {
      const q: Record<string, unknown> = {
        select: () => q,
        eq: () => q,
        not: () => q,
        order: () => q,
        limit: () => q,
        update: (v: unknown) => (updates.push(v), q),
        then: (res: (v: unknown) => unknown) => res(answer),
      };
      return q;
    },
  },
}));

import { keepTiffLine, tiffLinesOn } from "@/lib/mobile/tiff-line";

beforeEach(() => {
  updates.length = 0;
  answer = { data: [], error: null };
});

test("the note is read alone, and her line kept on it", async () => {
  heard.mockResolvedValue({ ending: { answer: "coming_back", at: [], words: "Back Thursday to run the new duct" }, used: [], toOrder: [] });
  await keepTiffLine("org-1", "n1", "Back Thursday to run the new duct.", "2026-12-19 10:42:00");
  expect(heard).toHaveBeenCalledWith([{ at: "2026-12-19 10:42:00", text: "Back Thursday to run the new duct.", from: "heytiff" }]);
  expect(updates).toEqual([{ tiff_line: "Coming back Thursday to run the new duct" }]);
});

test("a note she heard nothing in keeps nothing", async () => {
  heard.mockResolvedValue({ ending: null, used: [], toOrder: [] });
  await keepTiffLine("org-1", "n1", "Gate code 4821", "2026-12-19 07:52:00");
  expect(updates).toEqual([]);
});

test("a read that throws, or a column not there yet, says nothing and throws nothing", async () => {
  const warn = jest.spyOn(console, "warn").mockImplementation(() => undefined);
  heard.mockRejectedValue(new Error("down"));
  await expect(keepTiffLine("org-1", "n1", "Back Thursday", "x")).resolves.toBeUndefined();
  heard.mockResolvedValue({ ending: null, used: [], toOrder: [{ what: "Contactor", items: ["Contactor"], words: "contactor", at: "x" }] });
  answer = { data: null, error: { code: "PGRST204", message: "no tiff_line" } };
  await expect(keepTiffLine("org-1", "n1", "Order a contactor", "x")).resolves.toBeUndefined();
  /* the column not there yet is expected, not a fault */
  expect(warn).toHaveBeenCalledTimes(1);
  warn.mockRestore();
});

test("the job's lines by note; none before the column is there", async () => {
  answer = { data: [{ id: "n1", tiff_line: "9 things to order, all kept" }, { id: "n2", tiff_line: "  " }], error: null };
  expect([...(await tiffLinesOn("org-1", "job-1"))]).toEqual([["n1", "9 things to order, all kept"]]);
  answer = { data: null, error: { code: "42703", message: 'column "tiff_line" does not exist' } };
  expect((await tiffLinesOn("org-1", "job-1")).size).toBe(0);
});
