import { ok, requireMobile } from "@/lib/mobile/auth";
import { resolveJobCard } from "@/lib/workboard/all-jobs-query";
import { deleteDrawing, readDrawing, saveDrawing } from "@/lib/shop-drawing/store";

/* ONE SHOP DRAWING from the phone: GET reads it whole, PATCH saves it whole
   ({ pieces, note, version }, checked against lib/shop-drawing/validate.ts; a
   stale version is 409 with what is stored, so the phone takes theirs and
   says so), DELETE takes it off the job. */

const no = (status: number, error: string, extra: Record<string, unknown> = {}) =>
  Response.json({ error, ...extra }, { status, headers: { "cache-control": "no-store" } });
type P = { params: Promise<{ id: string; drawing: string }> };

async function where(request: Request, params: P["params"]) {
  const ctx = await requireMobile(request, "workboard");
  if (ctx instanceof Response) return ctx;
  const p = await params;
  const job = p.id.trim().slice(0, 80);
  const drawing = p.drawing.trim().slice(0, 80);
  if (!job || !drawing) return no(400, "Which drawing?");
  const { parentRemoteId } = await resolveJobCard(ctx.orgId, job);
  return { ctx, jobUuid: parentRemoteId, drawing };
}

export async function GET(request: Request, { params }: P) {
  const w = await where(request, params);
  if (w instanceof Response) return w;
  const d = await readDrawing(w.ctx.orgId, w.jobUuid, w.drawing);
  if (!d) return no(404, "That drawing isn't here.");
  return ok({ drawing: d });
}

export async function PATCH(request: Request, { params }: P) {
  const w = await where(request, params);
  if (w instanceof Response) return w;
  const body = (await request.json().catch(() => null)) as { pieces?: unknown; note?: unknown; version?: unknown } | null;
  if (!body) return no(400, "Nothing to save.");
  const r = await saveDrawing(w.ctx.orgId, w.jobUuid, w.drawing, { pieces: body.pieces, note: body.note ?? "", version: body.version });
  if (!r.ok) return no(r.status, r.error, r.drawing ? { drawing: r.drawing } : {});
  return ok({ drawing: r.value });
}

export async function DELETE(request: Request, { params }: P) {
  const w = await where(request, params);
  if (w instanceof Response) return w;
  if (!(await deleteDrawing(w.ctx.orgId, w.jobUuid, w.drawing))) return no(404, "That drawing isn't here.");
  return ok({ ok: true });
}
