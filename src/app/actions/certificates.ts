"use server";

import { meteredClient } from "@/lib/ai/client";
import Anthropic from "@anthropic-ai/sdk";
import { revalidatePath } from "next/cache";
import { supabaseAdmin } from "@/lib/supabase-server";
import { can, getDbRole, requireOrg } from "@/lib/permissions-server";
import { hasMinRole } from "@/lib/roles-shared";
import { staffIdFor } from "@/lib/workboard/projects-query";
import { todayInAu } from "@/lib/au-dates";
import { DOCUMENTS_BUCKET, signOne } from "@/lib/documents/query";
import { refIsOrgs } from "@/lib/documents/files";
import { signatureSvg } from "@/lib/swms/input";
import { ownerName } from "@/lib/swms/query";
import { CERT_LIBRARY_VERSION, SHOWN, type CertAnswers } from "@/lib/certs/mechanical";
import { stateFromGeo, type AuState } from "@/lib/swms/library";
import { normaliseCertAnswers } from "@/lib/certs/input";
import { readQuote, suggestBuilding, type BuildingGuess, type QuoteReading } from "@/lib/certs/quote";
import { quoteHasEquipment, readingFromQuote, withSerials, type UnitSerial } from "@/lib/certs/from-quote";
import { acceptedOptions } from "@/lib/quotes/proposal";
import { readJobQuote } from "@/lib/quotes/lines-job-server";
import { CERT_EMAIL_PROMPT, CERT_LIST_PROMPT, CERT_LIST_SCHEMA, parseListReading, type ListReading } from "@/lib/certs/list-reader";
import { CERT_DESCRIPTION_PROMPT, CERT_DESCRIPTION_SCHEMA, mergeDescriptionReading } from "@/lib/certs/description-reader";
import {
  certApproval,
  listJobCerts,
  loadCertJob,
  loadSignatory,
  type CertJob,
  type CertSummary,
  type Signatory,
} from "@/lib/certs/query";

/* WRITING A CERTIFICATE — everything but the issue itself, which prints a PDF
   and so lives in a route handler with room for Chromium
   (app/api/certificates/issue).

   THE GATES (docs/certificates-plan.md, Gates):
     opening the wizard        `workboard` — anyone who can open the job card
     issuing                   `workboard` AND their own current ARC licence
                               and contractor licence (checked at issue)
     approving the wording     the owner, as for the SWMS library
     your own signature        being a signed-in member: it is your own mark
     deleting a certificate    `workboard_manage`, or whoever signed its
                               latest version

   Server Functions are reachable by direct POST, so every one re-checks for
   itself, and every id from a browser is re-resolved in this org. Nothing here
   throws: the wizard says what went wrong in words. */

const trim = (v: unknown, max = 80) => String(v ?? "").trim().slice(0, max);

export type CertWizardContext = {
  job: CertJob;
  /** The business's own state (Admin → Organisation): the certificate's
      state when the job's address doesn't name one. */
  orgState: AuState | null;
  reading: QuoteReading;
  /** Where the equipment came from: the accepted quote's equipment rows, or
      (for a job quoted before HeyTiff's quote builder) its description. */
  equipmentFrom: "quote" | "description";
  /** A quote with several options and none marked accepted: how many, so the
      wizard can say to mark one. 0 otherwise. */
  quoteToMark: number;
  building: BuildingGuess;
  today: string;
  signatory: Signatory | null;
  approved: boolean;
  canApprove: boolean;
  ownerName: string | null;
  /** The job's files Tiff can read, for picking the certifier's list. */
  files: CertListFile[];
};

/** A PDF or photo uploaded on the Documents face, or a PDF brought across
    from ServiceM8 (where an email filed on the job from its Inbox leaves its
    attachments). */
export type CertListFile = { id: string; name: string; fromSm8: boolean };

const LIST_MEDIA = ["application/pdf", "image/jpeg", "image/png", "image/webp", "image/gif"];

/** The job's readable files, newest first. ServiceM8's arrive as the card
    brings them across, so a file filed there a minute ago may need a look
    again (certListFiles). */
