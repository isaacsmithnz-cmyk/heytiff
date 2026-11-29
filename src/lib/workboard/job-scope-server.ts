import { meteredClient } from "@/lib/ai/client";
import { plainWords } from "@/lib/quotes/lines-proposal";
import { suppliedNow } from "@/lib/jobs/supplied-scope-server";
import { suppliedOf, type SuppliedScope } from "@/lib/jobs/supplied-scope";
import Anthropic from "@anthropic-ai/sdk";
import { supabaseAdmin } from "@/lib/supabase-server";
import {
  SCOPE_SCHEMA,
  SCOPE_SYSTEM_PROMPT,
  newlyAdded,
  proposalWords,
  scopeMoved,
  scopeOf,
  scopePrompt,
  scopeStamp,
  scopeWanted,
  stillAdded,
  withoutAdded,
  intoVersion,
  wordsWithoutMoney,
  sentVersion,
  type JobScopeRead,
  type ScopeAdded,
  type ScopeQuoted,
  type ScopeSetAside,
} from "@/lib/jobs/job-scope";
import { readByHand } from "@/lib/quotes/lines-job-server";
import { resolveJobCard } from "./all-jobs-query";
import { getSm8Timezone } from "./query";
import { wallInstant } from "@/lib/integrations/sm8-booking-plan";
import { zoneOr } from "@/lib/au-dates";
import { isMoneyStoryEntry, storyLineOf } from "./job-story";
import { readJobStoryForSummary } from "./job-summary";
import { REPLIES_SCHEMA, REPLIES_SYSTEM_PROMPT, answersWords, asksOf, asksStamp, keptOf, openAsks, repliesOf, repliesPrompt, withAnswer, withAsked, withReplies, withoutAnswer, type AskAnswer, type AskAsked, type JobAsk, type KeptAsk } from "@/lib/jobs/job-asks";

/* A JOB'S SCOPE, WRITTEN AND KEPT (lib/jobs/job-scope.ts says what it is).

   WRITTEN FROM THE SAME STORY AS THE SUMMARY. The stored brief draws at once,
   and a rewrite runs only when a new note has moved `scopeStamp` past the one
   it was written at. A quiet job costs nothing; a new note costs one read.
   Only a job scopeWanted says yes to is written for.

   UNDO COSTS NO READ (feedback: Tiff's reads are paid once). A rewrite that
   changed the brief keeps the one before it, and Undo puts that back. A write
   is guarded by the `written_at` it started from, so a read that finishes
   after someone's Undo can't lay the old change back over it.

   THE QUOTE (slice 3). `quote_stamp` is the newest thing said or written on
   the quote that the brief has read, so a turn on the quote is one read at
   most, the next time someone looks. What a NOTE adds while the quote has
   lines waits on `since_priced` for the quote's rail; what the quote's own
   conversation adds never does, or she'd be asked to price her own work.

   AFTER IT'S SENT (slice 4). The same list is Since the quote once ServiceM8
   has sent it or the job's accepted: `withQuoteState` says which, from the
   job's own row, on every read, so a send in ServiceM8 shows the next time
   anyone looks and nothing is stored twice. */

const MODEL = "claude-sonnet-5-5";
const MAX_TOKENS = 6000;

const COLUMNS = "brief, previous_brief, set_aside, since_priced, quote_stamp, story_stamp, written_at, supplied, supplied_stamp, supplied_written_at, brief_supplied_stamp, asks, asks_stamp, asks_at, asks_read";
type ScopeRow = {
  brief: unknown;
  previous_brief: unknown;
  set_aside: unknown;
  since_priced?: unknown;
  quote_stamp?: string | null;
  story_stamp: string;
  written_at: string;
  supplied?: unknown;
  supplied_stamp?: string | null;
  supplied_written_at?: string | null;
  brief_supplied_stamp?: string | null;
  /** the job's answered asks (job-asks.ts), and the answers' stamp the brief last read */
  asks?: unknown;
  asks_stamp?: string | null;
  /** when the asks were last written: a write is guarded by it */
  asks_at?: string | null;
  /** the filed emails Tiff has read for the asks they answer (Take the answer) */
  asks_read?: unknown;
};

