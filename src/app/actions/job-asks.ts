"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { supabaseAdmin } from "@/lib/supabase-server";
import { complianceContext, jobIsReal, trimId } from "@/lib/compliance/send";
import { EMAIL_MAX_TO, isEmailAddress } from "@/lib/compliance/papers";
import { staffDisplayNames } from "@/lib/workboard/job-notes-query";
import { emailsByUser } from "@/lib/staff/query";
import { isEmailConfigured, sendEmail } from "@/lib/email/send";
import { askLetter } from "@/lib/email/ask-letter";
import { resolveJobCard } from "@/lib/workboard/all-jobs-query";
import { getSm8Timezone } from "@/lib/workboard/query";
import {
  markAsked,
  readJobAsks,
  readStoredJobScope,
  withQuoteState,
} from "@/lib/workboard/job-scope-server";
import {
  askDraft,
  peopleOfEmails,
  toAskBy,
  whoWord,
  type AskPerson,
} from "@/lib/jobs/job-asks";
import type { JobScopeRead } from "@/lib/jobs/job-scope";

/* ASK THE ARCHITECT (join 3, slice 3; Isaac, 29 November 2026: "Yes, build
   it" to https://claude.ai/artifact/VgSpkqaXqanqa159Az1E7y, board 5, then
   "Filed emails, else typed"). One email of the asks still open for one
   person, drafted here and sent only on Send, the way a job's documents go
   (job-compliance.ts): from the business by name at the verified address,
   replies to the person sending, a quiet copy to them, and the job's diary
   saying what went to whom. Each ask then says when it was asked.

   WHO IT GOES TO. ServiceM8 marks a job's contacts Job, Billing or Property
   Manager, never Architect, so the people on the job's filed emails come
   first (who wrote, and the From, To and Cc of what was forwarded), then the
   job's own contacts, and any address can be typed.

   THE GATE is the documents' own, `workboard_manage`: sending is outward-
   facing. Reading the draft is too, so no one is shown a Send they can't use. */

export type AskEmailDraft = {
  /** who it's for, as the button said it: "the architect" */
  who: string;
  asks: { key: string; q: string; from: string }[];
  people: AskPerson[];
  subject: string;
  message: string;
  /** a letter posted from here can leave: false on a build with no mail key */
  ready: boolean;
};

const CONTACT_ROLE: Record<string, string> = {
  job: "Job contact",
  billing: "Billing contact",
  "property manager": "Property manager",
};

type Ctx = NonNullable<Awaited<ReturnType<typeof complianceContext>>>;
async function jobOf(ctx: Ctx, id: unknown): Promise<string | null> {
  const card = trimId(id);
  if (!card) return null;
  const { parentRemoteId } = await resolveJobCard(ctx.orgId, card);
  return (await jobIsReal(ctx.orgId, parentRemoteId)) ? parentRemoteId : null;
}

/** The email for one person's open asks, drafted, with who it could go to.
    Null for someone who can't send, or nothing left to ask them. */
export async function readAskEmail(
  jobId: string,
  who: string,
): Promise<AskEmailDraft | null> {
  const ctx = await complianceContext();
  if (!ctx?.company) return null;
  const job = await jobOf(ctx, jobId);
  if (!job) return null;
  const group = toAskBy(await readJobAsks(ctx.orgId, job)).find(
    (g) => g.who === who,
  );
  if (!group) return null;

  const [jobRow, emails, contacts, org, names, mine, zone] = await Promise.all([
    supabaseAdmin
      .from("sm8_jobs")
      .select("generated_job_id, job_address")
      .eq("org_id", ctx.orgId)
      .eq("uuid", job)
      .maybeSingle(),
    supabaseAdmin
      .from("email_in_messages")
      .select("received_at, from_address, body, proposal")
      .eq("org_id", ctx.orgId)
      .eq("job_uuid", job)
      .in("state", ["made", "filed"])
      .order("received_at", { ascending: false })
      .limit(20),
    supabaseAdmin
      .from("sm8_job_contacts")
      .select("first, last, email, type")
      .eq("org_id", ctx.orgId)
      .eq("job_uuid", job)
      .eq("active", 1),
    supabaseAdmin
      .from("organizations")
      .select("trading_name")
      .eq("id", ctx.orgId)
      .maybeSingle(),
    staffDisplayNames(ctx.orgId, [ctx.staffId]),
    emailsByUser([ctx.userId]),
    getSm8Timezone(ctx.orgId),
  ]);
  const row = jobRow.data as {
    generated_job_id: string | null;
    job_address: string | null;
  } | null;
  type EmailRow = {
    received_at: string;
    from_address: string | null;
    body: string | null;
    proposal: {
      contact?: { first?: string; last?: string; email?: string };
    } | null;
  };
  const own = [mine.get(ctx.userId) ?? ""].filter(Boolean);
  const people = peopleOfEmails(
    ((emails.data ?? []) as EmailRow[]).map((e) => ({
      at: e.received_at,
      forwarder: e.from_address,
      body: e.body,
      contact: e.proposal?.contact ?? null,
    })),
    own,
    zone ?? undefined,
  );
  /* then the job's own people, one entry per address */
  for (const c of (contacts.data ?? []) as {
    first: string | null;
    last: string | null;
    email: string | null;
    type: string | null;
  }[]) {
    const email = c.email?.trim() ?? "";
    if (
      !isEmailAddress(email) ||
      people.some((p) => p.email.toLowerCase() === email.toLowerCase()) ||
      own.includes(email)
    )
      continue;
    people.push({
      name:
        [c.first, c.last]
          .map((p) => p?.trim())
          .filter(Boolean)
          .join(" ") || null,
      email,
      role: CONTACT_ROLE[(c.type ?? "").trim().toLowerCase()] ?? "Job contact",
    });
  }
  const business =
    (
      (org.data as { trading_name?: string | null } | null)?.trading_name ?? ""
    ).trim() || null;
  const sender = ctx.staffId ? (names.get(ctx.staffId) ?? null) : null;
  const site = (row?.job_address ?? "").split(/\r?\n/)[0]?.trim() || null;
  const draft = askDraft({
    asks: group.asks,
    number: row?.generated_job_id?.trim() || null,
    site,
    sender,
    business,
  });
  return {
    who: whoWord(who),
    asks: group.asks.map((a) => ({ key: a.key, q: a.q, from: a.from })),
    people,
    ...draft,
    ready: isEmailConfigured(),
  };
}

