import { ok, requireMobile } from "@/lib/mobile/auth";
import { resolveJobCard } from "@/lib/workboard/all-jobs-query";
import { fillFromSketch } from "@/lib/shop-drawing/store";
import { fetchSketch, readSketch } from "@/lib/shop-drawing/read-server";

/* READ THE SKETCH (Isaac, 30 November 2026: "Build sketch to drawings"): Tiff reads the photo a drawing was started
   from and the drawing is filled with its pieces, once, while it has none. One model call a press. 422 with her
   words when she can't read it; 409 with the drawing when it has pieces already. */

export const maxDuration = 180;

export async function POST(request: Request, { params }: { params: Promise<{ id: string; drawing: string }> }) {
  const ctx = await requireMobile(request, "workboard");
  if (ctx instanceof Response) return ctx;
  const p = await params;
  const { parentRemoteId } = await resolveJobCard(ctx.orgId, p.id.trim().slice(0, 80));
  const r = await fillFromSketch(ctx.orgId, parentRemoteId, p.drawing.trim().slice(0, 80), fetchSketch, (b) => readSketch(b));
  if (!r.ok) return Response.json({ error: r.error, ...(r.drawing ? { drawing: r.drawing } : {}) }, { status: r.status, headers: { "cache-control": "no-store" } });
  return ok(r.value);
}