const sincePricedOf = (row: ScopeRow | null): ScopeAdded[] => (Array.isArray(row?.since_priced) ? (row.since_priced as ScopeAdded[]) : []);

const asScope = (row: ScopeRow | null): JobScopeRead | null => {
  const scope = row ? scopeOf(row.brief) : null;
  if (!row || !scope) return null;
  const supplied = suppliedOf(row.supplied ?? null);
  const kept = keptOf(row.asks);
  return {
    ...scope,
    stamp: row.story_stamp,
    writtenAt: row.written_at,
    canUndo: !!scopeOf(row.previous_brief),
    sincePriced: stillAdded(sincePricedOf(row), scope),
    supplied,
    suppliedAt: row.supplied_written_at ?? null,
    asks: asksOf(supplied?.clarify ?? [], scope.clarify, kept),
    asksDue: asksStamp(kept) !== (row.asks_stamp ?? ""),
  };
};
/** A brief as written, with the job's To ask drawn from it: the brief has read every answer kept. */
const withAsks = <S extends JobScopeRead>(scope: S, supplied: SuppliedScope | null | undefined, kept: readonly KeptAsk[], due = false): S => ({
  ...scope,
  asks: asksOf(supplied?.clarify ?? [], scope.clarify, kept),
  asksDue: due,
});
const setAsideOf = (row: ScopeRow | null): ScopeSetAside[] => (Array.isArray(row?.set_aside) ? (row.set_aside as ScopeSetAside[]) : []);

async function readRow(orgId: string, jobUuid: string): Promise<ScopeRow | null> {
  const { data } = await supabaseAdmin.from("job_scopes").select(COLUMNS).eq("org_id", orgId).eq("job_uuid", jobUuid).maybeSingle();
  return data as ScopeRow | null;
}

/** The job's asks alone, as To ask has them (job-asks.ts): for the quote's
    check before it's sent, which reads nothing else of the scope. */
export async function readJobAsks(orgId: string, jobUuid: string): Promise<JobAsk[]> {
  return (await readJobAsksAndSupplied(orgId, jobUuid)).asks;
}
/** The same, with what the job was supplied with: the check traces its fine print (review-covers.ts). */
export async function readJobAsksAndSupplied(orgId: string, jobUuid: string): Promise<{ asks: JobAsk[]; supplied: SuppliedScope | null }> {
  const scope = asScope(await readRow(orgId, jobUuid));
  return { asks: scope?.asks ?? [], supplied: scope?.supplied ?? null };
}

export async function readStoredJobScope(orgId: string, jobUuid: string): Promise<JobScopeRead | null> {
  const row = await readRow(orgId, jobUuid);
  const scope = asScope(row);
  if (!scope) return null;
  const [quoteStamp, state, byHand] = await Promise.all([quoteStampOf(orgId, jobUuid), quoteStateOf(orgId, jobUuid), scope.supplied?.fine.length ? readByHand(orgId, jobUuid).catch(() => null) : Promise.resolve(null)]);
  /* Asked for: the fine print as the quote's last check traced it (review-covers.ts) */
  const review = byHand?.review ?? null;
  const checked = review?.covers ? { at: review.at, covers: review.covers } : null;
  return { ...scope, quoteDue: quoteStamp !== (row?.quote_stamp ?? null), ...state, checked, repliesDue: await repliesDueOf(orgId, jobUuid, row, scope) };
}

/* ── TAKE THE ANSWER (join 3, slice 4): the job's filed emails, read by
   Tiff for the asks they answer. Due only while an ask is open and an email
   has been filed she hasn't read for them: each email is read once. ── */