async function readableFiles(orgId: string, jobUuid: string): Promise<CertListFile[]> {
  const { data } = await supabaseAdmin
    .from("documents")
    .select("id, file_name, kind")
    .eq("org_id", orgId)
    .eq("sm8_job_uuid", jobUuid)
    .in("mime_type", LIST_MEDIA)
    /* ServiceM8's own files are mostly site photos: only its PDFs are offered.
       A photo of a list is one somebody uploaded here on purpose. */
    .or("kind.eq.job_document,and(kind.eq.job_file,mime_type.eq.application/pdf)")
    .not("uploaded_at", "is", null)
    .order("uploaded_at", { ascending: false })
    .limit(60);
  return ((data ?? []) as { id: string; file_name: string | null; kind: string }[]).map((f) => ({
    id: f.id,
    name: f.file_name?.trim() || "Untitled file",
    fromSm8: f.kind === "job_file",
  }));
}

/** The job's readable files again, after an upload or a look again. */
export async function certListFiles(jobUuid: string): Promise<CertListFile[] | null> {
  try {
    const { orgId } = await requireOrg("workboard");
    const uuid = trim(jobUuid);
    return uuid ? await readableFiles(orgId, uuid) : null;
  } catch {
    return null;
  }
}

/** The serials read off the job's units' rating plates, with the unit each
    is for (job_tasks). */
async function unitSerials(orgId: string, jobUuid: string): Promise<UnitSerial[]> {
  const { data } = await supabaseAdmin
    .from("job_tasks")
    .select("unit, serial, model_read")
    .eq("org_id", orgId)
    .eq("sm8_job_uuid", jobUuid)
    .eq("kind", "unit")
    .not("serial", "is", null)
    .order("sort", { ascending: true });
  type Row = { unit: { role?: string; option?: number; system?: number; room?: string; model?: string } | null; serial: string | null; model_read: string | null };
  return ((data ?? []) as Row[])
    .filter((r) => r.unit && r.serial)
    .map((r) => ({
      role: r.unit!.role === "outdoor" || r.unit!.role === "fan" ? r.unit!.role : "indoor",
      option: typeof r.unit!.option === "number" ? r.unit!.option : null,
      system: typeof r.unit!.system === "number" ? r.unit!.system : null,
      room: r.unit!.room ?? "",
      model: r.unit!.model ?? "",
      modelRead: r.model_read,
      serial: r.serial!,
    }));
}

/** Everything the wizard opens on. Null for a job this workspace doesn't hold. */
export async function certWizardContext(jobUuid: string): Promise<CertWizardContext | null> {
  let orgId: string;
  let userId: string;
  try {
    ({ orgId, userId } = await requireOrg("workboard"));
  } catch {
    return null;
  }
  const uuid = trim(jobUuid);
  if (!uuid) return null;
  const today = todayInAu();
  const [job, signatory, approval, role, owner, files, quote, org] = await Promise.all([
    loadCertJob(orgId, uuid),
    staffIdFor(orgId, userId).then((id) => (id ? loadSignatory(orgId, id, today) : null)),
    certApproval(orgId),
    getDbRole(),
    ownerName(orgId),
    readableFiles(orgId, uuid),
    readJobQuote(orgId, uuid).catch(() => null),
    supabaseAdmin.from("organizations").select("state").eq("id", orgId).maybeSingle(),
  ]);
  if (!job) return null;
  /* THE ACCEPTED QUOTE FIRST: its equipment rows are the job's equipment,
     one for one. A job quoted before the quote builder has only its
     description, read as well as free text allows. */
  const accepted = quote ? acceptedOptions(quote.draft) : [];
  const fromQuote = quoteHasEquipment(accepted);
  /* and each unit's serial, read off its rating plate on the job's
     Installation */
  const reading = fromQuote ? withSerials(readingFromQuote(accepted), await unitSerials(orgId, uuid), accepted) : readQuote(job.description);
  return {
    job,
    reading,
    equipmentFrom: fromQuote ? "quote" : "description",
    quoteToMark: quote && accepted.length === 0 && quote.draft.options.length > 1 ? quote.draft.options.length : 0,
    building: suggestBuilding(job.address),
    today,
    signatory,
    approved: approval !== null,
    canApprove: hasMinRole(role, "owner"),
    ownerName: owner,
    orgState: stateFromGeo((org.data as { state?: string | null } | null)?.state ?? null),
    files,
  };
}

