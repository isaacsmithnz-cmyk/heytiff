import "server-only";
import { supabaseAdmin } from "@/lib/supabase-server";
import { signOne } from "@/lib/documents/query";
import { shareState, toCheck } from "./rules";
import { badPieces } from "./validate";
import { readSaid, type Read } from "./read";
import type { AllDrawingCard, DrawingCard, DrawingDTO } from "./api";
import type { Piece } from "./types";

/* A JOB'S SHOP DRAWINGS, kept in `shop_drawings` (docs/migrations/shop_drawings.sql):
   read and written with the service role, always inside the caller's workspace and
   on the job named, so an id from another workspace or job reads as not there. */

const COLS = "id, sm8_job_uuid, pieces, note, sketch_document_id, shared_at, shared_state, version, updated_at";
type Row = {
  id: string;
  sm8_job_uuid: string;
  pieces: Piece[];
  note: string;
  sketch_document_id: string | null;
  shared_at: string | null;
  shared_state: string | null;
  version: number;
  updated_at: string;
};
export type Who = { orgId: string; userId: string };
export type Result<T> = { ok: true; value: T } | { ok: false; status: number; error: string; drawing?: DrawingDTO };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (s: unknown): s is string => typeof s === "string" && UUID.test(s);

async function sketchUrl(orgId: string, documentId: string | null): Promise<string | null> {
  if (!documentId) return null;
  const { data } = await supabaseAdmin.from("documents").select("storage_ref").eq("org_id", orgId).eq("id", documentId).maybeSingle();
  return signOne((data as { storage_ref?: string } | null)?.storage_ref ?? null);
}

async function dto(orgId: string, r: Row): Promise<DrawingDTO> {
  return {
    id: r.id,
    jobUuid: r.sm8_job_uuid,
    pieces: Array.isArray(r.pieces) ? r.pieces : [],
    note: r.note ?? "",
    sketchUrl: await sketchUrl(orgId, r.sketch_document_id),
    sharedAt: r.shared_at,
    sharedState: r.shared_state,
    version: r.version,
    updatedAt: r.updated_at,
  };
}

async function readRow(orgId: string, jobUuid: string, id: string): Promise<Row | null> {
  if (!isUuid(id)) return null;
  const { data, error } = await supabaseAdmin.from("shop_drawings").select(COLS).eq("org_id", orgId).eq("sm8_job_uuid", jobUuid).eq("id", id).maybeSingle();
  if (error) throw new Error(`shop_drawings read: ${error.message}`);
  return (data as Row | null) ?? null;
}

export async function listDrawings(orgId: string, jobUuid: string): Promise<DrawingCard[]> {
  const { data, error } = await supabaseAdmin
    .from("shop_drawings")
    .select(COLS)
    .eq("org_id", orgId)
    .eq("sm8_job_uuid", jobUuid)
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) throw new Error(`shop_drawings list: ${error.message}`);
  return ((data ?? []) as Row[]).map(cardOf);
}

const cardOf = (r: Row): DrawingCard => {
  const pieces = Array.isArray(r.pieces) ? r.pieces : [];
  return {
    id: r.id,
    pieceCount: pieces.length,
    toCheck: pieces.reduce((a, pc) => a + toCheck(pc), 0),
    sharedAt: r.shared_at,
    changedSinceShared: !!r.shared_state && r.shared_state !== shareState(pieces, r.note ?? ""),
    updatedAt: r.updated_at,
  };
};
/** The job's street in one line: the address's first line, and its suburb when that line hasn't one. */
export function streetOf(address: string | null, suburb: string | null): string | null {
  const line = (address ?? "").split(/\r?\n|,/)[0]?.replace(/\s+/g, " ").trim() ?? "";
  const city = (suburb ?? "").trim();
  if (!line) return city || null;
  return city && !line.toLowerCase().includes(city.toLowerCase()) ? `${line}, ${city}` : line;
}
/** EVERY JOB'S SHOP DRAWING, for More's Shop drawings (Isaac, 30 November 2026: "add shop drawing button in more to
    view them all in one place like design"): newest first, each with its job's number, client and street from the
    mirror (joined here, as the mirror has no foreign keys), and its first piece to draw small; `q` narrows by job,
    client or street. A drawing whose job has gone from the mirror still shows, with no number. */