const readOf = (row: ScopeRow | null): string[] => (Array.isArray(row?.asks_read) ? (row.asks_read as unknown[]).filter((x): x is string => typeof x === "string") : []);
type FiledEmail = { id: string; received_at: string; subject: string | null; body: string | null; proposal: { contact?: { first?: string; last?: string } } | null };
async function filedEmails(orgId: string, jobUuid: string, columns: string): Promise<FiledEmail[]> {
  const { data } = await supabaseAdmin.from("email_in_messages").select(columns).eq("org_id", orgId).eq("job_uuid", jobUuid).in("state", ["made", "filed"]).order("received_at", { ascending: false }).limit(10);
  return (data ?? []) as unknown as FiledEmail[];
}
async function repliesDueOf(orgId: string, jobUuid: string, row: ScopeRow | null, scope: JobScopeRead): Promise<boolean> {
  if (openAsks(scope.asks ?? []).length === 0) return false;
  const read = new Set(readOf(row));
  return (await filedEmails(orgId, jobUuid, "id").catch(() => [])).some((e) => !read.has(e.id));
}

const REPLY_WORDS = 8000;
const REPLIES_AT_ONCE = 5;

/** Read the emails filed since, for the asks they answer: what each says
    goes on its ask for the person to take (Take the answer), and the emails
    are marked read whatever she finds. No ask open, no read: they're marked
    read with nothing spent. */
export async function readReplies(orgId: string, remoteId: string, client: Anthropic = meteredClient("job-scope")): Promise<ScopeRefreshResult> {
  const { parentRemoteId: jobUuid } = await resolveJobCard(orgId, remoteId);
  const row = await readRow(orgId, jobUuid);
  const scope = asScope(row);
  if (!row || !scope) return { ok: false, reason: "There's no scope on this job." };
  const read = new Set(readOf(row));
  const fresh = (await filedEmails(orgId, jobUuid, "id, received_at, subject, body, proposal")).filter((e) => !read.has(e.id)).slice(0, REPLIES_AT_ONCE);
  if (fresh.length === 0) return { ok: true, scope: await readStoredJobScope(orgId, jobUuid), wrote: false };
  const open = openAsks(scope.asks ?? []);
  const emails = fresh.map((e) => ({
    id: e.id,
    at: e.received_at,
    from: [e.proposal?.contact?.first, e.proposal?.contact?.last].map((x) => x?.trim()).filter(Boolean).join(" "),
    subject: (e.subject ?? "").slice(0, 200),
    body: (e.body ?? "").slice(0, REPLY_WORDS),
  }));
  let found: ReturnType<typeof repliesOf> = [];
  if (open.length > 0) {
    try {
      const response = await client.messages.create({
        model: MODEL,
        max_tokens: 2000,
        output_config: { effort: "low", format: { type: "json_schema", schema: REPLIES_SCHEMA } },
        system: REPLIES_SYSTEM_PROMPT,
        messages: [{ role: "user", content: repliesPrompt(open, emails) }],
      });
      const block = response.content.find((b) => b.type === "text");
      if (response.stop_reason !== "refusal" && block && block.type === "text") found = repliesOf(JSON.parse(block.text), open, emails);
    } catch (err) {
      return { ok: false, reason: reasonFor(err) };
    }
  }
  return changeAsks(orgId, jobUuid, (kept) => withReplies(kept, found), { asks_read: [...read, ...fresh.map((e) => e.id)].slice(-60) });
}

/** Whether ServiceM8 has sent the quote, on what day and which version, and
    whether the job's past Quote. ServiceM8's stamp is its wall time. */
async function quoteStateOf(orgId: string, jobUuid: string): Promise<{ quoted: ScopeQuoted | null; accepted: boolean }> {
  const [{ data: job }, { data: kept }, timezone] = await Promise.all([
    supabaseAdmin.from("sm8_jobs").select("status, quote_sent_stamp").eq("org_id", orgId).eq("uuid", jobUuid).maybeSingle(),
    supabaseAdmin.from("quote_versions").select("made_at").eq("org_id", orgId).eq("sm8_job_uuid", jobUuid),
    getSm8Timezone(orgId),
  ]);
  const row = job as { status?: string | null; quote_sent_stamp?: string | null } | null;
  const accepted = !!row?.status && row.status.trim().toLowerCase() !== "quote";
  const zone = zoneOr(timezone);
  const sentMs = wallInstant(row?.quote_sent_stamp ?? null, zone, "earliest");
  if (sentMs == null) return { quoted: null, accepted };
  const on = new Intl.DateTimeFormat("en-AU", { weekday: "short", day: "numeric", month: "short", timeZone: zone }).format(new Date(sentMs)).replace(",", "");
  const keptAt = ((kept ?? []) as { made_at?: string | null }[]).map((k) => k.made_at ?? "").filter(Boolean);
  return { quoted: { on, version: sentVersion(sentMs, keptAt) }, accepted };
}

