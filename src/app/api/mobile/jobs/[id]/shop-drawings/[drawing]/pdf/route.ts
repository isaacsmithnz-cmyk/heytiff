import { requireMobile } from "@/lib/mobile/auth";
import { resolveJobCard, readMirrorJobDetail } from "@/lib/workboard/all-jobs-query";
import { todayInZone } from "@/lib/workboard/dates";
import { getSm8Timezone } from "@/lib/workboard/query";
import { renderPdfAt } from "@/lib/studio/pdf-render";
import { signShopDrawingTicket } from "@/lib/shop-drawing/pdf-ticket";
import { readDrawing } from "@/lib/shop-drawing/store";

/* THE SHOP DRAWING AS A PDF, for the phone's share sheet: one A4 landscape page a
   piece, printed by a headless Chrome from /print/shop-drawing, plain white with
   the business's logo (Isaac, 29 November 2026: no colour frame). Sizes only, no
   prices, so it is behind the job's own `workboard` grant. */

export const runtime = "nodejs";
export const maxDuration = 60;

const no = (status: number, error: string) => new Response(error, { status, headers: { "cache-control": "no-store" } });

export async function GET(request: Request, { params }: { params: Promise<{ id: string; drawing: string }> }) {
  const ctx = await requireMobile(request, "workboard");
  if (ctx instanceof Response) return ctx;
  const p = await params;
  const { parentRemoteId } = await resolveJobCard(ctx.orgId, p.id.trim().slice(0, 80));
  const drawing = await readDrawing(ctx.orgId, parentRemoteId, p.drawing.trim().slice(0, 80));
  if (!drawing) return no(404, "That drawing isn't here.");
  if (drawing.pieces.length === 0) return no(400, "Add a piece first.");
  const timezone = await getSm8Timezone(ctx.orgId);
  const detail = await readMirrorJobDetail(ctx.orgId, parentRemoteId, todayInZone(timezone), { includeMoney: false, timezone });
  let pdf: Uint8Array;
  try {
    pdf = await renderPdfAt(
      "/print/shop-drawing",
      signShopDrawingTicket({ orgId: ctx.orgId, jobUuid: parentRemoteId, drawingId: drawing.id }),
      new URL(request.url).origin
    );
  } catch (err) {
    console.error(`[shop-drawing-pdf] render: ${String(err)}`);
    return no(500, "Couldn't print the drawing. Try again.");
  }
  const name = `Shop drawing ${detail?.jobNumber ?? ""}`.replace(/\s+/g, " ").trim() + ".pdf";
  return new Response(Buffer.from(pdf), {
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `attachment; filename="${name.replace(/"/g, "")}"; filename*=UTF-8''${encodeURIComponent(name)}`,
      "cache-control": "no-store",
    },
  });
}