/** A version's answers, for a reissue to start from: read back through the
    same normaliser the issue uses, so a version saved before a field
    existed starts with that field asked, as the issue will ask it. */
export async function certPrevious(
  versionId: string
): Promise<{ certificateId: string; version: number; answers: CertAnswers } | null> {
  try {
    const { orgId } = await requireOrg("workboard");
    const { data } = await supabaseAdmin
      .from("certificate_versions")
      .select("certificate_id, version, answers")
      .eq("org_id", orgId)
      .eq("id", trim(versionId))
      .maybeSingle();
    const v = data as { certificate_id: string; version: number; answers: unknown } | null;
    return v ? { certificateId: v.certificate_id, version: v.version, answers: normaliseCertAnswers(v.answers) } : null;
  } catch {
    return null;
  }
}

/** The job's certificates at their latest versions, for the Documents face,
    each saying whether this viewer may delete it. */
export async function listCertificatesForJob(jobUuid: string): Promise<CertSummary[] | null> {
  try {
    const { orgId, userId } = await requireOrg("workboard");
    const [list, manage, staffId] = await Promise.all([listJobCerts(orgId, trim(jobUuid)), can("workboard_manage"), staffIdFor(orgId, userId)]);
    return list.map((c) => ({ ...c, mayDelete: manage || (!!staffId && c.issuedById === staffId) }));
  } catch {
    return null;
  }
}

export type CertResult = { ok: true } | { ok: false; error: string };

/** The owner adopts the wording at this library version. */
export async function approveCertWording(): Promise<CertResult> {
  let orgId: string;
  let userId: string;
  try {
    ({ orgId, userId } = await requireOrg());
  } catch {
    return { ok: false, error: "Sign in to approve the wording." };
  }
  if (!hasMinRole(await getDbRole(), "owner")) return { ok: false, error: "Only the owner approves the certificate wording." };
  const staffId = await staffIdFor(orgId, userId);
  if (!staffId) return { ok: false, error: "Your staff card is missing, so the approval can't be put in your name." };
  const { error } = await supabaseAdmin.from("cert_template_approvals").insert({
    org_id: orgId,
    type: "mechanical",
    library_version: CERT_LIBRARY_VERSION,
    approved_by_staff_id: staffId,
    /* the statements as the owner read them, so the next version can say what changed */
    wording: SHOWN,
  });
  /* approved twice at once: the unique index kept one, and it is approved */
  if (error && (error as { code?: string }).code !== "23505") return { ok: false, error: "Couldn't save the approval." };
  revalidatePath("/dashboard/admin/templates");
  revalidatePath("/dashboard/admin/templates/certificate");
  return { ok: true };
}

/* ── your own signature ────────────────────────────────────────────────── */

/** Your signature, as stored; null until you draw one. */
export async function mySignature(): Promise<string | null> {
  try {
    const { orgId, userId } = await requireOrg();
    const staffId = await staffIdFor(orgId, userId);
    if (!staffId) return null;
    const { data } = await supabaseAdmin
      .from("staff_signatures")
      .select("signature_svg")
      .eq("org_id", orgId)
      .eq("staff_profile_id", staffId)
      .maybeSingle();
    return (data as { signature_svg?: string } | null)?.signature_svg ?? null;
  } catch {
    return null;
  }
}

export type SignatureResult = { ok: true; svg: string } | { ok: false; error: string };

/** Draw or redraw your own signature. Only ever your own: a signature is the
    person's mark, so nobody can set one on somebody else's card. */