/** A brief as the Overview and the quote read it: with whether it's gone to
    the client. */
export async function withQuoteState(orgId: string, remoteId: string, scope: JobScopeRead | null): Promise<JobScopeRead | null> {
  if (!scope) return null;
  const { parentRemoteId } = await resolveJobCard(orgId, remoteId);
  return { ...scope, ...(await quoteStateOf(orgId, parentRemoteId)) };
}

/** The newest thing a person said on the quote or Tiff wrote for its proposal;
    null when nobody has talked to her about this job. */
async function quoteStampOf(orgId: string, jobUuid: string): Promise<string | null> {
  const { data: session } = await supabaseAdmin.from("quote_sessions").select("id").eq("org_id", orgId).eq("sm8_job_uuid", jobUuid).maybeSingle();
  const id = (session as { id?: string } | null)?.id;
  if (!id) return null;
  const { data } = await supabaseAdmin
    .from("quote_session_events")
    .select("id")
    .eq("org_id", orgId)
    .eq("session_id", id)
    .or("kind.eq.message,body->>name.eq.write_proposal")
    .order("id", { ascending: false })
    .limit(1)
    .maybeSingle();
  const newest = (data as { id?: number } | null)?.id;
  return newest ? `q${newest}` : null;
}

/** What people have said on the quote, oldest first, and the proposal's
    words, none of it carrying money. */
async function readQuoteWords(orgId: string, jobUuid: string, timezone: string | null): Promise<{ said: string[]; proposal: string }> {
  const { data: session } = await supabaseAdmin.from("quote_sessions").select("id").eq("org_id", orgId).eq("sm8_job_uuid", jobUuid).maybeSingle();
  const id = (session as { id?: string } | null)?.id;
  const [events, byHand] = await Promise.all([
    id
      ? supabaseAdmin.from("quote_session_events").select("at, body").eq("org_id", orgId).eq("session_id", id).eq("kind", "message").order("id", { ascending: false }).limit(40)
      : Promise.resolve({ data: [] }),
    readByHand(orgId, jobUuid).catch(() => null),
  ]);
  const day = new Intl.DateTimeFormat("en-AU", { weekday: "short", day: "numeric", month: "short", timeZone: timezone ?? undefined });
  const said = ((events.data ?? []) as { at: string; body: { text?: unknown; read?: unknown } }[])
    .filter((e) => !e.body?.read && typeof e.body?.text === "string")
    .map((e) => ({ on: day.format(new Date(e.at)).replace(",", ""), text: wordsWithoutMoney(e.body.text as string) }))
    .filter((e) => e.text)
    .map((e) => `${e.on}: ${e.text}`)
    .reverse();
  return { said, proposal: byHand?.proposal ? proposalWords(plainWords(byHand.proposal)) : "" };
}

/** Whether the job's quote has any lines yet: before it does, nothing's been
    priced for a thing to have landed since. */
async function quoteHasLines(orgId: string, jobUuid: string): Promise<boolean> {
  const { data } = await supabaseAdmin.from("quote_lines").select("id").eq("org_id", orgId).eq("sm8_job_uuid", jobUuid).limit(1).maybeSingle();
  return !!data;
}

/** Change a stored brief, unless someone else changed it since it was read.
    False when they did. */
