/* THE FIVE READS — moved here from lib/brain/tools, unchanged.

   Names, descriptions and schemas are what they were, so nothing the model
   sees differs; only the call now carries the viewer rather than a bare org
   id. The readers themselves stay in lib/brain/tools, which the note router
   also reads from, and that module imports nothing from here: the registry
   depends on the readers, never the other way round.

   The descriptions say "knowledge base" to the model on purpose (see
   components/tiff/__tests__/vocabulary.test.ts, which lists this file as
   model-facing). */

import { supabaseAdmin } from "@/lib/supabase-server";
import { issueLog, jobHistory, openTaskLoad, TARGET_KINDS } from "@/lib/brain/tools";
import { searchMirrorJobs, type JobSearchHit } from "@/lib/workboard/projects-query";
import { retrieveForQuestion } from "@/lib/tiff/retrieve";
import { pageSpan, printedSpan } from "@/lib/tiff/printed-pages";
import type { NoteTarget } from "@/app/actions/workboard-notes";
import { fitDesignRead } from "@/lib/quotes/design-read";
import { readAnyDesign } from "@/lib/quotes/design-read-server";
import { askSubfloor, reviseDesignRoof } from "@/lib/studio/revise-server";
import { quickPriceFor } from "@/lib/quotes/quick-price-server";
import { libraryPacks } from "@/lib/library/packs-server";
import { lookUpModels } from "@/lib/library/pack-lookup";
import { multiFit, type FitHead } from "@/lib/library/multi-fit";
import { findCustomers } from "@/lib/customers/find-server";
import { customerLine } from "@/lib/customers/find";
import { MAX_DIARY_DAYS, readDiary } from "./diary";
import type { Outcome, TiffTool } from "./types";

const str = { type: "string" } as const;
const result = (value: unknown): Outcome => ({ kind: "result", value });

/** One search_jobs candidate, shaped to be handed straight to job_history. */
export type JobSearchResult = { kind: "job"; id: string } & Pick<
  JobSearchHit,
  "jobNumber" | "status" | "clientName" | "suburb" | "address" | "description" | "linkedTo"
>;

/** A ServiceM8 job as the board names it: number, stage, client, site. */
type JobBooking = { who: string; start: string; end: string };

/** The job's bookings from today on, soonest first, as the diary holds them
    now: what a note booked may have been moved or taken off since (the
    second walk, 29 November 2026: asked about 3612 she read "Booked:
    Tuesday" off a note and said it "isn't on the diary any more", the
    booking moved to Wednesday by a later note). */
async function jobBookings(orgId: string, uuid: string, today: string): Promise<JobBooking[]> {
  const { data } = await supabaseAdmin
    .from("sm8_job_activities")
    .select("staff_uuid, start_date, end_date")
    .eq("org_id", orgId)
    .eq("job_uuid", uuid)
    .eq("active", 1)
    .eq("activity_was_scheduled", 1)
    .gte("start_date", `${today} 00:00:00`)
    .order("start_date", { ascending: true })
    .limit(8);
  const rows = ((data ?? []) as { staff_uuid: string | null; start_date: string | null; end_date: string | null }[]).filter((r) => r.start_date);
  if (!rows.length) return [];
  const staff = [...new Set(rows.map((r) => r.staff_uuid).filter((u): u is string => !!u))];
  const { data: people } = staff.length ? await supabaseAdmin.from("sm8_staff").select("uuid, first, last").eq("org_id", orgId).in("uuid", staff) : { data: [] };
  const name = new Map(((people ?? []) as { uuid: string; first: string | null; last: string | null }[]).map((p) => [p.uuid.toLowerCase(), [p.first, p.last].filter(Boolean).join(" ")]));
  return rows.map((r) => ({ who: (r.staff_uuid && name.get(r.staff_uuid.toLowerCase())) || "someone", start: r.start_date!, end: r.end_date ?? "" }));
}

