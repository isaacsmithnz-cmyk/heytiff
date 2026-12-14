/* TIFF'S NEW BRAIN'S OWN TOOLS — her finder, her people, and her fixed list of
   things she can do, each of which DRAFTS A CARD and writes nothing.

   The tools carry the rules the model mustn't be trusted to keep: a card's job
   is a job in the book, found by number, never a name the model made up; a
   person is one of the business's people, or a question when the name could
   be two; a day and a time are real ones. A tool that can't make a good card
   says why, as its result, and the model asks or looks again.

   Each tool says what it needs (`needs`, a capability) and which section of
   the business it belongs to (`section`): a section switched off for a plan
   drops its tools from her list (./brain's toolsForTurn), the way a screen
   drops from the side bar. */

import type { Capability } from "@/lib/permissions";
import type { ActionKind } from "@/lib/tiff/action-evals/grade";
import type { Viewer } from "@/lib/tiff/registry";
import { cardLines, jobLine, type Card, type CardJob, type CardPerson, type Pick, type UsedItem } from "./cards";
import { findJobs, type Found, type JobAsk, type JobBook } from "./find-job";
import { keptPlace, placeAlike, saidPlace } from "./place";
import { SAME_PLACE, whoAndWhere, whoAndWhereForModel } from "./client-site";
import { findPeople, type TeamMember } from "./people";
import { DAY_PARTS, isDayPart, partOfDay, untilPartEnds } from "./day-parts";
import { DAY_ENDS, TRAVEL, firstFree, fitFrom } from "./fit";
import { lineAlreadyOn, placeFor, type ThingToAdd } from "./quote-add";
import type { QuoteNow } from "./quote-door";

/** The sections of the business a tool belongs to (the per-plan switches). */
export type Section = "jobs" | "schedule" | "tasks" | "team" | "timesheets";

/** What one turn of the brain holds while it runs. */
export type TurnState = {
  viewer: Viewer;
  /** "HH:MM" now, on the business's clock. */
  nowTime: string;
  book: () => Promise<JobBook>;
  team: () => Promise<TeamMember[]>;
  /** The customers a name answers to, among contacts too. */
  customers: (name: string) => Promise<{ name: string; via: string; client: string | null; address: string | null; job: { number: string } | null }[]>;
  /** The job on the screen, when there is one. */
  screenJob: CardJob | null;
  /** What was used, found in the business's price book (lib/mobile/used-read's readUsedWords): null when it couldn't be read. */
  usedFind?: (words: string, jobUuid: string) => Promise<UsedFound[] | null>;
  /** The job's quote, and its prices once things are added (./quote-door): absent where quotes can't be read. */
  quote?: {
    now: (jobUuid: string) => Promise<QuoteNow | null>;
    after: (jobUuid: string, now: QuoteNow, things: (ThingToAdd & { qty: number })[], options: number[]) => Promise<(number | null)[]>;
  };
  /** A person's bookings on a day, for what a new booking runs into. */
  bookings?: (staffId: string, day: string) => Promise<DayBooking[]>;
  cards: Card[];
  /** How many cards earlier turns drafted: this turn's ids follow on. */
  cardBase: number;
  pick: Pick | null;
  /** Jobs find_job has shown this turn, by number: only these go on a card. */
  seen: Map<string, CardJob>;
};

/** One thing found in the price book, as lib/mobile/used-plan's Found has it. */
export type UsedFound = {
  said: string;
  name: string;
  qty: number | null;
  unit: string | null;
  supplierKey: string | null;
  code: string | null;
  choices: { supplierKey: string; code: string; name: string; hint: string; unit?: string | null }[] | null;
};

/** The card's items from what the book found: its name and its count, by the metre or not, as the book has it. */
export function usedItemsOf(found: readonly UsedFound[]): UsedItem[] {
  return found.map((f) => {
    /* still to pick, but every choice is by the metre (a coil of each make): it's metres, and a count said isn't one */
    const metres = !f.code && !!f.choices?.length && f.choices.every((c) => c.unit === "m");
    const qty = f.qty && f.qty > 0 ? f.qty : null;
    return {
      what: f.name || f.said,
      qty: metres && f.unit !== "m" ? null : qty,
      unit: f.unit === "m" || metres ? "m" : "",
      said: f.said,
      ...(f.supplierKey && f.code ? { supplierKey: f.supplierKey, code: f.code } : {}),
      ...(!f.code && f.choices?.length ? { choices: f.choices.slice(0, 4) } : {}),
    };
  });
}

/** One booking on someone's day: its job's number, and "HH:MM" start and end. */
export type DayBooking = { job: string | null; start: string; end: string };

const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const plusMins = (t: string, m: number) => {
  const x = Math.min(toMin(t) + m, 24 * 60 - 1);
  return `${String(Math.floor(x / 60)).padStart(2, "0")}:${String(x % 60).padStart(2, "0")}`;
};

/** What a booking at `start` for `minutes` runs into on a person's day: one
    it overlaps, or one that ends as it starts or starts as it ends. Pure. */
