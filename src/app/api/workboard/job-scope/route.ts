import { auth0 } from "@/lib/auth0";
import { can } from "@/lib/permissions-server";
import { answerJobAsk, readJobAsks, readReplies, takeOffQuoteRail, undoJobScope, refreshJobScope, withQuoteState } from "@/lib/workboard/job-scope-server";
import { resolveJobCard } from "@/lib/workboard/all-jobs-query";
import { answerOf, askId, askKey } from "@/lib/jobs/job-asks";

/* A JOB'S SCOPE, brought up to date (lib/workboard/job-scope-server.ts). A
   route handler, as the summary's is, because Tiff's read is seconds and
   `maxDuration` is a route-segment option. The body names the job; whether
   anything moved is decided here, so asking again costs a derive, never a
   second read. No money in it, so no money gate. `undo` puts the brief back
   as it was before Tiff's newest change, and asks nothing of her; nor does
   `off`, which takes what's been priced or left out off the quote's rail,
   or with `into`, marks it as taken into that version of the quote; nor
   does `ask`, an answer saved to one of the job's asks (`answer` null takes
   it back), which the brief's next read takes (lib/jobs/job-asks.ts); or
   `askId`, one asked by Tiff on the quote and answered there in the
   person's own words, said on the quote by whoever's signed in; or
   `replies`, the emails filed since read by Tiff for the asks they answer
   (Take the answer), one read of what's new, only while an ask is open.
   Every answer says whether the quote has gone to the client (slice 4). */

export const maxDuration = 120;

export async function POST(req: Request) {
  const session = await auth0.getSession();
  const orgId = (session?.orgId as string | undefined) ?? null;
  if (!orgId || !(await can("workboard"))) {
    return Response.json({ ok: false, reason: "No access to Jobs." }, { status: 403 });
  }
  let job: string | null = null;
  let undo = false;
  let off: string[] = [];
  let into: number | null = null;
  let ask: { key: string; q: string; who: string; from: string } | null = null;
  let answer: unknown = undefined;
  let onQuote: string | null = null;
  let replies = false;
  try {
    const body = (await req.json()) as { job?: unknown; undo?: unknown; off?: unknown; into?: unknown; ask?: unknown; answer?: unknown };
    job = typeof body.job === "string" ? body.job.trim().slice(0, 80) : null;
    undo = body.undo === true;
    off = Array.isArray(body.off) ? body.off.filter((t): t is string => typeof t === "string").slice(0, 12) : [];
    into = typeof body.into === "number" && Number.isInteger(body.into) && body.into >= 2 && body.into <= 99 ? body.into : null;
    const a = body.ask && typeof body.ask === "object" ? (body.ask as Record<string, unknown>) : null;
    const said = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
    const q = said(a?.q, 400);
    ask = a && q ? { key: said(a.key, 200) || askKey(q), q, who: said(a.who, 60), from: said(a.from, 120) } : null;
    answer = body.answer;
    replies = (body as { replies?: unknown }).replies === true;
    const id = (body as { askId?: unknown }).askId;
    onQuote = typeof id === "string" && /^ask-[0-9a-z]{1,6}$/.test(id) ? id : null;
  } catch {
    job = null;
  }
  if (!job) return Response.json({ ok: false, reason: "No job named." }, { status: 400 });

  if (onQuote && !ask) {
    const { parentRemoteId } = await resolveJobCard(orgId, job);
    const found = (await readJobAsks(orgId, parentRemoteId)).find((a) => !a.answer && askId(a.key) === onQuote);
    if (!found) return Response.json({ ok: true, scope: null });
    ask = { key: found.key, q: found.q, who: found.who, from: found.from };
    const name = (session?.user?.name as string | undefined) ?? "";
    answer = { ...(answer && typeof answer === "object" ? answer : {}), said: name || "Someone", how: "quote" };
  }
  if (ask) {
    /* who saved it and when are the session's and the clock's, never the page's */
    const by = (session?.user?.name as string | undefined) ?? "";
    const given = answer === null ? null : answerOf({ ...(answer && typeof answer === "object" ? answer : {}), at: new Date().toISOString(), by });
    if (answer !== null && !given) return Response.json({ ok: false, reason: "Say the answer, who said it and how." }, { status: 400 });
    const done = await answerJobAsk(orgId, job, ask, given);
    return Response.json(done.ok ? { ok: true, scope: await withQuoteState(orgId, job, done.scope) } : done);
  }
  if (off.length) {
    const done = await takeOffQuoteRail(orgId, job, off, into);
    return Response.json(done.ok ? { ok: true, scope: await withQuoteState(orgId, job, done.scope) } : done);
  }
  if (undo) {
    const done = await undoJobScope(orgId, job, (session?.user?.name as string | undefined) ?? null);
    return Response.json(done.ok ? { ok: true, scope: await withQuoteState(orgId, job, done.scope) } : done);
  }
  if (!process.env.ANTHROPIC_API_KEY) {
    return Response.json({ ok: false, reason: "Tiff is offline: no API key configured." });
  }
  if (replies) {
    const done = await readReplies(orgId, job);
    return Response.json(done.ok ? { ok: true, scope: await withQuoteState(orgId, job, done.scope) } : done);
  }
  const res = await refreshJobScope(orgId, job);
  return Response.json(res.ok ? { ok: true, scope: await withQuoteState(orgId, job, res.scope) } : res);
}