export async function saveMySignature(pathData: string): Promise<SignatureResult> {
  let orgId: string;
  let userId: string;
  try {
    ({ orgId, userId } = await requireOrg());
  } catch {
    return { ok: false, error: "Sign in to save your signature." };
  }
  const svg = signatureSvg(pathData);
  if (!svg) return { ok: false, error: "Draw your signature in the box first." };
  const staffId = await staffIdFor(orgId, userId);
  if (!staffId) return { ok: false, error: "Your staff card is missing, so there's nowhere to keep it." };
  const { error } = await supabaseAdmin
    .from("staff_signatures")
    .upsert({ staff_profile_id: staffId, org_id: orgId, signature_svg: svg, set_at: new Date().toISOString() }, { onConflict: "staff_profile_id" });
  if (error) return { ok: false, error: "Couldn't save your signature." };
  return { ok: true, svg };
}

/* ── the certifier's list, read by Tiff ────────────────────────────────── */

const MODEL = "claude-opus-5-5";
/* If the model declines on policy grounds, the API re-runs the same request
   on this one inside the same call, as the proposal writer does. */
const FALLBACK_MODEL = "claude-opus-4-8";
const IMAGE_MEDIA = ["image/jpeg", "image/png", "image/webp", "image/gif"] as const;
type ImageMedia = (typeof IMAGE_MEDIA)[number];

export type ReadListResult = ({ ok: true } & ListReading) | { ok: false; error: string };

function reasonFor(err: unknown): string {
  if (err instanceof Anthropic.AuthenticationError) return "Tiff is offline — API key rejected.";
  if (err instanceof Anthropic.RateLimitError) return "Tiff is busy — try again in a minute.";
  if (err instanceof Anthropic.APIConnectionError) return "Couldn't reach Tiff — check the connection.";
  if (err instanceof Anthropic.APIError) return "Tiff hit an API error — try again.";
  return "Tiff couldn't read that.";
}

/** Read a file on the job that says what the certificate must cover. Tiff
    only reads: the person checks every line before any of it is used. */
export async function readCertifierList(jobUuid: string, documentId: string): Promise<ReadListResult> {
  let orgId: string;
  try {
    ({ orgId } = await requireOrg("workboard"));
  } catch {
    return { ok: false, error: "You can't read documents on jobs." };
  }
  if (!process.env.ANTHROPIC_API_KEY) return { ok: false, error: "Tiff isn't set up on this deployment." };
  const { data } = await supabaseAdmin
    .from("documents")
    .select("storage_ref, mime_type, size_bytes")
    .eq("org_id", orgId)
    .eq("id", trim(documentId))
    .eq("sm8_job_uuid", trim(jobUuid))
    .not("uploaded_at", "is", null)
    .maybeSingle();
  const doc = data as { storage_ref: string; mime_type: string | null; size_bytes: number | null } | null;
  if (!doc || !refIsOrgs(doc.storage_ref, orgId)) return { ok: false, error: "That file isn't on this job any more." };
  const media = (doc.mime_type ?? "").toLowerCase();
  const isPdf = media === "application/pdf";
  if (!isPdf && !IMAGE_MEDIA.includes(media as ImageMedia)) return { ok: false, error: "Tiff reads a PDF or a photo." };
  if ((doc.size_bytes ?? 0) > 10_000_000) return { ok: false, error: "That file is too large to read." };

  const { data: blob, error } = await supabaseAdmin.storage.from(DOCUMENTS_BUCKET).download(doc.storage_ref);
  if (error || !blob) return { ok: false, error: "Couldn't open that file. Try again." };
  const base64 = Buffer.from(await blob.arrayBuffer()).toString("base64");

  return askTiff([
    isPdf
      ? { type: "document" as const, source: { type: "base64" as const, media_type: "application/pdf" as const, data: base64 } }
      : { type: "image" as const, source: { type: "base64" as const, media_type: media as ImageMedia, data: base64 } },
    { type: "text", text: CERT_LIST_PROMPT },
  ]);
}

/** The most of an email Tiff is handed: a long thread is mostly quoted
    replies, and the request is near the top. */
const EMAIL_MAX = 30_000;

/** Read text pasted in, usually an email, for when what the certificate
    must cover is in someone's own words rather than an attached file. */
