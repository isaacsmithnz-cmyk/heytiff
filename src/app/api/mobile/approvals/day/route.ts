import { approverDay } from "@/lib/mobile/approve-day";
import { staffIdFor } from "@/lib/workboard/projects-query";
import { ok, requireMobile } from "@/lib/mobile/auth";

/* HOW SOMEONE'S DAY WENT, opened from their timesheet in Approvals (Isaac, 28
   November 2026, "Yes, build it" to
   https://claude.ai/artifact/8yn1TWAa6Tna6DUZxXpSg9): clocked on, the
   office, each job with its times and where it ran past its booking,
   clocked off (lib/mobile/approve-day). People's hours, so only for whoever
   holds `approvals`, and never your own: your own day is yours on Today. */

const no = (status: number, error: string) => Response.json({ error }, { status, headers: { "cache-control": "no-store" } });

export async function GET(request: Request) {
  const ctx = await requireMobile(request);
  if (ctx instanceof Response) return ctx;
  if (!ctx.caps.has("approvals")) return no(403, "You don't approve timesheets here.");
  const url = new URL(request.url);
  const staffId = url.searchParams.get("staff") ?? "";
  const day = url.searchParams.get("day") ?? "";
  if (!staffId || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return no(400, "Say whose day, as YYYY-MM-DD.");
  const me = await staffIdFor(ctx.orgId, ctx.userId).catch(() => null);
  if (staffId === me) return no(403, "You don't approve your own timesheet.");
  const lines = await approverDay(ctx.orgId, staffId, day).catch((err) => {
    console.error(`[mobile] someone's day for approvals in org ${ctx.orgId} wasn't read: ${err instanceof Error ? err.message : String(err)}`);
    return null;
  });
  if (!lines) return no(500, "Couldn't read that day. Try again.");
  return ok({ lines });
}
