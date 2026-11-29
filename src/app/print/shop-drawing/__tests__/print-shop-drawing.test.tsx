/**
 * @jest-environment node
 */

/* The paper the headless browser prints: a page a piece, every size on it,
   to-check things in orange, the logo or the business's name, no colour frame.
   The reads are stubbed; the drawing is the pack's 24 November sketch. When
   SHOP_DRAWING_PRINT_OUT is set, the page is also written there as HTML so it
   can be printed and looked at (scratch use only). */

import { writeFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { SAMPLE } from "@/lib/shop-drawing/sample";
import { addSpig, newPiece } from "@/lib/shop-drawing/rules";
import type { BoxPiece, Piece } from "@/lib/shop-drawing/types";

process.env.AUTH0_SECRET = "test-secret-for-tickets-only";

const pieces = (): Piece[] => {
  const ps: Piece[] = JSON.parse(JSON.stringify(SAMPLE));
  const ret = newPiece("Return box", 3) as BoxPiece;
  ret.unset = [];
  addSpig(ret, "back", 14);
  ps.push(ret);
  return ps;
};
let stored: Piece[] = pieces();
jest.mock("@/lib/shop-drawing/store", () => ({
  readDrawing: async (_o: string, _j: string, id: string) =>
    id === "d1" ? { id, jobUuid: "job-1", pieces: stored, note: "", sketchUrl: null, sharedAt: null, sharedState: null, version: 1, updatedAt: "x" } : null,
}));
jest.mock("@/lib/org/query", () => ({
  orgBrand: async () => ({ name: "Sample Air", logoUrl: null, logoTone: null, color: "#b65b5b", abn: null, phone: null, email: null, website: null }),
}));
jest.mock("@/lib/workboard/all-jobs-query", () => ({
  readMirrorJobDetail: async () => ({ jobNumber: "3611", clientName: "Cole Building Group", address: "Harbour Rd, Manly NSW, Australia" }),
}));
jest.mock("@/lib/workboard/query", () => ({ getSm8Timezone: async () => "Australia/Sydney" }));
jest.mock("@/app/print/certificate/print-ready", () => ({ PrintReady: () => null }));
jest.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
}));

import PrintShopDrawingPage from "../page";
import { signShopDrawingTicket } from "@/lib/shop-drawing/pdf-ticket";

const render = async (t?: string) => renderToStaticMarkup(await PrintShopDrawingPage({ searchParams: Promise.resolve({ t }) }));

test("no ticket, a forged one, or another drawing's is a 404", async () => {
  await expect(render()).rejects.toThrow("NOT_FOUND");
  await expect(render("abc.def")).rejects.toThrow("NOT_FOUND");
  await expect(render(signShopDrawingTicket({ orgId: "o", jobUuid: "job-1", drawingId: "other" }))).rejects.toThrow("NOT_FOUND");
});

test("a page a piece, every size drawn, to-check in orange, no colour frame", async () => {
  stored = pieces();
  const html = await render(signShopDrawingTicket({ orgId: "o", jobUuid: "job-1", drawingId: "d1" }));
  expect(html.match(/class="sdp-page"/g)).toHaveLength(3);
  expect(html).toContain("Job 3611, Cole Building Group, Harbour Rd, Manly NSW");
  expect(html).not.toContain("Australia");
  expect(html).toContain("Page 3 of 3");
  for (const size of ["1245", "745", "R340", "405", "1150", "530", "458 × 160"]) expect(html).toContain(`>${size}<`);
  expect(html).toContain("10 mm, to check");
  expect(html).not.toMatch(/NaN|undefined/);
  expect(html).not.toContain("#b65b5b");
  expect(html).toContain("Sample Air");
  if (process.env.SHOP_DRAWING_PRINT_OUT) {
    const css = readFileSync(join(__dirname, "../shop-drawing-print.css"), "utf8");
    writeFileSync(
      process.env.SHOP_DRAWING_PRINT_OUT,
      `<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap"><style>:root{--font-jakarta:"Plus Jakarta Sans"}body{margin:0}${css}</style></head><body>${html}</body></html>`
    );
  }
});

test("a drawing with no pieces isn't printed", async () => {
  stored = [];
  await expect(render(signShopDrawingTicket({ orgId: "o", jobUuid: "job-1", drawingId: "d1" }))).rejects.toThrow("NOT_FOUND");
});
