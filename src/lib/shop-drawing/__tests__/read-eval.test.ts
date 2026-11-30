/**
 * @jest-environment node
 */

/* THE SIDE BY SIDE (Isaac, 30 November 2026: "Is haiku strong enough?"): every sketch in a folder read by each model
   named, what each read written to one JSON file to set against the drawings made by hand. It calls the model and
   costs money, so it runs only when asked:

     SHOP_DRAWING_EVAL=<folder of sketches> SHOP_DRAWING_EVAL_OUT=<file.json> \
     SHOP_DRAWING_EVAL_MODELS=claude-haiku-5-5,claude-opus-5-5 npx jest read-eval

   Without SHOP_DRAWING_EVAL it is skipped. */

jest.mock("server-only", () => ({}));
jest.mock("@/lib/supabase-server", () => ({ supabaseAdmin: {} }));

import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import { readSketch } from "../read-server";
import { summary, toCheck } from "../rules";

const DIR = process.env.SHOP_DRAWING_EVAL;
const OUT = process.env.SHOP_DRAWING_EVAL_OUT;
const MODELS = (process.env.SHOP_DRAWING_EVAL_MODELS ?? "claude-haiku-5-5,claude-opus-5-5").split(",").filter(Boolean);
const run = DIR && OUT ? describe : describe.skip;

run("reading the sketches, model by model", () => {
  it(
    "reads each",
    async () => {
      const files = readdirSync(DIR!).filter((f) => /\.(jpe?g|png|webp)$/i.test(f)).sort();
      const out: Record<string, Record<string, unknown>> = {};
      const client = new Anthropic();
      for (const f of files) {
        const bytes = readFileSync(join(DIR!, f));
        out[f] = {};
        await Promise.all(
          MODELS.map(async (m) => {
            const t = Date.now();
            const r = await readSketch(bytes, client, m);
            out[f][m] = {
              seconds: Math.round((Date.now() - t) / 100) / 10,
              ...(r.ok
                ? {
                    note: r.note,
                    skipped: r.skipped,
                    pieces: r.pieces.map((pc) => ({ name: pc.name, summary: summary(pc), p: pc.p, ends: pc.ends, turn: pc.turn, spig: pc.spig, ins: pc.ins, qty: pc.qty, unset: pc.unset, asked: Object.values(pc.checks).map((c) => c.q), toCheck: toCheck(pc) })),
                  }
                : { why: r.why }),
            };
          }),
        );
        writeFileSync(OUT!, JSON.stringify(out, null, 2));
      }
      expect(Object.keys(out)).toHaveLength(files.length);
    },
    30 * 60_000,
  );
});
