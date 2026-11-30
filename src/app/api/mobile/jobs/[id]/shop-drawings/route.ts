import { ok, requireMobile } from "@/lib/mobile/auth";
import { resolveJobCard } from "@/lib/workboard/all-jobs-query";
import { createDrawing, listDrawings } from "@/lib/shop-drawing/store";

/* A JOB'S SHOP DRAWINGS from the phone (Isaac, 29–30 November 2026: "build it
   out overnight and test it"). GET lists them for the job's Files; POST makes
   one, from a photo of the sketch or none, with an id the phone mints so a
   retry doesn't make a second. On the job's card (a claim's drawing is its
   parent's), behind the job's own `workboard` grant. The contract is
   lib/shop-drawing/api.ts. */

const no = (status: number, error: string) => Response.json({ error }, { status, headers: { "cache-control": "no-store" } });

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireMobile(request, "workboard");
  if (ctx instanceof Response) return ctx;
  const id = (await params).id.trim().slice(0, 80);
  if (!id) return no(400, "Which job?");
  const { parentRemoteId } = await resolveJobCard(ctx.orgId, id);
  return ok({ drawings: await listDrawings(ctx.orgId, parentRemoteId) });
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireMobile(request, "workboard");
  if (ctx instanceof Response) return ctx;
  const id = (await params).id.trim().slice(0, 80);
  if (!id) return no(400, "Which job?");
  const body = (await request.json().catch(() => null)) as { id?: unknown; sketchDocumentId?: unknown } | null;
  if (typeof body?.id !== "string") return no(400, "The drawing needs an id.");
  const sketch = body.sketchDocumentId == null ? null : body.sketchDocumentId;
  if (sketch !== null && typeof sketch !== "string") return no(400, "That sketch isn't a photo here.");
  const { parentRemoteId } = await resolveJobCard(ctx.orgId, id);
  const r = await createDrawing({ orgId: ctx.orgId, userId: ctx.userId }, parentRemoteId, body.id, sketch);
  if (!r.ok) return no(r.status, r.error);
  return ok({ drawing: r.value });
}