async function appOrigin(): Promise<string> {
  if (process.env.APP_BASE_URL) return process.env.APP_BASE_URL;
  const h = await headers();
  const host = h.get("host");
  const proto = h.get("x-forwarded-proto") ?? "https";
  return host ? `${proto}://${host}` : "http://localhost:3000";
}

export type AskEmailResult =
  { ok: true; scope: JobScopeRead | null } | { ok: false; error: string };

/** Send it: the asks named, to the people named, as written. Only asks still
    open for that person go; each is marked asked once the letter's left. */
export async function sendAskEmail(input: {
  jobId: string;
  who: string;
  keys: string[];
  to: string[];
  subject: string;
  message: string;
}): Promise<AskEmailResult> {
  const ctx = await complianceContext();
  if (!ctx?.company) return { ok: false, error: "You can't email from jobs." };
  const job = await jobOf(ctx, input?.jobId);
  if (!job)
    return { ok: false, error: "That job isn't in ServiceM8's copy any more." };

  const to = [
    ...new Map(
      (Array.isArray(input.to) ? input.to : [])
        .map((a) => String(a ?? "").trim())
        .filter(Boolean)
        .map((a) => [a.toLowerCase(), a] as const),
    ).values(),
  ];
  if (to.length === 0) return { ok: false, error: "Say who it's going to." };
  if (to.length > EMAIL_MAX_TO)
    return {
      ok: false,
      error: `An email goes to ${EMAIL_MAX_TO} people at most.`,
    };
  const bad = to.find((a) => !isEmailAddress(a));
  if (bad) return { ok: false, error: `${bad} isn't an email address.` };
  const subject = String(input.subject ?? "")
    .replace(/[\r\n]+/g, " ")
    .trim()
    .slice(0, 200);
  if (!subject) return { ok: false, error: "Give the email a subject." };
  const message = String(input.message ?? "")
    .slice(0, 5000)
    .trim();
  if (!message) return { ok: false, error: "Write the email." };

  const group = toAskBy(await readJobAsks(ctx.orgId, job)).find(
    (g) => g.who === String(input.who ?? ""),
  );
  const keys = new Set(
    (Array.isArray(input.keys) ? input.keys : []).map(String),
  );
  const asks = (group?.asks ?? []).filter((a) => keys.has(a.key));
  if (asks.length === 0)
    return {
      ok: false,
      error: "Those have been asked or answered since. Have another look.",
    };

  const [org, names, emails, baseUrl] = await Promise.all([
    supabaseAdmin
      .from("organizations")
      .select("trading_name")
      .eq("id", ctx.orgId)
      .maybeSingle(),
    staffDisplayNames(ctx.orgId, [ctx.staffId]),
    emailsByUser([ctx.userId]),
    appOrigin(),
  ]);
  const business =
    (
      (org.data as { trading_name?: string | null } | null)?.trading_name ?? ""
    ).trim() || null;
  const sender = ctx.staffId ? (names.get(ctx.staffId) ?? null) : null;
  const senderEmail = emails.get(ctx.userId) ?? null;
  const res = await sendEmail({
    to,
    subject,
    html: askLetter({ baseUrl, business, sender, message }),
    replyTo: senderEmail ?? undefined,
    bcc:
      senderEmail &&
      !to.some((a) => a.toLowerCase() === senderEmail.toLowerCase())
        ? [senderEmail]
        : undefined,
    fromName: business ? `${business} via HeyTiff` : undefined,
  });
  if (!res.ok) {
    if (res.reason === "unconfigured")
      return {
        ok: false,
        error: "Email isn't set up on this deployment, so nothing was sent.",
      };
    console.error("[job-asks] email failed:", res.detail);
    return {
      ok: false,
      error: "The email didn't send. Try again in a minute.",
    };
  }

  /* the letter has left: the diary and the asks say so, and a failure in
     either is logged rather than reported as a failed send */
  const now = new Date().toISOString();
  const text = `Asked ${whoWord(String(input.who)) || "them"} by email (${to.join(", ")}):\n${asks.map((a, i) => `${i + 1}. ${a.q}`).join("\n")}`;
  const { error: noteErr } = await supabaseAdmin
    .from("workboard_notes")
    .insert({
      org_id: ctx.orgId,
      author_id: ctx.staffId,
      target_kind: "job",
      target_id: job,
      transcript: text,
      source: "text",
      status: "applied",
      applied: { jobNotes: [text] },
      applied_at: now,
    });
  if (noteErr)
    console.error(
      "[job-asks] sent, but the diary note didn't save:",
      noteErr.message,
    );
  const marked = await markAsked(ctx.orgId, job, asks, {
    at: now,
    to: to.join(", "),
    by: sender ?? "",
  });
  if (!marked.ok)
    console.error(
      "[job-asks] sent, but the asks weren't marked asked:",
      marked.reason,
    );
  revalidatePath("/dashboard/jobs");
  return {
    ok: true,
    scope: await withQuoteState(
      ctx.orgId,
      job,
      marked.ok ? marked.scope : await readStoredJobScope(ctx.orgId, job),
    ),
  };
}
