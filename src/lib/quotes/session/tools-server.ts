import { hourCostCentsOf } from "@/lib/quotes/org-day";
import "server-only";
import { bookProducts } from "../book-view-server";
import type { Product } from "../families";
import { addKit } from "../kits-server";
import { addLine, changeLine, copyOption, readLines, removeLine } from "../lines-server";
import { addCompared, nameOption, readByHand, saveProposal } from "../lines-job-server";
import { choiceFromOption, makeChoice, removeLastOption } from "../choices-tiff-server";
import { jobKind, readCorrections } from "../corrections-server";
import { jobFiles, lookAt, planPickOf } from "./job-files-server";
import { jobPlanRooms } from "@/lib/jobs/plans-server";
import { lookupCharge, lookupPairing, lookupUnit } from "../lookups-server";
import { loadAirflowGuide } from "@/lib/guides/airflow-server";
import { readJobDesign } from "../design-read-server";
import { NO_DESIGN } from "../design-read";
import { runResearch } from "../research-server";
import { sessionModelFor } from "./model-server";
import { readOrgDay } from "../org-day-server";
import { hourCostOf } from "../profit";
import { readQuotePrice } from "../quote-price-server";
import { readQuoteSettings } from "../settings-query";
import type { NewLine } from "./tools";
import { lineFor, makeTools, unitNameOf, type QuoteStore } from "./tools-run";
import { readLatestWriteUp, readOpenQuestions, readSession } from "./store-server";

/* Tiff's tools in the app (tools-run.ts runs them): the quote store is the
   quote's own lines, every write through lines-server.ts as "tiff", so it's
   versioned, in the line's history and undoable like a person's. The book
   and the hour are read once a turn, and only when asked for. Service role,
   by org; the route gates the session on running the board and money
   access, as the quote's own lines do. */

export const TIFF = "tiff";

/** `origin`: where the headless browser draws a plan's pages, for a plan
    she has read from a turn; without it she uses the plans already read.
    `removedUnits`: told the design's units of each unit line she takes off,
    for the join to follow as her turn ends (followRemovedUnits). */
