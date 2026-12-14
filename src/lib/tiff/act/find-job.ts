/* THE JOB WHAT WAS SAID NAMES — pure; find-job-server reads the book.

   Tiff's new brain's finder (Isaac, 2 December 2026: "start her brain again
   from scratch"). The old one (workboard/note-job) matched a client's whole
   name a letter out at most, and when the client wasn't found it never looked
   at the address: a booking said with the street, the suburb and the
   builder's name heard with an apostrophe found nothing, though the builder's
   open job sat at that very address (bug 175).

   Here every way a job can be named is looked at together, and each scores
   on its own: its number; its client or a site's client, by name as heard
   (./sounds); its address as heard (./place); and the work it's for. A job
   one way names and another doesn't is still found; a job both name comes
   first. Open jobs (a quote, or work accepted and not done) come ahead of
   finished ones, and a quote that went nowhere comes last.

   What comes back is a short list, a site at a time (two visits to one
   house are one place), and whether one of them stands clearly ahead, so the
   brain either puts that job on its card or offers the list to pick from.
   Alongside, the customers the name answers to, so a new job is never made
   for a client already in the book without saying so. */

import { nameAlike, plain } from "./sounds";
import { keptPlace, placeAlike, saidPlace, type KeptPlace } from "./place";

export type BookJob = {
  uuid: string;
  number: string | null;
  address: string | null;
  status: string | null;
  companyUuid: string | null;
  /** "YYYY-MM-DD ..." */
  date: string | null;
  description?: string | null;
};

export type BookCompany = { uuid: string; name: string | null; parentUuid: string | null; address?: string | null };

/** The business's jobs and clients, as the finder reads them. */
export type JobBook = { jobs: readonly BookJob[]; companies: readonly BookCompany[] };

/** What was said, as the brain heard it. Any of these, all optional. */
export type JobAsk = {
  number?: string;
  /** A client, builder or person, as said. */
  client?: string;
  /** An address, a street or a suburb, as said. */
  place?: string;
  /** What the job is for: "split system", "service". */
  work?: string;
};

export type FoundJob = {
  uuid: string;
  number: string | null;
  client: string | null;
  address: string | null;
  status: string | null;
  date: string | null;
  open: boolean;
  /** 0 to 100. */
  score: number;
  /** Why it was found: "number", "client", "address", "work". */
  by: string[];
  /** Other jobs at the same site, newest first, by number: the finished ones (each open one is its own row). */
  alsoHere: string[];
  /** The first line of what the job is for, short. */
  work: string | null;
};

export type FoundCustomer = { uuid: string; name: string; address: string | null; openJobs: string[]; lastJob: string | null };

export type Found = {
  /** Best first, a site at a time, at most JOBS_SHOWN. */
  jobs: FoundJob[];
  /** The one job clearly meant, or null when it isn't clear. */
  best: FoundJob | null;
  /** Customers the name said answers to (the client, not a job). */
  customers: FoundCustomer[];
};

export const OPEN = new Set(["Quote", "Work Order"]);
export const JOBS_SHOWN = 5;
/** How far ahead of the next site the first must be to be the one meant. */
const CLEAR_LEAD = 12;
/** How well a job must score before it's offered at all. */
const FLOOR = 30;

const NOT_WORK = new Set(["the", "that", "this", "for", "job", "jobs", "quote", "quotes", "one", "outstanding", "open", "still", "work", "with", "and", "new", "call", "a", "an", "at", "on", "to"]);
export const workWords = (w: string | undefined) => [...new Set(plain(w).split(" ").filter((x) => x.length >= 3 && !NOT_WORK.has(x)))].slice(0, 4);

const siteOf = (j: BookJob, kept: KeptPlace | null) =>
  kept && kept.number ? `${kept.unit}/${kept.number} ${kept.street}` : plain(j.address).slice(0, 40) || `job ${j.uuid}`;

