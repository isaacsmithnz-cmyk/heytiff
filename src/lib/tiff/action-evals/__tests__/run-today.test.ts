/**
 * @jest-environment node
 */
/* TODAY'S TIFF AGAINST THE ACTION CASES. Opt-in, never part of `npm test`, never in CI.

       npm run evals:actions:today

   The baseline the new brain has to beat (Isaac, 2 December 2026). Each case goes through what today's brain does
   with words said on the phone, up to the moment it would file, and stops there: NOTHING IS WRITTEN.
     1. asksHer's checks (lib/mobile/tiff-notes): a question goes to her answer brain, which can't change anything,
        so it's an Outcome with nothing on a card (that brain isn't run here).
     2. readNote (workboard/note-brain), the router's one model call, with the facts routingContext gives it: the
        people, who's speaking, the day, and the job on the screen. Earlier turns go as `earlier`.
     3. The job it lands on: the screen's, else findNamedJobs + pickNamedJob, as landOnNamedJob does; several is a
        list to pick from.
     4. What fileNote would then file, read off the proposal: visits, moves, tasks (a reminder when it has a time),
        skills, and on a job the words as a job note, as applyConfirmed always writes one there. A clarify, or a
        visit with no job, files nothing yet and asks.
   It's an approximation of the full flow (a reply's own paths aren't run) and says so in its results.

   Spends a little: one Haiku call a case, Opus on a retry. Needs ANTHROPIC_API_KEY and the Supabase service role
   (.env.local). Cases are git-ignored JSON in evals/actions/cases/; results land in evals/actions/results/. */

import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { gradeAction, parseActionCase, type Action, type ActionCase, type Outcome } from "../grade";

const RUN = process.env.ACTION_EVALS === "1";
const ROOT = path.resolve(process.cwd(), "evals", "actions");
const ORG = process.env.ACTION_EVALS_ORG ?? "";
const SPEAKER = process.env.ACTION_EVALS_STAFF ?? "";

const load = async () => ({
  ...(await import("@/lib/supabase-server")),
  ...(await import("@/lib/workboard/note-brain")),
  ...(await import("@/lib/workboard/note-job")),
  ...(await import("@/lib/workboard/note-job-server")),
  ...(await import("@/lib/brain/intent")),
  ...(await import("@/lib/tiff/moves")),
  ...(await import("@/lib/staff/name")),
  ...(await import("@/lib/staff/aliases-query")),
});

async function readCases(): Promise<ActionCase[]> {
  const dir = process.env.ACTION_EVALS_CASES ? path.resolve(process.env.ACTION_EVALS_CASES) : path.join(ROOT, "cases");
  const out: ActionCase[] = [];
  for (const f of (await readdir(dir)).filter((f) => f.endsWith(".json") && f !== "example.json")) {
    const raw = JSON.parse(await readFile(path.join(dir, f), "utf8")) as unknown;
    for (const c of Array.isArray(raw) ? raw : [raw]) out.push(parseActionCase(c, f));
  }
  return out;
}