export async function listAllDrawings(orgId: string, q = ""): Promise<AllDrawingCard[]> {
  const { data, error } = await supabaseAdmin.from("shop_drawings").select(COLS).eq("org_id", orgId).order("updated_at", { ascending: false }).limit(200);
  if (error) throw new Error(`shop_drawings list all: ${error.message}`);
  const rows = (data ?? []) as Row[];
  if (!rows.length) return [];
  const jobIds = [...new Set(rows.map((r) => r.sm8_job_uuid))];
  const { data: jobs } = await supabaseAdmin.from("sm8_jobs").select("uuid, generated_job_id, company_uuid, job_address, geo_city").eq("org_id", orgId).in("uuid", jobIds);
  type J = { uuid: string; generated_job_id: string | null; company_uuid: string | null; job_address: string | null; geo_city: string | null };
  const jobOf = new Map(((jobs ?? []) as J[]).map((j) => [j.uuid.toLowerCase(), j]));
  const companies = [...new Set(((jobs ?? []) as J[]).map((j) => j.company_uuid).filter((c): c is string => !!c))];
  const { data: names } = companies.length ? await supabaseAdmin.from("sm8_companies").select("uuid, name").eq("org_id", orgId).in("uuid", companies) : { data: [] };
  const nameOf = new Map(((names ?? []) as { uuid: string; name: string | null }[]).map((c) => [c.uuid, c.name]));
  const want = q.trim().toLowerCase();
  return rows
    .map((r) => {
      const j = jobOf.get(r.sm8_job_uuid.toLowerCase());
      const pieces = Array.isArray(r.pieces) ? r.pieces : [];
      return {
        ...cardOf(r),
        jobUuid: r.sm8_job_uuid,
        jobNumber: j?.generated_job_id ?? null,
        client: (j?.company_uuid ? nameOf.get(j.company_uuid) : null)?.trim() || null,
        street: j ? streetOf(j.job_address, j.geo_city) : null,
        first: pieces[0] ?? null,
      };
    })
    .filter((c) => !want || [c.jobNumber, c.client, c.street].some((s) => (s ?? "").toLowerCase().includes(want)));
}

export async function readDrawing(orgId: string, jobUuid: string, id: string): Promise<DrawingDTO | null> {
  const r = await readRow(orgId, jobUuid, id);
  return r ? dto(orgId, r) : null;
}

/** Makes a drawing with the id the phone minted; a retry of the same id hands back the one already made. */
export async function createDrawing(who: Who, jobUuid: string, id: string, sketchDocumentId: string | null): Promise<Result<DrawingDTO>> {
  if (!isUuid(id)) return { ok: false, status: 400, error: "The drawing needs an id." };
  if (sketchDocumentId !== null && !isUuid(sketchDocumentId)) return { ok: false, status: 400, error: "That sketch isn't a photo here." };
  const { data: job } = await supabaseAdmin.from("sm8_jobs").select("uuid").eq("org_id", who.orgId).eq("uuid", jobUuid).maybeSingle();
  if (!job) return { ok: false, status: 404, error: "That job isn't here." };
  if (sketchDocumentId) {
    const { data: doc } = await supabaseAdmin.from("documents").select("id").eq("org_id", who.orgId).eq("id", sketchDocumentId).maybeSingle();
    if (!doc) return { ok: false, status: 400, error: "That sketch isn't a photo here." };
  }
  const already = await readRow(who.orgId, jobUuid, id);
  if (already) return { ok: true, value: await dto(who.orgId, already) };
  const { data, error } = await supabaseAdmin
    .from("shop_drawings")
    .insert({ id, org_id: who.orgId, sm8_job_uuid: jobUuid, sketch_document_id: sketchDocumentId, created_by: who.userId })
    .select(COLS)
    .single();
  if (error) {
    /* the same id made a moment ago by a retry that crossed this one */
    const again = await readRow(who.orgId, jobUuid, id);
    if (again) return { ok: true, value: await dto(who.orgId, again) };
    throw new Error(`shop_drawings insert: ${error.message}`);
  }
  return { ok: true, value: await dto(who.orgId, data as Row) };
}