export async function readCertifierEmail(jobUuid: string, text: string): Promise<ReadListResult> {
  try {
    await requireOrg("workboard");
  } catch {
    return { ok: false, error: "You can't read documents on jobs." };
  }
  if (!trim(jobUuid)) return { ok: false, error: "This certificate doesn't know its job." };
  const email = String(text ?? "").trim().slice(0, EMAIL_MAX);
  if (email.length < 3) return { ok: false, error: "Type or paste what was asked for first." };
  if (!process.env.ANTHROPIC_API_KEY) return { ok: false, error: "Tiff isn't set up on this deployment." };
  return askTiff([
    { type: "text", text: `<email>\n${email.replace(/<\/?email>/gi, "")}\n</email>` },
    { type: "text", text: CERT_EMAIL_PROMPT },
  ]);
}

type ListContent = Anthropic.Beta.Messages.BetaContentBlockParam[];

/** One reading, of a file or an email: what is on it, in the list's shape. */
async function askTiff(content: ListContent): Promise<ReadListResult> {
  try {
    const client = meteredClient("certificate", { cheapFirst: true });
    const response = await client.beta.messages.create({
      model: MODEL,
      max_tokens: 16000,
      betas: ["server-side-fallback-2026-06-01"],
      fallbacks: [{ model: FALLBACK_MODEL }],
      /* low, set rather than left to the default: this is copying lines off a
         page, not reasoning about them; the matching is done by rule */
      output_config: { effort: "low", format: { type: "json_schema", schema: CERT_LIST_SCHEMA } },
      messages: [{ role: "user", content }],
    });
    if (response.stop_reason === "refusal") return { ok: false, error: "Tiff declined to read this." };
    if (response.stop_reason === "max_tokens") return { ok: false, error: "That's too long to read in one go." };
    /* THE LAST text block: when the fallback model takes over, the first
       model's partial answer can stand ahead of the full one */
    const block = [...response.content].reverse().find((b) => b.type === "text");
    if (!block || block.type !== "text") return { ok: false, error: "Tiff found nothing to read. Try again." };
    return { ok: true, ...parseListReading(JSON.parse(block.text)) };
  } catch (err) {
    return { ok: false, error: reasonFor(err) };
  }
}

/* ── the job's description, read by Tiff ───────────────────────────────── */

export type ReadDescriptionResult = { ok: true; reading: QuoteReading } | { ok: false };

/** The most of a description Tiff is handed: a quote's equipment is near the top. */
const DESCRIPTION_MAX = 20_000;

/** The equipment in the job's description, read by Tiff and laid beside the
    rule reader's draft (lib/certs/description-reader). The wizard opens on
    the rule reader's draft and swaps this in while nothing has been changed;
    a failed read leaves that draft as it is, so it says nothing. */
export async function readJobDescription(jobUuid: string): Promise<ReadDescriptionResult> {
  let orgId: string;
  try {
    ({ orgId } = await requireOrg("workboard"));
  } catch {
    return { ok: false };
  }
  if (!process.env.ANTHROPIC_API_KEY) return { ok: false };
  const job = await loadCertJob(orgId, trim(jobUuid)).catch(() => null);
  const text = (job?.description ?? "").trim().slice(0, DESCRIPTION_MAX);
  if (!text) return { ok: false };
  try {
    const client = meteredClient("certificate", { cheapFirst: true });
    const response = await client.beta.messages.create({
      model: MODEL,
      max_tokens: 16000,
      betas: ["server-side-fallback-2026-06-01"],
      fallbacks: [{ model: FALLBACK_MODEL }],
      /* medium, as compared: which outdoor runs which indoor, and what a
         line settles, is reading, not copying */
      output_config: { effort: "medium", format: { type: "json_schema", schema: CERT_DESCRIPTION_SCHEMA } },
      messages: [
        {
          role: "user",
          content: [
            { type: "text", text: `<description>\n${text.replace(/<\/?description>/gi, "")}\n</description>` },
            { type: "text", text: CERT_DESCRIPTION_PROMPT },
          ],
        },
      ],
    });
    if (response.stop_reason !== "end_turn") return { ok: false };
    const block = [...response.content].reverse().find((b) => b.type === "text");
    if (!block || block.type !== "text") return { ok: false };
    return { ok: true, reading: mergeDescriptionReading(JSON.parse(block.text), readQuote(text)) };
  } catch {
    return { ok: false };
  }
}

