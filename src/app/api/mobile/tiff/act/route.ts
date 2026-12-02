import { actAsPhoneUser, ok, requireMobile } from "@/lib/mobile/auth";
import { sm8PressFromMobile } from "@/lib/integrations/sm8-press";
import { approveCard, approvalKey, undoApproved } from "@/lib/tiff/act/approve";
import { cardFrom } from "@/lib/tiff/act/cards";
import { isActUser } from "@/lib/tiff/act/switch";
import { phonePath } from "@/lib/mobile/screens";

/* A CARD OF TIFF'S NEW BRAIN, APPROVED OR UNDONE, from the phone.

   `{do:"approve", card, key}` writes the card through the app's own writer
   for it, as the person (lib/tiff/act/approve, inside actAsPhoneUser, so
   each writer's own gate is theirs); `key` is the phone's for that press, so
   a second tap is the same press. `{do:"undo", undo}` takes it back with the
   signed token the approval handed out. Only for the people the switch
   names: everyone else has no cards to approve. */

export const maxDuration = 60;

const no = (status: number, error: string) => Response.json({ error }, { status, headers: { "cache-control": "no-store" } });

export async function POST(request: Request) {
  const ctx = await requireMobile(request, "workboard");
  if (ctx instanceof Response) return ctx;
  if (!isActUser(ctx.userId)) return no(404, "Not found.");
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const who = { orgId: ctx.orgId, userId: ctx.userId };
  const press = await sm8PressFromMobile(ctx);

  if (body?.do === "approve") {
    const card = cardFrom(body.card);
    if (!card) return no(400, "That card couldn't be read.");
    const key = typeof body.key === "string" && /^[\w-]{8,80}$/.test(body.key) ? body.key : approvalKey(card);
    const done = await actAsPhoneUser(ctx, () => approveCard(card, who, press, key)).catch((e: unknown) => {
      console.error("[tiff-act] approve", e);
      return { ok: false as const, error: "Something went wrong part way. Check the job before trying again." };
    });
    /* where it opens, as the phone's own screen */
    if (done.ok && done.open) {
      const path = phonePath(done.open);
      return ok({ ...done, open: path ?? undefined });
    }
    return ok(done);
  }

  if (body?.do === "undo") {
    const done = await actAsPhoneUser(ctx, () => undoApproved(body.undo, who, press)).catch((e: unknown) => {
      console.error("[tiff-act] undo", e);
      return { ok: false as const, error: "It couldn't be undone just now." };
    });
    return ok(done);
  }

  return no(400, "Approve or undo?");
}
