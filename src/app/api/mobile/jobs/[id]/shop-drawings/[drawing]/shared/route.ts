import { ok, requireMobile } from "@/lib/mobile/auth";
import { resolveJobCard } from "@/lib/workboard/all-jobs-query";
import { markShared } from "@/lib/shop-drawing/store";

/* SHARED: the phone says so once its share sheet has opened with the PDF, and the
   drawing keeps how it was then, so a later change reads "Changed since you shared it". */

export async function POST(request: Request, { params }: { params: Promise<{ id: string; drawing: string }> }) {
  const ctx = await requireMobile(request, "workboard");
  if (ctx instanceof Response) return ctx;
  const p = await params;
  const { parentRemoteId } = await resolveJobCard(ctx.orgId, p.id.trim().slice(0, 80));
  const r = await markShared(ctx.orgId, parentRemoteId, p.drawing.trim().slice(0, 80));
  if (!r.ok) return Response.json({ error: r.error }, { status: r.status, headers: { "cache-control": "no-store" } });
  return ok({ drawing: r.value });
}
