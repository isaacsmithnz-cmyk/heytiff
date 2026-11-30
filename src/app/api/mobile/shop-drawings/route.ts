import { ok, requireMobile } from "@/lib/mobile/auth";
import { listAllDrawings } from "@/lib/shop-drawing/store";

/* EVERY JOB'S SHOP DRAWING, newest first, for the phone's More › Shop drawings
   (Isaac, 30 November 2026: "add shop drawing button in more to view them all in
   one place like design"): behind `workboard`, as a job's drawings are, in the
   verified workspace. `q` narrows by job number, client or street. The contract
   is lib/shop-drawing/api.ts. */
export async function GET(request: Request) {
  const ctx = await requireMobile(request, "workboard");
  if (ctx instanceof Response) return ctx;
  const q = new URL(request.url).searchParams.get("q")?.slice(0, 120) ?? "";
  return ok({ drawings: await listAllDrawings(ctx.orgId, q) });
}
