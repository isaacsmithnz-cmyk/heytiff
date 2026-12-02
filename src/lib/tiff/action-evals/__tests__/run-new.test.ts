/**
 * @jest-environment node
 */
/* TIFF'S NEW BRAIN AGAINST THE ACTION CASES. Opt-in, never part of `npm test`, never in CI.

       npm run evals:actions:new

   The same cases and the same grader as run-today (today's brain, the
   baseline): each case's words go to the new brain (lib/tiff/act), with the
   earlier words as the conversation before, and what it would put on cards
   (it never writes; its cards are its whole output) is read into the same
   Outcome. NOTHING IS WRITTEN: the new brain's tools only read and draft.

   Spends a little: Opus 5.5, a few rounds a case, prompt-cached. Prints its
   cost, and stops at ACTION_EVALS_MAX_USD (default 3). Needs
   ANTHROPIC_API_KEY, the Supabase service role (.env.local), ACTION_EVALS_ORG
   and ACTION_EVALS_STAFF (the speaker's staff_profiles id). Cases are
   git-ignored JSON (ACTION_EVALS_CASES, else evals/actions/cases/); results
   land in evals/actions/results/. ACTION_EVALS_ONLY=id,id runs some. */

import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { gradeAction, parseActionCase, type ActionCase, type Outcome } from "../grade";

const RUN = process.env.ACTION_EVALS === "1";
const ROOT = path.resolve(process.cwd(), "evals", "actions");
const ORG = process.env.ACTION_EVALS_ORG ?? "";
const SPEAKER = process.env.ACTION_EVALS_STAFF ?? "";
const MAX_USD = Number(process.env.ACTION_EVALS_MAX_USD ?? "3");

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
  "runs the new brain against the action cases when ACTION_EVALS=1",
  async () => {
    if (!RUN) return;
    if (!process.env.ANTHROPIC_API_KEY || !process.env.SUPABASE_SERVICE_ROLE_KEY) throw new Error("ACTION_EVALS=1 needs ANTHROPIC_API_KEY and SUPABASE_SERVICE_ROLE_KEY.");
    if (!ORG || !SPEAKER) throw new Error("Set ACTION_EVALS_ORG and ACTION_EVALS_STAFF (the speaker's staff_profiles id).");
    const { supabaseAdmin } = await import("@/lib/supabase-server");
    const { viewerForUser } = await import("@/lib/tiff/registry/viewer");
    const { runActTurn } = await import("@/lib/tiff/act/brain");
    const { actDeps, jobBookOf } = await import("@/lib/tiff/act/server");
    const { cardActions } = await import("@/lib/tiff/act/cards");
    const { costOf } = await import("@/lib/tiff/usage");

    const only = (process.env.ACTION_EVALS_ONLY ?? "").split(",").map((w) => w.trim()).filter(Boolean);
    const cases = (await readCases()).filter((c) => !only.length || only.some((o) => c.id.startsWith(o)));
    const { data: me } = await supabaseAdmin.from("staff_profiles").select("user_id").eq("id", SPEAKER).maybeSingle();
    const userId = (me as { user_id: string | null } | null)?.user_id;
    if (!userId) throw new Error("The speaker has no sign-in.");
    const base = await viewerForUser(ORG, userId);
    const deps = actDeps(ORG);
    const book = await jobBookOf(ORG);

    let spent = 0;
    const results: { c: ActionCase; o: Outcome; verdict: ReturnType<typeof gradeAction>; usd: number; calls: string[] }[] = [];
    for (const c of cases) {
      if (spent >= MAX_USD) {
        console.log(`Stopped at US$${spent.toFixed(2)}, the cap.`);
        break;
      }
      let usd = 0;
      let o: Outcome = { actions: [], pick: [], asked: false, words: "" };
      let calls: string[] = [];
      try {
        /* the case's moment: its day, and its time on its own clock */
        const viewer = { ...base, today: c.at.slice(0, 10) };
        const screen = c.screenJob ? book.jobs.find((j) => (j.number ?? "") === c.screenJob)?.uuid ?? null : null;
        const t = await runActTurn({
          viewer,
          said: c.said[c.said.length - 1]!,
          history: c.said.slice(0, -1).map((text) => ({ who: "you" as const, text })),
          nowTime: c.at.slice(11, 16),
          screenJobUuid: screen,
          deps,
          onUsage: (model, u) => {
            const v = costOf(model, u) ?? 0;
            usd += v;
            spent += v;
          },
        });
        calls = t.calls;
        o = {
          actions: t.cards.flatMap(cardActions),
          pick: (t.pick?.options ?? []).map((p) => p.number ?? "").filter(Boolean),
          asked: t.asked,
          words: t.say,
          ...(t.error ? { error: t.error } : {}),
        };
      } catch (e) {
        o = { ...o, error: e instanceof Error ? e.message : String(e) };
      }
      const verdict = gradeAction(c, o);
      results.push({ c, o, verdict, usd, calls });
      console.log(`${verdict.pass ? "PASS" : "FAIL"} ${c.id} (US$${usd.toFixed(3)})${verdict.pass ? "" : `: ${verdict.reasons.join("; ")}`}`);
    }

    const passed = results.filter((r) => r.verdict.pass).length;
    const doing = results.filter((r) => r.c.expect.some((e) => e.actions?.length || e.pick?.length));
    const lines = [
      `# The new brain on the action cases, ${new Date().toISOString().slice(0, 16)}`,
      "",
      `${passed} of ${results.length} passed; ${doing.filter((r) => r.verdict.pass).length} of ${doing.length} that ask for something done. US$${spent.toFixed(2)}. Nothing written.`,
      "",
      "| Case | Result | Cards and list | Tools | Words | Why |",
      "| --- | --- | --- | --- | --- | --- |",
      ...results.map(
        (r) =>
          `| ${r.c.id} | ${r.verdict.pass ? "pass" : "fail"} | ${[...r.o.actions.map((a) => `${a.kind}${a.job ? ` ${a.job}` : ""}${a.who ? ` ${a.who}` : ""}${a.day ? ` ${a.day}` : ""}${a.start ? ` ${a.start}` : ""}${a.minutes ? ` ${a.minutes}m` : ""}`), r.o.pick.length ? `pick ${r.o.pick.join("/")}` : "", r.o.asked ? "asks" : ""].filter(Boolean).join("; ") || "nothing"} | ${r.calls.join(", ")} | "${r.o.words.replace(/\|/g, "/").replace(/\n/g, " ").slice(0, 160)}" | ${r.verdict.reasons.join("; ").replace(/\|/g, "/")} |`
      ),
    ];
    const out = path.join(ROOT, "results");
    await mkdir(out, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
    await writeFile(path.join(out, `new-${stamp}.md`), lines.join("\n"));
    await writeFile(path.join(out, `new-${stamp}.json`), JSON.stringify(results, null, 2));
    console.log(lines.join("\n"));
  },
  45 * 60 * 1000
);
