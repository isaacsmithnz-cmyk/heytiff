import { listDesigns } from "@/lib/mobile/designs";
import { ok, requireMobile } from "@/lib/mobile/auth";
import { resolveJobCard } from "@/lib/workboard/all-jobs-query";

/* THE DESIGNS, newest first, for the phone's Design (lib/mobile/designs):
   behind `studio`, as the studio is, in the verified workspace. `q` narrows
   by name, job number or client.

   `job`: only the designs drawn for that job, for its card's Files (Isaac,
   30 November 2026: "design section in files ... It should stay in more,
   but then also be accessible from the job itself"). The id is a CHOICE the
   phone hands in, read only inside the caller's workspace; a clone's card
   finds the designs on the job it claims against too. The answer names the
   job, so the phone can tell it from an older server that read every design. */
export async function GET(request: Request) {
  const ctx = await requireMobile(request, "studio");
  if (ctx instanceof Response) return ctx;
  const url = new URL(request.url);
  const q = url.searchParams.get("q")?.slice(0, 120) ?? "";
  const job = url.searchParams.get("job")?.trim().slice(0, 80) ?? "";
  if (!job) return ok({ designs: await listDesigns(ctx.orgId, q) });
  const { parentRemoteId } = await resolveJobCard(ctx.orgId, job);
  return ok({ job, designs: await listDesigns(ctx.orgId, q, [...new Set([job, parentRemoteId])]) });
}
