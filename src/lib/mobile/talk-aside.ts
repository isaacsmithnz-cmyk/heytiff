import "server-only";

import { meteredClient } from "@/lib/ai/client";
import { SONNET_FALLBACK } from "@/lib/tiff/sonnet-fallback";
import { supabaseAdmin } from "@/lib/supabase-server";
import { jobLines, keepAsides, MOST_LETTERS } from "./talk-aside-plan";

/* TALK THAT ISN'T THE JOB (./talk-aside-plan says why): one cheap read of what was heard, beside the job it's a note
   on, for the stretches that aren't about the job or the work. Haiku first (lib/ai/client's cheapFirst): the answer
   is only ever shown for the person to decide on. Nothing is kept: the words in, the stretches back. */

const MODEL = "claude-sonnet-5-5";

const SYSTEM = [
  "A tradesperson on site spoke a note for a job into their phone. The phone",
  "hears everything nearby, so the words can hold other talk: someone else",
  "talking, a phone call, the radio, chat about the weekend, family, food.",
  "",
  "Return the stretches of the words that are NOT about this job or the work",
  "on it. Copy each stretch exactly as it is written, word for word, with its",
  "own punctuation, so it can be found in the words. A stretch is a sentence",
  "or a run of sentences; never part of a word.",
  "",
  "Keep everything that could be about the job: the site, the customer, the",
  "equipment, parts, what was done or is still to do, coming back, access,",
  "safety, prices, times, the team on it. When unsure, it is about the job:",
  "leave it out of the list.",
  "",
  "Words that are all about the job give an empty list.",
].join("\n");

const SCHEMA = {
  type: "object",
  properties: { aside: { type: "array", items: { type: "string" } } },
  required: ["aside"],
  additionalProperties: false,
} as const;

type Job = { generated_job_id: string | null; job_description: string | null; work_done_description: string | null; status: string | null };

/** The job, in this workspace only: null when it isn't one of its jobs. */
async function jobOf(orgId: string, id: string): Promise<Job | null> {
  const j = id.trim().slice(0, 80);
  if (!j) return null;
  const { data } = await supabaseAdmin
    .from("sm8_jobs")
    .select("generated_job_id, job_description, work_done_description, status")
    .eq("org_id", orgId)
    .in("uuid", [...new Set([j, j.toLowerCase(), j.toUpperCase()])])
    .limit(1);
  return ((data ?? []) as Job[])[0] ?? null;
}

export type AsideAnswer = { ok: true; aside: string[] } | { ok: false; error: string; status: number };

/** The stretches of `text` that aren't about the job, as they stand in it; an empty list when all of it is. */
export async function readAsides(orgId: string, jobId: string, text: string): Promise<AsideAnswer> {
  const words = text.trim().slice(0, MOST_LETTERS);
  if (!words) return { ok: true, aside: [] };
  const job = await jobOf(orgId, jobId);
  if (!job) return { ok: false, error: "That job isn't in HeyTiff.", status: 404 };
  if (!process.env.ANTHROPIC_API_KEY) return { ok: false, error: "Couldn't read that.", status: 503 };
  try {
    const about = jobLines({ number: job.generated_job_id, description: job.job_description, workDone: job.work_done_description, status: job.status });
    const response = await meteredClient("talk-aside", { cheapFirst: true }).beta.messages.create({
      model: MODEL,
      max_tokens: 1500,
      ...SONNET_FALLBACK,
      output_config: { effort: "low", format: { type: "json_schema", schema: SCHEMA } },
      system: SYSTEM,
      messages: [{ role: "user", content: `${about || "A job (nothing more is known about it)."}\n\nThe words heard:\n${words}` }],
    });
    if (response.stop_reason === "refusal" || response.stop_reason === "max_tokens") return { ok: false, error: "Couldn't read that.", status: 502 };
    const block = [...response.content].reverse().find((b) => b.type === "text");
    if (!block || block.type !== "text") return { ok: false, error: "Couldn't read that.", status: 502 };
    const read = JSON.parse(block.text) as { aside?: unknown };
    return { ok: true, aside: keepAsides(words, read.aside) };
  } catch (err) {
    console.error(`[talk-aside] ${err instanceof Error ? err.message : String(err)}`);
    return { ok: false, error: "Couldn't read that.", status: 502 };
  }
}
