import { supabaseAdmin } from "@/lib/supabase-server";
import { hear } from "./heard";
import { tiffLineOf } from "./tiff-line-plan";

/* TIFF'S LINE UNDER A NOTE, kept and read (lib/mobile/tiff-line-plan says what it is). A note saved from the phone is
   read by Tiff after Saved has gone back (the notes route's after()), alone, as lib/mobile/heard reads a person's
   notes for the wrap-up, and her line is kept on the note's row (workboard_notes.tiff_line). The note itself is never
   touched. Before the column is there (docs/migrations/tiff_line.sql), nothing is kept and every note reads as
   having no line. */

type DbError = { code?: string; message?: string } | null;
const missingColumn = (e: DbError) => e?.code === "42703" || e?.code === "PGRST204";

/** Tiff reads one note just saved and keeps her line on it; a note she heard nothing in keeps none. Never throws. */
export async function keepTiffLine(orgId: string, noteId: string, text: string, at: string): Promise<void> {
  try {
    const line = tiffLineOf(await hear([{ at, text, from: "heytiff" }]));
    if (!line) return;
    const { error } = await supabaseAdmin.from("workboard_notes").update({ tiff_line: line }).eq("org_id", orgId).eq("id", noteId);
    if (error && !missingColumn(error)) console.warn(`[mobile] couldn't keep Tiff's line on note ${noteId}: ${error.message}`);
  } catch (err) {
    console.warn(`[mobile] couldn't read note ${noteId} for Tiff's line: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/** Tiff's line on each of our notes on a job that has one, by the note's id. Empty when none can be read, the column
    not there yet included. */
export async function tiffLinesOn(orgId: string, jobUuid: string): Promise<Map<string, string>> {
  const { data, error } = await supabaseAdmin
    .from("workboard_notes")
    .select("id, tiff_line")
    .eq("org_id", orgId)
    .eq("target_kind", "job")
    .eq("target_id", jobUuid)
    .not("tiff_line", "is", null)
    .order("created_at", { ascending: false })
    .limit(200);
  if (error) {
    if (!missingColumn(error)) console.warn(`[mobile] couldn't read Tiff's lines on job ${jobUuid}: ${error.message}`);
    return new Map();
  }
  return new Map(((data ?? []) as { id: string; tiff_line: string | null }[]).filter((r) => r.tiff_line?.trim()).map((r) => [r.id, r.tiff_line!.trim()]));
}