async function jobCard(orgId: string, uuid: string): Promise<{ number: string | null; status: string | null; client: string | null; site: string | null } | null> {
  const { data } = await supabaseAdmin.from("sm8_jobs").select("generated_job_id, status, job_address, company_uuid").eq("org_id", orgId).eq("uuid", uuid).maybeSingle();
  const j = data as { generated_job_id: string | null; status: string | null; job_address: string | null; company_uuid: string | null } | null;
  if (!j) return null;
  const { data: co } = j.company_uuid
    ? await supabaseAdmin.from("sm8_companies").select("name").eq("org_id", orgId).eq("uuid", j.company_uuid).maybeSingle()
    : { data: null };
  return { number: j.generated_job_id, status: j.status, client: (co as { name: string | null } | null)?.name ?? null, site: (j.job_address ?? "").replace(/\s*\n\s*/g, ", ").trim() || null };
}

export const READS: readonly TiffTool[] = [
  /* One engine (Isaac, 19 October: "make sure that this is still part of
     the same engine throughout the whole system so you can talk to it
     through any screen"): a Studio design as its Summary reads it, and what
     Tiff read off its plans, from Home or anywhere else. */
  {
    name: "studio_design",
    label: "Reading the design",
    risk: "read",
    gate: { capability: "studio" },
    description:
      "One of the business's Studio designs, named by its name, its job's number or its id (the newest that matches; the newest of all when you name none). " +
      "Gives the design as its Summary reads it (each system, its units, the rooms with their loads and cover, the pipe runs, what fails its checks), " +
      "and what was read off its plans when they were read: per floor, the rooms and small spaces with their areas once the floor is scaled, " +
      "the stairs, voids and notches, the windows with their facing and width, doors, skylights, notes about air conditioning and roof space, " +
      "built-ins, ceiling fans, furniture, what was looked for and not found, and labels on the plan the reading doesn't account for. " +
      "And the roof read off the drawings: each floor's ceiling height, the roof's parts (form, pitch, eave height, overhang), the raked rooms, what the set says of the roof space, " +
      "and over every room the clear height between the ceiling joists and the rafters, lowest and highest. Use that for whether a ducted unit, a fan coil or a duct fits in the roof void: compare the unit's height plus its clearances with the clear height where it would go, and say the framing is assumed. " +
      "Use it for any question about a design, a floor, a room's size or glass, or where a unit could go. Areas are only given for a floor whose scale is set; say so when one isn't.",
    inputSchema: {
      type: "object",
      properties: {
        design: { type: "string", description: "The design's name, its job's number, or its id; leave empty for the newest" },
        system: { type: "string", description: "One system by its name, when a long design came back a system at a time" },
      },
      additionalProperties: false,
    },
    run: async (viewer, input) => {
      const got = await readAnyDesign(viewer.orgId, typeof input.design === "string" ? input.design : "");
      if (!got.found) return result({ found: false, said: got.reason, designs: got.designs ?? [] });
      const system = typeof input.system === "string" ? input.system.slice(0, 120) : null;
      return result({ ...fitDesignRead(got.read, { system }), plans: got.plans, roof: got.roof, other_designs: got.others });
    },
  },

  /* Tiff revises the 3D from the chat (Isaac, 20 October: "She should also
     be able to revise 3d renderings if you are not happy… open up the TIFF
     button. And talk to it"). She reads the drawings again with what she
     read before and the words; the corrected roof goes to the open design,
     which takes it through its own history, so Undo takes it back. Nothing
     is written here. */
  {
    name: "revise_design_3d",
    label: "Reading the drawings again",
    risk: "read",
    gate: { capability: "studio" },
    description:
      "Correct the 3D of the design open on the screen (its id is in the screen line) when the person says the roof, a ceiling height, a pitch, the eaves or a raked room is wrong: " +
      "the drawings are read again with what was read before and their words, and the corrected roof goes onto the design they have open, which they can undo. " +
      "Only for the design open on the screen, and only when they ask for a change; pass their words as they said them. Then say in a line what changed.",
    inputSchema: {
      type: "object",
      properties: {
        design_id: { type: "string", description: "The open design's id, from the screen line" },
        words: { type: "string", description: "What they said is wrong, or what it should be" },
      },
      required: ["design_id", "words"],
      additionalProperties: false,
    },
    run: async (viewer, input) => {
      const designId = typeof input.design_id === "string" ? input.design_id.slice(0, 80) : "";
      const got = await reviseDesignRoof(viewer.orgId, designId, typeof input.words === "string" ? input.words : "");
      if (!got.ok) return result({ changed: false, said: got.error });
      return { kind: "apply", target: "design-roof", designId, roof: got.roof, said: got.said };
    },
  },

  /* Tiff makes the subfloor from the chat (Isaac, 15 November 2026: "What
     if I said, create a subfloor area under family @ 1400 high to her in
     chat on design?"). Under rooms named on the lowest floor, the whole
     floor, a height, or taken away; the open design makes it in its own
     history, so Undo takes it back. Nothing is written here. */
  {
    name: "design_subfloor",
    label: "Making the subfloor",
    risk: "read",
    gate: { capability: "studio" },
    description:
      "Make, change or take away the subfloor (the space under the house, where outdoor units and ducts can go) of the design open on the screen (its id is in the screen line), when the person asks: " +
      "\"put a subfloor under the family room at 1400\", \"make the subfloor 900 high\", \"run it under the kitchen and laundry too\", \"take the subfloor out\". " +
      "It sits under the design's lowest floor. Give the rooms it runs under by their names as the person said them; give no rooms at all to keep where it is, or an empty list for under the whole floor. " +
      "Give the height in millimetres (1.4 m is 1400) or leave it out to keep it. The open design takes it, and they can undo it. " +
      "Only for the design open on the screen. Then say in a line what was made, as the result says it; if the result says a room wasn't found, say so and name the rooms it lists.",
    inputSchema: {
      type: "object",
      properties: {
        design_id: { type: "string", description: "The open design's id, from the screen line" },
        rooms: { type: "array", items: str, description: "The rooms it runs under, by name; empty for the whole lowest floor; leave out to keep where it is" },
        height_mm: { type: "number", description: "How high it is, ground to the underside of the floor, in mm; leave out to keep it" },
        remove: { type: "boolean", description: "True to take the subfloor away" },
      },
      required: ["design_id"],
      additionalProperties: false,
    },
    run: async (viewer, input) => {
      const designId = typeof input.design_id === "string" ? input.design_id.slice(0, 80) : "";
      const rooms = Array.isArray(input.rooms) ? input.rooms.filter((r): r is string => typeof r === "string").map((r) => r.slice(0, 80)).slice(0, 30) : null;
      const heightMm = typeof input.height_mm === "number" && Number.isFinite(input.height_mm) ? input.height_mm : null;
      const subfloor = { rooms, heightMm, remove: input.remove === true };
      const got = await askSubfloor(viewer.orgId, designId, subfloor);
      if (!got.ok) return result({ changed: false, said: got.said });
      return { kind: "apply", target: "design-subfloor", designId, subfloor, said: got.said };
    },
  },

  /* A quick price (Isaac, 21 October 2026: "If you're on site and you just
     want to quickly say, how much would it cost to upgrade? … a one-line
     answer. Then you could have that as add to quote"). The business's own
     book, markups and rate; a rough range only, for a person who doesn't see
     its prices, where it allows one. */
  {
    name: "quick_price",
    label: "Working out a price",
    risk: "read",
    gate: { capability: "workboard" },
    description:
      "A quick, approximate price for something asked on site or in a job's conversation (\"how much to change to a zone kit\", \"give me a price for…\", \"rough idea for a 7kW split\"), " +
      "worked out from the business's own price book at its own markups and its labour at its own charge-out rate, so the person can answer a customer or add it to the job's quote. " +
      "Name each part to buy with a model code where you know one (from the maker's data, a design, or the job), else in words the book would use; for a maker's zone kit, give zoning (brand as the maker's full name, e.g. Mitsubishi Electric; zones; control; wifi) and its interface, controller, receiver and sensors are added for you. " +
      "Estimate the labour hours yourself for the work as described, unless the result gives the business's own hours a zone, and say they're your estimate. " +
      "Answer in one or two short sentences: the price, what it covers, the hours, and what you assumed; no lists, no part-by-part prices unless asked. If the result gives rough_inc_gst, give exactly that range as a rough price with a firm quote to follow, and never any cost, markup or line price. " +
      "If parts are missing from the book, say which and that the price leaves them out. Ask a question only when the answer would change the price a lot (how many zones, which brand). " +
      "Pass job_id when they're on a job (the where-they-are line names it), so the price can go on that job's quote.",
    inputSchema: {
      type: "object",
      properties: {
        title: { type: "string", description: "What it's a price for, in a few words: \"Linear zone kit, 4 zones\"" },
        parts: {
          type: "array",
          items: {
            type: "object",
            properties: { words: { type: "string" }, code: { type: "string" }, qty: { type: "number" } },
            required: ["words", "qty"],
            additionalProperties: false,
          },
        },
        hours: { type: "number", description: "Person-hours of labour, your estimate" },
        zoning: {
          type: "object",
          properties: {
            brand: { type: "string" },
            zones: { type: "number" },
            control: { type: "string", enum: ["temperature", "on_off"] },
            wifi: { type: "boolean" },
          },
          required: ["brand", "zones", "control", "wifi"],
          additionalProperties: false,
        },
        job_id: { type: "string", description: "The ServiceM8 job's id, from the where-they-are line" },
      },
      required: ["title", "parts", "hours"],
      additionalProperties: false,
    },
    run: async (viewer, input) => {
      const parts = (Array.isArray(input.parts) ? input.parts : []).slice(0, 30).flatMap((p) => {
        const r = p && typeof p === "object" ? (p as Record<string, unknown>) : {};
        const words = typeof r.words === "string" ? r.words.slice(0, 200) : "";
        const qty = typeof r.qty === "number" && Number.isFinite(r.qty) ? Math.min(999, Math.max(0, r.qty)) : 0;
        return words || typeof r.code === "string" ? [{ words, qty, code: typeof r.code === "string" ? r.code.slice(0, 60) : null }] : [];
      });
      const z = input.zoning && typeof input.zoning === "object" ? (input.zoning as Record<string, unknown>) : null;
      const zoning =
        z && typeof z.brand === "string" && typeof z.zones === "number"
          ? { brand: z.brand.slice(0, 60), zones: Math.min(16, Math.max(1, Math.round(z.zones))), control: z.control === "on_off" ? ("on_off" as const) : ("temperature" as const), wifi: z.wifi === true }
          : null;
      const hours = typeof input.hours === "number" && Number.isFinite(input.hours) ? Math.min(200, Math.max(0, input.hours)) : 0;
      const jobUuid = typeof input.job_id === "string" && /^[\w-]{8,64}$/.test(input.job_id) ? input.job_id : null;
      const got = await quickPriceFor(viewer.orgId, viewer.caps.has("financials"), {
        title: typeof input.title === "string" ? input.title : "Quick price",
        parts,
        hours,
        zoning,
        jobUuid,
      });
      return { kind: "offer", value: got.value, offer: got.offer };
    },
  },

  {
    name: "job_history",
    label: "Reading the job's history",
    risk: "read",
    gate: { capability: "workboard" },
    description:
      "Everything already on record for one job: open issues with how often each has recurred, " +
      "active flags, the last few notes, equipment on site, and the job's own notes. Each note " +
      "says what came of it: one filed is done already (a booking made, a line added), never " +
      "an open request. A ServiceM8 job's bookingsFromToday are its diary now, and the " +
      "only word on when anyone is there: a booking a note made may have been moved or taken " +
      "off since, so never call one missing. Call this " +
      "before answering anything about a specific job. A ServiceM8 job is kind \"job\" — pass " +
      "the kind and id a search_jobs result gives you.",
    inputSchema: {
      type: "object",
      properties: {
        kind: { type: "string", enum: TARGET_KINDS },
        id: str,
      },
      required: ["kind", "id"],
      additionalProperties: false,
    },
    run: async (viewer, input) => {
      const target = { kind: input.kind as NoteTarget["kind"], id: String(input.id ?? "") };
      const [history, job, bookings] = await Promise.all([
        jobHistory(viewer.orgId, target),
        target.kind === "job" ? jobCard(viewer.orgId, target.id) : null,
        /* the diary is a nicety beside the history: a read that fails is none */
        target.kind === "job" ? jobBookings(viewer.orgId, target.id, viewer.today).catch(() => null) : null,
      ]);
      /* a ServiceM8 job's number, stage, client and site with its history
         (29 November 2026: asked "where's job 3610?", Haiku read the history,
         which had no address, and said it couldn't tell) */
      return result(job ? { job: { ...job, bookingsFromToday: bookings ?? [] }, ...history } : history);
    },
  },
  {
    name: "search_jobs",
    label: "Searching the board's jobs",
    risk: "read",
    gate: { capability: "workboard" },
    description:
      "Find ServiceM8 jobs by client, site, service or job number. Each candidate carries the " +
      "kind and id job_history takes — pass them as they are to read one in depth.",
    inputSchema: {
      type: "object",
      properties: { query: str },
      required: ["query"],
      additionalProperties: false,
    },
    /* A hit is a mirror job, known by its ServiceM8 uuid — `remoteId` to the
       attach picker, which is no name a model would think to hand job_history
       as an `id`. So each one says outright what job_history wants, `kind`
       and `id`. The rest is named field by field: the client's company uuid
       answers nothing, and a column the picker grows later should not reach
       the prompt unasked. */
    run: async (viewer, input) =>
      result(
        (await searchMirrorJobs(viewer.orgId, String(input.query ?? ""))).map(
          (h): JobSearchResult => ({
            kind: "job",
            id: h.remoteId,
            jobNumber: h.jobNumber,
            status: h.status,
            clientName: h.clientName,
            suburb: h.suburb,
            address: h.address,
            description: h.description,
            linkedTo: h.linkedTo,
          })
        )
      ),
  },
  /* Is this person already a customer? (Isaac, 26 November 2026: "see if
     we have her as an existing customer", which she never looked up). The
     book three ways, a client, a client's contact, a job's contact, and a
     name however its spaces fall (lib/customers/find). */
  {
    name: "find_customer",
    label: "Looking through your customers",
    risk: "read",
    gate: { capability: "workboard" },
    description:
      "Is a person or company already a customer? Looks the name up among ServiceM8 clients, " +
      "their contacts, and every job's contacts, and gives each one found with the job and " +
      "address it was found at. Call it whenever someone asks whether a client is existing or " +
      "new, or before saying a client isn't known. Say what it found, or that it found nobody.",
    inputSchema: {
      type: "object",
      properties: { name: str },
      required: ["name"],
      additionalProperties: false,
    },
    run: async (viewer, input) => {
      const name = String(input.name ?? "");
      const hits = await findCustomers(viewer.orgId, name);
      return result({ found: hits.length, said: customerLine(name, hits), customers: hits.map(({ fit: _fit, ...h }) => h) });
    },
  },
  {
    name: "open_task_load",
    label: "Checking who's carrying what",
    risk: "read",
    gate: { capability: "workboard" },
    description:
      "Open tasks per person, heaviest first, with overdue counts — who is already carrying " +
      "what. `today` must be the org's own date (YYYY-MM-DD).",
    inputSchema: {
      type: "object",
      properties: { today: str },
      required: ["today"],
      additionalProperties: false,
    },
    run: async (viewer, input) => result(await openTaskLoad(viewer.orgId, String(input.today ?? ""))),
  },
  /* The diary (Isaac, 20 November 2026, on the phone: "What's booked on
     Monday?", which she couldn't read). The Schedule's own day read, a day
     or up to a week of them, everyone's as the Schedule shows anyone who
     holds the board (./diary). */
  {
    name: "schedule_days",
    label: "Reading the diary",
    risk: "read",
    gate: { capability: "workboard" },
    description:
      "The diary (the Schedule): what's booked on a day or a run of up to " + MAX_DIARY_DAYS + " days, and who's away. " +
      "Use it for any question about what's booked, who's on a job, where someone is working, or who's free or off on a day " +
      "(\"what's booked Monday\", \"who's on 3432 tomorrow\", \"is Luke free Thursday\"). " +
      "`from` and `to` are the business's own dates (YYYY-MM-DD), worked out from today's date: Monday means the coming Monday unless they say otherwise; " +
      "leave `to` out for one day. Each day comes back with its weekday, so check it's the day they meant. " +
      "Give `person` (a name as they said it) to see only that person's bookings and time off. " +
      "Each booking has the job's number, client, suburb, street, what it's for, its start and end on the business's clock, and who's on it; " +
      "its id and kind \"job\" go to job_history. `away` is time off (leave, TAFE, RDOs, blocked-out time); `closed` is a public holiday or closed day; " +
      "`free` and `free_after` are the scheduled team with nothing booked, or room after their last booking. " +
      "Someone with no booking and no time off that day has nothing on the diary. Say the times as the result gives them.",
    inputSchema: {
      type: "object",
      properties: {
        from: { type: "string", description: "The first day, YYYY-MM-DD, the business's own date" },
        to: { type: "string", description: `The last day, YYYY-MM-DD, at most ${MAX_DIARY_DAYS} days on; leave out for one day` },
        person: { type: "string", description: "One person's name, to see only theirs" },
      },
      required: ["from"],
      additionalProperties: false,
    },
    run: async (viewer, input) => {
      const from = typeof input.from === "string" && input.from.trim() ? input.from.trim() : viewer.today;
      const to = typeof input.to === "string" && input.to.trim() ? input.to.trim() : from;
      const person = typeof input.person === "string" ? input.person : null;
      return result(await readDiary(viewer.orgId, viewer.tz, { from, to, person }));
    },
  },
  {
    name: "issue_log",
    label: "Scanning recurring issues",
    risk: "read",
    gate: { capability: "workboard" },
    description:
      "Open recurring issues across every job, most-repeated first — the cross-job pattern " +
      "view. Use it for 'what keeps breaking' questions.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    run: async (viewer) => result(await issueLog(viewer.orgId)),
  },
  /* The makers' data books, by model (bug 74, 23 November 2026: the Daikin
     pack carried the RZA60's pre-charged length and Tiff had no way to read
     it). The same packs and words as the Library's Data pack. */
  {
    name: "data_pack",
    label: "Checking the data pack",
    risk: "read",
    gate: { capability: "tiff" },
    description:
      "Look up indoor and outdoor units by model code in the makers' data books: specs, " +
      "pipe sizes, which heads pair with an outdoor, the longest run and lift, the factory " +
      "pre-charge and the extra refrigerant by length, each with the book and its pages. A " +
      "source names every page its figures came from ('pp. 8, 135'): cite them all, never the " +
      "first alone, since a figure may be on any of them. Name " +
      "one or more model codes as printed (on a label, a quote, a plan); naming both the " +
      "indoor and the outdoor gives that pair alone. extraCharge is null where only the " +
      "rule says it: read chargeRule then.",
    inputSchema: {
      type: "object",
      properties: { models: str },
      required: ["models"],
      additionalProperties: false,
    },
    run: async (_viewer, input) => {
      const found = lookUpModels(await libraryPacks(), String(input.models ?? ""));
      if (found.units.length === 0) return result({ found: "No model in the data books matches that." });
      return result(found);
    },
  },
  /* WILL THESE HEADS GO ON IT? (29 November 2026: a PUMY 140 with three
     3.6 kW and four 2.8 kW heads took her 21.7 s and 9.7c of manual
     reading; the pack and the studio's own check say it in one look) */
  {
    name: "multi_fit",
    label: "Checking it fits",
    risk: "read",
    gate: { capability: "tiff" },
    description:
      "Check whether a set of indoor units goes on one outdoor (a VRF such as a PUMY, or a " +
      "multi-split), by the makers' data books and the same rules the design studio applies: " +
      "head count, the connected capacity against the outdoor's band, and a multi's combination " +
      "table. Give the outdoor as said ('PUMY 140', 'MXZ-4F80') and each kind of head once with " +
      "its count, by model, or by rated cooling kW when no model was said. Use this, not a " +
      "search, for 'will these fit', 'how many can I put on', 'is that over'. When a kW isn't a " +
      "size in the book, its alternatives are the nearest sizes either side, each checked: say " +
      "that size isn't made and offer them, with whether each fits.",
    inputSchema: {
      type: "object",
      properties: {
        outdoor: str,
        heads: {
          type: "array",
          items: {
            type: "object",
            properties: { model: str, kw: { type: "number" }, count: { type: "integer" } },
            additionalProperties: false,
          },
        },
      },
      required: ["outdoor", "heads"],
      additionalProperties: false,
    },
    run: async (_viewer, input) => {
      const heads = Array.isArray(input.heads) ? (input.heads as FitHead[]).slice(0, 20) : [];
      return result(multiFit(await libraryPacks(), String(input.outdoor ?? ""), heads));
    },
  },
  {
    name: "kb_search",
    label: "Searching the library",
    risk: "read",
    gate: { capability: "tiff" },
    description:
      "Search the knowledge base — manuals AND field notes the crew has taught. Returns " +
      "excerpts with their sources; field notes carry who learned them and where. Each " +
      "excerpt carries its brand, the maker the library has for that manual: never call a " +
      "manual another maker's, and say plainly when the brand asked about isn't among them. Each " +
      "excerpt carries its doc id and filePages, the PDF file's own pages: the page " +
      "open_document and the viewer open, and the only page to cite. Where the book prints " +
      "different numbers, printedPages gives the printed ones and filePageIsPrintedPlus the " +
      "difference. A page the text itself names ('Refer to page 274', 'see P.12') is the " +
      "book's printed number: add filePageIsPrintedPlus before citing or opening it.",
    inputSchema: {
      type: "object",
      properties: { query: str },
      required: ["query"],
      additionalProperties: false,
    },
    run: async (viewer, input) => {
      const found = await retrieveForQuestion(viewer.orgId, String(input.query ?? ""));
      /* The loop wants excerpts, not the full retrieval trace. Pages are the
         file's, which the viewer opens; the book's printed numbers ride
         beside them where they differ (bug 85, ../printed-pages). */
      return result(
        found.chunks.slice(0, 8).map((c) => {
          const printed = printedSpan(c.pageFrom, c.pageTo, c.printedOffset);
          return {
            doc: c.documentId,
            title: c.title,
            brand: c.brand ?? null,
            category: c.category,
            heading: c.heading,
            filePages: pageSpan(c.pageFrom, c.pageTo),
            ...(printed ? { printedPages: printed, filePageIsPrintedPlus: c.printedOffset } : {}),
            content: c.content.slice(0, 1200),
          };
        })
      );
    },
  },
];