async function writeOver(orgId: string, jobUuid: string, row: ScopeRow, change: Record<string, unknown>): Promise<boolean> {
  const { data, error } = await supabaseAdmin
    .from("job_scopes")
    .update(change)
    .eq("org_id", orgId)
    .eq("job_uuid", jobUuid)
    .eq("written_at", row.written_at)
    .select("job_uuid");
  return !error && (data as unknown[] | null)?.length === 1;
}

export type ScopeRefreshResult = { ok: true; scope: JobScopeRead | null; wrote: boolean } | { ok: false; reason: string };

function reasonFor(err: unknown): string {
  if (err instanceof Anthropic.RateLimitError) return "Tiff is busy. Try again in a minute.";
  if (err instanceof Anthropic.APIConnectionError) return "Couldn't reach Tiff.";
  return "The scope couldn't be written.";
}

/** Derive, compare, maybe write, store. The stamp comparison is the cost
    guard: asking again when nothing moved costs a derive, never a read. */
async function siteOf(orgId: string, jobUuid: string): Promise<string | null> {
  const { data } = await supabaseAdmin.from("sm8_jobs").select("job_address").eq("org_id", orgId).eq("uuid", jobUuid).maybeSingle();
  return ((data as { job_address: string | null } | null)?.job_address ?? "").trim() || null;
}

export async function refreshJobScope(orgId: string, remoteId: string, client: Anthropic = meteredClient("job-scope")): Promise<ScopeRefreshResult> {
  const read = await readJobStoryForSummary(orgId, remoteId);
  if (!read) return { ok: false, reason: "That job isn't in the mirror." };

  const row = await readRow(orgId, read.cardId);
  const stored = asScope(row);
  /* what the job was supplied with, written first: the quoted brief starts from it */
  const sup = await suppliedNow(orgId, read.cardId, row ? { supplied: row.supplied ?? null, stamp: row.supplied_stamp ?? null } : null, client, { client: read.clientName, site: await siteOf(orgId, read.cardId) });
  const supCols = sup.fresh ? { supplied: sup.scope, supplied_stamp: sup.stamp, supplied_written_at: new Date().toISOString() } : {};
  /* a job with its plans read gets its scopes whatever its age */
  const stamp = scopeStamp(read.entries) ?? (sup.scope ? "no-entries" : null);
  if (!stamp || !(scopeWanted(read.status, read.createdOn, { quoteSentOn: read.quoteSentOn, completedOn: read.completedOn, visitBooked: read.visitBooked }) || sup.scope)) return { ok: true, scope: stored, wrote: false };
  const quoteStamp = await quoteStampOf(orgId, read.cardId);
  const supMoved = (row?.brief_supplied_stamp ?? null) !== sup.stamp;
  /* an answer saved on the job's To ask is the person's word: the brief takes it */
  const kept = keptOf(row?.asks);
  const asksNow = asksStamp(kept);
  const asksMoved = asksNow !== (row?.asks_stamp ?? "");
  if (stored && stored.stamp === stamp && quoteStamp === (row?.quote_stamp ?? null) && !supMoved && !asksMoved) return { ok: true, scope: stored, wrote: false };
  const timezone = await getSm8Timezone(orgId);
  const quote = quoteStamp ? await readQuoteWords(orgId, read.cardId, timezone) : null;

  /* what the model never saw it cannot leak: no money-shaped entry */
  const lines = read.entries.filter((e) => !isMoneyStoryEntry(e)).map(storyLineOf);
  let scope;
  try {
    const response = await client.messages.create({
      model: MODEL,
      max_tokens: MAX_TOKENS,
      output_config: { effort: "medium", format: { type: "json_schema", schema: SCOPE_SCHEMA } },
      system: SCOPE_SYSTEM_PROMPT,
      messages: [{ role: "user", content: scopePrompt({ status: read.status, clientName: read.clientName, scope: read.scope, workDone: read.workDone, lines, previous: stored, setAside: setAsideOf(row), quote, supplied: sup.scope, answered: answersWords(kept, zoneOr(timezone)) }) }],
    });
    if (response.stop_reason === "refusal") return { ok: false, reason: "Tiff wouldn't write this job's scope." };
    const block = response.content.find((b) => b.type === "text");
    scope = block && block.type === "text" ? scopeOf(JSON.parse(block.text)) : null;
  } catch (err) {
    return { ok: false, reason: reasonFor(err) };
  }
  if (!scope) return { ok: true, scope: stored, wrote: false };

  const writtenAt = new Date().toISOString();
  const supNow = { supplied: sup.scope, suppliedAt: sup.fresh ? writtenAt : (row?.supplied_written_at ?? null) };
  if (row && stored) {
    /* handed back unchanged: the note is taken in, and the last change is still the one to undo */
    if (!scopeMoved(stored, scope)) {
      /* a brief written before it had a description takes the one this read wrote */
      const described = !stored.description && scope.description ? { brief: { ...(row.brief as Record<string, unknown>), description: scope.description } } : {};
      const took = await writeOver(orgId, read.cardId, row, { ...described, story_stamp: stamp, quote_stamp: quoteStamp, written_at: writtenAt, brief_supplied_stamp: sup.stamp, asks_stamp: asksNow, ...supCols });
      const now = described.brief ? { ...stored, description: scope.description } : stored;
      return { ok: true, scope: took ? withAsks({ ...now, stamp, writtenAt, ...supNow }, sup.scope, kept) : await readStoredJobScope(orgId, read.cardId), wrote: false };
    }
    /* only a note's addition waits on the quote: the quote's own words are on it already */
    const landed = stored.stamp !== stamp ? newlyAdded(stored, scope) : [];
    const waiting = stillAdded([...sincePricedOf(row), ...(landed.length && (await quoteHasLines(orgId, read.cardId)) ? landed : [])], scope);
    const wrote = await writeOver(orgId, read.cardId, row, { brief: scope, previous_brief: row.brief, since_priced: waiting, story_stamp: stamp, quote_stamp: quoteStamp, written_at: writtenAt, brief_supplied_stamp: sup.stamp, asks_stamp: asksNow, ...supCols });
    if (!wrote) return { ok: true, scope: await readStoredJobScope(orgId, read.cardId), wrote: false };
    return { ok: true, scope: withAsks({ ...scope, stamp, writtenAt, canUndo: true, sincePriced: waiting, ...supNow }, sup.scope, kept), wrote: true };
  }
  const { error } = await supabaseAdmin
    .from("job_scopes")
    .upsert({ org_id: orgId, job_uuid: read.cardId, brief: scope, story_stamp: stamp, quote_stamp: quoteStamp, written_at: writtenAt, brief_supplied_stamp: sup.stamp, asks_stamp: asksNow, ...supCols }, { onConflict: "org_id,job_uuid" });
  if (error) return { ok: false, reason: "The scope couldn't be saved." };
  return { ok: true, scope: withAsks({ ...scope, stamp, writtenAt, canUndo: false, ...supNow }, sup.scope, kept), wrote: true };
}