export function clashLines(name: string, mine: boolean, start: string, minutes: number, day: readonly DayBooking[]): string[] {
  const a = toMin(start);
  const b = a + minutes;
  const who = mine ? "You're" : `${name.split(" ")[0]}'s`;
  const on = (d: DayBooking) => (d.job ? `#${d.job}` : "another job");
  return [...day]
    .sort((x, y) => x.start.localeCompare(y.start))
    .flatMap((d) => {
      const s = toMin(d.start);
      const e = toMin(d.end);
      if (s < b && e > a) return [`${who} on ${on(d)} ${d.start} to ${d.end} already.`];
      if (e === a) return [`${who} on ${on(d)} till ${d.end}.`];
      if (s === b) return [`${who} on ${on(d)} from ${d.start}.`];
      return [];
    });
}

export type ActTool = {
  name: string;
  label: string;
  description: string;
  needs: Capability | null;
  section: Section | null;
  inputSchema: Record<string, unknown>;
  run: (s: TurnState, input: Record<string, unknown>) => Promise<unknown>;
};

const str = (description: string) => ({ type: "string", description }) as const;
const DAY = str("YYYY-MM-DD, the business's own date, worked out from today's");
const TIME = str("HH:MM, 24-hour, on the business's clock");
const PART = { type: "string", enum: DAY_PARTS, description: "When a part of the day was said: 'morning', 'afternoon', 'tonight' (or 'this evening'). With no time said, leave start out: the part sets it." };
const JOB = str("The job's number, exactly as find_job gave it (\"2041\", \"1475B\")");
const PEOPLE = {
  type: "array",
  items: { type: "string" },
  description: 'Who, as said: ["me"] for the person talking, or names ("Sam R"). Each is looked up among the team.',
} as const;

const s = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const isDay = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`));
const isTime = (v: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(v);

class Refused extends Error {}
const refuse = (why: string): never => {
  throw new Refused(why);
};

/** A job by its number, from the book; on the screen's job, "here". */
async function jobByNumber(st: TurnState, said: string): Promise<CardJob> {
  const n = said.replace(/^#/, "").trim().toUpperCase();
  if (!n) return refuse("Which job? Find it with find_job first, or ask.");
  if (st.screenJob?.number?.toUpperCase() === n) return st.screenJob;
  const seen = st.seen.get(n);
  if (seen) return seen;
  const j = (await st.book()).jobs.find((x) => (x.number ?? "").toUpperCase() === n);
  if (!j) return refuse(`There's no job ${n} in the book. Find it with find_job.`);
  const card: CardJob = { uuid: j.uuid, number: j.number, client: null, address: (j.address ?? "").replace(/\s*\n\s*/g, ", ") || null };
  const c = j.companyUuid ? (await st.book()).companies.find((x) => x.uuid === j.companyUuid) : undefined;
  card.client = c?.name ?? null;
  return card;
}

/** "3 Dec" from a stamp. */
const fmtDay = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso.slice(0, 10) : d.toLocaleDateString("en-AU", { day: "numeric", month: "short", timeZone: "Australia/Sydney" });
};

/** The people named, each one of the team, or a refusal saying who they might be. */
async function peopleNamed(st: TurnState, said: unknown): Promise<CardPerson[]> {
  const names = Array.isArray(said) ? said.map(s).filter(Boolean) : [];
  if (!names.length) names.push("me");
  const team = await st.team();
  const out: CardPerson[] = [];
  for (const n of names) {
    const found = findPeople(team, n, st.viewer.staffId);
    if (!found.length) refuse(/^(me|i|myself)$/i.test(n) ? "You don't have a card on the team, so nothing can be booked for you." : `Nobody on the team answers to "${n}". Ask who.`);
    if (found.length > 1) refuse(`"${n}" could be ${found.map((f) => f.name).join(" or ")}. Ask which.`);
    out.push({ id: found[0]!.id, name: found[0]!.name });
  }
  return out;
}

function when(st: TurnState, input: Record<string, unknown>, { needTime }: { needTime: boolean }): { day: string; start?: string; minutes?: number } {
  const day = s(input.day);
  if (!isDay(day)) refuse("Which day? Give it as YYYY-MM-DD.");
  /* a part of the day said with no time is the rule book's, never the model's guess (./day-parts) */
  const part = !s(input.start) && isDayPart(input.part) ? partOfDay(input.part, { day, today: st.viewer.today, now: st.nowTime }) : null;
  const start = part?.start ?? s(input.start);
  if (needTime && !isTime(start)) refuse("What time? Ask, unless it was said.");
  if (start && !isTime(start)) refuse("A time is HH:MM, 24-hour.");
  const minutes =
    typeof input.minutes === "number" && input.minutes > 0
      ? Math.round(input.minutes)
      : part?.minutes ?? (isDayPart(input.part) && isTime(start) ? untilPartEnds(input.part, start) : undefined);
  return { day, ...(start ? { start } : {}), ...(minutes ? { minutes } : {}) };
}

