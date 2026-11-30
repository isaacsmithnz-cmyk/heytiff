import { ok, requireMobile } from "@/lib/mobile/auth";
import { createCard } from "@/lib/mobile/wallet";
import { parseCardInput } from "@/lib/wallet/cards";

/* ADD A COMPANY CARD from the phone, for whoever holds assets_all: a name,
   the last four digits, what it's for, the month on it and who has it.
   More than four digits is refused, never cut down (lib/wallet/cards). */
const no = (status: number, error: string, field?: string) =>
  Response.json({ error, ...(field ? { field } : {}) }, { status, headers: { "cache-control": "no-store" } });

export async function POST(request: Request) {
  const ctx = await requireMobile(request, "assets_all");
  if (ctx instanceof Response) return ctx;
  const parsed = parseCardInput(await request.json().catch(() => null));
  if (!parsed.ok) return no(400, parsed.error, parsed.field);
  const r = await createCard(ctx, parsed.value);
  return r.ok ? ok({ id: r.id }) : no(r.status, r.error, r.field);
}
