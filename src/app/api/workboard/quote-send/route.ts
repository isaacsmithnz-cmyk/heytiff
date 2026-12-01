import { auth0 } from "@/lib/auth0";
import { can } from "@/lib/permissions-server";
import { resolveJobCard } from "@/lib/workboard/all-jobs-query";
import { readSm8SendView } from "@/lib/quotes/sm8-send-server";
import { planKey, sendContent } from "@/lib/quotes/sm8-send-plan";
import { readByHand } from "@/lib/quotes/lines-job-server";

/* The job card's Quote section: what one press would send to ServiceM8 for
   the accepted quote, before anything is sent (Isaac, 2026-10-05). A read:
   nothing goes to ServiceM8 here. Running the board and money access,
   because every line is a price.

   A ROUTE, as quote-price is: the card's server actions run one at a time,
   and this read can wait behind them. */

export async function GET(req: Request) {
  const session = await auth0.getSession();
  const orgId = (session?.orgId as string | undefined) ?? null;
  if (!orgId || !(await can("workboard_manage")) || !(await can("financials"))) {
    return Response.json({ ok: false, reason: "What goes to ServiceM8 needs Make and change jobs, and Money on jobs." }, { status: 403 });
  }
  const job = (new URL(req.url).searchParams.get("job") ?? "").trim().slice(0, 80);
  if (!job) return Response.json({ ok: false, reason: "No job named." }, { status: 400 });
  const target = await resolveJobCard(orgId, job);
  /* the accepted quote as a work order, or the approved one as a quote (7.3) */
  const as = new URL(req.url).searchParams.get("as") === "quote" ? "quote" : "accepted";
  const [view, byHand] = await Promise.all([readSm8SendView(orgId, target.parentRemoteId, as), as === "accepted" ? readByHand(orgId, target.parentRemoteId) : null]);
  /* the work order's last send: its day, and whether the quote has changed since */
  const went = byHand?.workOrderSent ?? null;
  const sent = went ? { at: went.at, changed: went.content !== sendContent(view.plan) } : null;
  /* key: the plan as shown, for the press to be checked against */
  return Response.json({ ok: true, plan: view.plan, editDate: view.editDate, key: planKey(view.plan), sent });
}
