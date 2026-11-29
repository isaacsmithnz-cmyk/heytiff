import "server-only";
import { supabaseAdmin } from "@/lib/supabase-server";
import { familyMediaSources, readJobNotes } from "@/lib/workboard/all-jobs-query";
import { readOurJobNotes } from "@/lib/workboard/job-notes-query";
import { readSm8QuoteBrief } from "../sm8-quote-brief-server";
import { readStoredProposal } from "../old-draft-server";
import { designsOnJob } from "../design-read-server";
import { scopeWords } from "@/lib/jobs/job-scope";
import { suppliedWords } from "@/lib/jobs/supplied-scope";
import { answerLine, openWords } from "@/lib/jobs/job-asks";
import { readStoredJobScope } from "@/lib/workboard/job-scope-server";
import { keptJobPlans } from "@/lib/jobs/plans-server";
import { jobSources, type JobSource } from "./job-sources";

/* Read the job (job-sources.ts says what's read and why nothing is judged
   for the person): the description and ServiceM8's quote from HeyTiff's
   mirror, every note on the job, ServiceM8's (its claims' too) and
   HeyTiff's own, the Studio designs linked to it, and the plans in the
   job's Plans with what she read off each. Reads only. Service role, by
   org; the route gates. */

export async function readJobSources(orgId: string, cardId: string): Promise<{ sources: JobSource[]; left: number }> {
  const [job, theirs, ours, sm8Quote, old, designs, scope, plans] = await Promise.all([
    supabaseAdmin.from("sm8_jobs").select("job_description").eq("org_id", orgId).eq("uuid", cardId).maybeSingle(),
    familyMediaSources(orgId, cardId)
      .then((claims) => readJobNotes(orgId, cardId, claims))
      .catch(() => []),
    readOurJobNotes(orgId, cardId, 60).catch(() => []),
    readSm8QuoteBrief(orgId, cardId).catch(() => null),
    readStoredProposal(orgId, cardId).catch(() => null),
    designsOnJob(orgId, cardId).catch(() => []),
    readStoredJobScope(orgId, cardId).catch(() => null),
    keptJobPlans(orgId, cardId).catch(() => []),
  ]);
  return jobSources({
    description: (job.data as { job_description: string | null } | null)?.job_description ?? null,
    /* the quoted scope, and what the job was supplied with, its fine print
       among it; the job's To ask stands for the brief's questions (job-asks.ts) */
    scope: scope
      ? [
          scopeWords(scope.asks ? { ...scope, clarify: [] } : scope),
          scope.asks && openWords(scope.asks) ? `Still to ask on the job:\n${openWords(scope.asks)}` : "",
          scope.supplied ? `What the job was supplied with:\n${suppliedWords(scope.supplied)}` : "",
        ]
          .filter(Boolean)
          .join("\n\n")
      : null,
    sm8Quote,
    notes: [
      ...theirs.map((n) => ({ id: `sm8-${n.remoteId}`, text: n.text, at: n.writtenAt, by: n.writtenBy })),
      ...ours.map((n) => ({ id: n.id, text: n.text, at: n.at, by: n.author })),
    ],
    /* asked on the old builder, and answered by the person */
    earlier: (old?.draft.checklist ?? []).filter((c) => c.state === "known" && !!c.question).map((c) => ({ question: c.question!, answer: c.answer })),
    /* the job's asks answered on its To ask: the person's word */
    answered: (scope?.asks ?? []).flatMap((a) => (a.answer ? [{ question: a.q, answer: `${a.answer.text} (${answerLine(a.answer)})` }] : [])),
    designs,
    plans,
  });
}