/** Put the brief back as it was before Tiff's newest change, with no read.
    The stamp stays, so the note that made the change isn't read again; what
    it added goes on the set-aside list, so the next rewrite leaves it out. */
export async function undoJobScope(orgId: string, remoteId: string, who: string | null): Promise<ScopeRefreshResult> {
  const { parentRemoteId: jobUuid } = await resolveJobCard(orgId, remoteId);
  const row = await readRow(orgId, jobUuid);
  const current = row ? scopeOf(row.brief) : null;
  const previous = row ? scopeOf(row.previous_brief) : null;
  if (!row || !current || !previous) return { ok: false, reason: "There's nothing to undo." };

  const timezone = await getSm8Timezone(orgId);
  const on = new Intl.DateTimeFormat("en-AU", { weekday: "short", day: "numeric", month: "short", timeZone: timezone ?? undefined })
    .format(new Date())
    .replace(",", "");
  const said = current.undoSaid || "Took out the last change.";
  const brief = { ...previous, undoSaid: "", updates: [{ on, from: who ?? "", said }, ...previous.updates].slice(0, 4) };
  const setAside = [...setAsideOf(row), { on, said: current.updates[0]?.said ?? said }].slice(-12);
  const writtenAt = new Date().toISOString();
  const wrote = await writeOver(orgId, jobUuid, row, { brief, previous_brief: null, set_aside: setAside, written_at: writtenAt });
  if (!wrote) return { ok: false, reason: "The scope has just changed. Have another look." };
  const kept = keptOf(row.asks);
  return {
    ok: true,
    scope: withAsks({ ...brief, stamp: row.story_stamp, writtenAt, canUndo: false, sincePriced: stillAdded(sincePricedOf(row), brief), supplied: suppliedOf(row.supplied ?? null), suppliedAt: row.supplied_written_at ?? null }, suppliedOf(row.supplied ?? null), kept, asksStamp(kept) !== (row.asks_stamp ?? "")),
    wrote: true,
  };
}

