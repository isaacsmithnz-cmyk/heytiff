# Tiff's check's cases

`npm run evals:check` scores Tiff's check (`src/lib/quotes/review-read.ts`) on every `*.json` here except `example.json`. Git ignores them: they are real quotes, with real clients.

- A **case** (`<job>.json`) is one quote as the check reads it: its lines, its paper, its facts, what fits and each unit's kW. It's a quote that was sent as it is, so the check should raise nothing on it. `CHECK_EVALS_BUILD=3610,3598 CHECK_EVALS_ORG=<org> npm run evals:check` keeps those jobs' quotes as cases, reading only.
- A **plant** (in `plants*.json`, a list) puts one slip in a case, a figure changed on the paper or a promised line taken off, and says where the check should find it: one of its lines, or one of its blocks, and optionally words its finding should say. The shapes are `CheckCase` and `Plant` in `src/lib/quotes/evals/check-score.ts`; `example.json` shows both, with a made-up client.
- A **known** finding (in `known*.json`, a list of `Known`) is one on a sent quote that might be a real mistake on it, counted as expected rather than against the check until Isaac rules on it, on that quote and the plants made from it.

Each case and plant runs three times. A paid run is Isaac's call: each read costs about 2 to 6c US, and the run stops before a read would pass `CHECK_EVALS_MAX_USD` (default 1.5). `CHECK_EVALS_DRY=1` plants everything, says what the rules find and spends nothing; `CHECK_EVALS_EFFORT=high` reads at high effort; `CHECK_EVALS_ONLY` (a regex on the case's id) and `CHECK_EVALS_RUNS` narrow a run.