/** A short-lived link to a version's PDF, for Download and the share sheet. */
export async function certificatePdfUrl(versionId: string): Promise<string | null> {
  try {
    const { orgId } = await requireOrg("workboard");
    const { data: v } = await supabaseAdmin
      .from("certificate_versions")
      .select("document_id")
      .eq("org_id", orgId)
      .eq("id", trim(versionId))
      .maybeSingle();
    const documentId = (v as { document_id: string | null } | null)?.document_id;
    if (!documentId) return null;
    const { data } = await supabaseAdmin
      .from("documents")
      .select("storage_ref")
      .eq("org_id", orgId)
      .eq("id", documentId)
      .not("uploaded_at", "is", null)
      .maybeSingle();
    const ref = (data as { storage_ref: string } | null)?.storage_ref;
    if (!ref || !refIsOrgs(ref, orgId)) return null;
    return await signOne(ref, 600);
  } catch {
    return null;
  }
}

/* DELETING A CERTIFICATE — every version, and every PDF it filed on the job
   (Isaac, 2026-10-05: "need to be able to delete certs too"). A certificate
   is signed paper, so not everyone who can open the card may take it back:
   a manager (`workboard_manage`), or whoever signed its latest version.

   The certifier's list it was read from is left on the job: that file was
   put there by somebody, not made by the certificate. A copy already sent to
   ServiceM8 or emailed stays where it went; nothing here can reach it. */
export async function deleteCertificate(certificateId: string): Promise<CertResult> {
  let orgId: string;
  let userId: string;
  try {
    ({ orgId, userId } = await requireOrg("workboard"));
  } catch {
    return { ok: false, error: "You can't delete certificates." };
  }
  const id = trim(certificateId);
  if (!id) return { ok: false, error: "That certificate is already gone." };

  const { data: cert } = await supabaseAdmin.from("certificates").select("id").eq("org_id", orgId).eq("id", id).maybeSingle();
  if (!cert) return { ok: false, error: "That certificate is already gone." };
  const { data } = await supabaseAdmin
    .from("certificate_versions")
    .select("version, document_id, issued_by_staff_id")
    .eq("org_id", orgId)
    .eq("certificate_id", id)
    .order("version", { ascending: false });
  const versions = (data ?? []) as { version: number; document_id: string | null; issued_by_staff_id: string }[];

  const [manage, staffId] = await Promise.all([can("workboard_manage"), staffIdFor(orgId, userId)]);
  const signedLatest = !!staffId && versions[0]?.issued_by_staff_id === staffId;
  if (!manage && !signedLatest) return { ok: false, error: "Only a manager, or whoever signed it, can delete this certificate." };

  /* the PDFs it filed, as they are now: only our own job documents */
  const docIds = versions.map((v) => v.document_id).filter((d): d is string => !!d);
  const { data: docs } = docIds.length
    ? await supabaseAdmin.from("documents").select("id, kind, storage_ref").eq("org_id", orgId).in("id", docIds)
    : { data: [] };
  const files = ((docs ?? []) as { id: string; kind: string; storage_ref: string }[]).filter(
    (d) => d.kind === "job_document" && refIsOrgs(String(d.storage_ref), orgId)
  );

  /* the certificate first (its versions go with it): a PDF left behind by a
     failed clean-up is a file on the job someone can remove, where a
     certificate whose PDF went first would point at nothing */
  const { error } = await supabaseAdmin.from("certificates").delete().eq("org_id", orgId).eq("id", id);
  if (error) return { ok: false, error: "Couldn't delete the certificate. Try again." };
  if (files.length > 0) {
    await supabaseAdmin.storage.from(DOCUMENTS_BUCKET).remove(files.map((f) => String(f.storage_ref)));
    const { error: gone } = await supabaseAdmin.from("documents").delete().eq("org_id", orgId).in("id", files.map((f) => f.id));
    if (gone) return { ok: false, error: "The certificate is deleted, but its PDF is still on the job. Remove it from Files." };
  }
  return { ok: true };
}
