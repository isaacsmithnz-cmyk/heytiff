import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { NextConfig } from "next";

/* Where Turbopack treats the project as rooted.

   It infers this by walking up for a lockfile, and warns on every boot when
   the walk is ambiguous. Ours is: git worktrees live at
   `.claude/worktrees/<name>/` INSIDE the main checkout, so the walk finds two
   `package-lock.json` files and has to pick one.

   The root CANNOT simply be this directory. A worktree's `node_modules` is a
   symlink to the main checkout's, and Turbopack refuses a symlink pointing
   outside the root — "Symlink [project]/node_modules is invalid, it points
   out of the filesystem root" — which fails the dev server outright rather
   than merely warning. Tried; it doesn't start.

   So the root is the directory holding the REAL node_modules: itself for a
   normal checkout, the main checkout for a worktree. That is what Turbopack
   was inferring anyway — stating it removes the guess without changing the
   answer. */
const here = path.dirname(fileURLToPath(import.meta.url));
const modules = path.join(here, "node_modules");
const projectRoot = fs.existsSync(modules) ? path.dirname(fs.realpathSync(modules)) : here;

/* What drawing a job's plan set in Node needs beside the code
   (lib/jobs/plan-draw-node.ts): pdf.js's build, its fonts, its character
   maps and its image decoders, all reached by paths file tracing can't see,
   and the canvas with its native binary for Vercel's Linux. Every route that
   reads a plan (the read route, and the quote chat that picks a dropped read
   up) carries it. */
const PLAN_DRAWING = [
  "./node_modules/pdfjs-dist/legacy/build/**/*",
  "./node_modules/pdfjs-dist/standard_fonts/**/*",
  "./node_modules/pdfjs-dist/cmaps/**/*",
  "./node_modules/pdfjs-dist/wasm/**/*",
  "./node_modules/@napi-rs/canvas/**/*",
  "./node_modules/@napi-rs/canvas-linux-x64-gnu/**/*",
];