export function dbStore(orgId: string, jobUuid: string, origin: string | null = null, removedUnits?: (unitIds: string[]) => void): QuoteStore {
  let products: Promise<Product[]> | null = null;
  let hour: Promise<number | null> | null = null;
  let supplier: Promise<string | null> | null = null;
  return {
    readLines: () => readLines(orgId, jobUuid),
    addLine: (row, why) => addLine(orgId, jobUuid, row, TIFF, why),
    changeLine: (id, version, patch, why) => changeLine(orgId, jobUuid, id, version, patch, TIFF, why),
    removeLine: async (id, version, why) => {
      const was = removedUnits ? (await readLines(orgId, jobUuid)).find((l) => l.id === id) : undefined;
      const res = await removeLine(orgId, jobUuid, id, version, TIFF, why);
      const units = was?.kind === "unit" ? (was.design?.units ?? []) : [];
      if (res.ok && units.length) removedUnits?.(units);
      return res;
    },
    copyOption: (from, to) => copyOption(orgId, jobUuid, from, to, TIFF),
    nameOption: (option, name) => nameOption(orgId, jobUuid, option, name, TIFF),
    research: async (lineId, what) => {
      const model = sessionModelFor(orgId);
      if (!model) return { ok: false, reason: "Research isn't switched on for this business.", usd: 0, model: "" };
      const line = (await readLines(orgId, jobUuid)).find((l) => l.id === lineId);
      if (!line) return { ok: false, reason: "That line has gone.", usd: 0, model: "" };
      return runResearch(model, { what, line: { name: line.name, qty: line.qty, unit: line.unit, system: line.system } });
    },
    proposal: () => (jobUuid ? readByHand(orgId, jobUuid).then((b) => b.proposal) : Promise.resolve(null)),
    writeProposal: async (patch) => {
      const res = await saveProposal(orgId, jobUuid, patch, TIFF, false);
      return res.ok ? { ok: true } : res;
    },
    compareWith: (lineId, code) => addCompared(orgId, jobUuid, lineId, code, TIFF),
    addKit: (kit, facts, at, unit, indoor) => addKit(orgId, jobUuid, kit, facts, at, unit, TIFF, indoor ?? null),
    book: () => (products ??= bookProducts(orgId)),
    supplier: () => (supplier ??= jobUuid ? readByHand(orgId, jobUuid).then((b) => b.supplier) : Promise.resolve(null)),
    jobFiles: () => (jobUuid ? jobFiles(orgId, jobUuid) : Promise.resolve([])),
    look: (id, area) => (jobUuid ? lookAt(orgId, jobUuid, id, area ?? null) : Promise.resolve("There's no job to look at.")),
    planRooms: async (add) => {
      if (!jobUuid) return "There's no job to read plans off.";
      if (!add) return jobPlanRooms(orgId, jobUuid, { origin });
      const pick = await planPickOf(orgId, jobUuid, add);
      if (!pick) return "That file isn't on the job, or isn't here yet.";
      return jobPlanRooms(orgId, jobUuid, { add: pick, origin });
    },
    corrections: async (sameKind) => readCorrections(orgId, { kind: sameKind && jobUuid ? await jobKind(orgId, jobUuid) : null }),
    hourCost: () =>
      (hour ??= Promise.all([readQuoteSettings(orgId), readOrgDay(orgId, jobUuid)]).then(([s, d]) =>
        d.rate ? hourCostOf(d.rate.perHourCents, s.profitTargetPct, hourCostCentsOf(d)) : null
      )),
    lookupUnit: (brand, model) => lookupUnit(brand, model, orgId),
    pairing: (brand, outdoor, indoors) => lookupPairing(brand, outdoor, indoors, orgId),
    charge: (brand, ask) => lookupCharge(brand, ask, orgId),
    airflowGuide: () => loadAirflowGuide(),
    design: (id) => (jobUuid ? readJobDesign(orgId, jobUuid, id) : Promise.resolve({ found: false, reason: NO_DESIGN })),
    taskHours: () =>
      Promise.all([readQuoteSettings(orgId), readOrgDay(orgId)]).then(([s, d]) => ({ hours: s.taskHours, dayHours: d.hours?.hours ?? null })),
    openQuestions: async () => {
      const session = jobUuid ? await readSession(orgId, jobUuid) : null;
      return session ? readOpenQuestions(orgId, session.id) : [];
    },
    lastWriteUp: async () => {
      const session = jobUuid ? await readSession(orgId, jobUuid) : null;
      return session ? readLatestWriteUp(orgId, session.id) : null;
    },
    totals: async () => {
      const p = await readQuotePrice(orgId, jobUuid);
      return p.ok ? { ok: true, options: p.options.map((o) => o.build.exGstCents), ...(p.choices ? { choices: p.choices.diffs } : {}) } : { ok: false };
    },
    choices: () => (jobUuid ? readByHand(orgId, jobUuid).then((b) => b.choices ?? []) : Promise.resolve([])),
    makeChoice: (p) => makeChoice(orgId, jobUuid, p, TIFF),
    choiceFromOption: (p) => choiceFromOption(orgId, jobUuid, p, TIFF),
    removeOption: (option, why) => removeLastOption(orgId, jobUuid, option, why, TIFF),
  };
}

/** How a new line goes on for this business (a person's tapped answer
    uses it too): the store's book, hour and the job's supplier, the line
    priced from them, and a unit named by what it is. */
export function linePricer(orgId: string, jobUuid = "") {
  const store = dbStore(orgId, jobUuid);
  return {
    book: store.book,
    hourCost: store.hourCost,
    supplier: store.supplier,
    lineFor: (l: NewLine) => lineFor(store, l),
    unitName: (item: { name: string; code: string; brand: string | null }, words: string) => unitNameOf(store, item, words),
  };
}

export function sessionTools(orgId: string, jobUuid: string, origin: string | null = null, removedUnits?: (unitIds: string[]) => void) {
  return makeTools(dbStore(orgId, jobUuid, origin, removedUnits));
}