/** Saves the whole drawing when `version` is the one stored; otherwise 409 with what is stored. */
export async function saveDrawing(orgId: string, jobUuid: string, id: string, input: { pieces: unknown; note: unknown; version: unknown }): Promise<Result<DrawingDTO>> {
  const bad = badPieces(input.pieces);
  if (bad) return { ok: false, status: 400, error: bad };
  if (typeof input.note !== "string" || input.note.length > 1000) return { ok: false, status: 400, error: "The note is too long." };
  if (!Number.isInteger(input.version)) return { ok: false, status: 400, error: "Which version?" };
  const r = await readRow(orgId, jobUuid, id);
  if (!r) return { ok: false, status: 404, error: "That drawing isn't here." };
  if (r.version !== input.version) return { ok: false, status: 409, error: "Someone else saved this first.", drawing: await dto(orgId, r) };
  const { data, error } = await supabaseAdmin
    .from("shop_drawings")
    .update({ pieces: input.pieces, note: input.note.trim(), version: r.version + 1, updated_at: new Date().toISOString() })
    .eq("org_id", orgId)
    .eq("id", id)
    .eq("version", r.version)
    .select(COLS)
    .maybeSingle();
  if (error) throw new Error(`shop_drawings save: ${error.message}`);
  if (!data) {
    const now = await readRow(orgId, jobUuid, id);
    return { ok: false, status: 409, error: "Someone else saved this first.", drawing: now ? await dto(orgId, now) : undefined };
  }
  return { ok: true, value: await dto(orgId, data as Row) };
}

/** Marks it shared now, keeping the drawing as it is so a later change can be told. */
export async function markShared(orgId: string, jobUuid: string, id: string): Promise<Result<DrawingDTO>> {
  const r = await readRow(orgId, jobUuid, id);
  if (!r) return { ok: false, status: 404, error: "That drawing isn't here." };
  const { data, error } = await supabaseAdmin
    .from("shop_drawings")
    .update({ shared_at: new Date().toISOString(), shared_state: shareState(Array.isArray(r.pieces) ? r.pieces : [], r.note ?? "") })
    .eq("org_id", orgId)
    .eq("id", id)
    .select(COLS)
    .single();
  if (error) throw new Error(`shop_drawings shared: ${error.message}`);
  return { ok: true, value: await dto(orgId, data as Row) };
}

export async function deleteDrawing(orgId: string, jobUuid: string, id: string): Promise<boolean> {
  if (!isUuid(id)) return false;
  const { data, error } = await supabaseAdmin.from("shop_drawings").delete().eq("org_id", orgId).eq("sm8_job_uuid", jobUuid).eq("id", id).select("id");
  if (error) throw new Error(`shop_drawings delete: ${error.message}`);
  return (data ?? []).length > 0;
}

/** A drawing started from a photo, filled with what Tiff reads off it (Isaac, 30 November 2026: "Build sketch to
    drawings"). Only a drawing with no pieces yet is read, so a second press or a retry never reads over what a
    person has drawn, and the save is the same version check as any other. `read` is read-server's readSketch. */
export async function fillFromSketch(
  orgId: string,
  jobUuid: string,
  id: string,
  fetch: (orgId: string, documentId: string) => Promise<Buffer | null>,
  read: (bytes: Buffer) => Promise<Read>,
): Promise<Result<{ drawing: DrawingDTO; said: string }>> {
  const r = await readRow(orgId, jobUuid, id);
  if (!r) return { ok: false, status: 404, error: "That drawing isn't here." };
  if (!r.sketch_document_id) return { ok: false, status: 400, error: "This drawing has no sketch to read." };
  if (Array.isArray(r.pieces) && r.pieces.length) return { ok: false, status: 409, error: "It has pieces already.", drawing: await dto(orgId, r) };
  const bytes = await fetch(orgId, r.sketch_document_id);
  if (!bytes) return { ok: false, status: 400, error: "The sketch's photo isn't there any more." };
  const got = await read(bytes);
  if (!got.ok) return { ok: false, status: 422, error: got.why };
  const { data, error } = await supabaseAdmin
    .from("shop_drawings")
    .update({ pieces: got.pieces, note: r.note || got.note, version: r.version + 1, updated_at: new Date().toISOString() })
    .eq("org_id", orgId)
    .eq("id", id)
    .eq("version", r.version)
    .select(COLS)
    .maybeSingle();
  if (error) throw new Error(`shop_drawings read: ${error.message}`);
  if (!data) {
    const now = await readRow(orgId, jobUuid, id);
    return { ok: false, status: 409, error: "Someone else saved this first.", drawing: now ? await dto(orgId, now) : undefined };
  }
  return { ok: true, value: { drawing: await dto(orgId, data as Row), said: readSaid(got) } };
}