/** Off the quote's rail, priced or left out. It stays in the brief, and asks
    nothing of Tiff. Taken into a version (`into`), it stays on the list with
    that version's number, so the job can say "In version 2" until it's sent. */
export async function takeOffQuoteRail(orgId: string, remoteId: string, taken: readonly string[], into?: number | null): Promise<ScopeRefreshResult> {
  const { parentRemoteId: jobUuid } = await resolveJobCard(orgId, remoteId);
  const row = await readRow(orgId, jobUuid);
  const scope = asScope(row);
  if (!row || !scope) return { ok: false, reason: "There's no scope on this job." };
  const waiting = into ? intoVersion(sincePricedOf(row), taken, into) : withoutAdded(sincePricedOf(row), taken);
  const writtenAt = new Date().toISOString();
  const wrote = await writeOver(orgId, jobUuid, row, { since_priced: waiting, written_at: writtenAt });
  if (!wrote) return { ok: false, reason: "The scope has just changed. Have another look." };
  return { ok: true, scope: { ...scope, writtenAt, sincePriced: stillAdded(waiting, scope) }, wrote: false };
}

/** Change the job's kept asks, apart from the brief, so a brief being
    written meanwhile neither loses the change nor stops it: the brief's next
    read takes an answer (`asks_stamp`). Guarded by `asks_at`, so two people
    at once can't lay one change over the other. */
async function changeAsks(orgId: string, remoteId: string, change: (kept: KeptAsk[]) => KeptAsk[], also: Record<string, unknown> = {}): Promise<ScopeRefreshResult> {
  const { parentRemoteId: jobUuid } = await resolveJobCard(orgId, remoteId);
  const row = await readRow(orgId, jobUuid);
  if (!row || !scopeOf(row.brief)) return { ok: false, reason: "There's no scope on this job." };
  const asks = change(keptOf(row.asks));
  const at = new Date().toISOString();
  const base = supabaseAdmin.from("job_scopes").update({ asks, asks_at: at, ...also }).eq("org_id", orgId).eq("job_uuid", jobUuid);
  const { data, error } = await (row.asks_at ? base.eq("asks_at", row.asks_at) : base.is("asks_at", null)).select("job_uuid");
  if (error || (data as unknown[] | null)?.length !== 1) return { ok: false, reason: "The asks have just changed. Have another look." };
  return { ok: true, scope: await readStoredJobScope(orgId, jobUuid), wrote: false };
}

/** Save an answer to one of the job's asks, or take one back (`answer` null: Undo). */
export async function answerJobAsk(orgId: string, remoteId: string, ask: Pick<JobAsk, "key" | "q" | "who" | "from">, answer: AskAnswer | null): Promise<ScopeRefreshResult> {
  return changeAsks(orgId, remoteId, (kept) => (answer ? withAnswer(kept, ask, answer) : withoutAnswer(kept, ask.key)));
}

/** These asks, asked by email (slice 3): each says when, and to whom. */
export async function markAsked(orgId: string, remoteId: string, asks: readonly Pick<JobAsk, "key" | "q" | "who" | "from">[], asked: AskAsked): Promise<ScopeRefreshResult> {
  return changeAsks(orgId, remoteId, (kept) => withAsked(kept, asks, asked));
}