/** Find the jobs (and customers) what was said names. */
export function findJobs(book: JobBook, ask: JobAsk): Found {
  const number = (ask.number ?? "").trim().replace(/^#/, "").toUpperCase();
  const place = saidPlace(ask.place);
  const work = workWords(ask.work);
  const byUuid = new Map(book.companies.map((c) => [c.uuid, c]));

  /* each client's likeness to the name said, its sites taking their parent's */
  const clientFit = new Map<string, number>();
  if (ask.client && plain(ask.client).length >= 2) {
    for (const c of book.companies) {
      const own = nameAlike(ask.client, c.name);
      const parent = c.parentUuid ? nameAlike(ask.client, byUuid.get(c.parentUuid)?.name) * 0.8 : 0;
      const v = Math.max(own, parent);
      if (v > 0) clientFit.set(c.uuid, v);
    }
  }
  const clientName = (uuid: string | null) => {
    const c = uuid ? byUuid.get(uuid) : undefined;
    if (!c) return null;
    const p = c.parentUuid ? byUuid.get(c.parentUuid) : undefined;
    return p?.name && c.name && !plain(c.name).includes(plain(p.name)) ? `${c.name} (${p.name})` : c.name;
  };

  type Scored = FoundJob & { site: string };
  const scored: Scored[] = [];
  for (const j of book.jobs) {
    const by: string[] = [];
    let s = 0;
    if (number && (j.number ?? "").toUpperCase() === number) {
      s += 100;
      by.push("number");
    }
    const kept = keptPlace(j.address);
    const cf = j.companyUuid ? clientFit.get(j.companyUuid) ?? 0 : 0;
    if (cf >= 0.6) {
      s += 55 * cf;
      by.push("client");
    }
    const pf = place ? placeAlike(place, kept) : 0;
    if (pf >= 0.45) {
      s += 55 * pf;
      by.push("address");
    }
    if (work.length) {
      const d = plain(j.description);
      const hit = work.filter((w) => d.includes(w)).length / work.length;
      if (hit > 0) {
        s += (ask.client || ask.place || number ? 12 : 25) * hit;
        if (hit === 1) by.push("work");
      }
    }
    const open = OPEN.has(j.status ?? "");
    const named = by.some((b) => b !== "work");
    /* work alone names only open jobs, and only when nothing else was said:
       by its work, a finished job is any of hundreds */
    const workOnly = !named && by.includes("work") && !ask.client && !ask.place && !number;
    if (!named && !(workOnly && open)) continue;
    if (open) s += 15;
    else if (j.status === "Unsuccessful") s -= 15;
    scored.push({
      uuid: j.uuid,
      number: j.number,
      client: clientName(j.companyUuid),
      address: (j.address ?? "").replace(/\s*\n\s*/g, ", ").trim() || null,
      status: j.status,
      date: j.date ? j.date.slice(0, 10) : null,
      open,
      score: Math.round(s),
      by,
      alsoHere: [],
      work: (j.description ?? "").trim().split("\n")[0]?.trim().slice(0, 60) || null,
      site: siteOf(j, kept),
    });
  }

  /* a site at a time: its best job, open and newest first, the finished ones there by number. Each open job
     is its own row, though: three Work Orders open at one shop are three jobs to pick from, never the top
     one taken and the others tucked away (Isaac, 8 December 2026: a visit "to check out an issue" went on a
     maintenance Work Order open since 2024, beside the one made that morning; "Yes, fix it") */
  scored.sort((a, b) => b.score - a.score || (b.date ?? "").localeCompare(a.date ?? "") || (b.number ?? "").localeCompare(a.number ?? ""));
  const sites = new Map<string, Scored>();
  for (const j of scored) {
    const first = sites.get(j.site);
    if (!first) sites.set(j.site, j);
    else if (j.open) sites.set(`${j.site}\u0000${j.uuid}`, j);
    else if (j.number) first.alsoHere.push(j.number);
  }
  const list = [...sites.values()].filter((j) => j.score >= FLOOR);
  const jobs: FoundJob[] = list.slice(0, JOBS_SHOWN).map(({ site: _s, ...j }) => j);

  /* clearly meant: the only one, or well ahead of the next. A number said and
     found is always clear. */
  let best: FoundJob | null = null;
  if (jobs[0]) {
    const lead = jobs[0].score - (jobs[1]?.score ?? 0);
    if (jobs[0].by.includes("number") || jobs.length === 1 || lead >= CLEAR_LEAD) best = jobs[0];
  }

  /* the customers the name answers to, best first */
  const customers: FoundCustomer[] = [];
  if (ask.client) {
    const named = [...clientFit.entries()]
      .filter(([uuid, v]) => v >= 0.6 && !byUuid.get(uuid)?.parentUuid)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3);
    for (const [uuid] of named) {
      const c = byUuid.get(uuid)!;
      const sitesOf = new Set([uuid, ...book.companies.filter((x) => x.parentUuid === uuid).map((x) => x.uuid)]);
      const theirs = book.jobs.filter((j) => j.companyUuid && sitesOf.has(j.companyUuid)).sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""));
      customers.push({
        uuid,
        name: c.name ?? "",
        address: (c.address ?? theirs[0]?.address ?? "").replace(/\s*\n\s*/g, ", ").trim() || null,
        openJobs: theirs.filter((j) => OPEN.has(j.status ?? "")).map((j) => j.number ?? "").filter(Boolean).slice(0, 6),
        lastJob: theirs[0]?.number ?? null,
      });
    }
  }
  return { jobs, best, customers };
}