const nextConfig: NextConfig = {
  turbopack: { root: projectRoot },
  /* React Compiler, on for the whole app.

     Stable in Next 16 (promoted out of `experimental`, hence the top-level
     key — the nested `experimental.reactCompiler` shape is the Next 15 one
     and is silently ignored here). Next runs it through Babel but gates it
     behind an SWC pass, so only files that actually contain JSX or hooks pay
     for it.

     The precondition was the lint sweep, not this line. The compiler is only
     safe on code that follows the Rules of React, and the rules that check
     that — purity, refs, set-state-in-render — are exactly what `eslint .`
     had ten errors of. Turning this on before fixing them would have been
     asking the compiler to memoise a component that reads `Date.now()` in
     its render body. Now `eslint .` is silent, which is the same engine
     reporting the same thing. */
  reactCompiler: true,
  /* pdfjs stays OUT of the server bundle.

     The knowledge base extracts PDF text in Node by importing
     `pdfjs-dist/legacy/build/pdf.mjs` — native ESM, no `exports` map, which is
     exactly why the bare subpath resolves at all. Bundling it rewrites that
     import, and the legacy build's runtime feature detection stops matching
     what it is actually running in. Listing it here makes the server `require`
     the real file, which is the path the fixture test proves in a child Node
     process (src/lib/tiff/__tests__/extract.test.ts). */
  serverExternalPackages: [
    "pdfjs-dist",
    /* the design PDF's headless browser (lib/studio/pdf-render.ts): loaded
       as the real packages, never bundled — Chromium arrives as brotli files
       its code finds on disk beside itself */
    "puppeteer-core",
    "@sparticuz/chromium",
    /* pdf.js's Node canvas, a native module: a job's plan set is drawn
       with it (lib/jobs/plan-draw-node.ts) */
    "@napi-rs/canvas",
  ],
  /* PAGES ARE REMEMBERED FOR THREE MINUTES (Isaac, 26 October 2026:
     "Remember recently opened pages for a few minutes so switching back is
     instant, even if the data can be a few minutes old"). Switching to a
     tab, or back to a page, within three minutes of last seeing it draws it
     from the browser's copy instead of asking the server again; the
     default for a page that reads per request is to ask every time. A save
     still refreshes it: revalidatePath and router.refresh empty this copy.

     Next keeps whole pages alive across navigation (Chrome's tabs) only
     with `cacheComponents`, which stays off for /hq's access gate: its
     layout 404s a non-staff visitor, and a prerendered shell would stream
     before that check (PR #185). */
  experimental: {
    /* `static` is how long a screen fetched ahead is kept: the sidebar
       fetches the whole screen while the pointer rests on its row
       (components/shell/sidebar, WarmLink), and that copy keeps the same
       three minutes rather than Next's five. */
    staleTimes: { dynamic: 180, static: 180 },
  },
  // NEXT_DIST_DIR lets a second dev server (e.g. an agent preview) run
  // alongside the main one — next dev holds an exclusive lock per dist dir.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  outputFileTracingIncludes: {
    // the public live link reads pack JSON off disk (packs/server.ts) from a
    // route Vercel's file tracer has no other reason to bundle data/ into
    "/live/[token]": ["./data/packs/**/*"],
    // the studio's start screen lists the library off the same disk read
    "/dashboard/studio": ["./data/packs/**/*"],
    // the Library counts the packs for Data pack, Data pack lists them, the
    // phone reads them, and the Library page's model search and Combine are
    // server actions posted to the Library's own routes
    "/dashboard/tiff/library": ["./data/packs/**/*"],
    "/dashboard/tiff/library/data-pack": ["./data/packs/**/*"],
    "/api/mobile/data-pack": ["./data/packs/**/*"],
    "/api/mobile/data-pack/combine": ["./data/packs/**/*"],
    /* pdfjs reaches for its worker with a DYNAMIC import, which is invisible
       to static file tracing: `pdf.mjs` gets bundled, `pdf.worker.mjs` does
       not, and the first document to be read dies on "Setting up fake worker
       failed". Even in Node — where there is no worker thread and pdfjs runs
       a "fake worker" on the main one — the module still has to be THERE to
       be imported. Naming the whole build directory covers the cmaps and
       standard-font lookups that follow the same dynamic pattern. */
    "/api/tiff/ingest": ["./node_modules/pdfjs-dist/legacy/build/**/*", "./data/packs/**/*"],
    /* the first reading looks a manual's model codes up in the data books for
       a maker its cover doesn't print (lib/tiff/maker.ts); the phone's Read
       runs the same route */
    "/api/mobile/library/[id]/read": ["./node_modules/pdfjs-dist/legacy/build/**/*", "./data/packs/**/*"],
    /* ...and every other door that reads a PDF's words on the server: a
       job's Documents and the phone's uploads (take-in sorting, which failed
       every file it ever saw, 3570's plan set on 19 November 2026 among them),
       the email that lands on a job, the plan read's specification, the
       quote chat's look at a file, purchases. A server action is traced with
       the page that posts it, so naming routes one by one misses doors; the
       worker alone (2.4 MB) goes everywhere. */
    "/**": ["./node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs"],
    /* the price book reads Mitsubishi's trade book, a PDF, the same way */
    "/api/quoting/price-book": ["./node_modules/pdfjs-dist/legacy/build/**/*"],
    /* the order-code links read the equipment pack off disk */
    "/api/quoting/links": ["./data/packs/**/*"],
    "/api/quoting/unit-prices": ["./data/packs/**/*"],
    "/dashboard/admin/quoting": ["./data/packs/**/*"],
    /* a quote's Add a kit lists every installed pack and reads its unit
       off one: untraced, the list would be just None, and no error */
    "/api/workboard/quote-lines": ["./data/packs/**/*"],
    /* Tiff's turns on a quote read a unit off its pack (unit_specs, her
       kits) and check the air against the ducted airflow guide
       (data/guides): untraced, she'd find no pack and no guide, and say so */
    "/api/workboard/quote-session": ["./data/packs/**/*", "./data/guides/**/*", "./node_modules/@sparticuz/chromium/bin/**/*", ...PLAN_DRAWING],
    "/api/workboard/quote-compare": ["./data/packs/**/*", "./data/guides/**/*"],
    /* Chromium's brotli archives are read off disk at run time, so the
       tracer never sees them: name them, or the first PDF dies looking */
    "/api/studio/design-pdf": ["./node_modules/@sparticuz/chromium/bin/**/*"],
    "/api/studio/design-to-job": ["./node_modules/@sparticuz/chromium/bin/**/*", "./node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs"],
    /* a job's plans are drawn in the same browser (lib/jobs/plans-server.ts):
       from the Plans read, and from a quote's turn when Tiff has one read */
    "/api/jobs/plans/read": ["./node_modules/@sparticuz/chromium/bin/**/*", ...PLAN_DRAWING],
    /* every PDF that lands on a job is sorted by its own words in Node
       (lib/jobs/take-in-server.ts), from a server action on any dashboard
       page, the phone's papers and a design sent to its job: untraced, each
       sort died on "Setting up fake worker failed" (bug 51, 19 November
       2026) and the file was kept as one that couldn't be read */
    "/dashboard/**": ["./node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs"],
    "/api/mobile/jobs/**": ["./node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs"],
    /* the phone's quote reads each unit line's specs off its maker's pack
       (unit-card-server.ts, bug 103), as the web's quote-lines does */
    "/api/mobile/jobs/[id]/quote": ["./data/packs/**/*"],
    // the print page builds the same sheet the live link does, off the packs
    "/print/design": ["./data/packs/**/*"],
  },
};

export default nextConfig;
