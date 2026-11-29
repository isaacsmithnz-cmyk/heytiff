/**
 * @jest-environment node
 */
/* TIFF'S CHECK, SCORED. Opt-in, never part of `npm test`, and never in CI.

       npm run evals:check                      score the check on every case
       CHECK_EVALS_BUILD=3610,3598 npm run evals:check
                                                keep those jobs' quotes as
                                                cases, and score nothing
       CHECK_EVALS_DRY=1 npm run evals:check    plant every case, spend nothing

   Making a case only reads: the quote's lines, its paper, its facts, what
   fits and each unit's kW, as the check reads them, kept as JSON in
   evals/check/cases/ (git-ignored: they name real clients). Scoring hands
   each case to readCheck (review-read.ts), the check as it runs, and writes
   nothing anywhere but evals/check/results/ (also ignored). Every case is a
   first check: nothing kept or fixed from before.

   IT SPENDS MONEY: one read a run, about 2 to 5c US, three runs a case. The
   run prints its cost as it goes and stops at CHECK_EVALS_MAX_USD (default
   1.5). Isaac decides when a paid run happens.

   Needs ANTHROPIC_API_KEY, and for making cases the Supabase service role
   (the main checkout's .env.local). The org is CHECK_EVALS_ORG. */

import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  casePasses,
  parseCheckCase,
  parsePlant,
  planted,
  scoreRun,
  summarise,
  type CaseScore,
  type CheckCase,
  type Found,
  type Plant,
  type RunScore,
} from "../check-score";

const RUN = process.env.CHECK_EVALS === "1";
const BUILD = (process.env.CHECK_EVALS_BUILD ?? "").split(",").map((s) => s.trim()).filter(Boolean);
const ROOT = path.resolve(process.cwd(), "evals", "check");
const MAX_USD = Number(process.env.CHECK_EVALS_MAX_USD) || 1.5;
const RUNS = Math.max(1, Math.min(5, Number(process.env.CHECK_EVALS_RUNS) || 3));
const ONLY = process.env.CHECK_EVALS_ONLY ? new RegExp(process.env.CHECK_EVALS_ONLY) : null;
/* plant every case and say what each read would take in, spending nothing */
const DRY = process.env.CHECK_EVALS_DRY === "1";

async function readAll(): Promise<{ cases: CheckCase[]; plants: Plant[] }> {
  const dir = path.join(ROOT, "cases");
  const files = (await readdir(dir)).filter((f) => f.endsWith(".json") && f !== "example.json");
  const cases: CheckCase[] = [];
  const plants: Plant[] = [];
  for (const f of files) {
    const raw = JSON.parse(await readFile(path.join(dir, f), "utf8")) as unknown;
    for (const x of Array.isArray(raw) ? raw : [raw]) {
      if (f.startsWith("plants")) plants.push(parsePlant(x, f));
      else cases.push(parseCheckCase(x, f));
    }
  }
  return { cases, plants };
}

it(
  "keeps jobs' quotes as check cases when CHECK_EVALS_BUILD is set",
  async () => {
    if (!BUILD.length) return;
    const orgId = process.env.CHECK_EVALS_ORG ?? "";
    if (!orgId || !process.env.SUPABASE_SERVICE_ROLE_KEY) throw new Error("CHECK_EVALS_BUILD needs CHECK_EVALS_ORG and SUPABASE_SERVICE_ROLE_KEY.");
    const { supabaseAdmin } = await import("@/lib/supabase-server");
    const { readLines } = await import("@/lib/quotes/lines-server");
    const { readByHand } = await import("@/lib/quotes/lines-job-server");
    const { linesFit, unitSpecsOf } = await import("@/lib/quotes/fit-server");
    const { readJobAsksAndSupplied } = await import("@/lib/workboard/job-scope-server");
    const { factsOf } = await import("@/lib/quotes/review-server");
    await mkdir(path.join(ROOT, "cases"), { recursive: true });
    for (const job of BUILD) {
      const { data } = await supabaseAdmin.from("sm8_jobs").select("uuid").eq("org_id", orgId).eq("generated_job_id", job).limit(1).maybeSingle();
      const uuid = (data as { uuid: string } | null)?.uuid;
      if (!uuid) throw new Error(`No job ${job}.`);
      const [lines, byHand, facts, scope] = await Promise.all([readLines(orgId, uuid), readByHand(orgId, uuid), factsOf(orgId, uuid), readJobAsksAndSupplied(orgId, uuid)]);
      const [fits, specs] = await Promise.all([linesFit(lines, orgId), unitSpecsOf(lines, orgId)]);
      const coolKw: Record<string, number> = {};
      for (const [id, s] of specs) if (s?.coolKw != null) coolKw[id] = s.coolKw;
      const c: CheckCase = { id: `clean-${job}`, job, lines, proposal: byHand.proposal ?? null, names: [...byHand.names], facts, fits, coolKw, fine: scope.supplied?.fine ?? [] };
      await writeFile(path.join(ROOT, "cases", `${job}.json`), JSON.stringify(c, null, 2));
      console.log(`kept ${job}: ${lines.length} lines, ${c.proposal ? "a paper" : "no paper"}, ${c.fine.length} requirements`);
    }
  },
  10 * 60 * 1000
);

