import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import sharp from "sharp";
import { meteredClient } from "@/lib/ai/client";
import { supabaseAdmin } from "@/lib/supabase-server";
import { DOCUMENTS_BUCKET } from "@/lib/documents/query";
import { READ_PROMPT, READ_SCHEMA, UNREADABLE, piecesFromRead, type Read } from "./read";

/* THE SKETCH, READ BY TIFF (Isaac, 30 November 2026: "Build sketch to drawings"). One call a photo: what is asked
   and what is believed of the answer are read.ts's; this fetches the photo, turns it the way it was taken, shrinks
   it to what the model reads well and asks.

   Opus, as the plan reader: a size pencilled on cardboard is read, not copied off a page, and Sonnet missed notes
   on plans (19 October). Medium effort: the sketch is one photo, and a reading is checked by a person before it's
   made. A photo is read at 1568 across, as the plan reader reads one, and given up on at two minutes. */

export const READ_MODEL = "claude-opus-5-5";
const EDGE = 1568;
const WAIT = { timeout: 120_000, maxRetries: 1 };

const IMAGE = new Set(["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif", "image/avif", "image/gif"]);

/** The sketch's photo, as the model takes it: turned upright, at most 1568 on its long side, a JPEG. */
export async function sketchImage(bytes: Buffer): Promise<Buffer> {
  return sharp(bytes).rotate().resize(EDGE, EDGE, { fit: "inside", withoutEnlargement: true }).flatten({ background: "#ffffff" }).jpeg({ quality: 85 }).toBuffer();
}

/** The photo a drawing was started from, from the job's documents; null when it's gone or isn't a photo. */
export async function fetchSketch(orgId: string, documentId: string): Promise<Buffer | null> {
  const { data } = await supabaseAdmin.from("documents").select("storage_ref, mime_type").eq("org_id", orgId).eq("id", documentId).maybeSingle();
  const doc = data as { storage_ref?: string | null; mime_type?: string | null } | null;
  if (!doc?.storage_ref || (doc.mime_type && !IMAGE.has(doc.mime_type))) return null;
  const { data: file, error } = await supabaseAdmin.storage.from(DOCUMENTS_BUCKET).download(doc.storage_ref);
  if (error || !file) return null;
  return Buffer.from(await file.arrayBuffer());
}

function reasonFor(err: unknown): string {
  if (err instanceof SyntaxError) return `${UNREADABLE} Try again.`;
  if (err instanceof Anthropic.RateLimitError) return "Tiff is busy. Try again in a minute.";
  if (err instanceof Anthropic.APIConnectionError) return "Tiff couldn't be reached. Try again.";
  return `${UNREADABLE} Try again.`;
}

/** What Tiff reads off the photo (`model` for a side-by-side test of the drawing pack's sketches only): pieces every save takes, or why there are none. */
export async function readSketch(bytes: Buffer, client: Anthropic = meteredClient("shop-drawing-read"), model: string = READ_MODEL): Promise<Read> {
  let image: Buffer;
  try {
    image = await sketchImage(bytes);
  } catch {
    return { ok: false, why: "That photo couldn't be opened." };
  }
  try {
    const msg = await client.messages.create(
      {
        model,
        max_tokens: 16000,
        output_config: { effort: "medium", format: { type: "json_schema", schema: READ_SCHEMA } },
        /* the photo before the ask: the sketch is looked at, then what to take off it */
        messages: [{ role: "user", content: [{ type: "image", source: { type: "base64", media_type: "image/jpeg", data: image.toString("base64") } }, { type: "text", text: READ_PROMPT }] }],
      } as Anthropic.MessageCreateParamsNonStreaming,
      WAIT,
    );
    if (msg.stop_reason === "refusal") return { ok: false, why: "Tiff declined to read this photo." };
    if (msg.stop_reason === "max_tokens") return { ok: false, why: "There's too much on that sketch to read in one go." };
    const block = [...msg.content].reverse().find((b) => b.type === "text");
    if (!block || block.type !== "text") return { ok: false, why: `${UNREADABLE} Try again.` };
    return piecesFromRead(JSON.parse(block.text));
  } catch (err) {
    console.error("[shop-drawing] reading a sketch failed:", err instanceof Error ? err.message : err);
    return { ok: false, why: reasonFor(err) };
  }
}
