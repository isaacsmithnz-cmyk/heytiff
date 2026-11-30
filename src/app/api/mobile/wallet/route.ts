import { ok, requireMobile } from "@/lib/mobile/auth";
import { readWallet } from "@/lib/mobile/wallet";

/* THE WALLET for the phone (lib/mobile/wallet): your business card, your
   licences and the company cards you may see. Your own card and licences
   are yours, so it takes no capability; which company cards come back is
   decided inside, by assets_all. */
export async function GET(request: Request) {
  const ctx = await requireMobile(request);
  if (ctx instanceof Response) return ctx;
  return ok(await readWallet(ctx));
}