it(
  "runs today's Tiff against the action cases when ACTION_EVALS=1",
  async () => {
    if (!RUN) return;
    if (!process.env.ANTHROPIC_API_KEY || !process.env.SUPABASE_SERVICE_ROLE_KEY) throw new Error("ACTION_EVALS=1 needs ANTHROPIC_API_KEY and SUPABASE_SERVICE_ROLE_KEY.");
    if (!ORG || !SPEAKER) throw new Error("Set ACTION_EVALS_ORG and ACTION_EVALS_STAFF (the speaker's staff_profiles id).");
    const m = await load();
    const only = (process.env.ACTION_EVALS_ONLY ?? "").split(",").map((w) => w.trim()).filter(Boolean);
    const cases = (await readCases()).filter((c) => !only.length || only.some((o) => c.id.startsWith(o)));

    /* the people, as routingContext's assignableStaff reads them */
    const [{ data: rows }, learned] = await Promise.all([
      m.supabaseAdmin.from("staff_profiles").select("id, first_name, last_name, full_name, preferred_name").eq("org_id", ORG).limit(200),
      m.aliasesByStaff(ORG),
    ]);
    const staff = ((rows ?? []) as Record<string, unknown>[])
      .map((s) => ({ id: String(s.id), fullName: m.fullNameOf(s as never), aliases: learned.get(String(s.id)) ?? [] }))
      .filter((s) => s.fullName);
    const author = staff.find((s) => s.id === SPEAKER);
    const nameOf = (id: string | null | undefined, hint = "") =>
      (id && staff.find((s) => s.id === id)?.fullName) || (!hint || /^(me|i|myself)$/i.test(hint.trim()) ? author?.fullName : hint) || "";

    const jobByNumber = async (n: string) =>
      (await m.supabaseAdmin.from("sm8_jobs").select("uuid, generated_job_id, job_address").eq("org_id", ORG).eq("generated_job_id", n).maybeSingle()).data as
        | { uuid: string; generated_job_id: string; job_address: string | null }
        | null;

    const results: { c: ActionCase; o: Outcome; verdict: ReturnType<typeof gradeAction> }[] = [];
    for (const c of cases) {
      const last = c.said[c.said.length - 1]!;
      let o: Outcome = { actions: [], pick: [], asked: false, words: "" };
      try {
        /* 1. a question goes to the answer brain */
        const toAnswer =
          m.parseMove(last)?.kind === "screen" || !!m.openName(last) || m.looksLikeMove(last) || m.priceIntent(last) === "price" || m.looksLikeQuestion(last);
        if (toAnswer) {
          o = { ...o, words: "(her answer brain, which can't change anything)" };
        } else {
          const screen = c.screenJob ? await jobByNumber(c.screenJob) : null;
          const read = await m.readNote(last, {
            staff,
            author,
            todayISO: c.at.slice(0, 10),
            askWho: true,
            speak: true,
            ...(screen ? { targetLabel: `#${screen.generated_job_id} ${screen.job_address ?? ""}` } : {}),
            ...(c.said.length > 1 ? { earlier: c.said.slice(0, -1).map((text) => ({ who: "you" as const, text })) } : {}),
          } as never);
          if (!read.ok) throw new Error(read.error);
          const p = read.proposal;
          const clarify = (p as { clarify?: { question?: string } | null }).clarify;

          /* 3. the job */
          let job: string | undefined = screen?.generated_job_id;
          let pick: string[] = [];
          if (!job && p.jobNamed) {
            const found = await m.findNamedJobs(ORG, p.jobNamed);
            const picked = m.pickNamedJob(found.jobs, p.jobNamed);
            if (picked.kind === "one") job = picked.job.number ?? undefined;
            if (picked.kind === "several") pick = picked.jobs.map((j) => j.number ?? "").filter(Boolean);
          }

          /* 4. what would be filed */
          const acts: Action[] = [];
          for (const v of p.visits ?? []) acts.push({ kind: "book", job, who: nameOf(v.assigneeId, v.assigneeHint), day: v.day, start: v.start, minutes: v.minutes || undefined, text: v.work });
          for (const mv of p.moves ?? []) acts.push({ kind: "move", who: nameOf(mv.whoId, mv.whoHint), day: mv.toDay, start: mv.toStart, text: mv.words });
          for (const t of p.tasks ?? []) acts.push({ kind: t.remindTime ? "reminder" : "task", job, who: nameOf(t.assigneeId, t.assigneeHint), day: t.dueDate || undefined, start: t.remindTime || undefined, text: t.title });
          for (const s of p.skills ?? []) {
            if (s.kind === "new_job") acts.push({ kind: "new_job", client: s.client, text: `${s.work} ${s.address}` });
            else if (s.kind === "job_status") acts.push({ kind: "status", job, status: String(s.to) });
            else if (s.kind === "used") acts.push({ kind: "used", job, text: `${s.qty} ${s.unit} ${s.what}` });
            else if (s.kind === "time_on_job") acts.push({ kind: "time", job, minutes: s.minutes });
            else if (s.kind === "leave") acts.push({ kind: "leave", who: nameOf(s.whoId, s.whoHint), day: s.fromDay });
            else if (s.kind === "block_out") acts.push({ kind: "block_out", who: nameOf(s.whoId, s.whoHint), day: s.day, start: s.start, text: s.what });
            else if (s.kind === "job_contact") acts.push({ kind: "contact", job, text: s.name });
            else if (s.kind === "site_note") acts.push({ kind: "site_info", job, text: s.text });
          }
          const needsJob = acts.some((a) => a.kind === "book") && !job;
          if (job && (acts.length || p.jobNote)) acts.push({ kind: "note", job, text: p.jobNote || last });
          const waits = !!clarify || needsJob || pick.length > 0;
          o = {
            actions: waits ? [] : acts,
            pick,
            asked: waits,
            words: [p.say, clarify?.question && !p.say.includes(clarify.question) ? clarify.question : ""].filter(Boolean).join(" ").trim(),
          };
        }
      } catch (e) {
        o = { ...o, error: e instanceof Error ? e.message : String(e) };
      }
      const verdict = gradeAction(c, o);
      results.push({ c, o, verdict });
      console.log(`${verdict.pass ? "PASS" : "FAIL"} ${c.id}${verdict.pass ? "" : `: ${verdict.reasons.join("; ")}`}`);
    }

    const passed = results.filter((r) => r.verdict.pass).length;
    const lines = [
      `# Today's Tiff on the action cases, ${new Date().toISOString().slice(0, 16)}`,
      "",
      `${passed} of ${results.length} passed. Run up to the moment she would file, nothing written (an approximation of the whole flow).`,
      "",
      "| Case | Result | What she'd do | Why |",
      "| --- | --- | --- | --- |",
      ...results.map(
        (r) =>
          `| ${r.c.id} | ${r.verdict.pass ? "pass" : "fail"} | ${[...r.o.actions.map((a) => `${a.kind}${a.job ? ` ${a.job}` : ""}${a.who ? ` ${a.who}` : ""}${a.day ? ` ${a.day}` : ""}${a.start ? ` ${a.start}` : ""}`), r.o.pick.length ? `pick ${r.o.pick.join("/")}` : "", r.o.asked ? "asks" : ""].filter(Boolean).join("; ") || "nothing"}: "${r.o.words.replace(/\|/g, "/").slice(0, 140)}" | ${r.verdict.reasons.join("; ").replace(/\|/g, "/")} |`
      ),
    ];
    const out = path.join(ROOT, "results");
    await mkdir(out, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
    await writeFile(path.join(out, `today-${stamp}.md`), lines.join("\n"));
    await writeFile(path.join(out, `today-${stamp}.json`), JSON.stringify(results, null, 2));
    console.log(lines.join("\n"));
  },
  30 * 60 * 1000
);