/** A card drafted: kept on the turn, and handed back to the model as it reads. */
function draft(st: TurnState, card: Omit<Card, "id" | "notes"> & { notes?: string[] }, input: Record<string, unknown>) {
  const replaces = s(input.replaces);
  const full: Card = { ...card, id: `c${st.cardBase + st.cards.length + 1}`, notes: card.notes ?? [], ...(replaces ? { replaces } : {}) };
  if (full.day && full.day < st.viewer.today) full.notes.push("That day has gone.");
  else if (full.day === st.viewer.today && full.start && full.start < st.nowTime && full.kind !== "time") full.notes.push("That time has gone today.");
  st.cards.push(full);
  return { drafted: full.id, card: cardLines(full), notes: full.notes, waiting: "Nothing is written until they approve this card." };
}

function foundForModel(f: Found) {
  return {
    best: f.best ? f.best.number : null,
    jobs: f.jobs.map((j) => ({
      number: j.number,
      client: j.client,
      address: j.address,
      status: j.status,
      open: j.open,
      date: j.date,
      ...(j.work ? { work: j.work } : {}),
      found_by: j.by,
      ...(j.alsoHere.length ? { other_jobs_here: j.alsoHere.slice(0, 4) } : {}),
    })),
    customers: f.customers.map((c) => ({ name: c.name, address: c.address, open_jobs: c.openJobs, last_job: c.lastJob })),
  };
}

const KIND_TOOL: Record<ActionKind, string> = {
  book: "propose_booking", move: "propose_move", cancel: "propose_cancel", new_job: "propose_new_job", note: "propose_note",
  reminder: "propose_reminder", task: "propose_task", status: "propose_status", used: "propose_used", time: "propose_time",
  leave: "propose_leave", block_out: "propose_block_out", contact: "propose_contact", site_info: "propose_site_info",
  quote_add: "propose_add_to_quote",
};
export const PROPOSE_TOOLS = new Set(Object.values(KIND_TOOL));

const withJob = (extra: Record<string, unknown>, required: string[], { jobOptional = false } = {}) => ({
  type: "object",
  properties: { job: JOB, ...extra, replaces: str("The id of a card from earlier this conversation that this one changes") },
  required: [...(jobOptional ? [] : ["job"]), ...required],
  additionalProperties: false,
});

