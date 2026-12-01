import { auth0 } from "@/lib/auth0";
import { can } from "@/lib/permissions-server";
import { isStarred } from "@/lib/jobs/job-stars";

/* WHETHER YOU STARRED A JOB, for the Schedule's booking card (bug 154). A
   plain GET, not a server action: the browser runs one server action at a
   time, so read as one it waited behind the Jobs list's read after every
   booking or move, and the card's Star sat greyed for seconds (Isaac, 1
   December 2026: "fix the star button"). False where it can't be read, so
   the star is offered rather than hidden. */
export async function GET(req: Request) {
  const session = await auth0.getSession();
  const orgId = (session?.orgId as string | undefined) ?? null;
  const userId = (session?.user?.sub as string | undefined) ?? null;
  if (!orgId || !userId || !(await can("workboard"))) return Response.json({ starred: false }, { status: 403 });
  const job = (new URL(req.url).searchParams.get("job") ?? "").trim();
  if (!job) return Response.json({ starred: false }, { status: 400 });
  const starred = await isStarred({ orgId, userId }, job).catch(() => false);
  return Response.json({ starred }, { headers: { "cache-control": "no-store" } });
}