it(
  "scores Tiff's check when CHECK_EVALS=1",
  async () => {
    /* making cases spends nothing, so it scores nothing either */
    if (!RUN || BUILD.length) return;
    if (!DRY && !process.env.ANTHROPIC_API_KEY) throw new Error("CHECK_EVALS=1 needs ANTHROPIC_API_KEY (the main checkout's .env.local).");
    const { cases, plants } = await readAll();
    if (!cases.length) throw new Error("No cases in evals/check/cases/.");
    const byId = new Map(cases.map((c) => [c.id, c]));
    const work: { c: CheckCase; plant: Plant | null }[] = [
      ...cases.map((c) => ({ c, plant: null })),
      ...plants.map((p) => {
        const base = byId.get(p.from);
        if (!base) throw new Error(`${p.id}: no case ${p.from}`);
        return { c: planted(base, p), plant: p };
      }),
    ].filter((w) => !ONLY || ONLY.test(w.c.id));

    if (DRY) {
      /* every plant lands, and what each read would take in: nothing spent */
      const { reviewInput, reviewPrompt } = await import("@/lib/quotes/review");
      for (const { c } of work) {
        const chars = reviewInput(c.lines, c.proposal, c.names, (l) => c.coolKw[l.id] ?? null).length + reviewPrompt({ ...c.facts, kept: [], fixed: [] }).length;
        console.log(`${c.id}: ${c.lines.length} lines, about ${Math.round(chars / 3.5)} tokens in`);
      }
      return;
    }

    const { default: Anthropic } = await import("@anthropic-ai/sdk");
    const { readCheck } = await import("@/lib/quotes/review-read");
    const { freshFindings } = await import("@/lib/quotes/review");
    const client = new Anthropic();
    let spent = 0;
    const scores: (CaseScore & { found: Found[][] })[] = [];
    for (const { c, plant } of work) {
      if (spent >= MAX_USD) break;
      const runs: RunScore[] = [];
      const found: Found[][] = [];
      for (let i = 0; i < RUNS && spent < MAX_USD; i++) {
        try {
          const got = await readCheck(
            { lines: c.lines, proposal: c.proposal, names: c.names, facts: c.facts, fits: c.fits, coolKw: (l) => c.coolKw[l.id] ?? null, fine: c.fine },
            { kept: [], fixed: [] },
            client
          );
          spent += got.usd ?? 0;
          const fresh = freshFindings(got.rules, got.read, `r${i}`);
          const ruleIds = new Set(got.rules.map((r) => r.id));
          const f: Found[] = fresh.map((x) => ({ source: ruleIds.has(x.id) ? "rule" : "read", finding: x }));
          found.push(f);
          runs.push(scoreRun(f, plant));
        } catch (err) {
          found.push([]);
          runs.push(scoreRun([], plant, err instanceof Error ? err.message : String(err)));
        }
      }
      const s = { id: c.id, plant, runs, found };
      scores.push(s);
      const said = plant ? runs.map((r) => (r.error ? "error" : r.caughtBy ? `caught (${r.caughtBy}), +${r.extra.length}` : `missed, +${r.extra.length}`)) : runs.map((r) => (r.error ? "error" : `${r.extra.length} raised`));
      console.log(`${casePasses(s) ? "PASS" : "FAIL"} ${c.id}: ${said.join("; ")}  (spent US$${spent.toFixed(3)})`);
    }

    const sum = summarise(scores);
    const md = [
      `# Tiff's check, ${new Date().toISOString().slice(0, 16)}`,
      "",
      `${scores.length} of ${work.length} cases run, ${RUNS} runs each${scores.length < work.length ? ` (stopped at the US$${MAX_USD} cap)` : ""}. Spent US$${spent.toFixed(3)}.`,
      "",
      `Clean: ${sum.clean.passed} of ${sum.clean.cases} raised nothing on every run. ${sum.clean.findings} findings over ${sum.clean.runs} runs (${sum.clean.byRule} the rules', ${sum.clean.byRead} her read's).`,
      `Planted: ${sum.planted.passed} of ${sum.planted.cases} caught with nothing else. Caught on ${sum.planted.caught} of ${sum.planted.runs} runs (${sum.planted.byRule} by the rules, ${sum.planted.byRead} by her read); ${sum.planted.extra} other findings.`,
      sum.errors ? `${sum.errors} runs ended in an error.` : "",
      "",
      "| Slip | Caught |",
      "| --- | --- |",
      ...Object.entries(sum.kinds).map(([k, v]) => `| ${k} | ${v.caught} of ${v.of} |`),
      "",
      "| Case | Runs |",
      "| --- | --- |",
      ...scores.map((s) => `| ${s.id} | ${s.runs.map((r) => (r.error ? "error" : s.plant ? `${r.caughtBy ? `caught (${r.caughtBy})` : "missed"} +${r.extra.length}` : `${r.extra.length}`)).join(", ")} |`),
      "",
      "## What was raised",
      ...scores.flatMap((s) => [
        "",
        `### ${s.id}${s.plant ? ` (${s.plant.kind})` : ""}`,
        ...s.found.flatMap((run, i) => [`Run ${i + 1}:${run.length ? "" : " nothing"}`, ...run.map((x) => `- ${x.source}, ${x.finding.kind}, ${x.finding.tab}${x.finding.block ? ` ${x.finding.block}` : ""}: ${x.finding.topic}. ${x.finding.words}`)]),
      ]),
    ].join("\n");
    await mkdir(path.join(ROOT, "results"), { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
    await writeFile(path.join(ROOT, "results", `check-${stamp}.md`), md);
    await writeFile(path.join(ROOT, "results", `check-${stamp}.json`), JSON.stringify({ summary: sum, scores }, null, 2));
    console.log(md.split("## What was raised")[0]);
  },
  60 * 60 * 1000
);