export const ACT_TOOLS: readonly ActTool[] = [
  {
    name: "find_job",
    label: "Finding the job",
    needs: "workboard",
    section: "jobs",
    description:
      "Find ServiceM8 jobs by anything said about them, all at once: number, client or builder, address or street or suburb, and the work. " +
      "Pass the words as heard, even when they look misheard: it matches names and streets that sound alike, short first names, and names run together. " +
      "Give every part that was said (client AND place when both were). It puts open jobs first and keeps a client's sites apart. " +
      "`best` is the one job clearly meant, or null: when null and several fit, offer them with offer_jobs; never guess. " +
      "`customers` are clients the name answers to, with their open jobs: check them before drafting a new job.",
    inputSchema: {
      type: "object",
      properties: {
        number: str("A job number, if one was said"),
        client: str("A client, builder, company or person, as said"),
        place: str("An address, street or suburb, as said"),
        work: str("What the job is for, as said: 'split system', 'service call'"),
      },
      additionalProperties: false,
    },
    run: async (st, input) => {
      const ask: JobAsk = { number: s(input.number), client: s(input.client), place: s(input.place), work: s(input.work) };
      if (!ask.number && !ask.client && !ask.place && !ask.work) refuse("Say something to look for.");
      const f = findJobs(await st.book(), ask);
      for (const j of f.jobs) if (j.number) st.seen.set(j.number.toUpperCase(), { uuid: j.uuid, number: j.number, client: j.client, address: j.address });
      /* a person by name is also looked for among contacts */
      let contacts: unknown[] = [];
      if (ask.client && !f.customers.length) {
        contacts = (await st.customers(ask.client).catch(() => [])).map((c) => ({ name: c.name, via: c.via, client: c.client, address: c.address, job: c.job?.number ?? null }));
      }
      return { ...foundForModel(f), ...(contacts.length ? { contacts } : {}), ...(f.jobs.length ? {} : { looked_for: ask }) };
    },
  },
  {
    name: "find_person",
    label: "Finding who",
    needs: null,
    section: "team",
    description: "Who a name said is, among the business's people: 'Sam R', 'Leo'. Several back means ask which. 'me' is the person talking.",
    inputSchema: { type: "object", properties: { name: str("The name as said") }, required: ["name"], additionalProperties: false },
    run: async (st, input) => ({ people: findPeople(await st.team(), s(input.name), st.viewer.staffId).map((p) => ({ name: p.name })) }),
  },
  {
    name: "offer_jobs",
    label: "Asking which job",
    needs: "workboard",
    section: "jobs",
    description:
      "When it isn't clear which job is meant, offer a short list to pick from (2 to 4 jobs find_job gave), and say what happens once one is picked. " +
      "Set new_job when 'none of these, a new job' is a real answer. Draft no card for that action: it waits for the pick. Then ask the question in one short sentence.",
    inputSchema: {
      type: "object",
      properties: {
        question: str("The question: 'Which job is this for?'"),
        then: str("What happens once picked: 'Book you tomorrow at 8:00'"),
        jobs: { type: "array", items: { type: "string" }, description: "The job numbers to offer, best first" },
        new_job: { type: "boolean", description: "Offer a new job as one of the answers" },
      },
      required: ["question", "then", "jobs"],
      additionalProperties: false,
    },
    run: async (st, input) => {
      const nums = Array.isArray(input.jobs) ? input.jobs.map(s).filter(Boolean).slice(0, 4) : [];
      if (!nums.length && input.new_job !== true) refuse("Offer at least one job.");
      const options = [];
      const book = await st.book();
      for (const n of nums) {
        const j = await jobByNumber(st, n);
        const b = book.jobs.find((x) => x.uuid === j.uuid);
        options.push({ uuid: j.uuid, number: j.number, label: jobLine(j), client: j.client, address: j.address, status: b?.status ?? null, work: b?.description?.split("\n")[0]?.slice(0, 80) ?? null });
      }
      st.pick = { question: s(input.question) || "Which job?", then: s(input.then), options, newJob: input.new_job === true };
      return { offered: options.map((o) => o.label), waiting: "They pick one; nothing is drafted until then." };
    },
  },
  {
    name: KIND_TOOL.book,
    label: "Drafting the booking",
    needs: "workboard",
    section: "schedule",
    description:
      "Draft a booking (a visit on the diary) for one or more people on a job, at a day and time. Anyone on the team can be booked, not only the person talking. " +
      "Needs the job (from find_job, or the screen's), the day and the start time. Minutes when a length or end was said. " +
      "When they want visits put on a day with no time ('put these on me today'), set `fit` and leave start out: each goes in the next free " +
      "time that day, after what's booked and the visits drafted before it, so draft them in the order said. " +
      "A booking on a new job drafted this turn ('make the job and put it on my calendar') sets `on_new_job` to that card's id instead of " +
      "a job: it goes on the same card, and one Approve makes the job and then books it.",
    inputSchema: withJob(
      {
        on_new_job: str("The id of a new-job card drafted this turn, when the booking is on the job it makes"),
        people: PEOPLE,
        day: DAY,
        start: TIME,
        minutes: { type: "integer", description: "How long, when said" },
        fit: { type: "boolean", description: "No time said: fit it into their free time that day" },
        work: str("What the visit is for, when said"),
      },
      ["people", "day"],
      /* a job, or a new job's card */
      { jobOptional: true },
    ),
    run: async (st, input) => {
      /* on a new job drafted this turn: its next step, on the same card (one Approve, the job first) */
      const onNew = s(input.on_new_job) ? st.cards.find((c) => c.id === s(input.on_new_job) && c.kind === "new_job") : undefined;
      if (s(input.on_new_job) && !onNew) refuse("That's no new-job card from this turn. Draft the new job again (with `replaces` if it's waiting), then the booking on it.");
      const job = onNew ? undefined : await jobByNumber(st, s(input.job));
      const people = await peopleNamed(st, input.people);
      const fit = input.fit === true && !s(input.start);
      const w = when(st, input, { needTime: !fit });
      const notes: string[] = [];
      if (fit) {
        /* what each of them has that day, and the visits drafted before this one this turn */
        const taken: { start: string; end: string }[] = [];
        for (const p of people) taken.push(...(st.bookings ? await st.bookings(p.id, w.day).catch(() => []) : []));
        for (const c of st.cards.flatMap((x) => (x.then ? [x, x.then] : [x])))
          if (c.kind === "book" && c.day === w.day && c.start && c.people?.some((p) => people.some((q) => q.id === p.id)))
            taken.push({ start: c.start, end: plusMins(c.start, c.minutes ?? 60) });
        const start = firstFree(taken, w.minutes ?? 60, fitFrom(w.day, st.viewer.today, st.nowTime));
        if (!start) return refuse(`No free ${w.minutes ?? 60} minutes left that day before ${DAY_ENDS}. Ask what time, or another day.`);
        w.start = start;
        notes.push(`Put in the next free time, with ${TRAVEL} minutes to get there. Change it if it's wrong.`);
      }
      if (st.bookings && w.start) {
        for (const p of people) {
          const day = await st.bookings(p.id, w.day).catch(() => []);
          notes.push(...clashLines(p.name, p.id === st.viewer.staffId, w.start, w.minutes ?? 60, day));
        }
      }
      const booking = { kind: "book" as const, people, ...w, ...(s(input.work) ? { text: s(input.work) } : {}) };
      if (onNew) {
        onNew.then = { ...booking, id: `${onNew.id}b`, notes: [] };
        onNew.notes.push(...notes);
        return { drafted: onNew.id, card: cardLines(onNew), notes: onNew.notes, waiting: "On the new job's card: one Approve makes the job, then books it." };
      }
      return draft(st, { ...booking, job, notes }, input);
    },
  },
  {
    name: KIND_TOOL.move,
    label: "Drafting the move",
    needs: "workboard",
    section: "schedule",
    description: "Draft moving a booking on the diary to another day or time. Find the booking with schedule_days first; give it as it is now (from) and where it goes (day, start).",
    inputSchema: withJob({ people: PEOPLE, from_day: DAY, from_start: TIME, day: DAY, start: TIME, minutes: { type: "integer" } }, ["people", "from_day", "day", "start"]),
    run: async (st, input) => {
      const job = await jobByNumber(st, s(input.job));
      const people = await peopleNamed(st, input.people);
      if (!isDay(s(input.from_day))) refuse("Which booking? Find it with schedule_days.");
      return draft(st, { kind: "move", job, people, fromDay: s(input.from_day), ...(isTime(s(input.from_start)) ? { fromStart: s(input.from_start) } : {}), ...when(st, input, { needTime: true }) }, input);
    },
  },
  {
    name: KIND_TOOL.cancel,
    label: "Drafting taking it off",
    needs: "workboard",
    section: "schedule",
    description: "Draft taking a booking off the diary. Find it with schedule_days first.",
    inputSchema: withJob({ people: PEOPLE, from_day: DAY, from_start: TIME }, ["people", "from_day"]),
    run: async (st, input) => {
      const job = await jobByNumber(st, s(input.job));
      const people = await peopleNamed(st, input.people);
      if (!isDay(s(input.from_day))) refuse("Which booking? Find it with schedule_days.");
      return draft(st, { kind: "cancel", job, people, fromDay: s(input.from_day), ...(isTime(s(input.from_start)) ? { fromStart: s(input.from_start) } : {}) }, input);
    },
  },
  {
    name: KIND_TOOL.new_job,
    label: "Drafting the new job",
    needs: "workboard_manage",
    section: "jobs",
    description:
      "Draft a new ServiceM8 job. It finds the client and which of their sites the address is (a client can have several sites, each its own account), " +
      "puts the job on that site, or on a new site under the client when none is at that address, and says on the card when they're already a customer. " +
      "Stage: a Work Order for work to do (a service call, a fault, checking an issue, going there now); a Quote when a price is asked for. " +
      "When the client has several sites and no address was said, or two clients answer to the name, it says so: ask which. " +
      "When they say it's a new client (none of those), draft it again with new_client true: the card makes a new client by the name said. " +
      "It returns any open job already at that site: offer it with offer_jobs (new_job true), unless they said it's unrelated to earlier work.",
    inputSchema: {
      type: "object",
      properties: {
        client: str("The client as said"),
        address: str("The site's address as said, if said"),
        work: str("What the job is for"),
        stage: { type: "string", enum: ["Quote", "Work Order"], description: "Work Order for work to do; Quote for a price" },
        new_client: { type: "boolean", description: "True when they said it's a new client, not one already kept" },
        replaces: str("The id of a card from earlier this conversation that this one changes"),
      },
      required: ["client", "work", "stage"],
      additionalProperties: false,
    },
    run: async (st, input) => {
      const client = s(input.client);
      const address = s(input.address);
      const book = await st.book();
      /* "New client" is an answer: the name said is looked up no more, and the card makes a client by it (bug 186) */
      const fresh = input.new_client === true;
      if (fresh && !client) refuse("What's the new client called?");
      const w = whoAndWhere(book, fresh ? { place: address } : { client, place: address });
      if (w.several.length) refuse(`More than one client answers to "${client}": ${w.several.map((c) => `${c.name}${c.address ? ` (${c.address})` : ""}`).join("; ")}. Ask which, or whether it's a new client (then new_client true).`);
      if (w.whichSite) refuse(`${w.client!.name} has ${w.client!.sites.length} sites: ${w.client!.sites.map((x) => `${x.name}${x.address ? `, ${x.address}` : ""}`).join("; ")}. Ask which site, unless one was said.`);
      const f = findJobs(book, fresh ? { place: address } : { client, place: address });
      for (const j of f.jobs) if (j.number) st.seen.set(j.number.toUpperCase(), { uuid: j.uuid, number: j.number, client: j.client, address: j.address });
      const existing = w.client;
      const lastJob = existing ? f.customers.find((c) => c.uuid === existing.uuid)?.lastJob ?? null : null;
      const siteAddress = w.site?.address ?? null;
      /* a site found is its own address as kept, not the address as heard */
      const at = siteAddress || address || existing?.address || "";
      const said = saidPlace(at);
      const here = said
        ? f.jobs.filter((j) => j.open && placeAlike(said, keptPlace(j.address)) >= SAME_PLACE)
        : f.jobs.filter((j) => j.open && j.by.includes("client"));
      const notes: string[] = [];
      if (existing) notes.push(`${existing.name} is already a customer${lastJob ? ` (last job #${lastJob})` : ""}.`);
      if (w.site) notes.push(`On their site ${w.site.name}.`);
      if (w.newSite) notes.push(`A new site under ${existing!.name}, at ${address}.`);
      if (w.elsewhere) notes.push(`${address} is ${w.elsewhere.site ? `${w.elsewhere.site}, a site of ${w.elsewhere.client}` : `${w.elsewhere.client}'s`}.`);
      if (here.length) notes.push(`Open already: ${here.map((j) => `#${j.number} (${j.status})`).join(", ")}.`);
      const out = draft(
        st,
        {
          kind: "new_job",
          client: existing?.name ?? client,
          existingClient: existing ? { uuid: existing.uuid, name: existing.name } : null,
          ...(existing && (w.site || w.newSite) ? { site: w.site ? { uuid: w.site.uuid, name: w.site.name, address: w.site.address } : { uuid: null, name: address, address } } : {}),
          ...(at ? { address: at } : {}),
          text: s(input.work),
          status: s(input.stage) === "Work Order" ? "Work Order" : "Quote",
          notes,
          ...(here.length ? { useInstead: here.slice(0, 4).map((j) => ({ uuid: j.uuid, number: j.number, client: j.client, address: j.address, status: j.status })) } : {}),
        },
        input
      );
      return { ...out, ...whoAndWhereForModel(w), ...(here.length ? { open_jobs_here: here.map((j) => ({ number: j.number, status: j.status, client: j.client, address: j.address })) } : {}) };
    },
  },
  {
    name: KIND_TOOL.note,
    label: "Drafting the note",
    needs: "workboard",
    section: "jobs",
    description: "Draft a note on a job, in ServiceM8: only when they ask for a note on a job, or tell you something to keep on it. Never for 'remind me'.",
    inputSchema: withJob({ text: str("The note, in their words, tidied") }, ["text"]),
    run: async (st, input) => {
      if (!s(input.text)) refuse("What does the note say?");
      return draft(st, { kind: "note", job: await jobByNumber(st, s(input.job)), text: s(input.text) }, input);
    },
  },
  {
    name: KIND_TOOL.reminder,
    label: "Drafting the reminder",
    needs: null,
    section: "tasks",
    description:
      "Draft a reminder: a task that rings the person's phone at a day and time. 'Remind me…' is always this, never a note. " +
      "With no time said, 07:00 on the next morning (today if it's before 7). 'Morning' or 'tonight' with no time goes in `part`. " +
      "For someone else, it's theirs. A job is optional.",
    inputSchema: {
      type: "object",
      properties: { people: PEOPLE, day: DAY, start: TIME, part: PART, text: str("What to do, short: 'Ring the builder about the quote'"), job: JOB, replaces: str("A card this changes") },
      required: ["day", "text"],
      additionalProperties: false,
    },
    run: async (st, input) => {
      if (!s(input.text)) refuse("Remind about what?");
      const job = s(input.job) ? await jobByNumber(st, s(input.job)) : undefined;
      return draft(st, { kind: "reminder", people: await peopleNamed(st, input.people), ...when(st, input, { needTime: true }), text: s(input.text), ...(job ? { job } : {}) }, input);
    },
  },
  {
    name: KIND_TOOL.task,
    label: "Drafting the task",
    needs: null,
    section: "tasks",
    description: "Draft a task on someone's list (no alarm): something to get done, for the person talking unless another is named. A due day when said. A job is optional.",
    inputSchema: {
      type: "object",
      properties: { people: PEOPLE, text: str("The task, short"), day: DAY, job: JOB, replaces: str("A card this changes") },
      required: ["text"],
      additionalProperties: false,
    },
    run: async (st, input) => {
      if (!s(input.text)) refuse("What's the task?");
      const job = s(input.job) ? await jobByNumber(st, s(input.job)) : undefined;
      const day = isDay(s(input.day)) ? s(input.day) : undefined;
      return draft(st, { kind: "task", people: await peopleNamed(st, input.people), text: s(input.text), ...(day ? { day } : {}), ...(job ? { job } : {}) }, input);
    },
  },
  {
    name: KIND_TOOL.status,
    label: "Drafting the stage",
    needs: "workboard_manage",
    section: "jobs",
    description: "Draft moving a job to another stage: Quote, Work Order, Completed or Unsuccessful.",
    inputSchema: withJob({ status: { type: "string", enum: ["Quote", "Work Order", "Completed", "Unsuccessful"] } }, ["status"]),
    run: async (st, input) => draft(st, { kind: "status", job: await jobByNumber(st, s(input.job)), status: s(input.status) }, input),
  },
  {
    name: KIND_TOOL.used,
    label: "Drafting what was used",
    needs: "workboard",
    section: "jobs",
    description: "Draft materials used on a job: each item as said, how many, and its unit (each, m). Each is looked up in the price book and counted as the book has it; the card asks how long or how many when it wasn't said.",
    inputSchema: withJob(
      {
        items: {
          type: "array",
          items: {
            type: "object",
            properties: {
              what: { type: "string" },
              qty: { type: "number", description: "How many or how long, as said; 0 when not said" },
              unit: { type: "string", description: "m when said in metres, else each" },
              said: { type: "string", description: "The words said for this one, with its amount, as said ('3 metres of off cut pipe 1/4 3/8')" },
            },
            required: ["what", "qty", "unit", "said"],
            additionalProperties: false,
          },
        },
      },
      ["items"]
    ),
    run: async (st, input) => {
      const said = (Array.isArray(input.items) ? input.items : [])
        .map((i) => i as Record<string, unknown>)
        .map((i) => ({ what: s(i.what), qty: Number(i.qty) > 0 ? Number(i.qty) : null, unit: s(i.unit), words: s(i.said) }))
        .filter((i) => i.what);
      if (!said.length) refuse("What was used?");
      const job = await jobByNumber(st, s(input.job));
      /* THE PRICE BOOK DECIDES (Isaac, 2 December 2026: "need this to be bulletproof across orgs"): each thing found
         in the business's own book, as the phone's Used finds it, and counted as the book counts it: an off cut of
         pipe is the pair coil, How long? in metres. Not read, the words stand as said. */
      const words = said.map((i) => i.words || [i.qty, /^(each|ea|x)$/i.test(i.unit) ? "" : i.unit, i.what].filter(Boolean).join(" ")).join("; ");
      const found = st.usedFind ? await st.usedFind(words, job.uuid).catch(() => null) : null;
      const items: UsedItem[] = found?.length
        ? usedItemsOf(found)
        : said.map((i) => ({ what: i.what, qty: i.qty, unit: /^(m|metres?|meters?)$/i.test(i.unit) ? "m" : "", said: i.words || i.what }));
      /* an amount not said is asked on the card itself, in its box */
      const out = draft(st, { kind: "used", job, items }, input);
      return { ...out, from_price_book: !!found?.length, ...(items.some((i) => i.qty == null) ? { amounts_to_say: "The card asks how long or how many." } : {}) };
    },
  },
  {
    name: KIND_TOOL.quote_add,
    label: "Drafting what goes on the quote",
    needs: "workboard",
    section: "jobs",
    description:
      "Draft adding parts to a job's quote ('add 15 m of power cable and a 20 amp breaker to the 1001 quote'). Give `words` as said, with each " +
      "amount. Each is found in the price book (the card asks which when the book has several) and goes on the option beside what's like it; " +
      "one the option has already raises that line. When the quote has several options and none was said, it puts up a list to pick from: " +
      "draft nothing more for it. `option` is 1, 2… or 'both'.",
    inputSchema: withJob(
      {
        words: str("The parts with their amounts, as said: '15 m of power cable, a 20 amp breaker'"),
        option: str("The option as said: '1', '2', 'both'; leave out when none was said"),
      },
      ["words"],
    ),
    run: async (st, input) => {
      const job = await jobByNumber(st, s(input.job));
      if (!st.quote) return refuse("Quotes can't be read from here.");
      const now = await st.quote.now(job.uuid);
      if (!now) return refuse(`#${job.number ?? ""} has no quote lines yet: building a quote is done on its quote page. Say so.`);
      if (now.accepted) return refuse("That quote has been accepted, so a change now is a variation, which can't be made from here yet. Say so.");
      const price = (c: number | null) => (c == null ? "unpriced" : `$${Math.round(c / 100).toLocaleString("en-AU")}`);
      /* which option: said, the only one, or a list to pick from */
      const said = s(input.option).toLowerCase();
      let options: number[];
      if (/^(both|all|each|every)/.test(said)) options = now.options.map((o) => o.index);
      else if (/^[0-9]+$/.test(said) && now.options.some((o) => o.index === Number(said) - 1)) options = [Number(said) - 1];
      else if (now.options.length === 1) options = [0];
      else {
        const list = now.options.map((o) => `Option ${o.index + 1}, ${o.name} (${price(o.incGstCents)})`);
        if (st.pick) return refuse(`It has ${now.options.length} options: ${list.join("; ")}. Ask which, or both, in words.`);
        st.pick = {
          question: "Which option do they go on?",
          then: `Add ${s(input.words)} to it`,
          options: [
            ...now.options.map((o, k) => ({ uuid: `${job.uuid}:o${o.index}`, number: null, label: list[k]!, client: null, address: null, status: null, work: null })),
            { uuid: `${job.uuid}:all`, number: null, label: "Both options", client: null, address: null, status: null, work: "The same things on each" },
          ],
          newJob: false,
        };
        return { offered: list, waiting: "They pick an option; nothing is drafted until then. Ask which in one short sentence." };
      }
      /* each thing as the price book has it, placed beside what's like it on the (first) option */
      const found = st.usedFind ? await st.usedFind(s(input.words), job.uuid).catch(() => null) : null;
      if (!found) return refuse("The price book couldn't be read just now. Say so.");
      if (!found.length) return refuse("Nothing to add was heard. Ask what goes on.");
      const items: UsedItem[] = usedItemsOf(found).map((i) => {
        const t: ThingToAdd = { what: i.what, code: i.code ?? null, supplierKey: i.supplierKey ?? null, unit: i.unit };
        const on = options.length === 1 ? lineAlreadyOn(t, now.lines, options[0]!) : null;
        return { ...i, group: placeFor(t, now.lines, options[0]!).group, ...(on ? { already: on.qty } : {}) };
      });
      const priced = items.filter((i) => i.code && i.qty).map((i) => ({ what: i.what, code: i.code ?? null, supplierKey: i.supplierKey ?? null, unit: i.unit, qty: i.qty! }));
      const after = priced.length ? await st.quote.after(job.uuid, now, priced, options).catch(() => null) : null;
      const notes: string[] = [];
      if (now.sentAt) notes.push(`This quote went to the customer on ${fmtDay(now.sentAt)}. It changes now; send it again for them to see the new price.`);
      for (const i of items) if (!i.code && !i.choices?.length) notes.push(`${i.what} isn't in your price book: it goes on unpriced.`);
      const out = draft(
        st,
        {
          kind: "quote_add",
          job,
          items,
          quote: {
            options,
            names: options.map((o) => `Option ${o + 1}, ${now.options[o]?.name ?? ""}`.replace(/, $/, "")),
            prices: options.map((o) => ({ before: now.options[o]?.incGstCents ?? null, after: after?.[o] ?? null })),
            sentAt: now.sentAt,
          },
          notes,
        },
        input,
      );
      return { ...out, prices: options.map((o) => `${now.options[o]?.name}: ${price(now.options[o]?.incGstCents ?? null)} now, ${price(after?.[o] ?? null)} with these`) };
    },
  },
  {
    name: KIND_TOOL.time,
    label: "Drafting the time",
    needs: null,
    section: "timesheets",
    description: "Draft time spent on a job for someone's timesheet: the day, and how many minutes (or a start and minutes).",
    inputSchema: withJob({ people: PEOPLE, day: DAY, start: TIME, minutes: { type: "integer" } }, ["day", "minutes"]),
    run: async (st, input) => {
      if (!(typeof input.minutes === "number" && input.minutes > 0)) refuse("How long?");
      return draft(st, { kind: "time", job: await jobByNumber(st, s(input.job)), people: await peopleNamed(st, input.people), ...when(st, input, { needTime: false }) }, input);
    },
  },
  {
    name: KIND_TOOL.leave,
    label: "Drafting the leave",
    needs: null,
    section: "timesheets",
    description: "Draft leave for someone: the first day, the last day, and what kind (annual, sick, unpaid…).",
    inputSchema: {
      type: "object",
      properties: { people: PEOPLE, day: DAY, until_day: DAY, kind: str("Annual, sick, personal, unpaid…"), replaces: str("A card this changes") },
      required: ["day"],
      additionalProperties: false,
    },
    run: async (st, input) => {
      const day = s(input.day);
      if (!isDay(day)) refuse("Which day does it start?");
      const until = isDay(s(input.until_day)) ? s(input.until_day) : day;
      return draft(st, { kind: "leave", people: await peopleNamed(st, input.people), day, untilDay: until, text: s(input.kind) || "Leave" }, input);
    },
  },
  {
    name: KIND_TOOL.block_out,
    label: "Drafting the time blocked out",
    needs: null,
    section: "schedule",
    description:
      "Draft blocking out time on someone's diary for something that isn't a job (a dentist, a supplier run, admin): the day, start, minutes, " +
      "and what for. 'Morning' or 'afternoon' with no time goes in `part`, which sets the start and how long.",
    inputSchema: {
      type: "object",
      properties: { people: PEOPLE, day: DAY, start: TIME, part: PART, minutes: { type: "integer" }, what: str("What for"), replaces: str("A card this changes") },
      required: ["day", "what"],
      additionalProperties: false,
    },
    run: async (st, input) => {
      const w = when(st, input, { needTime: true });
      if (!w.minutes) refuse("How long, or till when? Ask, unless it was said.");
      return draft(st, { kind: "block_out", people: await peopleNamed(st, input.people), ...w, text: s(input.what) }, input);
    },
  },
  {
    name: KIND_TOOL.contact,
    label: "Drafting the contact",
    needs: "workboard",
    section: "jobs",
    description: "Draft a contact on a job: their name, and a phone, email and role when said.",
    inputSchema: withJob({ name: str("Their name"), phone: str("Phone, as said"), email: str("Email"), role: str("Builder, tenant, owner…") }, ["name"]),
    run: async (st, input) => {
      if (!s(input.name)) refuse("Whose contact?");
      const contact = { name: s(input.name), ...(s(input.phone) ? { phone: s(input.phone) } : {}), ...(s(input.email) ? { email: s(input.email) } : {}), ...(s(input.role) ? { role: s(input.role) } : {}) };
      return draft(st, { kind: "contact", job: await jobByNumber(st, s(input.job)), contact }, input);
    },
  },
  {
    name: KIND_TOOL.site_info,
    label: "Drafting what's kept for the site",
    needs: "workboard",
    section: "jobs",
    description: "Draft something to keep for the site for every job there (a gate code, where the key is, parking).",
    inputSchema: withJob({ text: str("What to keep") }, ["text"]),
    run: async (st, input) => draft(st, { kind: "site_info", job: await jobByNumber(st, s(input.job)), text: s(input.text) }, input),
  },
];

/** Run one of her own tools: its result, or why it couldn't, for the model. */
export async function runActTool(st: TurnState, tool: ActTool, input: Record<string, unknown>): Promise<{ ok: boolean; value: unknown }> {
  try {
    return { ok: true, value: await tool.run(st, input) };
  } catch (e) {
    if (e instanceof Refused) return { ok: false, value: e.message };
    return { ok: false, value: `${tool.name} failed. Say what you couldn't do.` };
  }
}

