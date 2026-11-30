import "server-only";
import { supabaseAdmin } from "@/lib/supabase-server";
import { workspacePeople } from "@/lib/staff/people-query";
import { pushToStaff } from "./push";
import { suburbOf } from "./wrapped-others";
import type { Ending } from "./visit-ending-plan";

/* THE PERSON PICKED TO QUOTE IS TOLD (Alex, job 3580, 30 November 2026: a visit ended "Quote needed first" with Luke
   picked to quote it, and Luke heard nothing). The phone's "Who quotes it" sends the name it showed, from the
   workspace's people (api/mobile/people), so it is matched back the same way. Told when the answer first picks them,
   or picks someone else; an edit that keeps the same person rings nobody, and nobody is told they picked themselves.
   Best effort: a push that can't go is let go. */

/** Whom to tell, by the name the phone sent: null when this answer picks nobody new. Pure. */
export function quoterToTell(before: { answer: string; detail: unknown } | null, next: Ending): string | null {
  if (next.answer !== "quote_first") return null;
  const who = next.detail.quoteWho?.trim();
  if (!who) return null;
  const b = (before?.detail && typeof before.detail === "object" ? before.detail : {}) as Record<string, unknown>;
  const was = before?.answer === "quote_first" && typeof b.quoteWho === "string" ? b.quoteWho.trim() : "";
  return was.toLowerCase() === who.toLowerCase() ? null : who;
}

export async function tellQuoter(orgId: string, job: string, who: string, words: string | undefined, byStaff: string | null, byName: string | null): Promise<number> {
  const want = who.replace(/\s+/g, " ").trim().toLowerCase();
  const people = await workspacePeople(orgId);
  const picked = people.filter((p) => p.name.toLowerCase() === want);
  if (picked.length !== 1 || picked[0]!.id === byStaff) return 0;
  const either = [...new Set([job, job.toLowerCase()])];
  const { data } = await supabaseAdmin.from("sm8_jobs").select("uuid, generated_job_id, job_address").eq("org_id", orgId).in("uuid", either).limit(1);
  const f = ((data ?? []) as { uuid: string; generated_job_id: string | null; job_address: string | null }[])[0];
  const where = suburbOf(f?.job_address ?? null);
  const what = words?.replace(/\s+/g, " ").trim();
  return pushToStaff(orgId, [picked[0]!.id], {
    title: `${byName ?? "Someone"} wants a quote on ${f?.generated_job_id ?? "a job"}`,
    body: [where, what].filter(Boolean).join(". ") || null,
    path: `/job?id=${encodeURIComponent(f?.uuid ?? job)}`,
    data: { kind: "quote", jobUuid: f?.uuid ?? job },
  });
}
