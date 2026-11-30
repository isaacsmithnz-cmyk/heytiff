import { ok, requireMobile } from "@/lib/mobile/auth";
import { markCard, readCard, removeCard, updateCard } from "@/lib/mobile/wallet";
import { parseCardInput } from "@/lib/wallet/cards";

/* ONE COMPANY CARD on the phone. GET for anyone who may see it (its holder,
   everyone for a whole-team card, assets_all for all of them); PATCH and
   DELETE for assets_all; POST `lost` for its holder or assets_all, `found`
   for assets_all (lib/mobile/wallet decides). */
const no = (status: number, error: string, field?: string) =>
  Response.json({ error, ...(field ? { field } : {}) }, { status, headers: { "cache-control": "no-store" } });

const idOf = async (params: Promise<{ id: string }>) => (await params).id.trim().slice(0, 80);

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireMobile(request);
  if (ctx instanceof Response) return ctx;
  const r = await readCard(ctx, await idOf(params));
  return "error" in r ? no(r.status, r.error) : ok(r);
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireMobile(request, "assets_all");
  if (ctx instanceof Response) return ctx;
  const parsed = parseCardInput(await request.json().catch(() => null));
  if (!parsed.ok) return no(400, parsed.error, parsed.field);
  const r = await updateCard(ctx, await idOf(params), parsed.value);
  return r.ok ? ok({ id: r.id }) : no(r.status, r.error, r.field);
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireMobile(request);
  if (ctx instanceof Response) return ctx;
  const body = (await request.json().catch(() => null)) as { do?: unknown } | null;
  if (body?.do !== "lost" && body?.do !== "found") return no(400, "Say lost or found.");
  const r = await markCard(ctx, await idOf(params), body.do);
  return r.ok ? ok({ id: r.id }) : no(r.status, r.error);
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireMobile(request, "assets_all");
  if (ctx instanceof Response) return ctx;
  const r = await removeCard(ctx, await idOf(params));
  return r.ok ? ok({ removed: true }) : no(r.status, r.error);
}
